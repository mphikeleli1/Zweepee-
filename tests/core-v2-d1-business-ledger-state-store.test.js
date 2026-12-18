import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1BusinessLedgerStateStore } from '../src/core/business/d1BusinessLedgerStateStore.js';
import { encryptCoreRecord } from '../src/core/persistence/encryptedRecord.js';

const KEY = 'test-only-business-ledger-key-123456789';
const record = (overrides = {}) => ({
  schemaVersion: 1, businessId: 'business-1', organizationId: 'org-1', version: 1,
  ledger: { seq: { QUOTE: 0, INVOICE: 0 }, docs: [] }, profile: null,
  createdAt: 10, updatedAt: 10, ...overrides
});
const ctx = r => ({
  table: 'core_v2_business_ledger_state', actorId: r.businessId,
  recordId: r.organizationId + ':' + r.businessId, version: r.version, status: 'ACTIVE'
});
function fakeDb({ row = null, changes = 1 } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return { bind(...values) {
        return {
          async run() { calls.push({ kind: 'run', sql, values }); return { meta: { changes } }; },
          async first() { calls.push({ kind: 'first', sql, values }); return row; }
        };
      }};
    }
  };
}

test('business ledger state is encrypted and inserted only for an active business in its organisation', async () => {
  const db = fakeDb();
  assert.equal(await createD1BusinessLedgerStateStore(db, { encryptionSecret: KEY }).insert(record()), true);
  const call = db.calls[0];
  assert.match(call.sql, /INSERT INTO core_v2_business_ledger_state/);
  assert.match(call.sql, /core_v2_businesses/);
  assert.equal(call.values[0], 'business-1');
  assert.equal(call.values[1], 'org-1');
  assert.equal(call.values[4].startsWith('core:v2:'), true);
  assert.equal(call.values[4].includes('business-1'), false);
});

test('business ledger reads bind both business and organisation identity', async () => {
  const r = record();
  const encrypted = await encryptCoreRecord(r, KEY, ctx(r));
  const row = { business_id: r.businessId, organization_id: r.organizationId,
    status: 'ACTIVE', version: 1, record_json: encrypted };
  const store = createD1BusinessLedgerStateStore(fakeDb({ row }), { encryptionSecret: KEY });
  assert.deepEqual(await store.get('business-1', 'org-1'), r);
  const wrongOrganizationStore = createD1BusinessLedgerStateStore(fakeDb(), { encryptionSecret: KEY });
  assert.equal(await wrongOrganizationStore.get('business-1', 'org-other'), null);
  const tampered = createD1BusinessLedgerStateStore(fakeDb({
    row: { ...row, organization_id: 'org-other' }
  }), { encryptionSecret: KEY });
  assert.equal(await tampered.get('business-1', 'org-other'), null);
});

test('business ledger compare-and-swap is fenced by business, organisation and exact version', async () => {
  const db = fakeDb({ changes: 1 });
  const next = record({ version: 2, updatedAt: 20 });
  assert.equal(await createD1BusinessLedgerStateStore(db, { encryptionSecret: KEY })
    .compareAndSwap('business-1', 'org-1', 1, next), true);
  const call = db.calls[0];
  assert.match(call.sql, /WHERE business_id = \? AND organization_id = \? AND status = \? AND version = \?/);
  assert.deepEqual(call.values.slice(-4), ['business-1', 'org-1', 'ACTIVE', 1]);
});

test('business ledger rejects cross-business, cross-organisation, stale and malformed writes', async () => {
  const store = createD1BusinessLedgerStateStore(fakeDb(), { encryptionSecret: KEY });
  assert.equal(await store.insert(record({ version: 2 })), false);
  assert.equal(await store.compareAndSwap('business-2', 'org-1', 1, record({ version: 2 })), false);
  assert.equal(await store.compareAndSwap('business-1', 'org-2', 1, record({ version: 2 })), false);
  assert.equal(await store.compareAndSwap('business-1', 'org-1', 1, record({ version: 3 })), false);
  assert.equal(await store.insert(record({ ledger: { seq: {}, docs: [] } })), false);
});

test('business ledger fails closed on wrong key, legacy plaintext and row metadata tampering', async () => {
  const r = record();
  const encrypted = await encryptCoreRecord(r, KEY, ctx(r));
  const row = { business_id: r.businessId, organization_id: r.organizationId,
    status: 'ACTIVE', version: 1, record_json: encrypted };
  assert.equal(await createD1BusinessLedgerStateStore(fakeDb({ row }), {
    encryptionSecret: 'wrong-business-ledger-key-123456789'
  }).get('business-1', 'org-1'), null);
  assert.equal(await createD1BusinessLedgerStateStore(fakeDb({
    row: { ...row, record_json: JSON.stringify(r) }
  }), { encryptionSecret: KEY }).get('business-1', 'org-1'), null);
  assert.equal(await createD1BusinessLedgerStateStore(fakeDb({
    row: { ...row, version: 2 }
  }), { encryptionSecret: KEY }).get('business-1', 'org-1'), null);
});

test('business ledger store requires D1 and encryption key', () => {
  assert.throws(() => createD1BusinessLedgerStateStore(null, { encryptionSecret: KEY }), /D1-compatible/);
  assert.throws(() => createD1BusinessLedgerStateStore(fakeDb()), /encryption key is required/);
});
