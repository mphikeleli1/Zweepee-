/**
 * Provider-neutral merchant checkout coordinator.
 * Merchant submission is impossible until payment is durably PAID.
 * Every submission is idempotency-keyed and recovered by provider lookup.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

export function createUniversalMerchantCheckoutCoordinator({
  orderStore, merchantAdapter, assertWriteOwnership = null
} = {}) {
  if (!orderStore || typeof orderStore.getOwnedOrder !== 'function' ||
      typeof orderStore.transition !== 'function') {
    throw new TypeError('Universal merchant checkout order store is required');
  }

  async function submitOrRecover({ actorId, orderId, now = Date.now() } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim() ||
        typeof orderId !== 'string' || !orderId.trim() ||
        !Number.isSafeInteger(now) || now < 0) return fail('INVALID_MERCHANT_CHECKOUT_REQUEST');
    if (!merchantAdapter || typeof merchantAdapter.providerId !== 'string' ||
        !/^[A-Z0-9_-]{2,32}$/.test(merchantAdapter.providerId) ||
        typeof merchantAdapter.lookupOrder !== 'function' ||
        typeof merchantAdapter.submitOrder !== 'function') {
      return fail('UNIVERSAL_MERCHANT_CHECKOUT_NOT_CONFIGURED', { sideEffects: false });
    }
    try { await assertWriteOwnership?.(); }
    catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: false }); }

    const found = await orderStore.getOwnedOrder(actorId, orderId);
    if (!found.ok) return found;
    let order = found.order;
    if (order.payment_status !== 'PAID') {
      return fail('VERIFIED_PAYMENT_REQUIRED_BEFORE_MERCHANT_SUBMISSION', { sideEffects: false });
    }
    if (order.lifecycle_status === 'PAYMENT_PENDING') {
      const moved = await orderStore.transition({
        actorId, orderId, expectedVersion: order.version,
        fromStatus: 'PAYMENT_PENDING', toStatus: 'MERCHANT_PENDING',
        patch: { merchant_status: 'SUBMISSION_PENDING' }
      }, now);
      if (!moved.ok) return moved;
      order = moved.order;
    }
    if (order.lifecycle_status !== 'MERCHANT_PENDING' ||
        !['SUBMISSION_PENDING', 'ACCEPTED'].includes(order.merchant_status)) {
      if ((order.lifecycle_status === 'READY_FOR_COURIER' || order.lifecycle_status === 'READY_FOR_COLLECTION') && order.merchant_status === 'ACCEPTED') {
        return { ok: true, outcome: order.fulfilment_method === 'CLICK_AND_COLLECT' ? 'MERCHANT_ORDER_READY_FOR_COLLECTION' : 'MERCHANT_ORDER_ALREADY_ACCEPTED', orderId };
      }
      return fail('MERCHANT_ORDER_NOT_READY_FOR_SUBMISSION');
    }
    if (order.merchant_status === 'ACCEPTED') {
      return { ok: true, outcome: 'MERCHANT_ORDER_ALREADY_ACCEPTED', orderId };
    }

    const idempotencyKey = order.idempotency_key + ':merchant';
    let result;
    try {
      result = await merchantAdapter.lookupOrder({
        idempotencyKey, merchantId: order.merchant_id || null,
        merchantName: order.merchant_name, orderId,
        fulfilmentMethod: order.fulfilment_method,
        deliveryAddress: order.delivery_address || null
      });
    } catch (_) {
      return fail('MERCHANT_ORDER_LOOKUP_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' });
    }
    if (!result || result.found !== true) {
      if (result?.definitive !== true) {
        return fail('MERCHANT_ORDER_LOOKUP_NOT_DEFINITIVE', { retrySafe: true, sideEffects: 'UNKNOWN' });
      }
      try { await assertWriteOwnership?.(); }
      catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: false }); }
      try {
        result = await merchantAdapter.submitOrder({
          idempotencyKey, orderId, merchantId: order.merchant_id || null,
          merchantName: order.merchant_name, merchantCategory: order.merchant_category,
          branchId: order.branch_id || null, branchName: order.branch_name || null,
          fulfilmentMethod: order.fulfilment_method,
          collectionAddress: order.collection_address,
          deliveryAddress: order.delivery_address || null,
          basket: JSON.parse(order.basket_json),
          goodsSubtotalCents: order.goods_subtotal_cents,
          currency: order.currency
        });
      } catch (_) {
        return fail('MERCHANT_ORDER_SUBMISSION_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' });
      }
    }
    if (result?.success !== true || result.provider !== merchantAdapter.providerId ||
        result.status !== 'ACCEPTED' ||
        typeof result.merchantOrderReference !== 'string' ||
        !/^[A-Za-z0-9._:-]{6,160}$/.test(result.merchantOrderReference)) {
      return fail('MERCHANT_ACCEPTANCE_EVIDENCE_INVALID', { sideEffects: 'UNKNOWN' });
    }
    try { await assertWriteOwnership?.(); }
    catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: 'UNKNOWN' }); }
    const isCollection = order.fulfilment_method === 'CLICK_AND_COLLECT';
    const accepted = await orderStore.transition({
      actorId, orderId, expectedVersion: order.version,
      fromStatus: 'MERCHANT_PENDING', toStatus: isCollection ? 'READY_FOR_COLLECTION' : 'READY_FOR_COURIER',
      patch: {
        merchant_order_reference: result.merchantOrderReference,
        merchant_status: 'ACCEPTED'
      }
    }, now);
    if (!accepted.ok) return { ...accepted, retrySafe: true, sideEffects: 'UNKNOWN' };
    return {
      ok: true,
      outcome: isCollection ? 'MERCHANT_ORDER_READY_FOR_COLLECTION' : 'MERCHANT_ORDER_ACCEPTED',
      orderId, merchantOrderReference: result.merchantOrderReference,
      nextStep: isCollection ? 'CUSTOMER_COLLECTION' : 'COURIER_BOOKING'
    };
  }

  return Object.freeze({ submitOrRecover });
}
