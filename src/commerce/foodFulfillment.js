import { TransportAggregator } from '../transport/aggregator.js';

export function getFoodOrderItems(order) {
  try {
    const parsed = JSON.parse(String(order?.items_json || '[]'));
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.length <= 20 && parsed.every(item =>
      typeof item?.name === 'string' && item.name.trim() &&
      Number.isSafeInteger(item.priceCents) && item.priceCents > 0 && item.quantity === 1)) {
      return parsed.map(item => ({ name: item.name, quantity: 1, category: 'Food' }));
    }
  } catch {}
  if (typeof order?.item_name === 'string' && order.item_name.trim()) {
    return [{ name: order.item_name, quantity: 1, category: 'Food' }];
  }
  return [];
}


export function isRetryableCourierBookingFailure(booking) {
  // Only an explicit provider response that guarantees no booking was created
  // may be retried. Timeouts, 5xx, malformed acknowledgements and persistence
  // failures are ambiguous and require reconciliation instead.
  return booking?.success !== true && booking?.errorCode === 'COURIER_BOOKING_SAFE_TO_RETRY';
}

export async function fulfillVerifiedFoodOrder({ env, restaurantOrders, order, paymentReference }) {
  let booking = null;
  // Payment is recorded before courier dispatch. A durable one-time claim
  // prevents concurrent webhooks or recovery workers from booking twice.
  // Ambiguous provider outcomes remain quarantined.
  if ((order.status === 'PAID' && order.payment_status === 'PAID') &&
      await restaurantOrders.claimCourierBooking(order.order_id)) {
    const courier = new TransportAggregator({ env });
    booking = Number(order.quote_expires_at) > Date.now()
      ? await courier.bookLiveDelivery({
        orderId: order.order_id,
        providerId: order.courier_provider,
        providerQuoteId: order.courier_quote_id,
        pickupLocation: order.pickup_address,
        dropoffLocation: order.delivery_address,
        items: getFoodOrderItems(order)
      })
      : { success: false, errorCode: 'COURIER_QUOTE_EXPIRED' };
    if (!booking?.success) {
      if (booking?.errorCode === 'COURIER_QUOTE_EXPIRED' || booking?.errorCode === 'COURIER_BOOKING_REJECTED') {
        await restaurantOrders.markCourierBookingRejected(order.order_id, booking.errorCode);
      } else {
        await restaurantOrders.markCourierBookingUncertain(order.order_id, booking?.errorCode || 'PROVIDER_OUTCOME_UNKNOWN');
      }
    }
    if (booking?.success) {
      const recorded = await restaurantOrders.recordCourierBooking({
        orderId: order.order_id, bookingId: booking.bookingId,
        trackingUrl: booking.trackingUrl, etaMinutes: booking.etaMinutes
      });
      if (!recorded.updated) {
        const latestOrder = await restaurantOrders.getOrderByPaymentReference(paymentReference);
        if (latestOrder?.courier_booking_id !== booking.bookingId) {
          booking = { success: false, errorCode: 'COURIER_BOOKING_PERSISTENCE_FAILED' };
        }
      }
    }
  }
  return { booking };
}

