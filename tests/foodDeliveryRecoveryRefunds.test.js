import test from 'node:test';
import assert from 'node:assert/strict';
import { FoodDeliveryRecoveryRefundService } from '../src/commerce/foodDeliveryRecoveryRefunds.js';

function makeDb(offerOverrides = {}) {
  const offer = {
    approval_id: 'recovery-approval-123', order_id: 'food-order-123',
    payment_reference: 'delivery-payment-456', payment_state: 'VERIFIED',
    paid_at: Date.now(), customer_total_cents: 2400, offer_state: 'REJECTED',
    order_status: 'PAID', delivery_status: null, payment_status: 'PAID',
    payment_split_state: 'VERIFIED', courier_booking_state: 'REJECTED',
    courier_booking_id: null, order_courier_booking_id: null, ...offerOverrides
  };
  let row = null;
  const statements = [];
  const bindings = [];
  const db = {
    prepare(sql) {
      statements.push(sql);
      return { bind(...args) {
        bindings.push({ sql, args });
        return {
          first: async () => sql.includes('restaurant_food_delivery_recovery_quotes') ? offer : row,
          run: async () => {
            if (sql.includes('INSERT OR IGNORE INTO food_delivery_recovery_refunds')) {
              if (row) return { meta: { changes: 0 } };
              row = {
                approval_id: args[0], order_id: args[1], payment_reference: args[2],
                refund_reference: args[3], amount_cents: args[4], currency: 'ZAR',
                status: 'AWAITING_REVIEW', approved_by: args[5], reviewed_by: null,
                approval_reason: args[6], evidence_reference: args[7],
                created_at: args[8], updated_at: args[9], paystack_refund_id: null
              };
              return { meta: { changes: 1 } };
            }
            if (sql.includes("SET status='PROCESSING'")) {
              if (!row || row.status !== 'AWAITING_REVIEW' ||
                  row.approved_by.toLowerCase() === String(args[0]).toLowerCase()) return { meta: { changes: 0 } };
              row.status='PROCESSING'; row.reviewed_by=args[0];
              return { meta: { changes: 1 } };
            }
            if (sql.includes("SET status='UNCERTAIN'")) {
              if (!row || row.status !== 'PROCESSING') return { meta: { changes: 0 } };
              row.status='UNCERTAIN'; return { meta: { changes: 1 } };
            }
            if (sql.includes('SET status=CASE')) {
              if (!row || row.payment_reference !== args[8] || row.amount_cents !== args[7] ||
                  row.refund_reference !== args[6]) return { meta: { changes: 0 } };
              row.status=args[0]; row.paystack_refund_id=args[1];
              row.paystack_refund_reference=args[2];
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
        };
      }};
    }
  };
  return { db, getRow: () => row, getStatements: () => statements, getBindings: () => bindings };
}

const request = {
  approvalId: 'recovery-approval-123', approvedBy: 'support-admin-a',
  reason: 'Replacement courier failed and delivery charge must be refunded.',
  evidenceReference: 'picup-case-reference-123'
};

test('replacement delivery refund uses its own verified payment and exact delivery amount', async () => {
  const {db,getRow,getBindings}=makeDb();
  const service=new FoodDeliveryRecoveryRefundService(db);
  const result=await service.requestRefund(request);
  assert.equal(result.requested,true);
  assert.equal(getRow().payment_reference,'delivery-payment-456');
  assert.equal(getRow().amount_cents,2400);
  assert.match(getRow().refund_reference,/^MFRD_[a-f0-9]{56}$/);
  const insert = getBindings().find(item => item.sql.includes('INSERT OR IGNORE INTO food_delivery_recovery_refunds'));
  assert.match(insert.sql,/r\.paid_at>=\? AND r\.paid_at<=\?/);
  assert.equal((insert.sql.match(/\?/g) || []).length, insert.args.length);
  assert.equal(insert.args.at(-2) <= Date.now(), true);
  const claimResult = await service.claimApprovedRefund({ approvalId: request.approvalId, reviewedBy: 'finance-admin-b' });
  assert.equal(claimResult.claimed, true);
  const claim = getBindings().find(item => item.sql.includes("SET status='PROCESSING'"));
  assert.match(claim.sql,/r\.paid_at>=\? AND r\.paid_at<=\?/);
  assert.equal((claim.sql.match(/\?/g) || []).length, claim.args.length);
});

test('replacement delivery refund is blocked outside Paystack one-year window', async () => {
  for (const paid_at of [Date.now() - 366 * 24 * 60 * 60 * 1000, Date.now() + 5 * 60 * 1000]) {
    const {db}=makeDb({paid_at});
    const result=await new FoodDeliveryRecoveryRefundService(db).requestRefund(request);
    assert.equal(result.requested,false);
    assert.equal(result.reason,'DELIVERY_PAYMENT_NOT_ELIGIBLE_FOR_REFUND');
  }
});

test('replacement delivery refund is rejected while payment is not verified', async () => {
  const {db}=makeDb({payment_state:'PENDING'});
  const result=await new FoodDeliveryRecoveryRefundService(db).requestRefund(request);
  assert.equal(result.requested,false);
  assert.equal(result.reason,'DELIVERY_PAYMENT_NOT_ELIGIBLE_FOR_REFUND');
});

test('rejected recovery refund is blocked if the original order is no longer safely refundable', async () => {
  for (const overrides of [
    { order_status: 'CANCELLED' },
    { courier_booking_state: 'BOOKED', courier_booking_id: 'unexpected-booking' },
    { payment_status: 'PENDING' },
    { payment_split_state: 'MISMATCH' }
  ]) {
    const {db}=makeDb(overrides);
    const result=await new FoodDeliveryRecoveryRefundService(db).requestRefund(request);
    assert.equal(result.requested,false);
    assert.equal(result.reason,'DELIVERY_PAYMENT_NOT_ELIGIBLE_FOR_REFUND');
  }
});

test('paid recovery charge with a verified quote that expires before booking can enter two-person refund review', async () => {
  const {db,getStatements}=makeDb({
    offer_state:'UNCERTAIN', order_status:'PAID',
    courier_booking_state:'UNCERTAIN',
    courier_booking_error:'RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED',
    payment_initialization_error:'RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED',
    courier_booking_id:null, order_courier_booking_id:null
  });
  const service=new FoodDeliveryRecoveryRefundService(db);
  const requested=await service.requestRefund(request);
  assert.equal(requested.requested,true);
  const claimed=await service.claimApprovedRefund({
    approvalId:request.approvalId, reviewedBy:'finance-admin-b'
  });
  assert.equal(claimed.claimed,true);
  const sql=getStatements();
  const insert=sql.find(statement=>statement.includes('INSERT OR IGNORE INTO food_delivery_recovery_refunds'));
  const claim=sql.find(statement=>statement.includes("SET status='PROCESSING'"));
  assert.match(insert,/RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED/);
  assert.match(claim,/RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED/);
  assert.match(claim,/r\.courier_booking_id IS NULL AND o\.courier_booking_id IS NULL/);
});

test('a verified recovery charge received after quote expiry remains eligible only through the exact no-booking marker', async () => {
  const {db,getStatements}=makeDb({
    offer_state:'UNCERTAIN', order_status:'PAID',
    courier_booking_state:'UNCERTAIN',
    courier_booking_error:'RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY',
    courier_booking_id:null, order_courier_booking_id:null
  });
  const service=new FoodDeliveryRecoveryRefundService(db);
  assert.equal((await service.requestRefund(request)).requested,true);
  assert.equal((await service.claimApprovedRefund({
    approvalId:request.approvalId, reviewedBy:'finance-admin-b'
  })).claimed,true);
  const sql=getStatements();
  assert.match(sql.find(x=>x.includes('INSERT OR IGNORE')),/RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY/);
  assert.match(sql.find(x=>x.includes("SET status='PROCESSING'")),/RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY/);
});

test('replacement delivery refund after a booked failed delivery requires explicit delivery failure', async () => {
  const {db}=makeDb({offer_state:'BOOKED',order_status:'DELIVERY_FAILED',delivery_status:'FAILED',
    courier_booking_state:'BOOKED',courier_booking_id:'replacement-booking-123',
    order_courier_booking_id:'replacement-booking-123'});
  const result=await new FoodDeliveryRecoveryRefundService(db).requestRefund(request);
  assert.equal(result.requested,true);
});

test('booked recovery refund requires the exact failed booking recorded on the parent order', async () => {
  const {db}=makeDb({offer_state:'BOOKED',order_status:'DELIVERY_FAILED',delivery_status:'FAILED',
    courier_booking_state:'BOOKED',courier_booking_id:'recovery-booking-123',
    order_courier_booking_id:'different-booking-456'});
  const result=await new FoodDeliveryRecoveryRefundService(db).requestRefund(request);
  assert.equal(result.requested,false);
  assert.equal(result.reason,'DELIVERY_PAYMENT_NOT_ELIGIBLE_FOR_REFUND');
});


test('replacement delivery refund rechecks exact failed booking and payment leg atomically at request and execution', async () => {
  const {db,getStatements}=makeDb({
    offer_state:'BOOKED', order_status:'DELIVERY_FAILED', delivery_status:'FAILED',
    courier_booking_state:'BOOKED', courier_booking_id:'replacement-booking-123',
    order_courier_booking_id:'replacement-booking-123'
  });
  const service=new FoodDeliveryRecoveryRefundService(db);
  const requested=await service.requestRefund(request);
  assert.equal(requested.requested,true);
  const claimed=await service.claimApprovedRefund({
    approvalId:request.approvalId, reviewedBy:'finance-admin-b'
  });
  assert.equal(claimed.claimed,true);
  const sql=getStatements();
  const insert=sql.find(statement=>statement.includes('INSERT OR IGNORE INTO food_delivery_recovery_refunds'));
  const claim=sql.find(statement=>statement.includes("SET status='PROCESSING'"));
  assert.match(insert,/o\.status='DELIVERY_FAILED'[\s\S]*o\.delivery_status='FAILED'[\s\S]*r\.courier_booking_id=o\.courier_booking_id/);
  assert.match(claim,/o\.status='DELIVERY_FAILED'[\s\S]*o\.delivery_status='FAILED'[\s\S]*r\.courier_booking_id=o\.courier_booking_id/);
  assert.match(claim,/r\.payment_reference=food_delivery_recovery_refunds\.payment_reference/);
  assert.match(claim,/r\.customer_total_cents=food_delivery_recovery_refunds\.amount_cents/);
});

test('replacement delivery refund requires two distinct reviewers and a single execution claim', async () => {
  const {db,getRow}=makeDb();
  const service=new FoodDeliveryRecoveryRefundService(db);
  await service.requestRefund(request);
  const same=await service.claimApprovedRefund({approvalId:request.approvalId,reviewedBy:request.approvedBy});
  assert.equal(same.claimed,false);
  const claim=await service.claimApprovedRefund({approvalId:request.approvalId,reviewedBy:'finance-admin-b'});
  assert.equal(claim.claimed,true);
  assert.equal(claim.transactionReference,'delivery-payment-456');
  assert.equal(claim.amountCents,2400);
  assert.equal(getRow().status,'PROCESSING');
});

test('delivery-only refund submission rejects a mismatched transaction or amount', async () => {
  const {db,getRow}=makeDb();
  const service=new FoodDeliveryRecoveryRefundService(db);
  await service.requestRefund(request);
  await service.claimApprovedRefund({approvalId:request.approvalId,reviewedBy:'finance-admin-b'});
  const provider={status:'pending',refundId:98765,refundReference:getRow().refund_reference,
    transactionReference:'food-payment-not-delivery-payment',amountCents:2400,currency:'ZAR'};
  assert.equal(await service.finishSubmission(request.approvalId,provider),false);
});


test('recovery refund webhook is bound to its exact payment, refund reference, amount and currency', async () => {
  let capturedSql = '', capturedArgs = [];
  const db = {
    prepare(sql) {
      capturedSql = sql;
      return { bind(...args) {
        capturedArgs = args;
        return { run: async () => ({ meta: { changes: 1 } }) };
      }};
    }
  };
  const service = new FoodDeliveryRecoveryRefundService(db);
  const result = await service.applyWebhook({
    event: 'refund.processed',
    transactionReference: 'delivery-payment-456',
    refundReference: 'MFRD_' + 'a'.repeat(56),
    refundId: 98765,
    amountCents: 2400,
    currency: 'ZAR'
  });
  assert.equal(result.updated, true);
  assert.match(capturedSql, /WHERE payment_reference=\? AND amount_cents=\? AND refund_reference=\?/);
  assert.match(capturedSql, /paystack_refund_id IS NULL OR \? IS NULL OR paystack_refund_id=\?/);
  assert.equal(capturedArgs[5], 'delivery-payment-456');
  assert.equal(capturedArgs[6], 2400);
  assert.equal(capturedArgs[7], 'MFRD_' + 'a'.repeat(56));
});

test('late recovery refund pending webhook cannot regress a processed refund', async () => {
  let capturedSql = '';
  let capturedArgs = [];
  const db = {
    prepare(sql) {
      capturedSql = sql;
      return { bind(...args) {
        capturedArgs = args;
        return { run: async () => ({ meta: { changes: 0 } }) };
      }};
    }
  };
  const service = new FoodDeliveryRecoveryRefundService(db);
  const result = await service.applyWebhook({
    event: 'refund.pending',
    transactionReference: 'delivery-payment-456',
    refundReference: 'MFRD_' + 'b'.repeat(56),
    refundId: 98765,
    amountCents: 2400,
    currency: 'ZAR'
  });
  assert.equal(result.updated, false);
  assert.match(capturedSql, /status IN \(\?,\?\)/);
  assert.deepEqual(capturedArgs.slice(-4, -2), ['UNCERTAIN', 'PENDING']);
  assert.equal(capturedArgs.slice(-4, -2).includes('PROCESSED'), false);
});
