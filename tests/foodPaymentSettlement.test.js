import test from 'node:test';
import assert from 'node:assert/strict';
import { settleVerifiedFoodOrder } from '../src/core/payments/foodPaymentSettlement.js';
import { isSameVerifiedRestaurantPayment } from '../src/worker.js';

const baseOrder = () => ({
  order_id: 'order-12345678',
  customer_phone: '27820000000',
  restaurant_name: 'McDonald’s Sandton',
  item_name: 'Big Mac Meal',
  payment_reference: 'mrai-food-order-123',
  customer_total_cents: 16000,
  status: 'PAYMENT_PENDING',
  payment_status: 'PENDING',
  payment_split_state: 'UNVERIFIED',
  payment_initialization_state: 'UNCERTAIN',
  paystack_transaction_id: null,
  payment_event_id: null,
  courier_booking_id: null,
  courier_booking_state: 'NOT_STARTED',
  courier_booking_attempt_count: 0,
  quote_expires_at: Date.now() + 600000,
  courier_provider: 'pingo',
  courier_quote_id: 'quote-123',
  pickup_address: 'Restaurant, Sandton',
  delivery_address: 'Customer, Rosebank',
  items_json: JSON.stringify([{ name: 'Meal', priceCents: 12000, quantity: 1 }]),
  paystack_restaurant_subaccount_code: 'ACCT_REST123456',
  paystack_courier_subaccount_code: 'ACCT_COUR123456',
  expected_restaurant_share_cents: 12000,
  expected_courier_share_cents: 3000,
  expected_platform_share_cents: 1000
});

const paymentData = (overrides = {}) => ({
  reference: 'mrai-food-order-123',
  transactionId: '987654321',
  amountCents: 16000,
  currency: 'ZAR',
  split: { verified: true },
  feeCents: 175,
  paidAt: Date.now(),
  ...overrides
});

function makeHarness({ initiallyPaid = false, claimAllowed = false } = {}) {
  const state = baseOrder();
  if (initiallyPaid) Object.assign(state, {
    status: 'PAID', payment_status: 'PAID', payment_split_state: 'VERIFIED',
    payment_initialization_state: 'UNCERTAIN', paystack_transaction_id: '987654321',
    payment_event_id: 'VERIFY_987654321'
  });
  const sql = [];
  const env = {
    USER_PASSPORT_DO: {
      idFromName(name) { return name; },
      get() { return { async fetch() {
        return new Response(JSON.stringify({ enabled: true, categories: { purchases_and_orders: true, economic_activity: true } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } });
      } }; }
    },
    DB: { prepare(query) {
      return { bind(...args) {
        return {
          async run() { sql.push({ query, args }); return { meta: { changes: 1 } }; },
          async first() {
            if (query.startsWith('SELECT revoked_at FROM mrai_memory_consents')) return { revoked_at: null };
            return null;
          }
        };
      } };
    } }
  };
  const restaurantOrders = {
    async getOrderByPaymentReference() { return { ...state }; },
    async markPaymentVerified(args) {
      if (state.payment_status === 'PAID') return { updated: false, duplicate: true, order: { ...state } };
      Object.assign(state, {
        status: 'PAID', payment_status: 'PAID', payment_split_state: 'VERIFIED',
        paystack_transaction_id: String(args.providerTransactionId),
        payment_event_id: String(args.eventId)
      });
      return { updated: true, order: { ...state } };
    },
    async markPaymentSplitMismatch(args) {
      Object.assign(state, {
        status: 'PAID', payment_status: 'PAID', payment_split_state: 'MISMATCH',
        paystack_transaction_id: String(args.providerTransactionId),
        payment_event_id: String(args.eventId), courier_booking_state: 'UNCERTAIN'
      });
      return { updated: true, order: { ...state } };
    },
    async claimCourierBooking() {
      if (!claimAllowed || state.courier_booking_id || state.courier_booking_state !== 'NOT_STARTED') return false;
      state.courier_booking_state = 'PROCESSING';
      state.courier_booking_attempt_count += 1;
      return true;
    },
    async recordCourierBooking({ bookingId }) {
      state.courier_booking_id = bookingId;
      state.courier_booking_state = 'BOOKED';
      return { updated: true };
    },
    async markCourierBookingRejected() { state.courier_booking_state = 'REJECTED'; },
    async markCourierBookingUncertain() { state.courier_booking_state = 'UNCERTAIN'; },
    async releaseCourierBookingForSafeRetry() { state.courier_booking_state = 'NOT_STARTED'; return true; },
    async getCourierBookingAttemptCount() { return state.courier_booking_attempt_count; },
    async markCourierBookingRetryExhausted() { state.courier_booking_state = 'RETRY_EXHAUSTED'; }
  };
  const getSettlementEvidence = (_order, data) => ({
    splitVerified: data.split?.verified === true,
    actualRestaurantShareCents: 12000,
    actualCourierShareCents: 3000,
    actualIntegrationShareCents: 600,
    actualPaystackShareCents: 400,
    paystackFeeCents: data.fees ?? 175
  });
  return { env, state, sql, restaurantOrders, getSettlementEvidence };
}

function coordinatorArgs(h, { source = 'OPERATOR_RECOVERY', eventId = 'VERIFY_987654321', data = paymentData(), fulfillOrder = async () => ({ booking: null }) } = {}) {
  return {
    env: h.env, restaurantOrders: h.restaurantOrders, order: { ...h.state },
    paymentData: data, source, eventId,
    getSettlementEvidence: h.getSettlementEvidence,
    fulfillOrder,
    isRetryableCourierBookingFailure: booking => booking?.errorCode === 'COURIER_BOOKING_SAFE_TO_RETRY',
    reviewer: source === 'OPERATOR_RECOVERY' ? 'operator-1' : null,
    evidenceReference: source === 'OPERATOR_RECOVERY' ? 'case-evidence-123' : null
  };
}

test('operator recovery and a later signed webhook converge on one transaction and one courier booking', async () => {
  const h = makeHarness({ claimAllowed: true });
  let providerBookings = 0;
  const first = await settleVerifiedFoodOrder(coordinatorArgs(h, {
    fulfillOrder: async () => {
      if (!await h.restaurantOrders.claimCourierBooking()) return { booking: null };
      providerBookings += 1;
      h.state.courier_booking_id = 'booking-123';
      h.state.courier_booking_state = 'BOOKED';
      return { booking: { success: true, bookingId: 'booking-123' } };
    }
  }));
  assert.equal(first.ok, true);
  assert.equal(first.courierBooked, true);
  assert.equal(h.state.payment_event_id, 'VERIFY_987654321');
  assert.equal(h.state.paystack_transaction_id, '987654321');

  assert.equal(isSameVerifiedRestaurantPayment(h.state, 16000, 'webhook-event-77', '987654321'), true);
  const second = await settleVerifiedFoodOrder(coordinatorArgs(h, {
    source: 'PAYSTACK_WEBHOOK', eventId: 'webhook-event-77',
    fulfillOrder: async () => {
      if (!await h.restaurantOrders.claimCourierBooking()) return { booking: null };
      providerBookings += 1;
      return { booking: { success: true } };
    }
  }));
  assert.equal(second.ok, true);
  assert.equal(second.courierBooked, true);
  assert.equal(providerBookings, 1);
});

test('verified paid food order is copied into the customer encrypted personal memory', async () => {
  const h = makeHarness();
  h.env.EXECUTION_DATA_ENCRYPTION_KEY = 'test-personal-vault-encryption-secret-123456789';
  const result = await settleVerifiedFoodOrder(coordinatorArgs(h));
  assert.equal(result.ok, true);
  const inserts = h.sql.filter(item => item.query.includes('INSERT INTO mrai_personal_memories'));
  assert.equal(inserts.length, 2, 'verified order should be saved to personal memory and economic activity history');
  for (const insert of inserts) {
    assert.match(insert.args[2], /^mem:v1:/);
    assert.equal(insert.args[2].includes('McDonald'), false);
    assert.equal(insert.args[2].includes('Big Mac'), false);
  }
});

test('a mismatched split records paid evidence but never starts courier fulfillment', async () => {
  const h = makeHarness();
  let fulfillmentCalls = 0;
  const result = await settleVerifiedFoodOrder(coordinatorArgs(h, {
    data: paymentData({ split: { verified: false } }),
    fulfillOrder: async () => { fulfillmentCalls += 1; return { booking: null }; }
  }));
  assert.equal(result.ok, true);
  assert.equal(result.splitVerified, false);
  assert.equal(result.reconciliationRequired, true);
  assert.equal(h.state.payment_status, 'PAID');
  assert.equal(h.state.payment_split_state, 'MISMATCH');
  assert.equal(h.state.courier_booking_state, 'UNCERTAIN');
  assert.equal(fulfillmentCalls, 0);
  assert.ok(h.sql.some(item => item.query.includes('payment_reconciliation_events')));
  assert.ok(h.sql.some(item => item.query.includes('operations_reconciliation_audit')));
});

test('a repeated operator recovery for the same paid transaction is idempotent', async () => {
  const h = makeHarness({ initiallyPaid: true, claimAllowed: false });
  let markCalls = 0;
  const original = h.restaurantOrders.markPaymentVerified;
  h.restaurantOrders.markPaymentVerified = async args => { markCalls += 1; return original(args); };
  const result = await settleVerifiedFoodOrder(coordinatorArgs(h, {
    fulfillOrder: async () => ({ booking: null })
  }));
  assert.equal(result.ok, true);
  assert.equal(result.paymentRecorded, true);
  assert.equal(markCalls, 1);
  assert.ok(h.sql.some(item => item.query.includes('operations_reconciliation_audit')));
});

test('transaction ID and webhook delivery key are independently matched', () => {
  const paid = {
    customer_total_cents: 16000, payment_status: 'PAID',
    payment_split_state: 'VERIFIED', paystack_transaction_id: '987654321',
    payment_event_id: 'VERIFY_987654321'
  };
  assert.equal(isSameVerifiedRestaurantPayment(paid, 16000, 'CHARGE_987654321', '987654321'), true);
  assert.equal(isSameVerifiedRestaurantPayment(paid, 16000, 'CHARGE_987654322', '987654322'), false);
});

test('a different Paystack transaction cannot settle an already-paid order', async () => {
  const h = makeHarness({ initiallyPaid: true });
  let fulfillmentCalls = 0;
  const result = await settleVerifiedFoodOrder(coordinatorArgs(h, {
    data: paymentData({ transactionId: '987654322' }),
    fulfillOrder: async () => { fulfillmentCalls += 1; return { booking: null }; }
  }));
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'EXISTING_PAYMENT_CONFLICT');
  assert.equal(fulfillmentCalls, 0);
});

test('courier safe-retry outcome releases only the durable claim and records operator evidence', async () => {
  const h = makeHarness({ claimAllowed: true });
  const result = await settleVerifiedFoodOrder(coordinatorArgs(h, {
    fulfillOrder: async () => {
      assert.equal(await h.restaurantOrders.claimCourierBooking(), true);
      return { booking: { success: false, errorCode: 'COURIER_BOOKING_SAFE_TO_RETRY' } };
    }
  }));
  assert.equal(result.ok, true);
  assert.equal(result.retryRequired, true);
  assert.equal(h.state.courier_booking_state, 'NOT_STARTED');
  assert.ok(h.sql.some(item => item.query.includes('operations_reconciliation_audit')));
  assert.ok(h.sql.some(item => item.query.includes('payment_reconciliation_events')));
});
