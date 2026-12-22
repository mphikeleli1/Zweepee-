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
    workerDb: tracked, coreDb: db(), assertWriteOwnership: async () => true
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
    workerDb: db(), coreDb: db(), assertWriteOwnership: async () => true
  });
  const result = await coordinator.recover('missing-intent', 1700000000000);
  assert.deepEqual(result, { ok: false, code: 'CROSS_DB_INTENT_NOT_FOUND' });
});
