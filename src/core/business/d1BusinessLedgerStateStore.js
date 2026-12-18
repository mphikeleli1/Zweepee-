/**
 * Encrypted business-owned ledger/profile state for multi-business organisations.
 * A business is the isolation boundary; an actor may have authority over several
 * business records through the organisation authority store.
 */
import {
  encryptCoreRecord,
  decryptCoreRecord,
  hasCoreRecordEncryptionKey
} from '../persistence/encryptedRecord.js';

const TABLE = 'core_v2_business_ledger_state';
const STATUS = 'ACTIVE';
const ID = /^[A-Za-z0-9:_-]{1,128}$/;

function validRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record) ||
      record.schemaVersion !== 1 || !ID.test(record.businessId || '') ||
      !ID.test(record.organizationId || '') ||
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
        typeof doc.date !== 'string' || typeof doc.business !== 'string' ||
        typeof doc.text !== 'string' || typeof doc.paid !== 'boolean') return false;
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
    actorId: record.businessId,
    recordId: record.organizationId + ':' + record.businessId,
    version: record.version,
    status: STATUS
  };
}

async function decode(row, secret) {
  if (!row || typeof row.record_json !== 'string') return null;
  const record = await decryptCoreRecord(row.record_json, secret, {
    table: TABLE,
    actorId: row.business_id,
    recordId: row.organization_id + ':' + row.business_id,
    version: row.version,
    status: row.status
  });
  if (!validRecord(record) || record.businessId !== row.business_id ||
      record.organizationId !== row.organization_id ||
      record.version !== row.version || row.status !== STATUS) return null;
  return record;
}

export function createD1BusinessLedgerStateStore(db, { encryptionSecret } = {}) {
  if (!db || typeof db.prepare !== 'function') {
    throw new TypeError('A D1-compatible database binding is required');
  }
  if (!hasCoreRecordEncryptionKey(encryptionSecret)) {
    throw new TypeError('Core business-ledger encryption key is required');
  }

  return Object.freeze({
    async insert(record) {
      if (!validRecord(record) || record.version !== 1) return false;
      const encrypted = await encryptCoreRecord(record, encryptionSecret, context(record));
      if (!encrypted) return false;
      const result = await db.prepare(`INSERT INTO ${TABLE}
        (business_id, organization_id, status, version, record_json, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?
        WHERE EXISTS (SELECT 1 FROM core_v2_businesses
          WHERE business_id = ? AND organization_id = ? AND status = 'ACTIVE')`)
        .bind(record.businessId, record.organizationId, STATUS, record.version, encrypted,
          record.createdAt || 0, record.updatedAt || record.createdAt || 0,
          record.businessId, record.organizationId).run();
      return Number(result?.meta?.changes || 0) === 1;
    },

    async get(businessId, organizationId) {
      if (!ID.test(businessId || '') || !ID.test(organizationId || '')) return null;
      const row = await db.prepare(`SELECT business_id, organization_id, status, version, record_json
        FROM ${TABLE} WHERE business_id = ? AND organization_id = ? LIMIT 1`)
        .bind(businessId, organizationId).first();
      return decode(row, encryptionSecret);
    },

    async compareAndSwap(businessId, organizationId, expectedVersion, nextRecord) {
      if (!ID.test(businessId || '') || !ID.test(organizationId || '') ||
          !Number.isSafeInteger(expectedVersion) || expectedVersion < 1 ||
          !validRecord(nextRecord) || nextRecord.businessId !== businessId ||
          nextRecord.organizationId !== organizationId ||
          nextRecord.version !== expectedVersion + 1) return false;
      const encrypted = await encryptCoreRecord(nextRecord, encryptionSecret, context(nextRecord));
      if (!encrypted) return false;
      const result = await db.prepare(`UPDATE ${TABLE}
        SET version = ?, record_json = ?, updated_at = ?
        WHERE business_id = ? AND organization_id = ? AND status = ? AND version = ?`)
        .bind(nextRecord.version, encrypted, nextRecord.updatedAt || 0,
          businessId, organizationId, STATUS, expectedVersion).run();
      return Number(result?.meta?.changes || 0) === 1;
    }
  });
}
