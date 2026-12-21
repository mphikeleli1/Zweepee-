import test from 'node:test';
import assert from 'node:assert/strict';
import { createActorScopedLegacyStateReader } from '../src/core/compatibility/actorScopedLegacyStateReader.js';

const verifiedIdentity = {
  ok: true,
  actorId: 'actor-123',
  provider: 'GREEN_API',
  channel: 'WHATSAPP',
  verified: true,
  active: true,
  identityVersion: '1766000000',
  address: '27821234567@c.us'
};

function makeStores({ identity = verifiedIdentity, snapshot, identityError, snapshotError } = {}) {
  const calls = { identity: [], snapshot: [] };
  const actorLinkStore = {
    async resolveRecipient(args) {
      calls.identity.push(args);
      if (identityError) throw identityError;
      return identity;
    }
  };
  const legacyStateReader = {
    async readSnapshot(address) {
      calls.snapshot.push(address);
      if (snapshotError) throw snapshotError;
      return snapshot ?? {
        ok: true,
        outcome: 'LEGACY_STATE_READ',
        source: 'mrai_journey_state',
        actorId: '27821234567',
        sourceVersion: 1766000001,
        sourcePayload: '{"flow":{"step":"WAITING"}}',
        state: Object.freeze({ flow: Object.freeze({ step: 'WAITING' }) })
      };
    }
  };
  return { actorLinkStore, legacyStateReader, calls };
}

test('actor-scoped legacy reader resolves a verified Core actor before reading its phone-keyed checkpoint', async () => {
  const stores = makeStores();
  const reader = createActorScopedLegacyStateReader(stores);
  const result = await reader.readSnapshotForActor({ actorId: 'actor-123', now: 1766000100 });

  assert.equal(result.ok, true);
  assert.equal(result.actorId, 'actor-123');
  assert.equal(result.source, 'mrai_journey_state');
  assert.equal(result.sourceVersion, 1766000001);
  assert.deepEqual(result.sourceIdentity, {
    provider: 'GREEN_API',
    channel: 'WHATSAPP',
    identityVersion: '1766000000',
    verified: true
  });
  assert.equal(Object.hasOwn(result, 'sourcePayload'), true);
  assert.deepEqual(stores.calls.identity, [{ actorId: 'actor-123', now: 1766000100 }]);
  assert.deepEqual(stores.calls.snapshot, ['27821234567@c.us']);
  assert.equal(result.actorId.includes('27821234567'), false);
});

test('actor-scoped legacy reader accepts a verified Meta canonical phone actor', async () => {
  const identity = {
    ok: true, actorId: '27821234567', provider: 'META_WEBHOOK',
    channel: 'WHATSAPP', verified: true, active: true,
    identityVersion: '1766000000', address: '27821234567@c.us'
  };
  const stores = makeStores({ identity });
  const result = await createActorScopedLegacyStateReader(stores)
    .readSnapshotForActor({ actorId: '27821234567', now: 1766000100 });

  assert.equal(result.ok, true);
  assert.equal(result.actorId, '27821234567');
  assert.deepEqual(result.sourceIdentity, {
    provider: 'META_WEBHOOK', channel: 'WHATSAPP',
    identityVersion: '1766000000', verified: true
  });
  assert.deepEqual(stores.calls.snapshot, ['27821234567@c.us']);
});

test('actor-scoped legacy reader fails closed when the sender has no verified active actor link', async () => {
  const stores = makeStores({ identity: { ok: false, code: 'WHATSAPP_ACTOR_LINK_UNVERIFIED' } });
  const result = await createActorScopedLegacyStateReader(stores)
    .readSnapshotForActor({ actorId: 'actor-123', now: 1766000100 });

  assert.deepEqual(result, { ok: false, code: 'LEGACY_ACTOR_IDENTITY_NOT_VERIFIED' });
  assert.deepEqual(stores.calls.snapshot, []);
});

test('actor-scoped legacy reader rejects mismatched actor, provider, channel, proof and address', async () => {
  const invalidIdentities = [
    { ...verifiedIdentity, actorId: 'actor-other' },
    { ...verifiedIdentity, provider: 'META' },
    { ...verifiedIdentity, channel: 'SMS' },
    { ...verifiedIdentity, verified: false },
    { ...verifiedIdentity, active: false },
    { ...verifiedIdentity, identityVersion: 'not-a-version' },
    { ...verifiedIdentity, address: 'not-a-whatsapp-address' }
  ];

  for (const identity of invalidIdentities) {
    const stores = makeStores({ identity });
    const result = await createActorScopedLegacyStateReader(stores)
      .readSnapshotForActor({ actorId: 'actor-123', now: 1766000100 });
    assert.equal(result.code, 'LEGACY_ACTOR_IDENTITY_NOT_VERIFIED');
    assert.deepEqual(stores.calls.snapshot, []);
  }
});

test('actor-scoped legacy reader rejects invalid actor and timestamp before any lookup', async () => {
  const stores = makeStores();
  const reader = createActorScopedLegacyStateReader(stores);

  assert.equal((await reader.readSnapshotForActor({ actorId: '../bad', now: 1 })).code,
    'LEGACY_ACTOR_SNAPSHOT_INPUT_INVALID');
  assert.equal((await reader.readSnapshotForActor({ actorId: 'actor-123', now: '1' })).code,
    'LEGACY_ACTOR_SNAPSHOT_INPUT_INVALID');
  assert.deepEqual(stores.calls.identity, []);
  assert.deepEqual(stores.calls.snapshot, []);
});

test('actor-scoped legacy reader rejects mismatched or unexpected legacy checkpoint sources', async () => {
  const mismatches = [
    { ok: true, outcome: 'LEGACY_STATE_READ', source: 'other_table', actorId: '27821234567' },
    { ok: true, outcome: 'LEGACY_STATE_READ', source: 'mrai_journey_state', actorId: '27820000000' },
    { ok: true, outcome: 'UNKNOWN', source: 'mrai_journey_state', actorId: '27821234567' }
  ];

  for (const snapshot of mismatches) {
    const stores = makeStores({ snapshot });
    const result = await createActorScopedLegacyStateReader(stores)
      .readSnapshotForActor({ actorId: 'actor-123', now: 1766000100 });
    assert.deepEqual(result, { ok: false, code: 'LEGACY_ACTOR_STATE_SOURCE_MISMATCH' });
  }
});

test('actor-scoped legacy reader reports lookup failures without falling back to phone identity', async () => {
  const identityFailure = makeStores({ identityError: new Error('database unavailable') });
  const identityResult = await createActorScopedLegacyStateReader(identityFailure)
    .readSnapshotForActor({ actorId: 'actor-123', now: 1766000100 });
  assert.equal(identityResult.code, 'LEGACY_ACTOR_IDENTITY_LOOKUP_UNAVAILABLE');
  assert.equal(identityResult.retrySafe, true);
  assert.deepEqual(identityFailure.calls.snapshot, []);

  const stateFailure = makeStores({ snapshotError: new Error('database unavailable') });
  const stateResult = await createActorScopedLegacyStateReader(stateFailure)
    .readSnapshotForActor({ actorId: 'actor-123', now: 1766000100 });
  assert.equal(stateResult.code, 'LEGACY_ACTOR_STATE_READ_UNAVAILABLE');
  assert.equal(stateResult.retrySafe, true);
});

test('actor-scoped legacy reader requires both stores', () => {
  assert.throws(() => createActorScopedLegacyStateReader(), /stores are required/);
});
