/**
 * Encrypted, actor-scoped Core 2.0 business ledger/profile aggregate.
 *
 * This store is isolated from USERS_KV. It deliberately provides no automatic
 * legacy fallback or dual-write: cutover requires a separately reviewed import
 * and an explicit routing change after parity/reconciliation tests.
 */
import {
  encryptCoreRecord,
  decryptCoreRecord,
  hasCoreRecordEncryptionKey
} from '../persistence/encryptedRecord.js';

const TABLE = 'core_v2_business_state';
const STATUS = 'ACTIVE';

function validRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      record.schemaVersion !== 1 ||
      typeof record.actorId !== 'string' || !record.actorId.trim() || record.actorId.length > 128 ||
      !Number.isSafeInteger(record.version) || record.version < 1 ||
      !record.ledger || typeof record.ledger !== 'object' || Array.isArray(record.ledger) ||
      !record.ledger.seq || typeof record.ledger.seq !== 'object' ||
      !Number.isSafeInteger(record.ledger.seq.QUOTE) || record.ledger.seq.QUOTE < 0 ||
      !Number.isSafeInteger(record.ledger.seq.INVOICE) || record.ledger.seq.INVOICE < 0 ||
      !Array.isArray(record.ledger.docs) || record.ledger.docs.length > 500) return false;
  for (const doc of record.ledger.docs) {
    if (!doc || typeof doc !== 'object' || Array.isArray(doc) ||
        !['QUOTE', 'INVOICE'].includes(doc.kind) ||
        typeof doc.no !== 'string' || !doc.no.trim() ||
        typeof doc.customer !== 'string' || !doc.customer.trim() ||
        typeof doc.total !== 'number' || !Number.isFinite(doc.total) || doc.total < 0 ||
        typeof doc.date !== 'string' ||
        typeof doc.business !== 'string' ||
        typeof doc.text !== 'string' ||
        typeof doc.paid !== 'boolean') return false;
  }
  if (record.profile !== null && (
    !record.profile || typeof record.profile !== 'object' || Array.isArray(record.profile) ||
    typeof record.profile.business !== 'string' || !record.profile.business.trim()
  )) return false;
  return true;
}

function context(record) {
  return {
    table: TABLE,
    actorId: record.actorId,
    recordId: record.actorId,
    version: record.version,
    status: STATUS
  };
}

async function decode(row, secret) {
  if (!row || typeof row.record_json !== 'string') return null;
  const record = await decryptCoreRecord(row.record_json, secret, {
    table: TABLE,
    actorId: row.actor_id,
    recordId: row.actor_id,
    version: row.version,
    status: row.status
  });
  if (!validRecord(record) || record.actorId !== row.actor_id ||
      record.version !== row.version || row.status !== STATUS) return null;
  return record;
}

export function createD1BusinessStateStore(db, { encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }
  if (!hasCoreRecordEncryptionKey(encryptionSecret)) {
    throw new TypeError('Core business-state encryption key is required');
  }

  return Object.freeze({
    async insert(record) {
      if (!validRecord(record) || record.version !== 1) return false;
      const encrypted = await encryptCoreRecord(record, encryptionSecret, context(record));
      if (!encrypted) return false;
      const result = await db.prepare(
        `INSERT INTO ${TABLE}
         (actor_id, status, version, record_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      ).bind(
        record.actorId, STATUS, record.version, encrypted,
        record.createdAt || 0, record.updatedAt || record.createdAt || 0
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async get(actorId) {
      if (typeof actorId !== 'string' || !actorId.trim() || actorId.length > 128) return null;
      const row = await db.prepare(
        `SELECT actor_id, status, version, record_json
         FROM ${TABLE} WHERE actor_id = ? LIMIT 1`
      ).bind(actorId).first();
      return decode(row, encryptionSecret);
    },

    async compareAndSwap(actorId, expectedVersion, nextRecord) {
      if (typeof actorId !== 'string' || !actorId.trim() ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          !validRecord(nextRecord) || nextRecord.actorId !== actorId ||
          nextRecord.version !== expectedVersion + 1) return false;
      const encrypted = await encryptCoreRecord(nextRecord, encryptionSecret, context(nextRecord));
      if (!encrypted) return false;
      const result = await db.prepare(
        `UPDATE ${TABLE}
         SET version = ?, record_json = ?, updated_at = ?
         WHERE actor_id = ? AND status = ? AND version = ?`
      ).bind(
        nextRecord.version, encrypted, nextRecord.updatedAt || 0,
        actorId, STATUS, expectedVersion
      ).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
