const PREFIX = 'enc:v1:';
const MAX_TTL_MS = 10 * 60 * 1000;
const browserCloseAccepted = result => result === 'closing' || result === 'closed' ||
  result?.status === 'closing' || result?.status === 'closed' ||
  result?.success === true || result?.ok === true;
const clean = (value, max = 180) => typeof value === 'string' ? value.trim().slice(0, max) : '';
function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode(value) {
  return Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
}
async function keyFrom(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('GOV_PORTAL_SESSION_ENCRYPTION_KEY_REQUIRED');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}
function aad(actorId, taskId, sessionRecordId) {
  return new TextEncoder().encode('mrai-government-portal-session:v1:' + actorId + ':' + taskId + ':' + sessionRecordId);
}
async function encrypt(value, secret, actorId, taskId, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(actorId, taskId, id) },
    await keyFrom(secret), new TextEncoder().encode(JSON.stringify(value))
  );
  return PREFIX + encode(new Uint8Array([...iv, ...new Uint8Array(ciphertext)]));
}
async function decrypt(value, secret, actorId, taskId, id) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) throw new Error('GOV_PORTAL_SESSION_CIPHERTEXT_INVALID');
  const bytes = decode(value.slice(PREFIX.length));
  if (bytes.length < 29) throw new Error('GOV_PORTAL_SESSION_CIPHERTEXT_INVALID');
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: aad(actorId, taskId, id) },
    await keyFrom(secret), bytes.slice(12)
  );
  const result = JSON.parse(new TextDecoder().decode(plain));
  if (!result || typeof result !== 'object' || Array.isArray(result)) throw new Error('GOV_PORTAL_SESSION_RECORD_INVALID');
  return result;
}

/**
 * Encrypted, actor/task-bound storage for short-lived Browser Run handoff
 * credentials. Session IDs and Live View URLs are never stored in plaintext.
 */
export function createD1GovernmentPortalSessionStore({
  db, encryptionSecret, now = () => Date.now(), uuid = () => crypto.randomUUID()
} = {}) {
  if (!db?.prepare) throw new TypeError('GOV_PORTAL_SESSION_D1_REQUIRED');
  if (typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('GOV_PORTAL_SESSION_ENCRYPTION_KEY_REQUIRED');
  }
  return Object.freeze({
    async create({ actorId, taskId, destination, sessionId, targetId, liveViewUrl, finalUrl, expiresAt, liveViewExpiresAt } = {}) {
      const actor = clean(actorId), task = clean(taskId), dest = clean(destination, 40).toUpperCase();
      const session = clean(sessionId, 512), target = clean(targetId, 256);
      const nowMs = now();
      if (!actor || !task || !dest || !session || !target ||
          typeof liveViewUrl !== 'string' || !/^https:\/\/live\.browser\.run\//.test(liveViewUrl) ||
          !Number.isSafeInteger(expiresAt) || !Number.isSafeInteger(liveViewExpiresAt) ||
          expiresAt <= nowMs || liveViewExpiresAt <= nowMs ||
          expiresAt > nowMs + MAX_TTL_MS || liveViewExpiresAt > expiresAt) {
        return { ok: false, code: 'GOV_PORTAL_SESSION_INPUT_INVALID' };
      }
      const id = 'govportal-' + uuid();
      const secretRecord = { sessionId: session, targetId: target, liveViewUrl, finalUrl: clean(finalUrl, 1000) };
      const ciphertext = await encrypt(secretRecord, encryptionSecret, actor, task, id);
      await db.prepare(`
        INSERT INTO core_v2_government_portal_sessions
          (session_record_id, actor_id, task_id, destination, secret_ciphertext,
           expires_at, live_view_expires_at, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
      `).bind(id, actor, task, dest, ciphertext, expiresAt, liveViewExpiresAt, nowMs, nowMs).run();
      return { ok: true, sessionRecordId: id, expiresAt, liveViewExpiresAt };
    },
    async getOwned({ actorId, taskId, sessionRecordId } = {}) {
      const actor = clean(actorId), task = clean(taskId), id = clean(sessionRecordId, 220);
      if (!actor || !task || !id) return { ok: false, code: 'GOV_PORTAL_SESSION_LOOKUP_INVALID' };
      const row = await db.prepare(`
        SELECT secret_ciphertext, expires_at, live_view_expires_at, status, destination
        FROM core_v2_government_portal_sessions
        WHERE session_record_id=? AND actor_id=? AND task_id=? LIMIT 1
      `).bind(id, actor, task).first();
      if (!row) return { ok: false, code: 'GOV_PORTAL_SESSION_NOT_FOUND' };
      if (row.status !== 'ACTIVE' || Math.min(Number(row.expires_at), Number(row.live_view_expires_at)) <= now()) return { ok: false, code: 'GOV_PORTAL_SESSION_EXPIRED_OR_REVOKED' };
      try {
        const secret = await decrypt(row.secret_ciphertext, encryptionSecret, actor, task, id);
        return { ok: true, session: { ...secret, destination: row.destination,
          expiresAt: Number(row.expires_at), liveViewExpiresAt: Number(row.live_view_expires_at) } };
      } catch { return { ok: false, code: 'GOV_PORTAL_SESSION_DECRYPTION_FAILED' }; }
    },
    async revoke({ actorId, taskId, sessionRecordId, reason = 'REVOKED' } = {}) {
      const actor = clean(actorId), task = clean(taskId), id = clean(sessionRecordId, 220);
      if (!actor || !task || !id) return { ok: false, code: 'GOV_PORTAL_SESSION_REVOKE_INVALID' };
      const updated = await db.prepare(`
        UPDATE core_v2_government_portal_sessions
        SET status='REVOKED', secret_ciphertext=NULL, revoked_at=?, revoke_reason=?, updated_at=?
        WHERE session_record_id=? AND actor_id=? AND task_id=? AND status='ACTIVE'
      `).bind(now(), clean(reason, 80), now(), id, actor, task).run();
      return Number(updated?.meta?.changes || 0) === 1
        ? { ok: true, revoked: true }
        : { ok: false, code: 'GOV_PORTAL_SESSION_NOT_ACTIVE' };
    },
    async expire(nowMs = now(), closeSession = null) {
      const expiredRows = await db.prepare(`
        SELECT session_record_id, actor_id, task_id, secret_ciphertext
        FROM core_v2_government_portal_sessions
        WHERE status='ACTIVE' AND (expires_at<=? OR live_view_expires_at<=?)
      `).bind(nowMs, nowMs).all();
      let sessionsClosed = 0;
      let closeFailures = 0;
      if (typeof closeSession === 'function') {
        for (const row of expiredRows?.results || []) {
          try {
            const secret = await decrypt(row.secret_ciphertext, encryptionSecret,
              row.actor_id, row.task_id, row.session_record_id);
            if (secret?.sessionId) {
              const closed = await closeSession(secret.sessionId);
              if (browserCloseAccepted(closed)) sessionsClosed += 1;
              else closeFailures += 1;
            }
          } catch { closeFailures += 1; }
        }
      }
      const result = await db.prepare(`
        UPDATE core_v2_government_portal_sessions
        SET status='EXPIRED', secret_ciphertext=NULL, updated_at=?
        WHERE status='ACTIVE' AND (expires_at<=? OR live_view_expires_at<=?)
      `).bind(nowMs, nowMs, nowMs).run();
      return {
        ok: true, expired: Number(result?.meta?.changes || 0),
        sessionsClosed, closeFailures
      };
    }
  });
}
