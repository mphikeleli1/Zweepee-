/**
 * Core adapter for the configured live courier gateway.
 * Quotes and bookings remain separate; all booking/recovery decisions belong
 * to UniversalMerchantCourierCoordinator.
 */
import { TransportAggregator } from '../../transport/aggregator.js';

export function createUniversalMerchantCourierAdapter({ env, fetchImpl = globalThis.fetch } = {}) {
  const providerId = String(env?.COURIER_PROVIDER_ID || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{2,32}$/.test(providerId) ||\n      !String(env?.COURIER_BOOKINGS_URL || '').trim() ||\n      !String(env?.COURIER_BOOKING_LOOKUP_URL || '').trim() ||\n      !String(env?.COURIER_BOOKINGS_TOKEN || '').trim()) return null;
  const transport = new TransportAggregator({ env, fetchImpl });

  return Object.freeze({
    providerId,

    async lookupBooking({ idempotencyKey, orderId, bookingId = null, quoteId }) {
      const result = await transport.lookupLiveBooking({
        idempotencyKey, orderId, bookingId, quoteId, providerId
      });
      if (!result || result.found !== true) {
        return result?.definitive === true
          ? { found: false, definitive: true }
          : { found: false, definitive: false };
      }
      const booking = result.booking || {};
      return {
        found: true,
        success: true,
        provider: providerId,
        bookingId: booking.bookingId,
        trackingUrl: booking.trackingUrl,
        status: booking.status
      };
    },

    async bookDelivery({ idempotencyKey, orderId, quoteId, collectionAddress, deliveryAddress, merchantOrderReference, items = [] }) {
      const result = await transport.bookLiveDelivery({
        orderId, providerId, providerQuoteId: quoteId,
        pickupLocation: collectionAddress, dropoffLocation: deliveryAddress,
        items: items.map((item) => ({ name: String(item?.name || item?.itemId || 'Item').slice(0,120), category: String(item?.category || 'General').slice(0,80), quantity: Number.isSafeInteger(item?.quantity) && item.quantity > 0 ? item.quantity : 1 })),
        idempotencyKey
      });
      return result?.success === true
        ? {
            success: true, provider: providerId, bookingId: result.bookingId,
            trackingUrl: result.trackingUrl
          }
        : { success: false, errorCode: result?.errorCode || 'COURIER_BOOKING_OUTCOME_UNCERTAIN' };
    }
  });
}
