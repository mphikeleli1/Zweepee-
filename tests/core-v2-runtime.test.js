import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreV2Runtime } from '../src/core/runtime.js';

test('Core 2.0 runtime composes isolated D1 stores and employment task adapters', async () => {
  const db = {
    prepare() { return {}; },
    batch() { return Promise.resolve([]); }
  };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } }
  });
  assert.equal(typeof runtime.coordinateInbound, 'function');
  assert.equal(typeof runtime.journeyStore.listByActor, 'function');
  assert.equal(typeof runtime.taskStore.createBatch, 'function');
  assert.equal(typeof runtime.approvalStore.insert, 'function');
  assert.equal(typeof runtime.approvalStore.get, 'function');
  assert.equal(typeof runtime.approvalStore.compareAndSwap, 'function');
  assert.equal(typeof runtime.prepareAction, 'function');
  assert.equal(typeof runtime.executeAction, 'function');
  assert.equal(typeof runtime.prepareTaskAction, 'function');
  assert.equal(typeof runtime.executeTaskAction, 'function');
  assert.equal(typeof runtime.recoverTaskAction, 'function');
  assert.equal((await runtime.prepareAction({})).code, 'EXECUTION_SERVICE_UNAVAILABLE');
  assert.equal((await runtime.prepareTaskAction({})).code, 'TASK_EXECUTION_UNAVAILABLE');
  assert.equal((await runtime.executeTaskAction({})).code, 'TASK_EXECUTION_UNAVAILABLE');
  assert.equal((await runtime.recoverTaskAction({})).code, 'TASK_EXECUTION_RECOVERY_UNAVAILABLE');
  assert.equal((await runtime.executeAction({})).code, 'EXECUTION_SERVICE_UNAVAILABLE');
  assert.equal(runtime.capabilityRegistry.getByIntent('JOB_SEEKING').capabilityId, 'employment.candidate');
  assert.equal(runtime.capabilityRegistry.getByIntent('CV_REQUEST').capabilityId, 'employment.cv');
});

test('Core 2.0 rechecks the sender fence immediately before its D1 writes', async () => {
  let writes = 0;
  let ownershipChecks = 0;
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async run() { writes += 1; return { meta: { changes: 1 } }; },
            async first() { return null; },
            async all() { return { results: [] }; }
          };
        }
      };
    },
    async batch(statements) {
      writes += statements.length;
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } },
    assertWriteOwnership: async () => {
      ownershipChecks += 1;
      throw new Error('SENDER_FENCE_LOST');
    }
  });
  await assert.rejects(runtime.approvalStore.insert({
    schemaVersion: 1, approvalId: 'approval-1', actorId: 'actor-1',
    taskId: 'task-1', actionId: 'google-workspace:documents:create',
    status: 'PENDING', version: 1, expiresAt: Date.now() + 60000,
    createdAt: Date.now()
  }), /SENDER_FENCE_LOST/);
  assert.equal(ownershipChecks, 1);
  assert.equal(writes, 0);
});

test('Core 2.0 runtime refuses to start without isolated D1 and AI bindings', () => {
  assert.throws(() => createCoreV2Runtime({ env: {} }), /isolated D1/);
  assert.throws(() => createCoreV2Runtime({
    env: { CORE_DB: { prepare() {}, batch() {} } }
  }), /Workers AI/);
});

test('Core 2.0 exposes built-in merchant discovery as preparation-only and disables unconnected domains', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } }
  });
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('RETAIL_SHOPPING').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('MOVING_TRANSPORT').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('WORK_ASSISTANT').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('GOOGLE_DRIVE').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('GOOGLE_GMAIL_REPLY').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('JOB_SEEKING').availability, 'PREPARATION_ONLY');
});

test('Core 2.0 enables a non-employment capability only when its exact adapter is registered', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const foodAdapter = {
    capabilityId: 'commerce.food',
    supportedIntents: ['FOOD_GROCERY_ORDER'],
    async start() { return { ok: true, outcome: 'FOOD_TASK_PREPARED' }; },
    async advance() { return { ok: true, outcome: 'FOOD_TASK_ADVANCED' }; },
    async reconcile() { return { ok: true, outcome: 'FOOD_TASK_RECONCILED' }; }
  };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } },
    capabilityAdapters: { 'commerce.food': foodAdapter }
  });
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('RETAIL_SHOPPING').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').supportedIntents, ['FOOD_GROCERY_ORDER']);
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').supportedIntents.includes('RETAIL_SHOPPING'), false);
  assert.throws(() => createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } },
    capabilityAdapters: { 'commerce.unknown': foodAdapter }
  }), /Unknown Core 2.0 capability adapter/);
  assert.throws(() => createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } },
    capabilityAdapters: { 'commerce.food': { capabilityId: 'commerce.food', async start() {}, async advance() {} } }
  }), /exact supportedIntents allowlist/);
  assert.throws(() => createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } },
    capabilityAdapters: { 'commerce.food': {
      capabilityId: 'commerce.food',
      async start() {}, async advance() {}, async reconcile() {}
    } }
  }), /exact supportedIntents allowlist/);
});

test('Core 2.0 exposes a read-only legacy state reader without replacing legacy stores', async () => {
  const payload = JSON.stringify({ cart: [{ item: 'existing-order-item' }] });
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return {
        bind(...args) {
          return {
            async first() {
              if (sql.includes('mrai_journey_state')) return { state_json: payload, updated_at: 77 };
              return null;
            }
          };
        }
      };
    },
    batch() { return Promise.resolve([]); }
  };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } }
  });
  const snapshot = await runtime.legacyStateReader.readSnapshot('+27 82 123 4567');
  assert.equal(snapshot.ok, true);
  assert.equal(snapshot.source, 'mrai_journey_state');
  assert.equal(snapshot.sourceVersion, 77);
  assert.deepEqual(snapshot.state, { cart: [{ item: 'existing-order-item' }] });
  assert.equal(Object.isFrozen(snapshot.state), true);
  assert.equal(statements.filter((sql) => /^(INSERT|UPDATE|DELETE|REPLACE)/i.test(sql.trim())).length, 0);
});

test('Core 2.0 inventories legacy feature state by owner without exposing values', async () => {
  const payload = JSON.stringify({
    cart: [{ item: 'secret basket contents' }],
    deliveryQuote: { amount: 100 },
    pendingApplicationPack: { private: 'candidate data' },
    employerRegistrationDraft: { private: 'employer data' },
    opaqueFutureFeature: { token: 'must not be copied' }
  });
  const db = {
    prepare(sql) {
      return {
        bind() {
          return { async first() { return { state_json: payload, updated_at: 88 }; } };
        }
      };
    },
    batch() { return Promise.resolve([]); }
  };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } }
  });
  const inventory = await runtime.inspectLegacyState('+27 82 123 4567');
  assert.equal(inventory.ok, true);
  assert.equal(inventory.sourceVersion, 88);
  assert.equal(inventory.totalFields, 5);
  assert.deepEqual(inventory.groups.map((group) => group.owner).sort(), ['commerce.food', 'employment.candidate']);
  assert.deepEqual(inventory.unknownFields, ['opaqueFutureFeature']);
  assert.equal(inventory.requiresReview, true);
  assert.equal(inventory.migrationReady, false);
  assert.equal(inventory.groups.find((group) => group.owner === 'employment.candidate').fieldCount, 2);
  assert.equal(JSON.stringify(inventory).includes('secret basket contents'), false);
  assert.equal(JSON.stringify(inventory).includes('candidate data'), false);
  assert.equal(JSON.stringify(inventory).includes('employer data'), false);
  assert.match(inventory.sourceHash, /^[a-f0-9]{64}$/);
});

test('Core 2.0 refuses to use the Worker DB as its Core database', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  assert.throws(() => createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } } }
  }), /CORE_DB/);
});


test('Core preview-only runtime explicitly reports plan-only mode', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  let starts = 0;
  const foodAdapter = {
    capabilityId: 'commerce.food',
    supportedIntents: ['FOOD_GROCERY_ORDER'],
    async start() { starts += 1; return { ok: true }; },
    async advance() { starts += 1; return { ok: true }; },
    async reconcile() { starts += 1; return { ok: true }; }
  };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { throw new Error('AI must not be called for a validated handoff'); } } },
    capabilityAdapters: { 'commerce.food': foodAdapter },
    previewOnly: true
  });
  assert.equal(runtime.executionMode, 'PLAN_ONLY');
  assert.equal(starts, 0);
});


test('Core recovery never advances a journey answer already recorded for the inbound event', async () => {
  const inboundEventId = 'META_WEBHOOK:message-recovered-answer';
  const journey = {
    schemaVersion: 1, journeyId: 'journey-recovery-1', actorId: 'actor-1',
    taskId: 'task-1', status: 'ACTIVE', version: 3, capability: 'commerce.food',
    confirmedAnswers: [{ inboundEventId, value: 'yes', evidence: null }],
    currentQuestion: { questionId: 'next-question', text: 'What else?' },
    data: {}
  };
  let advances = 0;
  let reconciliations = 0;
  let completed = 0;
  const adapter = {
    capabilityId: 'commerce.food',
    supportedIntents: ['FOOD_GROCERY_ORDER'],
    async start() { return { ok: true }; },
    async advance() { advances += 1; return { ok: true, outcome: 'MUST_NOT_ADVANCE' }; },
    async reconcile() { reconciliations += 1; return { ok: true, outcome: 'TASK_STATE_RECONCILED' }; }
  };
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            async first() { return null; },
            async all() {
              if (sql.includes('core_v2_journeys')) {
                return { results: [{
                  actor_id: journey.actorId, journey_id: journey.journeyId,
                  task_id: journey.taskId, status: journey.status, version: journey.version,
                  record_json: JSON.stringify(journey)
                }] };
              }
              return { results: [] };
            },
            async run() { return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch() { return []; }
  };
  const inboundEventStore = {
    async claim() {
      return { ok: true, recovery: true, claimed: true, token: 'worker-claim-token-123456', preparedResult: null };
    },
    async recordPreparedResult() { return { ok: true }; },
    async complete() { completed += 1; return { ok: true }; },
    async markRecoveryRequired() { return { ok: true }; }
  };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { throw new Error('Recovery must not reinterpret'); } } },
    capabilityAdapters: { 'commerce.food': adapter },
    inboundEventStore
  });
  const result = await runtime.coordinateInbound({
    actorId: 'actor-1', provider: 'META_WEBHOOK', eventId: 'message-recovered-answer',
    message: 'yes', eventTimestamp: 1000
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'INBOUND_EVENT_ACTIVE_ANSWER_RECONCILED');
  assert.equal(advances, 0);
  assert.equal(reconciliations, 1);
  assert.equal(completed, 1);
});


test('Core refuses structured WhatsApp approval buttons until an explicit modality adapter is registered', async () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const runtime = createCoreV2Runtime({
    env: { CORE_DB: db, AI: { async run() { return { response: '{}' }; } } }
  });
  const result = await runtime.coordinateInboundEnvelope({
    envelope: {
      schemaVersion: '2.0',
      provider: 'META_WEBHOOK',
      eventId: 'wamid.approval-test',
      actorId: 'actor-1',
      receivedAt: 100,
      content: { type: 'BUTTON', buttonId: 'approve:task-1:approval-1' }
    }
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INBOUND_MODALITY_ADAPTER_UNAVAILABLE');
  assert.equal(result.contentType, 'BUTTON');
});
