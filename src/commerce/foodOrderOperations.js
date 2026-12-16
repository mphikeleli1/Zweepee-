/**
 * Deterministic, read-only food-order operations shared by Core adapters and
 * transport layers. These functions never infer intent or mutate order state.
 */

const CUSTOMER_STATUS_MESSAGES = Object.freeze({
  PENDING_RESTAURANT: 'Waiting for the restaurant to accept.',
  ACCEPTED_BY_RESTAURANT: 'Restaurant accepted. Waiting for your payment.',
  PAYMENT_PENDING: 'Waiting for Paystack to confirm your payment.',
  PAID: 'Payment verified. Courier booking is pending.',
  COURIER_BOOKED: 'Courier booked. Your order is being prepared for collection.',
  PICKED_UP: 'Courier has collected your order.',
  IN_TRANSIT: 'Your order is on its way.',
  DELIVERED: 'Your order has been delivered.',
  DELIVERY_FAILED: 'Courier reported a delivery problem. Support intervention is required.',
  REJECTED_BY_RESTAURANT: 'Restaurant declined the order. No payment was taken.',
  CANCELLED: 'Order request was cancelled.',
  EXPIRED: 'The courier quote expired before payment was completed. No payment was taken.'
});

const EXPIRED_PAYMENT_MESSAGE =
  'The courier quote expired after the Paystack link was created. Do not pay the old link; it may still be active. If you already paid, do not pay again and contact support.';

/**
 * Formats only persisted order facts. The caller must first retrieve the order
 * for the authenticated customer using RestaurantMenuService.getCustomerOrder().
 * The injectable clock keeps the operation deterministic in tests.
 */
export function getCustomerFoodOrderStatus(order, now = Date.now()) {
  if (!order || typeof order !== 'object') {
    throw new TypeError('A persisted food order is required');
  }
  if (!Number.isSafeInteger(Number(now)) || Number(now) < 0) {
    throw new TypeError('A valid status evaluation time is required');
  }
  const expiredUnpaidLink =
    order.status === 'PAYMENT_PENDING' &&
    order.payment_status === 'PENDING' &&
    Number.isFinite(Number(order.quote_expires_at)) &&
    Number(order.quote_expires_at) <= Number(now);
  return Object.freeze({
    status: typeof order.status === 'string' ? order.status : 'UNKNOWN',
    message: expiredUnpaidLink
      ? EXPIRED_PAYMENT_MESSAGE
      : CUSTOMER_STATUS_MESSAGES[order.status] || 'We are checking the order.',
    courierEtaMinutes: order.courier_eta_minutes || null,
    courierTrackingUrl: order.courier_tracking_url || null,
    expiredUnpaidLink
  });
}
