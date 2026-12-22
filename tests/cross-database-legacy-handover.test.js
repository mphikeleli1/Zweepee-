import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrossDatabaseLegacyHandover } from '../src/core/compatibility/crossDatabaseLegacyJourneyHandover.js';

function db() {
  return {
    prepare() {
      return {
        bind() { return this; },
        async first() { return null; },
        async run() { return { meta: { changes: 0 } }; }
      };
    },
    async batch() { return []; }
  };
}

test('cross-database handover requires both D1 bindings and a sender-fence verifier', () => {
  assert.throws(() => createCrossDatabaseLegacyHandover({ workerDb: db(), coreDb: db() }), /sender-fence verifier/);
  assert.throws(() => createCrossDatabaseLegacyHandover({
    workerDb: db(), assertWriteOwnership: async () => true
  }), /coreDb/);
});

test('prepare fails closed when the current sender fence cannot be verified', async () => {
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb: db(), coreDb: db(),
    assertWriteOwnership: async () => { throw new Error('stale fence'); }
  });
  const result = await coordinator.prepare({});
  assert.deepEqual(result, {
    ok: false, code: 'CROSS_DB_SENDER_FENCE_INVALID', retrySafe: true
  });
});

test('prepare rejects incomplete identity, claim and source proof before any database write', async () => {
  let writes = 0;
  const tracked = {
    prepare() {
      writes += 1;
      return { bind() { return this; }, async first() { return null; } };
    },
    async batch() { writes += 1; return []; }
  };
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb: tracked, coreDb: db(), assertWriteOwnership: async () => true
  });
  const result = await coordinator.prepare({});
  assert.deepEqual(result, { ok: false, code: 'CROSS_DB_HANDOVER_INPUT_INVALID' });
  assert.equal(writes, 0);
});

test('recovery cannot proceed without a durable Worker handover intent', async () => {
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb: db(), coreDb: db(), assertWriteOwnership: async () => true
  });
  const result = await coordinator.recover('missing-intent', 1700000000000);
  assert.deepEqual(result, { ok: false, code: 'CROSS_DB_INTENT_NOT_FOUND' });
});
