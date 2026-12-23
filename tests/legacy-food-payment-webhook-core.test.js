import test from 'node:test';
import assert from 'node:assert/strict';
import { processLegacyFoodPaymentWebhook } from '../src/core/commerce/legacyFoodOrderFulfilment.js';

function harness(order, { reconciliationOk = true, settlement = { ok:true, paymentRecorded:true, splitVerified:true, courierBooked:true } } = {}) {
  const calls = { reconciliation:[], settlement:[] };
  const runtime = {
    async recordLegacyFoodPaymentReconciliation(input) {
      calls.reconciliation.push(input);
      return reconciliationOk ? { ok:true } : { ok:false, code:'CORE_STORE_UNAVAILABLE' };
    },
    async settleLegacyFoodPayment(input) {
      calls.settlement.push(input);
      return settlement;
    }
  };
  const restaurantOrders = {
    async getOrderByPaymentReference(reference) {
      calls.reference = reference;
      return order;
    }
  };
  return { runtime, restaurantOrders, calls };
}

const paymentData = {
  reference:'mrai-food-ref-123', transactionId:'123456',
  amountCents:1000, currency:'ZAR', split:{}, feeCents:20
};

test('Core records an unmatched verified food charge for reconciliation', async () => {
  const h = harness(null);
  const result = await processLegacyFoodPaymentWebhook({
    ...h, env:{}, paymentData, eventId:'event-123'
  });
  assert.equal(result.ok,true);
  assert.equal(result.reason,'UNMATCHED_PAYMENT');
  assert.equal(h.calls.reconciliation.length,1);
  assert.equal(h.calls.settlement.length,0);
});

test('Core quarantines amount or order-state mismatch without settling or fulfilling', async () => {
  const h = harness({
    order_id:'order-123', customer_total_cents:1200,
    payment_status:'PENDING', status:'PAYMENT_PENDING'
  });
  const result = await processLegacyFoodPaymentWebhook({
    ...h, env:{}, paymentData, eventId:'event-123'
  });
  assert.equal(result.ok,true);
  assert.equal(result.reason,'ORDER_AMOUNT_OR_STATE_MISMATCH');
  assert.equal(h.calls.reconciliation.length,1);
  assert.equal(h.calls.settlement.length,0);
});

test('Core delegates an eligible exact-reference payment to the shared settlement coordinator', async () => {
  const order = {
    order_id:'order-123', payment_reference:paymentData.reference,
    customer_total_cents:1000, payment_status:'PENDING', status:'PAYMENT_PENDING'
  };
  const h = harness(order);
  const result = await processLegacyFoodPaymentWebhook({
    ...h, env:{core:true}, paymentData, eventId:'event-123'
  });
  assert.equal(result.ok,true);
  assert.equal(result.orderId,'order-123');
  assert.equal(h.calls.settlement.length,1);
  assert.equal(h.calls.settlement[0].source,'PAYSTACK_WEBHOOK');
  assert.equal(h.calls.settlement[0].eventId,'event-123');
});

test('Core fails closed when unmatched-payment reconciliation cannot be persisted', async () => {
  const h = harness(null,{reconciliationOk:false});
  const result = await processLegacyFoodPaymentWebhook({
    ...h, env:{}, paymentData, eventId:'event-123'
  });
  assert.equal(result.ok,false);
  assert.equal(result.reason,'CORE_STORE_UNAVAILABLE');
});


test('same webhook event ID cannot replay a different Paystack transaction against an already-paid order', async () => {
  const h = harness({
    order_id:'order-123', customer_total_cents:1000,
    payment_status:'PAID', status:'PAID', payment_split_state:'VERIFIED',
    paystack_transaction_id:'999999', payment_event_id:'event-123'
  });
  const result = await processLegacyFoodPaymentWebhook({
    ...h, env:{}, paymentData, eventId:'event-123'
  });
  assert.equal(result.ok,true);
  assert.equal(result.outcome,'RECONCILIATION_REQUIRED');
  assert.equal(result.reason,'ORDER_AMOUNT_OR_STATE_MISMATCH');
  assert.equal(h.calls.settlement.length,0);
  assert.equal(h.calls.reconciliation.length,1);
});

test('exact provider transaction replay on an already-paid order is delegated idempotently', async () => {
  const h = harness({
    order_id:'order-123', customer_total_cents:1000,
    payment_status:'PAID', status:'PAID', payment_split_state:'VERIFIED',
    paystack_transaction_id:'123456', payment_event_id:'earlier-event'
  });
  const result = await processLegacyFoodPaymentWebhook({
    ...h, env:{}, paymentData, eventId:'new-delivery-event'
  });
  assert.equal(result.ok,true);
  assert.equal(h.calls.settlement.length,1);
});


test('failed authoritative settlement remains retryable and is not acknowledged as reconciled', async () => {
  const h = harness({
    order_id:'order-123', payment_reference:paymentData.reference,
    customer_total_cents:1000, payment_status:'PENDING', status:'PAYMENT_PENDING'
  }, { settlement:{ ok:false, reason:'CORE_FOOD_PAYMENT_SPLIT_LEDGER_WRITE_FAILED' } });
  const result = await processLegacyFoodPaymentWebhook({
    ...h, env:{core:true}, paymentData, eventId:'event-123'
  });
  assert.equal(result.ok,false);
  assert.equal(result.reason,'CORE_FOOD_PAYMENT_SPLIT_LEDGER_WRITE_FAILED');
  assert.equal(result.fulfillmentStarted,false);
  assert.equal(h.calls.settlement.length,1);
  assert.equal(h.calls.reconciliation.length,0);
});
