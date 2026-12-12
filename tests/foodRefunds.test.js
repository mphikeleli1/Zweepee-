import test from 'node:test';
import assert from 'node:assert/strict';
import { FoodRefundService } from '../src/commerce/foodRefunds.js';
import { PaystackPaymentGateway } from '../src/payments/paystack.js';

function makeDb(orderOverrides = {}) {
  const webhookBindings = [];
  const order = {
    order_id: 'food-order-123', status: 'PAID', payment_status: 'PAID',
    paid_at: Date.now(), payment_reference: 'food-payment-123',
    customer_total_cents: 12500, courier_booking_state: 'REJECTED', payment_split_state: 'VERIFIED',
    courier_booking_id: null, ...orderOverrides
  };
  let refund = null;
  const db = {
    prepare(sql) {
      return { bind(...args) {
        if (sql.includes('SET status=?, paystack_refund_id=COALESCE')) webhookBindings.push({ sql, args });
        return {
          first: async () => sql.includes('FROM restaurant_orders') ? order :
            sql.includes('FROM food_refunds') ? refund : null,
          run: async () => {
            if (sql.includes('INSERT OR IGNORE INTO food_refunds')) {
              if (refund) return { meta: { changes: 0 } };
              refund = {
                order_id: args[0], payment_reference: args[1], refund_reference: args[2],
                amount_cents: args[3], currency: 'ZAR', status: 'AWAITING_REVIEW',
                approved_by: args[4], reviewed_by: null, approval_reason: args[5],
                split_recovery_reference: args[6], created_at: args[7], updated_at: args[8],
                paystack_refund_id: null, paystack_refund_reference: null
              };
              return { meta: { changes: 1 } };
            }
            if (!sql.includes('UPDATE food_refunds') || !refund) return { meta: { changes: 0 } };
            if (sql.includes("SET status='PROCESSING', reviewed_by")) {
              if (refund.status !== 'AWAITING_REVIEW' ||
                  String(refund.approved_by).toLowerCase() === String(args[0]).toLowerCase()) {
                return { meta: { changes: 0 } };
              }
              refund.status = 'PROCESSING';
              refund.reviewed_by = args[0];
              return { meta: { changes: 1 } };
            }
            if (sql.includes("SET status='UNCERTAIN'")) {
              if (refund.status !== 'PROCESSING' || refund.paystack_refund_id) return { meta: { changes: 0 } };
              refund.status = 'UNCERTAIN';
              refund.error_code = args[0];
              return { meta: { changes: 1 } };
            }
            if (sql.includes('paystack_refund_id=?, paystack_refund_reference=?')) {
              const isInitialSubmission = sql.includes('paystack_refund_id IS NULL');
              const suppliedProviderId = isInitialSubmission ? null : args[args.length - 1];
              if (!['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION','FAILED','PROCESSED'].includes(refund.status) ||
                  (isInitialSubmission && refund.paystack_refund_id) ||
                  (!isInitialSubmission && refund.paystack_refund_id != null &&
                    Number(refund.paystack_refund_id) !== Number(suppliedProviderId)) ||
                  args[6] !== refund.refund_reference || Number(args[7]) !== refund.amount_cents || args[8] !== refund.payment_reference) return { meta: { changes: 0 } };
              if (refund.status === 'PROCESSING' || refund.status === 'UNCERTAIN') refund.status = args[0];
              refund.paystack_refund_id = args[1];
              refund.paystack_refund_reference = args[2];
              return { meta: { changes: 1 } };
            }
            if (sql.includes('SET status=?, paystack_refund_id=COALESCE')) {
              const suppliedReference = args[7];
              const suppliedProviderId = args[args.length - 1];
              const allowedCurrentStatuses = {
                PENDING: ['UNCERTAIN', 'PENDING'],
                PROCESSING: ['PROCESSING', 'UNCERTAIN', 'PENDING'],
                NEEDS_ATTENTION: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION'],
                FAILED: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION'],
                PROCESSED: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION']
              }[args[0]] || [];
              if (args[5] !== refund.payment_reference || Number(args[6]) !== refund.amount_cents ||
                  suppliedReference !== refund.refund_reference ||
                  (refund.paystack_refund_id != null && suppliedProviderId != null &&
                    Number(refund.paystack_refund_id) !== Number(suppliedProviderId)) ||
                  !allowedCurrentStatuses.includes(refund.status)) {
                return { meta: { changes: 0 } };
              }
              refund.status = args[0];
              if (args[1] !== null) refund.paystack_refund_id = args[1];
              refund.paystack_refund_reference = suppliedReference;
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
        };
      }};
    }
  };
  return { db, getRefund: () => refund, getWebhookBindings: () => webhookBindings };
}

const approval = {
  orderId: 'food-order-123',
  approvedBy: 'support-admin-a',
  reason: 'Restaurant fulfilment failed and customer must receive full refund.',
  splitRecoveryReference: 'merchant-recovery-123'
};

async function requestAndReview(service) {
  const requested = await service.requestRefund(approval);
  assert.equal(requested.requested, true);
  return service.claimApprovedRefund({
    orderId: approval.orderId,
    reviewedBy: 'finance-admin-b'
  });
}

test('refund request is staged and requires a different reviewer to execute', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  const requested = await service.requestRefund(approval);
  assert.equal(requested.requested, true);
  assert.equal(getRefund().status, 'AWAITING_REVIEW');
  const samePerson = await service.claimApprovedRefund({
    orderId: approval.orderId, reviewedBy: approval.approvedBy
  });
  assert.equal(samePerson.claimed, false);
  assert.equal(samePerson.reason, 'REVIEWER_MUST_DIFFER_FROM_APPROVER');
  const reviewed = await service.claimApprovedRefund({
    orderId: approval.orderId, reviewedBy: 'finance-admin-b'
  });
  assert.equal(reviewed.claimed, true);
  assert.equal(getRefund().status, 'PROCESSING');
  assert.equal(getRefund().reviewed_by, 'finance-admin-b');
});

test('refund references remain distinct for long IDs and punctuation variants', async () => {
  const ids = [
    'food-order-' + 'x'.repeat(80) + '-A',
    'food-order-' + 'x'.repeat(80) + '-B',
    'food.order-123',
    'food_order-123'
  ];
  const references = [];
  for (const orderId of ids) {
    const { db, getRefund } = makeDb({ order_id: orderId });
    const result = await new FoodRefundService(db).requestRefund({
      ...approval, orderId
    });
    assert.equal(result.requested, true);
    references.push(getRefund().refund_reference);
  }
  assert.equal(new Set(references).size, ids.length);
  assert.ok(references.every(reference => /^MFR_[a-f0-9]{56}$/.test(reference)));
});

test('refund request is allowed only for paid orders with rejected unbooked courier inside one year', async () => {
  for (const overrides of [
    { payment_status: 'PENDING' },
    { status: 'DELIVERED' },
    { courier_booking_state: 'UNCERTAIN' },
    { payment_split_state: 'MISMATCH' },
    { payment_split_state: 'UNVERIFIED' },
    { courier_booking_id: 'booking-already-exists' },
    { paid_at: Date.now() - 400 * 24 * 60 * 60 * 1000 }
  ]) {
    const { db } = makeDb(overrides);
    const result = await new FoodRefundService(db).requestRefund(approval);
    assert.equal(result.requested, false);
    assert.equal(result.reason, 'ORDER_NOT_ELIGIBLE_FOR_AUTOMATED_REFUND');
  }
});

test('paid UNRESOLVED preparation failure is refundable only after the customer explicitly requests cancellation', async () => {
  const base = {
    status: 'PAID', payment_status: 'PAID', payment_split_state: 'VERIFIED',
    prep_status: 'UNRESOLVED', customer_cancel_requested_at: Date.now(),
    courier_booking_state: 'NOT_STARTED', courier_booking_id: null, has_recovery_exposure: 0
  };
  const { db, getRefund } = makeDb(base);
  const service = new FoodRefundService(db);
  const requested = await service.requestRefund(approval);
  assert.equal(requested.requested, true);
  assert.equal(getRefund().amount_cents, 12500);
  const reviewed = await service.claimApprovedRefund({
    orderId: approval.orderId, reviewedBy: 'finance-admin-b'
  });
  assert.equal(reviewed.claimed, true);

  for (const overrides of [
    { customer_cancel_requested_at: null },
    { prep_status: 'READY' },
    { courier_booking_state: 'BOOKED', courier_booking_id: 'picup-booking-123' },
    { has_recovery_exposure: 1 }
  ]) {
    const rejected = await new FoodRefundService(makeDb({ ...base, ...overrides }).db)
      .requestRefund(approval);
    assert.equal(rejected.requested, false);
    assert.equal(rejected.reason, 'ORDER_NOT_ELIGIBLE_FOR_AUTOMATED_REFUND');
  }
});

test('verified delivery failure after courier booking can enter the same two-person refund review', async () => {
  const { db, getRefund } = makeDb({
    status: 'DELIVERY_FAILED',
    delivery_status: 'FAILED',
    courier_booking_state: 'BOOKED',
    courier_booking_id: 'picup-booking-123'
  });
  const service = new FoodRefundService(db);
  const requested = await service.requestRefund(approval);
  assert.equal(requested.requested, true);
  assert.equal(getRefund().status, 'AWAITING_REVIEW');
  const reviewed = await service.claimApprovedRefund({
    orderId: approval.orderId, reviewedBy: 'finance-admin-b'
  });
  assert.equal(reviewed.claimed, true);
  assert.equal(getRefund().status, 'PROCESSING');
});

test('one order can be reviewed for only one refund execution', async () => {
  const { db } = makeDb();
  const service = new FoodRefundService(db);
  const first = await requestAndReview(service);
  const second = await service.claimApprovedRefund({
    orderId: approval.orderId, reviewedBy: 'finance-admin-b'
  });
  assert.equal(first.claimed, true);
  assert.equal(second.claimed, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.refund.refund_reference, first.refund.refund_reference);
});

test('refund submission stores provider ID and only accepts the reserved reference', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500, currency: 'ZAR', refundId: 98765, refundReference: 'wrong-reference'
  }), false);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'wrong-payment-reference', amountCents: 12500,
    currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  }), false);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12501,
    currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  }), false);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500,
    currency: 'USD', refundId: 98765, refundReference: getRefund().refund_reference
  }), false);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500,
    currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  }), true);
  assert.equal(getRefund().status, 'PENDING');
  assert.equal(getRefund().paystack_refund_id, 98765);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500, currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  }), false);
});

test('refund webhook may arrive before Paystack submission acknowledgement without losing final status', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  const event = await service.applyWebhook({
    event: 'refund.processed', transactionReference: 'food-payment-123',
    refundReference: getRefund().refund_reference, refundId: 98765,
    amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(event.updated, true);
  assert.equal(getRefund().status, 'PROCESSED');
  assert.equal(getRefund().paystack_refund_id, 98765);
  const acknowledged = await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500, currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  });
  assert.equal(acknowledged, false); // Webhook already stored the provider ID.
  assert.equal(getRefund().status, 'PROCESSED');
  assert.equal(getRefund().paystack_refund_id, 98765);
});

test('out-of-order refund webhooks cannot move the refund status backwards', async () => {
  const { db, getRefund, getWebhookBindings } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500, currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  });

  const processing = await service.applyWebhook({
    event: 'refund.processing', transactionReference: 'food-payment-123',
    refundReference: getRefund().refund_reference, refundId: 98765,
    amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(processing.updated, true);
  assert.equal(getRefund().status, 'PROCESSING');

  const latePending = await service.applyWebhook({
    event: 'refund.pending', transactionReference: 'food-payment-123',
    refundReference: getRefund().refund_reference, refundId: 98765,
    amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(latePending.updated, false);
  assert.equal(getRefund().status, 'PROCESSING');
  const pendingUpdate = getWebhookBindings().find(entry => entry.args[0] === 'PENDING');
  assert.ok(pendingUpdate, 'pending webhook update must reach the database guard');
  assert.equal(pendingUpdate.args.slice(8, -2).includes('PROCESSING'), false,
    'pending webhook SQL must not permit a PROCESSING refund to regress');

  const processed = await service.applyWebhook({
    event: 'refund.processed', transactionReference: 'food-payment-123',
    refundReference: getRefund().refund_reference, refundId: 98765,
    amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(processed.updated, true);
  assert.equal(getRefund().status, 'PROCESSED');

  const lateProcessing = await service.applyWebhook({
    event: 'refund.processing', transactionReference: 'food-payment-123',
    refundReference: getRefund().refund_reference, refundId: 98765,
    amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(lateProcessing.updated, false);
  assert.equal(getRefund().status, 'PROCESSED');
});

test('refund webhooks and reconciliation cannot replace a different provider refund ID', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500, currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  });

  const conflictingWebhook = await service.applyWebhook({
    event: 'refund.processed', transactionReference: 'food-payment-123',
    refundReference: getRefund().refund_reference, refundId: 98766,
    amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(conflictingWebhook.updated, false);
  assert.equal(getRefund().paystack_refund_id, 98765);

  const conflictingReconciliation = await service.reconcileSubmission(approval.orderId, {
    refundId: 98766, refundReference: getRefund().refund_reference,
    transactionReference: 'food-payment-123',
    amountCents: 12500, currency: 'ZAR', status: 'processing'
  });
  assert.equal(conflictingReconciliation.updated, false);
  assert.equal(conflictingReconciliation.reason, 'PROVIDER_REFUND_ID_CONFLICT');
  assert.equal(getRefund().paystack_refund_id, 98765);
});

test('refund webhooks require the exact unique refund reference after pending', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  await service.finishSubmission(approval.orderId, {
    status: 'pending', transactionReference: 'food-payment-123', amountCents: 12500, currency: 'ZAR', refundId: 98765, refundReference: getRefund().refund_reference
  });
  const wrong = await service.applyWebhook({
    event: 'refund.processed', transactionReference: 'food-payment-123',
    refundReference: 'some-other-refund', amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(wrong.updated, false);
  const right = await service.applyWebhook({
    event: 'refund.processed', transactionReference: 'food-payment-123',
    refundReference: getRefund().refund_reference, amountCents: 12500, currency: 'ZAR'
  });
  assert.equal(right.updated, true);
  assert.equal(getRefund().status, 'PROCESSED');
});

test('read-only reconciliation recovers an uncertain refund without resubmitting it', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  await service.markSubmissionUncertain(approval.orderId);
  const result = await service.reconcileSubmission(approval.orderId, {
    refundId: 98765, refundReference: getRefund().refund_reference,
    transactionReference: 'food-payment-123',
    amountCents: 12500, currency: 'ZAR', status: 'processing'
  });
  assert.equal(result.updated, true);
  assert.equal(getRefund().status, 'PROCESSING');
  assert.equal(getRefund().paystack_refund_id, 98765);
});

test('refund reconciliation rejects a matching refund ID attached to another payment', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  await service.markSubmissionUncertain(approval.orderId);
  const result = await service.reconcileSubmission(approval.orderId, {
    refundId: 98765, refundReference: getRefund().refund_reference,
    transactionReference: 'different-payment-999',
    amountCents: 12500, currency: 'ZAR', status: 'processing'
  });
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'REFUND_TRANSACTION_REFERENCE_MISMATCH');
  assert.equal(getRefund().paystack_refund_id, null);
  assert.equal(getRefund().status, 'UNCERTAIN');
});

test('refund reconciliation cannot revive a failed refund with an older pending status', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  getRefund().status = 'FAILED';
  const result = await service.reconcileSubmission(approval.orderId, {
    refundId: 98765, refundReference: getRefund().refund_reference,
    transactionReference: 'food-payment-123',
    amountCents: 12500, currency: 'ZAR', status: 'pending'
  });
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'REFUND_STATUS_REGRESSION');
  assert.equal(getRefund().status, 'FAILED');
});

test('ambiguous refund submission is quarantined and cannot be claimed again', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await requestAndReview(service);
  assert.equal(await service.markSubmissionUncertain(approval.orderId), true);
  assert.equal(getRefund().status, 'UNCERTAIN');
  const again = await service.claimApprovedRefund({
    orderId: approval.orderId, reviewedBy: 'finance-admin-b'
  });
  assert.equal(again.claimed, false);
  assert.equal(again.duplicate, true);
});

test('Paystack refund sends the exact stable reference and verifies the acknowledgement', async () => {
  const originalFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = { url, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({
      status: true,
      data: {
        transaction: { reference: 'food-payment-123' },
        amount: 12500, currency: 'ZAR', id: 98765,
        reference: 'MFR_food-order-123', status: 'pending'
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await new PaystackPaymentGateway('sk_live_test_key').processRefund({
      transactionReference: 'food-payment-123', refundReference: 'MFR_food-order-123',
      amountCents: 12500, customerNote: 'Refund for unfulfilled order.',
      merchantNote: 'Approved and reviewed by two operators.'
    });
    assert.equal(sent.url, 'https://api.paystack.co/refund');
    assert.equal(sent.body.reference, 'MFR_food-order-123');
    assert.equal(sent.body.amount, 12500);
    assert.equal(result.success, true);
    assert.equal(result.status, 'pending');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Paystack refund rejects a mismatched transaction or refund reference', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({
    status: true,
    data: {
      transaction: { reference: 'another-payment-123' },
      amount: 12500, currency: 'ZAR', id: 98765,
      reference: 'MFR_wrong-order', status: 'pending'
    }
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  try {
    await assert.rejects(() => new PaystackPaymentGateway('sk_live_test_key').processRefund({
      transactionReference: 'food-payment-123', refundReference: 'MFR_food-order-123',
      amountCents: 12500, customerNote: 'Refund for unfulfilled order.',
      merchantNote: 'Approved and reviewed by two operators.'
    }), /verifiable refund acknowledgement/i);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Paystack refund reconciliation is read-only and matches the unique reference', async () => {
  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = async url => {
    requestedUrl = String(url);
    return new Response(JSON.stringify({
      status: true,
      data: [{
        id: 98765, reference: 'MFR_food-order-123', amount: 12500,
        transaction: { reference: 'food-payment-123' },
        currency: 'ZAR', status: 'processed'
      }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await new PaystackPaymentGateway('sk_live_test_key')
      .getRefundByReference('MFR_food-order-123');
    assert.equal(requestedUrl, 'https://api.paystack.co/refund?reference=MFR_food-order-123');
    assert.equal(result.found, true);
    assert.equal(result.status, 'processed');
    assert.equal(result.refundId, 98765);
    assert.equal(result.transactionReference, 'food-payment-123');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('refund request and execution claims re-check order eligibility atomically in SQL', async () => {
  const base = makeDb();
  const statements = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return base.db.prepare(sql);
    }
  };
  const service = new FoodRefundService(db);
  const requested = await service.requestRefund(approval);
  assert.equal(requested.requested, true);
  const claimed = await service.claimApprovedRefund({
    orderId: approval.orderId, reviewedBy: 'finance-admin-b'
  });
  assert.equal(claimed.claimed, true);
  const insert = statements.find(sql => sql.includes('INSERT OR IGNORE INTO food_refunds'));
  const claim = statements.find(sql => sql.includes("SET status='PROCESSING', reviewed_by"));
  assert.match(insert, /SELECT[\s\S]*WHERE EXISTS\s*\([\s\S]*payment_split_state='VERIFIED'[\s\S]*status='DELIVERY_FAILED'[\s\S]*delivery_status='FAILED'[\s\S]*courier_booking_id IS NOT NULL/);
  assert.match(insert, /status IN \('PAID','DELIVERY_FAILED'\) AND payment_status='PAID'/);
  assert.match(claim, /o\.status IN \('PAID','DELIVERY_FAILED'\) AND o\.payment_status='PAID'/);
  assert.match(claim, /AND EXISTS\s*\([\s\S]*payment_split_state='VERIFIED'[\s\S]*status='DELIVERY_FAILED'[\s\S]*delivery_status='FAILED'[\s\S]*courier_booking_id IS NOT NULL/);
  assert.match(insert, /status='PAID'[\s\S]*courier_booking_state='REJECTED'[\s\S]*courier_booking_id IS NULL/);
  assert.match(claim, /o\.status='PAID'[\s\S]*o\.courier_booking_state='REJECTED'[\s\S]*o\.courier_booking_id IS NULL/);
  assert.match(claim, /o\.payment_reference=food_refunds\.payment_reference/);
  assert.ok(insert.indexOf("prep_status='UNRESOLVED'") < insert.indexOf('customer_cancel_requested_at IS NOT NULL'));
  assert.ok(insert.includes("courier_booking_state='NOT_STARTED'"));
  assert.ok(claim.indexOf("o.prep_status='UNRESOLVED'") < claim.indexOf('o.customer_cancel_requested_at IS NOT NULL'));
  assert.ok(claim.includes("o.courier_booking_state='NOT_STARTED'"));
  assert.ok(insert.includes('NOT EXISTS') && insert.includes('restaurant_food_delivery_recovery_quotes'));
  assert.ok(claim.includes('NOT EXISTS') && claim.includes('restaurant_food_delivery_recovery_quotes'));
  assert.match(claim, /o\.customer_total_cents=food_refunds\.amount_cents/);
});
