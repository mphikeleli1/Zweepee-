import assert from 'node:assert/strict';
import test from 'node:test';
import { createPersonalRecordStore } from '../src/vault/personalRecordStore.js';

const SECRET = 'test-only-personal-record-encryption-secret';
function fixture() {
  const controls = new Map(), records = new Map();
  const db = { prepare(sql) {
    let args = [];
    return { bind(...values) { args = values; return this; },
      async first() {
        if (sql.includes('SELECT memory_enabled')) return controls.get(args[0]) || null;
        if (sql.includes('SELECT payload_ciphertext')) return records.get(args[0] + ':' + args[1]) || null;
        return null;
      },
      async all() {
        const [owner, limit] = args;
        return { results: [...records.entries()].filter(([key]) => key.startsWith(owner + ':'))
          .map(([, row]) => row).slice(0, limit) };
      },
      async run() {
        if (sql.startsWith('INSERT INTO mrai_personal_controls')) {
          controls.set(args[0], { memory_enabled: args[1], economic_records_enabled: args[2] });
        } else if (sql.startsWith('INSERT INTO mrai_personal_records')) {
          const [owner, record_id, record_type, evidence_level, payload_ciphertext, created_at, updated_at] = args;
          records.set(owner + ':' + record_id, { record_id, payload_ciphertext, created_at, updated_at, record_type, evidence_level });
        } else if (sql.startsWith('UPDATE mrai_personal_records')) {
          const [evidence_level, payload_ciphertext, updated_at, owner, record_id] = args;
          records.set(owner + ':' + record_id, { ...records.get(owner + ':' + record_id), evidence_level, payload_ciphertext, updated_at });
        } else if (sql.startsWith('DELETE FROM mrai_personal_records')) {
          if (args.length === 2) records.delete(args[0] + ':' + args[1]);
          else for (const key of [...records.keys()]) if (key.startsWith(args[0] + ':')) records.delete(key);
        } else if (sql.startsWith('DELETE FROM mrai_personal_controls')) controls.delete(args[0]);
        return { meta: { changes: 1 } };
      }
    };
  }, async batch(statements) { for (const statement of statements) await statement.run(); } };
  return { db, controls, records };
}

test('personal activity is opt-in and stored encrypted with honest evidence labels', async () => {
  const f = fixture();
  const store = createPersonalRecordStore({ db: f.db, encryptionSecret: SECRET, uuid: () => 'record-1', now: () => 123 });
  assert.equal((await store.add('actor-a', { type: 'RENT', description: 'Rent R8500', evidence: 'USER_REPORTED' })).code, 'RECORDING_NOT_ENABLED');
  await store.setConsent('actor-a', { memoryEnabled: true, economicRecordsEnabled: true });
  const saved = await store.add('actor-a', { type: 'RENT', description: 'Rent R8500', amountCents: 850000, evidence: 'USER_REPORTED' });
  assert.equal(saved.ok, true);
  assert.equal(saved.record.evidence, 'USER_REPORTED');
  const raw = [...f.records.values()][0].payload_ciphertext;
  assert.match(raw, /^mrai-record:v1:/);
  assert.equal(raw.includes('Rent R8500'), false);
  assert.equal((await store.list('actor-a'))[0].description, 'Rent R8500');
  assert.equal((await store.list('actor-b')).length, 0);
});

test('personal records can be corrected, exported and erased by their owner', async () => {
  const f = fixture();
  const store = createPersonalRecordStore({ db: f.db, encryptionSecret: SECRET, uuid: () => 'record-2', now: () => 456 });
  await store.setConsent('actor-a', { memoryEnabled: true, economicRecordsEnabled: true });
  await store.add('actor-a', { type: 'BILL', description: 'Electricity estimate', evidence: 'USER_REPORTED' });
  assert.equal((await store.correct('actor-a', 'record-2', { description: 'Electricity bill paid' })).ok, true);
  assert.equal((await store.correct('actor-a', 'record-2', { evidence: 'PROVIDER_CONFIRMED' })).code, 'EVIDENCE_CANNOT_BE_USER_EDITED');
  const exported = await store.export('actor-a');
  assert.equal(exported.records[0].description, 'Electricity bill paid');
  assert.equal(exported.records[0].evidence, 'USER_REPORTED');
  await store.erase('actor-a');
  assert.equal((await store.list('actor-a')).length, 0);
  assert.deepEqual(await store.getConsent('actor-a'), { memoryEnabled: false, economicRecordsEnabled: false });
});

test('invalid evidence and amounts are rejected', async () => {
  const f = fixture();
  const store = createPersonalRecordStore({ db: f.db, encryptionSecret: SECRET });
  await store.setConsent('actor-a', { memoryEnabled: true, economicRecordsEnabled: true });
  assert.equal((await store.add('actor-a', { type: 'RENT', description: 'Rent', evidence: 'PAID', amountCents: 1 })).code, 'INVALID_RECORD');
  assert.equal((await store.add('actor-a', { type: 'RENT', description: 'Rent', evidence: 'PROVIDER_CONFIRMED', amountCents: 1 })).code, 'INVALID_RECORD');
  assert.equal((await store.add('actor-a', { type: 'RENT', description: 'Rent', evidence: 'USER_REPORTED', amountCents: -1 })).code, 'INVALID_RECORD');
});
