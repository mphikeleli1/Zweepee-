import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1TaskStore } from '../src/core/tasks/d1TaskStore.js';
import { encryptCoreRecord } from '../src/core/persistence/encryptedRecord.js';

const KEY = 'test-only-core-record-encryption-key-123456';
const context = (r) => ({ table: 'core_v2_tasks', actorId: r.actorId, recordId: r.taskId, version: r.version, status: r.status });

const task = {
  schemaVersion: 1, taskId: 't-1', actorId: 'wa:1', interpretationId: 'i-1',
  order: 0, intent: 'JOB_SEEKING', capabilityId: 'employment.candidate',
  availability: 'PREPARATION_ONLY', requiresApproval: true, featureIds: [],
  evidence: [{ start: 0, end: 4, text: 'job' }], entities: [], missing: [],
  status: 'PLANNED', version: 1, pendingQuestion: null, confirmedInputs: [],
  preparedActionRef: null, approvalId: null, executionId: null,
  providerReceipt: null, completionEvidence: null, failureCode: null,
  createdAt: 10, updatedAt: 10
};

function fakeDb({ changes = 1, row = null, batchChanges = 1 } = {}) {
  const calls = [];
  return {
    calls,
    async batch(statements) { calls.push({ batch: statements.length }); return statements.map(() => ({ meta: { changes: 1 } })); },
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() { calls.push({ sql, values }); return { meta: { changes } }; },
            async first() { calls.push({ sql, values }); return row; }
          };
        }
      };
    },
    async batch(statements) {
      calls.push({ batch: statements.length });
      return statements.map(() => ({ meta: { changes: batchChanges } }));
    }
  };
}

test('D1 task store creates the entire ordered task batch atomically', async () => {
  const db = fakeDb();
  const store = createD1TaskStore(db, { encryptionSecret: KEY });
  assert.equal(await store.createBatch([task, { ...task, taskId: 't-2', order: 1 }]), true);
  assert.deepEqual(db.calls.at(-1), { batch: 2 });
});

test('D1 task store refuses to claim atomic persistence if any batch insert did not occur', async () => {
  const store = createD1TaskStore(fakeDb({ batchChanges: 0 }), { encryptionSecret: KEY });
  assert.equal(await store.createBatch([task]), false);
});

test('D1 task store decodes only actor-owned matching task records', async () => {
  const encryptedTask = await encryptCoreRecord(task, KEY, context(task));
  const row = {
    task_id: 't-1', actor_id: 'wa:1', interpretation_id: 'i-1',
    inbound_event_id: null, inbound_message_hash: null, interrupted_journey_id: null,
    interrupted_journey_version: null, journey_disposition: 'NONE',
    status: 'PLANNED', version: 1, record_json: encryptedTask
  };
  assert.deepEqual(await createD1TaskStore(fakeDb({ row }), { encryptionSecret: KEY }).get('wa:1', 't-1'), task);
  assert.equal(await createD1TaskStore(fakeDb({ row: { ...row, actor_id: 'wa:other' } }), { encryptionSecret: KEY }).get('wa:1', 't-1'), null);
  assert.equal(await createD1TaskStore(fakeDb({ row: { ...row, version: 2 } }), { encryptionSecret: KEY }).get('wa:1', 't-1'), null);
});

test('D1 task CAS checks actor, task, prior version and prior status', async () => {
  const db = fakeDb({ changes: 1 });
  const next = { ...task, status: 'NEEDS_CLARIFICATION', version: 2, updatedAt: 20 };
  assert.equal(await createD1TaskStore(db, { encryptionSecret: KEY }).compareAndSwap('wa:1', 't-1', 1, 'PLANNED', next), true);
  assert.match(db.calls[0].sql, /version = \? AND status = \?/);
  assert.deepEqual(db.calls[0].values.slice(-4), ['wa:1', 't-1', 1, 'PLANNED']);
});

test('D1 task CAS returns false on stale concurrent updates', async () => {
  const store = createD1TaskStore(fakeDb({ changes: 0 }), { encryptionSecret: KEY });
  assert.equal(await store.compareAndSwap('wa:1', 't-1', 1, 'PLANNED', {
    ...task, status: 'NEEDS_CLARIFICATION', version: 2
  }), false);
});

test('D1 task store requires atomic batch support', () => {
  assert.throws(() => createD1TaskStore({ prepare() {} }, { encryptionSecret: KEY }), /atomic batch support/);
  assert.throws(() => createD1TaskStore(fakeDb()), /encryption key is required/);
});


test('D1 task store treats an exact full-batch retry as idempotent', async () => {
  const encrypted = await encryptCoreRecord(task, KEY, context(task));
  const row = { actor_id: task.actorId, task_id: task.taskId, status: task.status, version: task.version, record_json: encrypted };
  const db = fakeDb({ row });
  assert.equal(await createD1TaskStore(db, { encryptionSecret: KEY }).createBatch([task]), true);
  assert.equal(db.calls.some((call) => call.batch), false);
});


test('D1 task replay remains idempotent after the task has advanced', async () => {
  const advanced = {
    ...task,
    inboundEventId: 'event-1',
    inboundMessageHash: 'message-hash-1',
    status: 'WAITING_FOR_USER_INPUT',
    version: 3,
    pendingQuestion: { questionId: 'q-2', text: 'Where?', answerContract: { type: 'free_text' } }
  };
  const encrypted = await encryptCoreRecord(advanced, KEY, context(advanced));
  const db = fakeDb({ row: { actor_id: advanced.actorId, task_id: advanced.taskId, status: advanced.status, version: advanced.version, record_json: encrypted } });
  assert.equal(await createD1TaskStore(db, { encryptionSecret: KEY }).createBatch([{
    ...task, inboundEventId: 'event-1', inboundMessageHash: 'message-hash-1'
  }]), true);
  assert.equal(db.calls.some((call) => call.batch), false);
});

test('D1 task replay rejects the same event ID when inbound message content changes', async () => {
  const existing = {
    ...task,
    inboundEventId: 'event-1',
    inboundMessageHash: 'original-message-hash'
  };
  const encrypted = await encryptCoreRecord(existing, KEY, context(existing));
  const db = fakeDb({ row: { record_json: encrypted } });
  assert.equal(await createD1TaskStore(db, { encryptionSecret: KEY }).createBatch([{
    ...task,
    inboundEventId: 'event-1',
    inboundMessageHash: 'changed-message-hash'
  }]), false);
  assert.equal(db.calls.some((call) => call.batch), false);
});

test('D1 task replay rejects changed intent evidence even when task ID is unchanged', async () => {
  const existing = {
    ...task,
    inboundEventId: 'event-1',
    inboundMessageHash: 'message-hash-1'
  };
  const encrypted = await encryptCoreRecord(existing, KEY, context(existing));
  const db = fakeDb({ row: { record_json: encrypted } });
  assert.equal(await createD1TaskStore(db, { encryptionSecret: KEY }).createBatch([{
    ...existing,
    evidence: [{ start: 0, end: 5, text: 'other' }]
  }]), false);
});


test('D1 task store can recover every actor-owned task from one provider-scoped inbound event', async () => {
  const record = {
    ...task,
    inboundEventId: 'GREEN_API:event-1',
    inboundMessageHash: 'a'.repeat(64),
    interruptedJourneyId: 'journey-old',
    interruptedJourneyVersion: 4,
    journeyDisposition: 'NEW_REQUEST'
  };
  let sql = '';
  const encryptedRecord = await encryptCoreRecord(record, KEY, context(record));
  const db = {
    async batch(statements) { return statements.map(() => ({ meta: { changes: 1 } })); },
    prepare(value) {
      sql = value;
      return {
        bind(actorId, eventId) {
          assert.equal(actorId, 'wa:1');
          assert.equal(eventId, 'GREEN_API:event-1');
          return { async all() {
            return { results: [{
              task_id: record.taskId, actor_id: record.actorId,
              interpretation_id: record.interpretationId, inbound_event_id: record.inboundEventId,
              inbound_message_hash: record.inboundMessageHash, interrupted_journey_id: record.interruptedJourneyId,
              interrupted_journey_version: record.interruptedJourneyVersion, journey_disposition: record.journeyDisposition,
              status: record.status,
              version: record.version, record_json: encryptedRecord
            }] };
          } };
        }
      };
    }
  };
  const records = await createD1TaskStore(db, { encryptionSecret: KEY }).listByInboundEvent('wa:1', 'GREEN_API:event-1');
  assert.deepEqual(records, [record]);
  assert.match(sql, /ORDER BY task_order ASC/);
});
