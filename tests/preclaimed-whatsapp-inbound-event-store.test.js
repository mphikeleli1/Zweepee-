import test from 'node:test';
import assert from 'node:assert/strict';
import { createPreclaimedWhatsAppInboundEventStore } from '../src/core/transport/preclaimedWhatsAppInboundEventStore.js';

const identity = {
  provider: 'GREEN_API',
  eventId: 'wa-event-1',
  actorId: '27820000000',
  messageHash: 'a'.repeat(64),
  token: 'worker-claim-token'
};

function callbacks(overrides = {}) {
  const calls = [];
  return {
    calls,
    bindCoreMessageHash: async () => { calls.push('bind'); return { ok: true }; },
    markPhase: async (input) => { calls.push(['phase', input]); return { ok: true }; },
    assertClaimOwnership: async () => { calls.push('verify'); return true; },
    complete: async (input) => { calls.push(['complete', input]); return { ok: true }; },
    markRecoveryRequired: async (input) => { calls.push(['recovery', input]); return { ok: true }; },
    recordPreparedResult: async (input) => { calls.push(['prepared', input]); return { ok: true }; },
    ...overrides
  };
}

test('preclaimed WhatsApp store verifies the Worker claim and never performs a second claim', async () => {
  const cb = callbacks();
  const store = createPreclaimedWhatsAppInboundEventStore({ identity, ...cb });
  const result = await store.claim({ ...identity, message: 'hello', eventTimestamp: 1760000000000 });
  assert.deepEqual(result, { ok: true, claimed: true, token: identity.token, preclaimed: true });
  assert.deepEqual(cb.calls, ['bind', 'verify']);
});


test('Worker-owned recovery claim is surfaced to Core without minting or reclaiming a token', async () => {
  const cb = callbacks();
  const previousResult = { code: 'TASK_ADAPTER_START_PENDING', taskId: 'task-1' };
  const store = createPreclaimedWhatsAppInboundEventStore({
    identity: { ...identity, recovery: true, previousResult },
    ...cb
  });
  const result = await store.claim({ ...identity, message: 'resume', eventTimestamp: 1760000000000 });
  assert.deepEqual(result, {
    ok: true, claimed: true, token: identity.token, preclaimed: true,
    recovery: true, previousResult
  });
  assert.deepEqual(cb.calls, ['bind', 'verify']);
});

test('preclaimed recovery identity requires a durable prior result', () => {
  const cb = callbacks();
  assert.throws(() => createPreclaimedWhatsAppInboundEventStore({
    identity: { ...identity, recovery: true }, ...cb
  }), /complete provider\/event\/actor\/token preclaim identity/);
});

test('preclaimed adapter binds the Core hash after receiving the Worker claim token', async () => {
  const cb = callbacks();
  const { messageHash, ...workerIdentity } = identity;
  const store = createPreclaimedWhatsAppInboundEventStore({ identity: workerIdentity, ...cb });
  const result = await store.claim({ ...workerIdentity, messageHash, message: 'hello' });
  assert.equal(result.ok, true);
  assert.deepEqual(cb.calls, ['bind', 'verify']);
});

test('preclaimed WhatsApp store rejects a mismatched actor, event, provider or hash', async () => {
  const cb = callbacks();
  const store = createPreclaimedWhatsAppInboundEventStore({ identity, ...cb });
  for (const changed of [
    { provider: 'META_WEBHOOK' },
    { eventId: 'different-event' },
    { actorId: '27829999999' },
    { messageHash: 'b'.repeat(64) }
  ]) {
    const result = await store.claim({ ...identity, ...changed });
    assert.equal(result.code, 'INBOUND_EVENT_PRECLAIM_IDENTITY_CONFLICT');
  }
  assert.deepEqual(cb.calls, []);
});

test('preclaimed WhatsApp store delegates prepared and terminal lifecycle writes only after claim verification', async () => {
  const cb = callbacks();
  const store = createPreclaimedWhatsAppInboundEventStore({ identity, ...cb });
  const input = { ...identity, result: { code: 'PREPARED' }, now: 1760000000000 };
  assert.equal((await store.recordPreparedResult(input)).ok, true);
  assert.equal((await store.complete(input)).ok, true);
  assert.equal((await store.markRecoveryRequired(input)).ok, true);
  assert.deepEqual(cb.calls.map(call => Array.isArray(call) ? call[0] : call), [
    'verify', 'prepared', 'verify', 'complete', 'verify', 'recovery'
  ]);
});

test('preclaimed WhatsApp store fails closed if the Worker no longer owns the token', async () => {
  const cb = callbacks({ assertClaimOwnership: async () => false });
  const store = createPreclaimedWhatsAppInboundEventStore({ identity, ...cb });
  const result = await store.claim({ ...identity });
  assert.equal(result.code, 'INBOUND_EVENT_PRECLAIM_NOT_OWNED');
});

test('preclaimed WhatsApp store refuses to reclaim; the Worker must acquire a fresh token', async () => {
  const cb = callbacks();
  const store = createPreclaimedWhatsAppInboundEventStore({ identity, ...cb });
  assert.deepEqual(await store.reclaimRecovery({ ...identity }), {
    ok: false, code: 'WHATSAPP_WORKER_RECLAIM_REQUIRED'
  });
  assert.deepEqual(cb.calls, []);
});

test('preclaimed WhatsApp store requires every durable lifecycle callback', () => {
  assert.throws(() => createPreclaimedWhatsAppInboundEventStore({
    identity,
    bindCoreMessageHash: async () => ({ ok: true }),
    markPhase: async () => ({ ok: true }),
    assertClaimOwnership: async () => true,
    complete: async () => ({ ok: true }),
    markRecoveryRequired: async () => ({ ok: true })
  }), /recordPreparedResult/);
});
