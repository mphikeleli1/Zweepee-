import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1TaskStore } from '../src/core/tasks/d1TaskStore.js';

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
  const store = createD1TaskStore(db);
  assert.equal(await store.createBatch([task, { ...task, taskId: 't-2', order: 1 }]), true);
  assert.deepEqual(db.calls.at(-1), { batch: 2 });
});

test('D1 task store refuses to claim atomic persistence if any batch insert did not occur', async () => {
  const store = createD1TaskStore(fakeDb({ batchChanges: 0 }));
  assert.equal(await store.createBatch([task]), false);
});

test('D1 task store decodes only actor-owned matching task records', async () => {
  const row = {
    task_id: 't-1', actor_id: 'wa:1', interpretation_id: 'i-1',
    inbound_event_id: null, inbound_message_hash: null, interrupted_journey_id: null,
    interrupted_journey_version: null, journey_disposition: 'NONE',
    status: 'PLANNED', version: 1, record_json: JSON.stringify(task)
  };
  assert.deepEqual(await createD1TaskStore(fakeDb({ row })).get('wa:1', 't-1'), task);
  assert.equal(await createD1TaskStore(fakeDb({ row: { ...row, actor_id: 'wa:other' } })).get('wa:1', 't-1'), null);
  assert.equal(await createD1TaskStore(fakeDb({ row: { ...row, version: 2 } })).get('wa:1', 't-1'), null);
});

test('D1 task CAS checks actor, task, prior version and prior status', async () => {
  const db = fakeDb({ changes: 1 });
  const next = { ...task, status: 'NEEDS_CLARIFICATION', version: 2, updatedAt: 20 };
  assert.equal(await createD1TaskStore(db).compareAndSwap('wa:1', 't-1', 1, 'PLANNED', next), true);
  assert.match(db.calls[0].sql, /version = \? AND status = \?/);
  assert.deepEqual(db.calls[0].values.slice(-4), ['wa:1', 't-1', 1, 'PLANNED']);
});

test('D1 task CAS returns false on stale concurrent updates', async () => {
  const store = createD1TaskStore(fakeDb({ changes: 0 }));
  assert.equal(await store.compareAndSwap('wa:1', 't-1', 1, 'PLANNED', {
    ...task, status: 'NEEDS_CLARIFICATION', version: 2
  }), false);
});

test('D1 task store requires atomic batch support', () => {
  assert.throws(() => createD1TaskStore({ prepare() {} }), /atomic batch support/);
});


test('D1 task store treats an exact full-batch retry as idempotent', async () => {
  const row = { record_json: JSON.stringify(task) };
  const db = fakeDb({ row });
  assert.equal(await createD1TaskStore(db).createBatch([task]), true);
  assert.equal(db.calls.some((call) => call.batch), false);
  assert.equal(await createD1TaskStore(db).createBatch([{
    ...task, taskId: 'tender-task-1', capabilityId: 'procurement.public_tenders', intent: 'PUBLIC_TENDER_DISCOVERY'
  }]), false);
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
  const db = fakeDb({ row: { record_json: JSON.stringify(advanced) } });
  assert.equal(await createD1TaskStore(db).createBatch([{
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
  const db = fakeDb({ row: { record_json: JSON.stringify(existing) } });
  assert.equal(await createD1TaskStore(db).createBatch([{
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
  const db = fakeDb({ row: { record_json: JSON.stringify(existing) } });
  assert.equal(await createD1TaskStore(db).createBatch([{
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
              version: record.version, record_json: JSON.stringify(record)
            }] };
          } };
        }
      };
    }
  };
  const records = await createD1TaskStore(db).listByInboundEvent('wa:1', 'GREEN_API:event-1');
  assert.deepEqual(records, [record]);
  assert.match(sql, /ORDER BY task_order ASC/);
});


test('encrypted task lists fail closed instead of silently hiding unreadable rows', async () => {
  const { createCoreRecordKeyRing } = await import('../src/core/persistence/recordEncryption.js');
  const keyRing = createCoreRecordKeyRing({ activeKeyVersion: 'v1', keys: { v1: 'x'.repeat(40) } });
  const db = {
    prepare() {
      return { bind() { return { async all() { return { results: [{
        task_id: 't-1', actor_id: 'wa:1', interpretation_id: 'i-1',
        inbound_event_id: null, inbound_message_hash: null, interrupted_journey_id: null,
        interrupted_journey_version: null, journey_disposition: 'NONE',
        status: 'PLANNED', version: 1, record_json: JSON.stringify({schemaVersion:1,taskId:'t-1',actorId:'wa:1',interpretationId:'i-1',inboundEventId:null,inboundMessageHash:null,interruptedJourneyId:null,interruptedJourneyVersion:null,journeyDisposition:'NONE',status:'PLANNED',version:1,executionId:null,createdAt:10,updatedAt:10}),
        record_ciphertext: null, record_key_version: null, record_crypto_version: 2
      }] }; } }; } };
    }
  };
  await assert.rejects(
    () => createD1TaskStore(db, { keyRing }).listByActor('wa:1'),
    /CORE_TASK_PERSISTENCE_RECORD_UNREADABLE/
  );
});


test('WorkLife task records are encrypted before D1 insert and can be reopened', async () => {
  const { createCoreRecordKeyRing, decryptCoreRecord } = await import('../src/core/persistence/recordEncryption.js');
  const keyRing = createCoreRecordKeyRing({ activeKeyVersion: 'v1', keys: { v1: 'task-secret-'.padEnd(40, 'x') } });
  const sensitive = 'confidential grievance narrative';
  let insertValues;
  const db = {
    prepare(sql) {
      return { bind(...values) {
        if (sql.startsWith('SELECT')) return { async first() { return null; } };
        return { values, async run() { return { meta: { changes: 1 } }; } };
      } };
    },
    async batch(statements) {
      insertValues = statements[0].values;
      return [{ meta: { changes: 1 } }];
    }
  };
  const workTask = {
    ...task, taskId: 'worklife-task-1', capabilityId: 'employment.worklife',
    intent: 'WORKPLACE_GRIEVANCE', confirmedInputs: [{ key: 'details', value: sensitive }],
    preparedActionRef: { kind: 'WORKLIFE_PREPARATION', answers: { details: sensitive } }
  };
  assert.equal(await createD1TaskStore(db, { keyRing }).createBatch([workTask]), true);
  const envelope = JSON.parse(insertValues[13]);
  assert.equal(JSON.stringify(envelope).includes(sensitive), false);
  assert.equal(insertValues[14].startsWith('mrai-core-record:v2:v1:'), true);
  assert.equal(insertValues[14].includes(sensitive), false);
  const opened = await decryptCoreRecord(insertValues[14], {
    table: 'core_v2_tasks', actorId: workTask.actorId,
    recordId: workTask.taskId, schemaVersion: workTask.schemaVersion
  }, keyRing);
  assert.equal(opened.record.confirmedInputs[0].value, sensitive);
  const tenderTask = { ...workTask, taskId: 'tender-task-1', capabilityId: 'procurement.public_tenders', intent: 'PUBLIC_TENDER_DISCOVERY' };
  assert.equal(await createD1TaskStore(db, { keyRing }).createBatch([tenderTask]), true);
  const tenderEnvelope = JSON.parse(insertValues[13]);
  assert.equal(JSON.stringify(tenderEnvelope).includes(sensitive), false);
  assert.equal(insertValues[14].startsWith('mrai-core-record:v2:v1:'), true);
  const tenderOpened = await decryptCoreRecord(insertValues[14], {
    table: 'core_v2_tasks', actorId: tenderTask.actorId,
    recordId: tenderTask.taskId, schemaVersion: tenderTask.schemaVersion
  }, keyRing);
  assert.equal(tenderOpened.record.confirmedInputs[0].value, sensitive);
});

test('WorkLife task creation is refused when the encryption key ring is absent', async () => {
  const db = fakeDb();
  assert.equal(await createD1TaskStore(db).createBatch([{
    ...task, capabilityId: 'employment.worklife', intent: 'WORKPLACE_GRIEVANCE'
  }]), false);
  assert.equal(db.calls.some((call) => call.batch), false);
});
