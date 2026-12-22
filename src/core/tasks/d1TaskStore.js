/**
 * D1 store for Core 2.0 task records. Batch creation is atomic.
 */
const TABLE = 'core_v2_tasks';

const IMMUTABLE_TASK_FIELDS = Object.freeze([
  'schemaVersion', 'taskId', 'actorId', 'interpretationId', 'inboundEventId',
  'inboundMessageHash', 'interruptedJourneyId', 'interruptedJourneyVersion',
  'journeyDisposition', 'order', 'intent', 'capabilityId', 'availability',
  'requiresApproval', 'featureIds', 'evidence', 'entities', 'missing'
]);

function sameTaskIdentity(existingJson, incoming) {
  if (typeof existingJson !== 'string') return false;
  try {
    const existing = JSON.parse(existingJson);
    return IMMUTABLE_TASK_FIELDS.every((field) => {
      const left = field === 'inboundMessageHash' ? (existing[field] || null) : existing[field];
      const right = field === 'inboundMessageHash' ? (incoming[field] || null) : incoming[field];
      return JSON.stringify(left) === JSON.stringify(right);
    });
  } catch (_) {
    return false;
  }
}

function decode(row) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const record = JSON.parse(row.record_json);
    if (record?.schemaVersion !== 1 || record.actorId !== row.actor_id ||
        record.taskId !== row.task_id || record.status !== row.status ||
        record.version !== row.version || record.interpretationId !== row.interpretation_id ||
        (record.inboundEventId || null) !== (row.inbound_event_id || null) ||
        (record.inboundMessageHash || null) !== (row.inbound_message_hash || null) ||
        (record.interruptedJourneyId || null) !== (row.interrupted_journey_id || null) ||
        (record.interruptedJourneyVersion ?? null) !== (row.interrupted_journey_version ?? null) ||
        (record.journeyDisposition || 'NONE') !== (row.journey_disposition || 'NONE')) return null;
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
        // A provider may replay the original inbound event after the task has
        // advanced. Accept only the same immutable intent/evidence identity;
        // mutable lifecycle fields are deliberately not reset to PLANNED.
        return existing.every((row, index) => sameTaskIdentity(row.record_json, records[index]));
      }
      if (found !== 0) return false;
      const statements = records.map((record) => db.prepare(
        `INSERT INTO ${TABLE}
         (task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition,
          capability_id, intent, task_order, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        record.taskId, record.actorId, record.interpretationId, record.inboundEventId,
        record.inboundMessageHash, record.interruptedJourneyId, record.interruptedJourneyVersion,
        record.journeyDisposition, record.capabilityId, record.intent, record.order,
        record.status, record.version, JSON.stringify(record), record.createdAt, record.updatedAt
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
        row && sameTaskIdentity(row.record_json, records[index]));
    },

    async get(actorId, taskId) {
      const row = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
           interrupted_journey_id, interrupted_journey_version, journey_disposition,
           status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(actorId, taskId).first();
      return decode(row);
    },

    async listByActor(actorId) {
      const result = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
           interrupted_journey_id, interrupted_journey_version, journey_disposition,
           status, version, record_json
         FROM ${TABLE} WHERE actor_id = ?
         ORDER BY created_at ASC, task_order ASC`
      ).bind(actorId).all();
      const rows = Array.isArray(result?.results) ? result.results : [];
      return rows.map(decode).filter(Boolean);
    },

    async listByInboundEvent(actorId, inboundEventId) {
      const result = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
           interrupted_journey_id, interrupted_journey_version, journey_disposition,
           status, version, record_json
         FROM ${TABLE}
         WHERE actor_id = ? AND inbound_event_id = ?
         ORDER BY task_order ASC`
      ).bind(actorId, inboundEventId).all();
      const rows = Array.isArray(result?.results) ? result.results : [];
      return rows.map(decode).filter(Boolean);
    },

    async compareAndSwapWithResponse(actorId, taskId, expectedVersion, expectedStatus, nextRecord, response) {
      if (!response || response.actorId !== actorId || typeof response.outboxId !== 'string' || !response.outboxId ||
          typeof response.provider !== 'string' || !['GREEN_API', 'META_WEBHOOK'].includes(response.provider) ||
          typeof response.inboundEventId !== 'string' || !response.inboundEventId ||
          typeof response.executionId !== 'string' || !response.executionId ||
          typeof response.recipient !== 'string' || !/^\d{7,15}$/.test(response.recipient) ||
          typeof response.responseText !== 'string' || !response.responseText.trim() ||
          response.responseText.length > 4000 || typeof response.responseHash !== 'string' ||
          !/^[a-f0-9]{64}$/.test(response.responseHash) ||
          nextRecord.status !== 'COMPLETED' || nextRecord.actorId !== actorId ||
          nextRecord.taskId !== taskId || nextRecord.executionId !== response.executionId) return false;
      const update = db.prepare(
        `UPDATE ${TABLE}
         SET status=?, version=?, record_json=?, updated_at=?
         WHERE actor_id=? AND task_id=? AND version=? AND status=?
           AND NOT EXISTS (
             SELECT 1 FROM core_v2_response_outbox o
             WHERE o.actor_id=? AND o.provider=? AND o.inbound_event_id=? AND o.task_id=?
               AND (o.outbox_id<>? OR o.execution_id<>? OR o.recipient<>? OR o.response_hash<>?)
           )`
      ).bind(nextRecord.status,nextRecord.version,JSON.stringify(nextRecord),nextRecord.updatedAt,
        actorId,taskId,expectedVersion,expectedStatus,actorId,response.provider,response.inboundEventId,
        taskId,response.outboxId,response.executionId,response.recipient,response.responseHash);
      const insert = db.prepare(
        `INSERT INTO core_v2_response_outbox
         (outbox_id,actor_id,provider,inbound_event_id,task_id,execution_id,recipient,
          response_text,response_hash,status,created_at,updated_at)
         SELECT ?,t.actor_id,?,?,?,?,?,?,?,'PENDING',?,?
         FROM ${TABLE} t
         WHERE t.actor_id=? AND t.task_id=? AND t.status='COMPLETED'
           AND t.version=? AND json_extract(t.record_json,'$.executionId')=?
         ON CONFLICT(actor_id,provider,inbound_event_id,task_id) DO NOTHING`
      ).bind(response.outboxId,response.provider,response.inboundEventId,taskId,
        response.executionId,response.recipient,response.responseText,response.responseHash,
        nextRecord.updatedAt,nextRecord.updatedAt,actorId,taskId,nextRecord.version,response.executionId);
      try {
        const results = await db.batch([update,insert]);
        if (!Array.isArray(results) || results.length !== 2 ||
            Number(results[0]?.meta?.changes || 0) !== 1) return false;
        const existing = await db.prepare(
          `SELECT outbox_id,execution_id,recipient,response_hash
           FROM core_v2_response_outbox
           WHERE actor_id=? AND provider=? AND inbound_event_id=? AND task_id=? LIMIT 1`
        ).bind(actorId,response.provider,response.inboundEventId,taskId).first();
        return !!existing && existing.outbox_id === response.outboxId &&
          existing.execution_id === response.executionId && existing.recipient === response.recipient &&
          existing.response_hash === response.responseHash;
      } catch (_) {
        return false;
      }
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
