/**
 * Universal courier booking coordinator.
 * It books only after merchant acceptance, against the exact still-live quote.
 * Ambiguous booking outcomes are recovered by provider lookup, never replayed blindly.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const safeHttps = (value) => {
  try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password; }
  catch { return false; }
};

export function createUniversalMerchantCourierCoordinator({
  orderStore, courierAdapter, assertWriteOwnership = null
} = {}) {
  if (!orderStore || typeof orderStore.getOwnedOrder !== 'function' ||
      typeof orderStore.transition !== 'function' ||
      typeof orderStore.recordCourierBooking !== 'function') {
    throw new TypeError('Universal merchant courier order store is required');
  }

  async function bookOrRecover({ actorId, orderId, now = Date.now() } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim() ||
        typeof orderId !== 'string' || !orderId.trim() ||
        !Number.isSafeInteger(now) || now < 0) return fail('INVALID_MERCHANT_COURIER_REQUEST');
    if (!courierAdapter || typeof courierAdapter.providerId !== 'string' ||
        !/^[A-Z0-9_-]{2,32}$/.test(courierAdapter.providerId) ||
        typeof courierAdapter.lookupBooking !== 'function' ||
        typeof courierAdapter.bookDelivery !== 'function') {
      return fail('UNIVERSAL_MERCHANT_COURIER_NOT_CONFIGURED', { sideEffects: false });
    }
    try { await assertWriteOwnership?.(); }
    catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: false }); }

    const found = await orderStore.getOwnedOrder(actorId, orderId);
    if (!found.ok) return found;
    let order = found.order;
    if (order.payment_status !== 'PAID' || order.merchant_status !== 'ACCEPTED') {
      return fail('PAID_AND_MERCHANT_ACCEPTED_ORDER_REQUIRED', { sideEffects: false });
    }
    if (courierAdapter.providerId !== order.courier_provider_id) {
      return fail('COURIER_PROVIDER_QUOTE_MISMATCH', { sideEffects: false });
    }
    if (order.lifecycle_status === 'READY_FOR_COURIER') {
      if (Number(order.courier_quote_expires_at) <= now) {
        return fail('MERCHANT_COURIER_QUOTE_EXPIRED', { sideEffects: false });
      }
      const moved = await orderStore.transition({
        actorId, orderId, expectedVersion: order.version,
        fromStatus: 'READY_FOR_COURIER', toStatus: 'IN_DELIVERY',
        patch: { delivery_status: 'BOOKING_PENDING' }
      }, now);
      if (!moved.ok) return moved;
      order = moved.order;
    }
    if (order.lifecycle_status !== 'IN_DELIVERY' ||
        !['BOOKING_PENDING', 'BOOKED'].includes(order.delivery_status)) {
      return fail('MERCHANT_ORDER_NOT_READY_FOR_COURIER');
    }
    if (order.delivery_status === 'BOOKED' && order.courier_booking_id) {
      return {
        ok: true, outcome: 'MERCHANT_COURIER_ALREADY_BOOKED',
        orderId, bookingId: order.courier_booking_id,
        trackingUrl: order.courier_tracking_url
      };
    }
    if (Number(order.courier_quote_expires_at) <= now) {
      return fail('MERCHANT_COURIER_QUOTE_EXPIRED', { sideEffects: false });
    }

    const idempotencyKey = order.idempotency_key + ':courier';
    let booking;
    try {
      booking = await courierAdapter.lookupBooking({
        idempotencyKey, orderId, quoteId: order.courier_quote_id
      });
    } catch (_) {
      return fail('COURIER_BOOKING_LOOKUP_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' });
    }
    if (!booking || booking.found !== true) {
      if (booking?.definitive !== true) {
        return fail('COURIER_BOOKING_LOOKUP_NOT_DEFINITIVE', { retrySafe: true, sideEffects: 'UNKNOWN' });
      }
      try { await assertWriteOwnership?.(); }
      catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: false }); }
      try {
        booking = await courierAdapter.bookDelivery({
          idempotencyKey, orderId,
          quoteId: order.courier_quote_id,
          collectionAddress: order.collection_address,
          deliveryAddress: order.delivery_address,
          merchantOrderReference: order.merchant_order_reference
        });
      } catch (_) {
        return fail('COURIER_BOOKING_UNCERTAIN', { retrySafe: true, sideEffects: 'UNKNOWN' });
      }
    }
    if (booking?.success !== true || booking.provider !== courierAdapter.providerId ||
        typeof booking.bookingId !== 'string' ||
        !/^[A-Za-z0-9._:-]{6,160}$/.test(booking.bookingId) ||
        !safeHttps(booking.trackingUrl)) {
      return fail('COURIER_BOOKING_EVIDENCE_INVALID', { sideEffects: 'UNKNOWN' });
    }
    try { await assertWriteOwnership?.(); }
    catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true, sideEffects: 'UNKNOWN' }); }
    const saved = await orderStore.recordCourierBooking({
      actorId, orderId, expectedVersion: order.version,
      provider: courierAdapter.providerId,
      bookingId: booking.bookingId, trackingUrl: booking.trackingUrl
    }, now);
    if (!saved.ok) return { ...saved, retrySafe: true, sideEffects: 'UNKNOWN' };
    return {
      ok: true, outcome: 'MERCHANT_COURIER_BOOKED',
      orderId, bookingId: booking.bookingId, trackingUrl: booking.trackingUrl
    };
  }

  return Object.freeze({ bookOrRecover });
}
