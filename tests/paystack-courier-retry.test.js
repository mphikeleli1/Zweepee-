import test from 'node:test';
import assert from 'node:assert/strict';
import { isSameVerifiedRestaurantPayment, isRetryableCourierBookingFailure, isValidFoodSplitPayment } from '../src/worker.js';
import { TransportAggregator } from '../src/transport/aggregator.js';
import { PaystackPaymentGateway } from '../src/payments/paystack.js';
import { readFile } from 'node:fs/promises';
import { createHmac } from 'node:crypto';

test('same verified Paystack event can resume courier booking after payment is already recorded', () => {
  const order = {
    customer_total_cents: 12500,
    payment_status: 'PAID',
    payment_split_state: 'VERIFIED',
    payment_event_id: 'evt-123',
    status: 'PAID',
    courier_booking_id: null
  };
  assert.equal(isSameVerifiedRestaurantPayment(order, 12500, 'evt-123'), true);
});

test('a different payment event cannot reuse an already-paid restaurant order', () => {
  const order = {
    customer_total_cents: 12500,
    payment_status: 'PAID',
    payment_event_id: 'evt-123',
    status: 'PAID',
    courier_booking_id: null
  };
  assert.equal(isSameVerifiedRestaurantPayment(order, 12500, 'evt-456'), false);
  assert.equal(isSameVerifiedRestaurantPayment(order, 12501, 'evt-123'), false);
});

test('same payment event remains recognised after courier booking is recorded', () => {
  const order = {
    customer_total_cents: 12500,
    payment_status: 'PAID',
    payment_split_state: 'VERIFIED',
    payment_event_id: 'evt-123',
    status: 'COURIER_BOOKED',
    courier_booking_id: 'booking-1'
  };
  assert.equal(isSameVerifiedRestaurantPayment(order, 12500, 'evt-123'), true);
});

test('courier adapter treats unproven 4xx rejection as uncertain, not refundable failure', async () => {
  const adapter = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://courier.example/bookings', COURIER_BOOKINGS_TOKEN: 'token', COURIER_EXPECTED_PROVIDER_ID: 'courier-a' },
    fetchImpl: async () => new Response(JSON.stringify({ error: 'conflict' }), {
      status: 409, headers: { 'Content-Type': 'application/json' }
    })
  });
  const result = await adapter.bookLiveDelivery({
    orderId: 'food-order-123', providerId: 'courier-a', providerQuoteId: 'quote-1',
    pickupLocation: 'Pickup', dropoffLocation: 'Dropoff',
    items: [{ name: 'Meal', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'COURIER_BOOKING_OUTCOME_UNCERTAIN');
});

test('courier adapter marks terminal rejection only with explicit no-booking proof', async () => {
  const adapter = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://courier.example/bookings', COURIER_BOOKINGS_TOKEN: 'token', COURIER_EXPECTED_PROVIDER_ID: 'courier-a' },
    fetchImpl: async () => new Response(JSON.stringify({
      bookingCreated: false, retryable: false, error: 'quote invalid'
    }), { status: 422, headers: { 'Content-Type': 'application/json' } })
  });
  const result = await adapter.bookLiveDelivery({
    orderId: 'food-order-456', providerId: 'courier-a', providerQuoteId: 'quote-1',
    pickupLocation: 'Pickup', dropoffLocation: 'Dropoff',
    items: [{ name: 'Meal', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'COURIER_BOOKING_REJECTED');
});

test('only explicit provider proof that no booking was created enables a Paystack retry', () => {
  assert.equal(isRetryableCourierBookingFailure({
    success: false, errorCode: 'COURIER_BOOKING_SAFE_TO_RETRY'
  }), true);
  assert.equal(isRetryableCourierBookingFailure({
    success: false, errorCode: 'COURIER_BOOKING_REJECTED'
  }), false);
});

test('ambiguous courier outcomes and persistence failures are never automatically retried', () => {
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_BOOKING_OUTCOME_UNCERTAIN' }), false);
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_BOOKING_PERSISTENCE_FAILED' }), false);
  assert.equal(isRetryableCourierBookingFailure({ success: false, errorCode: 'COURIER_QUOTE_EXPIRED' }), false);
  assert.equal(isRetryableCourierBookingFailure({ success: true, bookingId: 'booking-1' }), false);
});

test('Paystack food split webhook must match both subaccounts and every cent of the expected split', () => {
  const order = {
    paystack_restaurant_subaccount_code: 'ACCT_RESTAURANT123',
    paystack_courier_subaccount_code: 'ACCT_COURIER123',
    expected_restaurant_share_cents: 9000,
    expected_courier_share_cents: 4000,
    expected_platform_share_cents: 400
  };
  const payment = {
    amount: 13400,
    split: {
      formula: {
        type: 'flat', bearer_type: 'account',
        subaccounts: [
          { subaccount_code: 'ACCT_RESTAURANT123', share: 9000 },
          { subaccount_code: 'ACCT_COURIER123', share: 4000 }
        ]
      },
      shares: {
        subaccounts: [
          { subaccount_code: 'ACCT_RESTAURANT123', amount: 9000 },
          { subaccount_code: 'ACCT_COURIER123', amount: 4000 }
        ],
        integration: 350,
        paystack: 50
      }
    }
  };
  assert.equal(isValidFoodSplitPayment(order, payment), true);
  assert.equal(isValidFoodSplitPayment(order, {
    ...payment, split: { ...payment.split, shares: {
      ...payment.split.shares,
      subaccounts: [{ subaccount_code: 'ACCT_RESTAURANT123', amount: 9000 },
        { subaccount_code: 'ACCT_COURIER123', amount: 3999 }]
    } }
  }), false);
  assert.equal(isValidFoodSplitPayment(order, {
    ...payment, split: { ...payment.split, shares: {
      ...payment.split.shares, integration: 351
    } }
  }), false);
  assert.equal(isValidFoodSplitPayment(order, { amount: 13400 }), false);
});

test('unmatched legacy flight concierge payments enter reconciliation, never a retired success handler', async () => {
  const source = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /if\s*\(txId\.includes\(['"]concierge['"]\)\)/);
  assert.match(source, /Verified Paystack payment received but no matching internal order was found/);
  assert.match(source, /paymentRecorded: false,\s*reconciliationRequired: true/);
});


test('delivery recovery payment split requires the exact single Picup subaccount and platform remainder', async () => {
  const { getFoodDeliveryRecoveryPaymentEvidence } = await import('../src/worker.js');
  const offer = {
    order_id: 'food_order_123',
    approval_id: 'recovery-approval-123',
    payment_reference: 'mrai-food-recovery-12345678',
    paystack_courier_subaccount_code: 'ACCT_PICUP123456',
    expected_courier_share_cents: 5000,
    expected_platform_share_cents: 1000
  };
  const payment = {
    amount: 6000,
    fees: 120,
    metadata: {
      order_type: 'FOOD_DELIVERY_RECOVERY',
      order_id: 'food_order_123',
      approval_id: 'recovery-approval-123',
      reference: 'mrai-food-recovery-12345678'
    },
    split: {
      formula: {
        type: 'flat', bearer_type: 'account',
        subaccounts: [{ subaccount_code: 'ACCT_PICUP123456', share: 5000 }]
      },
      shares: {
        subaccounts: [{ subaccount_code: 'ACCT_PICUP123456', amount: 5000 }],
        integration: 700, paystack: 300
      }
    }
  };
  const valid = getFoodDeliveryRecoveryPaymentEvidence(offer, payment);
  assert.equal(valid.splitVerified, true);
  assert.equal(valid.actualCourierShareCents, 5000);
  assert.equal(valid.actualIntegrationShareCents + valid.actualPaystackShareCents, 1000);
  assert.equal(getFoodDeliveryRecoveryPaymentEvidence(offer, {
    ...payment, split: { ...payment.split,
      shares: { ...payment.split.shares, subaccounts: [{ subaccount_code: 'ACCT_OTHER123456', amount: 5000 }] }
    }
  }).splitVerified, false);
  assert.equal(getFoodDeliveryRecoveryPaymentEvidence(offer, {
    ...payment, split: { ...payment.split,
      formula: { ...payment.split.formula, subaccounts: [
        ...payment.split.formula.subaccounts, { subaccount_code: 'ACCT_OTHER123456', share: 0 }
      ] }
    }
  }).splitVerified, false);
  assert.equal(getFoodDeliveryRecoveryPaymentEvidence(offer, {
    ...payment, split: { ...payment.split,
      shares: { ...payment.split.shares, integration: 701 }
    }
  }).splitVerified, false);
});


test('Paystack accepts the exact underscore-bearing food recovery payment reference', async () => {
  let sentPayload;
  const gateway = new PaystackPaymentGateway('sk_live_test_key', async (_url, options) => {
    sentPayload = JSON.parse(options.body);
    return new Response(JSON.stringify({
      status: true,
      data: {
        authorization_url: 'https://checkout.paystack.com/secure-token',
        reference: sentPayload.reference
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const reference = 'mrai-food-recovery-food_recovery_0123456789abcdef0123456789abcdef';
  const result = await gateway.initializeFoodDeliveryRecoveryPayment({
    email: 'customer@example.com', reference, orderId: 'food_order_123',
    approvalId: 'food_recovery_0123456789abcdef0123456789abcdef',
    goodsSubtotalCents: 9000, courierCostCents: 5000, courierMarginCents: 500,
    courierSubaccount: 'ACCT_PICUP123456'
  });
  assert.equal(result.reference, reference);
  assert.equal(result.amountCents, 5500);
  assert.equal(sentPayload.amount, 5500);
  assert.equal(sentPayload.split.subaccounts.length, 1);
  assert.equal(sentPayload.split.subaccounts[0].share, 5000);
});

test('Paystack webhook never books Picup before the restaurant-ready dispatcher', async () => {
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  const menus = await readFile(new URL('../src/commerce/restaurantMenus.js', import.meta.url), 'utf8');
  const start = worker.indexOf('async function fulfillVerifiedFoodOrder(');
  const end = worker.indexOf('export default {', start);
  assert.ok(start >= 0 && end > start);
  const paymentPath = worker.slice(start, end);
  assert.match(paymentPath, /deferred: true/);
  assert.match(paymentPath, /AWAITING_RESTAURANT_READY/);
  assert.doesNotMatch(paymentPath, /claimCourierBooking|bookLiveDelivery|recordCourierBooking/);
  const claimStart = menus.indexOf('async claimCourierBooking(');
  const claimEnd = menus.indexOf('async getCourierBookingAttemptCount', claimStart);
  assert.ok(claimStart >= 0 && claimEnd > claimStart);
  const claim = menus.slice(claimStart, claimEnd);
  assert.match(claim, /payment_status='PAID'/);
  assert.match(claim, /payment_split_state='VERIFIED'/);
  assert.match(claim, /prep_status='READY'/);
  assert.match(claim, /courier_booking_state='NOT_STARTED'/);
});

test('Paystack webhook signature rejects malformed and non-hex SHA-512 digests before verification', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_test_key');
  assert.equal(await gateway.verifyWebhookSignature('payload', 'a'.repeat(127)), false);
  assert.equal(await gateway.verifyWebhookSignature('payload', 'g'.repeat(128)), false);
  assert.equal(await gateway.verifyWebhookSignature('payload', 'a'.repeat(130)), false);
});

test('accepts a correctly signed raw Paystack webhook body', async () => {
  const secret = 'sk_live_test_key';
  const rawBody = '{"event":"charge.success","data":{"reference":"mrai-food-12345678"}}';
  const signature = createHmac('sha512', secret).update(rawBody).digest('hex');
  const gateway = new PaystackPaymentGateway(secret);
  assert.equal(await gateway.verifyWebhookSignature(rawBody, signature), true);
});
