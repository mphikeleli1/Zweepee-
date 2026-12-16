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
    }
  };
}
function makeJourneyStore() {
  const records = new Map();
  return {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record)); return true;
    },
    async get(actorId, journeyId) {
      const record = records.get(actorId + ':' + journeyId);
      return record ? structuredClone(record) : null;
    },
    async compareAndSwap(actorId, journeyId, version, next) {
      const key = actorId + ':' + journeyId, current = records.get(key);
      if (!current || current.version !== version) return false;
      records.set(key, structuredClone(next)); return true;
    }
  };
}
const task = {
  actorId: 'wa:+27000000000', taskId: 'candidate-task', intent: 'RETAIL_SHOPPING',
  capabilityId: 'commerce.retail', status: 'PLANNED', version: 1,
  entities: [
    { type: 'store', value: 'independent pharmacy' },
    { type: 'collection_location', value: 'Sandton' }
  ]
};
test('Core merchant adapter verifies the exact public channel selected by the customer', async () => {
  const original = task('RETAIL_SHOPPING', [
    { type: 'store', value: 'independent pharmacy' },
    { type: 'collection_location', value: 'Sandton' }
  ]);
  const store = makeStore(original);
  const journeys = makeJourneyStore();
  const calls = [];
  const adapter = createPublicClickCollectTaskAdapter({
    taskStore: store, journeyStore: journeys,
    capabilityId: 'commerce.retail', supportedIntents: ['RETAIL_SHOPPING'],
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.com/api', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (_url, options) => {
      const body = JSON.parse(options.body);
      calls.push(body.operation);
      if (body.operation === 'discover_any') {
        return new Response(JSON.stringify({
          ok: true, needsHumanSelection: true,
          candidates: [{ title: 'Sandton branch', url: 'https://merchant.co.za/order' }]
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      if (body.operation === 'verify_candidate') {
        return new Response(JSON.stringify({
          ok: true, businessVerified: true, identityEvidenceId: 'candidate-evidence',
          businessId: 'merchant-1', businessName: 'Independent Pharmacy',
          category: 'Pharmacy', area: 'Sandton', branch: 'Sandton branch',
          channelUrl: 'https://merchant.co.za/order', verifiedHost: 'merchant.co.za',
          channelType: 'WEB', fulfilment: 'CLICK_AND_COLLECT'
        }), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      return new Response(JSON.stringify({
        ok: true, currency: 'ZAR', checkedAt: Date.now(),
        items: [{ id: 'rx-free-1', name: 'Non-prescription item', priceCents: 500, available: true }]
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
  });

  const started = await adapter.start({ actorId: original.actorId, task: original, now: 1000 });
  assert.equal(started.ok, true);
  assert.equal(started.task.status, 'WAITING_FOR_USER_INPUT');
  assert.equal(started.journey.data.awaiting, 'candidate');
  const completed = await adapter.advance({
    actorId: original.actorId, journey: started.journey, answer: '1',
    inboundEventId: 'GREEN_API:event-candidate', now: 2000
  });
  assert.equal(completed.ok, true);
  assert.equal(completed.task.status, 'PREPARED');
  assert.equal(completed.discovery.channelUrl, 'https://merchant.co.za/order');
  assert.equal(completed.discovery.identityEvidenceId, 'candidate-evidence');
  assert.deepEqual(calls, ['discover_any', 'verify_candidate', 'catalog']);
});
