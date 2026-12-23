/**
 * D1 store for Core 2.0 task records. Batch creation is atomic.
 *
 * When a server-side key ring is supplied, full task records are encrypted.
 * record_json then contains only the reviewed index envelope required by
 * deduplication, ownership/lifecycle checks and the atomic response outbox.
 */
import { encryptCoreRecord, decryptCoreRecord, requiresCoreRecordEncryption } from '../persistence/recordEncryption.js';

const TABLE = 'core_v2_tasks';
const IMMUTABLE_TASK_FIELDS = Object.freeze([
  'schemaVersion', 'taskId', 'actorId', 'interpretationId', 'inboundEventId',
  'inboundMessageHash', 'interruptedJourneyId', 'interruptedJourneyVersion',
  'journeyDisposition', 'order', 'intent', 'capabilityId', 'availability',
  'requiresApproval', 'featureIds', 'evidence', 'entities', 'missing'
]);
const PREFIX = 'mrai-core-record:v2:';

function taskContext(record) {
  return { table: TABLE, actorId: record.actorId, recordId: record.taskId, schemaVersion: record.schemaVersion };
}
function taskEnvelope(record) {
  return {
    schemaVersion: record.schemaVersion, taskId: record.taskId, actorId: record.actorId,
    interpretationId: record.interpretationId, inboundEventId: record.inboundEventId || null,
    inboundMessageHash: record.inboundMessageHash || null,
    interruptedJourneyId: record.interruptedJourneyId || null,
    interruptedJourneyVersion: record.interruptedJourneyVersion ?? null,
    journeyDisposition: record.journeyDisposition || 'NONE',
    status: record.status, version: record.version,
    executionId: record.executionId || null,
    createdAt: record.createdAt, updatedAt: record.updatedAt
  };
}
async function encode(record, keyRing) {
  if (!keyRing) return { json: JSON.stringify(record), ciphertext: null, keyVersion: null, cryptoVersion: 0 };
  const ciphertext = await encryptCoreRecord(record, taskContext(record), keyRing);
  const keyVersion = ciphertext.slice(PREFIX.length).split(':', 1)[0];
  return { json: JSON.stringify(taskEnvelope(record)), ciphertext, keyVersion, cryptoVersion: 2 };
}
async function decode(row, keyRing) {
  if (!row || typeof row.record_json !== 'string') return null;
  try {
    const envelope = JSON.parse(row.record_json);
    if (Number(row.record_crypto_version || 0) !== 2) {
      return !keyRing && envelope?.schemaVersion === 1 && envelope.actorId === row.actor_id &&
        envelope.taskId === row.task_id && envelope.status === row.status && envelope.version === row.version
        ? envelope : null;
    }
    if (!keyRing || typeof row.record_ciphertext !== 'string' || !row.record_ciphertext.startsWith(PREFIX)) return null;
    const keyVersion = row.record_ciphertext.slice(PREFIX.length).split(':', 1)[0];
    if (row.record_key_version !== keyVersion) return null;
    const opened = await decryptCoreRecord(row.record_ciphertext, {
      table: TABLE, actorId: row.actor_id, recordId: row.task_id,
      schemaVersion: envelope.schemaVersion
    }, keyRing);
    const record = opened.record;
    if (JSON.stringify(taskEnvelope(record)) !== JSON.stringify(envelope) ||
        record?.schemaVersion !== 1 || record.actorId !== row.actor_id ||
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
async function sameTaskIdentity(existing, incoming, keyRing) {
  let record;
  if (!keyRing && typeof existing?.record_json === 'string') {
    try { record = JSON.parse(existing.record_json); } catch (_) { return false; }
  } else {
    record = await decode(existing, keyRing);
  }
  return !!record && IMMUTABLE_TASK_FIELDS.every((field) => {
    const left = field === 'inboundMessageHash' ? (record[field] || null) : record[field];
    const right = field === 'inboundMessageHash' ? (incoming[field] || null) : incoming[field];
    return JSON.stringify(left) === JSON.stringify(right);
  });
}
const SELECT = `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
  interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version,
  record_json, record_ciphertext, record_key_version, record_crypto_version FROM ${TABLE}`;

export function createD1TaskStore(db, { keyRing = null } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Cloudflare D1 binding with atomic batch support is required');
  }
  return Object.freeze({
    async createBatch(records) {
      if (!Array.isArray(records) || records.length === 0) return false;
      if (!keyRing && records.some((record) => requiresCoreRecordEncryption(record))) return false;
      const existing = await Promise.all(records.map((record) => db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version,
          record_json, record_ciphertext, record_key_version, record_crypto_version
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      const found = existing.filter(Boolean).length;
      if (found === records.length) {
        return (await Promise.all(existing.map((row, index) => sameTaskIdentity(row, records[index], keyRing)))).every(Boolean);
      }
      if (found !== 0) return false;
      const encoded = await Promise.all(records.map((record) => encode(record, keyRing)));
      const statements = records.map((record, index) => {
        const stored = encoded[index];
        return db.prepare(
          `INSERT INTO ${TABLE}
           (task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
            interrupted_journey_id, interrupted_journey_version, journey_disposition,
            capability_id, intent, task_order, status, version, record_json, record_ciphertext,
            record_key_version, record_crypto_version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          record.taskId, record.actorId, record.interpretationId, record.inboundEventId,
          record.inboundMessageHash, record.interruptedJourneyId, record.interruptedJourneyVersion,
          record.journeyDisposition, record.capabilityId, record.intent, record.order,
          record.status, record.version, stored.json, stored.ciphertext, stored.keyVersion,
          stored.cryptoVersion, record.createdAt, record.updatedAt
        );
      });
      try {
        const results = await db.batch(statements);
        if (Array.isArray(results) && results.length === records.length &&
            results.every((result) => Number(result?.meta?.changes || 0) === 1)) return true;
      } catch (_) {}
      const after = await Promise.all(records.map((record) => db.prepare(
        `SELECT task_id, actor_id, interpretation_id, inbound_event_id, inbound_message_hash,
          interrupted_journey_id, interrupted_journey_version, journey_disposition, status, version,
          record_json, record_ciphertext, record_key_version, record_crypto_version
         FROM ${TABLE} WHERE actor_id = ? AND task_id = ? LIMIT 1`
      ).bind(record.actorId, record.taskId).first()));
      return after.length === records.length &&
        (await Promise.all(after.map((row, index) => row && sameTaskIdentity(row, records[index], keyRing)))).every(Boolean);
    },
    async get(actorId, taskId) {
      const row = await db.prepare(`${SELECT} WHERE actor_id = ? AND task_id = ? LIMIT 1`).bind(actorId, taskId).first();
      return decode(row, keyRing);
    },
    async listByActor(actorId) {
      const result = await db.prepare(`${SELECT} WHERE actor_id = ? ORDER BY created_at ASC, task_order ASC`).bind(actorId).all();
      const records = await Promise.all((result?.results || []).map((row) => decode(row, keyRing)));
      if (records.some((record) => !record)) throw new Error('CORE_TASK_PERSISTENCE_RECORD_UNREADABLE');
      return records;
    },
    async listByInboundEvent(actorId, inboundEventId) {
      const result = await db.prepare(`${SELECT} WHERE actor_id = ? AND inbound_event_id = ? ORDER BY task_order ASC`).bind(actorId, inboundEventId).all();
      const records = await Promise.all((result?.results || []).map((row) => decode(row, keyRing)));
      if (records.some((record) => !record)) throw new Error('CORE_TASK_PERSISTENCE_RECORD_UNREADABLE');
      return records;
    },

    /**
     * Bounded, resumable conversion of legacy plaintext rows. This is an
     * explicit maintenance operation; it is never run automatically.
     */
    async migrateLegacyBatch(limit = 25) {
      if (!keyRing) return { ok: false, code: 'CORE_RECORD_ENCRYPTION_KEY_REQUIRED' };
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return { ok: false, code: 'CORE_RECORD_MIGRATION_BATCH_LIMIT_INVALID' };
      }
      const pending = await db.prepare(
        `${SELECT} WHERE record_crypto_version=0 ORDER BY created_at ASC, task_order ASC LIMIT ?`
      ).bind(limit).all();
      const rows = pending?.results || [];
      let migrated = 0;
      let failed = 0;
      for (const row of rows) {
        let record;
        try { record = JSON.parse(row.record_json); } catch (_) { failed += 1; continue; }
        if (!record || record.schemaVersion !== 1 || record.actorId !== row.actor_id ||
            record.taskId !== row.task_id || record.status !== row.status ||
            record.version !== row.version || record.interpretationId !== row.interpretation_id ||
            (record.inboundEventId || null) !== (row.inbound_event_id || null) ||
            (record.inboundMessageHash || null) !== (row.inbound_message_hash || null) ||
            (record.interruptedJourneyId || null) !== (row.interrupted_journey_id || null) ||
            (record.interruptedJourneyVersion ?? null) !== (row.interrupted_journey_version ?? null) ||
            (record.journeyDisposition || 'NONE') !== (row.journey_disposition || 'NONE')) {
          failed += 1;
          continue;
        }
        const stored = await encode(record, keyRing);
        try {
          const verified = await decryptCoreRecord(stored.ciphertext, taskContext(record), keyRing);
          if (JSON.stringify(verified.record) !== JSON.stringify(record)) { failed += 1; continue; }
        } catch (_) { failed += 1; continue; }
        const update = await db.prepare(
          `UPDATE ${TABLE}
           SET record_json=?, record_ciphertext=?, record_key_version=?, record_crypto_version=2
           WHERE actor_id=? AND task_id=? AND version=? AND status=?
             AND record_crypto_version=0 AND record_json=?`
        ).bind(stored.json,stored.ciphertext,stored.keyVersion,row.actor_id,row.task_id,
          row.version,row.status,row.record_json).run();
        if (Number(update?.meta?.changes || 0) === 1) migrated += 1;
        else failed += 1;
      }
      const remaining = await db.prepare(
        `SELECT COUNT(*) AS count FROM ${TABLE} WHERE record_crypto_version=0`
      ).first();
      return { ok: failed === 0, scanned: rows.length, migrated, failed,
        remaining: Number(remaining?.count || 0) };
    },

    async compareAndSwapWithResponse(actorId, taskId, expectedVersion, expectedStatus, nextRecord, response) {
      if (!keyRing && requiresCoreRecordEncryption(nextRecord)) return false;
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
      const stored = await encode(nextRecord, keyRing);
      const update = db.prepare(
        `UPDATE ${TABLE}
         SET status=?, version=?, record_json=?, record_ciphertext=?, record_key_version=?,
             record_crypto_version=?, updated_at=?
         WHERE actor_id=? AND task_id=? AND version=? AND status=?
           AND NOT EXISTS (
             SELECT 1 FROM core_v2_response_outbox o
             WHERE o.actor_id=? AND o.provider=? AND o.inbound_event_id=? AND o.task_id=?
               AND (o.outbox_id<>? OR o.execution_id<>? OR o.recipient<>? OR o.response_hash<>?)
           )`
      ).bind(nextRecord.status,nextRecord.version,stored.json,stored.ciphertext,stored.keyVersion,
        stored.cryptoVersion,nextRecord.updatedAt,actorId,taskId,expectedVersion,expectedStatus,
        actorId,response.provider,response.inboundEventId,taskId,response.outboxId,response.executionId,
        response.recipient,response.responseHash);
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
          `SELECT outbox_id,execution_id,recipient,response_hash FROM core_v2_response_outbox
           WHERE actor_id=? AND provider=? AND inbound_event_id=? AND task_id=? LIMIT 1`
        ).bind(actorId,response.provider,response.inboundEventId,taskId).first();
        return !!existing && existing.outbox_id === response.outboxId &&
          existing.execution_id === response.executionId && existing.recipient === response.recipient &&
          existing.response_hash === response.responseHash;
      } catch (_) { return false; }
    },
    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, nextRecord) {
      if (!keyRing && nextRecord?.capabilityId === 'employment.worklife') return false;
      const stored = await encode(nextRecord, keyRing);
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET status=?, version=?, record_json=?, record_ciphertext=?, record_key_version=?,
             record_crypto_version=?, updated_at=?
         WHERE actor_id=? AND task_id=? AND version=? AND status=?`
      ).bind(nextRecord.status,nextRecord.version,stored.json,stored.ciphertext,stored.keyVersion,
        stored.cryptoVersion,nextRecord.updatedAt,actorId,taskId,expectedVersion,expectedStatus).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
