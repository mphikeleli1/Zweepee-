import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLegacyFoodState } from '../src/core/compatibility/legacyFoodState.js';

function snapshot(state) {
  return {
    ok: true,
    source: 'mrai_journey_state',
    actorId: '27821234567',
    sourceVersion: 1234,
    sourcePayload: JSON.stringify(state),
    state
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
    stage: 'SELECT_BRANCH',
    status: 'BLOCKED',
    createdAt: 1000,
    expiresAt: 2000,
    attempts: 0,
    candidates: [{ title: 'KFC Sandton', url: 'https://order.kfc.co.za/sandton' }],
    ...overrides
  };
}

function cartLine(overrides = {}) {
  return {
    id: 'menu-item-123',
    name: 'Chicken burger',
    storeId: 'restaurant-123',
    storeName: 'Local Kitchen',
    priceStatus: 'OWNER_CONFIRMED',
    priceCents: 12000,
    pickupAddress: '10 Main Road, Sandton, Johannesburg',
    ...overrides
  };
}

function quote(overrides = {}) {
  return {
    isLive: true,
    providerId: 'picup',
    providerQuoteId: 'quote-123456',
    providerName: 'Picup',
    rawQuoteCents: 5000,
    expiresAt: '2026-12-16T16:00:00.000Z',
    ...overrides
  };
}

test('food continuity isolates KFC recovery while leaving other blocked services untouched', async () => {
  const kfc = publicOperation();
  const other = {
    id: 'op_other_123',
    kind: 'GOOGLE_CALENDAR_CREATE',
    status: 'BLOCKED',
    payload: { private: 'must not be copied' }
  };
  const state = {
    blockedOperations: [kfc, other],
    pendingPublicRestaurantBrand: 'kfc',
    pendingPublicBranchSelection: {
      operationId: kfc.id,
      brandId: 'kfc',
      area: 'Sandton',
      candidates: kfc.candidates,
      createdAt: 1000
    },
    step: 'STATE_IDLE'
  };
  const result = await inspectLegacyFoodState(snapshot(state));
  assert.equal(result.ok, true);
  assert.equal(result.foodState.publicRestaurantOperations.length, 1);
  assert.equal(result.foodState.publicRestaurantOperations[0].brandId, 'kfc');
  assert.equal(result.foodState.pendingPublicBranchSelection.operationId, kfc.id);
  assert.equal(result.unownedBlockedOperationCount, 1);
  assert.equal(result.requiresReview, true);
  assert.equal(result.migrationReady, false);
  assert.equal(JSON.stringify(result).includes('must not be copied'), false);
});

test('food continuity never copies internal blocked-operation claim tokens', async () => {
  const operation = publicOperation({ claimToken: 'private-lease-token-value', leaseUntil: 3000 });
  const result = await inspectLegacyFoodState(snapshot({ blockedOperations: [operation] }));
  assert.equal(result.ok, true);
  assert.equal(result.publicRestaurantClaimTokenCount, 1);
  assert.equal(Object.hasOwn(result.foodState.publicRestaurantOperations[0], 'claimToken'), false);
  assert.equal(JSON.stringify(result).includes('private-lease-token-value'), false);
  assert.equal(result.requiresReview, true);
});

test('food continuity validates an owner-confirmed basket and exact live checkout totals', async () => {
  const state = {
    cart: [cartLine()],
    deliveryQuote: quote(),
    pricing: {
      goodsSubtotalCents: 12000,
      courierCostCents: 5000,
      courierMarginCents: 1000,
      marginRatePercent: 20,
      courierSettlementCents: 5000,
      platformSettlementCents: 1000,
      customerTotalCents: 18000,
      totalCustomerPaysCents: 18000
    },
    transactionId: 'food-tx-123456',
    activeAddress: '22 Rivonia Road, Sandton, Johannesburg',
    step: 'STATE_AWAITING_APPROVAL'
  };
  const result = await inspectLegacyFoodState(snapshot(state));
  assert.equal(result.ok, true);
  assert.equal(result.foodState.cart.length, 1);
  assert.equal(result.foodState.pricing.customerTotalCents, 18000);
  assert.equal(result.foodState.step, 'STATE_AWAITING_APPROVAL');
  assert.match(result.sourceHash, /^[a-f0-9]{64}$/);
  assert.equal(result.migrationReady, false);
});

test('food continuity rejects a checkout with missing or inconsistent quote and pricing evidence', async () => {
  const state = {
    cart: [cartLine()],
    deliveryQuote: null,
    pricing: null,
    transactionId: 'food-tx-123456',
    activeAddress: '22 Rivonia Road, Sandton, Johannesburg',
    step: 'STATE_AWAITING_APPROVAL'
  };
  const result = await inspectLegacyFoodState(snapshot(state));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_FOOD_APPROVAL_CHECKOUT_CONFLICT');
});

test('food continuity rejects mixed-store, unconfirmed or malformed basket lines', async () => {
  const result = await inspectLegacyFoodState(snapshot({
    cart: [cartLine(), cartLine({ id: 'menu-item-456', storeId: 'another-store' })],
    step: 'STATE_CART_REVIEW'
  }));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_FOOD_CART_INVALID');
});

test('food continuity rejects orphaned branch selection instead of silently losing the KFC operation', async () => {
  const result = await inspectLegacyFoodState(snapshot({
    pendingPublicBranchSelection: {
      operationId: 'missing-operation',
      brandId: 'kfc',
      area: 'Sandton',
      candidates: [{ url: 'https://order.kfc.co.za/sandton' }],
      createdAt: 1000
    }
  }));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_PUBLIC_BRANCH_OPERATION_CONFLICT');
});

test('food continuity rejects branch choices that differ from the saved operation candidates', async () => {
  const operation = publicOperation();
  const result = await inspectLegacyFoodState(snapshot({
    blockedOperations: [operation],
    pendingPublicBranchSelection: {
      operationId: operation.id,
      brandId: 'kfc',
      area: 'Sandton',
      candidates: [{ url: 'https://different.example/branch' }],
      createdAt: 1000
    }
  }));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_PUBLIC_BRANCH_OPERATION_CONFLICT');
});

test('shared non-food address prompts are not misclassified as food checkout state', async () => {
  const result = await inspectLegacyFoodState(snapshot({ cart: [], step: 'AWAITING_NEW_ADDRESS' }));
  assert.equal(result.ok, true);
  assert.equal(Object.hasOwn(result.foodState, 'step'), false);
  assert.equal(result.migrationReady, false);
});

test('food continuity is read-only and does not mutate the source checkpoint', async () => {
  const state = { cart: [cartLine()], step: 'STATE_CART_REVIEW' };
  const before = JSON.stringify(state);
  const result = await inspectLegacyFoodState(snapshot(state));
  assert.equal(result.ok, true);
  assert.equal(JSON.stringify(state), before);
  assert.equal(Object.isFrozen(result.foodState), true);
  assert.equal(Object.isFrozen(result.foodState.cart), true);
  assert.equal(Object.isFrozen(result.foodState.cart[0]), true);
});
