import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreV2Runtime } from '../src/core/runtime.js';

function fixtureDb(initialState) {
  let row = { state_json: JSON.stringify(initialState), updated_at: 1000 };
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          if (/^SELECT state_json, updated_at FROM mrai_journey_state/.test(sql.trim())) {
            return { async first() { return { ...row }; } };
          }
          if (/^UPDATE mrai_journey_state SET state_json/.test(sql.trim())) {
            return { async run() {
              if (row.updated_at !== args[3] || row.state_json !== args[4]) {
                return { meta: { changes: 0 } };
              }
              row = { state_json: args[0], updated_at: args[1] };
              return { meta: { changes: 1 } };
            } };
          }
          throw new Error('Unexpected SQL: ' + sql);
        }
      };
    },
    async batch() { return []; },
    getState() { return JSON.parse(row.state_json); }
  };
  return db;
}

test('Core runtime exposes the legacy food continuity port without enabling checkout execution', async () => {
  const db = fixtureDb({
    cart: [], step: 'STATE_IDLE',
    blockedOperations: [{ id: 'google-1', kind: 'GOOGLE_CALENDAR_CREATE', status: 'BLOCKED' }],
    futureField: { preserve: true }
  });
  let ownershipChecks = 0;
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    assertWriteOwnership: async () => { ownershipChecks += 1; }
  });

  assert.equal(typeof runtime.legacyFoodStateStore.read, 'function');
  assert.equal(typeof runtime.legacyFoodStateStore.patchFoodState, 'function');
  assert.equal((await runtime.inspectLegacyFoodState('27821234567')).ok, true);
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').availability, 'PREPARATION_ONLY');
  assert.equal(runtime.capabilityRegistry.getByIntent('FOOD_GROCERY_ORDER').supportedIntents.includes('FOOD_GROCERY_ORDER'), true);

  const before = await runtime.legacyFoodStateStore.read('27821234567');
  const saved = await runtime.legacyFoodStateStore.patchFoodState({
    actorPhone: '27821234567',
    expectedSourceVersion: before.sourceVersion,
    expectedSourceHash: before.sourceHash,
    now: 2000,
    set: { foodRecommendationPending: true }
  });
  assert.equal(saved.ok, true);
  assert.equal(db.getState().foodRecommendationPending, true);
  assert.deepEqual(db.getState().futureField, { preserve: true });
  assert.deepEqual(db.getState().blockedOperations, [{
    id: 'google-1', kind: 'GOOGLE_CALENDAR_CREATE', status: 'BLOCKED'
  }]);
  assert.ok(ownershipChecks >= 3);
});

test('Core food continuity reads and writes stop when the WhatsApp sender fence is lost', async () => {
  const db = fixtureDb({ cart: [], step: 'STATE_IDLE' });
  let writes = 0;
  const rawPrepare = db.prepare.bind(db);
  db.prepare = (sql) => {
    const statement = rawPrepare(sql);
    return {
      bind(...args) {
        const bound = statement.bind(...args);
        return {
          async first() { return bound.first(); },
          async run() { writes += 1; return bound.run(); }
        };
      }
    };
  };
  const runtime = createCoreV2Runtime({
    env: { DB: db, AI: { async run() { return { response: '{}' }; } }, EXECUTION_DATA_ENCRYPTION_KEY: 'test-only-core-record-encryption-key-123456' },
    assertWriteOwnership: async () => { throw new Error('SENDER_FENCE_LOST'); }
  });
  await assert.rejects(runtime.legacyFoodStateStore.read('27821234567'), /SENDER_FENCE_LOST/);
  assert.equal(writes, 0);
});
