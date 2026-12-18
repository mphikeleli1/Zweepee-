import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1BusinessStateStore } from '../src/core/business/d1BusinessStateStore.js';
import { encryptCoreRecord } from '../src/core/persistence/encryptedRecord.js';

const KEY = 'test-only-core-record-encryption-key-123456';
const state = (overrides = {}) => ({
  schemaVersion: 1,
  actorId: 'wa:1',
  version: 1,
  ledger: { seq: { QUOTE: 0, INVOICE: 0 }, docs: [] },
  profile: null,
  createdAt: 10,
  updatedAt: 10,
  ...overrides
});
const context = (record) => ({
  table: 'core_v2_business_state',
  actorId: record.actorId,
  recordId: record.actorId,
  version: record.version,
  status: 'ACTIVE'
});

function fakeDb({ changes = 1, row = null } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() { calls.push({ sql, values }); return { meta: { changes } }; },
            async first() { calls.push({ sql, values }); return row; }
          };
        }
      };
    }
  };
}

test('Core business state is encrypted before insert and remains separate from USERS_KV', async () => {
  const db = fakeDb();
  const record = state({ profile: { business: 'Example Traders', vat: 'No' } });
  assert.equal(await createD1BusinessStateStore(db, { encryptionSecret: KEY }).insert(record), true);
  assert.match(db.calls[0].sql, /INSERT INTO core_v2_business_state/);
  assert.equal(db.calls[0].values[0], 'wa:1');
  assert.equal(db.calls[0].values[3].startsWith('core:v2:'), true);
  assert.equal(db.calls[0].values[3].includes('Example Traders'), false);
});

test('Core business state reads only a matching actor, version and encrypted row', async () => {
  const record = state({ profile: { business: 'Example Traders' } });
  const encrypted = await encryptCoreRecord(record, KEY, context(record));
  const row = { actor_id: 'wa:1', status: 'ACTIVE', version: 1, record_json: encrypted };
  assert.deepEqual(await createD1BusinessStateStore(fakeDb({ row }), { encryptionSecret: KEY }).get('wa:1'), record);
  assert.equal(await createD1BusinessStateStore(fakeDb({ row: { ...row, actor_id: 'wa:other' } }), { encryptionSecret: KEY }).get('wa:1'), null);
  assert.equal(await createD1BusinessStateStore(fakeDb({ row: { ...row, version: 2 } }), { encryptionSecret: KEY }).get('wa:1'), null);
  assert.equal(await createD1BusinessStateStore(fakeDb({ row: { ...row, status: 'DELETED' } }), { encryptionSecret: KEY }).get('wa:1'), null);
});

test('Core business state CAS binds owner and exact prior version', async () => {
  const db = fakeDb({ changes: 1 });
  const next = state({
    version: 2,
    ledger: { seq: { QUOTE: 0, INVOICE: 1 }, docs: [{ no: 'INV-0001', kind: 'INVOICE', customer: 'Customer', total: 100, date: '2026-12-18', business: 'Example Traders', text: 'Invoice', paid: false }] },
    updatedAt: 20
  });
  assert.equal(await createD1BusinessStateStore(db, { encryptionSecret: KEY }).compareAndSwap('wa:1', 1, next), true);
  assert.match(db.calls[0].sql, /WHERE actor_id = \? AND status = \? AND version = \?/);
  assert.deepEqual(db.calls[0].values.slice(-3), ['wa:1', 'ACTIVE', 1]);
});

test('Core business state rejects stale, cross-owner, skipped-version and malformed writes', async () => {
  const store = createD1BusinessStateStore(fakeDb({ changes: 0 }), { encryptionSecret: KEY });
  assert.equal(await store.compareAndSwap('wa:1', 1, state({ version: 2 })), false);
  assert.equal(await createD1BusinessStateStore(fakeDb(), { encryptionSecret: KEY }).compareAndSwap('wa:other', 1, state({ version: 2 })), false);
  assert.equal(await createD1BusinessStateStore(fakeDb(), { encryptionSecret: KEY }).compareAndSwap('wa:1', 1, state({ version: 3 })), false);
  assert.equal(await createD1BusinessStateStore(fakeDb(), { encryptionSecret: KEY }).insert(state({ version: 2 })), false);
  assert.equal(await createD1BusinessStateStore(fakeDb(), { encryptionSecret: KEY }).insert(state({ ledger: { seq: {}, docs: [] } })), false);
});

test('Core business state fails closed on wrong encryption key and legacy plaintext', async () => {
  const record = state();
  const encrypted = await encryptCoreRecord(record, KEY, context(record));
  const row = { actor_id: 'wa:1', status: 'ACTIVE', version: 1, record_json: encrypted };
  assert.equal(await createD1BusinessStateStore(fakeDb({ row }), { encryptionSecret: 'wrong-key-that-is-long-enough-123' }).get('wa:1'), null);
  assert.equal(await createD1BusinessStateStore(fakeDb({ row: { ...row, record_json: JSON.stringify(record) } }), { encryptionSecret: KEY }).get('wa:1'), null);
});

test('Core business state requires D1 and a strong encryption key', () => {
  assert.throws(() => createD1BusinessStateStore(null, { encryptionSecret: KEY }), /D1-compatible database binding/);
  assert.throws(() => createD1BusinessStateStore(fakeDb()), /encryption key is required/);
});
