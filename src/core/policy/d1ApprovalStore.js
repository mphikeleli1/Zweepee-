/**
 * D1 persistence adapter for Core 2.0 action approvals.
 * Uses a new isolated table and atomic version-checked updates.
 */

const TABLE = 'core_v2_approvals';

function decode(row) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const record = JSON.parse(row.record_json);
    if (record?.schemaVersion !== 1 || record.version !== row.version || record.status !== row.status ||
        record.actorId !== row.actor_id || record.approvalId !== row.approval_id) return null;
    return record;
  } catch (_) {
    return null;
  }
}

export function createD1ApprovalStore(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }
  return Object.freeze({
    async insert(record) {
      const result = await db.prepare(
        `INSERT INTO ${TABLE}
         (approval_id, actor_id, task_id, action_id, status, version, expires_at, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        record.approvalId, record.actorId, record.taskId, record.actionId,
        record.status, record.version, record.expiresAt, JSON.stringify(record),
        record.createdAt, record.updatedAt || record.createdAt
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async get(actorId, approvalId) {
      const row = await db.prepare(
        `SELECT actor_id, approval_id, status, version, record_json FROM ${TABLE}
         WHERE actor_id = ? AND approval_id = ? LIMIT 1`
      ).bind(actorId, approvalId).first();
      return decode(row);
    },

    async compareAndSwap(actorId, approvalId, expectedVersion, nextRecord) {
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET status = ?, version = ?, record_json = ?, updated_at = ?, consumed_at = ?
         WHERE actor_id = ? AND approval_id = ? AND version = ? AND status = 'PENDING'`
      ).bind(
        nextRecord.status, nextRecord.version, JSON.stringify(nextRecord),
        nextRecord.updatedAt, nextRecord.consumedAt,
        actorId, approvalId, expectedVersion
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
