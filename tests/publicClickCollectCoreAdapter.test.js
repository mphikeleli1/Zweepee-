import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicClickCollectTaskAdapter } from '../src/core/adapters/publicClickCollectTaskAdapter.js';

function makeStore(task) {
  let current = structuredClone(task);
  return {
    async get(actorId, taskId) {
      return actorId === current.actorId && taskId === current.taskId ? structuredClone(current) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (actorId !== current.actorId || taskId !== current.taskId ||
          version !== current.version || status !== current.status) return false;
      current = structuredClone(next);
      return true;
    },
    current: () => structuredClone(current)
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

test('Core merchant adapter discovers an open-world verified collection channel and prepares only', async () => {
  let request;
  const store = makeStore(task());
  const adapter = createPublicClickCollectTaskAdapter({
    taskStore: store,
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.com/api', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (_url, options) => {
      request = JSON.parse(options.body);
      return new Response(JSON.stringify({
        ok: true, businessVerified: true, identityEvidenceId: 'evidence-1',
        businessId: 'business-1', businessName: 'Independent Pharmacy',
        category: 'Pharmacy', area: 'Sandton', branch: 'Sandton',
        channelUrl: 'https://www.pharmacy.example.com/order', verifiedHost: 'pharmacy.example.com',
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
});

test('Core merchant adapter refuses to discover without a merchant and collection area', async () => {
  const adapter = createPublicClickCollectTaskAdapter({ taskStore: makeStore(task('RETAIL_SHOPPING', [
    { type: 'item', value: 'headphones' }
  ])), capabilityId: 'commerce.retail', supportedIntents: ['RETAIL_SHOPPING'] });
  const result = await adapter.start({
    actorId: 'wa:+27000000000',
    task: task('RETAIL_SHOPPING', [{ type: 'item', value: 'headphones' }])
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'MERCHANT_AND_COLLECTION_AREA_REQUIRED');
});
