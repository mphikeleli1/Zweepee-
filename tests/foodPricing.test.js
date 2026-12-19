import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFoodDeliveryPrice } from '../src/commerce/foodPricing.js';

test('food delivery adds 20 percent to the real courier quote', () => {
  const price = calculateFoodDeliveryPrice({
    foodSubtotalCents: 15000,
    courierQuoteCents: 4000
  });

  assert.equal(price.customerTotalCents, 19800);
  assert.equal(price.courierSettlementCents, 4000);
  assert.equal(price.platformSettlementCents, 800);
});

test('food delivery margins can be changed through the shared pricing config', () => {
  const price = calculateFoodDeliveryPrice({
    foodSubtotalCents: 15000,
    courierQuoteCents: 4000,
    config: {
      STORE_CART_THRESHOLD_CENTS: 20000,
      STORE_TRANSPORT_MARGIN_LOW_PERCENT: 7,
      STORE_TRANSPORT_MARGIN_HIGH_PERCENT: 13
    }
  });
  assert.equal(price.marginRatePercent, 7);
  assert.equal(price.courierMarginCents, 280);
  assert.equal(price.customerTotalCents, 19280);
});

test('food pricing rejects missing or invalid supplier and courier prices', () => {
  assert.throws(() => calculateFoodDeliveryPrice({
    foodSubtotalCents: 0,
    courierQuoteCents: 4000
  }), /restaurant subtotal/);

  assert.throws(() => calculateFoodDeliveryPrice({
    foodSubtotalCents: 15000,
    courierQuoteCents: 0
  }), /courier quote/);

  assert.throws(() => calculateFoodDeliveryPrice({
    foodSubtotalCents: 15000,
    courierQuoteCents: 40.5
  }), /courier quote/);
});


test('food delivery applies the configured tier boundary exactly at R100', () => {
  const below = calculateFoodDeliveryPrice({ foodSubtotalCents: 9999, courierQuoteCents: 4000 });
  const at = calculateFoodDeliveryPrice({ foodSubtotalCents: 10000, courierQuoteCents: 4000 });
  assert.equal(below.marginRatePercent, 10);
  assert.equal(below.courierMarginCents, 400);
  assert.equal(below.customerTotalCents, 14399);
  assert.equal(at.marginRatePercent, 20);
  assert.equal(at.courierMarginCents, 800);
  assert.equal(at.customerTotalCents, 14800);
});
