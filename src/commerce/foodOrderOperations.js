/**
 * Deterministic, read-only food-order operations shared by Core adapters and
 * transport layers. These functions never infer intent or mutate order state.
 */

const CUSTOMER_STATUS_MESSAGES = Object.freeze({
  PENDING_RESTAURANT: 'Waiting for the restaurant to accept your order.',
  ACCEPTED_BY_RESTAURANT: 'The restaurant accepted your order. Please pay to continue.',
  PAYMENT_PENDING: 'Waiting for the payment service to confirm your payment.',
  PAID: 'Your payment is confirmed. I’m arranging delivery.',
  COURIER_BOOKED: 'A courier is booked. Your order is being prepared.',
  PICKED_UP: 'The courier has collected your order.',
  IN_TRANSIT: 'Your order is on its way.',
  DELIVERED: 'Your order has been delivered.',
  DELIVERY_FAILED: 'The courier reported a delivery problem. Support needs to help.',
  REJECTED_BY_RESTAURANT: 'The restaurant couldn’t accept your order. No payment was taken.',
  CANCELLED: 'Your order was cancelled.',
  EXPIRED: 'The delivery price estimate expired before payment was completed. No payment was taken.'
});

const EXPIRED_PAYMENT_MESSAGE =
  'The delivery price estimate expired after the payment link was created. Do not pay the old link. It may still work. If you have already paid, do not pay again. Contact support.';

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
      : CUSTOMER_STATUS_MESSAGES[order.status] || 'I’m checking your order.',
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
  if (!Number.isSafeInteger(Number(now)) || Number(now) < 0) throw new TypeError('A valid payment evaluation time is required');
  const quoteExpiry = Number(order.quote_expires_at);
  const quoteExpired = !Number.isSafeInteger(quoteExpiry) || quoteExpiry <= Number(now);
  if (order.payment_status === 'PAID') return { code: 'ALREADY_PAID' };
  if (order.payment_status === 'PENDING' && quoteExpired) return { code: 'EXPIRED_EXISTING_PAYMENT' };
  if (order.payment_initialization_state === 'READY' && order.payment_authorization_url) {
    if (!/^https:\/\/checkout\.paystack\.com\//i.test(String(order.payment_authorization_url))) {
      return { code: 'EXISTING_PAYMENT_LINK_INVALID' };
    }
    return { code: 'EXISTING_LINK_READY', authorizationUrl: order.payment_authorization_url, quoteExpired };
  }
  if (order.payment_initialization_state === 'PROCESSING' || order.payment_initialization_state === 'UNCERTAIN') {
    return { code: 'INITIALIZATION_UNCERTAIN' };
  }
  if (order.status !== 'ACCEPTED_BY_RESTAURANT' || order.payment_status !== 'NOT_STARTED') {
    return { code: 'ORDER_NOT_READY' };
  }
  if (quoteExpired) return { code: 'QUOTE_EXPIRED' };
  const restaurantShare = Number(order.item_price_cents);
  const courierShare = Number(order.courier_amount_cents);
  const total = Number(order.customer_total_cents);
  const platformShare = total - restaurantShare - courierShare;
  if (!Number.isSafeInteger(restaurantShare) || restaurantShare <= 0 ||
      !Number.isSafeInteger(courierShare) || courierShare <= 0 ||
      !Number.isSafeInteger(total) || total <= 0 ||
      !Number.isSafeInteger(platformShare) || platformShare < 0) {
    return { code: 'ORDER_AMOUNT_INVALID' };
  }
  if (!/^ACCT_[A-Za-z0-9]{6,}$/.test(String(order.paystack_subaccount_code || '')) ||
      !/^ACCT_[A-Za-z0-9]{6,}$/.test(String(courierSubaccount || '')) ||
      order.paystack_subaccount_code === courierSubaccount) {
    return { code: 'PAYOUT_ACCOUNTS_MISSING' };
  }
  return {
    code: 'READY_TO_CLAIM',
    restaurantSubaccount: order.paystack_subaccount_code,
    courierSubaccount,
    expectedRestaurantShareCents: restaurantShare,
    expectedCourierShareCents: courierShare,
    expectedPlatformShareCents: platformShare
  };
}
