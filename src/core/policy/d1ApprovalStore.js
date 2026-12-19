/**
 * D1 persistence adapter for Core action approvals.
 * The complete approval record is AES-GCM encrypted and authenticated against
 * actor, approval ID, version and status. Indexed columns remain queryable.
 */
import { encryptCoreRecord, decryptCoreRecord, hasCoreRecordEncryptionKey } from '../persistence/encryptedRecord.js';

const TABLE = 'core_v2_approvals';
const context = record => ({
  table: TABLE, actorId: record.actorId, recordId: record.approvalId,
  version: record.version, status: record.status
});

async function decode(row, encryptionSecret) {
  if (!row || typeof row.record_json !== 'string') return null;
  const record = await decryptCoreRecord(row.record_json, encryptionSecret, {
    table: TABLE, actorId: row.actor_id, recordId: row.approval_id,
    version: row.version, status: row.status
  });
  if (!record || record.schemaVersion !== 1 || record.version !== row.version ||
      record.status !== row.status || record.actorId !== row.actor_id ||
      record.approvalId !== row.approval_id) return null;
  return record;
}

export function createD1ApprovalStore(db, { encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }
  if (!hasCoreRecordEncryptionKey(encryptionSecret)) {
    throw new TypeError('Core approval encryption key is required');
  }
  return Object.freeze({
    async insert(record) {
      const encrypted = await encryptCoreRecord(record, encryptionSecret, context(record));
      if (!encrypted) return false;
      const result = await db.prepare(
        `INSERT INTO ${TABLE}
         (approval_id, actor_id, task_id, action_id, status, version, expires_at, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        record.approvalId, record.actorId, record.taskId, record.actionId,
        record.status, record.version, record.expiresAt, encrypted,
        record.createdAt, record.updatedAt || record.createdAt
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async get(actorId, approvalId) {
      const row = await db.prepare(
        `SELECT actor_id, approval_id, status, version, record_json FROM ${TABLE}
         WHERE actor_id = ? AND approval_id = ? LIMIT 1`
      ).bind(actorId, approvalId).first();
      return decode(row, encryptionSecret);
    },

    async compareAndSwap(actorId, approvalId, expectedVersion, nextRecord) {
      const encrypted = await encryptCoreRecord(nextRecord, encryptionSecret, context(nextRecord));
      if (!encrypted) return false;
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET status = ?, version = ?, record_json = ?, updated_at = ?, consumed_at = ?
         WHERE actor_id = ? AND approval_id = ? AND version = ? AND status = 'PENDING'`
      ).bind(
        nextRecord.status, nextRecord.version, encrypted,
        nextRecord.updatedAt, nextRecord.consumedAt,
        actorId, approvalId, expectedVersion
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
