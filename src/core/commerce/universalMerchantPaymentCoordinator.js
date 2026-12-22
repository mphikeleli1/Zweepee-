/**
 * Provider-neutral payment-session coordinator for approved universal merchant orders.
 * It requires an idempotent provider adapter with definitive lookup before create.
 * No provider implementation is assumed or fabricated.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const validHttps = (value) => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
};

export function createUniversalMerchantPaymentCoordinator({ orderStore, paymentAdapter, assertWriteOwnership = null } = {}) {
  if (!orderStore || typeof orderStore.getOwnedOrder !== 'function' ||
      typeof orderStore.transition !== 'function' ||
      typeof orderStore.recordPaymentSession !== 'function') {
    throw new TypeError('Universal merchant payment order store is required');
  }

  async function startOrRecover({ actorId, orderId, now = Date.now() } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim() ||
        typeof orderId !== 'string' || !orderId.trim() ||
        !Number.isSafeInteger(now) || now < 0) return fail('INVALID_MERCHANT_PAYMENT_REQUEST');
    if (!paymentAdapter || typeof paymentAdapter.providerId !== 'string' ||
        !/^[A-Z0-9_-]{2,32}$/.test(paymentAdapter.providerId) ||
        typeof paymentAdapter.lookupSession !== 'function' ||
        typeof paymentAdapter.createSession !== 'function') {
      return fail('UNIVERSAL_PAYMENT_PROVIDER_NOT_CONFIGURED', { sideEffects: false });
    }
    try { await assertWriteOwnership?.(); }
    catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: false }); }

    const found = await orderStore.getOwnedOrder(actorId, orderId);
    if (!found.ok) return found;
    let order = found.order;
    if (order.lifecycle_status === 'APPROVED') {
      const moved = await orderStore.transition({
        actorId, orderId, expectedVersion: order.version,
        fromStatus: 'APPROVED', toStatus: 'PAYMENT_PENDING',
        patch: { payment_provider: paymentAdapter.providerId, payment_status: 'INITIALIZING' }
      }, now);
      if (!moved.ok) return moved;
      order = moved.order;
    }
    if (order.lifecycle_status !== 'PAYMENT_PENDING' ||
        order.payment_provider !== paymentAdapter.providerId ||
        !['INITIALIZING', 'PENDING'].includes(order.payment_status)) {
      return fail('MERCHANT_ORDER_NOT_READY_FOR_PAYMENT');
    }

    const idempotencyKey = order.idempotency_key + ':payment';
    let session;
    try {
      session = await paymentAdapter.lookupSession({
        idempotencyKey, reference: order.payment_reference || null,
        orderId, amountCents: order.customer_total_cents, currency: order.currency
      });
    } catch (_) {
      return fail('PAYMENT_SESSION_LOOKUP_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' });
    }
    if (!session || session.found !== true) {
      if (session?.definitive !== true) {
        return fail('PAYMENT_SESSION_LOOKUP_NOT_DEFINITIVE', { retrySafe: true, sideEffects: 'UNKNOWN' });
      }
      if (order.payment_status === 'PENDING' || order.payment_reference) {
        return fail('EXISTING_PAYMENT_SESSION_NOT_FOUND', { retrySafe: false, sideEffects: 'UNKNOWN' });
      }
      try { await assertWriteOwnership?.(); }
      catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: false }); }
      try {
        session = await paymentAdapter.createSession({
          idempotencyKey, orderId, actorId,
          amountCents: order.customer_total_cents, currency: order.currency,
          merchantName: order.merchant_name, description: 'mrAI merchant order'
        });
      } catch (_) {
        return fail('PAYMENT_SESSION_CREATION_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' });
      }
    }

    if (session?.success !== true || session.provider !== paymentAdapter.providerId ||
        typeof session.reference !== 'string' ||
        !/^[A-Za-z0-9._:-]{8,160}$/.test(session.reference) ||
        session.amountCents !== order.customer_total_cents ||
        session.currency !== order.currency || !validHttps(session.checkoutUrl) ||
        !Number.isSafeInteger(session.expiresAt) || session.expiresAt <= now) {
      return fail('PAYMENT_SESSION_PROVIDER_EVIDENCE_INVALID', { sideEffects: 'UNKNOWN' });
    }
    try { await assertWriteOwnership?.(); }
    catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: 'UNKNOWN' }); }
    const saved = await orderStore.recordPaymentSession({
      actorId, orderId, expectedVersion: order.version,
      provider: paymentAdapter.providerId, reference: session.reference
    }, now);
    if (!saved.ok) return { ...saved, retrySafe: true, sideEffects: 'UNKNOWN' };
    return {
      ok: true, outcome: 'MERCHANT_PAYMENT_SESSION_READY',
      orderId, provider: paymentAdapter.providerId,
      checkoutUrl: session.checkoutUrl, expiresAt: session.expiresAt,
      amountCents: order.customer_total_cents, currency: order.currency,
      paymentStatus: 'PENDING'
    };
  }

  return Object.freeze({ startOrRecover });
}
