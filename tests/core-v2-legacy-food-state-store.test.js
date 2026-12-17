import test from 'node:test';
import assert from 'node:assert/strict';
import { createLegacyFoodStateStore } from '../src/core/compatibility/legacyFoodStateStore.js';
import { decodeLegacyState } from '../src/privacy/legacyStateCrypto.js';

function makeDb(initialState, { forceConflict = false } = {}) {
  let row = {
    state_json: JSON.stringify(initialState),
    updated_at: 1000
  };
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          if (/^SELECT state_json, updated_at FROM mrai_journey_state/.test(sql.trim())) {
            return { async first() { return row ? { ...row } : null; } };
          }
          if (/^UPDATE mrai_journey_state SET state_json/.test(sql.trim())) {
            return {
              async run() {
                if (forceConflict || !row ||
                    row.updated_at !== args[3] ||
                    row.state_json !== args[4]) {
                  return { meta: { changes: 0 } };
                }
                row = { state_json: args[0], updated_at: args[1] };
                return { meta: { changes: 1 } };
              }
            };
          }
          throw new Error('Unexpected SQL in fake D1: ' + sql);
        }
      };
    }
  };
  return {
    db,
    getState() { return JSON.parse(row.state_json); },
    getVersion() { return row.updated_at; },
    getRawRow() { return row ? { ...row } : null; }
  };
}

function publicOperation(overrides = {}) {
  return {
    id: 'op_kfc_123456',
    kind: 'PUBLIC_RESTAURANT_ORDER',
    label: 'KFC in Sandton',
    brandId: 'kfc',
    brandName: 'KFC',
    area: 'Sandton',
    stage: 'DISCOVER',
    status: 'BLOCKED',
    createdAt: 1000,
    expiresAt: 100000,
    attempts: 0,
    ...overrides
  };
}

function cartLine() {
  return {
    id: 'menu-item-123',
    name: 'Chicken burger',
    storeId: 'restaurant-123',
    storeName: 'Local Kitchen',
    priceStatus: 'OWNER_CONFIRMED',
    priceCents: 12000,
    pickupAddress: '10 Main Road, Sandton, Johannesburg'
  };
}

test('Core patches food state only against the exact source version and preserves unrelated state', async () => {
  const initial = {
    cart: [],
    step: 'STATE_IDLE',
    unknownFutureField: { keep: 'me' },
    blockedOperations: [
      { id: 'google-op-123', kind: 'GOOGLE_CALENDAR_CREATE', status: 'BLOCKED', keep: true }
    ]
  };
  const fixture = makeDb(initial);
  const store = createLegacyFoodStateStore(fixture.db);
  const before = await store.read('27821234567');
  assert.equal(before.ok, true);
  const patched = await store.patchFoodState({
    actorPhone: '27821234567',
    expectedSourceVersion: before.sourceVersion,
    expectedSourceHash: before.sourceHash,
    now: 2000,
    set: { cart: [cartLine()], step: 'STATE_CART_REVIEW' }
  });
  assert.equal(patched.ok, true);
  assert.equal(patched.outcome, 'FOOD_STATE_PATCHED');
  assert.equal(patched.foodState.cart.length, 1);
  const saved = fixture.getState();
  assert.deepEqual(saved.unknownFutureField, initial.unknownFutureField);
  assert.deepEqual(saved.blockedOperations, initial.blockedOperations);

  const stale = await store.patchFoodState({
    actorPhone: '27821234567',
    expectedSourceVersion: before.sourceVersion,
    expectedSourceHash: before.sourceHash,
    now: 3000,
    set: { activeAddress: '22 Rivonia Road, Sandton, Johannesburg' }
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'LEGACY_FOOD_SOURCE_VERSION_CONFLICT');
});

test('Core rejects incomplete approval patches and direct replacement of mixed blocked operations', async () => {
  const initial = { cart: [], step: 'STATE_IDLE', blockedOperations: [
    { id: 'google-op-123', kind: 'GOOGLE_CALENDAR_CREATE', status: 'BLOCKED' }
  ] };
  const fixture = makeDb(initial);
  const store = createLegacyFoodStateStore(fixture.db);
  const before = await store.read('27821234567');
  const invalidCheckout = await store.patchFoodState({
    actorPhone: '27821234567',
    expectedSourceVersion: before.sourceVersion,
    expectedSourceHash: before.sourceHash,
    now: 2000,
    set: {
      cart: [cartLine()],
      step: 'STATE_AWAITING_APPROVAL',
      transactionId: 'food-tx-123456',
      activeAddress: '22 Rivonia Road, Sandton, Johannesburg'
    }
  });
  assert.equal(invalidCheckout.ok, false);
  assert.equal(invalidCheckout.code, 'LEGACY_FOOD_STATE_PATCH_INVALID');
  assert.deepEqual(fixture.getState(), initial);

  const forbidden = await store.patchFoodState({
    actorPhone: '27821234567',
    expectedSourceVersion: before.sourceVersion,
    expectedSourceHash: before.sourceHash,
    now: 2000,
    set: { blockedOperations: [] }
  });
  assert.equal(forbidden.code, 'LEGACY_FOOD_STATE_PATCH_NOT_ALLOWED');
  assert.deepEqual(fixture.getState(), initial);
});

test('Core claims only the exact public restaurant operation and redacts its lease token', async () => {
  const initial = {
    futureField: { mustRemain: true },
    blockedOperations: [
      publicOperation(),
      { id: 'google-op-123', kind: 'GOOGLE_CALENDAR_CREATE', status: 'BLOCKED', keep: 'untouched' }
    ]
  };
  const fixture = makeDb(initial);
  const store = createLegacyFoodStateStore(fixture.db);
  const claimed = await store.claimPublicRestaurantOperation({
    actorPhone: '+27 82 123 4567',
    operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123',
    now: 2000
  });
  assert.equal(claimed.ok, true);
  assert.equal(claimed.outcome, 'PUBLIC_OPERATION_CLAIMED');
  assert.equal(claimed.leaseUntil, 62000);
  assert.equal(claimed.operation.status, 'CLAIMED');
  assert.equal(Object.hasOwn(claimed.operation, 'claimToken'), false);
  assert.equal(claimed.claimToken, 'claim-token-123');

  const saved = fixture.getState();
  assert.equal(saved.blockedOperations[0].claimToken, 'claim-token-123');
  assert.deepEqual(saved.blockedOperations[1], initial.blockedOperations[1]);
  assert.deepEqual(saved.futureField, initial.futureField);

  const read = await store.read('27821234567');
  assert.equal(read.ok, true);
  assert.equal(read.publicRestaurantClaimTokenCount, 1);
  assert.equal(JSON.stringify(read).includes('claim-token-123'), false);
});

test('Core renews a live lease only with the exact claim token', async () => {
  const fixture = makeDb({ blockedOperations: [publicOperation()] });
  const store = createLegacyFoodStateStore(fixture.db);
  await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123', now: 2000
  });
  const renewed = await store.renewPublicRestaurantOperationClaim({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123', now: 3000
  });
  assert.equal(renewed.ok, true);
  assert.equal(renewed.leaseUntil, 63000);

  const rejected = await store.renewPublicRestaurantOperationClaim({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'wrong-token-123', now: 4000
  });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'LEGACY_PUBLIC_OPERATION_CLAIM_LOST');
});

test('Core updates branch selection and its exact candidate list atomically', async () => {
  const initial = {
    blockedOperations: [
      publicOperation(),
      { id: 'other-op-123', kind: 'GOOGLE_CALENDAR_CREATE', status: 'BLOCKED' }
    ]
  };
  const fixture = makeDb(initial);
  const store = createLegacyFoodStateStore(fixture.db);
  const claim = await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123', now: 2000
  });
  const candidates = [{ title: 'KFC Sandton', url: 'https://order.kfc.co.za/sandton' }];
  const updated = await store.updatePublicRestaurantOperation({
    actorPhone: '27821234567',
    operationId: 'op_kfc_123456',
    claimToken: claim.claimToken,
    now: 3000,
    operationPatch: { stage: 'SELECT_BRANCH', status: 'BLOCKED', candidates },
    statePatch: {
      pendingPublicBranchSelection: {
        operationId: 'op_kfc_123456', brandId: 'kfc', area: 'Sandton',
        candidates, createdAt: 1000
      }
    }
  });
  assert.equal(updated.ok, true);
  assert.equal(updated.operation.stage, 'SELECT_BRANCH');
  assert.equal(updated.operation.status, 'BLOCKED');
  assert.equal(Object.hasOwn(updated.operation, 'claimToken'), false);
  const saved = fixture.getState();
  assert.equal(saved.blockedOperations[0].claimToken, undefined);
  assert.deepEqual(saved.pendingPublicBranchSelection.candidates, candidates);
  assert.deepEqual(saved.blockedOperations[1], initial.blockedOperations[1]);
});

test('Core food discovery recovery cannot mark an external order completed without verified order evidence', async () => {
  const fixture = makeDb({ blockedOperations: [publicOperation()] });
  const store = createLegacyFoodStateStore(fixture.db);
  const claim = await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123', now: 2000
  });
  const completed = await store.updatePublicRestaurantOperation({
    actorPhone: '27821234567',
    operationId: 'op_kfc_123456',
    claimToken: claim.claimToken,
    now: 3000,
    operationPatch: { status: 'DONE', completedAt: 3000 }
  });
  assert.equal(completed.ok, false);
  assert.equal(completed.code, 'LEGACY_PUBLIC_OPERATION_STATUS_TRANSITION_INVALID');
  assert.equal((await store.read('27821234567')).foodState.publicRestaurantOperations[0].status, 'CLAIMED');
});

test('Core refuses to claim non-food operations and expired public requests', async () => {
  const fixture = makeDb({
    blockedOperations: [
      { id: 'google-op-123', kind: 'GOOGLE_CALENDAR_CREATE', status: 'BLOCKED' },
      publicOperation({ expiresAt: 1500 })
    ]
  });
  const store = createLegacyFoodStateStore(fixture.db);
  const other = await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'google-op-123',
    claimToken: 'claim-token-123', now: 2000
  });
  assert.equal(other.code, 'LEGACY_PUBLIC_OPERATION_NOT_FOUND');
  const expired = await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123', now: 2000
  });
  assert.equal(expired.code, 'LEGACY_PUBLIC_OPERATION_EXPIRED');
});

test('Core never replays a live claim, uncertain operation or a cooldown-blocked retry', async () => {
  const fixture = makeDb({ blockedOperations: [publicOperation()] });
  const store = createLegacyFoodStateStore(fixture.db);
  await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123', now: 2000
  });
  const busy = await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-456', now: 3000
  });
  assert.equal(busy.code, 'LEGACY_PUBLIC_OPERATION_BUSY');

  const cooldownFixture = makeDb({
    blockedOperations: [publicOperation({ lastAttemptAt: 2000 })]
  });
  const cooldownStore = createLegacyFoodStateStore(cooldownFixture.db);
  const limited = await cooldownStore.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-456', now: 3001
  });
  assert.equal(limited.code, 'LEGACY_PUBLIC_OPERATION_RATE_LIMITED');
  assert.equal(limited.retryAfterMs, 13999);

  const uncertainFixture = makeDb({
    blockedOperations: [publicOperation({ status: 'UNCERTAIN' })]
  });
  const uncertainStore = createLegacyFoodStateStore(uncertainFixture.db);
  const uncertain = await uncertainStore.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-789', now: 3000
  });
  assert.equal(uncertain.code, 'LEGACY_PUBLIC_OPERATION_NOT_RETRYABLE');
});

test('Core CAS conflicts do not overwrite newer session state', async () => {
  const initial = { blockedOperations: [publicOperation()], marker: 'original' };
  const fixture = makeDb(initial, { forceConflict: true });
  const store = createLegacyFoodStateStore(fixture.db);
  const result = await store.claimPublicRestaurantOperation({
    actorPhone: '27821234567', operationId: 'op_kfc_123456',
    claimToken: 'claim-token-123', now: 2000
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_FOOD_SOURCE_VERSION_CONFLICT');
  assert.deepEqual(fixture.getState(), initial);
});

test('Core food checkpoint writes remain encrypted and readable after a patch', async () => {
  const secret = 'legacy-state-test-key-at-least-32-characters';
  const initial = { cart: [], step: 'STATE_IDLE', marker: 'private-marker' };
  const fixture = makeDb(initial);
  const store = createLegacyFoodStateStore(fixture.db, {
    stateEncryptionSecret: secret,
    stateEncryptionRequired: false
  });
  const before = await store.read('27821234567');
  assert.equal(before.ok, true);
  const saved = await store.patchFoodState({
    actorPhone: '27821234567',
    expectedSourceVersion: before.sourceVersion,
    expectedSourceHash: before.sourceHash,
    now: 2000,
    set: { cart: [cartLine()], step: 'STATE_CART_REVIEW' }
  });
  assert.equal(saved.ok, true);
  const raw = fixture.getRawRow();
  assert.match(raw.state_json, /^enc:v1:/);
  assert.equal(raw.state_json.includes('private-marker'), false);
  const decoded = await decodeLegacyState(raw.state_json, {
    secret, purpose: 'employment-journey-d1',
    actorId: '27821234567', recordId: 'mrai_journey_state', required: true
  });
  assert.equal(decoded.value.marker, 'private-marker');
  assert.equal(decoded.value.cart.length, 1);
  const after = await store.read('27821234567');
  assert.equal(after.ok, true);
  assert.equal(after.foodState.cart.length, 1);
});

test('Core food checkpoint refuses wrong encryption key and strict plaintext downgrade', async () => {
  const secret = 'legacy-state-test-key-at-least-32-characters';
  const encrypted = await (await import('../src/privacy/legacyStateCrypto.js')).encodeLegacyState(
    { cart: [], step: 'STATE_IDLE' },
    { secret, purpose: 'employment-journey-d1', actorId: '27821234567', recordId: 'mrai_journey_state' }
  );
  const encryptedFixture = makeDb({ cart: [], step: 'STATE_IDLE' });
  encryptedFixture.db.prepare = (sql) => ({
    bind() { return { async first() { return { state_json: encrypted, updated_at: 1000 }; } }; }
  });
  const wrongKeyStore = createLegacyFoodStateStore(encryptedFixture.db, {
    stateEncryptionSecret: 'wrong-key-that-is-long-enough-for-testing',
    stateEncryptionRequired: true
  });
  assert.equal((await wrongKeyStore.read('27821234567')).code, 'LEGACY_FOOD_SOURCE_DECRYPTION_FAILED');
  const plaintextFixture = makeDb({ cart: [], step: 'STATE_IDLE' });
  const strictStore = createLegacyFoodStateStore(plaintextFixture.db, {
    stateEncryptionSecret: secret,
    stateEncryptionRequired: true
  });
  assert.equal((await strictStore.read('27821234567')).code, 'LEGACY_FOOD_SOURCE_PLAINTEXT_BLOCKED');
});
