/**
 * D1 persistence adapter for Core 2.0 action approvals.
 * Complete records are authenticated-encrypted at rest.
 */
import { encryptCoreRecord, decryptCoreRecord } from '../persistence/encryptedRecord.js';
const TABLE = 'core_v2_approvals';
function assertKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new TypeError('CORE_STATE_ENCRYPTION_KEY_REQUIRED');
}
async function decode(row, secret) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const record = await decryptCoreRecord(row.record_json, secret, TABLE, row.actor_id, row.approval_id);
    if (record?.schemaVersion !== 1 || record.version !== row.version || record.status !== row.status ||
        record.actorId !== row.actor_id || record.approvalId !== row.approval_id) return null;
    return record;
  } catch (_) { return null; }
}
export function createD1ApprovalStore(db, encryptionSecret) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('A D1-compatible database binding is required');
  assertKey(encryptionSecret);
  return Object.freeze({
    async insert(record) {
      const ciphertext = await encryptCoreRecord(record, encryptionSecret, TABLE, record.actorId, record.approvalId);
      const result = await db.prepare(
        `INSERT INTO ${TABLE} (approval_id, actor_id, task_id, action_id, status, version, expires_at, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(record.approvalId, record.actorId, record.taskId, record.actionId, record.status,
        record.version, record.expiresAt, ciphertext, record.createdAt, record.updatedAt || record.createdAt).run();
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
      const ciphertext = await encryptCoreRecord(nextRecord, encryptionSecret, TABLE, actorId, approvalId);
      const result = await db.prepare(
        `UPDATE ${TABLE} SET status = ?, version = ?, record_json = ?, updated_at = ?, consumed_at = ?
         WHERE actor_id = ? AND approval_id = ? AND version = ? AND status = 'PENDING'`
      ).bind(nextRecord.status, nextRecord.version, ciphertext, nextRecord.updatedAt,
        nextRecord.consumedAt, actorId, approvalId, expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
