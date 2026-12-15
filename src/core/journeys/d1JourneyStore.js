/**
 * D1 persistence adapter for isolated Core 2.0 journeys.
 * Existing production session and journey tables are intentionally untouched.
 */

const TABLE = 'core_v2_journeys';

function decode(row) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const record = JSON.parse(row.record_json);
    if (record?.schemaVersion !== 1 || record.version !== row.version ||\n        record.actorId !== row.actor_id || record.journeyId !== row.journey_id ||\n        record.taskId !== row.task_id || record.status !== row.status) return null;
    return record;
  } catch (_) {
    return null;
  }
}

export function createD1JourneyStore(db) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }

  return Object.freeze({
    async insert(record) {
      const result = await db.prepare(
        `INSERT INTO ${TABLE} (journey_id, actor_id, task_id, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        record.journeyId,
        record.actorId,
        record.taskId,
        record.status,
        record.version,
        JSON.stringify(record),
        record.createdAt,
        record.updatedAt
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async get(actorId, journeyId) {
      const row = await db.prepare(
        `SELECT actor_id, journey_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? AND journey_id = ? LIMIT 1`
      ).bind(actorId, journeyId).first();
      return decode(row);
    },

    async compareAndSwap(actorId, journeyId, expectedVersion, nextRecord) {
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET task_id = ?, status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE actor_id = ? AND journey_id = ? AND version = ?`
      ).bind(
        nextRecord.taskId,
        nextRecord.status,
        nextRecord.version,
        JSON.stringify(nextRecord),
        nextRecord.updatedAt,
        actorId,
        journeyId,
        expectedVersion
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async listByActor(actorId) {
      const result = await db.prepare(
        `SELECT actor_id, journey_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? ORDER BY updated_at DESC`
      ).bind(actorId).all();
      return (result?.results || []).map(decode).filter(Boolean);
    }
  });
}
