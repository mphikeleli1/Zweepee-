import test from 'node:test';
import assert from 'node:assert/strict';
import { fulfillVerifiedFoodOrder } from '../src/core/commerce/legacyFoodOrderFulfilment.js';

test('Core food fulfilment fails closed before touching legacy orders when Core isolation is absent', async () => {
  let reads = 0;
  const result = await fulfillVerifiedFoodOrder({
    env: { DB: { prepare() { reads += 1; } } },
    restaurantOrders: { async getOrderByPaymentReference() { reads += 1; } },
    order: {
      payment_status: 'PAID', status: 'PAID', payment_split_state: 'VERIFIED',
      paystack_transaction_id: '123456'
    },
    paymentReference: 'PAY-REFERENCE-123'
  });
  assert.equal(result.booking.errorCode, 'CORE_FOOD_FULFILMENT_NOT_CONFIGURED');
  assert.equal(reads, 0);
});

test('Core food fulfilment rejects unverified or non-paid orders before import', async () => {
  const cases = [
    { payment_status: 'PENDING', status: 'PAYMENT_PENDING', payment_split_state: 'VERIFIED', paystack_transaction_id: '123456' },
    { payment_status: 'PAID', status: 'PAID', payment_split_state: 'MISMATCH', paystack_transaction_id: '123456' },
    { payment_status: 'PAID', status: 'PAID', payment_split_state: 'VERIFIED', paystack_transaction_id: 'invalid' }
  ];
  for (const order of cases) {
    const result = await fulfillVerifiedFoodOrder({
      env: { DB: { prepare() {} }, CORE_DB: { prepare() {} }, CORE_DB_ISOLATION_CONFIRMED: 'true' },
      restaurantOrders: { async getOrderByPaymentReference() { throw new Error('must not be reached'); } },
      order,
      paymentReference: 'PAY-REFERENCE-123'
    });
    assert.equal(result.booking.errorCode, 'CORE_FOOD_FULFILMENT_NOT_CONFIGURED');
  }
});
