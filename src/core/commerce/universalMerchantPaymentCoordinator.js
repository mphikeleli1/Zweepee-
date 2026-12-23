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
      typeof orderStore.recordPaymentSession !== 'function' ||
      typeof orderStore.getByPaymentReference !== 'function') {
    throw new TypeError('Universal merchant payment order store is required');
  }

  async function recordCanonicalPayment(provider, reference, canonical, now = Date.now(), orderHint = null) {
    if (canonical?.success !== true || canonical.provider !== provider ||
        canonical.reference !== reference || canonical.status !== 'PAID' ||
        !Number.isSafeInteger(canonical.amountCents) || canonical.amountCents <= 0 ||
        canonical.currency !== 'ZAR') {
      return fail('PAYMENT_SETTLEMENT_PROVIDER_EVIDENCE_INVALID', { sideEffects: false });
    }
    const found = orderHint
      ? await orderStore.getOwnedOrder(orderHint.actor_id, orderHint.order_id)
      : await orderStore.getByPaymentReference(provider, reference);
    if (!found.ok) return found;
    const order = found.order;
    if (order.payment_reference && order.payment_reference !== reference) {
      return fail('PAYMENT_SETTLEMENT_REFERENCE_MISMATCH', { sideEffects: false });
    }
    if (order.payment_provider && order.payment_provider !== provider) {
      return fail('PAYMENT_SETTLEMENT_PROVIDER_MISMATCH', { sideEffects: false });
    }
    if (canonical.amountCents !== order.customer_total_cents || canonical.currency !== order.currency) {
      return fail('PAYMENT_SETTLEMENT_AMOUNT_OR_CURRENCY_MISMATCH', { sideEffects: false });
    }
    if (order.payment_status === 'PAID' &&
        ['MERCHANT_PENDING','READY_FOR_COLLECTION','READY_FOR_COURIER','IN_DELIVERY','COMPLETED'].includes(order.lifecycle_status)) {
      return { ok: true, outcome: 'MERCHANT_PAYMENT_ALREADY_CONFIRMED', orderId: order.order_id };
    }
    if (order.lifecycle_status !== 'PAYMENT_PENDING' ||
        !['INITIALIZING','PENDING'].includes(order.payment_status)) {
      return fail('MERCHANT_ORDER_NOT_AWAITING_PAYMENT_SETTLEMENT');
    }
    try { await assertWriteOwnership?.(); }
    catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: false }); }
    const settled = await orderStore.transition({
      actorId: order.actor_id, orderId: order.order_id, expectedVersion: order.version,
      fromStatus: 'PAYMENT_PENDING', toStatus: 'MERCHANT_PENDING',
      patch: { payment_provider: provider, payment_reference: reference,
        payment_status: 'PAID', payment_transaction_id: canonical.transactionId || null,
        payment_paid_at: now, merchant_status: 'SUBMISSION_PENDING' }
    }, now);
    if (!settled.ok) {
      const latest = await orderStore.getOwnedOrder(order.actor_id, order.order_id);
      if (latest.ok && latest.order.payment_status === 'PAID') {
        return { ok: true, outcome: 'MERCHANT_PAYMENT_SETTLEMENT_RECOVERED', orderId: order.order_id };
      }
      return { ...settled, retrySafe: true };
    }
    return { ok: true, outcome: 'MERCHANT_PAYMENT_CONFIRMED',
      orderId: order.order_id, paymentReference: reference, nextStep: 'MERCHANT_SUBMISSION' };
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
    if (order.lifecycle_status === 'PAYMENT_PENDING' && order.payment_status === 'PENDING' &&
        order.payment_provider === paymentAdapter.providerId && order.payment_reference) {
      if (typeof paymentAdapter.lookupPayment === 'function') {
        try {
          const canonical = await paymentAdapter.lookupPayment({ reference: order.payment_reference });
          if (canonical?.success === true && canonical.status === 'PAID') {
            return recordCanonicalPayment(paymentAdapter.providerId, order.payment_reference, canonical, now);
          }
        } catch {
          // A provider lookup outage must not cause a second charge or destroy
          // the already-persisted checkout URL. The same URL remains reusable.
        }
      }
      if (typeof order.payment_checkout_url === 'string' && validHttps(order.payment_checkout_url) &&
          Number.isSafeInteger(Number(order.payment_expires_at)) && Number(order.payment_expires_at) > now) {
        return {
          ok: true, outcome: 'MERCHANT_PAYMENT_SESSION_READY',
          orderId, provider: paymentAdapter.providerId,
          checkoutUrl: order.payment_checkout_url, expiresAt: Number(order.payment_expires_at),
          amountCents: order.customer_total_cents, currency: order.currency,
          paymentStatus: 'PENDING', recovered: true
        };
      }
      return fail('PAYMENT_SESSION_EXPIRED_OR_UNRECOVERABLE', {
        retrySafe: false, sideEffects: false, reconciliationRequired: true
      });
    }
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
        orderId, actorId, amountCents: order.customer_total_cents, currency: order.currency
      });
    } catch (_) {
      return fail('PAYMENT_SESSION_LOOKUP_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' });
    }
    if (session?.found === true && session.paid === true) {
      if (typeof paymentAdapter.lookupPayment !== 'function') {
        return fail('PAID_TRANSACTION_RECOVERY_UNAVAILABLE', { retrySafe: true, sideEffects: 'UNKNOWN' });
      }
      let canonical;
      try { canonical = await paymentAdapter.lookupPayment({ reference: session.reference }); }
      catch { return fail('PAID_TRANSACTION_RECOVERY_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' }); }
      return recordCanonicalPayment(paymentAdapter.providerId, session.reference, canonical, now, order);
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
          customerEmail: order.customer_email,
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
      provider: paymentAdapter.providerId, reference: session.reference,
      checkoutUrl: session.checkoutUrl, expiresAt: session.expiresAt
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

  async function settleVerifiedPayment({ provider, reference, rawPayload, signature, now = Date.now() } = {}) {
    if (!paymentAdapter || typeof paymentAdapter.verifyNotification !== 'function' ||
        typeof paymentAdapter.lookupPayment !== 'function') {
      return fail('UNIVERSAL_PAYMENT_SETTLEMENT_NOT_CONFIGURED', { sideEffects: false });
    }
    if (provider !== paymentAdapter.providerId ||
        typeof reference !== 'string' || !/^[A-Za-z0-9._:-]{8,160}$/.test(reference) ||
        !Number.isSafeInteger(now) || now < 0) return fail('INVALID_PAYMENT_SETTLEMENT_EVENT');
    let verified = false;
    try { verified = await paymentAdapter.verifyNotification({ rawPayload, signature }); }
    catch (_) { return fail('PAYMENT_NOTIFICATION_VERIFICATION_FAILED', { sideEffects: false }); }
    if (verified !== true) return fail('PAYMENT_NOTIFICATION_SIGNATURE_INVALID', { sideEffects: false });

    let canonical;
    try { canonical = await paymentAdapter.lookupPayment({ reference }); }
    catch (_) { return fail('PAYMENT_SETTLEMENT_LOOKUP_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' }); }
    const orderHint = canonical?.orderHint &&
      typeof canonical.orderHint.actor_id === 'string' &&
      typeof canonical.orderHint.order_id === 'string'
      ? canonical.orderHint : null;
    return recordCanonicalPayment(provider, reference, canonical, now, orderHint);
  }

  return Object.freeze({ startOrRecover, settleVerifiedPayment });
}
