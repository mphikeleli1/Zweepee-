/**
 * D1 store for Core 2.0 task records. Batch creation is atomic.
 */
const TABLE = 'core_v2_tasks';

function decode(row) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const record = JSON.parse(row.record_json);
    if (record?.schemaVersion !== 1 || record.actorId !== row.actor_id ||
        record.taskId !== row.task_id || record.status !== row.status ||
        record.version !== row.version || record.interpretationId !== row.interpretation_id) return null;
    return record;
  } catch (_) {
    return null;
  }
}

export function createD1TaskStore(db) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Cloudflare D1 binding with atomic batch support is required');
  }
  return Object.freeze({
    async createBatch(records) {
      if (!Array.isArray(records) || records.length === 0) return false;
      const existing = await Promise.all(records.map((record) => db.prepare(
        `SELECT record_json FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      const found = existing.filter(Boolean).length;
      if (found === records.length) {
        return existing.every((row, index) => row.record_json === JSON.stringify(records[index]));
      }
      if (found !== 0) return false;
      const statements = records.map((record) => db.prepare(
        `INSERT INTO ${TABLE}
         (task_id, actor_id, interpretation_id, capability_id, intent, task_order, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        record.taskId, record.actorId, record.interpretationId, record.capabilityId,
        record.intent, record.order, record.status, record.version,
        JSON.stringify(record), record.createdAt, record.updatedAt
      ));
      try {
        const results = await db.batch(statements);
        if (Array.isArray(results) && results.length === records.length &&
            results.every((result) => Number(result?.meta?.changes || 0) === 1)) return true;
      } catch (_) {}
      // A concurrent retry may have won the unique-key race. Accept only an exact full-batch match.
      const after = await Promise.all(records.map((record) => db.prepare(
        `SELECT record_json FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      return after.length === records.length && after.every((row, index) =>
        row?.record_json === JSON.stringify(records[index]));
    },

    async get(actorId, taskId) {
      const row = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(actorId, taskId).first();
      return decode(row);
    },

    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, nextRecord) {
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE actor_id = ? AND task_id = ? AND version = ? AND status = ?`
      ).bind(
        nextRecord.status, nextRecord.version, JSON.stringify(nextRecord), nextRecord.updatedAt,
        actorId, taskId, expectedVersion, expectedStatus
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
