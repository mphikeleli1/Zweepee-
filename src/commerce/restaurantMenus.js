const clean = (value) => String(value || '').trim();
const MAX_MENU_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SEARCH_FILLER = new Set(['a', 'an', 'the', 'i', 'me', 'my', 'we', 'us', 'get', 'order', 'buy', 'want', 'need', 'like', 'give', 'send', 'some', 'please', 'pls', 'from', 'at', 'for', 'to', 'and', 'can', 'could', 'would', 'you', 'of', 'on', 'in', 'with', 'meal', 'food']);
const searchTokens = (value) => String(value || '').toLowerCase().split(/[^a-z0-9]+/).filter(token => token && !SEARCH_FILLER.has(token));

function normalizePaystackTransactionId(value) {
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    return String(value);
  }
  const id = String(value ?? '').trim();
  if (!/^[1-9][0-9]{0,19}$/.test(id)) return null;
  try { return BigInt(id) <= 18446744073709551615n ? id : null; }
  catch { return null; }
}

export function parseRestaurantMenu(text) {
  const items = [];
  for (const line of String(text || '').split(/[\n;]+/)) {
    const normalizedLine = line.trim();
    // A negative price must never be reinterpreted as a positive number.
    if (/(?:-|:|—)\s*R?\s*-\s*\d/i.test(normalizedLine)) continue;
    const match = normalizedLine.match(/^(.+?)\s*(?:-|:|—)\s*R?\s*([0-9]+(?:[.,][0-9]{1,2})?)$/i)
      || line.trim().match(/^(.+?)\s+R\s*([0-9]+(?:[.,][0-9]{1,2})?)$/i);
    if (!match) continue;
    const name = clean(match[1]).replace(/^[•*-]\s*/, '');
    const price = Number(match[2].replace(',', '.'));
    if (!name || !Number.isFinite(price) || price <= 0 || price > 100000) continue;
    items.push({ id: `menu_${items.length + 1}`, name, priceCents: Math.round(price * 100), category: 'Food' });
  }
  return items.filter((item, index, all) => all.findIndex(other => other.name.toLowerCase() === item.name.toLowerCase()) === index);
}

export class RestaurantMenuService {
  constructor(db) { this.db = db; }

  async getOwnerMenu(ownerPhone) {
    if (!this.db) return null;
    const row = await this.db.prepare(`SELECT restaurant_name, items_json, status, pickup_address FROM restaurant_menus WHERE owner_phone=? LIMIT 1`)
      .bind(String(ownerPhone)).first();
    if (!row) return null;
    let items = [];
    try { items = JSON.parse(row.items_json || '[]'); } catch {}
    return { restaurantName: row.restaurant_name, items, status: row.status, pickupAddress: row.pickup_address || null };
  }

  async setPaystackSubaccount(ownerPhone, subaccountCode) {
    const code = clean(subaccountCode);
    if (!this.db || !/^ACCT_[A-Za-z0-9]{6,}$/.test(code)) return false;
    const result = await this.db.prepare('UPDATE restaurant_menus SET paystack_subaccount_code=?, updated_at=? WHERE owner_phone=?')
      .bind(code, Date.now(), String(ownerPhone)).run();
    return Number(result?.meta?.changes || 0) > 0;
  }

  async getCustomerOrder(orderId, customerPhone) {
    if (!this.db) return null;
    return this.db.prepare(`SELECT o.*, m.paystack_subaccount_code, m.owner_phone
      FROM restaurant_orders o JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
      WHERE o.order_id=? AND o.customer_phone=? LIMIT 1`)
      .bind(String(orderId), String(customerPhone)).first();
  }

  async claimRestaurantOrderNotification(orderId) {
    if (!this.db || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET restaurant_notification_state='PROCESSING', restaurant_notification_attempted_at=?, updated_at=?
      WHERE order_id=? AND restaurant_notification_state='PENDING'`)
      .bind(Date.now(), Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishRestaurantOrderNotification(orderId, state, reason = null) {
    if (!this.db || !['SENT','UNCERTAIN','REJECTED'].includes(state)) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET restaurant_notification_state=?, restaurant_notification_error=?, updated_at=?
      WHERE order_id=? AND restaurant_notification_state='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async expireUnpaidOrders(now = Date.now()) {
    if (!this.db || !Number.isSafeInteger(Number(now)) || Number(now) <= 0) return 0;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET status='EXPIRED',
          restaurant_notification_state=CASE WHEN restaurant_notification_state='PENDING' THEN 'REJECTED' ELSE restaurant_notification_state END,
          restaurant_notification_error=CASE WHEN restaurant_notification_state='PENDING'
            THEN 'ORDER_EXPIRED_BEFORE_RESTAURANT_NOTIFICATION' ELSE restaurant_notification_error END,
          food_expiry_customer_notice_state='PENDING',
          food_expiry_owner_notice_state='PENDING',
          updated_at=?
      WHERE order_id IN (
        SELECT order_id FROM restaurant_orders
        WHERE status IN ('PENDING_RESTAURANT','ACCEPTED_BY_RESTAURANT')
          AND payment_status='NOT_STARTED'
          AND payment_initialization_state='NOT_STARTED'
          AND quote_expires_at<=?
        ORDER BY quote_expires_at ASC LIMIT 100
      )
        AND status IN ('PENDING_RESTAURANT','ACCEPTED_BY_RESTAURANT')
        AND payment_status='NOT_STARTED'
        AND payment_initialization_state='NOT_STARTED'
        AND quote_expires_at<=?`)
      .bind(Number(now), Number(now), Number(now)).run();
    return Number(result?.meta?.changes || 0);
  }

  async claimFoodExpiryNotice(orderId, recipient) {
    const column = recipient === 'customer' ? 'food_expiry_customer_notice_state'
      : recipient === 'owner' ? 'food_expiry_owner_notice_state' : null;
    if (!this.db || !column || !String(orderId || '').trim()) return false;
    const now = Date.now();
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET ${column}='PROCESSING', updated_at=?
      WHERE order_id=?
        AND ((status='EXPIRED' AND payment_status='NOT_STARTED')
          OR (status='PAYMENT_PENDING' AND payment_status='PENDING' AND quote_expires_at<=?))
        AND ${column}='PENDING'`)
      .bind(now, String(orderId), now).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishFoodExpiryNotice(orderId, recipient, state, reason = null) {
    const column = recipient === 'customer' ? 'food_expiry_customer_notice_state'
      : recipient === 'owner' ? 'food_expiry_owner_notice_state' : null;
    const errorColumn = recipient === 'customer' ? 'food_expiry_customer_notice_error'
      : recipient === 'owner' ? 'food_expiry_owner_notice_error' : null;
    if (!this.db || !column || !['SENT','UNCERTAIN','REJECTED'].includes(state) || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET ${column}=?, ${errorColumn}=?, updated_at=?
      WHERE order_id=? AND ${column}='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async claimPaymentInitialization({
    orderId, customerPhone, email, reference, restaurantSubaccount, courierSubaccount,
    expectedRestaurantShareCents, expectedCourierShareCents, expectedPlatformShareCents
  }) {
    const restaurantShare = Number(expectedRestaurantShareCents);
    const courierShare = Number(expectedCourierShareCents);
    const platformShare = Number(expectedPlatformShareCents);
    const total = restaurantShare + courierShare + platformShare;
    if (!this.db || !String(orderId || '').trim() || !String(customerPhone || '').trim() ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '')) ||
        !/^mrai-food-[A-Za-z0-9_-]{1,80}$/.test(String(reference || '')) ||
        !/^ACCT_[A-Za-z0-9]{6,}$/.test(String(restaurantSubaccount || '')) ||
        !/^ACCT_[A-Za-z0-9]{6,}$/.test(String(courierSubaccount || '')) ||
        restaurantSubaccount === courierSubaccount ||
        !Number.isSafeInteger(restaurantShare) || restaurantShare <= 0 ||
        !Number.isSafeInteger(courierShare) || courierShare <= 0 ||
        !Number.isSafeInteger(platformShare) || platformShare < 0 ||
        !Number.isSafeInteger(total) || total <= 0) return false;
    const now = Date.now();
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET payment_reference=?, customer_email=?, paystack_restaurant_subaccount_code=?,
          paystack_courier_subaccount_code=?, expected_restaurant_share_cents=?,
          expected_courier_share_cents=?, expected_platform_share_cents=?,
          payment_split_state='UNVERIFIED', payment_status='PENDING', status='PAYMENT_PENDING',
          payment_initialization_state='PROCESSING', payment_initialization_error=NULL, updated_at=?
      WHERE order_id=? AND customer_phone=? AND customer_total_cents=?
        AND status='ACCEPTED_BY_RESTAURANT' AND payment_status='NOT_STARTED'
        AND payment_initialization_state='NOT_STARTED' AND quote_expires_at>?
        AND payment_reference IS NULL`)
      .bind(String(reference), String(email).toLowerCase(), String(restaurantSubaccount),
        String(courierSubaccount), restaurantShare, courierShare, platformShare, now,
        String(orderId), String(customerPhone), total, now).run();
    return Number(result?.meta?.changes || 0) === 1;
  }
  async markPaymentInitializationUncertain(orderId, reason = 'PAYSTACK_INITIALIZATION_OUTCOME_UNKNOWN') {
    if (!this.db || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET payment_initialization_state='UNCERTAIN', payment_initialization_error=?, updated_at=?
      WHERE order_id=? AND payment_initialization_state='PROCESSING'`)
      .bind(String(reason).slice(0, 120), Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async savePaymentInitialization({
    orderId, customerPhone, email, reference, authorizationUrl,
    restaurantSubaccount, courierSubaccount,
    expectedRestaurantShareCents, expectedCourierShareCents, expectedPlatformShareCents
  }) {
    const restaurantShare = Number(expectedRestaurantShareCents);
    const courierShare = Number(expectedCourierShareCents);
    const platformShare = Number(expectedPlatformShareCents);
    if (!this.db || !/^https:\/\/checkout\.paystack\.com\//i.test(String(authorizationUrl || '')) ||
        !String(reference || '').trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '')) ||
        !/^ACCT_[A-Za-z0-9]{6,}$/.test(String(restaurantSubaccount || '')) ||
        !/^ACCT_[A-Za-z0-9]{6,}$/.test(String(courierSubaccount || '')) ||
        restaurantSubaccount === courierSubaccount ||
        !Number.isSafeInteger(restaurantShare) || restaurantShare <= 0 ||
        !Number.isSafeInteger(courierShare) || courierShare <= 0 ||
        !Number.isSafeInteger(platformShare) || platformShare < 0) {
      throw new TypeError('Valid Paystack subaccounts and exact integer split shares are required.');
    }
    const total = restaurantShare + courierShare + platformShare;
    if (!Number.isSafeInteger(total) || total <= 0) {
      throw new TypeError('Paystack split shares exceed the supported amount.');
    }
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET payment_authorization_url=?, payment_initialization_state='READY', updated_at=?
      WHERE order_id=? AND customer_phone=? AND customer_total_cents=?
        AND payment_reference=? AND customer_email=?
        AND paystack_restaurant_subaccount_code=? AND paystack_courier_subaccount_code=?
        AND expected_restaurant_share_cents=? AND expected_courier_share_cents=?
        AND expected_platform_share_cents=? AND status='PAYMENT_PENDING'
        AND payment_status='PENDING' AND payment_split_state='UNVERIFIED'
        AND payment_initialization_state='PROCESSING' AND quote_expires_at>?`)
      .bind(String(authorizationUrl), Date.now(), String(orderId), String(customerPhone), total,
        String(reference), String(email).toLowerCase(), String(restaurantSubaccount),
        String(courierSubaccount), restaurantShare, courierShare, platformShare, Date.now()).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async getOrderByPaymentReference(reference) {
    if (!this.db) return null;
    return this.db.prepare(`SELECT o.*, m.owner_phone FROM restaurant_orders o
      JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
      WHERE o.payment_reference=? LIMIT 1`)
      .bind(String(reference)).first();
  }

  async markPaymentVerified({ reference, amountCents, eventId, providerTransactionId, paidAt = Date.now(),
    actualRestaurantShareCents, actualCourierShareCents, actualIntegrationShareCents,
    actualPaystackShareCents, paystackFeeCents = null }) {
    const actualRestaurant = Number(actualRestaurantShareCents);
    const actualCourier = Number(actualCourierShareCents);
    const actualIntegration = Number(actualIntegrationShareCents);
    const actualPaystack = Number(actualPaystackShareCents);
    const fee = paystackFeeCents === null || paystackFeeCents === undefined ? null : Number(paystackFeeCents);
    const transactionId = normalizePaystackTransactionId(providerTransactionId);
    if (!this.db || !Number.isSafeInteger(Number(amountCents)) || Number(amountCents) <= 0 || !eventId ||
        !Number.isSafeInteger(actualRestaurant) || actualRestaurant <= 0 ||
        !Number.isSafeInteger(actualCourier) || actualCourier <= 0 ||
        !Number.isSafeInteger(actualIntegration) || actualIntegration < 0 ||
        !Number.isSafeInteger(actualPaystack) || actualPaystack < 0 ||
        (fee !== null && (!Number.isSafeInteger(fee) || fee < 0))) {
      return { updated: false, reason: 'INVALID_PAYMENT_SETTLEMENT' };
    }
    const row = await this.getOrderByPaymentReference(reference);
    if (!row) return { updated: false, reason: 'ORDER_NOT_FOUND' };
    if (Number(row.customer_total_cents) !== Number(amountCents)) return { updated: false, reason: 'AMOUNT_MISMATCH' };
    if (actualRestaurant !== Number(row.expected_restaurant_share_cents) ||
        actualCourier !== Number(row.expected_courier_share_cents) ||
        actualIntegration + actualPaystack !== Number(row.expected_platform_share_cents) ||
        actualRestaurant + actualCourier + actualIntegration + actualPaystack !== Number(amountCents)) {
      return { updated: false, reason: 'SETTLEMENT_SPLIT_MISMATCH' };
    }
    if (row.payment_status === 'PAID' || row.status === 'PAID' || row.status === 'COURIER_BOOKED' || row.status === 'DELIVERED') {
      return { updated: false, duplicate: true, reason: 'ALREADY_PAID', order: row };
    }
    if (row.status !== 'PAYMENT_PENDING' || row.payment_status !== 'PENDING') {
      return { updated: false, reason: 'ORDER_NOT_PAYABLE' };
    }
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET payment_status='PAID', payment_split_state='VERIFIED',
          actual_restaurant_share_cents=?, actual_courier_share_cents=?,
          actual_integration_share_cents=?, actual_paystack_share_cents=?,
          paystack_fee_cents=?, fee_reconciliation_state=?, paystack_transaction_id=?, settlement_reconciliation_state=?,
          payment_event_id=?, paid_at=?, status='PAID', updated_at=?
      WHERE order_id=? AND payment_reference=? AND status='PAYMENT_PENDING'
        AND payment_status='PENDING' AND payment_split_state='UNVERIFIED' AND customer_total_cents=?`)
      .bind(actualRestaurant, actualCourier, actualIntegration, actualPaystack, fee,
        fee === null ? 'UNKNOWN' : 'REPORTED', transactionId, transactionId ? 'NOT_CHECKED' : 'UNKNOWN',
        String(eventId), Number(paidAt), Date.now(),
        row.order_id, String(reference), Number(amountCents)).run();
    if (Number(result?.meta?.changes || 0) !== 1) return { updated: false, duplicate: true, reason: 'PAYMENT_RACE' };
    return { updated: true, order: { ...row, payment_status: 'PAID', status: 'PAID' } };
  }

  async markPaymentSplitMismatch({ reference, amountCents, eventId, providerTransactionId, paidAt = Date.now(),
    actualRestaurantShareCents = null, actualCourierShareCents = null,
    actualIntegrationShareCents = null, actualPaystackShareCents = null, paystackFeeCents = null }) {
    const observed = value => value === null || value === undefined || value === ''
      ? null : Number.isSafeInteger(Number(value)) && Number(value) >= 0 ? Number(value) : null;
    const actualRestaurant = observed(actualRestaurantShareCents);
    const actualCourier = observed(actualCourierShareCents);
    const actualIntegration = observed(actualIntegrationShareCents);
    const actualPaystack = observed(actualPaystackShareCents);
    const fee = paystackFeeCents === null || paystackFeeCents === undefined ? null : observed(paystackFeeCents);
    const transactionId = normalizePaystackTransactionId(providerTransactionId);
    if (!this.db || !Number.isSafeInteger(Number(amountCents)) || Number(amountCents) <= 0 || !eventId) {
      return { updated: false, reason: 'INVALID_PAYMENT' };
    }
    const row = await this.getOrderByPaymentReference(reference);
    if (!row) return { updated: false, reason: 'ORDER_NOT_FOUND' };
    if (Number(row.customer_total_cents) !== Number(amountCents)) {
      return { updated: false, reason: 'AMOUNT_MISMATCH' };
    }
    if (row.payment_status !== 'PENDING' || row.status !== 'PAYMENT_PENDING') {
      return { updated: false, reason: 'ORDER_NOT_PAYABLE' };
    }
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET payment_status='PAID', payment_split_state='MISMATCH',
          actual_restaurant_share_cents=?, actual_courier_share_cents=?,
          actual_integration_share_cents=?, actual_paystack_share_cents=?,
          paystack_fee_cents=?, fee_reconciliation_state=?, paystack_transaction_id=?, settlement_reconciliation_state=?,
          payment_event_id=?, paid_at=?, status='PAID',
          courier_booking_state='UNCERTAIN',
          courier_booking_error='PAYSTACK_SPLIT_MISMATCH',
          updated_at=?
      WHERE order_id=? AND payment_reference=? AND status='PAYMENT_PENDING'
        AND payment_status='PENDING' AND payment_split_state='UNVERIFIED' AND customer_total_cents=?`)
      .bind(actualRestaurant, actualCourier, actualIntegration, actualPaystack, fee,
        fee === null ? 'UNKNOWN' : 'REPORTED', transactionId, transactionId ? 'NOT_CHECKED' : 'UNKNOWN',
        String(eventId), Number(paidAt), Date.now(),
        row.order_id, String(reference), Number(amountCents)).run();
    if (Number(result?.meta?.changes || 0) !== 1) {
      return { updated: false, reason: 'PAYMENT_RACE' };
    }
    return { updated: true, order: { ...row, payment_status: 'PAID',
      payment_split_state: 'MISMATCH', status: 'PAID',
      courier_booking_state: 'UNCERTAIN' } };
  }

  async claimCourierBooking(orderId) {
    if (!this.db || !String(orderId || '').trim()) return false;
    const now = Date.now();
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_state='PROCESSING', courier_booking_attempted_at=?,
          courier_booking_attempt_count=courier_booking_attempt_count+1, updated_at=?
      WHERE order_id=? AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED'
        AND courier_booking_id IS NULL AND courier_booking_state='NOT_STARTED'
        AND courier_booking_attempt_count < 3`)
      .bind(now, now, String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async getCourierBookingAttemptCount(orderId) {
    if (!this.db || !String(orderId || '').trim()) return null;
    const row = await this.db.prepare('SELECT courier_booking_attempt_count FROM restaurant_orders WHERE order_id=? LIMIT 1')
      .bind(String(orderId)).first();
    const count = Number(row?.courier_booking_attempt_count);
    return Number.isSafeInteger(count) && count >= 0 ? count : null;
  }

  async markCourierBookingRetryExhausted(orderId) {
    if (!this.db || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_state='REJECTED', courier_booking_error='COURIER_RETRY_LIMIT_REACHED', updated_at=?
      WHERE order_id=? AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED' AND courier_booking_id IS NULL
        AND courier_booking_state='PROCESSING' AND courier_booking_attempt_count >= 3`)
      .bind(Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async markCourierBookingUncertain(orderId, reason = 'PROVIDER_OUTCOME_UNKNOWN') {
    if (!this.db || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_state='UNCERTAIN', courier_booking_error=?, updated_at=?
      WHERE order_id=? AND courier_booking_state='PROCESSING' AND courier_booking_id IS NULL`)
      .bind(String(reason).slice(0, 120), Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async markCourierBookingRejected(orderId, reason = 'PROVIDER_REJECTED') {
    if (!this.db || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_state='REJECTED', courier_booking_error=?, updated_at=?
      WHERE order_id=? AND courier_booking_state='PROCESSING' AND courier_booking_id IS NULL`)
      .bind(String(reason).slice(0, 120), Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  // Re-open only when the trusted courier adapter explicitly proves that no
  // booking was created. Ambiguous outcomes must remain quarantined.
  async releaseCourierBookingForSafeRetry(orderId) {
    if (!this.db || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_state='NOT_STARTED', courier_booking_attempted_at=NULL,
          courier_booking_error='PROVIDER_CONFIRMED_NO_BOOKING_RETRYABLE', updated_at=?
      WHERE order_id=? AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED'
        AND courier_booking_id IS NULL AND courier_booking_state IN ('PROCESSING','UNCERTAIN')
        AND courier_booking_attempt_count < 3`)
      .bind(Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async recordCourierBooking({ orderId, bookingId, trackingUrl, etaMinutes }) {
    if (!this.db || !String(bookingId || '').trim() || !Number.isSafeInteger(etaMinutes) || etaMinutes <= 0) {
      return { updated: false, reason: 'INVALID_BOOKING' };
    }
    const safeTracking = /^https:\/\//i.test(String(trackingUrl || '')) ? String(trackingUrl) : null;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_id=?, courier_tracking_url=?, courier_eta_minutes=?,
          delivery_status='BOOKED', courier_booking_state='BOOKED', courier_booking_error=NULL,
          status='COURIER_BOOKED', updated_at=?
      WHERE order_id=? AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED'
        AND courier_booking_id IS NULL AND courier_booking_state='PROCESSING'`)
      .bind(String(bookingId), safeTracking, etaMinutes, Date.now(), String(orderId)).run();
    return { updated: Number(result?.meta?.changes || 0) === 1 };
  }

  async claimCourierBookingNotice(orderId, recipient) {
    const column = recipient === 'customer' ? 'courier_booking_customer_notice_state'
      : recipient === 'owner' ? 'courier_booking_owner_notice_state' : null;
    if (!this.db || !column || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET ${column}='PROCESSING', ${recipient === 'customer' ? 'courier_booking_customer_notice_error' : 'courier_booking_owner_notice_error'}=NULL, updated_at=?
      WHERE order_id=? AND courier_booking_id IS NOT NULL AND ${column}='PENDING'`)
      .bind(Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishCourierBookingNotice(orderId, recipient, state, reason = null) {
    const column = recipient === 'customer' ? 'courier_booking_customer_notice_state'
      : recipient === 'owner' ? 'courier_booking_owner_notice_state' : null;
    if (!this.db || !column || !['SENT','UNCERTAIN','REJECTED'].includes(state) || !String(orderId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET ${column}=?, ${recipient === 'customer' ? 'courier_booking_customer_notice_error' : 'courier_booking_owner_notice_error'}=?, updated_at=?
      WHERE order_id=? AND ${column}='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async claimCourierFailureNotice(orderId, recipient) {
    const column = recipient === 'customer' ? 'courier_failure_customer_notice_state'
      : recipient === 'owner' ? 'courier_failure_owner_notice_state' : null;
    if (!this.db || !column || !String(orderId || '').trim()) return false;
    const errorColumn = recipient === 'customer' ? 'courier_failure_customer_notice_error' : 'courier_failure_owner_notice_error';
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET ${column}='PROCESSING', ${errorColumn}=NULL, updated_at=?
      WHERE order_id=? AND courier_booking_state IN ('REJECTED','UNCERTAIN') AND ${column}='PENDING'`)
      .bind(Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishCourierFailureNotice(orderId, recipient, state, reason = null) {
    const column = recipient === 'customer' ? 'courier_failure_customer_notice_state'
      : recipient === 'owner' ? 'courier_failure_owner_notice_state' : null;
    if (!this.db || !column || !['SENT','UNCERTAIN','REJECTED'].includes(state) || !String(orderId || '').trim()) return false;
    const errorColumn = recipient === 'customer' ? 'courier_failure_customer_notice_error' : 'courier_failure_owner_notice_error';
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET ${column}=?, ${errorColumn}=?, updated_at=?
      WHERE order_id=? AND ${column}='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async updateCourierStatus({ bookingId, status }) {
    const allowed = { PICKED_UP: 1, IN_TRANSIT: 2, DELIVERED: 3, FAILED: 4 };
    const normalized = String(status || '').toUpperCase();
    if (!this.db || !allowed[normalized]) return { updated: false, reason: 'INVALID_STATUS' };
    const row = await this.db.prepare('SELECT order_id, delivery_status FROM restaurant_orders WHERE courier_booking_id=? LIMIT 1')
      .bind(String(bookingId)).first();
    if (!row) return { updated: false, reason: 'BOOKING_NOT_FOUND' };
    const current = allowed[String(row.delivery_status || '').toUpperCase()] || 0;
    if (row.delivery_status === 'DELIVERED' || allowed[normalized] < current) {
      return { updated: false, reason: 'STATUS_REGRESSION' };
    }
    if (allowed[normalized] === current) return { updated: false, reason: 'DUPLICATE_STATUS' };
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET delivery_status=?, status=?, delivered_at=CASE WHEN ?='DELIVERED' THEN ? ELSE delivered_at END, updated_at=?
      WHERE courier_booking_id=? AND delivery_status=?`)
      .bind(normalized, normalized === 'FAILED' ? 'DELIVERY_FAILED' : normalized,
        normalized, Date.now(), Date.now(), String(bookingId), row.delivery_status).run();
    return { updated: Number(result?.meta?.changes || 0) === 1, orderId: row.order_id };
  }

  async updatePickupAddress(ownerPhone, pickupAddress) {
    const address = clean(pickupAddress);
    if (!this.db || address.length < 8 || address.length > 240) return false;
    const result = await this.db.prepare('UPDATE restaurant_menus SET pickup_address=?, updated_at=? WHERE owner_phone=?')
      .bind(address, Date.now(), String(ownerPhone)).run();
    return Number(result?.meta?.changes || 0) > 0;
  }

  async setRestaurantStatus(ownerPhone, status) {
    if (!this.db || !['ACTIVE', 'PAUSED'].includes(status)) return false;
    const result = await this.db.prepare('UPDATE restaurant_menus SET status=?, updated_at=? WHERE owner_phone=?')
      .bind(status, Date.now(), String(ownerPhone)).run();
    return Number(result?.meta?.changes || 0) > 0;
  }

  async updateMenuItem(ownerPhone, itemQuery, mutate) {
    if (!this.db) return { updated: false, itemName: null };
    const owner = String(ownerPhone || '').trim();
    const query = String(itemQuery || '').toLowerCase().trim();
    if (!owner || !query) return { updated: false, ambiguous: false, itemName: null };
    // Optimistic compare-and-set: never overwrite another owner's concurrent
    // price/stock edit with a stale JSON snapshot.
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const row = await this.db.prepare(
        'SELECT items_json FROM restaurant_menus WHERE owner_phone=? LIMIT 1'
      ).bind(owner).first();
      if (!row) return { updated: false, itemName: null };
      const original = String(row.items_json || '[]');
      let items;
      try { items = JSON.parse(original); } catch { return { updated: false, itemName: null }; }
      if (!Array.isArray(items)) return { updated: false, itemName: null };
      const exact = items.filter(entry => String(entry?.name || '').toLowerCase() === query);
      const matches = exact.length ? exact : items.filter(entry =>
        String(entry?.name || '').toLowerCase().includes(query) && query.length >= 3);
      if (matches.length !== 1) return { updated: false, ambiguous: matches.length > 1, itemName: null };
      const item = matches[0];
      const extra = mutate(item);
      const updatedJson = JSON.stringify(items);
      const now = Date.now();
      const result = await this.db.prepare(
        'UPDATE restaurant_menus SET items_json=?, confirmed_at=COALESCE(?, confirmed_at), updated_at=? WHERE owner_phone=? AND items_json=?'
      ).bind(updatedJson, extra.confirmedAt ?? null, now, owner, original).run();
      if (Number(result?.meta?.changes || 0) === 1) {
        return { updated: true, ambiguous: false, itemName: item.name, ...extra };
      }
    }
    return { updated: false, ambiguous: false, conflict: true, reason: 'CONCURRENT_MENU_UPDATE' };
  }

  async updateItemAvailability(ownerPhone, itemQuery, available) {
    if (typeof available !== 'boolean') throw new TypeError('Availability must be an explicit boolean.');
    return this.updateMenuItem(ownerPhone, itemQuery, item => {
      item.available = available;
      return {};
    });
  }

  async updateItemPrice(ownerPhone, itemQuery, priceCents) {
    if (!Number.isSafeInteger(priceCents) || priceCents <= 0 || priceCents > 10000000) {
      throw new TypeError('A valid positive price in cents is required.');
    }
    return this.updateMenuItem(ownerPhone, itemQuery, item => {
      item.priceCents = priceCents;
      return { priceCents, confirmedAt: Date.now() };
    });
  }

  /**
   * Publish a reviewed menu and consume its exact approval in one D1 batch.
   * The menu write is conditional on the live action-bound reservation; the
   * reservation is deleted only after the exact menu version exists. D1 batch
   * runs transactionally, so a crash cannot commit only one half.
   */
  async saveConfirmedMenuWithApproval({
    ownerPhone, restaurantName, items, pickupAddress = null,
    approvalId, payloadHash, expiresAt
  }) {
    if (!this.db || typeof this.db.batch !== 'function') {
      throw new Error('Atomic restaurant approval storage is unavailable.');
    }
    const rawOwner = String(ownerPhone || '').trim();
    const actorMatch = rawOwner.match(/^(\\+?\\d{10,15})(?:@(c\\.us|s\\.whatsapp\\.net))?$/i);
    if (!actorMatch || !String(approvalId || '').trim() ||
        !/^[a-f0-9]{64}$/i.test(String(payloadHash || '')) ||
        !Number.isFinite(Number(expiresAt)) || Number(expiresAt) <= Date.now() ||
        !String(restaurantName || '').trim() || !Array.isArray(items) || items.length === 0 ||
        items.some(item => !String(item?.name || '').trim() ||
          !Number.isInteger(item?.priceCents) || item.priceCents <= 0)) {
      throw new Error('The reviewed menu or its approval is invalid or expired.');
    }
    const actorId = actorMatch[1].replace(/^\\+/, '');
    const now = Date.now();
    const id = `rest_${actorId}`;
    const itemsJson = JSON.stringify(items);
    const address = pickupAddress || null;
    const writeMenu = this.db.prepare(`
      INSERT INTO restaurant_menus
        (restaurant_id, owner_phone, restaurant_name, items_json, status, confirmed_at, updated_at, pickup_address)
      SELECT ?, ?, ?, ?, 'ACTIVE', ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM mrai_action_approval_locks
        WHERE user_id = ? AND approval_id = ? AND domain = 'RESTAURANT_MENU'
          AND action = 'PUBLISH_RESTAURANT_MENU' AND resource_id = ?
          AND payload_hash = ? AND expires_at > ?
      )
      ON CONFLICT(owner_phone) DO UPDATE SET
        restaurant_name=excluded.restaurant_name,
        items_json=excluded.items_json,
        pickup_address=COALESCE(excluded.pickup_address, restaurant_menus.pickup_address),
        status='ACTIVE', confirmed_at=excluded.confirmed_at, updated_at=excluded.updated_at
    `).bind(
      id, rawOwner, restaurantName, itemsJson, now, now, address,
      actorId, approvalId, approvalId, payloadHash, now
    );
    const consumeApproval = this.db.prepare(`
      DELETE FROM mrai_action_approval_locks
      WHERE user_id = ? AND approval_id = ? AND domain = 'RESTAURANT_MENU'
        AND action = 'PUBLISH_RESTAURANT_MENU' AND resource_id = ?
        AND payload_hash = ? AND expires_at > ?
        AND EXISTS (
          SELECT 1 FROM restaurant_menus
          WHERE owner_phone = ? AND restaurant_name = ? AND items_json = ?
            AND status = 'ACTIVE' AND confirmed_at = ? AND updated_at = ?
        )
    `).bind(
      actorId, approvalId, approvalId, payloadHash, now,
      rawOwner, restaurantName, itemsJson, now, now
    );
    const results = await this.db.batch([writeMenu, consumeApproval]);
    const written = Number(results?.[0]?.meta?.changes || 0) === 1;
    const consumed = Number(results?.[1]?.meta?.changes || 0) === 1;
    if (!written || !consumed) {
      // A missing/mismatched reservation must never be reported as published.
      // If D1 reports an impossible partial result, fail closed for operator
      // reconciliation rather than retrying or claiming success.
      throw new Error('MENU_APPROVAL_OR_ATOMIC_PUBLICATION_NOT_CONFIRMED');
    }
    return { restaurantId: id, confirmedAt: now };
  }

  async saveConfirmedMenu({ ownerPhone, restaurantName, items, pickupAddress = null }) {
    if (!this.db) throw new Error('Restaurant menu storage is not configured.');
    if (!String(ownerPhone || '').trim() || !String(restaurantName || '').trim() ||
        !Array.isArray(items) || items.length === 0 ||
        items.some(item => !String(item?.name || '').trim() || !Number.isInteger(item?.priceCents) || item.priceCents <= 0)) {
      throw new Error('A restaurant name and at least one valid, priced menu item are required.');
    }
    const now = Date.now();
    const id = `rest_${String(ownerPhone).replace(/\D/g, '')}`;
    await this.db.prepare(`INSERT INTO restaurant_menus (restaurant_id, owner_phone, restaurant_name, items_json, status, confirmed_at, updated_at, pickup_address)
      VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
      ON CONFLICT(owner_phone) DO UPDATE SET restaurant_name=excluded.restaurant_name, items_json=excluded.items_json,
      pickup_address=COALESCE(excluded.pickup_address, restaurant_menus.pickup_address),
      status='ACTIVE', confirmed_at=excluded.confirmed_at, updated_at=excluded.updated_at`)
      .bind(id, String(ownerPhone), restaurantName, JSON.stringify(items), now, now, pickupAddress).run();
    return { restaurantId: id, confirmedAt: now };
  }


  async createPendingOrder(order) {
    if (!this.db) throw new Error('Restaurant order storage is not configured.');
    const items = Array.isArray(order?.items) ? order.items : [{
      id: 'legacy-single-item', name: order?.itemName, priceCents: order?.itemPriceCents, quantity: 1
    }];
    const validItems = items.length > 0 && items.length <= 20 && items.every(item =>
      String(item?.name || '').trim().length > 0 &&
      Number.isSafeInteger(item?.priceCents) && item.priceCents > 0 &&
      (item?.quantity === undefined || item.quantity === 1));
    const itemSubtotalCents = validItems ? items.reduce((sum, item) => sum + item.priceCents, 0) : 0;
    if (!String(order?.orderId || '').trim() || !String(order?.transactionId || '').trim() ||
        !String(order?.customerPhone || '').trim() || !String(order?.restaurantId || '').trim() ||
        !String(order?.deliveryAddress || '').trim() || !String(order?.pickupAddress || '').trim() ||
        !String(order?.courierProvider || '').trim() || !String(order?.courierQuoteId || '').trim() ||
        !validItems || !Number.isSafeInteger(itemSubtotalCents) || itemSubtotalCents <= 0 ||
        Number(order.itemPriceCents) !== itemSubtotalCents ||
        !Number.isSafeInteger(order.courierAmountCents) || order.courierAmountCents <= 0 ||
        !Number.isSafeInteger(order.customerTotalCents) ||
        order.customerTotalCents !== itemSubtotalCents + order.courierAmountCents +
          Math.round(order.courierAmountCents * (itemSubtotalCents < 10000 ? 10 : 20) / 100) ||
        !Number.isFinite(Number(order.quoteExpiresAt)) || Number(order.quoteExpiresAt) <= Date.now()) {
      throw new TypeError('A complete one-restaurant basket and unexpired live courier quote are required.');
    }
    const restaurant = await this.db.prepare(
      "SELECT owner_phone, restaurant_name, status, items_json, confirmed_at, pickup_address FROM restaurant_menus WHERE restaurant_id=? LIMIT 1"
    ).bind(String(order.restaurantId)).first();
    if (!restaurant || restaurant.status !== 'ACTIVE' || !restaurant.owner_phone) {
      throw new Error('The restaurant is not active or has no authorised WhatsApp contact.');
    }
    if (String(restaurant.pickup_address || '') !== String(order.pickupAddress) ||
        !Number.isFinite(Number(restaurant.confirmed_at)) ||
        Date.now() - Number(restaurant.confirmed_at) > MAX_MENU_AGE_MS) {
      throw new Error('The restaurant address or menu confirmation is stale. A fresh quote is required.');
    }
    let currentMenu;
    try { currentMenu = JSON.parse(restaurant.items_json || '[]'); } catch { currentMenu = null; }
    if (!Array.isArray(currentMenu) || !items.every(item => currentMenu.some(current =>
      (String(current?.id || '') === String(item.id || '') || `${order.restaurantId}_${String(current?.id || '')}` === String(item.id || '')) &&
      String(current?.name || '').trim() === String(item.name).trim() &&
      Number(current?.priceCents) === item.priceCents && current?.available !== false))) {
      throw new Error('One or more restaurant items changed or became unavailable. A fresh basket is required.');
    }
    const now = Date.now();
    const insertResult = await this.db.prepare(`INSERT OR IGNORE INTO restaurant_orders
      (order_id, transaction_id, customer_phone, restaurant_id, restaurant_name, item_name,
       item_price_cents, items_json, delivery_address, pickup_address, courier_provider, courier_quote_id,
       courier_amount_cents, customer_total_cents, quote_expires_at, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_RESTAURANT', ?, ?)`)
      .bind(order.orderId, order.transactionId, order.customerPhone, order.restaurantId,
        restaurant.restaurant_name, items.map(item => item.name).join(', ').slice(0, 1000), itemSubtotalCents,
        JSON.stringify(items.map(item => ({ id: String(item.id || ''), name: String(item.name).trim(), priceCents: item.priceCents, quantity: 1 }))),
        order.deliveryAddress, order.pickupAddress, order.courierProvider || null, order.courierQuoteId || null,
        order.courierAmountCents, order.customerTotalCents, Number(order.quoteExpiresAt), now, now).run();
    const saved = await this.db.prepare(
      'SELECT * FROM restaurant_orders WHERE transaction_id=? LIMIT 1'
    ).bind(order.transactionId).first();
    if (!saved) throw new Error('The restaurant order could not be saved.');
    if (String(saved.order_id) !== String(order.orderId) ||
        String(saved.transaction_id) !== String(order.transactionId) ||
        String(saved.customer_phone) !== String(order.customerPhone) ||
        String(saved.restaurant_id) !== String(order.restaurantId) ||
        Number(saved.item_price_cents) !== itemSubtotalCents ||
        String(saved.items_json || '') !== JSON.stringify(items.map(item => ({ id: String(item.id || ''), name: String(item.name).trim(), priceCents: item.priceCents, quantity: 1 }))) ||
        String(saved.delivery_address) !== String(order.deliveryAddress) ||
        String(saved.pickup_address) !== String(order.pickupAddress) ||
        String(saved.courier_provider || '') !== String(order.courierProvider || '') ||
        String(saved.courier_quote_id || '') !== String(order.courierQuoteId || '') ||
        Number(saved.courier_amount_cents) !== Number(order.courierAmountCents) ||
        Number(saved.customer_total_cents) !== Number(order.customerTotalCents) ||
        Number(saved.quote_expires_at) !== Number(order.quoteExpiresAt)) {
      throw new Error('The transaction ID is already bound to a different customer order.');
    }
    return { ...saved, ownerPhone: restaurant.owner_phone, created: Number(insertResult?.meta?.changes || 0) === 1 };
  }

  async decideOrder(ownerPhone, orderId, decision) {
    if (!this.db || !['ACCEPTED_BY_RESTAURANT', 'REJECTED_BY_RESTAURANT'].includes(decision)) {
      return { updated: false, reason: 'INVALID_DECISION' };
    }
    const row = await this.db.prepare(
      `SELECT o.*, m.paystack_subaccount_code, m.status AS restaurant_status,
              m.items_json AS current_items_json, m.confirmed_at AS menu_confirmed_at,
              m.pickup_address AS current_pickup_address
       FROM restaurant_orders o
       JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
       WHERE o.order_id=? AND o.status='PENDING_RESTAURANT' LIMIT 1`
    ).bind(String(orderId)).first();
    if (!row) return { updated: false, reason: 'NOT_PENDING' };
    const owner = await this.db.prepare(
      'SELECT owner_phone FROM restaurant_menus WHERE restaurant_id=? LIMIT 1'
    ).bind(row.restaurant_id).first();
    if (!owner || String(owner.owner_phone) !== String(ownerPhone)) {
      return { updated: false, reason: 'NOT_AUTHORISED' };
    }
    if (Number(row.quote_expires_at) <= Date.now()) {
      await this.db.prepare(`UPDATE restaurant_orders
        SET status='EXPIRED',
            food_expiry_customer_notice_state='PENDING',
            food_expiry_owner_notice_state='PENDING',
            updated_at=?
        WHERE order_id=? AND status='PENDING_RESTAURANT'`)
        .bind(Date.now(), String(orderId)).run();
      return { updated: false, reason: 'QUOTE_EXPIRED', customerPhone: row.customer_phone };
    }
    if (decision === 'ACCEPTED_BY_RESTAURANT') {
      let currentItems;
      try { currentItems = JSON.parse(row.current_items_json || '[]'); } catch { currentItems = null; }
      let orderedItems;
      try { orderedItems = JSON.parse(row.items_json || '[]'); } catch { orderedItems = null; }
      const menuFresh = Number.isFinite(Number(row.menu_confirmed_at)) &&
        Number(row.menu_confirmed_at) > 0 &&
        Date.now() - Number(row.menu_confirmed_at) <= MAX_MENU_AGE_MS;
      const menuStillMatches = row.restaurant_status === 'ACTIVE' &&
        String(row.current_pickup_address || '') === String(row.pickup_address || '') &&
        menuFresh && Array.isArray(currentItems) && Array.isArray(orderedItems) &&
        orderedItems.length > 0 && orderedItems.every(item => currentItems.some(current =>
          (String(current?.id || '') === String(item.id || '') ||
            `${row.restaurant_id}_${String(current?.id || '')}` === String(item.id || '')) &&
          String(current?.name || '').trim() === String(item.name || '').trim() &&
          Number(current?.priceCents) === Number(item.priceCents) &&
          current?.available !== false));
      if (!menuStillMatches) {
        await this.db.prepare("UPDATE restaurant_orders SET status='REJECTED_BY_RESTAURANT', updated_at=? WHERE order_id=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?")
          .bind(Date.now(), String(orderId), Date.now()).run();
        return { updated: false, reason: 'MENU_CHANGED', customerPhone: row.customer_phone };
      }
    }
    const result = decision === 'ACCEPTED_BY_RESTAURANT'
      ? await this.db.prepare(`UPDATE restaurant_orders SET status=?, updated_at=?
          WHERE order_id=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?
            AND EXISTS (
              SELECT 1 FROM restaurant_menus m
              WHERE m.restaurant_id=restaurant_orders.restaurant_id
                AND m.status='ACTIVE' AND m.items_json=? AND m.confirmed_at=?
                AND m.pickup_address=?
            )`)
          .bind(decision, Date.now(), String(orderId), Date.now(),
            String(row.current_items_json), Number(row.menu_confirmed_at),
            String(row.current_pickup_address || '')).run()
      : await this.db.prepare(
          "UPDATE restaurant_orders SET status=?, updated_at=? WHERE order_id=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?"
        ).bind(decision, Date.now(), String(orderId), Date.now()).run();
    if (Number(result?.meta?.changes || 0) !== 1) return { updated: false, reason: 'ALREADY_DECIDED' };
    return { updated: true, order: row, customerPhone: row.customer_phone, status: decision };
  }

  async cancelPendingOrder(customerPhone, orderId) {
    if (!this.db || !String(customerPhone || '').trim() || !String(orderId || '').trim()) {
      return { updated: false, reason: 'INVALID_REQUEST' };
    }
    const row = await this.db.prepare(
      "SELECT * FROM restaurant_orders WHERE order_id=? AND status='PENDING_RESTAURANT' LIMIT 1"
    ).bind(String(orderId)).first();
    if (!row) return { updated: false, reason: 'NOT_PENDING' };
    if (String(row.customer_phone) !== String(customerPhone)) {
      return { updated: false, reason: 'NOT_AUTHORISED' };
    }
    const result = await this.db.prepare(
      "UPDATE restaurant_orders SET status='CANCELLED', updated_at=? WHERE order_id=? AND customer_phone=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?"
    ).bind(Date.now(), String(orderId), String(customerPhone), Date.now()).run();
    if (Number(result?.meta?.changes || 0) !== 1) {
      return { updated: false, reason: Number(row.quote_expires_at) <= Date.now() ? 'QUOTE_EXPIRED' : 'ALREADY_DECIDED' };
    }
    const restaurant = await this.db.prepare(
      'SELECT owner_phone, restaurant_name FROM restaurant_menus WHERE restaurant_id=? LIMIT 1'
    ).bind(row.restaurant_id).first();
    return {
      updated: true,
      order: row,
      ownerPhone: restaurant?.owner_phone || null,
      restaurantName: restaurant?.restaurant_name || row.restaurant_name,
      customerPhone: row.customer_phone
    };
  }

  async search(query) {
    if (!this.db) return [];
    const rows = await this.db.prepare(`SELECT restaurant_id, restaurant_name, items_json, confirmed_at, pickup_address FROM restaurant_menus WHERE status='ACTIVE'`).all();
    const q = String(query || '').toLowerCase().trim();
    const tokens = searchTokens(q);
    const results = [];
    for (const row of rows.results || []) {
      const confirmedAt = Number(row.confirmed_at);
      // Prices older than 30 days are no longer treated as reliable customer offers.
      if (!Number.isFinite(confirmedAt) || confirmedAt <= 0 || Date.now() - confirmedAt > MAX_MENU_AGE_MS) continue;
      let items = [];
      try { items = JSON.parse(row.items_json || '[]'); } catch { continue; }
      for (const item of items) {
        // A sold-out item must never appear in customer search results.
        if (item.available === false) continue;
        const hay = String(item.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        if (tokens.length && tokens.every(token => hay.some(word => word.startsWith(token)))) {
          results.push({ ...item, id: `${row.restaurant_id}_${item.id}`, storeName: row.restaurant_name, storeId: row.restaurant_id, pickupAddress: row.pickup_address || null, priceVerifiedAt: row.confirmed_at, priceStatus: 'OWNER_CONFIRMED' });
        }
      }
    }
    return results;
  }
}

export function renderMenuReview(restaurantName, items) {
  return `🍽️ *${restaurantName} — menu review*\n\n${items.map(item => `• ${item.name} — *R${(item.priceCents / 100).toFixed(2)}*`).join('\n')}\n\nPlease check every item and price. Reply *YES* to publish this menu, or send the corrected menu again. Nothing is visible to customers until you confirm.`;
}
