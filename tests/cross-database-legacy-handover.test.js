import test from 'node:test';
import assert from 'node:assert/strict';
import { createCrossDatabaseLegacyHandover } from '../src/core/compatibility/crossDatabaseLegacyJourneyHandover.js';

function db() {
  return {
    prepare() {
      return { bind() { return this; }, async first() { return null; } };
    },
    async batch() { return []; }
  };
}

test('cross-database handover requires sender identity, both D1 bindings and a sender-fence verifier', () => {
  assert.throws(() => createCrossDatabaseLegacyHandover({ workerDb: db(), coreDb: db(), senderPhoneNumber: '27820000000' }), /sender-fence verifier/);
  assert.throws(() => createCrossDatabaseLegacyHandover({
    workerDb: db(), senderPhoneNumber: '27820000000', assertWriteOwnership: async () => true
  }), /coreDb/);
});

test('prepare fails closed when the current sender fence cannot be verified', async () => {
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb: db(), coreDb: db(), senderPhoneNumber: '27820000000',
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
    workerDb: tracked, coreDb: db(), senderPhoneNumber: '27820000000', assertWriteOwnership: async () => true
  });
  const result = await coordinator.prepare({});
  assert.deepEqual(result, { ok: false, code: 'CROSS_DB_HANDOVER_INPUT_INVALID' });
  assert.equal(writes, 0);
});

test('manual-review legacy state cannot enter automatic cross-database transfer', async () => {
  let writes = 0;
  const tracked = {
    prepare() {
      writes += 1;
      return { bind() { return this; }, async first() { return null; } };
    },
    async batch() { writes += 1; return []; }
  };
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb: tracked, coreDb: db(), senderPhoneNumber: '27820000000', assertWriteOwnership: async () => true
  });
  const now = 1700000000000;
  const phone = '27820000000';
  const result = await coordinator.prepare({
    intentId: 'handover-1',
    legacyPhoneNumber: phone,
    sourceVersion: now,
    sourcePayload: JSON.stringify({ heavyweightJourney: { stage: 'WAITING' } }),
    identity: {
      actorId: 'actor-1', verified: true, channel: 'WHATSAPP',
      provider: 'GREEN_API', address: phone + '@c.us', identityVersion: '1'
    },
    // This is the real Worker claim result: its token is the
    // whatsapp_inbound_events.processing_token, not the sender DO fence.
    inboundClaim: {
      claimed: true, provider: 'GREEN_API', messageId: 'message-1',
      token: 'worker-processing-token-123456'
    },
    coreJourney: {
      schemaVersion: 1, actorId: 'actor-1', journeyId: 'journey-1',
      taskId: 'task-1', status: 'ACTIVE', version: 1,
      createdAt: now, updatedAt: now
    },
    messageHash: 'a'.repeat(64),
    now
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_HANDOVER_REQUIRES_DOMAIN_REVIEW');
  assert.equal(writes, 0);
});

test('recovery cannot proceed without a durable Worker handover intent', async () => {
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb: db(), coreDb: db(), senderPhoneNumber: '27820000000', assertWriteOwnership: async () => true
  });
  const result = await coordinator.recover('missing-intent', 1700000000000);
  assert.deepEqual(result, { ok: false, code: 'CROSS_DB_INTENT_NOT_FOUND' });
});


test('pending recovery listing is sender-scoped and bounded', async () => {
  let selectedSql = '';
  let selectedArgs = [];
  let fenceChecks = 0;
  const workerDb = {
    prepare(sql) {
      selectedSql = sql;
      return {
        bind(...args) { selectedArgs = args; return this; },
        async all() { return { results: [{ intent_id: 'intent-1', status: 'PREPARED' }] }; }
      };
    },
    async batch() { return []; }
  };
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb, coreDb: db(), senderPhoneNumber: '27820000000',
    assertWriteOwnership: async () => { fenceChecks += 1; }
  });
  const result = await coordinator.listRecoverable({ phoneNumber: '27820000000', limit: 5 });
  assert.equal(result.ok, true);
  assert.deepEqual(result.intents, [{ intent_id: 'intent-1', status: 'PREPARED' }]);
  assert.equal(fenceChecks, 1);
  assert.match(selectedSql, /WHERE phone_number=\? AND status IN \('PREPARED','CORE_COMMITTED'\)/);
  assert.deepEqual(selectedArgs, ['27820000000', 5]);
});

test('pending recovery listing rejects invalid or unbounded sender queries before database access', async () => {
  let reads = 0;
  const workerDb = {
    prepare() { reads += 1; return { bind() { return this; }, async all() { return { results: [] }; } }; },
    async batch() { return []; }
  };
  const coordinator = createCrossDatabaseLegacyHandover({
    workerDb, coreDb: db(), senderPhoneNumber: '27820000000', assertWriteOwnership: async () => true
  });
  assert.equal((await coordinator.listRecoverable({ phoneNumber: 'not-a-phone' })).code,
    'CROSS_DB_RECOVERY_QUERY_INVALID');
  assert.equal((await coordinator.listRecoverable({ phoneNumber: '27820000000', limit: 1000 })).code,
    'CROSS_DB_RECOVERY_QUERY_INVALID');
  assert.equal(reads, 0);
});
