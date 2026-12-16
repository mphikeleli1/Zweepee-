/**
 * Typed, read-only continuity contract for legacy food and public restaurant state.
 *
 * This module never writes or transfers state. It validates the exact source
 * shape and surfaces conflicts before a future owner-approved import.
 */
const FOOD_STEPS = new Set([
  'STATE_CART_REVIEW',
  'AWAITING_NEW_ADDRESS',
  'STATE_AWAITING_APPROVAL',
  'STATE_AWAITING_RESTAURANT'
]);
const PUBLIC_OPERATION_STAGES = new Set(['DISCOVER', 'SELECT_BRANCH', 'CATALOG']);
const PUBLIC_OPERATION_STATUSES = new Set(['BLOCKED', 'CLAIMED', 'DONE', 'UNCERTAIN']);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const validText = (value, max = 240) =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const validCents = (value) => Number.isSafeInteger(value) && value > 0;
const fail = (code, field = null) => ({ ok: false, code, field, migrationReady: false });

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function deepFreeze(value) {
  if (!value || typeof value !== 'object' || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

async function sha256(value) {
  if (!globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function validateCart(cart) {
  if (!Array.isArray(cart) || cart.length > 20) return false;
  if (cart.length === 0) return true;
  const storeId = cart[0]?.storeId;
  const pickupAddress = cart[0]?.pickupAddress;
  const seen = new Set();
  return validText(storeId, 128) && validText(pickupAddress, 240) &&
    cart.every((item) => {
      if (!isRecord(item) ||
          !validText(item.id, 128) || !validText(item.name, 160) ||
          !validText(item.storeId, 128) || item.storeId !== storeId ||
          !validText(item.storeName, 160) ||
          item.priceStatus !== 'OWNER_CONFIRMED' || !validCents(item.priceCents) ||
          !validText(item.pickupAddress, 240) || item.pickupAddress !== pickupAddress ||
          seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    });
}

function validateQuote(quote) {
  if (!isRecord(quote) || quote.isLive !== true ||
      !validText(quote.providerId, 80) || !validText(quote.providerQuoteId, 160) ||
      !validText(quote.providerName, 120) || !validCents(quote.rawQuoteCents) ||
      !validText(quote.expiresAt, 80)) return false;
  return Number.isFinite(Date.parse(quote.expiresAt));
}

function validatePricing(pricing) {
  return isRecord(pricing) &&
    validCents(pricing.goodsSubtotalCents) &&
    validCents(pricing.courierCostCents) &&
    Number.isSafeInteger(pricing.courierMarginCents) && pricing.courierMarginCents >= 0 &&
    validCents(pricing.customerTotalCents) &&
    pricing.customerTotalCents === pricing.goodsSubtotalCents +
      pricing.courierCostCents + pricing.courierMarginCents;
}

function validatePublicOperation(operation) {
  return isRecord(operation) &&
    validText(operation.id, 128) &&
    operation.kind === 'PUBLIC_RESTAURANT_ORDER' &&
    validText(operation.brandId, 64) &&
    validText(operation.brandName, 120) &&
    validText(operation.area, 160) &&
    PUBLIC_OPERATION_STAGES.has(operation.stage) &&
    PUBLIC_OPERATION_STATUSES.has(operation.status) &&
    Number.isSafeInteger(operation.createdAt) && operation.createdAt >= 0 &&
    Number.isSafeInteger(operation.expiresAt) && operation.expiresAt >= 0 &&
    Number.isSafeInteger(operation.attempts) && operation.attempts >= 0 &&
    (operation.channelUrl === undefined || isHttpsUrl(operation.channelUrl)) &&
    (operation.candidates === undefined ||
      (Array.isArray(operation.candidates) && operation.candidates.length <= 5 &&
       (operation.stage !== 'SELECT_BRANCH' || operation.candidates.length > 0) &&
       operation.candidates.every((candidate) => isRecord(candidate) &&
         validText(candidate.url, 2048) && isHttpsUrl(candidate.url))));
}

function isHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch (_) {
    return false;
  }
}

export async function inspectLegacyFoodState(snapshot) {
  if (!snapshot?.ok || !isRecord(snapshot.state) ||
      (snapshot.sourceVersion !== null &&
       (!Number.isSafeInteger(snapshot.sourceVersion) || snapshot.sourceVersion < 0))) {
    return fail('LEGACY_FOOD_SNAPSHOT_REQUIRED');
  }

  const state = snapshot.state;
  const food = {};
  const present = (key) => Object.prototype.hasOwnProperty.call(state, key);

  if (present('cart')) {
    if (!validateCart(state.cart)) return fail('LEGACY_FOOD_CART_INVALID', 'cart');
    food.cart = clone(state.cart);
  }
  if (present('deliveryQuote')) {
    if (state.deliveryQuote !== null && !validateQuote(state.deliveryQuote)) {
      return fail('LEGACY_FOOD_QUOTE_INVALID', 'deliveryQuote');
    }
    food.deliveryQuote = clone(state.deliveryQuote);
  }
  if (present('pricing')) {
    if (state.pricing !== null && !validatePricing(state.pricing)) {
      return fail('LEGACY_FOOD_PRICING_INVALID', 'pricing');
    }
    food.pricing = clone(state.pricing);
  }
  for (const key of ['transactionId', 'restaurantOrderId', 'activeAddress']) {
    if (present(key)) {
      if (state[key] !== null && !validText(state[key], key === 'activeAddress' ? 240 : 128)) {
        return fail('LEGACY_FOOD_TEXT_FIELD_INVALID', key);
      }
      food[key] = state[key];
    }
  }
  if (present('step')) {
    if (!validText(state.step, 80)) return fail('LEGACY_FOOD_STEP_INVALID', 'step');
    const hasFoodCart = Array.isArray(state.cart) && state.cart.length > 0;
    const hasFoodOrder = validText(state.restaurantOrderId, 128) ||
      (typeof state.transactionId === 'string' && state.transactionId.startsWith('food-'));
    if (FOOD_STEPS.has(state.step) && (hasFoodCart || hasFoodOrder)) {
      food.step = state.step;
    }
  }
  for (const key of ['foodRecommendationPending', 'foodRecommendationAwaitingFoodType']) {
    if (present(key)) {
      if (typeof state[key] !== 'boolean') return fail('LEGACY_FOOD_FLAG_INVALID', key);
      food[key] = state[key];
    }
  }
  if (present('foodRecommendationBudgetCents')) {
    const budget = state.foodRecommendationBudgetCents;
    if (!Number.isSafeInteger(budget) || budget < 0 || budget > 10000000) {
      return fail('LEGACY_FOOD_BUDGET_INVALID', 'foodRecommendationBudgetCents');
    }
    food.foodRecommendationBudgetCents = budget;
  }
  if (present('pendingPublicRestaurantBrand')) {
    if (state.pendingPublicRestaurantBrand !== null &&
        !validText(state.pendingPublicRestaurantBrand, 64)) {
      return fail('LEGACY_PUBLIC_RESTAURANT_BRAND_INVALID', 'pendingPublicRestaurantBrand');
    }
    food.pendingPublicRestaurantBrand = state.pendingPublicRestaurantBrand;
  }

  let publicOperations = [];
  let publicRestaurantClaimTokenCount = 0;
  let unownedBlockedOperationCount = 0;
  if (present('blockedOperations')) {
    if (!Array.isArray(state.blockedOperations) || state.blockedOperations.length > 100) {
      return fail('LEGACY_BLOCKED_OPERATIONS_INVALID', 'blockedOperations');
    }
    for (const operation of state.blockedOperations) {
      if (!isRecord(operation)) return fail('LEGACY_BLOCKED_OPERATION_INVALID', 'blockedOperations');
      if (operation.kind === 'PUBLIC_RESTAURANT_ORDER') {
        if (!validatePublicOperation(operation)) {
          return fail('LEGACY_PUBLIC_RESTAURANT_OPERATION_INVALID', 'blockedOperations');
        }
        const safeOperation = clone(operation);
        if (typeof safeOperation.claimToken === 'string' && safeOperation.claimToken) {
          publicRestaurantClaimTokenCount += 1;
          delete safeOperation.claimToken;
        }
        publicOperations.push(safeOperation);
      } else {
        // Other service families remain in their original authoritative store.
        unownedBlockedOperationCount += 1;
      }
    }
  }
  if (publicOperations.length) food.publicRestaurantOperations = publicOperations;

  if (present('pendingPublicBranchSelection')) {
    const pending = state.pendingPublicBranchSelection;
    if (pending !== null) {
      if (!isRecord(pending) || !validText(pending.operationId, 128) ||
          !validText(pending.brandId, 64) || !validText(pending.area, 160) ||
          !Number.isSafeInteger(pending.createdAt) || pending.createdAt < 0 ||
          !Array.isArray(pending.candidates) || pending.candidates.length < 1 ||
          pending.candidates.length > 5 ||
          !pending.candidates.every((candidate) => isRecord(candidate) &&
            validText(candidate.url, 2048) && isHttpsUrl(candidate.url))) {
        return fail('LEGACY_PUBLIC_BRANCH_SELECTION_INVALID', 'pendingPublicBranchSelection');
      }
      const operation = publicOperations.find((item) => item.id === pending.operationId);
      if (!operation || operation.stage !== 'SELECT_BRANCH' ||
          operation.brandId !== pending.brandId || operation.area !== pending.area ||
          JSON.stringify(operation.candidates) !== JSON.stringify(pending.candidates)) {
        return fail('LEGACY_PUBLIC_BRANCH_OPERATION_CONFLICT', 'pendingPublicBranchSelection');
      }
    }
    food.pendingPublicBranchSelection = clone(pending);
  }

  if (food.step === 'STATE_CART_REVIEW' && !food.cart?.length) {
    return fail('LEGACY_FOOD_CART_STEP_CONFLICT', 'cart');
  }
  if (food.step === 'AWAITING_NEW_ADDRESS' && !food.cart?.length) {
    return fail('LEGACY_FOOD_ADDRESS_STEP_CONFLICT', 'cart');
  }
  if (food.step === 'STATE_AWAITING_APPROVAL') {
    if (!food.cart?.length || !validateQuote(food.deliveryQuote) ||
        !validatePricing(food.pricing) || !validText(food.transactionId, 128) ||
        !validText(food.activeAddress, 240)) {
      return fail('LEGACY_FOOD_APPROVAL_CHECKOUT_CONFLICT', 'step');
    }
    const subtotal = food.cart.reduce((sum, item) => sum + item.priceCents, 0);
    if (!Number.isSafeInteger(subtotal) || subtotal !== food.pricing.goodsSubtotalCents ||
        food.deliveryQuote.rawQuoteCents !== food.pricing.courierCostCents) {
      return fail('LEGACY_FOOD_APPROVAL_TOTAL_CONFLICT', 'pricing');
    }
  }
  if (food.step === 'STATE_AWAITING_RESTAURANT' &&
      (!validText(food.restaurantOrderId, 128) || !validText(food.transactionId, 128))) {
    return fail('LEGACY_FOOD_RESTAURANT_ORDER_CONFLICT', 'restaurantOrderId');
  }

  const sourceHash = typeof snapshot.sourcePayload === 'string'
    ? await sha256(snapshot.sourcePayload) : null;
  if (typeof snapshot.sourcePayload === 'string' && !sourceHash) {
    return fail('LEGACY_FOOD_SOURCE_HASH_UNAVAILABLE');
  }

  return deepFreeze({
    ok: true,
    source: snapshot.source,
    actorId: snapshot.actorId,
    sourceVersion: snapshot.sourceVersion,
    sourceHash,
    foodState: food,
    unownedBlockedOperationCount,
    publicRestaurantClaimTokenCount,
    requiresReview: unownedBlockedOperationCount > 0 || publicRestaurantClaimTokenCount > 0,
    migrationReady: false
  });
}
