/**
 * D1 persistence adapter for isolated Core 2.0 journeys.
 * Full journey data is encrypted; record_json is a minimal lifecycle envelope.
 */
import { encryptCoreRecord, decryptCoreRecord, requiresCoreRecordEncryption } from '../persistence/recordEncryption.js';
const TABLE = 'core_v2_journeys';
const PREFIX = 'mrai-core-record:v2:';
const context = (record) => ({ table: TABLE, actorId: record.actorId, recordId: record.journeyId, schemaVersion: record.schemaVersion });
const envelope = (record) => ({
  schemaVersion: record.schemaVersion, actorId: record.actorId, journeyId: record.journeyId,
  taskId: record.taskId, status: record.status, version: record.version,
  createdAt: record.createdAt, updatedAt: record.updatedAt
});
async function encode(record, keyRing) {
  if (!keyRing) return { json: JSON.stringify(record), ciphertext: null, keyVersion: null, cryptoVersion: 0 };
  const ciphertext = await encryptCoreRecord(record, context(record), keyRing);
  return { json: JSON.stringify(envelope(record)), ciphertext,
    keyVersion: ciphertext.slice(PREFIX.length).split(':', 1)[0], cryptoVersion: 2 };
}
async function decode(row, keyRing) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const parsed = JSON.parse(row.record_json);
    if (Number(row.record_crypto_version || 0) !== 2) {
      return !keyRing && parsed?.schemaVersion === 1 && parsed.version === row.version &&
        parsed.actorId === row.actor_id && parsed.journeyId === row.journey_id &&
        parsed.taskId === row.task_id && parsed.status === row.status ? parsed : null;
    }
    if (!keyRing || typeof row.record_ciphertext !== 'string' || !row.record_ciphertext.startsWith(PREFIX)) return null;
    const keyVersion = row.record_ciphertext.slice(PREFIX.length).split(':', 1)[0];
    if (row.record_key_version !== keyVersion) return null;
    const opened = await decryptCoreRecord(row.record_ciphertext, {
      table: TABLE, actorId: row.actor_id, recordId: row.journey_id,
      schemaVersion: parsed.schemaVersion
    }, keyRing);
    const record = opened.record;
    if (JSON.stringify(envelope(record)) !== JSON.stringify(parsed) ||
        record?.schemaVersion !== 1 || record.version !== row.version ||
        record.actorId !== row.actor_id || record.journeyId !== row.journey_id ||
        record.taskId !== row.task_id || record.status !== row.status) return null;
    return record;
  } catch (_) { return null; }
}
const SELECT = `SELECT actor_id, journey_id, task_id, status, version, record_json,
  record_ciphertext, record_key_version, record_crypto_version FROM ${TABLE}`;
export function createD1JourneyStore(db, { keyRing = null } = {}) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1-compatible database binding is required');
  return Object.freeze({
    async insert(record) {
      if (!keyRing && requiresCoreRecordEncryption(record)) return false;
      const stored = await encode(record, keyRing);
      const result = await db.prepare(
        `INSERT INTO ${TABLE}
         (journey_id, actor_id, task_id, status, version, record_json, record_ciphertext,
          record_key_version, record_crypto_version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(record.journeyId,record.actorId,record.taskId,record.status,record.version,
        stored.json,stored.ciphertext,stored.keyVersion,stored.cryptoVersion,record.createdAt,record.updatedAt).run();
      return Number(result?.meta?.changes || 0) === 1;
    },
    async get(actorId, journeyId) {
      const row = await db.prepare(`${SELECT} WHERE actor_id=? AND journey_id=? LIMIT 1`).bind(actorId,journeyId).first();
      return decode(row,keyRing);
    },

    /**
     * Bounded, resumable conversion of legacy plaintext rows. This is an
     * explicit maintenance operation; it is never run automatically.
     */
    async migrateLegacyBatch(limit = 25) {
      if (!keyRing) return { ok: false, code: 'CORE_RECORD_ENCRYPTION_KEY_REQUIRED' };
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return { ok: false, code: 'CORE_RECORD_MIGRATION_BATCH_LIMIT_INVALID' };
      }
      const pending = await db.prepare(
        `${SELECT} WHERE record_crypto_version=0 ORDER BY updated_at ASC LIMIT ?`
      ).bind(limit).all();
      const rows = pending?.results || [];
      let migrated = 0;
      let failed = 0;
      for (const row of rows) {
        let record;
        try { record = JSON.parse(row.record_json); } catch (_) { failed += 1; continue; }
        if (!record || record.schemaVersion !== 1 || record.version !== row.version ||
            record.actorId !== row.actor_id || record.journeyId !== row.journey_id ||
            record.taskId !== row.task_id || record.status !== row.status) {
          failed += 1;
          continue;
        }
        const stored = await encode(record,keyRing);
        try {
          const verified = await decryptCoreRecord(stored.ciphertext, context(record), keyRing);
          if (JSON.stringify(verified.record) !== JSON.stringify(record)) { failed += 1; continue; }
        } catch (_) { failed += 1; continue; }
        const update = await db.prepare(
          `UPDATE ${TABLE}
           SET record_json=?, record_ciphertext=?, record_key_version=?, record_crypto_version=2
           WHERE actor_id=? AND journey_id=? AND version=? AND status=?
             AND record_crypto_version=0 AND record_json=?`
        ).bind(stored.json,stored.ciphertext,stored.keyVersion,row.actor_id,row.journey_id,
          row.version,row.status,row.record_json).run();
        if (Number(update?.meta?.changes || 0) === 1) migrated += 1;
        else failed += 1;
      }
      const remaining = await db.prepare(
        `SELECT COUNT(*) AS count FROM ${TABLE} WHERE record_crypto_version=0`
      ).first();
      return { ok: failed === 0, scanned: rows.length, migrated, failed,
        remaining: Number(remaining?.count || 0) };
    },

    async compareAndSwap(actorId, journeyId, expectedVersion, nextRecord) {
      if (!keyRing && requiresCoreRecordEncryption(nextRecord)) return false;
      const stored = await encode(nextRecord,keyRing);
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET task_id=?, status=?, version=?, record_json=?, record_ciphertext=?,
             record_key_version=?, record_crypto_version=?, updated_at=?
         WHERE actor_id=? AND journey_id=? AND version=?`
      ).bind(nextRecord.taskId,nextRecord.status,nextRecord.version,stored.json,stored.ciphertext,
        stored.keyVersion,stored.cryptoVersion,nextRecord.updatedAt,actorId,journeyId,expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1;
    },
    async listByActor(actorId) {
      const result = await db.prepare(`${SELECT} WHERE actor_id=? ORDER BY updated_at DESC`).bind(actorId).all();
      const records = await Promise.all((result?.results || []).map((row) => decode(row,keyRing)));
      if (records.some((record) => !record)) throw new Error('CORE_JOURNEY_PERSISTENCE_RECORD_UNREADABLE');
      return records;
    }
  });
}
