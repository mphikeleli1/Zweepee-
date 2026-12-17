/**
 * D1 persistence adapter for isolated Core 2.0 journeys.
 * Complete records are authenticated-encrypted at rest; indexed columns contain
 * only the minimum lifecycle/ownership fields needed for deterministic queries.
 */
import { encryptCoreRecord, decryptCoreRecord } from '../persistence/encryptedRecord.js';
const TABLE = 'core_v2_journeys';
function assertKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new TypeError('CORE_STATE_ENCRYPTION_KEY_REQUIRED');
}
async function decode(row, secret) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const record = await decryptCoreRecord(row.record_json, secret, TABLE, row.actor_id, row.journey_id);
    if (record?.schemaVersion !== 1 || record.version !== row.version ||
        record.actorId !== row.actor_id || record.journeyId !== row.journey_id ||
        record.taskId !== row.task_id || record.status !== row.status) return null;
    return record;
  } catch (_) { return null; }
}
export function createD1JourneyStore(db, encryptionSecret) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1-compatible database binding is required');
  assertKey(encryptionSecret);
  return Object.freeze({
    async insert(record) {
      const ciphertext = await encryptCoreRecord(record, encryptionSecret, TABLE, record.actorId, record.journeyId);
      const result = await db.prepare(
        `INSERT INTO ${TABLE} (journey_id, actor_id, task_id, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(record.journeyId, record.actorId, record.taskId, record.status, record.version,
        ciphertext, record.createdAt, record.updatedAt).run();
      return Number(result?.meta?.changes || 0) === 1;
    },
    async get(actorId, journeyId) {
      const row = await db.prepare(
        `SELECT actor_id, journey_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? AND journey_id = ? LIMIT 1`
      ).bind(actorId, journeyId).first();
      return decode(row, encryptionSecret);
    },
    async compareAndSwap(actorId, journeyId, expectedVersion, nextRecord) {
      const ciphertext = await encryptCoreRecord(nextRecord, encryptionSecret, TABLE, actorId, journeyId);
      const result = await db.prepare(
        `UPDATE ${TABLE} SET task_id = ?, status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE actor_id = ? AND journey_id = ? AND version = ?`
      ).bind(nextRecord.taskId, nextRecord.status, nextRecord.version, ciphertext,
        nextRecord.updatedAt, actorId, journeyId, expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1;
    },
    async listByActor(actorId) {
      const result = await db.prepare(
        `SELECT actor_id, journey_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? ORDER BY updated_at DESC`
      ).bind(actorId).all();
      return Promise.all((result?.results || []).map(row => decode(row, encryptionSecret))).then(rows => rows.filter(Boolean));
    }
  });
}
