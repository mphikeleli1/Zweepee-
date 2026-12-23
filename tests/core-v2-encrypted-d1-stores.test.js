import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreRecordKeyRing } from '../src/core/persistence/recordEncryption.js';
import { createD1TaskStore } from '../src/core/tasks/d1TaskStore.js';
import { createD1JourneyStore } from '../src/core/journeys/d1JourneyStore.js';

const keyRing = createCoreRecordKeyRing({
  activeKeyVersion: 'test-v1',
  keys: { 'test-v1': 'test-only-secret-material-at-least-32-characters' }
});

function captureDb() {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            sql, values,
            async first() { return null; },
            async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch(statements) {
      calls.push(...statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
}

test('Core task store writes a minimal envelope and encrypts sensitive task fields', async () => {
  const db = captureDb();
  const store = createD1TaskStore(db, { keyRing });
  const secret = 'private workplace grievance narrative';
  const task = {
    schemaVersion: 1, taskId: 'task-private-1', actorId: 'actor-1',
    interpretationId: 'interpretation-1', inboundEventId: 'event-1',
    inboundMessageHash: 'a'.repeat(64), interruptedJourneyId: null,
    interruptedJourneyVersion: null, journeyDisposition: 'NONE',
    order: 0, intent: 'WORKPLACE_GRIEVANCE', capabilityId: 'employment.worklife',
    availability: 'PREPARATION_ONLY', requiresApproval: true, featureIds: [],
    evidence: [{ text: secret }], entities: [{ type: 'narrative', value: secret }],
    missing: [], status: 'PLANNED', version: 1, executionId: null,
    createdAt: 1, updatedAt: 1
  };
  assert.equal(await store.createBatch([task]), true);
  const insert = db.calls[0];
  const envelope = JSON.parse(insert.values[13]);
  assert.equal(insert.values[16], 2);
  assert.equal(envelope.taskId, task.taskId);
  assert.equal(envelope.actorId, task.actorId);
  assert.equal(envelope.executionId, null);
  assert.equal(JSON.stringify(envelope).includes(secret), false);
  assert.equal(insert.values[14].includes(secret), false);
  assert.match(insert.values[14], /^mrai-core-record:v2:test-v1:/);
});

test('Core journey store encrypts answer data and stores only lifecycle metadata in JSON', async () => {
  const db = captureDb();
  const store = createD1JourneyStore(db, { keyRing });
  const secret = 'confidential disciplinary response';
  const journey = {
    schemaVersion: 1, journeyId: 'journey-private-1', actorId: 'actor-1',
    taskId: 'task-1', capability: 'employment.worklife', status: 'ACTIVE',
    version: 1, currentQuestion: { questionId: 'q1', text: 'Details?' },
    confirmedAnswers: [], pendingAction: null,
    data: { adapter: 'worklife', answers: { narrative: secret } },
    createdAt: 1, updatedAt: 1
  };
  assert.equal(await store.insert(journey), true);
  const insert = db.calls[0];
  const envelope = JSON.parse(insert.values[5]);
  assert.equal(insert.values[8], 2);
  assert.equal(envelope.journeyId, journey.journeyId);
  assert.equal(JSON.stringify(envelope).includes(secret), false);
  assert.equal(insert.values[6].includes(secret), false);
  assert.match(insert.values[6], /^mrai-core-record:v2:test-v1:/);
});

test('WorkLife records fail closed when no encryption key ring is configured', async () => {
  const db = captureDb();
  const taskStore = createD1TaskStore(db);
  const journeyStore = createD1JourneyStore(db);
  assert.equal(await taskStore.createBatch([{
    schemaVersion: 1, taskId: 't', actorId: 'a', capabilityId: 'employment.worklife'
  }]), false);
  assert.equal(await journeyStore.insert({
    schemaVersion: 1, journeyId: 'j', actorId: 'a',
    taskId: 't', capability: 'employment.worklife'
  }), false);
  assert.equal(db.calls.length, 0);
});
