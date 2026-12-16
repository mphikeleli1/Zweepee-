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

/**
 * Pure payment preflight. It never claims an order or contacts Paystack;
 * the authoritative RestaurantMenuService claim remains the concurrency gate.
 */
export function assessFoodPaymentReadiness(order, { now = Date.now(), courierSubaccount } = {}) {
  if (!order || typeof order !== 'object') throw new TypeError('A persisted food order is required');
  const quoteExpired = Number(order.quote_expires_at) <= Number(now);
  if (order.payment_status === 'PAID') return { code: 'ALREADY_PAID' };
  if (order.payment_status === 'PENDING' && quoteExpired) return { code: 'EXPIRED_EXISTING_PAYMENT' };
  if (order.payment_initialization_state === 'READY' && order.payment_authorization_url) {
    return { code: quoteExpired ? 'EXISTING_LINK_EXPIRED' : 'EXISTING_LINK_READY', authorizationUrl: order.payment_authorization_url };
  }
  if (order.payment_initialization_state === 'PROCESSING' || order.payment_initialization_state === 'UNCERTAIN') {
    return { code: 'INITIALIZATION_UNCERTAIN' };
  }
  if (order.status !== 'ACCEPTED_BY_RESTAURANT' || order.payment_status !== 'NOT_STARTED') {
    return { code: 'ORDER_NOT_READY' };
  }
  if (quoteExpired) return { code: 'QUOTE_EXPIRED' };
  if (!order.paystack_subaccount_code || !courierSubaccount) return { code: 'PAYOUT_ACCOUNTS_MISSING' };
  return {
    code: 'READY_TO_CLAIM',
    restaurantSubaccount: order.paystack_subaccount_code,
    courierSubaccount,
    expectedRestaurantShareCents: Number(order.item_price_cents),
    expectedCourierShareCents: Number(order.courier_amount_cents),
    expectedPlatformShareCents: Number(order.customer_total_cents) - Number(order.item_price_cents) - Number(order.courier_amount_cents)
  };
}
