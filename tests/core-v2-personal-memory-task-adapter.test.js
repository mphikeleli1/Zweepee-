import test from 'node:test';
import assert from 'node:assert/strict';
import { createPersonalMemoryTaskAdapter } from '../src/core/adapters/personalMemoryTaskAdapter.js';

function fixture({ taskOverrides = {}, vaultStatus = { enabled: true, categories: { home_and_property: true, economic_activity: true } } } = {}) {
  const record = {
    taskId: 'memory-task-1', actorId: '27820000000',
    capabilityId: 'memory.personal_vault', intent: 'PERSONAL_MEMORY',
    inboundEventId: 'inbound-event-1', status: 'PLANNED', version: 1,
    confidence: 0.99,
    evidence: [{ text: 'I moved to Sandton.' }],
    entities: [{ type: 'category', value: 'HOME' }, { type: 'subject', value: 'SELF' }],
    ...taskOverrides
  };
  const store = {
    value: structuredClone(record),
    async get(actorId, taskId) {
      return actorId === this.value.actorId && taskId === this.value.taskId
        ? structuredClone(this.value) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (actorId !== this.value.actorId || taskId !== this.value.taskId ||
          version !== this.value.version || status !== this.value.status) return false;
      this.value = structuredClone(next);
      return true;
    }
  };
  const namespace = {
    idFromName(name) { return name; },
    get(name) {
      return { async fetch(url) {
        assert.equal(name, 'whatsapp:27820000000');
        assert.equal(url, 'https://user-passport-do/vault/status');
        return { ok: true, async json() { return vaultStatus; } };
      } };
    }
  };
  const env = {
    USER_PASSPORT_DO: namespace,
    DB: { prepare() {} },
    EXECUTION_DATA_ENCRYPTION_KEY: 'test-personal-memory-encryption-key-123456'
  };
  return { store, env };
}

test('Core captures only high-confidence self facts after vault consent and category checks', async () => {
  const f = fixture();
  let remembered = null;
  const adapter = createPersonalMemoryTaskAdapter({
    taskStore: f.store, env: f.env, now: () => 100,
    memoryStoreFactory: () => ({ async remember(owner, fact) {
      remembered = { owner, fact };
      return { ok: true, memory: { memoryId: 'memory-1' } };
    } })
  });
  const result = await adapter.start({ actorId: f.store.value.actorId, task: f.store.value });
  assert.equal(result.ok, true);
  assert.equal(result.result.saved, true);
  assert.equal(remembered.owner, '27820000000');
  assert.equal(remembered.fact.category, 'HOME');
  assert.equal(remembered.fact.sourceType, 'WHATSAPP_MESSAGE');
  assert.equal(remembered.fact.status, 'USER_PROVIDED');
  assert.equal(remembered.fact.sourceRef, 'inbound-event-1');
  assert.equal(f.store.value.status, 'PREPARED');
});

test('disabled vault categories are not written and produce a safe prepared outcome', async () => {
  const f = fixture({ vaultStatus: { enabled: true, categories: { home_and_property: false } } });
  let writes = 0;
  const adapter = createPersonalMemoryTaskAdapter({
    taskStore: f.store, env: f.env,
    memoryStoreFactory: () => ({ async remember() { writes++; return { ok: true }; } })
  });
  const result = await adapter.start({ actorId: f.store.value.actorId, task: f.store.value });
  assert.equal(result.result.saved, false);
  assert.equal(result.result.reason, 'MEMORY_CATEGORY_DISABLED');
  assert.equal(writes, 0);
});

test('low-confidence or non-self facts are never saved', async () => {
  for (const taskOverrides of [{ confidence: 0.84 }, {
    entities: [{ type: 'category', value: 'HOME' }, { type: 'subject', value: 'OTHER' }]
  }]) {
    const f = fixture({ taskOverrides });
    let writes = 0;
    const adapter = createPersonalMemoryTaskAdapter({
      taskStore: f.store, env: f.env,
      memoryStoreFactory: () => ({ async remember() { writes++; return { ok: true }; } })
    });
    const result = await adapter.start({ actorId: f.store.value.actorId, task: f.store.value });
    assert.equal(result.result.saved, false);
    assert.equal(result.result.reason, 'NOT_HIGH_CONFIDENCE_SELF_FACT');
    assert.equal(writes, 0);
  }
});

test('economic activity remains user-declared and uses the dedicated evidence recorder', async () => {
  const f = fixture({ taskOverrides: {
    entities: [
      { type: 'category', value: 'ECONOMIC_ACTIVITY' },
      { type: 'subject', value: 'SELF' },
      { type: 'event_type', value: 'RENT' },
      { type: 'amount', value: 'R6500' },
      { type: 'currency', value: 'ZAR' },
      { type: 'date', value: '2026-12-01' }
    ]
  } });
  let recorded = null;
  const adapter = createPersonalMemoryTaskAdapter({
    taskStore: f.store, env: f.env, now: () => 100,
    economicTrackFactory: () => ({ async record(owner, event, options) {
      recorded = { owner, event, options };
      return { ok: true, memory: { memoryId: 'economic-1' } };
    } })
  });
  const result = await adapter.start({ actorId: f.store.value.actorId, task: f.store.value });
  assert.equal(result.result.saved, true);
  assert.equal(recorded.event.eventType, 'RENT_PAYMENT');
  assert.equal(recorded.event.amountMinor, 650000);
  assert.equal(recorded.event.paidAt, null);
  assert.equal(recorded.options.sourceRef, 'inbound-event-1');
});

test('replay reconciles the prepared result without writing memory twice', async () => {
  const f = fixture();
  let writes = 0;
  const adapter = createPersonalMemoryTaskAdapter({
    taskStore: f.store, env: f.env,
    memoryStoreFactory: () => ({ async remember() { writes++; return { ok: true, memory: { memoryId: 'm1' } }; } })
  });
  await adapter.start({ actorId: f.store.value.actorId, task: f.store.value });
  const replay = await adapter.reconcile({ actorId: f.store.value.actorId, taskId: f.store.value.taskId });
  assert.equal(replay.replay, true);
  assert.equal(writes, 1);
});

test('memory-management PIN workflows are not claimed by the capture adapter', () => {
  const f = fixture();
  const adapter = createPersonalMemoryTaskAdapter({ taskStore: f.store, env: f.env });
  assert.deepEqual(adapter.supportedIntents, ['PERSONAL_MEMORY']);
});
