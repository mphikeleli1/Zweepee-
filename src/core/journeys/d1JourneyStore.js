/**
 * D1 persistence adapter for isolated Core 2.0 journeys.
 * Complete journey payloads are AES-GCM encrypted before entering D1.
 * Existing production session and journey tables are intentionally untouched.
 */
import { encryptCoreRecord, decryptCoreRecord, hasCoreRecordEncryptionKey } from '../persistence/encryptedRecord.js';

const TABLE = 'core_v2_journeys';
const recordContext = (record) => ({ table: TABLE, actorId: record.actorId, recordId: record.journeyId, version: record.version, status: record.status });

async function decode(row, encryptionSecret) {
  if (!row || typeof row.record_json !== 'string') return null;
  const record = await decryptCoreRecord(row.record_json, encryptionSecret, { table: TABLE, actorId: row.actor_id, recordId: row.journey_id, version: row.version, status: row.status });
  if (!record || record.schemaVersion !== 1 || record.version !== row.version ||
      record.actorId !== row.actor_id || record.journeyId !== row.journey_id ||
      record.taskId !== row.task_id || record.status !== row.status) return null;
  return record;
}

export function createD1JourneyStore(db, { encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }
  if (!hasCoreRecordEncryptionKey(encryptionSecret)) {
    throw new TypeError('Core task and journey encryption key is required');
  }

  return Object.freeze({
    async insert(record) {
      const encrypted = await encryptCoreRecord(record, encryptionSecret, recordContext(record));
      if (!encrypted) return false;
      const result = await db.prepare(
        `INSERT INTO ${TABLE} (journey_id, actor_id, task_id, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        record.journeyId, record.actorId, record.taskId, record.status,
        record.version, encrypted, record.createdAt, record.updatedAt
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async get(actorId, journeyId) {
      const row = await db.prepare(
        `SELECT actor_id, journey_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? AND journey_id = ? LIMIT 1`
      ).bind(actorId, journeyId).first();
      return decode(row, encryptionSecret);
    },

    async compareAndSwap(actorId, journeyId, expectedVersion, nextRecord) {
      const encrypted = await encryptCoreRecord(nextRecord, encryptionSecret, recordContext(nextRecord));
      if (!encrypted) return false;
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET task_id = ?, status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE actor_id = ? AND journey_id = ? AND version = ?`
      ).bind(
        nextRecord.taskId, nextRecord.status, nextRecord.version, encrypted,
        nextRecord.updatedAt, actorId, journeyId, expectedVersion
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async listByActor(actorId) {
      const result = await db.prepare(
        `SELECT actor_id, journey_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? ORDER BY updated_at DESC`
      ).bind(actorId).all();
      return Promise.all((result?.results || []).map((row) => decode(row, encryptionSecret)))
        .then((records) => records.filter(Boolean));
    }
  });
}
