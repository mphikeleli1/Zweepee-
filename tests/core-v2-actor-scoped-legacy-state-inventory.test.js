import test from 'node:test';
import assert from 'node:assert/strict';
import { createActorScopedLegacyStateInventory } from '../src/core/compatibility/actorScopedLegacyStateInventory.js';

function makeReader(snapshot, error) {
  const calls = [];
  return {
    calls,
    async readSnapshotForActor(args) {
      calls.push(args);
      if (error) throw error;
      return snapshot;
    }
  };
}

test('actor-scoped inventory returns ownership metadata and hash without checkpoint values', async () => {
  const reader = makeReader({
    ok: true,
    source: 'mrai_journey_state',
    actorId: 'actor-123',
    sourceVersion: 1766000001,
    sourcePayload: '{"cart":[{"sku":"secret-item"}],"flow":{"step":"WAITING"},"futureField":"review"}',
    state: {
      cart: [{ sku: 'secret-item' }],
      flow: { step: 'WAITING' },
      futureField: 'review'
    },
    sourceIdentity: {
      provider: 'GREEN_API',
      channel: 'WHATSAPP',
      identityVersion: '1766000000',
      verified: true
    }
  });
  const result = await createActorScopedLegacyStateInventory({ actorScopedReader: reader })
    .inspectActor({ actorId: 'actor-123', now: 1766000100 });

  assert.equal(result.ok, true);
  assert.equal(result.actorId, 'actor-123');
  assert.equal(result.source, 'mrai_journey_state');
  assert.equal(result.sourceVersion, 1766000001);
  assert.equal(result.migrationReady, false);
  assert.deepEqual(result.sourceIdentity, {
    provider: 'GREEN_API',
    channel: 'WHATSAPP',
    identityVersion: '1766000000',
    verified: true
  });
  assert.deepEqual(result.unknownFields, ['futureField']);
  assert.equal(Object.hasOwn(result, 'state'), false);
  assert.equal(Object.hasOwn(result, 'sourcePayload'), false);
  assert.equal(JSON.stringify(result).includes('secret-item'), false);
  assert.deepEqual(reader.calls, [{ actorId: 'actor-123', now: 1766000100 }]);
});

test('actor-scoped inventory preserves fail-closed identity errors', async () => {
  const reader = makeReader({ ok: false, code: 'LEGACY_ACTOR_IDENTITY_NOT_VERIFIED' });
  const result = await createActorScopedLegacyStateInventory({ actorScopedReader: reader })
    .inspectActor({ actorId: 'actor-123', now: 1766000100 });
  assert.deepEqual(result, { ok: false, code: 'LEGACY_ACTOR_IDENTITY_NOT_VERIFIED' });
});

test('actor-scoped inventory reports read and hashing failures without migration readiness', async () => {
  const readFailure = makeReader(null, new Error('unavailable'));
  const readResult = await createActorScopedLegacyStateInventory({ actorScopedReader: readFailure })
    .inspectActor({ actorId: 'actor-123', now: 1766000100 });
  assert.equal(readResult.code, 'LEGACY_ACTOR_INVENTORY_READ_UNAVAILABLE');
  assert.equal(readResult.retrySafe, true);

  const badSnapshot = makeReader({
    ok: true,
    source: 'mrai_journey_state',
    actorId: 'actor-123',
    state: {}
  });
  const hashResult = await createActorScopedLegacyStateInventory({ actorScopedReader: badSnapshot })
    .inspectActor({ actorId: 'actor-123', now: 1766000100 });
  assert.equal(hashResult.code, 'LEGACY_ACTOR_INVENTORY_HASH_UNAVAILABLE');
  assert.equal(hashResult.retrySafe, true);
});

test('actor-scoped inventory requires a reader', () => {
  assert.throws(() => createActorScopedLegacyStateInventory(), /reader is required/);
});
