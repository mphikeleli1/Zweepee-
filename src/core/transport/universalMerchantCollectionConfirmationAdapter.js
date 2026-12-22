/**
 * Authenticated customer confirmation of merchant collection.
 * This records the customer's statement, not independent merchant proof.
 */
const PREFIX = 'core:v1:merchant-collected:';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

function orderIdFrom(envelope) {
  const value = envelope?.content?.buttonId;
  if (typeof value !== 'string' || !value.startsWith(PREFIX)) return null;
  const id = value.slice(PREFIX.length);
  return /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(id) ? id : null;
}

function authenticatedContext(envelope, actorId) {
  return envelope?.content?.type === 'BUTTON' &&
    ['GREEN_API', 'META_WEBHOOK'].includes(envelope.provider) &&
    typeof envelope.eventId === 'string' && !!envelope.eventId &&
    typeof actorId === 'string' && envelope.actorId === actorId &&
    /^\\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '');
}

export function createUniversalMerchantCollectionConfirmationAdapter({
  orderStore, assertWriteOwnership = null
} = {}) {
  if (!orderStore || typeof orderStore.getOwnedOrder !== 'function' ||
      typeof orderStore.confirmCustomerCollection !== 'function') {
    throw new TypeError('Merchant collection confirmation store is required');
  }

  async function handle({ envelope, actorId, now = Date.now() } = {}) {
    if (!authenticatedContext(envelope, actorId)) return fail('AUTHENTICATED_CUSTOMER_COLLECTION_BUTTON_REQUIRED');
    const orderId = orderIdFrom(envelope);
    if (!orderId) return fail('MERCHANT_COLLECTION_BUTTON_REFERENCE_INVALID');
    if (assertWriteOwnership) {
      try { await assertWriteOwnership(); }
      catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true }); }
    }
    const found = await orderStore.getOwnedOrder(actorId, orderId);
    if (!found.ok) return found;
    const order = found.order;
    if (order.fulfilment_method !== 'CLICK_AND_COLLECT') return fail('MERCHANT_ORDER_IS_NOT_COLLECTION');
    const saved = await orderStore.confirmCustomerCollection({
      actorId, orderId, expectedVersion: order.version, eventId: envelope.eventId
    }, now);
    if (!saved.ok) return saved;
    return {
      ok: true,
      outcome: saved.replay ? 'MERCHANT_COLLECTION_CONFIRMATION_REPLAYED' : 'MERCHANT_COLLECTION_CUSTOMER_CONFIRMED',
      orderId, lifecycleStatus: 'COMPLETED',
      handoverStatus: 'CUSTOMER_CONFIRMED',
      evidence: 'CUSTOMER_REPORTED_NOT_INDEPENDENTLY_VERIFIED',
      customerConfirmedAt: saved.order.collection_handover_at
    };
  }

  return Object.freeze({ handle, reconcile: handle });
}
