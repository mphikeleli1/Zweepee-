/**
 * D1 store for Core 2.0 task records. Batch creation is atomic.
 * Complete task payloads are AES-GCM encrypted before entering D1.
 */
import { encryptCoreRecord, decryptCoreRecord, hasCoreRecordEncryptionKey } from '../persistence/encryptedRecord.js';

const TABLE = 'core_v2_tasks';
const recordContext = (record) => ({ table: TABLE, actorId: record.actorId, recordId: record.taskId, version: record.version, status: record.status });

const IMMUTABLE_TASK_FIELDS = Object.freeze([
  'schemaVersion', 'taskId', 'actorId', 'interpretationId', 'inboundEventId',
  'inboundMessageHash', 'interruptedJourneyId', 'interruptedJourneyVersion',
  'journeyDisposition', 'order', 'intent', 'capabilityId', 'availability',
  'requiresApproval', 'featureIds', 'evidence', 'entities', 'missing'
]);

async function sameTaskIdentity(row, incoming, encryptionSecret) {
  const existing = await decryptCoreRecord(row.record_json, encryptionSecret, {
    table: TABLE, actorId: row.actor_id || incoming.actorId,
    recordId: row.task_id || incoming.taskId, version: row.version, status: row.status
  });
  if (!existing) return false;
  return IMMUTABLE_TASK_FIELDS.every((field) => {
    const left = field === 'inboundMessageHash' ? (existing[field] || null) : existing[field];
    const right = field === 'inboundMessageHash' ? (incoming[field] || null) : incoming[field];
    return JSON.stringify(left) === JSON.stringify(right);
  });
}

async function decode(row, encryptionSecret) {
  if (!row || typeof row.record_json !== 'string') return null;
  const record = await decryptCoreRecord(row.record_json, encryptionSecret, { table: TABLE, actorId: row.actor_id, recordId: row.task_id, version: row.version, status: row.status });
  if (!record || record.schemaVersion !== 1 || record.actorId !== row.actor_id ||
      record.taskId !== row.task_id || record.status !== row.status ||
      record.version !== row.version || record.interpretationId !== row.interpretation_id ||
      (record.inboundEventId || null) !== (row.inbound_event_id || null) ||
      (record.inboundMessageHash || null) !== (row.inbound_message_hash || null) ||
      (record.interruptedJourneyId || null) !== (row.interrupted_journey_id || null) ||
      (record.interruptedJourneyVersion ?? null) !== (row.interrupted_journey_version ?? null) ||
      (record.journeyDisposition || 'NONE') !== (row.journey_disposition || 'NONE')) return null;
  return record;
}

export function createD1TaskStore(db, { encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Cloudflare D1 binding with atomic batch support is required');
  }
  if (!hasCoreRecordEncryptionKey(encryptionSecret)) {
    throw new TypeError('Core task and journey encryption key is required');
  }

  return Object.freeze({
    async createBatch(records) {
      if (!Array.isArray(records) || records.length === 0) return false;
      const existing = await Promise.all(records.map((record) => db.prepare(
        `SELECT actor_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      const found = existing.filter(Boolean).length;
      if (found === records.length) {
        return (await Promise.all(existing.map((row, index) =>
          sameTaskIdentity(row, records[index], encryptionSecret)))).every(Boolean);
      }
      if (found !== 0) return false;
      const encryptedRecords = await Promise.all(records.map((record) =>
        encryptCoreRecord(record, encryptionSecret, recordContext(record))));
      if (encryptedRecords.some((value) => !value)) return false;
      const statements = records.map((record, index) => db.prepare(
        `INSERT INTO ${TABLE}
         (task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition,
          capability_id, intent, task_order, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        record.taskId, record.actorId, record.interpretationId, record.inboundEventId,
        record.inboundMessageHash, record.interruptedJourneyId, record.interruptedJourneyVersion,
        record.journeyDisposition, record.capabilityId, record.intent, record.order,
        record.status, record.version, encryptedRecords[index], record.createdAt, record.updatedAt
      ));
      try {
        const results = await db.batch(statements);
        if (Array.isArray(results) && results.length === records.length &&
            results.every((result) => Number(result?.meta?.changes || 0) === 1)) return true;
      } catch (_) {}
      const after = await Promise.all(records.map((record) => db.prepare(
        `SELECT actor_id, task_id, status, version, record_json FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      if (after.length !== records.length || after.some((row) => !row)) return false;
      return (await Promise.all(after.map((row, index) =>
        sameTaskIdentity(row, records[index], encryptionSecret)))).every(Boolean);
    },

    async get(actorId, taskId) {
      const row = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
           interrupted_journey_id, interrupted_journey_version, journey_disposition,
           status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(actorId, taskId).first();
      return decode(row, encryptionSecret);
    },

    async listByActor(actorId) {
      const result = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
           interrupted_journey_id, interrupted_journey_version, journey_disposition,
           status, version, record_json
         FROM ${TABLE} WHERE actor_id = ?
         ORDER BY created_at ASC, task_order ASC`
      ).bind(actorId).all();
      return Promise.all((result?.results || []).map((row) => decode(row, encryptionSecret)))
        .then((records) => records.filter(Boolean));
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
      return Promise.all((result?.results || []).map((row) => decode(row, encryptionSecret)))
        .then((records) => records.filter(Boolean));
    },

    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, nextRecord) {
      const encrypted = await encryptCoreRecord(nextRecord, encryptionSecret, recordContext(nextRecord));
      if (!encrypted) return false;
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE actor_id = ? AND task_id = ? AND version = ? AND status = ?`
      ).bind(
        nextRecord.status, nextRecord.version, encrypted, nextRecord.updatedAt,
        actorId, taskId, expectedVersion, expectedStatus
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
