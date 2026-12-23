/**
 * Durable Core 2.0 response outbox.
 * Ambiguous or expired sends become UNCERTAIN, never auto-replayed: WhatsApp
 * providers do not share a reliable outbound idempotency API.
 */
const TABLE = 'core_v2_response_outbox';
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const LEASE_MS = 60_000;
const ENCRYPTED_PREFIX = 'enc:v1:';
async function encryptionKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('CORE_RESPONSE_OUTBOX_ENCRYPTION_KEY_REQUIRED');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
function encodeBytes(bytes) { let binary=''; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/g,''); }
function decodeBytes(value) { return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0)); }
async function encryptText(value, secret, id) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const data=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode('mrai-core-response-outbox:v1:'+id)},await encryptionKey(secret),new TextEncoder().encode(value));
  return ENCRYPTED_PREFIX+encodeBytes(new Uint8Array([...iv,...new Uint8Array(data)]));
}
async function decryptText(value, secret, id) {
  if(typeof value!=='string'||!value.startsWith(ENCRYPTED_PREFIX)) throw new Error('CORE_RESPONSE_OUTBOX_CIPHERTEXT_INVALID');
  const bytes=decodeBytes(value.slice(ENCRYPTED_PREFIX.length)); if(bytes.length<29) throw new Error('CORE_RESPONSE_OUTBOX_CIPHERTEXT_INVALID');
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(0,12),additionalData:new TextEncoder().encode('mrai-core-response-outbox:v1:'+id)},await encryptionKey(secret),bytes.slice(12));
  return new TextDecoder().decode(data);
}
const fail = (code) => ({ ok: false, code });

async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

function valid(input) {
  return input && typeof input.actorId === 'string' && input.actorId.trim() &&
    PROVIDERS.has(input.provider) && typeof input.inboundEventId === 'string' && input.inboundEventId &&
    typeof input.taskId === 'string' && input.taskId &&
    typeof input.executionId === 'string' && input.executionId &&
    typeof input.recipient === 'string' && /^\d{7,15}$/.test(input.recipient) &&
    typeof input.responseText === 'string' && input.responseText.trim() &&
    input.responseText.length <= 4000;
}

export function createD1ResponseOutbox(db, { encryptionSecret = null } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Core response outbox requires a Core D1 binding');
  }
  return Object.freeze({
    async prepare(input = {}, now = Date.now()) {
      if (!valid(input) || !Number.isSafeInteger(now) || now < 0) return fail('INVALID_RESPONSE_OUTBOX_ENTRY');
      const responseHash = await sha256(input.responseText);
      const outboxId = 'response-' + await sha256([
        input.actorId, input.provider, input.inboundEventId, input.taskId
      ].join(':'));
      return { ok: true, record: {
        outboxId, actorId: input.actorId, provider: input.provider,
        inboundEventId: input.inboundEventId, taskId: input.taskId,
        executionId: input.executionId, recipient: input.recipient,
        responseText: input.responseText, responseHash, createdAt: now
      }};
    },
    async enqueue(input = {}, now = Date.now()) {
      if (!valid(input) || !Number.isSafeInteger(now) || now < 0) return fail('INVALID_RESPONSE_OUTBOX_ENTRY');
      const responseHash = await sha256(input.responseText);
      if (input.sensitive === true && (!encryptionSecret || encryptionSecret.length < 32)) return fail('RESPONSE_OUTBOX_ENCRYPTION_NOT_CONFIGURED');
      const outboxId = 'response-' + await sha256([
        input.actorId, input.provider, input.inboundEventId, input.taskId
      ].join(':'));
      const responseCiphertext = input.sensitive === true ? await encryptText(input.responseText,encryptionSecret,outboxId) : null;
      const responseText = input.sensitive === true ? null : input.responseText;
      const inserted = await db.prepare(`
        INSERT OR IGNORE INTO ${TABLE}
          (outbox_id,actor_id,provider,inbound_event_id,task_id,execution_id,recipient,
           response_text,response_ciphertext,response_hash,status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,'PENDING',?,?)
      `).bind(outboxId,input.actorId,input.provider,input.inboundEventId,input.taskId,
        input.executionId,input.recipient,responseText,responseCiphertext,responseHash,now,now).run();
      if (Number(inserted?.meta?.changes || 0) === 1) return { ok: true, outboxId, created: true };
      const existing = await db.prepare(`
        SELECT outbox_id,execution_id,recipient,response_hash,status
        FROM ${TABLE} WHERE actor_id=? AND provider=? AND inbound_event_id=? AND task_id=? LIMIT 1
      `).bind(input.actorId,input.provider,input.inboundEventId,input.taskId).first();
      if (!existing || existing.outbox_id !== outboxId || existing.execution_id !== input.executionId ||
          existing.recipient !== input.recipient || existing.response_hash !== responseHash) {
        return fail('RESPONSE_OUTBOX_IDENTITY_CONFLICT');
      }
      return { ok: true, outboxId, created: false, status: existing.status };
    },

    async listPending(actorId, limit = 10) {
      if (typeof actorId !== 'string' || !actorId.trim() ||
          !Number.isSafeInteger(limit) || limit < 1 || limit > 25) {
        return fail('INVALID_RESPONSE_OUTBOX_LIST');
      }
      const result = await db.prepare(`
        SELECT outbox_id,provider,recipient,inbound_event_id,task_id,execution_id,created_at
        FROM ${TABLE} WHERE actor_id=? AND status='PENDING'
        ORDER BY created_at ASC LIMIT ?
      `).bind(actorId,limit).all();
      const rows = Array.isArray(result?.results) ? result.results : [];
      return { ok: true, items: rows };
    },

    async claim(outboxId, now = Date.now()) {
      if (typeof outboxId !== 'string' || !outboxId || !Number.isSafeInteger(now) || now < 0) {
        return fail('INVALID_RESPONSE_OUTBOX_CLAIM');
      }
      const row = await db.prepare(`
        SELECT status,lease_expires_at FROM ${TABLE} WHERE outbox_id=? LIMIT 1
      `).bind(outboxId).first();
      if (!row) return fail('RESPONSE_OUTBOX_NOT_FOUND');
      if (row.status === 'SENT') return { ok: true, sent: true };
      if (row.status === 'UNCERTAIN') return fail('RESPONSE_DELIVERY_UNCERTAIN');
      if (row.status === 'SENDING' && Number(row.lease_expires_at || 0) <= now) {
        await db.prepare(`
          UPDATE ${TABLE} SET status='UNCERTAIN',claim_token=NULL,lease_expires_at=NULL,updated_at=?
          WHERE outbox_id=? AND status='SENDING' AND lease_expires_at<=?
        `).bind(now,outboxId,now).run();
        return fail('RESPONSE_DELIVERY_UNCERTAIN');
      }
      if (row.status !== 'PENDING') return fail('RESPONSE_OUTBOX_NOT_CLAIMABLE');
      const token = crypto.randomUUID();
      const updated = await db.prepare(`
        UPDATE ${TABLE} SET status='SENDING',claim_token=?,lease_expires_at=?,updated_at=?
        WHERE outbox_id=? AND status='PENDING'
      `).bind(token,now+LEASE_MS,now,outboxId).run();
      if (Number(updated?.meta?.changes || 0) !== 1) return fail('RESPONSE_OUTBOX_CLAIM_CONFLICT');
      const entry = await db.prepare(`
        SELECT outbox_id,provider,recipient,response_text,response_ciphertext,actor_id,task_id,execution_id
        FROM ${TABLE} WHERE outbox_id=? AND status='SENDING' AND claim_token=? LIMIT 1
      `).bind(outboxId,token).first();
      if (!entry) return fail('RESPONSE_OUTBOX_CLAIM_LOOKUP_FAILED');
      if (entry.response_ciphertext) {
        try { if (!encryptionSecret) return fail('RESPONSE_OUTBOX_ENCRYPTION_NOT_CONFIGURED'); entry.response_text = await decryptText(entry.response_ciphertext,encryptionSecret,outboxId); }
        catch { return fail('RESPONSE_OUTBOX_DECRYPTION_FAILED'); }
      }
      if (typeof entry.response_text !== 'string' || !entry.response_text) return fail('RESPONSE_OUTBOX_BODY_MISSING');
      delete entry.response_ciphertext;
      return { ok: true, token, entry };
    },

    async release(outboxId, token, now = Date.now()) {
      if (typeof outboxId !== 'string' || typeof token !== 'string' || !token ||
          !Number.isSafeInteger(now) || now < 0) return fail('INVALID_RESPONSE_OUTBOX_RELEASE');
      const updated = await db.prepare(`
        UPDATE ${TABLE} SET status='PENDING',claim_token=NULL,lease_expires_at=NULL,updated_at=?
        WHERE outbox_id=? AND status='SENDING' AND claim_token=?
      `).bind(now,outboxId,token).run();
      return Number(updated?.meta?.changes || 0) === 1 ? { ok: true } : fail('RESPONSE_OUTBOX_RELEASE_CONFLICT');
    },

    async markSent(outboxId, token, providerMessageId = null, now = Date.now()) {
      if (typeof outboxId !== 'string' || typeof token !== 'string' || !token) return fail('INVALID_RESPONSE_OUTBOX_COMPLETION');
      const updated = await db.prepare(`
        UPDATE ${TABLE} SET status='SENT',claim_token=NULL,lease_expires_at=NULL,
          provider_message_id=?,sent_at=?,updated_at=?
        WHERE outbox_id=? AND status='SENDING' AND claim_token=?
      `).bind(typeof providerMessageId === 'string' ? providerMessageId.slice(0,256) : null,
        now,now,outboxId,token).run();
      return Number(updated?.meta?.changes || 0) === 1 ? { ok: true } : fail('RESPONSE_OUTBOX_COMPLETION_CONFLICT');
    },

    async markUncertain(outboxId, token, now = Date.now()) {
      const updated = await db.prepare(`
        UPDATE ${TABLE} SET status='UNCERTAIN',claim_token=NULL,lease_expires_at=NULL,updated_at=?
        WHERE outbox_id=? AND status='SENDING' AND claim_token=?
      `).bind(now,outboxId,token).run();
      return Number(updated?.meta?.changes || 0) === 1 ? { ok: true } : fail('RESPONSE_OUTBOX_UNCERTAIN_CONFLICT');
    }
  });
}
