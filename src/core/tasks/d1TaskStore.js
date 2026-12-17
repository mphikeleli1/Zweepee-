/**
 * D1 store for Core 2.0 task records. Full records are authenticated-encrypted;
 * only opaque identity, routing, and lifecycle columns remain queryable.
 */
import { encryptCoreRecord, decryptCoreRecord } from '../persistence/encryptedRecord.js';
const TABLE = 'core_v2_tasks';
const IMMUTABLE_TASK_FIELDS = Object.freeze([
  'schemaVersion', 'taskId', 'actorId', 'interpretationId', 'inboundEventId',
  'inboundMessageHash', 'interruptedJourneyId', 'interruptedJourneyVersion',
  'journeyDisposition', 'order', 'intent', 'capabilityId', 'availability',
  'requiresApproval', 'featureIds', 'evidence', 'entities', 'missing'
]);
function assertKey(secret) {
  if (typeof secret !== 'string' || secret.length < 32) throw new TypeError('CORE_STATE_ENCRYPTION_KEY_REQUIRED');
}
async function decode(row, secret) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const record = await decryptCoreRecord(row.record_json, secret, TABLE, row.actor_id, row.task_id);
    if (record?.schemaVersion !== 1 || record.actorId !== row.actor_id ||
        record.taskId !== row.task_id || record.status !== row.status ||
        record.version !== row.version || record.interpretationId !== row.interpretation_id ||
        (record.inboundEventId || null) !== (row.inbound_event_id || null) ||
        (record.inboundMessageHash || null) !== (row.inbound_message_hash || null) ||
        (record.interruptedJourneyId || null) !== (row.interrupted_journey_id || null) ||
        (record.interruptedJourneyVersion ?? null) !== (row.interrupted_journey_version ?? null) ||
        (record.journeyDisposition || 'NONE') !== (row.journey_disposition || 'NONE')) return null;
    return record;
  } catch (_) { return null; }
}
async function sameTaskIdentity(existing, incoming, secret) {
  const decoded = await decode(existing, secret);
  if (!decoded) return false;
  return IMMUTABLE_TASK_FIELDS.every(field => {
    const left = field === 'inboundMessageHash' ? (decoded[field] || null) : decoded[field];
    const right = field === 'inboundMessageHash' ? (incoming[field] || null) : incoming[field];
    return JSON.stringify(left) === JSON.stringify(right);
  });
}
export function createD1TaskStore(db, encryptionSecret) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Cloudflare D1 binding with atomic batch support is required');
  }
  assertKey(encryptionSecret);
  return Object.freeze({
    async createBatch(records) {
      if (!Array.isArray(records) || records.length === 0) return false;
      const existing = await Promise.all(records.map(record => db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      const found = existing.filter(Boolean).length;
      if (found === records.length) {
        return (await Promise.all(existing.map((row, index) => sameTaskIdentity(row, records[index], encryptionSecret)))).every(Boolean);
      }
      if (found !== 0) return false;
      const statements = await Promise.all(records.map(async record => db.prepare(
        `INSERT INTO ${TABLE}
         (task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition,
          capability_id, intent, task_order, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(record.taskId, record.actorId, record.interpretationId, record.inboundEventId,
        record.inboundMessageHash, record.interruptedJourneyId, record.interruptedJourneyVersion,
        record.journeyDisposition, record.capabilityId, record.intent, record.order,
        record.status, record.version,
        await encryptCoreRecord(record, encryptionSecret, TABLE, record.actorId, record.taskId),
        record.createdAt, record.updatedAt)));
      try {
        const results = await db.batch(statements);
        if (Array.isArray(results) && results.length === records.length &&
            results.every(result => Number(result?.meta?.changes || 0) === 1)) return true;
      } catch (_) {}
      const after = await Promise.all(records.map(record => db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      return after.length === records.length && (await Promise.all(after.map((row, index) =>
        row ? sameTaskIdentity(row, records[index], encryptionSecret) : false))).every(Boolean);
    },
    async get(actorId, taskId) {
      const row = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(actorId, taskId).first();
      return decode(row, encryptionSecret);
    },
    async listByActor(actorId) {
      const result = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? ORDER BY created_at ASC, task_order ASC`
      ).bind(actorId).all();
      return Promise.all((result?.results || []).map(row => decode(row, encryptionSecret))).then(rows => rows.filter(Boolean));
    },
    async listByInboundEvent(actorId, inboundEventId) {
      const result = await db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? AND inbound_event_id = ? ORDER BY task_order ASC`
      ).bind(actorId, inboundEventId).all();
      return Promise.all((result?.results || []).map(row => decode(row, encryptionSecret))).then(rows => rows.filter(Boolean));
    },
    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, nextRecord) {
      const ciphertext = await encryptCoreRecord(nextRecord, encryptionSecret, TABLE, actorId, taskId);
      const result = await db.prepare(
        `UPDATE ${TABLE} SET status = ?, version = ?, record_json = ?, updated_at = ?
         WHERE actor_id = ? AND task_id = ? AND version = ? AND status = ?`
      ).bind(nextRecord.status, nextRecord.version, ciphertext, nextRecord.updatedAt,
        actorId, taskId, expectedVersion, expectedStatus).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
