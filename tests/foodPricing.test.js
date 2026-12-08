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
