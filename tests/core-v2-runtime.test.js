import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreV2Runtime } from '../src/core/runtime.js';
import { createD1ProjectWorkspaceAuthority } from '../src/core/projects/d1ProjectWorkspaceAuthority.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { CORE_V2_FEATURE_CATALOG } from '../src/core/planning/featureCatalog.js';
import { validateInterpretationEnvelope } from '../src/core/interpretation/validator.js';
import { createBusinessBackOfficeReadAdapter } from '../src/core/adapters/businessBackOfficeReadAdapter.js';
import { createPersonalProfileReadAdapter } from '../src/core/adapters/personalProfileReadAdapter.js';
import { getHeavyweightGuide } from '../src/lib/heavyweightGuides.js';

test('Core 2.0 runtime composes isolated D1 stores and employment task adapters', async () => {
  const db = {
    prepare() { return {}; },
    batch() { return Promise.resolve([]); }
  };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' }
  });
  assert.equal(typeof runtime.coordinateInbound, 'function');
  assert.equal(typeof runtime.cancelTask, 'function');
  assert.equal(typeof runtime.cancelTask, 'function');
  assert.equal(typeof runtime.journeyStore.listByActor, 'function');
  assert.equal(typeof runtime.taskStore.createBatch, 'function');
  assert.equal(typeof runtime.approvalStore.insert, 'function');
  assert.equal(typeof runtime.approvalStore.get, 'function');
  assert.equal(typeof runtime.approvalStore.compareAndSwap, 'function');
  assert.equal(typeof runtime.businessStateStore.insert, 'function');
  assert.equal(typeof runtime.businessStateStore.get, 'function');
  assert.equal(typeof runtime.businessStateStore.compareAndSwap, 'function');
  assert.equal(typeof runtime.businessLedgerStateStore.insert, 'function');
  assert.equal(typeof runtime.businessLedgerStateStore.get, 'function');
  assert.equal(typeof runtime.businessLedgerStateStore.compareAndSwap, 'function');
  assert.equal(typeof runtime.organizationAuthorityStore.createOrganization, 'function');
  assert.equal(typeof runtime.organizationAuthorityStore.addMembership, 'function');
  assert.equal(typeof runtime.organizationAuthorityStore.setMembershipStatus, 'function');
  assert.equal(typeof runtime.organizationAuthorityStore.grantAuthority, 'function');
  assert.equal(typeof runtime.organizationAuthorityStore.authorize, 'function');
  assert.equal(typeof runtime.organizationAuthorityStore.revokeAuthority, 'function');
  assert.equal(typeof runtime.organizationAuthorityStore.recordAudit, 'function');
  assert.equal(typeof runtime.prepareAction, 'function');
  assert.equal(typeof runtime.executeAction, 'function');
  assert.equal((await runtime.prepareAction({})).code, 'INVALID_ACTION_OWNERSHIP');
  assert.equal((await runtime.executeAction({})).code, 'INVALID_ACTION_OWNERSHIP');
  assert.equal(runtime.capabilityRegistry.getByIntent('JOB_SEEKING').capabilityId, 'employment.candidate');
  assert.equal(runtime.capabilityRegistry.getByIntent('CV_REQUEST').capabilityId, 'employment.cv');
});

test('Core 2.0 composes the encrypted universal execution service when configured', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const runtime = createCoreV2Runtime({
    env: {
      DB: db,
      AI: { async run() { return { response: '{}' }; } },
      EXECUTION_DATA_ENCRYPTION_KEY: 'x'.repeat(32)
    }
  });
  assert.ok(runtime.executionService);
  assert.ok(runtime.executionRegistry);
  assert.equal(typeof runtime.prepareAction, 'function');
  assert.equal(typeof runtime.executeAction, 'function');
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
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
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
    env: { DB: { prepare() {}, batch() {} } }
  }), /Workers AI/);
});

test('Core 2.0 rejects modality adapters that cannot prepare interpretation input', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const adapter = {
    async handle() { return { ok: true }; },
    async reconcile() { return { ok: true }; }
  };
  assert.throws(() => createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    modalityAdapters: { IMAGE: adapter }
  }), /deterministic interpret\(\), handle\(\) and reconcile\(\)/);
});

test('Core 2.0 exposes only implemented capabilities and keeps unsupported intents disabled', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' }
  });
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('RETAIL_SHOPPING').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('MOVING_TRANSPORT').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('WORK_ASSISTANT').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('GOOGLE_DRIVE').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('GOOGLE_GMAIL_REPLY').availability, 'DISABLED');
  assert.equal(runtime.capabilityRegistry.getByIntent('PUBLIC_TENDERS').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('PUBLIC_TENDERS').supportedIntents.includes('PUBLIC_TENDERS'), true);
  assert.equal(runtime.capabilityRegistry.getByIntent('SASSA').supportedIntents.includes('SASSA'), true);
  assert.equal(runtime.capabilityRegistry.getByIntent('EDUCATION_APPLICATION').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('EDUCATION_APPLICATION').supportedIntents, ['EDUCATION_APPLICATION']);
  assert.equal(runtime.capabilityRegistry.getByIntent('INSURANCE').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('INSURANCE').supportedIntents, ['INSURANCE']);
  assert.equal(runtime.capabilityRegistry.getByIntent('NSFAS').supportedIntents.includes('NSFAS'), true,
    'NSFAS must be routed only to its dedicated source-backed preparation guide');
  assert.equal(runtime.capabilityRegistry.getByIntent('GOV_APPLICATION').supportedIntents.includes('GOV_APPLICATION'), true,
    'generic government requests must use the dedicated government navigation guide');
  assert.equal(runtime.capabilityRegistry.getByIntent('PUBLIC_SERVICE_GOVERNMENT').supportedIntents.includes('PUBLIC_SERVICE_GOVERNMENT'), true,
    'broad government service requests must use the dedicated government navigation guide');
  assert.equal(runtime.capabilityRegistry.getByIntent('LEGAL_HELP').supportedIntents.includes('LEGAL_HELP'), true);
  assert.equal(runtime.capabilityRegistry.getByIntent('HEALTH_REFERRAL').supportedIntents.includes('HEALTH_REFERRAL'), true);
  assert.equal(runtime.capabilityRegistry.getByIntent('BUSINESS_REGISTRATION').supportedIntents.includes('BUSINESS_REGISTRATION'), true);
  assert.equal(runtime.capabilityRegistry.getByIntent('ACCOMMODATION').supportedIntents.includes('ACCOMMODATION'), true);
  assert.equal(runtime.capabilityRegistry.getByIntent('JOB_SEEKING').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('MONEY_PAYMENTS').capabilityId, 'payments');
  assert.equal(runtime.capabilityRegistry.getByIntent('MONEY_PAYMENTS').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('MONEY_PAYMENTS').supportedIntents, ['MONEY_PAYMENTS', 'GROUPS_STOKVELS']);
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('GROUPS_STOKVELS').supportedIntents, ['MONEY_PAYMENTS', 'GROUPS_STOKVELS']);
  const paymentGuide = getHeavyweightGuide('PAYMENTS');
  assert.ok(paymentGuide && paymentGuide.steps.length >= 5);
  assert.match(paymentGuide.nextStep, /No payment has been initiated/);
  assert.equal(paymentGuide.checklist.some(item => /card number|CVV|PIN|OTP/i.test(item)), false);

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
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    capabilityAdapters: { 'commerce.food': foodAdapter }
  });
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('RETAIL_SHOPPING').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').supportedIntents, ['FOOD_GROCERY_ORDER']);
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').supportedIntents.includes('RETAIL_SHOPPING'), false);
  assert.throws(() => createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    capabilityAdapters: { 'commerce.unknown': foodAdapter }
  }), /Unknown Core 2.0 capability adapter/);
  assert.throws(() => createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    capabilityAdapters: { 'commerce.food': { capabilityId: 'commerce.food', async start() {}, async advance() {} } }
  }), /exact supportedIntents allowlist/);
  assert.throws(() => createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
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
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' }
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
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' }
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


test('Core 2.0 default runtime exposes only its twenty implemented capability domains', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' }
  });
  const expectedRegistered = [
    'business.administration',
    'business.registration',
    'clarification',
    'commerce.delivery',
    'commerce.food',
    'commerce.marketplace',
    'commerce.retail',
    'conversation',
    'education.applications',
    'employment.candidate',
    'employment.cv',
    'memory.personal_vault',
    'payments',
    'productivity.work_assistant',
    'profile.personal_details',
    'public.procurement',
    'services.health_navigation',
    'services.insurance_navigation',
    'services.legal_navigation',
    'services.sa_administration',
    'travel.booking',
    'trust.disputes'
  ];
  const defaultDomains = DEFAULT_CAPABILITY_REGISTRY.list().map((item) => item.capabilityId).sort();
  const runtimeDomains = runtime.capabilityRegistry.list();
  const registered = runtimeDomains
    .filter((item) => item.availability !== 'DISABLED')
    .map((item) => item.capabilityId)
    .sort();
  const disabled = runtimeDomains
    .filter((item) => item.availability === 'DISABLED')
    .map((item) => item.capabilityId)
    .sort();

  assert.equal(defaultDomains.length, 26);
  assert.equal(runtimeDomains.length, 26);
  assert.deepEqual(registered, expectedRegistered);
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('RESUME_SAVED_TASK').supportedIntents, ['SMALL_TALK_GREETING', 'RESUME_SAVED_TASK']);
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('SMALL_TALK_GREETING').supportedIntents, ['SMALL_TALK_GREETING', 'RESUME_SAVED_TASK']);
  assert.equal(runtime.capabilityRegistry.getByIntent('OTHER').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('OTHER').supportedIntents, ['OTHER']);
  assert.equal(disabled.length, 4);
  assert.equal(runtime.capabilityRegistry.getByIntent('GIFT_OR_DELIVERY_TO_OTHER').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('GIFT_OR_DELIVERY_TO_OTHER').supportedIntents, ['GIFT_OR_DELIVERY_TO_OTHER']);
  assert.equal(typeof runtime.taskAdapters['commerce.delivery'].start, 'function',
    'recipient delivery requests must be accepted and prepared while courier-provider access is pending');
  assert.equal(runtime.capabilityRegistry.getByIntent('SELL_ITEM').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('BUY_USED_ITEM').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('SELL_ITEM').supportedIntents, ['SELL_ITEM', 'BUY_USED_ITEM']);
  assert.equal(typeof runtime.taskAdapters['commerce.marketplace'].start, 'function',
    'seller listings and buyer requests must be accepted for encrypted preparation while marketplace services are pending');
  assert.equal(runtime.capabilityRegistry.getByIntent('PERSONAL_MEMORY').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('PERSONAL_MEMORY').supportedIntents, ['PERSONAL_MEMORY']);
  assert.equal(runtime.capabilityRegistry.getByIntent('PERSONAL_MEMORY_MANAGEMENT').supportedIntents.includes('PERSONAL_MEMORY_MANAGEMENT'), false,
    'PIN-protected vault management remains disabled until its secret-safe flow is migrated');
  assert.equal(runtime.capabilityRegistry.getByIntent('WORK_ASSISTANT').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('WORK_ASSISTANT').supportedIntents, ['WORK_ASSISTANT']);
  assert.equal(runtime.capabilityRegistry.getByIntent('GOOGLE_DRIVE').availability, 'DISABLED',
    'Google operations must remain disabled until their specific connected adapters are registered');
  assert.equal(runtime.capabilityRegistry.getByIntent('COMPLAINT_DISPUTE').supportedIntents.includes('COMPLAINT_DISPUTE'), true);
  assert.equal(runtime.capabilityRegistry.getByIntent('SAFETY_SECURITY').supportedIntents.includes('SAFETY_SECURITY'), false);
  for (const item of runtimeDomains) {
    if (expectedRegistered.includes(item.capabilityId)) {
      assert.ok(item.supportedIntents.length > 0, item.capabilityId + ' must have an explicit intent allowlist');
    } else {
      assert.deepEqual(item.supportedIntents, [], item.capabilityId + ' must remain disabled without an adapter');
    }
  }
});


test('Core 2.0 preserves the full back-office feature inventory without falsely enabling an unmigrated adapter', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' }
  });
  const businessFeatures = CORE_V2_FEATURE_CATALOG.filter(feature =>
    ['BUSINESS_HELP', 'TRADES_HIRE'].some(intent => feature.intent.includes(intent))
  );
  const ids = new Set(businessFeatures.map(feature => feature.id));
  for (const id of [
    'business.profiles_ledger',
    'business.quote_preparation',
    'business.invoice_preparation'
  ]) assert.ok(ids.has(id), 'missing preserved back-office feature: ' + id);
  assert.equal(runtime.capabilityRegistry.getByIntent('BUSINESS_HELP').capabilityId, 'business.administration');
  assert.equal(runtime.capabilityRegistry.getByIntent('BUSINESS_HELP').availability, 'PREPARATION_ONLY');
  assert.deepEqual(runtime.capabilityRegistry.getByIntent('BUSINESS_HELP').supportedIntents, ['BUSINESS_HELP']);
});

test('Core 2.0 accepts an explicitly injected inbound event store for coordinated webhook-ledger integration', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const inboundEventStore = {
    async claim() { return { ok: true, claimed: true, token: 'preclaimed' }; },
    async complete() { return { ok: true }; },
    async markRecoveryRequired() { return { ok: true }; },
    async recordPreparedResult() { return { ok: true }; },
    async reclaimRecovery() { return { ok: true, claimed: true, token: 'recovery' }; }
  };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    inboundEventStore
  });
  assert.equal(runtime.eventStore, inboundEventStore);
});

test('Core 2.0 rejects an injected inbound event store missing recovery-safe lifecycle methods', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  assert.throws(() => createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    inboundEventStore: { async claim() {}, async complete() {} }
  }), /durable inbound-event lifecycle contract/);
});


test('Core runtime forwards the exact validated envelope without a second interpretation', async () => {
  const db = {
    prepare() {
      return {
        bind() {
          return {
            async all() { return { results: [] }; },
            async first() { return null; },
            async run() { return { meta: { changes: 1 } }; }
          };
        }
      };
    },
    async batch() { return []; }
  };
  let interpreterCalls = 0;
  let completed = 0;
  const inboundEventStore = {
    async claim() { return { ok: true, claimed: true, token: 'worker-owned-token' }; },
    async complete() { completed += 1; return { ok: true }; },
    async markRecoveryRequired() { return { ok: true }; },
    async recordPreparedResult() { return { ok: true }; },
    async reclaimRecovery() { return { ok: true, claimed: false }; }
  };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { throw new Error('unexpected model call'); } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    inboundEventStore,
    interpretInbound: async () => { interpreterCalls += 1; throw new Error('second interpretation forbidden'); }
  });
  const validated = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'bridge-interpretation-1',
    language: 'en',
    tasks: [],
    journey: { disposition: 'NONE' }
  }, 'hello');
  assert.equal(validated.ok, true);
  const result = await runtime.coordinateInbound({
    message: 'hello',
    actorId: '+27820000000',
    provider: 'GREEN_API',
    eventId: 'provider-event-1',
    eventTimestamp: 1800000000000,
    validatedEnvelope: validated.value
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'NO_TASKS');
  assert.equal(interpreterCalls, 0);
  assert.equal(completed, 1);

  const blockedLegacyHandoff = await runtime.coordinateInbound({
    message: 'hello',
    actorId: '+27820000000',
    provider: 'GREEN_API',
    eventId: 'provider-event-2',
    eventTimestamp: 1800000000001,
    validatedEnvelope: validated.value,
    legacyJourneyContextPresent: true
  });
  assert.equal(blockedLegacyHandoff.ok, false);
  assert.equal(blockedLegacyHandoff.code, 'PREVALIDATED_ENVELOPE_JOURNEY_CONTEXT_UNSUPPORTED');
  assert.equal(interpreterCalls, 0);
});


test('Core back-office read adapter refuses invoice creation, paid marking, document sending and profile changes without side effects', async () => {
  const actorId = '27820001111';
  const writeAttempts = [];
  const operationValues = [
    'CREATE_INVOICE',
    'MARK_INVOICE_PAID',
    'SEND_DOCUMENT',
    'CLEAR_BUSINESS_PROFILE'
  ];
  const taskStore = {
    async get(owner, taskId) {
      assert.equal(owner, actorId);
      return {
        schemaVersion: 1,
        taskId,
        actorId,
        capabilityId: 'business.administration',
        intent: 'BUSINESS_HELP',
        status: 'PLANNED',
        version: 1,
        entities: [{ type: 'operation', value: taskId }]
      };
    }
  };
  const adapter = createBusinessBackOfficeReadAdapter({
    taskStore,
    env: {
      USERS_KV: {
        async get() { return null; },
        async put(key) { writeAttempts.push(['put', key]); },
        async delete(key) { writeAttempts.push(['delete', key]); }
      }
    }
  });

  assert.deepEqual(adapter.supportedIntents, ['BUSINESS_HELP']);
  for (const operation of operationValues) {
    const result = await adapter.start({
      actorId,
      task: {
        taskId: operation,
        actorId,
        capabilityId: 'business.administration',
        intent: 'BUSINESS_HELP'
      }
    });
    assert.equal(result.ok, false, operation);
    assert.equal(result.code, 'BUSINESS_BACK_OFFICE_OPERATION_NOT_YET_SUPPORTED', operation);
  }
  assert.deepEqual(writeAttempts, [],
    'unmigrated back-office writes must not alter the legacy ledger or business profile');
});


test('Core runtime registers only the read-only project intents when a trusted project service is supplied', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const projectService = {
    async readWorkQueue() { return { ok: true, queue: { items: [] } }; },
    async readScheduleCalendar() { return { ok: true, calendar: { entries: [] } }; },
    async readProjectReminderDeliveryStatus() { return { ok: true, status: {} }; }
  };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    projectService
  });
  const capability = runtime.capabilityRegistry.getByIntent('PROJECT_MANAGEMENT');
  assert.equal(capability.availability, 'PREPARATION_ONLY');
  assert.deepEqual(capability.supportedIntents, ['PROJECT_MANAGEMENT', 'PROJECT_REMINDER_STATUS']);
  assert.equal(runtime.capabilityRegistry.getByIntent('WHATSAPP_ACCOUNT_LINK').supportedIntents.includes('WHATSAPP_ACCOUNT_LINK'), false);
  assert.equal(runtime.capabilityRegistry.getByIntent('WHATSAPP_ACCOUNT_UNLINK').supportedIntents.includes('WHATSAPP_ACCOUNT_UNLINK'), false);
});

test('Core runtime composes the D1 project application service only with a trusted workspace authority source', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const env = {
    DB: db,
    AI: { async run() { return { response: '{}' }; } },
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456'
  };
  const projectWorkspaceAuthority = createD1ProjectWorkspaceAuthority(db);
  const runtime = createCoreV2Runtime({ env, projectWorkspaceAuthority });
  const capability = runtime.capabilityRegistry.getByIntent('PROJECT_MANAGEMENT');
  assert.equal(capability.availability, 'PREPARATION_ONLY');
  assert.deepEqual(capability.supportedIntents, ['PROJECT_MANAGEMENT', 'PROJECT_REMINDER_STATUS']);
  assert.equal(typeof runtime.taskAdapters['work.project-management'].start, 'function');
  assert.ok(runtime.executionRegistry.list().some((item) => item.provider === 'core-projects' && item.domains.includes('other')));
  assert.throws(() => createCoreV2Runtime({
    env,
    resolveWorkspaceAuthorityContext: {}
  }), /workspace authority resolver must be a trusted function/);
  assert.throws(() => createCoreV2Runtime({
    env,
    projectWorkspaceAuthority: { resolveWorkspaceAuthorityContext() {} }
  }), /projectWorkspaceAuthority must expose trusted resolve and bind methods/);
});

test('Core runtime rejects a project service without all trusted read methods and rejects duplicate adapter composition', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const env = { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' };
  assert.throws(() => createCoreV2Runtime({ env, projectService: { async readWorkQueue() {} } }),
    /trusted project read service/);
  const projectService = {
    async readWorkQueue() { return { ok: true }; },
    async readScheduleCalendar() { return { ok: true }; },
    async readProjectReminderDeliveryStatus() { return { ok: true }; }
  };
  const injected = {
    capabilityId: 'work.project-management',
    supportedIntents: ['PROJECT_MANAGEMENT'],
    async start() { return { ok: true }; },
    async advance() { return { ok: true }; },
    async reconcile() { return { ok: true }; }
  };
  assert.throws(() => createCoreV2Runtime({
    env, projectService, capabilityAdapters: { 'work.project-management': injected }
  }), /Supply projectService or a project capability adapter, not both/);
});


test('Core 2.0 composes the configured Stitch payment connector behind its approval gateway', () => {
  const db = { prepare() { return {}; }, batch() { return Promise.resolve([]); } };
  const runtime = createCoreV2Runtime({
    env: {
      DB: db,
      AI: { async run() { return { response: '{}' }; } },
      EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456',
      STITCH_CLIENT_ID: 'stitch-client',
      STITCH_CLIENT_SECRET: 'stitch-secret',
      STITCH_MERCHANT_ID: 'stitch-merchant'
    }
  });
  assert.deepEqual(runtime.executionRegistry.list().find(item => item.provider === 'stitch-payshap'), {
    provider: 'stitch-payshap',
    domains: ['commerce']
  });
  assert.equal(typeof runtime.prepareAction, 'function');
  assert.equal(typeof runtime.executeAction, 'function');
});
