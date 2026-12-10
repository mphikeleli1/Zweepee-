import test from 'node:test';
import assert from 'node:assert/strict';
import { FoodRefundService } from '../src/commerce/foodRefunds.js';

function makeDb(orderOverrides = {}) {
  const order = {
    order_id: 'food-order-123',
    payment_status: 'PAID',
    payment_reference: 'food-payment-123',
    customer_total_cents: 12500,
    courier_booking_state: 'REJECTED',
    courier_booking_id: null,
    ...orderOverrides
  };
  let refund = null;
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => {
              if (sql.includes('FROM restaurant_orders')) return order;
              if (sql.includes('FROM food_refunds')) return refund;
              return null;
            },
            run: async () => {
              if (sql.includes('INSERT OR IGNORE INTO food_refunds')) {
                if (refund) return { meta: { changes: 0 } };
                refund = {
                  order_id: args[0], payment_reference: args[1], refund_reference: args[2],
                  amount_cents: args[3], currency: 'ZAR', status: 'PROCESSING',
                  approved_by: args[4], reviewed_by: args[5], approval_reason: args[6],
                  split_recovery_reference: args[7], created_at: args[8], updated_at: args[9],
                  paystack_refund_id: null, paystack_refund_reference: null
                };
                return { meta: { changes: 1 } };
              }
              if (sql.includes('UPDATE food_refunds')) {
                if (!refund) return { meta: { changes: 0 } };
                if (sql.includes("status='PROCESSING' AND paystack_refund_id IS NULL")) {
                  if (refund.status !== 'PROCESSING' || refund.paystack_refund_id) return { meta: { changes: 0 } };
                  refund.status = args[0];
                  refund.paystack_refund_id = args[1];
                  refund.paystack_refund_reference = args[2];
                  return { meta: { changes: 1 } };
                }
                if (sql.includes("status='PROCESSING' AND paystack_refund_id IS NULL")) return { meta: { changes: 0 } };
                if (sql.includes("status='PROCESSING'")) {
                  if (refund.status !== 'PROCESSING' || refund.paystack_refund_id) return { meta: { changes: 0 } };
                  refund.status = 'UNCERTAIN';
                  refund.error_code = args[0];
                  return { meta: { changes: 1 } };
                }
                return { meta: { changes: 0 } };
              }
              return { meta: { changes: 0 } };
            }
          };
        }
      };
    }
  };
  return { db, getRefund: () => refund };
}

const approval = {
  orderId: 'food-order-123',
  approvedBy: 'support-admin-a',
  reviewedBy: 'finance-admin-b',
  reason: 'Restaurant fulfilment failed and customer must receive full refund.',
  splitRecoveryReference: 'merchant-recovery-123'
};

test('refund claim requires two distinct approvers and split-recovery evidence', async () => {
  const { db } = makeDb();
  const service = new FoodRefundService(db);
  assert.equal((await service.claimApprovedRefund({ ...approval, reviewedBy: approval.approvedBy })).reason,
    'INVALID_TWO_PERSON_APPROVAL_OR_RECOVERY_EVIDENCE');
  assert.equal((await service.claimApprovedRefund({ ...approval, splitRecoveryReference: '' })).reason,
    'INVALID_TWO_PERSON_APPROVAL_OR_RECOVERY_EVIDENCE');
});

test('refund claim is allowed only for paid orders with a rejected, unbooked courier', async () => {
  for (const overrides of [
    { payment_status: 'PENDING' },
    { courier_booking_state: 'UNCERTAIN' },
    { courier_booking_id: 'booking-already-exists' }
  ]) {
    const { db } = makeDb(overrides);
    const result = await new FoodRefundService(db).claimApprovedRefund(approval);
    assert.equal(result.claimed, false);
    assert.equal(result.reason, 'ORDER_NOT_ELIGIBLE_FOR_AUTOMATED_REFUND');
  }
});

test('one order can claim only one refund submission', async () => {
  const { db } = makeDb();
  const service = new FoodRefundService(db);
  const first = await service.claimApprovedRefund(approval);
  const second = await service.claimApprovedRefund(approval);
  assert.equal(first.claimed, true);
  assert.equal(second.claimed, false);
  assert.equal(second.duplicate, true);
  assert.equal(second.refund.refund_reference, first.refund.refund_reference);
});

test('refund submission stores provider ID and status once', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await service.claimApprovedRefund(approval);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', refundId: 98765, refundReference: 'paystack-refund-123'
  }), true);
  assert.equal(getRefund().status, 'PENDING');
  assert.equal(getRefund().paystack_refund_id, 98765);
  assert.equal(await service.finishSubmission(approval.orderId, {
    status: 'pending', refundId: 98765, refundReference: 'paystack-refund-123'
  }), false);
});

test('ambiguous refund submission is quarantined and cannot be claimed again', async () => {
  const { db, getRefund } = makeDb();
  const service = new FoodRefundService(db);
  await service.claimApprovedRefund(approval);
  assert.equal(await service.markSubmissionUncertain(approval.orderId), true);
  assert.equal(getRefund().status, 'UNCERTAIN');
  const again = await service.claimApprovedRefund(approval);
  assert.equal(again.claimed, false);
  assert.equal(again.duplicate, true);
});
