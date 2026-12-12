const REFUND_STATUSES = new Set(['PENDING','PROCESSING','NEEDS_ATTENTION','FAILED','PROCESSED']);
const clean = value => String(value ?? '').trim();

async function makeRefundReference(orderId) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') {
    throw new Error('Secure refund-reference generation is unavailable.');
  }
  const bytes = new TextEncoder().encode(String(orderId));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return 'MFR_' + hex.slice(0, 56);
}

export class FoodRefundService {
  constructor(db) { this.db = db; }

  async requestRefund({ orderId, approvedBy, reason, splitRecoveryReference }) {
    const id = clean(orderId);
    const approver = clean(approvedBy);
    const note = clean(reason);
    const recovery = clean(splitRecoveryReference);
    if (!this.db || !/^[A-Za-z0-9._:-]{8,100}$/.test(id) ||
        approver.length < 2 || note.length < 10 || note.length > 500 ||
        recovery.length < 6 || recovery.length > 128) {
      return { requested: false, reason: 'INVALID_APPROVAL_OR_RECOVERY_EVIDENCE' };
    }
    const order = await this.db.prepare(`SELECT o.*,
      EXISTS (SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
        WHERE r.order_id=o.order_id AND (
          r.payment_state IN ('PENDING','VERIFIED','UNCERTAIN') OR
          r.offer_state IN ('APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED','BOOKING_PROCESSING','BOOKED','UNCERTAIN','REJECTED')
        )) AS has_recovery_exposure
      FROM restaurant_orders o WHERE o.order_id=? LIMIT 1`)
      .bind(id).first();
    if (!order) return { requested: false, reason: 'ORDER_NOT_FOUND' };
    if (!this.isEligibleOrder(order)) {
      return { requested: false, reason: 'ORDER_NOT_ELIGIBLE_FOR_AUTOMATED_REFUND' };
    }
    let refundReference;
    try {
      refundReference = await makeRefundReference(id);
    } catch {
      return { requested: false, reason: 'SECURE_REFUND_REFERENCE_UNAVAILABLE' };
    }
    if (!/^MFR_[a-f0-9]{56}$/.test(refundReference)) {
      return { requested: false, reason: 'INVALID_REFUND_REFERENCE' };
    }
    const now = Date.now();
    const refundWindowStartAt = (() => {
      const date = new Date(now);
      date.setFullYear(date.getFullYear() - 1);
      return date.getTime();
    })();
    // Re-check eligibility inside the INSERT statement. The earlier read is
    // only for preparing the approval; it must not authorize a stale order.
    const inserted = await this.db.prepare(`INSERT OR IGNORE INTO food_refunds
      (order_id, payment_reference, refund_reference, amount_cents, currency, status,
       approved_by, approval_reason, split_recovery_reference, created_at, updated_at)
      SELECT ?, ?, ?, ?, 'ZAR', 'AWAITING_REVIEW', ?, ?, ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM restaurant_orders
        WHERE order_id=? AND status IN ('PAID','DELIVERY_FAILED') AND payment_status='PAID'
          AND payment_split_state='VERIFIED'
          AND (
            (status='PAID' AND courier_booking_state='REJECTED' AND courier_booking_id IS NULL)
            OR (status='DELIVERY_FAILED' AND delivery_status='FAILED'
              AND courier_booking_state='BOOKED' AND courier_booking_id IS NOT NULL)
            OR (status='PAID' AND prep_status='UNRESOLVED'
              AND customer_cancel_requested_at IS NOT NULL
              AND courier_booking_state='NOT_STARTED' AND courier_booking_id IS NULL)
          )
          AND NOT EXISTS (
            SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
            WHERE r.order_id=restaurant_orders.order_id AND (
              r.payment_state IN ('PENDING','VERIFIED','UNCERTAIN') OR
              r.offer_state IN ('APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED','BOOKING_PROCESSING','BOOKED','UNCERTAIN','REJECTED')
            )
          )
          AND payment_reference=? AND customer_total_cents=? AND paid_at>=? AND paid_at<=?
      )`)
      .bind(id, String(order.payment_reference), refundReference, Number(order.customer_total_cents),
        approver, note, recovery, now, now, id, String(order.payment_reference),
        Number(order.customer_total_cents), refundWindowStartAt, now + 60 * 1000).run();
    const saved = await this.db.prepare('SELECT * FROM food_refunds WHERE order_id=? LIMIT 1')
      .bind(id).first();
    if (!saved) return { requested: false, reason: 'REFUND_LEDGER_WRITE_FAILED' };
    if (Number(inserted?.meta?.changes || 0) !== 1) {
      return { requested: false, duplicate: true, refund: saved };
    }
    return { requested: true, refund: saved };
  }

  isEligibleOrder(order) {
    const paidAt = Number(order?.paid_at);
    const refundWindowStart = new Date();
    refundWindowStart.setFullYear(refundWindowStart.getFullYear() - 1);
    const failedBeforeBooking = order?.status === 'PAID' &&
      order?.courier_booking_state === 'REJECTED' && !order?.courier_booking_id;
    const failedDuringDelivery = order?.status === 'DELIVERY_FAILED' &&
      order?.delivery_status === 'FAILED' && order?.courier_booking_state === 'BOOKED' &&
      !!clean(order?.courier_booking_id);
    const unresolvedPreparationCancelledByCustomer = order?.status === 'PAID' &&
      order?.prep_status === 'UNRESOLVED' && Number(order?.customer_cancel_requested_at) > 0 &&
      order?.courier_booking_state === 'NOT_STARTED' && !clean(order?.courier_booking_id);
    return !Number(order?.has_recovery_exposure || 0) &&
      order?.payment_status === 'PAID' && order?.payment_split_state === 'VERIFIED' &&
      !!clean(order?.payment_reference) && (failedBeforeBooking || failedDuringDelivery || unresolvedPreparationCancelledByCustomer) &&
      Number.isSafeInteger(paidAt) &&
      paidAt >= refundWindowStart.getTime() && paidAt <= Date.now() + 60 * 1000 &&
      Number.isSafeInteger(Number(order?.customer_total_cents)) && Number(order.customer_total_cents) > 0;
  }

  async claimApprovedRefund({ orderId, reviewedBy }) {
    const id = clean(orderId);
    const reviewer = clean(reviewedBy);
    if (!this.db || !/^[A-Za-z0-9._:-]{8,100}$/.test(id) || reviewer.length < 2) {
      return { claimed: false, reason: 'INVALID_REVIEWER_OR_ORDER_ID' };
    }
    const row = await this.getRefundByOrder(id);
    if (!row) return { claimed: false, reason: 'REFUND_REQUEST_NOT_FOUND' };
    if (row.status !== 'AWAITING_REVIEW') {
      return { claimed: false, duplicate: true, refund: row, reason: 'REFUND_NOT_AWAITING_REVIEW' };
    }
    if (String(row.approved_by).toLowerCase() === reviewer.toLowerCase()) {
      return { claimed: false, reason: 'REVIEWER_MUST_DIFFER_FROM_APPROVER' };
    }
    const order = await this.db.prepare(`SELECT o.*,
      EXISTS (SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
        WHERE r.order_id=o.order_id AND (
          r.payment_state IN ('PENDING','VERIFIED','UNCERTAIN') OR
          r.offer_state IN ('APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED','BOOKING_PROCESSING','BOOKED','UNCERTAIN','REJECTED')
        )) AS has_recovery_exposure
      FROM restaurant_orders o WHERE o.order_id=? LIMIT 1`)
      .bind(id).first();
    if (!order || !this.isEligibleOrder(order) ||
        String(order.payment_reference) !== String(row.payment_reference) ||
        Number(order.customer_total_cents) !== Number(row.amount_cents)) {
      return { claimed: false, reason: 'ORDER_NOT_ELIGIBLE_FOR_AUTOMATED_REFUND' };
    }
    const claimTime = Date.now();
    const refundWindowStartAt = (() => {
      const date = new Date(claimTime);
      date.setFullYear(date.getFullYear() - 1);
      return date.getTime();
    })();
    // Eligibility is checked again atomically at the moment the one-shot
    // execution claim is acquired, not just in the preceding SELECT.
    const result = await this.db.prepare(`UPDATE food_refunds
      SET status='PROCESSING', reviewed_by=?, updated_at=?
      WHERE order_id=? AND status='AWAITING_REVIEW' AND lower(approved_by)<>lower(?)
        AND EXISTS (
          SELECT 1 FROM restaurant_orders o
          WHERE o.order_id=food_refunds.order_id
            AND o.status IN ('PAID','DELIVERY_FAILED') AND o.payment_status='PAID'
            AND o.payment_split_state='VERIFIED'
            AND (
              (o.status='PAID' AND o.courier_booking_state='REJECTED' AND o.courier_booking_id IS NULL)
              OR (o.status='DELIVERY_FAILED' AND o.delivery_status='FAILED'
                AND o.courier_booking_state='BOOKED' AND o.courier_booking_id IS NOT NULL)
              OR (o.status='PAID' AND o.prep_status='UNRESOLVED'
                AND o.customer_cancel_requested_at IS NOT NULL
                AND o.courier_booking_state='NOT_STARTED' AND o.courier_booking_id IS NULL)
            )
            AND NOT EXISTS (
              SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
              WHERE r.order_id=o.order_id AND (
                r.payment_state IN ('PENDING','VERIFIED','UNCERTAIN') OR
                r.offer_state IN ('APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED','BOOKING_PROCESSING','BOOKED','UNCERTAIN','REJECTED')
              )
            )
            AND o.payment_reference=food_refunds.payment_reference
            AND o.customer_total_cents=food_refunds.amount_cents
            AND o.paid_at>=? AND o.paid_at<=?
        )`)
      .bind(reviewer, claimTime, id, reviewer, refundWindowStartAt, claimTime + 60 * 1000).run();
    if (Number(result?.meta?.changes || 0) !== 1) {
      return { claimed: false, duplicate: true, reason: 'REFUND_REVIEW_ALREADY_CLAIMED' };
    }
    const saved = await this.getRefundByOrder(id);
    return {
      claimed: true,
      refund: saved,
      transactionReference: String(order.payment_reference),
      amountCents: Number(order.customer_total_cents)
    };
  }

  async finishSubmission(orderId, provider) {
    const status = String(provider?.status || '').toUpperCase().replace('-', '_');
    const amountCents = Number(provider?.amountCents);
    const transactionReference = clean(provider?.transactionReference);
    if (!this.db || !REFUND_STATUSES.has(status) ||
        !Number.isSafeInteger(Number(provider?.refundId)) || Number(provider.refundId) <= 0 ||
        !clean(provider?.refundReference) ||
        !Number.isSafeInteger(amountCents) || amountCents <= 0 ||
        String(provider?.currency || '').toUpperCase() !== 'ZAR' ||
        !transactionReference) return false;
    const result = await this.db.prepare(`UPDATE food_refunds
      SET status=CASE WHEN status IN ('PROCESSING','UNCERTAIN') THEN ? ELSE status END,
          paystack_refund_id=?, paystack_refund_reference=?, provider_updated_at=?,
          error_code=NULL, updated_at=?
      WHERE order_id=? AND refund_reference=? AND amount_cents=? AND payment_reference=?
        AND paystack_refund_id IS NULL
        AND status IN ('PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION','FAILED','PROCESSED')`)
      .bind(status, Number(provider.refundId), clean(provider.refundReference), Date.now(),
        Date.now(), clean(orderId), clean(provider.refundReference), amountCents,
        transactionReference).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async getRefundByOrder(orderId) {
    if (!this.db || !clean(orderId)) return null;
    return this.db.prepare('SELECT * FROM food_refunds WHERE order_id=? LIMIT 1')
      .bind(clean(orderId)).first();
  }

  async reconcileSubmission(orderId, provider) {
    const status = String(provider?.status || '').toUpperCase().replace('-', '_');
    if (!this.db || !REFUND_STATUSES.has(status) ||
        !Number.isSafeInteger(Number(provider?.refundId)) || Number(provider.refundId) <= 0 ||
        !clean(provider?.refundReference) ||
        !Number.isSafeInteger(Number(provider?.amountCents)) || Number(provider.amountCents) <= 0 ||
        String(provider?.currency || '').toUpperCase() !== 'ZAR') {
      return { updated: false, reason: 'INVALID_PROVIDER_REFUND_RECORD' };
    }
    const row = await this.getRefundByOrder(orderId);
    if (!row) return { updated: false, reason: 'REFUND_NOT_FOUND' };
    if (String(row.refund_reference) !== clean(provider.refundReference) ||
        Number(row.amount_cents) !== Number(provider.amountCents) ||
        String(row.currency).toUpperCase() !== 'ZAR') {
      return { updated: false, reason: 'REFUND_RECORD_MISMATCH' };
    }
    if (clean(provider.transactionReference) !== String(row.payment_reference)) {
      return { updated: false, reason: 'REFUND_TRANSACTION_REFERENCE_MISMATCH' };
    }
    if (row.paystack_refund_id != null && Number(row.paystack_refund_id) !== Number(provider.refundId)) {
      return { updated: false, reason: 'PROVIDER_REFUND_ID_CONFLICT' };
    }
    const allowedCurrentStatuses = {
      PROCESSING: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION'],
      UNCERTAIN: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION'],
      PENDING: ['UNCERTAIN', 'PENDING'],
      NEEDS_ATTENTION: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION'],
      FAILED: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION', 'FAILED'],
      PROCESSED: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION']
    }[status] || [];
    if (!allowedCurrentStatuses.includes(String(row.status))) {
      return { updated: false, duplicate: row.status === status,
        reason: row.status === 'PROCESSED' ? 'ALREADY_PROCESSED' : 'REFUND_STATUS_REGRESSION' };
    }
    const statusPlaceholders = allowedCurrentStatuses.map(() => '?').join(',');
    const result = await this.db.prepare(`UPDATE food_refunds
      SET status=?, paystack_refund_id=?, paystack_refund_reference=?, provider_updated_at=?,
          error_code=NULL, updated_at=?
      WHERE order_id=? AND refund_reference=? AND amount_cents=? AND payment_reference=? AND status IN (${statusPlaceholders})
        AND (paystack_refund_id IS NULL OR paystack_refund_id=?)`)
      .bind(status, Number(provider.refundId), clean(provider.refundReference), Date.now(),
        Date.now(), clean(orderId), clean(provider.refundReference), Number(provider.amountCents),
        String(row.payment_reference), ...allowedCurrentStatuses, Number(provider.refundId)).run();
    return { updated: Number(result?.meta?.changes || 0) === 1,
      reason: Number(result?.meta?.changes || 0) === 1 ? 'RECONCILED' : 'NO_STATE_CHANGE' };
  }

  async markSubmissionUncertain(orderId, reason = 'PAYSTACK_REFUND_SUBMISSION_OUTCOME_UNKNOWN') {
    if (!this.db || !clean(orderId)) return false;
    const result = await this.db.prepare(`UPDATE food_refunds
      SET status='UNCERTAIN', error_code=?, updated_at=?
      WHERE order_id=? AND status='PROCESSING' AND paystack_refund_id IS NULL`)
      .bind(clean(reason).slice(0, 120), Date.now(), clean(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async applyWebhook({ event, transactionReference, refundReference, refundId, amountCents, currency }) {
    const states = {
      'refund.pending': 'PENDING',
      'refund.processing': 'PROCESSING',
      'refund.needs-attention': 'NEEDS_ATTENTION',
      'refund.failed': 'FAILED',
      'refund.processed': 'PROCESSED'
    };
    const status = states[String(event || '')];
    const allowedCurrentStatuses = {
      // A late pending event must never move an already-processing refund backwards.
      PENDING: ['UNCERTAIN', 'PENDING'],
      PROCESSING: ['PROCESSING', 'UNCERTAIN', 'PENDING'],
      NEEDS_ATTENTION: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION'],
      FAILED: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION'],
      PROCESSED: ['PROCESSING', 'UNCERTAIN', 'PENDING', 'NEEDS_ATTENTION']
    }[status] || [];
    if (!this.db || !status || !allowedCurrentStatuses.length || !clean(transactionReference) ||
        !Number.isSafeInteger(Number(amountCents)) || Number(amountCents) <= 0 ||
        String(currency || '').toUpperCase() !== 'ZAR') {
      return { updated: false, reason: 'INVALID_REFUND_EVENT' };
    }
    const suppliedRefundReference = clean(refundReference);
    // Paystack's refund.pending webhook may omit refund_reference. Ignore it:
    // the synchronous create-refund response already records PENDING, while
    // later lifecycle events must match our unique reference exactly.
    if (!suppliedRefundReference) {
      return { updated: false, reason: 'REFUND_REFERENCE_REQUIRED' };
    }
    const providerId = Number.isSafeInteger(Number(refundId)) && Number(refundId) > 0
      ? Number(refundId) : null;
    const statusPlaceholders = allowedCurrentStatuses.map(() => '?').join(',');
    const result = await this.db.prepare(`UPDATE food_refunds
      SET status=?, paystack_refund_id=COALESCE(?, paystack_refund_id),
          paystack_refund_reference=COALESCE(NULLIF(?, ''), paystack_refund_reference),
          provider_updated_at=?, updated_at=?
      WHERE payment_reference=? AND amount_cents=? AND currency='ZAR'
        AND refund_reference=?
        AND status IN (${statusPlaceholders})
        AND (paystack_refund_id IS NULL OR ? IS NULL OR paystack_refund_id=?)`)
      .bind(status, providerId, suppliedRefundReference, Date.now(), Date.now(),
        clean(transactionReference), Number(amountCents), suppliedRefundReference,
        ...allowedCurrentStatuses, providerId, providerId).run();
    return { updated: Number(result?.meta?.changes || 0) === 1,
      reason: Number(result?.meta?.changes || 0) === 1 ? 'UPDATED' : 'NO_MATCH_OR_ALREADY_FINAL' };
  }
}
