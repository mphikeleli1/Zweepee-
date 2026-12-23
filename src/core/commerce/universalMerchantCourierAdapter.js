/**
 * Core adapter for the configured live courier gateway.
 * Quotes and bookings remain separate; all booking/recovery decisions belong
 * to UniversalMerchantCourierCoordinator.
 */
import { TransportAggregator } from '../../transport/aggregator.js';

export function createUniversalMerchantCourierAdapter({ env, fetchImpl = globalThis.fetch } = {}) {
  const providerId = String(env?.COURIER_PROVIDER_ID || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{2,32}$/.test(providerId)) return null;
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
        provider: providerId,
        bookingId: booking.bookingId,
        trackingUrl: booking.trackingUrl,
        status: booking.status
      };
    },

    async bookDelivery({ idempotencyKey, orderId, quoteId, collectionAddress, deliveryAddress, merchantOrderReference }) {
      const found = await transport.lookupLiveBooking({
        idempotencyKey, orderId, quoteId, providerId
      });
      if (found?.found === true) {
        const booking = found.booking || {};
        return {
          success: true, provider: providerId, bookingId: booking.bookingId,
          trackingUrl: booking.trackingUrl
        };
      }
      if (found?.definitive !== true) {
        return { success: false, errorCode: 'COURIER_BOOKING_LOOKUP_NOT_DEFINITIVE' };
      }
      const result = await transport.bookLiveDelivery({
        orderId, providerId, providerQuoteId: quoteId,
        pickupLocation: collectionAddress, dropoffLocation: deliveryAddress,
        items: [{ name: 'Merchant order ' + String(merchantOrderReference || orderId), category: 'General', quantity: 1 }],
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
