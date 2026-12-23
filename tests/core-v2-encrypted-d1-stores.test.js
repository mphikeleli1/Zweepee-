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

test('legacy task migration verifies ciphertext and uses a versioned compare-and-swap', async () => {
  const secret = 'legacy private employee case details';
  const legacy = {
    schemaVersion: 1, taskId: 'legacy-task', actorId: 'actor-legacy',
    interpretationId: 'i-legacy', inboundEventId: null, inboundMessageHash: null,
    interruptedJourneyId: null, interruptedJourneyVersion: null, journeyDisposition: 'NONE',
    order: 0, intent: 'WORKPLACE_GRIEVANCE', capabilityId: 'employment.worklife',
    availability: 'PREPARATION_ONLY', requiresApproval: true, featureIds: [],
    evidence: [{ text: secret }], entities: [], missing: [], status: 'PLANNED',
    version: 1, executionId: null, createdAt: 1, updatedAt: 1
  };
  const row = {
    task_id: legacy.taskId, actor_id: legacy.actorId, interpretation_id: legacy.interpretationId,
    inbound_event_id: null, inbound_message_hash: null, interrupted_journey_id: null,
    interrupted_journey_version: null, journey_disposition: 'NONE', status: 'PLANNED',
    version: 1, record_json: JSON.stringify(legacy), record_crypto_version: 0
  };
  const calls = [];
  const db = {
    prepare(sql) {
      return { bind(...values) {
        return {
          async all() { return { results: [row] }; },
          async first() { return { count: 0 }; },
          async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const result = await createD1TaskStore(db, { keyRing }).migrateLegacyBatch(1);
  assert.deepEqual(result, { ok: true, scanned: 1, migrated: 1, failed: 0, remaining: 0 });
  assert.match(calls[0].sql, /record_crypto_version=0 AND record_json=\?/);
  assert.equal(JSON.parse(calls[0].values[0]).taskId, legacy.taskId);
  assert.equal(JSON.stringify(JSON.parse(calls[0].values[0])).includes(secret), false);
  assert.equal(calls[0].values[1].includes(secret), false);
  assert.equal(calls[0].values.at(-1), row.record_json);
});

test('legacy journey migration encrypts private answers before replacing record JSON', async () => {
  const secret = 'legacy confidential answer';
  const legacy = {
    schemaVersion: 1, journeyId: 'legacy-journey', actorId: 'actor-legacy',
    taskId: 'legacy-task', capability: 'employment.worklife', status: 'ACTIVE',
    version: 2, currentQuestion: { questionId: 'q', text: 'Details?' },
    confirmedAnswers: [], pendingAction: null, interruptedByTaskId: null,
    data: { answers: { narrative: secret } }, createdAt: 1, updatedAt: 2
  };
  const row = {
    actor_id: legacy.actorId, journey_id: legacy.journeyId, task_id: legacy.taskId,
    status: legacy.status, version: legacy.version, record_json: JSON.stringify(legacy),
    record_crypto_version: 0
  };
  const calls = [];
  const db = {
    prepare(sql) {
      return { bind(...values) {
        return {
          async all() { return { results: [row] }; },
          async first() { return { count: 0 }; },
          async run() { calls.push({ sql, values }); return { meta: { changes: 1 } }; }
        };
      }};
    }
  };
  const result = await createD1JourneyStore(db, { keyRing }).migrateLegacyBatch(1);
  assert.deepEqual(result, { ok: true, scanned: 1, migrated: 1, failed: 0, remaining: 0 });
  assert.match(calls[0].sql, /record_crypto_version=0 AND record_json=\?/);
  assert.equal(JSON.parse(calls[0].values[0]).journeyId, legacy.journeyId);
  assert.equal(JSON.stringify(JSON.parse(calls[0].values[0])).includes(secret), false);
  assert.equal(calls[0].values[1].includes(secret), false);
  assert.equal(calls[0].values.at(-1), row.record_json);
});
