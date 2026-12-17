import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicClickCollectTaskAdapter, resolvePublicClickCollectOperation } from '../src/core/adapters/publicClickCollectTaskAdapter.js';

function makeStore(task) {
  let current = structuredClone(task);
  let failNext = false;
  return {
    async get(actorId, taskId) {
      return actorId === current.actorId && taskId === current.taskId ? structuredClone(current) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (failNext) { failNext = false; return false; }
      if (actorId !== current.actorId || taskId !== current.taskId ||
          version !== current.version || status !== current.status) return false;
      current = structuredClone(next);
      return true;
    },
    current: () => structuredClone(current),
    failNextWrite: () => { failNext = true; }
  };
}


function makeJourneyStore() {
  const records = new Map();
  return {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, journeyId) {
      const record = records.get(actorId + ':' + journeyId);
      return record ? structuredClone(record) : null;
    },
    async compareAndSwap(actorId, journeyId, version, next) {
      const key = actorId + ':' + journeyId;
      const current = records.get(key);
      if (!current || current.version !== version) return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

const task = (intent = 'FOOD_GROCERY_ORDER', entities = [
  { type: 'store', value: 'independent pharmacy' },
  { type: 'collection_location', value: 'Sandton' }
]) => ({
  actorId: 'wa:+27000000000', taskId: 'task-1', intent,
  capabilityId: intent === 'RETAIL_SHOPPING' ? 'commerce.retail' : 'commerce.food',
  status: 'PLANNED', version: 1, entities
});


test('merchant adapter accepts only supported structured operations and refuses cancellation/status tasks', async () => {
  assert.deepEqual(resolvePublicClickCollectOperation({ entities: [] }), {
    ok: true, operation: 'DISCOVER_AND_PREPARE'
  });
  assert.deepEqual(resolvePublicClickCollectOperation({ entities: [
    { type: 'operation', value: 'click and collect' }
  ] }), { ok: true, operation: 'DISCOVER_AND_PREPARE' });
  assert.equal(resolvePublicClickCollectOperation({ entities: [
    { type: 'operation', value: 'cancel' }
  ] }).ok, false);

  const original = task('RETAIL_SHOPPING', [
    { type: 'store', value: 'independent pharmacy' },
    { type: 'collection_location', value: 'Sandton' },
    { type: 'operation', value: 'cancel' }
  ]);
  const store = makeStore(original);
  let externalCalls = 0;
  const adapter = createPublicClickCollectTaskAdapter({
    taskStore: store, journeyStore: makeJourneyStore(),
    capabilityId: 'commerce.retail', supportedIntents: ['RETAIL_SHOPPING'],
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.com/api', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => { externalCalls += 1; throw new Error('must not be called'); }
  });
  const result = await adapter.start({ actorId: original.actorId, task: original, now: 1000 });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'MERCHANT_OPERATION_NOT_SUPPORTED');
  assert.equal(externalCalls, 0);
  assert.equal(store.current().status, 'PLANNED');
});

test('Core merchant adapter discovers an open-world verified collection channel and prepares only', async () => {
  let request;
  const store = makeStore(task());
  const adapter = createPublicClickCollectTaskAdapter({
    taskStore: store,
    journeyStore: makeJourneyStore(),
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.com/api', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (_url, options) => {
      request = JSON.parse(options.body);
      if (request.operation === 'catalog') {
        return new Response(JSON.stringify({
          ok: true, currency: 'ZAR', checkedAt: Date.now(),
          items: [{ id: 'item-1', name: 'Test product', priceCents: 1250, available: true }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        ok: true, businessVerified: true, identityEvidenceId: 'evidence-1',
        businessId: 'business-1', businessName: 'Independent Pharmacy',
        category: 'Pharmacy', area: 'Sandton', branch: 'Sandton',
        channelUrl: 'https://www.pharmacy.co.za/order', verifiedHost: 'pharmacy.co.za',
        channelType: 'WEB', fulfilment: 'CLICK_AND_COLLECT'
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  const result = await adapter.start({ actorId: 'wa:+27000000000', task: task(), now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.orderSubmissionEnabled, false);
  assert.equal(result.customerMustCompleteSensitiveSteps, true);
  assert.equal(request.discoveryMode, 'OPEN_WORLD');
  assert.equal(request.categoryPolicy, 'OPEN_WORLD');
  assert.equal(request.unlistedCategoriesAllowed, true);
  assert.equal(store.current().preparedActionRef.discovery.identityEvidenceId, 'evidence-1');
  assert.equal(store.current().preparedActionRef.discovery.catalogueStatus, 'VERIFIED_ITEMS_AVAILABLE');
  assert.equal(store.current().preparedActionRef.discovery.catalogue[0].priceCents, 1250);
});

test('Core merchant adapter asks for the merchant before attempting discovery', async () => {
  const adapter = createPublicClickCollectTaskAdapter({ taskStore: makeStore(task('RETAIL_SHOPPING', [
    { type: 'item', value: 'headphones' }
  ])), journeyStore: makeJourneyStore(), capabilityId: 'commerce.retail', supportedIntents: ['RETAIL_SHOPPING'] });
  const result = await adapter.start({
    actorId: 'wa:+27000000000',
    task: task('RETAIL_SHOPPING', [{ type: 'item', value: 'headphones' }])
  });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'WAITING_FOR_USER_INPUT');
  assert.equal(result.journey.data.awaiting, 'merchant');
  assert.match(result.journey.currentQuestion.text, /Which shop or merchant/);
});


test('Core merchant adapter asks one missing discovery question and resumes through a durable journey', async () => {
  const store = makeStore(task('RETAIL_SHOPPING', [{ type: 'store', value: 'independent pharmacy' }]));
  const journeys = makeJourneyStore();
  const adapter = createPublicClickCollectTaskAdapter({
    taskStore: store, journeyStore: journeys, capabilityId: 'commerce.retail', supportedIntents: ['RETAIL_SHOPPING'],
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.com/api', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.operation, 'discover_any');
      return new Response(JSON.stringify({
        ok: true, businessVerified: true, identityEvidenceId: 'evidence-2',
        businessId: 'business-2', businessName: 'Independent Pharmacy',
        category: 'Pharmacy', area: 'Sandton', branch: 'Sandton',
        channelUrl: 'https://www.pharmacy.co.za/order', verifiedHost: 'pharmacy.co.za',
        channelType: 'WEB', fulfilment: 'CLICK_AND_COLLECT'
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });
  const original = task('RETAIL_SHOPPING', [{ type: 'store', value: 'independent pharmacy' }]);
  const started = await adapter.start({ actorId: original.actorId, task: original, now: 1000 });
  assert.equal(started.ok, true);
  assert.equal(started.task.status, 'WAITING_FOR_USER_INPUT');
  assert.equal(started.journey.currentQuestion.text, 'Which town, suburb or area should I check for collection?');
  assert.equal(started.journey.data.awaiting, 'area');

  store.failNextWrite();
  const advanced = await adapter.advance({
    actorId: original.actorId, journey: started.journey, answer: 'Sandton',
    inboundEventId: 'GREEN_API:event-1', now: 2000
  });
  assert.equal(advanced.ok, false);
  assert.equal(advanced.code, 'MERCHANT_DISCOVERY_STATE_SYNC_PENDING');
  const recovered = await adapter.reconcile({ actorId: original.actorId, journeyId: started.journey.journeyId, now: 3000 });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.task.status, 'PREPARED');
  assert.equal(recovered.discovery.identityEvidenceId, 'evidence-2');
  assert.equal((await journeys.get(original.actorId, started.journey.journeyId)).status, 'COMPLETED');
});
