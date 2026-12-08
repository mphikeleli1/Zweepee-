import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateFoodDeliveryPrice } from '../src/commerce/foodPricing.js';
import { TransportAggregator } from '../src/transport/aggregator.js';
import { WhatsAppUIBuilder } from '../src/whatsapp/uiBuilder.js';
import { PaystackPaymentGateway } from '../src/payments/paystack.js';

test('food delivery pricing applies 20 percent only to courier cost', () => {
  const result = calculateFoodDeliveryPrice({
    foodSubtotalCents: 15000,
    courierQuoteCents: 4000
  });
  assert.equal(result.customerTotalCents, 19800);
  assert.equal(result.courierSettlementCents, 4000);
  assert.equal(result.platformSettlementCents, 800);
});

test('food pricing rejects unverified or invalid price inputs', () => {
  assert.throws(() => calculateFoodDeliveryPrice({ foodSubtotalCents: 0, courierQuoteCents: 4000 }));
  assert.throws(() => calculateFoodDeliveryPrice({ foodSubtotalCents: 15000, courierQuoteCents: 0 }));
  assert.throws(() => calculateFoodDeliveryPrice({ foodSubtotalCents: 15000, courierQuoteCents: 40.5 }));
});

test('simulated transport quotes are never labelled live', async () => {
  const result = await new TransportAggregator().getQuotes({
    distanceKm: 5,
    items: [{ category: 'Food' }]
  });
  assert.equal(result.cheapestQuote.isLive, false);
  assert.equal(result.cheapestQuote.quoteSource, 'SIMULATED_ESTIMATE');
});

test('customer food checkout displays one all-inclusive price only', () => {
  const screen = new WhatsAppUIBuilder().renderOneTapCheckoutScreen({
    storeName: 'KFC',
    itemName: 'Streetwise Two',
    totalCustomerPaysCents: 19800,
    deliveryAddress: 'Sandton',
    transactionId: 'test-1'
  });
  assert.match(screen.text, /R198\.00/);
  assert.doesNotMatch(screen.text, /courier|delivery cost|markup|R150|R40|R8/i);
});

test('food split payment refuses mock keys and missing payout subaccounts', async () => {
  const gateway = new PaystackPaymentGateway('sk_test_mock_paystack_key');
  await assert.rejects(() => gateway.initializeFoodSplitPayment({
    email: 'customer@example.com',
    reference: 'food-order-0001',
    foodSubtotalCents: 15000,
    courierCostCents: 4000,
    courierMarginCents: 800,
    restaurantSubaccount: 'ACCT_RESTAURANT',
    courierSubaccount: 'ACCT_COURIER'
  }), /real Paystack secret key/);
  assert.equal(await gateway.verifyFoodWebhookSignature('{"event":"charge.success"}', 'fake'), false);
});

test('food split payment requires a distinct payout account for each partner', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_configured_secret');
  await assert.rejects(() => gateway.initializeFoodSplitPayment({
    email: 'customer@example.com',
    reference: 'food-order-0002',
    foodSubtotalCents: 15000,
    courierCostCents: 4000,
    courierMarginCents: 800,
    restaurantSubaccount: 'ACCT_SAME',
    courierSubaccount: 'ACCT_SAME'
  }), /Distinct restaurant and courier/);
});
