const clean = value => String(value ?? '').trim();
const STATUSES = new Set(['PENDING','PROCESSING','NEEDS_ATTENTION','FAILED','PROCESSED']);

async function referenceFor(approvalId) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') throw new Error('Secure reference generation unavailable');
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(approvalId)));
  return 'MFRD_' + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('').slice(0, 56);
}

export class FoodDeliveryRecoveryRefundService {
  constructor(db) { this.db = db; }

  async requestRefund({ approvalId, approvedBy, reason, evidenceReference }) {
    const id = clean(approvalId), approver = clean(approvedBy), note = clean(reason), evidence = clean(evidenceReference);
    if (!this.db || id.length < 8 || id.length > 128 || approver.length < 2 ||
        note.length < 10 || note.length > 500 || evidence.length < 8 || evidence.length > 500 ||
        /[\r\n<>]/.test(evidence)) return { requested: false, reason: 'INVALID_REFUND_REQUEST' };
    const offer = await this.db.prepare(`SELECT r.*, o.status AS order_status, o.delivery_status, o.payment_status,
        o.payment_split_state, o.courier_booking_state, o.courier_booking_error, o.courier_booking_id AS order_courier_booking_id
      FROM restaurant_food_delivery_recovery_quotes r
      JOIN restaurant_orders o ON o.order_id=r.order_id
      WHERE r.approval_id=? LIMIT 1`).bind(id).first();
    if (!offer) return { requested: false, reason: 'RECOVERY_OFFER_NOT_FOUND' };
    const orderPaymentVerified = offer.payment_status === 'PAID' && offer.payment_split_state === 'VERIFIED';
    const rejectedUnbooked = offer.offer_state === 'REJECTED' && offer.order_status === 'PAID' &&
      offer.courier_booking_state === 'REJECTED' && !offer.courier_booking_id;
    const bookedDeliveryFailed = offer.offer_state === 'BOOKED' && offer.order_status === 'DELIVERY_FAILED' &&
      offer.delivery_status === 'FAILED' && offer.courier_booking_state === 'BOOKED' &&
      Boolean(offer.courier_booking_id) && offer.courier_booking_id === offer.order_courier_booking_id;
    // Exact markers are written only when verified recovery money cannot be
    // used to book because the approved courier quote is no longer live.
    const expiredQuoteUnbooked = offer.offer_state === 'UNCERTAIN' &&
      offer.order_status === 'PAID' && offer.courier_booking_state === 'UNCERTAIN' &&
      !offer.courier_booking_id && !offer.order_courier_booking_id &&
      (offer.courier_booking_error === 'RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY' ||
        (offer.courier_booking_error === 'RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED' &&
          offer.payment_initialization_error === 'RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED'));
    const now = Date.now();
    const refundWindowStart = new Date(now);
    refundWindowStart.setFullYear(refundWindowStart.getFullYear() - 1);
    const paidAt = Number(offer.paid_at);
    const eligible = offer.payment_state === 'VERIFIED' && offer.payment_reference && orderPaymentVerified &&
      Number.isSafeInteger(paidAt) && paidAt >= refundWindowStart.getTime() && paidAt <= now + 60 * 1000 &&
      Number.isSafeInteger(Number(offer.customer_total_cents)) && Number(offer.customer_total_cents) > 0 &&
      (rejectedUnbooked || bookedDeliveryFailed || expiredQuoteUnbooked);
    if (!eligible) return { requested: false, reason: 'DELIVERY_PAYMENT_NOT_ELIGIBLE_FOR_REFUND' };
    const refundReference = await referenceFor(id);
    const inserted = await this.db.prepare(`INSERT OR IGNORE INTO food_delivery_recovery_refunds
      (approval_id,order_id,payment_reference,refund_reference,amount_cents,currency,status,
       approved_by,approval_reason,evidence_reference,created_at,updated_at)
      SELECT ?,?,?,?,?, 'ZAR','AWAITING_REVIEW',?,?,?,?,?
      WHERE EXISTS (
        SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
        JOIN restaurant_orders o ON o.order_id=r.order_id
        WHERE r.approval_id=? AND r.payment_state='VERIFIED'
          AND r.payment_reference=? AND r.customer_total_cents=?
          AND o.payment_status='PAID' AND o.payment_split_state='VERIFIED'
          AND ((r.offer_state='REJECTED' AND o.status='PAID'
              AND o.courier_booking_state='REJECTED' AND o.courier_booking_id IS NULL)
            OR (r.offer_state='BOOKED' AND o.status='DELIVERY_FAILED'
              AND o.delivery_status='FAILED' AND o.courier_booking_state='BOOKED'
              AND r.courier_booking_id=o.courier_booking_id AND o.courier_booking_id IS NOT NULL)
            OR (r.offer_state='UNCERTAIN' AND o.status='PAID'
              AND o.courier_booking_state='UNCERTAIN'
              AND ((o.courier_booking_error='RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY')
                OR (o.courier_booking_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED'
                  AND r.payment_initialization_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED'))
              AND r.courier_booking_id IS NULL AND o.courier_booking_id IS NULL))
          AND r.paid_at>=? AND r.paid_at<=?
      )`).bind(id, offer.order_id, offer.payment_reference, refundReference,
        Number(offer.customer_total_cents), approver, note, evidence, now, now,
        id, offer.payment_reference, Number(offer.customer_total_cents),
        refundWindowStart.getTime(), now + 60 * 1000).run();
    const saved = await this.getByApproval(id);
    if (!saved) return { requested: false, reason: 'REFUND_LEDGER_WRITE_FAILED' };
    return { requested: Number(inserted?.meta?.changes || 0) === 1, duplicate: Number(inserted?.meta?.changes || 0) !== 1, refund: saved };
  }

  async getByApproval(approvalId) {
    if (!this.db || !clean(approvalId)) return null;
    return this.db.prepare('SELECT * FROM food_delivery_recovery_refunds WHERE approval_id=? LIMIT 1')
      .bind(clean(approvalId)).first();
  }

  async claimApprovedRefund({ approvalId, reviewedBy }) {
    const id=clean(approvalId), reviewer=clean(reviewedBy);
    if (!this.db || id.length < 8 || reviewer.length < 2) return { claimed:false, reason:'INVALID_REVIEWER_OR_APPROVAL_ID' };
    const row=await this.getByApproval(id);
    if (!row) return { claimed:false, reason:'REFUND_REQUEST_NOT_FOUND' };
    if (row.status !== 'AWAITING_REVIEW') return { claimed:false, duplicate:true, refund:row, reason:'REFUND_NOT_AWAITING_REVIEW' };
    if (row.approved_by.toLowerCase() === reviewer.toLowerCase()) return { claimed:false, reason:'REVIEWER_MUST_DIFFER_FROM_APPROVER' };
    const now=Date.now();
    const result=await this.db.prepare(`UPDATE food_delivery_recovery_refunds
      SET status='PROCESSING',reviewed_by=?,updated_at=?
      WHERE approval_id=? AND status='AWAITING_REVIEW' AND lower(approved_by)<>lower(?)
        AND EXISTS (
          SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
          JOIN restaurant_orders o ON o.order_id=r.order_id
          WHERE r.approval_id=food_delivery_recovery_refunds.approval_id
            AND r.payment_state='VERIFIED'
            AND r.payment_reference=food_delivery_recovery_refunds.payment_reference
            AND r.customer_total_cents=food_delivery_recovery_refunds.amount_cents
            AND r.paid_at>=? AND r.paid_at<=?
            AND o.payment_status='PAID' AND o.payment_split_state='VERIFIED'
            AND ((r.offer_state='REJECTED' AND o.status='PAID'
                AND o.courier_booking_state='REJECTED' AND o.courier_booking_id IS NULL)
              OR (r.offer_state='BOOKED' AND o.status='DELIVERY_FAILED'
                AND o.delivery_status='FAILED' AND o.courier_booking_state='BOOKED'
                AND r.courier_booking_id=o.courier_booking_id AND o.courier_booking_id IS NOT NULL)
              OR (r.offer_state='UNCERTAIN' AND o.status='PAID'
                AND o.courier_booking_state='UNCERTAIN'
                AND ((o.courier_booking_error='RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY')
                  OR (o.courier_booking_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED'
                    AND r.payment_initialization_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED'))
                AND r.courier_booking_id IS NULL AND o.courier_booking_id IS NULL))
        )`).bind(reviewer,now,id,reviewer,(() => { const d=new Date(now); d.setFullYear(d.getFullYear()-1); return d.getTime(); })(),now+60*1000).run();
    if (Number(result?.meta?.changes||0)!==1) return { claimed:false, reason:'REFUND_ELIGIBILITY_CHANGED_OR_ALREADY_CLAIMED' };
    const saved=await this.getByApproval(id);
    return { claimed:true, refund:saved, transactionReference:saved.payment_reference, amountCents:Number(saved.amount_cents) };
  }

  async finishSubmission(approvalId, provider) {
    const status=String(provider?.status||'').toUpperCase().replace('-','_');
    const amount=Number(provider?.amountCents), tx=clean(provider?.transactionReference);
    if (!this.db || !STATUSES.has(status) || !Number.isSafeInteger(Number(provider?.refundId)) ||
        Number(provider.refundId)<=0 || !clean(provider?.refundReference) ||
        !Number.isSafeInteger(amount) || amount<=0 || String(provider?.currency||'').toUpperCase()!=='ZAR' || !tx) return false;
    const result=await this.db.prepare(`UPDATE food_delivery_recovery_refunds
      SET status=CASE WHEN status IN ('PROCESSING','UNCERTAIN') THEN ? ELSE status END,
        paystack_refund_id=?,paystack_refund_reference=?,provider_updated_at=?,updated_at=?
      WHERE approval_id=? AND refund_reference=? AND amount_cents=? AND payment_reference=?
        AND paystack_refund_id IS NULL
        AND status IN ('PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION','FAILED','PROCESSED')`)
      .bind(status,Number(provider.refundId),clean(provider.refundReference),Date.now(),Date.now(),
        clean(approvalId),clean(provider.refundReference),amount,tx).run();
    return Number(result?.meta?.changes||0)===1;
  }

  async markSubmissionUncertain(approvalId) {
    const result=await this.db.prepare(`UPDATE food_delivery_recovery_refunds
      SET status='UNCERTAIN',error_code='PAYSTACK_REFUND_SUBMISSION_OUTCOME_UNKNOWN',updated_at=?
      WHERE approval_id=? AND status='PROCESSING' AND paystack_refund_id IS NULL`)
      .bind(Date.now(),clean(approvalId)).run();
    return Number(result?.meta?.changes||0)===1;
  }

  async reconcileSubmission(approvalId, provider) {
    const row=await this.getByApproval(approvalId);
    if (!row) return {updated:false,reason:'REFUND_NOT_FOUND'};
    if (clean(provider?.transactionReference)!==row.payment_reference ||
        clean(provider?.refundReference)!==row.refund_reference ||
        Number(provider?.amountCents)!==Number(row.amount_cents) ||
        String(provider?.currency||'').toUpperCase()!=='ZAR' ||
        !Number.isSafeInteger(Number(provider?.refundId)) || Number(provider.refundId)<=0)
      return {updated:false,reason:'REFUND_RECORD_MISMATCH'};
    const status=String(provider.status||'').toUpperCase().replace('-','_');
    if (!STATUSES.has(status)) return {updated:false,reason:'INVALID_PROVIDER_REFUND_STATUS'};
    const allowed={PROCESSING:['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION'],PENDING:['UNCERTAIN','PENDING'],NEEDS_ATTENTION:['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION'],FAILED:['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION'],PROCESSED:['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION']}[status]||[];
    if (!allowed.includes(row.status)) return {updated:false,reason:'REFUND_STATUS_REGRESSION'};
    const result=await this.db.prepare(`UPDATE food_delivery_recovery_refunds
      SET status=?,paystack_refund_id=?,paystack_refund_reference=?,provider_updated_at=?,updated_at=?
      WHERE approval_id=? AND refund_reference=? AND payment_reference=? AND amount_cents=?
        AND status IN (${allowed.map(()=>'?').join(',')})
        AND (paystack_refund_id IS NULL OR paystack_refund_id=?)`)
      .bind(status,Number(provider.refundId),row.refund_reference,Date.now(),Date.now(),
        clean(approvalId),row.refund_reference,row.payment_reference,Number(row.amount_cents),
        ...allowed,Number(provider.refundId)).run();
    return {updated:Number(result?.meta?.changes||0)===1,reason:'RECONCILED'};
  }

  async applyWebhook({event,transactionReference,refundReference,refundId,amountCents,currency}) {
    const states={'refund.pending':'PENDING','refund.processing':'PROCESSING','refund.needs-attention':'NEEDS_ATTENTION','refund.failed':'FAILED','refund.processed':'PROCESSED'};
    const status=states[String(event||'')];
    const allowed={PENDING:['UNCERTAIN','PENDING'],PROCESSING:['PROCESSING','UNCERTAIN','PENDING'],NEEDS_ATTENTION:['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION'],FAILED:['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION'],PROCESSED:['PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION']}[status]||[];
    if (!this.db || !allowed.length || !clean(transactionReference) || !clean(refundReference) ||
        !Number.isSafeInteger(Number(amountCents)) || Number(amountCents)<=0 ||
        String(currency||'').toUpperCase()!=='ZAR') return {updated:false,reason:'INVALID_REFUND_EVENT'};
    const id=Number.isSafeInteger(Number(refundId))&&Number(refundId)>0?Number(refundId):null;
    const result=await this.db.prepare(`UPDATE food_delivery_recovery_refunds
      SET status=?,paystack_refund_id=COALESCE(?,paystack_refund_id),
        paystack_refund_reference=?,provider_updated_at=?,updated_at=?
      WHERE payment_reference=? AND amount_cents=? AND refund_reference=?
        AND status IN (${allowed.map(()=>'?').join(',')})
        AND (paystack_refund_id IS NULL OR ? IS NULL OR paystack_refund_id=?)`)
      .bind(status,id,clean(refundReference),Date.now(),Date.now(),clean(transactionReference),
        Number(amountCents),clean(refundReference),...allowed,id,id).run();
    return {updated:Number(result?.meta?.changes||0)===1,reason:'NO_MATCH_OR_ALREADY_FINAL'};
  }
}
