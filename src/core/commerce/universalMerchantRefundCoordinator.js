const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const validId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(value);
const validRefundReference = value => typeof value === 'string' && /^MRAIR_[A-Za-z0-9_-]{16,56}$/.test(value);
const validStatus = value => ['PENDING','PROCESSING','NEEDS_ATTENTION','FAILED','PROCESSED'].includes(value);

async function refundIdentity(orderId, idempotencyKey) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(orderId + ':' + idempotencyKey));
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return { refundId: 'refund-' + hex.slice(0, 56), refundReference: 'MRAIR_' + hex.slice(0, 56) };
}

export function createUniversalMerchantRefundCoordinator({
  orderStore, paymentAdapter, authorizeRefundReview = null, assertWriteOwnership = null
} = {}) {
  if (!orderStore || typeof orderStore.createRefundRequest !== 'function' ||
      typeof orderStore.getRefundById !== 'function' ||
      typeof orderStore.recordRefundReviewApproval !== 'function' ||
      typeof orderStore.claimRefundSubmission !== 'function' ||
      typeof orderStore.getRefundByReference !== 'function' ||
      typeof orderStore.recordRefundProviderResult !== 'function' ||
      typeof orderStore.markRefundUncertain !== 'function') {
    throw new TypeError('Universal merchant refund store is required');
  }

  async function requestRefund({ actorId, orderId, idempotencyKey, amountCents, reason } = {}, now = Date.now()) {
    if (!validId(actorId) || !validId(orderId) || !validId(idempotencyKey) ||
        !Number.isSafeInteger(amountCents) || amountCents <= 0 ||
        typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 500) {
      return fail('MERCHANT_REFUND_REQUEST_INVALID');
    }
    try { await assertWriteOwnership?.(); }
    catch { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { sideEffects: false }); }
    const identity = await refundIdentity(orderId, idempotencyKey);
    const result = await orderStore.createRefundRequest({
      ...identity, actorId, orderId, amountCents, reason: reason.trim(),
      customerNote: reason.trim().slice(0, 120),
      merchantNote: 'mrAI Core refund request ' + identity.refundId
    }, now);
    if (!result.ok) return result;
    return { ok: true, outcome: 'MERCHANT_REFUND_REQUEST_RECORDED', refundId: identity.refundId,
      refundReference: identity.refundReference, amountCents, currency: 'ZAR', replay: result.replay === true };
  }

  async function approveAndSubmitRefund({ refundId, reviewerId, role } = {}, now = Date.now()) {
    if (!validId(refundId) || !validId(reviewerId) ||
        !['MERCHANT_REFUND_APPROVER','INDEPENDENT_REFUND_REVIEWER'].includes(role)) {
      return fail('MERCHANT_REFUND_APPROVAL_INVALID');
    }
    if (!paymentAdapter || typeof paymentAdapter.createRefund !== 'function' ||
        typeof paymentAdapter.lookupRefund !== 'function') {
      return fail('UNIVERSAL_REFUND_PROVIDER_NOT_CONFIGURED', { sideEffects: false });
    }
    if (typeof authorizeRefundReview !== 'function') {
      return fail('MERCHANT_REFUND_REVIEW_AUTHORITY_NOT_CONFIGURED', { sideEffects: false });
    }
    const requested = await orderStore.getRefundById(refundId);
    if (!requested.ok) return requested;
    if (String(requested.refund.actor_id).toLowerCase() === reviewerId.toLowerCase()) return fail('MERCHANT_REFUND_REQUESTER_CANNOT_APPROVE');
    try {
      const authorized = await authorizeRefundReview({
        actorId: requested.refund.actor_id, refundId, reviewerId, role, now
      });
      if (authorized !== true) return fail('MERCHANT_REFUND_REVIEW_AUTHORITY_REJECTED', { sideEffects: false });
    } catch { return fail('MERCHANT_REFUND_REVIEW_AUTHORITY_UNAVAILABLE', { sideEffects: false }); }

    try { await assertWriteOwnership?.(); }
    catch { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { sideEffects: false }); }
    const approval = await orderStore.recordRefundReviewApproval({ refundId, reviewerId, role }, now);
    if (!approval.ok) return approval;
    if (approval.refund.status !== 'AWAITING_REVIEW') {
      return { ok: true, outcome: 'MERCHANT_REFUND_REVIEW_RECORDED',
        refundId, nextApprovalRole: role === 'MERCHANT_REFUND_APPROVER'
          ? 'INDEPENDENT_REFUND_REVIEWER' : 'MERCHANT_REFUND_APPROVER' };
    }
    const claim = await orderStore.claimRefundSubmission({ refundId }, now);
    if (!claim.ok) return claim;
    const refund = claim.refund;
    if (refund.provider !== paymentAdapter.providerId) {
      await orderStore.markRefundUncertain(refundId, 'REFUND_PROVIDER_BINDING_MISMATCH', now);
      return fail('MERCHANT_REFUND_PROVIDER_BINDING_MISMATCH', { reconciliationRequired: true });
    }
    const orderEvidence = await orderStore.getOwnedOrder(refund.actor_id, refund.order_id);
    if (!orderEvidence.ok || orderEvidence.order.payment_status !== 'PAID' ||
        orderEvidence.order.payment_provider !== refund.provider ||
        orderEvidence.order.payment_reference !== refund.payment_reference ||
        !Number.isSafeInteger(orderEvidence.order.customer_total_cents) ||
        Number(orderEvidence.order.customer_total_cents) <= 0) {
      await orderStore.markRefundUncertain(refundId, 'REFUND_ORIGINAL_PAYMENT_BINDING_INVALID', now);
      return fail('MERCHANT_REFUND_ORIGINAL_PAYMENT_BINDING_INVALID', { reconciliationRequired: true });
    }
    const expectedPaymentAmountCents = Number(orderEvidence.order.customer_total_cents);

    let existing;
    try { existing = await paymentAdapter.lookupRefund({
      refundReference: refund.refund_reference, transactionReference: refund.payment_reference,
      paymentTransactionId: orderEvidence.order.payment_transaction_id || null,
      expectedPaymentAmountCents
    }); }
    catch {
      await orderStore.markRefundUncertain(refundId, 'UNIVERSAL_REFUND_LOOKUP_UNCERTAIN', now);
      return fail('MERCHANT_REFUND_RECONCILIATION_REQUIRED', { retrySafe: false });
    }
    let provider;
    if (existing?.found === true) {
      provider = {
        refundId: existing.refundId, refundReference: existing.refundReference,
        transactionReference: existing.transactionReference,
        amountCents: existing.amountCents, currency: existing.currency, status: existing.status
      };
    } else if (existing?.found === false) {
      try { await assertWriteOwnership?.(); }
      catch {
        await orderStore.markRefundUncertain(refundId, 'WHATSAPP_SENDER_OWNERSHIP_LOST', now);
        return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: false });
      }
      try {
        provider = await paymentAdapter.createRefund({
          transactionReference: refund.payment_reference,
          paymentTransactionId: orderEvidence.order.payment_transaction_id || null,
          refundReference: refund.refund_reference,
          amountCents: Number(refund.amount_cents),
          expectedPaymentAmountCents,
          customerNote: refund.customer_note,
          merchantNote: refund.merchant_note
        });
      } catch {
        await orderStore.markRefundUncertain(refundId, 'UNIVERSAL_REFUND_SUBMISSION_OUTCOME_UNKNOWN', now);
        return fail('MERCHANT_REFUND_SUBMISSION_UNCERTAIN', { retrySafe: false, reconciliationRequired: true });
      }
    } else {
      await orderStore.markRefundUncertain(refundId, 'UNIVERSAL_REFUND_LOOKUP_NOT_DEFINITIVE', now);
      return fail('MERCHANT_REFUND_RECONCILIATION_REQUIRED', { retrySafe: false });
    }

    const status = String(provider?.status || '').toUpperCase().replaceAll('-', '_');
    if (provider?.success === false || !validStatus(status) ||
        String(provider.refundReference || '') !== refund.refund_reference ||
        String(provider.transactionReference || '') !== String(refund.payment_reference) ||
        Number(provider.amountCents) !== Number(refund.amount_cents) ||
        String(provider.currency || '').toUpperCase() !== 'ZAR' ||
        !Number.isSafeInteger(Number(provider.refundId)) || Number(provider.refundId) <= 0) {
      await orderStore.markRefundUncertain(refundId, 'UNIVERSAL_REFUND_PROVIDER_EVIDENCE_MISMATCH', now);
      return fail('MERCHANT_REFUND_PROVIDER_EVIDENCE_INVALID', { reconciliationRequired: true });
    }
    const saved = await orderStore.recordRefundProviderResult({
      refundId, providerRefundId: String(provider.refundId),
      refundReference: provider.refundReference, amountCents: Number(provider.amountCents),
      currency: 'ZAR', status
    }, now);
    if (!saved.ok) return { ...saved, reconciliationRequired: true };
    return { ok: true, outcome: status === 'PROCESSED'
      ? 'MERCHANT_REFUND_PROCESSED' : 'MERCHANT_REFUND_SUBMITTED',
      refundId, refundReference: refund.refund_reference,
      amountCents: Number(refund.amount_cents), currency: 'ZAR', providerStatus: status };
  }

  async function reconcileRefund({ provider = 'PAYSTACK', refundReference } = {}, now = Date.now()) {
    if (!paymentAdapter || typeof paymentAdapter.lookupRefund !== 'function' ||
        provider !== paymentAdapter.providerId || !validRefundReference(refundReference)) {
      return fail('MERCHANT_REFUND_RECONCILIATION_INPUT_INVALID');
    }
    const found = await orderStore.getRefundByReference(provider, refundReference);
    if (!found.ok) return found;
    let providerRecord;
    const orderEvidence = await orderStore.getOwnedOrder(found.refund.actor_id, found.refund.order_id);
    if (!orderEvidence.ok || orderEvidence.order.payment_status !== 'PAID' ||
        orderEvidence.order.payment_provider !== provider ||
        orderEvidence.order.payment_reference !== found.refund.payment_reference) {
      return fail('MERCHANT_REFUND_ORIGINAL_PAYMENT_BINDING_INVALID');
    }
    try { providerRecord = await paymentAdapter.lookupRefund({
      refundReference, transactionReference: found.refund.payment_reference,
      paymentTransactionId: orderEvidence.order.payment_transaction_id || null,
      expectedPaymentAmountCents: Number(orderEvidence.order.customer_total_cents)
    }); }
    catch { return fail('MERCHANT_REFUND_RECONCILIATION_UNAVAILABLE', { retrySafe: true }); }
    if (providerRecord?.found !== true) return fail('MERCHANT_REFUND_NOT_FOUND_AT_PROVIDER', { retrySafe: false });
    const status = String(providerRecord.status || '').toUpperCase().replaceAll('-', '_');
    if (!validStatus(status) || Number(providerRecord.amountCents) !== Number(found.refund.amount_cents) ||
        String(providerRecord.currency || '').toUpperCase() !== 'ZAR' ||
        String(providerRecord.refundReference || '') !== refundReference ||
        String(providerRecord.transactionReference || '') !== String(found.refund.payment_reference)) {
      return fail('MERCHANT_REFUND_PROVIDER_EVIDENCE_MISMATCH');
    }
    return orderStore.recordRefundProviderResult({
      refundId: found.refund.refund_id,
      providerRefundId: String(providerRecord.refundId),
      refundReference, amountCents: Number(providerRecord.amountCents),
      currency: 'ZAR', status
    }, now);
  }

  async function settleVerifiedRefund({ provider = 'PAYSTACK', rawPayload, signature, refundReference } = {}, now = Date.now()) {
    if (!paymentAdapter || typeof paymentAdapter.verifyNotification !== 'function' ||
        typeof paymentAdapter.lookupRefund !== 'function' || provider !== paymentAdapter.providerId ||
        !validRefundReference(refundReference)) {
      return fail('UNIVERSAL_REFUND_SETTLEMENT_NOT_CONFIGURED', { sideEffects: false });
    }
    let signatureValid = false;
    try { signatureValid = await paymentAdapter.verifyNotification({ rawPayload, signature }); }
    catch { return fail('REFUND_NOTIFICATION_VERIFICATION_FAILED', { sideEffects: false }); }
    if (signatureValid !== true) return fail('REFUND_NOTIFICATION_SIGNATURE_INVALID', { sideEffects: false });
    return reconcileRefund({ provider, refundReference }, now);
  }

  return Object.freeze({ requestRefund, approveAndSubmitRefund, reconcileRefund, settleVerifiedRefund });
}
