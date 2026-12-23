import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1JourneyStore } from '../src/core/journeys/d1JourneyStore.js';

function record(overrides = {}) {
  return {
    schemaVersion: 1,
    journeyId: 'j-1',
    actorId: 'wa:1',
    taskId: 't-1',
    capability: 'JOB_SEEKING',
    status: 'ACTIVE',
    version: 1,
    currentQuestion: { questionId: 'q-1', text: 'Role?', answerContract: { type: 'text' } },
    confirmedAnswers: [],
    pendingAction: null,
    interruptedByTaskId: null,
    createdAt: 10,
    updatedAt: 10,
    ...overrides
  };
}

function fakeDb({ changes = 1, row = null, rows = [] } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() { calls.push({ sql, values }); return { meta: { changes } }; },
            async first() { calls.push({ sql, values }); return row; },
            async all() { calls.push({ sql, values }); return { results: rows }; }
          };
        }
      };
    }
  };
}

test('D1 journey store inserts into isolated Core 2.0 table', async () => {
  const db = fakeDb({ changes: 1 });
  const store = createD1JourneyStore(db);
  assert.equal(await store.insert(record()), true);
  assert.match(db.calls[0].sql, /INSERT INTO core_v2_journeys/);
  assert.equal(db.calls[0].values[0], 'j-1');
  assert.equal(db.calls[0].values[1], 'wa:1');
});

test('D1 journey store decodes only records with matching schema and version', async () => {
  const saved = record();
  const db = fakeDb({ row: { actor_id: 'wa:1', journey_id: 'j-1', task_id: 't-1', status: 'ACTIVE', version: 1, record_json: JSON.stringify(saved) } });
  const store = createD1JourneyStore(db);
  assert.deepEqual(await store.get('wa:1', 'j-1'), saved);

  const corrupt = createD1JourneyStore(fakeDb({
    row: { actor_id: 'wa:1', journey_id: 'j-1', task_id: 't-1', status: 'ACTIVE', version: 2, record_json: JSON.stringify(saved) }
  }));
  assert.equal(await corrupt.get('wa:1', 'j-1'), null);
  const wrongOwner = createD1JourneyStore(fakeDb({ row: { actor_id: 'wa:other', journey_id: 'j-1', task_id: 't-1', status: 'ACTIVE', version: 1, record_json: JSON.stringify(saved) } }));
  assert.equal(await wrongOwner.get('wa:1', 'j-1'), null);
});

test('D1 compare-and-swap is bound to actor, journey and expected version', async () => {
  const db = fakeDb({ changes: 1 });
  const store = createD1JourneyStore(db);
  const next = record({ version: 2, status: 'PARKED', updatedAt: 20 });
  assert.equal(await store.compareAndSwap('wa:1', 'j-1', 1, next), true);
  const call = db.calls[0];
  assert.match(call.sql, /WHERE actor_id = \? AND journey_id = \? AND version = \?/);
  assert.deepEqual(call.values.slice(-3), ['wa:1', 'j-1', 1]);
});

test('D1 compare-and-swap reports conflicts instead of claiming a transition', async () => {
  const store = createD1JourneyStore(fakeDb({ changes: 0 }));
  assert.equal(await store.compareAndSwap('wa:1', 'j-1', 1, record({ version: 2 })), false);
});

test('D1 journey store rejects missing database bindings', () => {
  assert.throws(() => createD1JourneyStore(null), /D1-compatible database binding/);
});


test('encrypted journey lists fail closed instead of silently hiding unreadable rows', async () => {
  const { createCoreRecordKeyRing } = await import('../src/core/persistence/recordEncryption.js');
  const keyRing = createCoreRecordKeyRing({ activeKeyVersion: 'v1', keys: { v1: 'x'.repeat(40) } });
  const db = fakeDb({ rows: [{
    actor_id: 'wa:1', journey_id: 'j-1', task_id: 't-1', status: 'ACTIVE', version: 1,
    record_json: JSON.stringify({schemaVersion:1,actorId:'wa:1',journeyId:'j-1',taskId:'t-1',status:'ACTIVE',version:1,createdAt:10,updatedAt:10}),
    record_ciphertext: null, record_key_version: null, record_crypto_version: 2
  }] });
  await assert.rejects(
    () => createD1JourneyStore(db, { keyRing }).listByActor('wa:1'),
    /CORE_JOURNEY_PERSISTENCE_RECORD_UNREADABLE/
  );
});
