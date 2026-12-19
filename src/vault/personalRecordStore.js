const PREFIX = 'mrai-record:v1:';
const EVIDENCE = new Set(['USER_REPORTED', 'PROVIDER_CONFIRMED', 'INFERRED']);
const TYPES = new Set(['PURCHASE', 'RENT', 'INCOME', 'BILL', 'AIRTIME', 'EDUCATION', 'EMPLOYMENT', 'OTHER']);
const MAX_RECORDS = 500;

function encode(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}
function decode(value) {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(normalized), c => c.charCodeAt(0));
}
function cleanActor(value) { return typeof value === 'string' ? value.trim().slice(0, 160) : ''; }
function cleanText(value, max = 240) { return typeof value === 'string' ? value.trim().slice(0, max) : ''; }
async function keys(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('VAULT_DATA_ENCRYPTION_KEY_REQUIRED');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  const hmac = await crypto.subtle.importKey('raw', digest, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const aes = await crypto.subtle.importKey('raw', digest, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return { hmac, aes };
}
async function ownerKey(actor, hmac) {
  return encode(new Uint8Array(await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(actor))));
}
async function seal(value, aes, owner, id) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aad = new TextEncoder().encode('mrai-record:v1:' + owner + ':' + id);
  const plain = new TextEncoder().encode(JSON.stringify(value));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: aad }, aes, plain);
  return PREFIX + encode(new Uint8Array([...iv, ...new Uint8Array(encrypted)]));
}
async function unseal(value, aes, owner, id) {
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) throw new Error('PERSONAL_RECORD_NOT_ENCRYPTED');
  const bytes = decode(value.slice(PREFIX.length));
  const aad = new TextEncoder().encode('mrai-record:v1:' + owner + ':' + id);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: aad }, aes, bytes.slice(12));
  return JSON.parse(new TextDecoder().decode(plain));
}

/**
 * Split a complete export into WhatsApp-safe NDJSON messages. Every record is
 * emitted exactly once; callers send the returned parts after the intro reply.
 */
export function formatPersonalRecordExportMessages(exported, maxChars = 2800) {
  const records = Array.isArray(exported?.records) ? exported.records : [];
  const limit = Math.max(800, Math.min(3000, Number(maxChars) || 2800));
  const lines = records.map(record => JSON.stringify(record));
  const groups = [];
  let current = [];
  let length = 0;
  for (const line of lines) {
    if (line.length + 1 > limit) throw new Error('PERSONAL_RECORD_EXPORT_RECORD_TOO_LARGE');
    if (current.length && length + line.length + 1 > limit) {
      groups.push(current);
      current = [];
      length = 0;
    }
    current.push(line);
    length += line.length + 1;
  }
  if (current.length || !groups.length) groups.push(current);
  const total = groups.length;
  return groups.map((group, index) =>
    `🔐 mrAI personal-records export — part ${index + 1}/${total}\nFormat: NDJSON (one complete JSON record per line)\nEvidence: USER_REPORTED entries are information you supplied, not proof of payment.\n` +
    (group.length ? group.join('\n') : '(No records.)')
  );
}

/**
 * Encrypted, owner-scoped personal records and explicit memory controls.
 * Evidence is always labelled; inferred or user-reported data is never promoted
 * to provider-confirmed evidence by this module.
 */
export function createPersonalRecordStore({ db, encryptionSecret, now = () => Date.now(), uuid = () => crypto.randomUUID() } = {}) {
  if (!db?.prepare) throw new TypeError('VAULT_D1_REQUIRED');
  return Object.freeze({
    async getConsent(actorId) {
      const actor = cleanActor(actorId);
      if (!actor) return { memoryEnabled: false, economicRecordsEnabled: false };
      const { hmac } = await keys(encryptionSecret);
      const owner = await ownerKey(actor, hmac);
      const row = await db.prepare('SELECT memory_enabled, economic_records_enabled FROM mrai_personal_controls WHERE owner_key = ?')
        .bind(owner).first();
      return { memoryEnabled: Number(row?.memory_enabled || 0) === 1, economicRecordsEnabled: Number(row?.economic_records_enabled || 0) === 1 };
    },
    async setConsent(actorId, changes) {
      const actor = cleanActor(actorId);
      if (!actor || !changes || typeof changes !== 'object') return { ok: false, code: 'INVALID_CONTROLS' };
      const { hmac } = await keys(encryptionSecret);
      const owner = await ownerKey(actor, hmac);
      const existing = await db.prepare('SELECT memory_enabled, economic_records_enabled FROM mrai_personal_controls WHERE owner_key = ?').bind(owner).first();
      const memory = changes.memoryEnabled === undefined ? Number(existing?.memory_enabled || 0) : changes.memoryEnabled === true ? 1 : 0;
      const economic = changes.economicRecordsEnabled === undefined ? Number(existing?.economic_records_enabled || 0) : changes.economicRecordsEnabled === true ? 1 : 0;
      await db.prepare(`INSERT INTO mrai_personal_controls (owner_key, memory_enabled, economic_records_enabled, updated_at)
        VALUES (?, ?, ?, ?) ON CONFLICT(owner_key) DO UPDATE SET
        memory_enabled=excluded.memory_enabled, economic_records_enabled=excluded.economic_records_enabled, updated_at=excluded.updated_at`)
        .bind(owner, memory, economic, now()).run();
      return { ok: true, memoryEnabled: !!memory, economicRecordsEnabled: !!economic };
    },
    async add(actorId, input) {
      const actor = cleanActor(actorId);
      if (!actor || !input || typeof input !== 'object') return { ok: false, code: 'INVALID_RECORD' };
      const controls = await this.getConsent(actor);
      if (!controls.memoryEnabled || !controls.economicRecordsEnabled) return { ok: false, code: 'RECORDING_NOT_ENABLED' };
      const type = cleanText(input.type, 32).toUpperCase();
      const evidence = cleanText(input.evidence, 32).toUpperCase();
      const description = cleanText(input.description);
      const amountCents = input.amountCents === undefined || input.amountCents === null ? null : Number(input.amountCents);
      const currency = cleanText(input.currency || 'ZAR', 3).toUpperCase();
      if (!TYPES.has(type) || evidence !== 'USER_REPORTED' || !description ||
          (amountCents !== null && (!Number.isSafeInteger(amountCents) || amountCents < 0)) ||
          !/^[A-Z]{3}$/.test(currency)) return { ok: false, code: 'INVALID_RECORD' };
      const { hmac, aes } = await keys(encryptionSecret);
      const owner = await ownerKey(actor, hmac);
      const recordId = uuid();
      const createdAt = now();
      const payload = { type, evidence, description, amountCents, currency,
        occurredAt: Number.isSafeInteger(input.occurredAt) ? input.occurredAt : createdAt,
        source: cleanText(input.source, 100) || null, createdAt, updatedAt: createdAt };
      const ciphertext = await seal(payload, aes, owner, recordId);
      await db.prepare(`INSERT INTO mrai_personal_records (owner_key, record_id, payload_ciphertext, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)`)
        .bind(owner, recordId, ciphertext, createdAt, createdAt).run();
      return { ok: true, record: { recordId, ...payload } };
    },
    async list(actorId, limit = 100) {
      const actor = cleanActor(actorId);
      if (!actor) return [];
      const { hmac, aes } = await keys(encryptionSecret);
      const owner = await ownerKey(actor, hmac);
      const bounded = Math.max(1, Math.min(200, Number.isSafeInteger(limit) ? limit : 100));
      const rows = await db.prepare('SELECT record_id, payload_ciphertext FROM mrai_personal_records WHERE owner_key = ? ORDER BY created_at DESC LIMIT ?')
        .bind(owner, bounded).all();
      const records = [];
      for (const row of rows?.results || []) records.push({ recordId: row.record_id, ...await unseal(row.payload_ciphertext, aes, owner, row.record_id) });
      return records;
    },
    async correct(actorId, recordId, changes) {
      const actor = cleanActor(actorId);
      if (!actor || typeof recordId !== 'string' || !changes || typeof changes !== 'object') return { ok: false, code: 'INVALID_RECORD' };
      const { hmac, aes } = await keys(encryptionSecret);
      const owner = await ownerKey(actor, hmac);
      const row = await db.prepare('SELECT payload_ciphertext FROM mrai_personal_records WHERE owner_key = ? AND record_id = ?').bind(owner, recordId).first();
      if (!row) return { ok: false, code: 'RECORD_NOT_FOUND' };
      const payload = await unseal(row.payload_ciphertext, aes, owner, recordId);
      if (changes.description !== undefined) {
        const description = cleanText(changes.description);
        if (!description) return { ok: false, code: 'INVALID_RECORD' };
        payload.description = description;
      }
      if (changes.amountCents !== undefined) {
        if (changes.amountCents !== null && (!Number.isSafeInteger(changes.amountCents) || changes.amountCents < 0)) return { ok: false, code: 'INVALID_RECORD' };
        payload.amountCents = changes.amountCents;
      }
      if (changes.evidence !== undefined) {
        return { ok: false, code: 'EVIDENCE_CANNOT_BE_USER_EDITED' };
      }
      payload.updatedAt = now();
      await db.prepare('UPDATE mrai_personal_records SET payload_ciphertext = ?, updated_at = ? WHERE owner_key = ? AND record_id = ?')
        .bind(await seal(payload, aes, owner, recordId), payload.updatedAt, owner, recordId).run();
      return { ok: true, record: { recordId, ...payload } };
    },
    async delete(actorId, recordId) {
      const actor = cleanActor(actorId);
      if (!actor || typeof recordId !== 'string') return { ok: false, code: 'INVALID_RECORD' };
      const { hmac } = await keys(encryptionSecret);
      const owner = await ownerKey(actor, hmac);
      const result = await db.prepare('DELETE FROM mrai_personal_records WHERE owner_key = ? AND record_id = ?').bind(owner, recordId).run();
      return { ok: Number(result?.meta?.changes || 0) === 1 };
    },
    async history(actorId) {
      const records = await this.list(actorId, 200);
      const totals = new Map();
      for (const record of records) {
        if (record.amountCents === null || record.amountCents === undefined) continue;
        const key = record.currency + ':' + record.evidence;
        const current = totals.get(key) || { currency: record.currency, evidence: record.evidence, amountCents: 0, entries: 0 };
        current.amountCents += record.amountCents;
        current.entries += 1;
        totals.set(key, current);
      }
      return {
        recordCount: records.length,
        totals: [...totals.values()],
        latest: records.slice(0, 12).map(({ recordId, type, description, amountCents, currency, evidence, occurredAt }) =>
          ({ recordId, type, description, amountCents, currency, evidence, occurredAt }))
      };
    },
    async export(actorId) {
      const records = await this.list(actorId, 200);
      return { format: 'mrai-personal-records-v1', exportedAt: now(), records };
    },
    async erase(actorId) {
      const actor = cleanActor(actorId);
      if (!actor) return { ok: false, code: 'INVALID_OWNER' };
      const { hmac } = await keys(encryptionSecret);
      const owner = await ownerKey(actor, hmac);
      await db.batch([
        db.prepare('DELETE FROM mrai_personal_records WHERE owner_key = ?').bind(owner),
        db.prepare('DELETE FROM mrai_personal_controls WHERE owner_key = ?').bind(owner)
      ]);
      return { ok: true };
    }
  });
}
