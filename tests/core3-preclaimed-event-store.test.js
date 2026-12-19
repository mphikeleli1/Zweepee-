import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreclaimedWhatsAppInboundEventStore } from '../src/core3/preclaimedWhatsAppInboundEventStore.js';

const identity = Object.freeze({
  provider: 'GREEN_API',
  eventId: 'provider-event-1',
  actorId: '27820000000',
  token: 'worker-claim-token'
});
const messageHash = 'a'.repeat(64);

function fixture(overrides = {}) {
  const calls = [];
  const callbacks = {
    async bindCoreMessageHash(input) { calls.push(['bind', input]); return { ok: true }; },
    async markPhase(input) { calls.push(['phase', input]); return { ok: true }; },
    async assertClaimOwnership(input) { calls.push(['assert', input]); return true; },
    async complete(input) { calls.push(['complete', input]); return { ok: true }; },
    async markRecoveryRequired(input) { calls.push(['recovery', input]); return { ok: true }; },
    async recordPreparedResult(input) { calls.push(['prepared', input]); return { ok: true }; },
    ...overrides
  };
  return { store: createPreclaimedWhatsAppInboundEventStore({ identity, ...callbacks }), calls };
}

test('Core 3 preclaim binds exact actor, provider event and canonical message hash', async () => {
  const { store, calls } = fixture();
  const claimed = await store.claim({
    provider: identity.provider, eventId: identity.eventId,
    actorId: identity.actorId, messageHash
  });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.claimed, true);
  assert.equal(claimed.token, identity.token);
  assert.equal(calls.filter(([name]) => name === 'bind').length, 1);
  assert.equal(calls.filter(([name]) => name === 'assert').length, 1);
  assert.equal(calls.some(([name]) => name === 'insert' || name === 'claim'), false);
});

test('Core 3 refuses a different actor, provider event or message hash', async () => {
  const { store } = fixture();
  const wrongActor = await store.claim({
    provider: identity.provider, eventId: identity.eventId,
    actorId: '27829999999', messageHash
  });
  assert.equal(wrongActor.code, 'INBOUND_EVENT_PRECLAIM_IDENTITY_CONFLICT');
  const wrongEvent = await store.claim({
    provider: identity.provider, eventId: 'different-event',
    actorId: identity.actorId, messageHash
  });
  assert.equal(wrongEvent.code, 'INBOUND_EVENT_PRECLAIM_IDENTITY_CONFLICT');
});

test('Core 3 lifecycle writes are fenced by the original Worker claim token', async () => {
  const { store, calls } = fixture();
  const input = {
    provider: identity.provider, eventId: identity.eventId,
    actorId: identity.actorId, messageHash, token: identity.token
  };
  assert.equal((await store.claim(input)).ok, true);
  assert.equal((await store.recordPreparedResult({ ...input, result: { code: 'PREPARED' } })).ok, true);
  assert.equal((await store.markPhase({ ...input, phase: 'SIDE_EFFECT' })).ok, true);
  assert.equal((await store.complete({ ...input, result: { ok: true } })).ok, true);
  assert.deepEqual(calls.filter(([name]) => name === 'prepared' || name === 'phase' || name === 'complete')
    .map(([name]) => name), ['prepared', 'phase', 'complete']);
});

test('Core 3 never mints a replacement Worker recovery claim', async () => {
  const { store } = fixture();
  const result = await store.reclaimRecovery({});
  assert.equal(result.code, 'WHATSAPP_WORKER_RECLAIM_REQUIRED');
});
