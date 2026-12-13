import { hashApprovalPayload, reserveActionApproval, reserveActionApprovalWithMutation, consumeActionApproval, releaseActionApproval, consumeActionApprovalWithMutation, releaseActionApprovalWithMutation } from '../lib/approvalLedger.js';

export function buildFoodDeliveryRecoveryApprovalPayload(offer) {
  return {
    action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
    orderId: String(offer?.orderId ?? offer?.order_id ?? ''),
    providerId: String(offer?.providerId ?? offer?.provider_id ?? ''),
    providerQuoteId: String(offer?.providerQuoteId ?? offer?.provider_quote_id ?? ''),
    providerName: String(offer?.providerName ?? offer?.provider_name ?? ''),
    goodsSubtotalCents: Number(offer?.goodsSubtotalCents ?? offer?.goods_subtotal_cents),
    amountCents: Number(offer?.customerTotalCents ?? offer?.customer_total_cents),
    courierCostCents: Number(offer?.courierCostCents ?? offer?.courier_cost_cents),
    courierMarginCents: Number(offer?.courierMarginCents ?? offer?.courier_margin_cents),
    etaMinutes: Number(offer?.etaMinutes ?? offer?.eta_minutes),
    currency: String(offer?.currency || 'ZAR'),
    quoteExpiresAt: Number(offer?.quoteExpiresAt ?? offer?.quote_expires_at)
  };
}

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

  // Payout routing is disabled until the recipient account is independently
  // verified and the exact account-binding action is centrally approved.
  async setPaystackSubaccount() {
    return false;
  }

  async recoverStaleFoodDeliveryRecoveryQuoteClaims(now = Date.now(), leaseMs = 5 * 60 * 1000) {
    const timestamp = Number(now);
    const lease = Number(leaseMs);
    if (!this.db || !Number.isSafeInteger(timestamp) || timestamp <= 0 ||
        !Number.isSafeInteger(lease) || lease < 60_000 || lease > 30 * 60 * 1000) return 0;
    // Quote retrieval is read-only. A worker that died while requesting a
    // quote can safely be reclaimed after its lease; no payment or booking
    // permission is created by this reset.
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET recovery_quote_state='NOT_STARTED', recovery_quote_error='STALE_QUOTE_REQUEST_RECLAIMED',
          updated_at=?
      WHERE recovery_quote_state='PROCESSING' AND recovery_quote_attempted_at<=?
        AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED' AND prep_status='READY'
        AND courier_booking_id IS NULL AND courier_booking_state='REJECTED'
        AND quote_expires_at<=? AND courier_booking_attempt_count<3
        AND (SELECT COUNT(*) FROM restaurant_food_delivery_recovery_quotes attempts
          WHERE attempts.order_id=restaurant_orders.order_id) < 2
        AND NOT EXISTS (
          SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
          WHERE r.order_id=restaurant_orders.order_id
            AND r.offer_state IN ('PENDING_APPROVAL','APPROVED','PAYMENT_PENDING',
              'PAYMENT_VERIFIED','BOOKING_PROCESSING','UNCERTAIN')
        )`).bind(timestamp, timestamp - lease, timestamp).run();
    return Number(result?.meta?.changes || 0);
  }

  async claimFoodDeliveryRecoveryQuote(orderId, now = Date.now()) {
    if (!this.db || !/^[A-Za-z0-9._:-]{8,100}$/.test(String(orderId || '')) ||
        !Number.isSafeInteger(Number(now)) || Number(now) <= 0) return false;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET recovery_quote_state='PROCESSING', recovery_quote_attempted_at=?, recovery_quote_error=NULL, updated_at=?
      WHERE order_id=? AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED' AND prep_status='READY'
        AND courier_booking_id IS NULL AND courier_booking_state='REJECTED'
        AND quote_expires_at<=? AND recovery_quote_state IN ('NOT_STARTED','OFFERED')
        AND courier_booking_attempt_count<3
        AND (SELECT COUNT(*) FROM restaurant_food_delivery_recovery_quotes attempts
          WHERE attempts.order_id=restaurant_orders.order_id) < 2
        AND NOT EXISTS (
          SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
          WHERE r.order_id=restaurant_orders.order_id
            AND r.offer_state IN ('PENDING_APPROVAL','APPROVED','PAYMENT_PENDING',
              'PAYMENT_VERIFIED','BOOKING_PROCESSING','UNCERTAIN')
        )`)
      .bind(Number(now), Number(now), String(orderId), Number(now)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishFoodDeliveryRecoveryQuote(orderId, state, reason = null, now = Date.now()) {
    if (!this.db || !['OFFERED','UNCERTAIN','REJECTED'].includes(state) ||
        !String(orderId || '').trim()) return false;
    const safeReason = reason ? String(reason).slice(0, 90) : 'UNKNOWN';
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET recovery_quote_state=?, recovery_quote_error=?,
          courier_booking_error=CASE WHEN ?='REJECTED' THEN ? ELSE courier_booking_error END,
          courier_failure_customer_notice_state=CASE WHEN ? IN ('REJECTED','UNCERTAIN') THEN 'PENDING' ELSE courier_failure_customer_notice_state END,
          courier_failure_owner_notice_state=CASE WHEN ? IN ('REJECTED','UNCERTAIN') THEN 'PENDING' ELSE courier_failure_owner_notice_state END,
          updated_at=?
      WHERE order_id=? AND recovery_quote_state='PROCESSING'`)
      .bind(state, safeReason, state, 'RECOVERY_QUOTE_FAILED:' + safeReason,
        state, state, Number(now), String(orderId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  // Persist a replacement courier quote as a customer offer only. This
  // method never changes payment or booking state and only accepts paid,
  // verified, READY orders whose original quote has expired.
  async createFoodDeliveryRecoveryOffer({
    approvalId, orderId, customerPhone, providerId, providerQuoteId, providerName,
    goodsSubtotalCents, courierCostCents, courierMarginCents, customerTotalCents,
    currency = 'ZAR', etaMinutes, quoteExpiresAt, payloadHash, now = Date.now()
  }) {
    const values = {
      approvalId: String(approvalId || '').trim(),
      orderId: String(orderId || '').trim(),
      customerPhone: String(customerPhone || '').trim(),
      providerId: String(providerId || '').trim(),
      providerQuoteId: String(providerQuoteId || '').trim(),
      providerName: String(providerName || '').trim(),
      goodsSubtotalCents: Number(goodsSubtotalCents),
      courierCostCents: Number(courierCostCents),
      courierMarginCents: Number(courierMarginCents),
      customerTotalCents: Number(customerTotalCents),
      etaMinutes: Number(etaMinutes),
      quoteExpiresAt: Number(quoteExpiresAt),
      payloadHash: String(payloadHash || '').trim()
    };
    const expiry = values.quoteExpiresAt;
    const approvalExpiresAt = Math.min(expiry, now + 10 * 60 * 1000);
    const approvalPayload = buildFoodDeliveryRecoveryApprovalPayload({
      ...values, currency
    });
    const expectedPayloadHash = await hashApprovalPayload(approvalPayload);
    if (!this.db || !/^[A-Za-z0-9_-]{16,128}$/.test(values.approvalId) ||
        !/^[A-Za-z0-9._:-]{8,100}$/.test(values.orderId) ||
        !/^\+?\d{10,15}$/.test(values.customerPhone) ||
        !values.providerId || values.providerId.length > 100 ||
        !values.providerQuoteId || values.providerQuoteId.length > 160 ||
        !values.providerName || values.providerName.length > 120 ||
        !Number.isSafeInteger(values.goodsSubtotalCents) || values.goodsSubtotalCents <= 0 ||
        !Number.isSafeInteger(values.courierCostCents) || values.courierCostCents <= 0 ||
        !Number.isSafeInteger(values.courierMarginCents) || values.courierMarginCents < 0 ||
        !Number.isSafeInteger(values.customerTotalCents) ||
        values.courierMarginCents !== Math.round(values.courierCostCents * (values.goodsSubtotalCents < 10000 ? 10 : 20) / 100) ||
        values.customerTotalCents !== values.courierCostCents + values.courierMarginCents ||
        currency !== 'ZAR' || !Number.isSafeInteger(values.etaMinutes) || values.etaMinutes <= 0 ||
        !Number.isSafeInteger(expiry) || expiry <= now || expiry > now + 2 * 60 * 60 * 1000 ||
        !/^[a-f0-9]{64}$/i.test(values.payloadHash) || values.payloadHash !== expectedPayloadHash) {
      return { created: false, reason: 'INVALID_RECOVERY_OFFER' };
    }

    const actorId = values.customerPhone.replace('+', '');
    const guardSql = `SELECT 1 FROM restaurant_orders o
      WHERE o.order_id=? AND o.customer_phone=? AND o.status='PAID'
        AND o.payment_status='PAID' AND o.payment_split_state='VERIFIED'
        AND o.prep_status='READY' AND o.courier_booking_id IS NULL
        AND o.courier_booking_state='REJECTED' AND o.quote_expires_at<=?
        AND o.recovery_quote_state='PROCESSING' AND o.courier_booking_attempt_count<3
        AND (SELECT COUNT(*) FROM restaurant_food_delivery_recovery_quotes attempts
          WHERE attempts.order_id=o.order_id) < 2
        AND NOT EXISTS (
          SELECT 1 FROM restaurant_food_delivery_recovery_quotes active
          WHERE active.order_id=o.order_id
            AND active.offer_state IN ('PENDING_APPROVAL','APPROVED','PAYMENT_PENDING',
              'PAYMENT_VERIFIED','BOOKING_PROCESSING','UNCERTAIN')
        )
        AND NOT EXISTS (
          SELECT 1 FROM restaurant_food_delivery_recovery_quotes prior
          WHERE prior.approval_id=?
        )`;
    const insertOffer = this.db.prepare(`INSERT INTO restaurant_food_delivery_recovery_quotes
      (approval_id, order_id, customer_phone, provider_id, provider_quote_id, provider_name,
       goods_subtotal_cents, courier_cost_cents, courier_margin_cents, customer_total_cents,
       currency, eta_minutes, quote_expires_at, payload_hash, approval_expires_at,
       offer_state, created_at, updated_at)
      SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ZAR', ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?
      WHERE EXISTS (
        SELECT 1 FROM restaurant_orders
        WHERE order_id=? AND customer_phone=? AND status='PAID' AND payment_status='PAID'
          AND payment_split_state='VERIFIED' AND prep_status='READY'
          AND courier_booking_id IS NULL AND courier_booking_state='REJECTED'
          AND quote_expires_at<=? AND recovery_quote_state='PROCESSING'
          AND courier_booking_attempt_count<3
          AND (SELECT COUNT(*) FROM restaurant_food_delivery_recovery_quotes attempts
            WHERE attempts.order_id=restaurant_orders.order_id) < 2
      )
      AND EXISTS (
        SELECT 1 FROM mrai_action_approval_locks
        WHERE user_id=? AND approval_id=? AND domain='FOOD_DELIVERY_RECOVERY'
          AND action='APPROVE_REPLACEMENT_COURIER_QUOTE'
          AND resource_id=? AND payload_hash=? AND expires_at>?
      )
      ON CONFLICT(approval_id) DO NOTHING`)
      .bind(values.approvalId, values.orderId, values.customerPhone, values.providerId,
        values.providerQuoteId, values.providerName, values.goodsSubtotalCents,
        values.courierCostCents, values.courierMarginCents, values.customerTotalCents,
        values.etaMinutes, expiry, values.payloadHash, approvalExpiresAt, now, now,
        values.orderId, values.customerPhone, now,
        actorId, values.approvalId, values.orderId, values.payloadHash, now);
    const publishOffer = this.db.prepare(`UPDATE restaurant_orders
      SET recovery_quote_state='OFFERED', recovery_quote_error=NULL, updated_at=?
      WHERE order_id=? AND recovery_quote_state='PROCESSING'
        AND EXISTS (
          SELECT 1 FROM restaurant_food_delivery_recovery_quotes
          WHERE approval_id=? AND order_id=? AND customer_phone=?
            AND payload_hash=? AND offer_state='PENDING_APPROVAL'
        )
        AND EXISTS (
          SELECT 1 FROM mrai_action_approval_locks
          WHERE user_id=? AND approval_id=? AND domain='FOOD_DELIVERY_RECOVERY'
            AND action='APPROVE_REPLACEMENT_COURIER_QUOTE'
            AND resource_id=? AND payload_hash=? AND expires_at>?
        )`).bind(now, values.orderId, values.approvalId, values.orderId,
          values.customerPhone, values.payloadHash, actorId, values.approvalId,
          values.orderId, values.payloadHash, now);
    try {
      const created = await reserveActionApprovalWithMutation(this.db, {
        userId: values.customerPhone, approvalId: values.approvalId,
        domain: 'FOOD_DELIVERY_RECOVERY', action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
        resourceId: values.orderId, payloadHash: values.payloadHash,
        expiresAt: approvalExpiresAt, now, guardSql,
        guardArgs: [values.orderId, values.customerPhone, now, values.approvalId],
        mutationStatements: [insertOffer, publishOffer]
      });
      return created
        ? { created: true, approvalExpiresAt }
        : { created: false, reason: 'APPROVAL_OR_ORDER_NOT_ELIGIBLE' };
    } catch {
      // Reservation, offer and parent state are one D1 batch; no orphan approval
      // lock can survive a failed transaction.
      return { created: false, reason: 'RECOVERY_OFFER_PERSISTENCE_OUTCOME_UNKNOWN' };
    }
  }

  async approveFoodDeliveryRecoveryOffer({ approvalId, customerPhone, now = Date.now() }) {
    const offer = await this.getFoodDeliveryRecoveryOffer(approvalId, customerPhone);
    if (!offer || offer.offer_state !== 'PENDING_APPROVAL') return { approved: false, reason: 'OFFER_NOT_PENDING' };
    if (Number(offer.approval_expires_at) <= now || Number(offer.quote_expires_at) <= now) {
      return { approved: false, reason: 'OFFER_EXPIRED' };
    }
    const approvalIdValue = String(offer.approval_id);
    const customer = String(customerPhone);
    const orderIdValue = String(offer.order_id);
    const payloadHashValue = String(offer.payload_hash);
    const guardSql = `SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
      WHERE r.approval_id=? AND r.customer_phone=? AND r.offer_state='PENDING_APPROVAL'
        AND r.approval_expires_at>? AND r.quote_expires_at>?
        AND EXISTS (
          SELECT 1 FROM restaurant_orders o
          WHERE o.order_id=r.order_id AND o.customer_phone=r.customer_phone
            AND o.status='PAID' AND o.payment_status='PAID'
            AND o.payment_split_state='VERIFIED' AND o.prep_status='READY'
            AND o.courier_booking_id IS NULL
            AND o.courier_booking_state IN ('REJECTED','NOT_STARTED')
        )`;
    const mutation = this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET offer_state='APPROVED', updated_at=?
      WHERE approval_id=? AND customer_phone=? AND offer_state='PENDING_APPROVAL'
        AND approval_expires_at>? AND quote_expires_at>?
        AND EXISTS (
          SELECT 1 FROM mrai_action_approval_tombstones t
          WHERE t.approval_id=? AND t.user_id=? AND t.domain='FOOD_DELIVERY_RECOVERY'
            AND t.action='APPROVE_REPLACEMENT_COURIER_QUOTE' AND t.resource_id=?
            AND t.payload_hash=? AND t.terminal_state='CONSUMED' AND t.terminal_at=?
        )`).bind(now, approvalIdValue, customer, now, now,
          approvalIdValue, customer.replace('+', ''), orderIdValue, payloadHashValue, now);
    const approved = await consumeActionApprovalWithMutation(this.db, {
      userId: customer, approvalId: approvalIdValue,
      domain: 'FOOD_DELIVERY_RECOVERY', action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
      resourceId: orderIdValue, payloadHash: payloadHashValue,
      expiresAt: Number(offer.approval_expires_at), now,
      guardSql, guardArgs: [approvalIdValue, customer, now, now],
      mutationStatement: mutation
    });
    return approved
      ? { approved: true, offer }
      : { approved: false, reason: 'EXACT_APPROVAL_OR_ORDER_STATE_NOT_AVAILABLE' };
  }

  async declineFoodDeliveryRecoveryOffer({ approvalId, customerPhone, now = Date.now() }) {
    const offer = await this.getFoodDeliveryRecoveryOffer(approvalId, customerPhone);
    if (!offer || offer.offer_state !== 'PENDING_APPROVAL') return { declined: false, reason: 'OFFER_NOT_PENDING' };
    const approvalIdValue = String(offer.approval_id);
    const customer = String(customerPhone);
    const orderIdValue = String(offer.order_id);
    const payloadHashValue = String(offer.payload_hash);
    const guardSql = `SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
      WHERE r.approval_id=? AND r.customer_phone=? AND r.offer_state='PENDING_APPROVAL'`;
    const mutation = this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET offer_state='DECLINED', updated_at=?
      WHERE approval_id=? AND customer_phone=? AND offer_state='PENDING_APPROVAL'
        AND EXISTS (
          SELECT 1 FROM mrai_action_approval_tombstones t
          WHERE t.approval_id=? AND t.user_id=? AND t.domain='FOOD_DELIVERY_RECOVERY'
            AND t.action='APPROVE_REPLACEMENT_COURIER_QUOTE' AND t.resource_id=?
            AND t.payload_hash=? AND t.terminal_state='RELEASED' AND t.terminal_at=?
        )`).bind(now, approvalIdValue, customer,
          approvalIdValue, customer.replace('+', ''), orderIdValue, payloadHashValue, now);
    const declined = await releaseActionApprovalWithMutation(this.db, {
      userId: customer, approvalId: approvalIdValue,
      domain: 'FOOD_DELIVERY_RECOVERY', action: 'APPROVE_REPLACEMENT_COURIER_QUOTE',
      resourceId: orderIdValue, payloadHash: payloadHashValue, now,
      guardSql, guardArgs: [approvalIdValue, customer],
      mutationStatement: mutation
    });
    return { declined, ...(declined ? {} : { reason: 'EXACT_APPROVAL_OR_OFFER_NOT_AVAILABLE' }) };
  }

  async claimFoodDeliveryRecoveryPaymentInitialization({ approvalId, customerPhone, paymentReference, now = Date.now() }) {
    const id = String(approvalId || '').trim();
    const phone = String(customerPhone || '').trim();
    const reference = String(paymentReference || '').trim();
    if (!this.db || !/^[A-Za-z0-9_-]{16,128}$/.test(id) ||
        !/^\+?\d{10,15}$/.test(phone) ||
        !/^mrai-food-recovery-[A-Za-z0-9_-]{8,64}$/.test(reference) ||
        !Number.isSafeInteger(Number(now)) || Number(now) <= 0) {
      return { claimed: false, reason: 'INVALID_RECOVERY_PAYMENT_CLAIM' };
    }
    const result = await this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET payment_reference=?, expected_courier_share_cents=courier_cost_cents,
          expected_platform_share_cents=courier_margin_cents,
          payment_initialization_state='PROCESSING', payment_state='PENDING',
          offer_state='PAYMENT_PENDING', updated_at=?
      WHERE approval_id=? AND customer_phone=? AND offer_state='APPROVED'
        AND payment_initialization_state='NOT_STARTED' AND payment_state='NOT_STARTED'
        AND payment_reference IS NULL AND quote_expires_at>?
        AND EXISTS (
          SELECT 1 FROM restaurant_orders o
          WHERE o.order_id=restaurant_food_delivery_recovery_quotes.order_id
            AND o.customer_phone=restaurant_food_delivery_recovery_quotes.customer_phone
            AND o.status='PAID' AND o.payment_status='PAID'
            AND o.payment_split_state='VERIFIED' AND o.prep_status='READY'
            AND o.courier_booking_id IS NULL
            AND o.courier_booking_state IN ('REJECTED','NOT_STARTED')
            AND o.courier_booking_attempt_count<3
            AND (SELECT COUNT(*) FROM restaurant_food_delivery_recovery_quotes attempts
              WHERE attempts.order_id=o.order_id) < 2
            AND o.quote_expires_at<=?
            AND o.customer_email IS NOT NULL AND length(o.customer_email)>5
            AND o.paystack_courier_subaccount_code GLOB 'ACCT_[A-Za-z0-9]*'
        )`)
      .bind(reference, Number(now), id, phone, Number(now), Number(now)).run();
    if (Number(result?.meta?.changes || 0) !== 1) {
      return { claimed: false, reason: 'APPROVED_OFFER_OR_ORDER_NOT_PAYABLE' };
    }
    const payment = await this.db.prepare(`SELECT r.*, o.customer_email,
        o.paystack_courier_subaccount_code
      FROM restaurant_food_delivery_recovery_quotes r
      JOIN restaurant_orders o ON o.order_id=r.order_id
      WHERE r.approval_id=? AND r.customer_phone=? AND r.payment_reference=?
        AND r.payment_initialization_state='PROCESSING'
      LIMIT 1`).bind(id, phone, reference).first();
    if (!payment) {
      await this.markFoodDeliveryRecoveryPaymentInitializationUncertain(id, reference, 'PAYMENT_CLAIM_READBACK_FAILED');
      return { claimed: false, reason: 'PAYMENT_CLAIM_READBACK_FAILED' };
    }
    return { claimed: true, payment };
  }

  async saveFoodDeliveryRecoveryPaymentInitialization({ approvalId, customerPhone, paymentReference, authorizationUrl, now = Date.now() }) {
    const url = String(authorizationUrl || '').trim();
    let parsed;
    try { parsed = new URL(url); } catch {}
    if (!this.db || !parsed || parsed.protocol !== 'https:' ||
        parsed.hostname !== 'checkout.paystack.com' || parsed.username || parsed.password) return false;
    const result = await this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET payment_authorization_url=?, payment_initialization_state='READY', updated_at=?
      WHERE approval_id=? AND customer_phone=? AND payment_reference=?
        AND payment_initialization_state='PROCESSING' AND payment_state='PENDING'
        AND offer_state='PAYMENT_PENDING' AND quote_expires_at>?`)
      .bind(url, Number(now), String(approvalId), String(customerPhone), String(paymentReference), Number(now)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async markFoodDeliveryRecoveryPaymentInitializationUncertain(approvalId, paymentReference, reason = 'PAYSTACK_INITIALIZATION_OUTCOME_UNKNOWN') {
    if (!this.db || !String(approvalId || '').trim() || !String(paymentReference || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET payment_initialization_state='UNCERTAIN', payment_initialization_error=?, updated_at=?
      WHERE approval_id=? AND payment_reference=? AND payment_initialization_state='PROCESSING'
        AND payment_state='PENDING'`)
      .bind(String(reason).slice(0, 120), Date.now(), String(approvalId), String(paymentReference)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async getFoodDeliveryRecoveryByPaymentReference(paymentReference) {
    if (!this.db || !String(paymentReference || '').trim()) return null;
    return this.db.prepare(`SELECT r.*, o.paystack_courier_subaccount_code,
        m.owner_phone, o.delivery_address, o.pickup_address
      FROM restaurant_food_delivery_recovery_quotes r
      JOIN restaurant_orders o ON o.order_id=r.order_id
      LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
      WHERE r.payment_reference=? LIMIT 1`).bind(String(paymentReference)).first();
  }

  async markFoodDeliveryRecoveryPaymentVerified({
    paymentReference, transactionId, eventId, amountCents, paidAt,
    actualCourierShareCents, actualIntegrationShareCents,
    actualPaystackShareCents, paystackFeeCents = null, currency = 'ZAR', splitVerified = true, now = Date.now()
  }) {
    const reference = String(paymentReference || '').trim();
    const tx = String(transactionId || '').trim();
    const event = String(eventId || '').trim();
    const amount = Number(amountCents);
    const paid = Number(paidAt);
    const courier = Number(actualCourierShareCents);
    const integration = Number(actualIntegrationShareCents);
    const paystack = Number(actualPaystackShareCents);
    const fee = paystackFeeCents === null || paystackFeeCents === undefined ? null : Number(paystackFeeCents);
    if (!this.db || !/^mrai-food-recovery-[A-Za-z0-9_-]{8,64}$/.test(reference)) {
      return { updated: false, reason: 'INVALID_RECOVERY_PAYMENT_REFERENCE' };
    }
    const offer = await this.getFoodDeliveryRecoveryByPaymentReference(reference);
    if (!offer) return { updated: false, reason: 'RECOVERY_PAYMENT_REFERENCE_NOT_FOUND' };
    if (offer.paystack_transaction_id === tx && offer.payment_event_id === event &&
        offer.payment_state === 'VERIFIED') return { updated: false, duplicate: true, offer };

    const validIdentity = /^[1-9][0-9]{0,19}$/.test(tx) &&
      BigInt(tx || '0') <= 18446744073709551615n &&
      /^CHARGE_[1-9][0-9]{0,19}$/.test(event);
    const validEvidence = validIdentity && splitVerified === true && String(currency).toUpperCase() === 'ZAR' &&
      Number.isSafeInteger(amount) && amount > 0 &&
      Number.isSafeInteger(paid) && paid > 0 && paid <= Number(now) &&
      Number.isSafeInteger(courier) && courier > 0 &&
      Number.isSafeInteger(integration) && integration >= 0 &&
      Number.isSafeInteger(paystack) && paystack >= 0 &&
      (fee === null || (Number.isSafeInteger(fee) && fee >= 0)) &&
      Number(offer.expected_courier_share_cents) === courier &&
      Number(offer.expected_platform_share_cents) === integration + paystack &&
      amount === courier + integration + paystack;
    const pendingInitialization = offer.payment_state === 'PENDING' && offer.offer_state === 'PAYMENT_PENDING';
    const quarantinedMismatch = offer.payment_state === 'UNCERTAIN' && offer.offer_state === 'UNCERTAIN' &&
      offer.payment_initialization_error === 'RECOVERY_PAYMENT_EVIDENCE_MISMATCH';
    const payableState = ['READY','UNCERTAIN'].includes(offer.payment_initialization_state) &&
      (pendingInitialization || quarantinedMismatch);

    if (!validEvidence || !payableState) {
      // A signed charge-success event tied to this exact durable reference
      // must not leave the offer looking payable when its evidence conflicts.
      // Quarantine both records atomically; do not mark the charge verified.
      if (pendingInitialization && ['READY','UNCERTAIN'].includes(offer.payment_initialization_state)) {
        const quarantined = await this.db.batch([
          this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
            SET payment_state='UNCERTAIN', offer_state='UNCERTAIN',
                payment_initialization_error='RECOVERY_PAYMENT_EVIDENCE_MISMATCH', updated_at=?
            WHERE approval_id=? AND payment_reference=? AND payment_state='PENDING'
              AND offer_state='PAYMENT_PENDING'
              AND payment_initialization_state IN ('READY','UNCERTAIN')`)
            .bind(Number(now), String(offer.approval_id), reference),
          this.db.prepare(`UPDATE restaurant_orders
            SET courier_booking_state='UNCERTAIN',
                courier_booking_error='RECOVERY_PAYMENT_EVIDENCE_MISMATCH',
                courier_failure_customer_notice_state='PENDING',
                courier_failure_owner_notice_state='PENDING', updated_at=?
            WHERE order_id=? AND status='PAID' AND payment_status='PAID'
              AND payment_split_state='VERIFIED' AND courier_booking_id IS NULL
              AND courier_booking_state IN ('REJECTED','NOT_STARTED')`)
            .bind(Number(now), String(offer.order_id))
        ]);
        return {
          updated: false,
          quarantined: Number(quarantined?.[0]?.meta?.changes || 0) === 1,
          reason: 'RECOVERY_PAYMENT_REFERENCE_AMOUNT_OR_STATE_MISMATCH'
        };
      }
      return { updated: false, reason: 'RECOVERY_PAYMENT_REFERENCE_AMOUNT_OR_STATE_MISMATCH' };
    }

    const nextOfferState = Number(offer.quote_expires_at) > paid && Number(offer.quote_expires_at) > Number(now)
      ? 'PAYMENT_VERIFIED' : 'UNCERTAIN';
    const updateOffer = this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET payment_initialization_state='READY',
          payment_initialization_error=CASE WHEN ?='UNCERTAIN'
            THEN 'RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED' ELSE NULL END,
          payment_state='VERIFIED', offer_state=?, paystack_transaction_id=?, payment_event_id=?,
          paid_at=?, actual_courier_share_cents=?, actual_integration_share_cents=?,
          actual_paystack_share_cents=?, paystack_fee_cents=?, updated_at=?
      WHERE approval_id=? AND payment_reference=? AND payment_initialization_state IN ('READY','UNCERTAIN')
        AND ((payment_state='PENDING' AND offer_state='PAYMENT_PENDING')
          OR (payment_state='UNCERTAIN' AND offer_state='UNCERTAIN'
            AND payment_initialization_error='RECOVERY_PAYMENT_EVIDENCE_MISMATCH'))
        AND expected_courier_share_cents=? AND expected_platform_share_cents=?
        AND EXISTS (
          SELECT 1 FROM restaurant_orders o
          WHERE o.order_id=restaurant_food_delivery_recovery_quotes.order_id
            AND o.status='PAID' AND o.payment_status='PAID'
            AND o.payment_split_state='VERIFIED' AND o.prep_status='READY'
            AND o.courier_booking_id IS NULL
            AND (o.courier_booking_state='REJECTED'
              OR (o.courier_booking_state='UNCERTAIN'
                AND o.courier_booking_error='RECOVERY_PAYMENT_EVIDENCE_MISMATCH'))
        )`).bind(nextOfferState, nextOfferState, tx, event, paid, courier, integration, paystack, fee, now,
          String(offer.approval_id), reference, courier, integration + paystack);
    const updateOrder = nextOfferState === 'PAYMENT_VERIFIED'
      ? this.db.prepare(`UPDATE restaurant_orders
          SET courier_booking_state='REJECTED', courier_booking_error=NULL,
              courier_failure_customer_notice_state=CASE WHEN courier_failure_customer_notice_state='PENDING' THEN 'REJECTED' ELSE courier_failure_customer_notice_state END,
              courier_failure_owner_notice_state=CASE WHEN courier_failure_owner_notice_state='PENDING' THEN 'REJECTED' ELSE courier_failure_owner_notice_state END,
              updated_at=?
          WHERE order_id=? AND status='PAID' AND payment_status='PAID'
            AND payment_split_state='VERIFIED' AND prep_status='READY'
            AND courier_booking_id IS NULL
            AND (courier_booking_state='REJECTED'
              OR (courier_booking_state='UNCERTAIN'
                AND courier_booking_error='RECOVERY_PAYMENT_EVIDENCE_MISMATCH'))`)
          .bind(now, String(offer.order_id))
      : this.db.prepare(`UPDATE restaurant_orders
          SET courier_booking_state='UNCERTAIN',
              courier_booking_error='RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY',
              courier_failure_customer_notice_state='PENDING',
              courier_failure_owner_notice_state='PENDING', updated_at=?
          WHERE order_id=? AND status='PAID' AND payment_status='PAID'
            AND payment_split_state='VERIFIED' AND prep_status='READY'
            AND courier_booking_id IS NULL
            AND (courier_booking_state='REJECTED'
              OR (courier_booking_state='UNCERTAIN'
                AND courier_booking_error='RECOVERY_PAYMENT_EVIDENCE_MISMATCH'))`)
          .bind(now, String(offer.order_id));
    const results = await this.db.batch([updateOffer, updateOrder]);
    if (Number(results?.[0]?.meta?.changes || 0) === 1 &&
        Number(results?.[1]?.meta?.changes || 0) === 1) {
      return { updated: true, quoteStillValid: nextOfferState === 'PAYMENT_VERIFIED' };
    }
    const latest = await this.getFoodDeliveryRecoveryByPaymentReference(reference);
    if (latest?.paystack_transaction_id === tx && latest?.payment_event_id === event &&
        latest?.payment_state === 'VERIFIED') return { updated: false, duplicate: true, offer: latest };
    return { updated: false, reason: 'RECOVERY_PAYMENT_STATE_RACE' };
  }

  async listFoodDeliveryRecoveryBookings(limit = 20, now = Date.now()) {
    if (!this.db || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) return [];
    const result = await this.db.prepare(`SELECT r.*, o.item_name, o.items_json,
        o.pickup_address, o.delivery_address, o.courier_booking_state
      FROM restaurant_food_delivery_recovery_quotes r
      JOIN restaurant_orders o ON o.order_id=r.order_id
      WHERE r.offer_state='PAYMENT_VERIFIED' AND r.payment_state='VERIFIED'
        AND r.quote_expires_at>? AND o.status='PAID' AND o.payment_status='PAID'
        AND o.payment_split_state='VERIFIED' AND o.prep_status='READY'
        AND o.courier_booking_id IS NULL AND o.courier_booking_state='REJECTED'
      ORDER BY r.paid_at ASC LIMIT ?`).bind(Number(now), limit).all();
    return Array.isArray(result?.results) ? result.results : [];
  }

  async quarantineStaleFoodDeliveryRecoveryBookingClaims(now = Date.now(), leaseMs = 5 * 60 * 1000) {
    const timestamp = Number(now);
    const lease = Number(leaseMs);
    if (!this.db || typeof this.db.batch !== 'function' ||
        !Number.isSafeInteger(timestamp) || timestamp <= 0 ||
        !Number.isSafeInteger(lease) || lease < 60_000 || lease > 30 * 60 * 1000) return 0;
    // A booking request may have reached Picup before the Worker crashed.
    // Never reclaim this claim for another booking: quarantine it and require
    // provider reconciliation so a second courier cannot be dispatched.
    const results = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state='UNCERTAIN', updated_at=?
        WHERE offer_state='BOOKING_PROCESSING' AND payment_state='VERIFIED'
          AND updated_at<=? AND courier_booking_id IS NULL`)
        .bind(timestamp, timestamp - lease),
      this.db.prepare(`UPDATE restaurant_orders
        SET courier_booking_state='UNCERTAIN',
            courier_booking_error='RECOVERY_BOOKING_STALE_PROCESSING',
            courier_failure_customer_notice_state='PENDING',
            courier_failure_owner_notice_state='PENDING', updated_at=?
        WHERE courier_booking_id IS NULL AND courier_booking_state='PROCESSING'
          AND order_id IN (
            SELECT order_id FROM restaurant_food_delivery_recovery_quotes
            WHERE offer_state='UNCERTAIN' AND payment_state='VERIFIED'
              AND updated_at=? AND courier_booking_id IS NULL
          )`)
        .bind(timestamp, timestamp)
    ]);
    return Number(results?.[0]?.meta?.changes || 0);
  }

  async claimFoodDeliveryRecoveryBooking(approvalId, now = Date.now()) {
    const id = String(approvalId || '').trim();
    if (!this.db || typeof this.db.batch !== 'function' ||
        !/^[A-Za-z0-9_-]{16,128}$/.test(id) ||
        !Number.isSafeInteger(Number(now)) || Number(now) <= 0) return { claimed: false };

    // Claim the order and recovery offer in one D1 transaction. Separate
    // writes could strand one side in PROCESSING if the Worker is interrupted.
    const claims = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_orders
        SET courier_booking_state='PROCESSING', courier_booking_attempted_at=?,
            courier_booking_attempt_count=courier_booking_attempt_count+1,
            courier_booking_error='RECOVERY_PAYMENT_VERIFIED', updated_at=?
        WHERE order_id=(
          SELECT order_id FROM restaurant_food_delivery_recovery_quotes
          WHERE approval_id=? AND offer_state='PAYMENT_VERIFIED'
            AND payment_state='VERIFIED' AND quote_expires_at>?
            AND courier_booking_id IS NULL
        )
          AND courier_booking_id IS NULL AND courier_booking_state='REJECTED'
          AND courier_booking_attempt_count<3 AND status='PAID'
          AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_status='READY'`)
        .bind(Number(now), Number(now), id, Number(now)),
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state='BOOKING_PROCESSING', updated_at=?
        WHERE approval_id=? AND offer_state='PAYMENT_VERIFIED'
          AND payment_state='VERIFIED' AND quote_expires_at>?
          AND courier_booking_id IS NULL
          AND EXISTS (
            SELECT 1 FROM restaurant_orders o
            WHERE o.order_id=restaurant_food_delivery_recovery_quotes.order_id
              AND o.status='PAID' AND o.payment_status='PAID'
              AND o.payment_split_state='VERIFIED' AND o.prep_status='READY'
              AND o.courier_booking_id IS NULL AND o.courier_booking_state='PROCESSING'
          )`)
        .bind(Number(now), id, Number(now))
    ]);
    if (Number(claims?.[0]?.meta?.changes || 0) !== 1 ||
        Number(claims?.[1]?.meta?.changes || 0) !== 1) {
      // The D1 batch is atomic, but a failed conditional claim must never be
      // treated as permission to contact Picup.
      return { claimed: false, reason: 'RECOVERY_BOOKING_CLAIM_NOT_ATOMIC' };
    }
    const offer = await this.db.prepare(`SELECT r.*, o.item_name, o.items_json,
        o.pickup_address, o.delivery_address
      FROM restaurant_food_delivery_recovery_quotes r
      JOIN restaurant_orders o ON o.order_id=r.order_id
      WHERE r.approval_id=? AND r.offer_state='BOOKING_PROCESSING'
        AND r.payment_state='VERIFIED' AND o.courier_booking_state='PROCESSING'`)
      .bind(id).first();
    if (!offer) {
      await this.markFoodDeliveryRecoveryBookingUncertain(id, 'RECOVERY_BOOKING_CLAIM_READBACK_FAILED');
      return { claimed: false, reason: 'RECOVERY_BOOKING_CLAIM_READBACK_FAILED' };
    }
    return { claimed: true, offer };
  }

  async recordFoodDeliveryRecoveryBooking({ approvalId, bookingId, trackingUrl, etaMinutes, bookedAt = Date.now() }) {
    const id = String(approvalId || '').trim();
    const booking = String(bookingId || '').trim();
    const eta = Number(etaMinutes);
    const safeTracking = /^https:\/\//i.test(String(trackingUrl || '')) ? String(trackingUrl) : null;
    if (!this.db || !/^[A-Za-z0-9_-]{16,128}$/.test(id) || !booking ||
        booking.length > 160 || !Number.isSafeInteger(eta) || eta <= 0 ||
        !Number.isSafeInteger(Number(bookedAt)) || Number(bookedAt) <= 0) {
      return { updated: false, reason: 'INVALID_RECOVERY_BOOKING_EVIDENCE' };
    }
    const offer = await this.db.prepare(`SELECT order_id FROM restaurant_food_delivery_recovery_quotes
      WHERE approval_id=? AND offer_state='BOOKING_PROCESSING' AND payment_state='VERIFIED'
        AND courier_booking_id IS NULL LIMIT 1`).bind(id).first();
    if (!offer) return { updated: false, reason: 'RECOVERY_BOOKING_NOT_CLAIMED' };
    const results = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_orders
        SET courier_booking_id=?, courier_tracking_url=?, courier_eta_minutes=?,
            delivery_status='BOOKED', courier_booking_state='BOOKED',
            courier_booking_error=NULL, status='COURIER_BOOKED',
            courier_booking_customer_notice_state='PENDING',
            courier_booking_owner_notice_state='PENDING',
            courier_booking_customer_notice_error=NULL,
            courier_booking_owner_notice_error=NULL, updated_at=?
        WHERE order_id=? AND status='PAID' AND payment_status='PAID'
          AND payment_split_state='VERIFIED' AND prep_status='READY'
          AND courier_booking_id IS NULL AND courier_booking_state='PROCESSING'
          AND NOT EXISTS (SELECT 1 FROM restaurant_orders other WHERE other.courier_booking_id=? AND other.order_id<>?)`)
        .bind(booking, safeTracking, eta, Number(bookedAt), String(offer.order_id), booking, String(offer.order_id)),
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET courier_booking_id=?, courier_tracking_url=?, courier_eta_minutes=?,
            courier_booked_at=?, offer_state='BOOKED', updated_at=?
        WHERE approval_id=? AND offer_state='BOOKING_PROCESSING'
          AND payment_state='VERIFIED' AND courier_booking_id IS NULL
          AND EXISTS (SELECT 1 FROM restaurant_orders o
            WHERE o.order_id=restaurant_food_delivery_recovery_quotes.order_id
              AND o.courier_booking_id=? AND o.courier_booking_state='BOOKED')`)
        .bind(booking, safeTracking, eta, Number(bookedAt), Number(bookedAt), id, booking)
    ]);
    if (Number(results?.[0]?.meta?.changes || 0) === 1 &&
        Number(results?.[1]?.meta?.changes || 0) === 1) return { updated: true, orderId: offer.order_id };
    await this.markFoodDeliveryRecoveryBookingUncertain(id, 'RECOVERY_BOOKING_PERSISTENCE_MISMATCH');
    return { updated: false, reason: 'RECOVERY_BOOKING_PERSISTENCE_MISMATCH' };
  }

  async markFoodDeliveryRecoveryBookingUncertain(approvalId, reason = 'PROVIDER_OUTCOME_UNKNOWN') {
    const id = String(approvalId || '').trim();
    if (!this.db || !id) return false;
    const now = Date.now();
    await this.db.batch([
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state='UNCERTAIN', updated_at=?
        WHERE approval_id=? AND offer_state='BOOKING_PROCESSING'`)
        .bind(now, id),
      this.db.prepare(`UPDATE restaurant_orders
        SET courier_booking_state='UNCERTAIN', courier_booking_error=?,
            courier_failure_customer_notice_state='PENDING',
            courier_failure_owner_notice_state='PENDING', updated_at=?
        WHERE courier_booking_id IS NULL AND courier_booking_state='PROCESSING'
          AND order_id=(SELECT order_id FROM restaurant_food_delivery_recovery_quotes WHERE approval_id=?)`)
        .bind('RECOVERY_BOOKING_UNCERTAIN:' + String(reason).slice(0, 90), now, id)
    ]);
    return true;
  }

  async markFoodDeliveryRecoveryBookingRejected(approvalId, reason = 'PROVIDER_REJECTED') {
    const id = String(approvalId || '').trim();
    if (!this.db || !id) return false;
    const now = Date.now();
    await this.db.batch([
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state='REJECTED', updated_at=?
        WHERE approval_id=? AND offer_state='BOOKING_PROCESSING'`)
        .bind(now, id),
      this.db.prepare(`UPDATE restaurant_orders
        SET courier_booking_state='REJECTED', courier_booking_error=?,
            courier_failure_customer_notice_state='PENDING',
            courier_failure_owner_notice_state='PENDING', updated_at=?
        WHERE courier_booking_id IS NULL AND courier_booking_state='PROCESSING'
          AND order_id=(SELECT order_id FROM restaurant_food_delivery_recovery_quotes WHERE approval_id=?)`)
        .bind('RECOVERY_BOOKING_REJECTED:' + String(reason).slice(0, 90), now, id)
    ]);
    return true;
  }

  async reconcileFoodDeliveryRecoveryApprovalTombstones(now = Date.now()) {
    if (!this.db?.batch || !Number.isSafeInteger(Number(now))) return 0;
    const timestamp = Number(now);
    // Repair only legacy rows where the exact actor/action/resource/payload
    // already has a durable terminal tombstone. Never recreate or reuse IDs.
    const results = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state=CASE
          WHEN (SELECT t.terminal_state FROM mrai_action_approval_tombstones t
            WHERE t.approval_id=restaurant_food_delivery_recovery_quotes.approval_id
              AND t.user_id=REPLACE(restaurant_food_delivery_recovery_quotes.customer_phone,'+','')
              AND t.domain='FOOD_DELIVERY_RECOVERY'
              AND t.action='APPROVE_REPLACEMENT_COURIER_QUOTE'
              AND t.resource_id=restaurant_food_delivery_recovery_quotes.order_id
              AND t.payload_hash=restaurant_food_delivery_recovery_quotes.payload_hash)='CONSUMED'
            AND quote_expires_at>? THEN 'APPROVED'
          WHEN (SELECT t.terminal_state FROM mrai_action_approval_tombstones t
            WHERE t.approval_id=restaurant_food_delivery_recovery_quotes.approval_id
              AND t.user_id=REPLACE(restaurant_food_delivery_recovery_quotes.customer_phone,'+','')
              AND t.domain='FOOD_DELIVERY_RECOVERY'
              AND t.action='APPROVE_REPLACEMENT_COURIER_QUOTE'
              AND t.resource_id=restaurant_food_delivery_recovery_quotes.order_id
              AND t.payload_hash=restaurant_food_delivery_recovery_quotes.payload_hash)='CONSUMED'
            THEN 'EXPIRED'
          ELSE 'DECLINED' END,
          updated_at=?
        WHERE offer_state='PENDING_APPROVAL'
          AND EXISTS (
            SELECT 1 FROM mrai_action_approval_tombstones t
            WHERE t.approval_id=restaurant_food_delivery_recovery_quotes.approval_id
              AND t.user_id=REPLACE(restaurant_food_delivery_recovery_quotes.customer_phone,'+','')
              AND t.domain='FOOD_DELIVERY_RECOVERY'
              AND t.action='APPROVE_REPLACEMENT_COURIER_QUOTE'
              AND t.resource_id=restaurant_food_delivery_recovery_quotes.order_id
              AND t.payload_hash=restaurant_food_delivery_recovery_quotes.payload_hash
              AND t.terminal_state IN ('CONSUMED','RELEASED')
          )`).bind(timestamp),
      this.db.prepare(`UPDATE restaurant_orders
        SET recovery_quote_state='OFFERED', recovery_quote_error=NULL, updated_at=?
        WHERE recovery_quote_state='PROCESSING'
          AND EXISTS (
            SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
            WHERE r.order_id=restaurant_orders.order_id
              AND r.offer_state IN ('APPROVED','DECLINED','EXPIRED')
              AND EXISTS (
                SELECT 1 FROM mrai_action_approval_tombstones t
                WHERE t.approval_id=r.approval_id
                  AND t.user_id=REPLACE(r.customer_phone,'+','')
                  AND t.domain='FOOD_DELIVERY_RECOVERY'
                  AND t.action='APPROVE_REPLACEMENT_COURIER_QUOTE'
                  AND t.resource_id=r.order_id AND t.payload_hash=r.payload_hash
                  AND t.terminal_state IN ('CONSUMED','RELEASED')
              )
          )`).bind(timestamp)
    ]);
    return results.reduce((sum, result) => sum + Number(result?.meta?.changes || 0), 0);
  }

  async expireFoodDeliveryRecoveryOffers(now = Date.now(), limit = 100) {
    if (!this.db?.batch || !Number.isSafeInteger(Number(now)) ||
        !Number.isSafeInteger(limit) || limit < 1 || limit > 500) return 0;
    const timestamp = Number(now);
    // Unpaid customer offers can expire normally. A verified delivery charge
    // whose quote expires before booking is different: retain payment evidence,
    // quarantine the offer/order, and route it to the existing two-person
    // recovery-refund review. Never book an expired quote or refund automatically.
    const results = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state='EXPIRED', updated_at=?
        WHERE approval_id IN (
          SELECT approval_id FROM restaurant_food_delivery_recovery_quotes
          WHERE offer_state='PENDING_APPROVAL'
            AND (quote_expires_at<=? OR approval_expires_at<=?)
          ORDER BY quote_expires_at ASC LIMIT ?
        ) AND offer_state='PENDING_APPROVAL'`)
        .bind(timestamp, timestamp, timestamp, limit),
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state='UNCERTAIN',
            payment_initialization_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED',
            updated_at=?
        WHERE approval_id IN (
          SELECT approval_id FROM restaurant_food_delivery_recovery_quotes
          WHERE offer_state='PAYMENT_VERIFIED' AND payment_state='VERIFIED'
            AND quote_expires_at<=? AND courier_booking_id IS NULL
          ORDER BY quote_expires_at ASC LIMIT ?
        ) AND offer_state='PAYMENT_VERIFIED' AND payment_state='VERIFIED'
          AND courier_booking_id IS NULL
          AND EXISTS (
            SELECT 1 FROM restaurant_orders o
            WHERE o.order_id=restaurant_food_delivery_recovery_quotes.order_id
              AND o.status='PAID' AND o.payment_status='PAID'
              AND o.payment_split_state='VERIFIED' AND o.courier_booking_id IS NULL
              AND o.courier_booking_state='REJECTED'
          )`)
        .bind(timestamp, timestamp, limit),
      this.db.prepare(`UPDATE restaurant_orders
        SET courier_booking_state='UNCERTAIN',
            courier_booking_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED',
            courier_failure_customer_notice_state='PENDING',
            courier_failure_owner_notice_state='PENDING', updated_at=?
        WHERE courier_booking_id IS NULL AND courier_booking_state='REJECTED'
          AND order_id IN (
            SELECT order_id FROM restaurant_food_delivery_recovery_quotes
            WHERE offer_state='UNCERTAIN'
              AND payment_initialization_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED'
              AND updated_at=?
          ) AND status='PAID' AND payment_status='PAID'
            AND payment_split_state='VERIFIED'`)
        .bind(timestamp, timestamp)
    ]);
    return results.reduce((sum, result) => sum + Number(result?.meta?.changes || 0), 0);
  }

  // A worker that stops during a recipient send must not leave the notice
  // permanently PROCESSING. Quarantine both recipient legs after the lease;
  // never return them to PENDING because the send outcome may be ambiguous.
  async quarantineStaleFoodDeliveryRecoveryNotices(now = Date.now(), leaseMs = 5 * 60 * 1000) {
    const timestamp = Number(now);
    const lease = Number(leaseMs);
    if (!this.db?.batch || !Number.isSafeInteger(timestamp) || timestamp <= 0 ||
        !Number.isSafeInteger(lease) || lease < 60_000 || lease > 30 * 60 * 1000) return 0;
    const staleBefore = timestamp - lease;
    const results = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET customer_notice_state='UNCERTAIN', customer_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE offer_state IN ('PENDING_APPROVAL','EXPIRED')
          AND customer_notice_state='PROCESSING' AND updated_at<=?`).bind(timestamp, staleBefore),
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET owner_notice_state='UNCERTAIN', owner_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE offer_state IN ('PENDING_APPROVAL','EXPIRED')
          AND owner_notice_state='PROCESSING' AND updated_at<=?`).bind(timestamp, staleBefore)
    ]);
    return results.reduce((sum, result) => sum + Number(result?.meta?.changes || 0), 0);
  }

  async listPendingFoodDeliveryRecoveryNotices(limit = 20) {
    if (!this.db || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) return [];
    const result = await this.db.prepare(`SELECT r.*, m.owner_phone
      FROM restaurant_food_delivery_recovery_quotes r
      JOIN restaurant_orders o ON o.order_id=r.order_id
      LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
      WHERE r.offer_state IN ('PENDING_APPROVAL','EXPIRED')
        AND (r.customer_notice_state='PENDING' OR r.owner_notice_state='PENDING')
      ORDER BY r.created_at ASC LIMIT ?`).bind(limit).all();
    return Array.isArray(result?.results) ? result.results : [];
  }

  async claimFoodDeliveryRecoveryNotice(approvalId, recipient) {
    const column = recipient === 'customer' ? 'customer_notice_state'
      : recipient === 'owner' ? 'owner_notice_state' : null;
    if (!this.db || !column || !String(approvalId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET ${column}='PROCESSING', updated_at=?
      WHERE approval_id=? AND offer_state IN ('PENDING_APPROVAL','EXPIRED') AND ${column}='PENDING'`)
      .bind(Date.now(), String(approvalId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishFoodDeliveryRecoveryNotice(approvalId, recipient, state, reason = null) {
    const column = recipient === 'customer' ? 'customer_notice_state'
      : recipient === 'owner' ? 'owner_notice_state' : null;
    const errorColumn = recipient === 'customer' ? 'customer_notice_error'
      : recipient === 'owner' ? 'owner_notice_error' : null;
    if (!this.db || !column || !['SENT','UNCERTAIN','REJECTED'].includes(state) ||
        !String(approvalId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
      SET ${column}=?, ${errorColumn}=?, updated_at=?
      WHERE approval_id=? AND ${column}='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(approvalId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async getLatestFoodDeliveryRecoveryForOrder(orderId, customerPhone) {
    if (!this.db || !String(orderId || '').trim() || !String(customerPhone || '').trim()) return null;
    return this.db.prepare(`SELECT * FROM restaurant_food_delivery_recovery_quotes
      WHERE order_id=? AND customer_phone=?
      ORDER BY created_at DESC LIMIT 1`)
      .bind(String(orderId), String(customerPhone)).first();
  }

  async getFoodDeliveryRecoveryOffer(approvalId, customerPhone) {
    if (!this.db || !String(approvalId || '').trim() || !String(customerPhone || '').trim()) return null;
    return this.db.prepare(`SELECT * FROM restaurant_food_delivery_recovery_quotes
      WHERE approval_id=? AND customer_phone=? LIMIT 1`)
      .bind(String(approvalId), String(customerPhone)).first();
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
          prep_started_at=?, prep_deadline_at=?,
          prep_status='PREPARING',
          actual_restaurant_share_cents=?, actual_courier_share_cents=?,
          actual_integration_share_cents=?, actual_paystack_share_cents=?,
          paystack_fee_cents=?, fee_reconciliation_state=?, paystack_transaction_id=?, settlement_reconciliation_state=?,
          payment_event_id=?, paid_at=?, status='PAID', updated_at=?
      WHERE order_id=? AND payment_reference=? AND status='PAYMENT_PENDING'
        AND payment_status='PENDING' AND payment_split_state='UNVERIFIED' AND customer_total_cents=?`)
      .bind(Number(paidAt),
        Number(paidAt) + Math.max(10, Math.min(180, Number(row.prep_target_minutes) || 30)) * 60 * 1000,
        actualRestaurant, actualCourier, actualIntegration, actualPaystack, fee,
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

  async quarantineStaleCourierBookingClaims(now = Date.now(), leaseMs = 5 * 60 * 1000) {
    if (!this.db || !Number.isSafeInteger(Number(now)) || Number(now) <= 0 ||
        !Number.isSafeInteger(Number(leaseMs)) || Number(leaseMs) < 1000) return 0;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_state='UNCERTAIN',
          courier_booking_error='STALE_COURIER_BOOKING_CLAIM',
          courier_failure_customer_notice_state='PENDING',
          courier_failure_owner_notice_state='PENDING', updated_at=?
      WHERE status='PAID' AND payment_status='PAID'
        AND courier_booking_state='PROCESSING'
        AND courier_booking_attempted_at<=? AND courier_booking_id IS NULL`)
      .bind(Number(now), Number(now) - Number(leaseMs)).run();
    return Number(result?.meta?.changes || 0);
  }

  async reconcileCourierBookingEvidence({
    orderId, bookingId, providerId, trackingUrl, etaMinutes,
    reviewer, evidenceReference, now = Date.now()
  }) {
    const order = String(orderId || '').trim();
    const booking = String(bookingId || '').trim();
    const provider = String(providerId || '').trim();
    const reviewerName = String(reviewer || '').trim();
    const evidence = String(evidenceReference || '').trim();
    const eta = Number(etaMinutes);
    let safeTracking = null;
    try {
      const parsed = new URL(String(trackingUrl || ''));
      if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) safeTracking = parsed.toString();
    } catch {}
    if (!this.db || typeof this.db.batch !== 'function' ||
        !order || order.length > 128 ||
        !/^[A-Za-z0-9._:-]{1,160}$/.test(booking) ||
        !/^[A-Za-z0-9._-]{1,100}$/.test(provider) ||
        reviewerName.length < 2 || reviewerName.length > 120 ||
        evidence.length < 8 || evidence.length > 500 || /[\r\n<>]/.test(evidence) ||
        !Number.isSafeInteger(eta) || eta <= 0 || eta > 10080 ||
        !Number.isSafeInteger(Number(now)) || Number(now) <= 0) {
      return { updated: false, reason: 'INVALID_COURIER_RECONCILIATION_EVIDENCE' };
    }
    const timestamp = Number(now);
    const reconciliationId = crypto.randomUUID();
    const results = await this.db.batch([
      this.db.prepare(`INSERT INTO food_courier_booking_reconciliation_audit
        (reconciliation_id, order_id, provider_id, booking_id, reviewer, evidence_reference, created_at)
        SELECT ?, order_id, courier_provider, ?, ?, ?, ?
        FROM restaurant_orders
        WHERE order_id=? AND courier_provider=? AND status='PAID'
          AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_status='READY' AND courier_booking_state='UNCERTAIN'
          AND courier_booking_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM restaurant_orders other WHERE other.courier_booking_id=?)
          AND NOT EXISTS (SELECT 1 FROM food_courier_booking_reconciliation_audit WHERE order_id=? OR booking_id=?)`)
        .bind(reconciliationId, booking, reviewerName, evidence, timestamp,
          order, provider, booking, order, booking),
      this.db.prepare(`UPDATE restaurant_orders
        SET courier_booking_id=?, courier_tracking_url=?, courier_eta_minutes=?,
            delivery_status='BOOKED', courier_booking_state='BOOKED',
            courier_booking_error=NULL, status='COURIER_BOOKED',
            courier_booking_customer_notice_state='PENDING',
            courier_booking_owner_notice_state='PENDING',
            courier_booking_customer_notice_error=NULL,
            courier_booking_owner_notice_error=NULL, updated_at=?
        WHERE order_id=? AND courier_provider=? AND status='PAID'
          AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_status='READY' AND courier_booking_state='UNCERTAIN'
          AND courier_booking_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM restaurant_orders other WHERE other.courier_booking_id=? AND other.order_id<>?)
          AND EXISTS (SELECT 1 FROM food_courier_booking_reconciliation_audit
            WHERE reconciliation_id=? AND order_id=? AND booking_id=?)`)
        .bind(booking, safeTracking, eta, timestamp, order, provider,
          booking, order, reconciliationId, order, booking),
      this.db.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET courier_booking_id=?, courier_tracking_url=?, courier_eta_minutes=?,
            courier_booked_at=?, offer_state='BOOKED', updated_at=?
        WHERE order_id=? AND offer_state='UNCERTAIN' AND payment_state='VERIFIED'
          AND courier_booking_id IS NULL
          AND EXISTS (SELECT 1 FROM restaurant_orders o
            WHERE o.order_id=restaurant_food_delivery_recovery_quotes.order_id
              AND o.courier_booking_id=? AND o.courier_booking_state='BOOKED')`)
        .bind(booking, safeTracking, eta, timestamp, timestamp, order, booking)
    ]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
        Number(results?.[1]?.meta?.changes || 0) !== 1) {
      return { updated: false, reason: 'COURIER_RECONCILIATION_NOT_APPLIED' };
    }
    return { updated: true, reconciliationId, orderId: order, bookingId: booking };
  }

  async claimCourierBooking(orderId) {
    if (!this.db || !String(orderId || '').trim()) return false;
    const now = Date.now();
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET courier_booking_state='PROCESSING', courier_booking_attempted_at=?,
          courier_booking_attempt_count=courier_booking_attempt_count+1, updated_at=?
      WHERE order_id=? AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED' AND prep_status='READY'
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
        AND payment_split_state='VERIFIED' AND prep_status='READY'
        AND courier_booking_id IS NULL AND courier_booking_state='PROCESSING'
        AND NOT EXISTS (SELECT 1 FROM restaurant_orders other WHERE other.courier_booking_id=? AND other.order_id<>?)`)
      .bind(String(bookingId), safeTracking, etaMinutes, Date.now(), String(orderId), String(bookingId), String(orderId)).run();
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
    const safeBookingId = String(bookingId || '').trim();
    // Provider identifiers are opaque, but constrain their accepted alphabet
    // and length before they reach D1 queries or durable event identifiers.
    if (!this.db?.batch || !/^[A-Za-z0-9._:-]{1,160}$/.test(safeBookingId) || !allowed[normalized]) {
      return { updated: false, reason: 'INVALID_STATUS' };
    }
    const row = await this.db.prepare(
      `SELECT o.order_id, o.customer_phone, o.delivery_status, m.owner_phone,
        (SELECT COUNT(*) FROM restaurant_orders WHERE courier_booking_id=?) AS booking_count
       FROM restaurant_orders o LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
       WHERE o.courier_booking_id=? AND o.courier_booking_state='BOOKED' LIMIT 1`
    ).bind(safeBookingId, safeBookingId).first();
    if (!row) return { updated: false, reason: 'BOOKING_NOT_FOUND' };
    if (Number(row.booking_count) !== 1) {
      return { updated: false, reason: 'BOOKING_ID_NOT_UNIQUE' };
    }
    const current = allowed[String(row.delivery_status || '').toUpperCase()] || 0;
    if (row.delivery_status === 'DELIVERED' || allowed[normalized] < current) {
      return { updated: false, reason: 'STATUS_REGRESSION' };
    }
    if (allowed[normalized] === current) return { updated: false, reason: 'DUPLICATE_STATUS' };
    const now = Date.now();
    const eventId = `${safeBookingId}:${normalized}`;
    const results = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_orders
        SET delivery_status=?, status=?, delivered_at=CASE WHEN ?='DELIVERED' THEN ? ELSE delivered_at END, updated_at=?
        WHERE courier_booking_id=? AND courier_booking_state='BOOKED' AND delivery_status=?
          AND (SELECT COUNT(*) FROM restaurant_orders WHERE courier_booking_id=?)=1`)
        .bind(normalized, normalized === 'FAILED' ? 'DELIVERY_FAILED' : normalized,
          normalized, now, now, safeBookingId, row.delivery_status, safeBookingId),
      this.db.prepare(`INSERT OR IGNORE INTO restaurant_delivery_status_notifications
        (event_id, order_id, booking_id, delivery_status, customer_phone, owner_phone,
          notification_state, owner_notification_state, owner_notification_error, created_at, updated_at)
        SELECT ?, o.order_id, o.courier_booking_id, ?, o.customer_phone, m.owner_phone,
          'PENDING',
          CASE WHEN m.owner_phone IS NULL OR TRIM(m.owner_phone)='' THEN 'REJECTED' ELSE 'PENDING' END,
          CASE WHEN m.owner_phone IS NULL OR TRIM(m.owner_phone)='' THEN 'RESTAURANT_CONTACT_MISSING' ELSE NULL END,
          ?, ?
        FROM restaurant_orders o LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.courier_booking_id=? AND o.courier_booking_state='BOOKED' AND o.delivery_status=?
          AND (SELECT COUNT(*) FROM restaurant_orders WHERE courier_booking_id=?)=1`)
        .bind(eventId, normalized, now, now, safeBookingId, normalized, safeBookingId)
    ]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
      return { updated: false, reason: 'STATUS_CHANGED_CONCURRENTLY' };
    }
    return { updated: true, orderId: row.order_id, eventId, notificationQueued: true };
  }

  async claimDeliveryStatusOwnerNotification(eventId) {
    if (!this.db || !String(eventId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_delivery_status_notifications
      SET owner_notification_state='PROCESSING', owner_notification_error=NULL, updated_at=?
      WHERE event_id=? AND owner_notification_state='PENDING' AND owner_phone IS NOT NULL AND TRIM(owner_phone)<>''`)
      .bind(Date.now(), String(eventId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishDeliveryStatusOwnerNotification(eventId, state, reason = null) {
    if (!this.db || !['SENT','UNCERTAIN','REJECTED'].includes(state) || !String(eventId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_delivery_status_notifications
      SET owner_notification_state=?, owner_notification_error=?, updated_at=?
      WHERE event_id=? AND owner_notification_state='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(eventId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async claimDeliveryStatusNotification(eventId) {
    if (!this.db || !String(eventId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_delivery_status_notifications
      SET notification_state='PROCESSING', notification_error=NULL, updated_at=?
      WHERE event_id=? AND notification_state='PENDING'`)
      .bind(Date.now(), String(eventId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishDeliveryStatusNotification(eventId, state, reason = null) {
    if (!this.db || !['SENT','UNCERTAIN','REJECTED'].includes(state) || !String(eventId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_delivery_status_notifications
      SET notification_state=?, notification_error=?, updated_at=?
      WHERE event_id=? AND notification_state='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(eventId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  // Direct restaurant profile/menu mutations are disabled until each operation
  // is wired to the central action-bound approval ledger. Owner identity alone
  // is not authorisation for a consequential write.
  async updatePickupAddress() {
    return false;
  }

  async setRestaurantStatus() {
    return false;
  }

  async updateMenuItem() {
    return { updated: false, itemName: null, reason: 'CENTRAL_ACTION_APPROVAL_REQUIRED' };
  }

  async prepareItemAvailabilityChange(ownerPhone, itemQuery, available) {
    if (typeof available !== 'boolean') throw new TypeError('Availability must be an explicit boolean.');
    if (!this.db || !String(itemQuery || '').trim()) return { found: false };
    const row = await this.db.prepare(`SELECT restaurant_id, restaurant_name, items_json
      FROM restaurant_menus WHERE owner_phone=? AND status='ACTIVE' LIMIT 1`)
      .bind(String(ownerPhone)).first();
    if (!row) return { found: false };
    let items;
    try { items = JSON.parse(row.items_json || '[]'); } catch { return { found: false, reason: 'INVALID_MENU' }; }
    if (!Array.isArray(items)) return { found: false, reason: 'INVALID_MENU' };
    const query = String(itemQuery).trim().toLocaleLowerCase();
    const matches = items.filter(item => String(item?.name || '').trim().toLocaleLowerCase() === query);
    if (matches.length !== 1) return { found: false, ambiguous: matches.length > 1 };
    const item = matches[0];
    if (!String(item.id || '').trim()) return { found: false, reason: 'INVALID_ITEM_ID' };
    if (item.available === available) return { found: true, unchanged: true, itemName: item.name };
    const nextItems = items.map(entry => entry.id === item.id ? { ...entry, available } : entry);
    return {
      found: true, restaurantId: row.restaurant_id, restaurantName: row.restaurant_name,
      itemId: item.id, itemName: item.name, available,
      expectedItemsJson: row.items_json, nextItemsJson: JSON.stringify(nextItems)
    };
  }

  // Legacy direct mutation remains disabled; callers must use the exact
  // preview + central approval + atomic commit workflow above.
  async updateItemAvailability(ownerPhone, itemQuery, available) {
    if (typeof available !== 'boolean') throw new TypeError('Availability must be an explicit boolean.');
    return { updated: false, itemName: null, reason: 'CENTRAL_ACTION_APPROVAL_REQUIRED' };
  }

  async updateItemAvailabilityWithApproval({
    ownerPhone, restaurantId, itemId, available, expectedItemsJson, nextItemsJson,
    approvalId, payloadHash, expiresAt
  }) {
    if (!this.db || typeof this.db.batch !== 'function') throw new Error('ATOMIC_RESTAURANT_APPROVAL_STORAGE_UNAVAILABLE');
    const rawOwner = String(ownerPhone || '').trim();
    const actorMatch = rawOwner.match(/^(\+?\d{10,15})(?:@(c\.us|s\.whatsapp\.net))?$/i);
    if (!actorMatch || !String(restaurantId || '').trim() || !String(approvalId || '').trim() ||
        !/^[a-f0-9]{64}$/i.test(String(payloadHash || '')) ||
        typeof expectedItemsJson !== 'string' || typeof nextItemsJson !== 'string' ||
        !Number.isFinite(Number(expiresAt)) || Number(expiresAt) <= Date.now()) {
      throw new Error('INVALID_OR_EXPIRED_STOCK_APPROVAL');
    }
    let before, after;
    try { before = JSON.parse(expectedItemsJson); after = JSON.parse(nextItemsJson); } catch { throw new Error('INVALID_STOCK_SNAPSHOT'); }
    if (!Array.isArray(before) || !Array.isArray(after) || before.length !== after.length) {
      throw new Error('INVALID_STOCK_CHANGE');
    }
    const changed = before.map((item, index) => {
      if (!item || !after[index] || item.id !== after[index].id) return null;
      const target = after[index];
      const beforeCopy = { ...item };
      const afterCopy = { ...target };
      delete beforeCopy.available;
      delete afterCopy.available;
      return JSON.stringify(beforeCopy) === JSON.stringify(afterCopy) &&
        item.available !== target.available && typeof target.available === 'boolean'
        ? { ...item, available: target.available } : null;
    });
    if (changed.filter(Boolean).length !== 1 ||
        JSON.stringify(before.map((item, index) => changed[index] || item)) !== JSON.stringify(after)) {
      throw new Error('INVALID_STOCK_CHANGE');
    }
    const changedItem = changed.find(Boolean);
    if (!String(itemId || '').trim() || changedItem.id !== itemId ||
        typeof available !== 'boolean' || changedItem.available !== available) {
      throw new Error('STOCK_APPROVAL_TARGET_MISMATCH');
    }
    const expectedPayloadHash = await hashApprovalPayload({
      ownerPhone: rawOwner, restaurantId: String(restaurantId), itemId: String(itemId),
      expectedItemsJson, nextItemsJson, available
    });
    if (expectedPayloadHash !== String(payloadHash).toLowerCase()) {
      throw new Error('STOCK_APPROVAL_PAYLOAD_MISMATCH');
    }
    const actorId = actorMatch[1].replace(/^\+/, '');
    const now = Date.now();
    const writeMenu = this.db.prepare(`UPDATE restaurant_menus SET items_json=?, updated_at=?
      WHERE owner_phone=? AND restaurant_id=? AND status='ACTIVE' AND items_json=?
        AND EXISTS (SELECT 1 FROM mrai_action_approval_locks
          WHERE user_id=? AND approval_id=? AND domain='RESTAURANT_MENU'
            AND action='UPDATE_ITEM_AVAILABILITY' AND resource_id=? AND payload_hash=? AND expires_at>?)
        AND NOT EXISTS (SELECT 1 FROM mrai_action_approval_tombstones
          WHERE approval_id=?))`)
      .bind(nextItemsJson, now, rawOwner, restaurantId, expectedItemsJson,
        actorId, approvalId, approvalId, payloadHash, now, approvalId);
    const tombstone = this.db.prepare(`INSERT INTO mrai_action_approval_tombstones
      (approval_id,user_id,domain,action,resource_id,payload_hash,expires_at,terminal_state,terminal_at)
      SELECT approval_id,user_id,domain,action,resource_id,payload_hash,expires_at,'CONSUMED',?
      FROM mrai_action_approval_locks WHERE user_id=? AND approval_id=?
        AND domain='RESTAURANT_MENU' AND action='UPDATE_ITEM_AVAILABILITY'
        AND resource_id=? AND payload_hash=? AND expires_at>?
        AND EXISTS (SELECT 1 FROM restaurant_menus WHERE owner_phone=?
          AND restaurant_id=? AND items_json=? AND updated_at=?)
      ON CONFLICT(approval_id) DO NOTHING`)
      .bind(now, actorId, approvalId, approvalId, payloadHash, now,
        rawOwner, restaurantId, nextItemsJson, now);
    const consume = this.db.prepare(`DELETE FROM mrai_action_approval_locks
      WHERE user_id=? AND approval_id=? AND domain='RESTAURANT_MENU'
        AND action='UPDATE_ITEM_AVAILABILITY' AND resource_id=? AND payload_hash=? AND expires_at>?
        AND EXISTS (SELECT 1 FROM mrai_action_approval_tombstones
          WHERE approval_id=? AND user_id=? AND domain='RESTAURANT_MENU'
            AND action='UPDATE_ITEM_AVAILABILITY' AND resource_id=? AND payload_hash=?
            AND terminal_state='CONSUMED' AND terminal_at=?)`)
      .bind(actorId, approvalId, approvalId, payloadHash, now,
        approvalId, actorId, approvalId, payloadHash, now);
    const results = await this.db.batch([writeMenu, tombstone, consume]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
        Number(results?.[2]?.meta?.changes || 0) !== 1) {
      throw new Error('STOCK_CHANGE_OR_APPROVAL_NOT_CONFIRMED');
    }
    return { updated: true };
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
    const actorMatch = rawOwner.match(/^(\+?\d{10,15})(?:@(c\.us|s\.whatsapp\.net))?$/i);
    if (!actorMatch || !String(approvalId || '').trim() ||
        !/^[a-f0-9]{64}$/i.test(String(payloadHash || '')) ||
        !Number.isFinite(Number(expiresAt)) || Number(expiresAt) <= Date.now() ||
        !String(restaurantName || '').trim() || !Array.isArray(items) || items.length === 0 ||
        items.some(item => !String(item?.name || '').trim() ||
          !Number.isInteger(item?.priceCents) || item.priceCents <= 0)) {
      throw new Error('The reviewed menu or its approval is invalid or expired.');
    }
    const actorId = actorMatch[1].replace(/^\+/, '');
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
    // Record the terminal approval ID in the same transaction as the
    // reviewed menu write and lock consumption. A deleted lock without this
    // tombstone could otherwise be reserved again under the same approval ID.
    const tombstoneApproval = this.db.prepare(`
      INSERT INTO mrai_action_approval_tombstones
        (approval_id, user_id, domain, action, resource_id, payload_hash,
         expires_at, terminal_state, terminal_at)
      SELECT l.approval_id, l.user_id, l.domain, l.action, l.resource_id,
        l.payload_hash, l.expires_at, 'CONSUMED', ?
      FROM mrai_action_approval_locks l
      WHERE l.user_id = ? AND l.approval_id = ? AND l.domain = 'RESTAURANT_MENU'
        AND l.action = 'PUBLISH_RESTAURANT_MENU' AND l.resource_id = ?
        AND l.payload_hash = ? AND l.expires_at > ?
        AND EXISTS (
          SELECT 1 FROM restaurant_menus
          WHERE owner_phone = ? AND restaurant_name = ? AND items_json = ?
            AND status = 'ACTIVE' AND confirmed_at = ? AND updated_at = ?
        )
      ON CONFLICT(approval_id) DO NOTHING
    `).bind(
      now, actorId, approvalId, approvalId, payloadHash, now,
      rawOwner, restaurantName, itemsJson, now, now
    );
    const consumeApproval = this.db.prepare(`
      DELETE FROM mrai_action_approval_locks
      WHERE user_id = ? AND approval_id = ? AND domain = 'RESTAURANT_MENU'
        AND action = 'PUBLISH_RESTAURANT_MENU' AND resource_id = ?
        AND payload_hash = ? AND expires_at > ?
        AND EXISTS (
          SELECT 1 FROM mrai_action_approval_tombstones t
          WHERE t.approval_id = ? AND t.user_id = ? AND t.domain = 'RESTAURANT_MENU'
            AND t.action = 'PUBLISH_RESTAURANT_MENU' AND t.resource_id = ?
            AND t.payload_hash = ? AND t.terminal_state = 'CONSUMED'
            AND t.terminal_at = ?
        )
    `).bind(
      actorId, approvalId, approvalId, payloadHash, now,
      approvalId, actorId, approvalId, payloadHash, now
    );
    const results = await this.db.batch([writeMenu, tombstoneApproval, consumeApproval]);
    const written = Number(results?.[0]?.meta?.changes || 0) === 1;
    const consumed = Number(results?.[2]?.meta?.changes || 0) === 1;
    if (!written || !consumed) {
      // A missing/mismatched reservation must never be reported as published.
      // If D1 reports an impossible partial result, fail closed for operator
      // reconciliation rather than retrying or claiming success.
      throw new Error('MENU_APPROVAL_OR_ATOMIC_PUBLICATION_NOT_CONFIRMED');
    }
    return { restaurantId: id, confirmedAt: now };
  }

  // Legacy publication is deliberately disabled. All menu publication must
  // use saveConfirmedMenuWithApproval so the exact review and central approval
  // are consumed atomically. Keeping this method fail-closed protects any
  // forgotten or future caller from silently publishing without authorisation.
  async saveConfirmedMenu() {
    throw new Error('CENTRAL_ACTION_APPROVAL_REQUIRED: use saveConfirmedMenuWithApproval');
  }


  async createPendingOrder(order) {
    if (!this.db) throw new Error('Restaurant order storage is not configured.');
    const items = Array.isArray(order?.items) ? order.items : [{
      id: 'legacy-single-item', name: order?.itemName, priceCents: order?.itemPriceCents, quantity: 1
    }];
    const validItems = items.length > 0 && items.length <= 20 && items.every(item =>
      String(item?.name || '').trim().length > 0 &&
      Number.isSafeInteger(item?.priceCents) && item.priceCents > 0 &&
      (item?.quantity === undefined || (Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 20)));
    const normalizedItems = validItems ? items.map(item => ({
      id: String(item.id || ''), name: String(item.name).trim(),
      priceCents: item.priceCents, quantity: item.quantity === undefined ? 1 : item.quantity
    })) : [];
    const itemSubtotalCents = validItems ? normalizedItems.reduce((sum, item) => sum + item.priceCents * item.quantity, 0) : 0;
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
    if (!Array.isArray(currentMenu) || !normalizedItems.every(item => currentMenu.some(current =>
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
        JSON.stringify(normalizedItems),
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
        String(saved.items_json || '') !== JSON.stringify(normalizedItems) ||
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
              m.pickup_address AS current_pickup_address,
              m.prep_time_minutes AS restaurant_prep_time_minutes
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
        const now = Date.now();
        const rejected = await this.db.batch([
          this.db.prepare("UPDATE restaurant_orders SET status='REJECTED_BY_RESTAURANT', updated_at=? WHERE order_id=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?")
            .bind(now, String(orderId), now),
          this.db.prepare(`INSERT OR IGNORE INTO restaurant_order_customer_notifications
            (event_id, order_id, recipient_phone, notification_type, message_text, notification_state, created_at, updated_at)
            SELECT ?, order_id, customer_phone, 'ORDER_REJECTED',
              ?, 'PENDING', ?, ? FROM restaurant_orders
            WHERE order_id=? AND status='REJECTED_BY_RESTAURANT'`)
            .bind(`${String(orderId)}:ORDER_REJECTED`, `❌ *Restaurant could not confirm your order*\n\nOrder: *${String(orderId)}* was not accepted because the menu, price, availability or pickup details changed. No payment link was created and no payment was taken. Please place a fresh order.`, now, now, String(orderId))
        ]);
        return { updated: false, reason: 'MENU_CHANGED', customerPhone: row.customer_phone, notificationQueued: Number(rejected?.[1]?.meta?.changes || 0) === 1 };
      }
    }
    const now = Date.now();
    const updateStatement = decision === 'ACCEPTED_BY_RESTAURANT'
      ? this.db.prepare(`UPDATE restaurant_orders SET status=?,
          restaurant_accepted_at=?, prep_target_minutes=?,
          prep_status='NOT_STARTED', updated_at=?
          WHERE order_id=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?
            AND EXISTS (
              SELECT 1 FROM restaurant_menus m
              WHERE m.restaurant_id=restaurant_orders.restaurant_id
                AND m.status='ACTIVE' AND m.items_json=? AND m.confirmed_at=?
                AND m.pickup_address=?
            )`)
          .bind(decision, now,
            Math.max(10, Math.min(180, Number(row.restaurant_prep_time_minutes) || 30)),
            now, String(orderId), now,
            String(row.current_items_json), Number(row.menu_confirmed_at),
            String(row.current_pickup_address || ''))
      : this.db.prepare(
          "UPDATE restaurant_orders SET status=?, updated_at=? WHERE order_id=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?"
        ).bind(decision, now, String(orderId), now);
    const accepted = decision === 'ACCEPTED_BY_RESTAURANT';
    const noticeText = accepted
      ? `🍽️ *Restaurant accepted your order*\\n\\n${row.restaurant_name} accepted order *${row.order_id}*. To continue, reply:\\n*PAY ORDER ${row.order_id} your@email.com*\\n\\nPayment and courier booking are still pending. Do not assume the order is confirmed until mrAI verifies payment and confirms the courier.`
      : `❌ *Restaurant could not accept your order*\\n\\n${row.restaurant_name} declined order *${row.order_id}*. No payment was taken. You can choose another restaurant.`;
    const result = await this.db.batch([
      updateStatement,
      this.db.prepare(`INSERT OR IGNORE INTO restaurant_order_customer_notifications
        (event_id, order_id, recipient_phone, notification_type, message_text, notification_state, created_at, updated_at)
        SELECT ?, order_id, customer_phone, ?, ?, 'PENDING', ?, ?
        FROM restaurant_orders WHERE order_id=? AND status=?`)
        .bind(`${String(orderId)}:${accepted ? 'ORDER_ACCEPTED' : 'ORDER_REJECTED'}`,
          accepted ? 'ORDER_ACCEPTED' : 'ORDER_REJECTED', noticeText, now, now,
          String(orderId), decision)
    ]);
    if (Number(result?.[0]?.meta?.changes || 0) !== 1) return { updated: false, reason: 'ALREADY_DECIDED' };
    return { updated: true, order: row, customerPhone: row.customer_phone, status: decision, notificationQueued: true };
  }

  async confirmOrderReady(ownerPhone, orderId) {
    if (!this.db || !String(ownerPhone || '').trim() ||
        !/^[A-Za-z0-9_-]{6,100}$/.test(String(orderId || ''))) {
      return { updated: false, reason: 'INVALID_REQUEST' };
    }
    const now = Date.now();
    const result = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_orders
        SET prep_status='READY', prep_ready_at=?, updated_at=?
        WHERE order_id=? AND status='PAID' AND payment_status='PAID'
          AND payment_split_state='VERIFIED'
          AND prep_status IN ('PREPARING','DELAYED','OVERDUE','ESCALATED','UNRESOLVED')
          AND customer_cancel_requested_at IS NULL
          AND courier_booking_id IS NULL
          AND EXISTS (
            SELECT 1 FROM restaurant_menus m
            WHERE m.restaurant_id=restaurant_orders.restaurant_id
              AND m.owner_phone=? AND m.status='ACTIVE'
          )`).bind(now, now, String(orderId), String(ownerPhone)),
      this.db.prepare(`INSERT OR IGNORE INTO restaurant_order_customer_notifications
        (event_id, order_id, recipient_phone, notification_type, message_text, notification_state, created_at, updated_at)
        SELECT ?, order_id, customer_phone, 'FOOD_READY',
          '🍽️ *Your food is ready*\\n\\n' || restaurant_name || ' has confirmed order *' || order_id || '* is ready. mrAI is now arranging the courier. We will confirm once the courier booking is accepted.',
          'PENDING', ?, ? FROM restaurant_orders
        WHERE order_id=? AND prep_status='READY' AND prep_ready_at=?
          AND status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED'`)
        .bind(`${String(orderId)}:FOOD_READY`, now, now, String(orderId), now)
    ]);
    if (Number(result?.[0]?.meta?.changes || 0) !== 1) {
      return { updated: false, reason: 'ORDER_NOT_READY_FOR_CONFIRMATION' };
    }
    const order = await this.db.prepare(
      'SELECT order_id, customer_phone, restaurant_name FROM restaurant_orders WHERE order_id=? LIMIT 1'
    ).bind(String(orderId)).first();
    return { updated: true, order, notificationQueued: true };
  }

  async reportPreparationDelay(ownerPhone, orderId, additionalMinutes) {
    const minutes = Number(additionalMinutes);
    // One owner-requested extension per order, capped at 30 minutes.
    // A populated revised deadline is the durable single-use marker.
    if (!this.db || !String(ownerPhone || '').trim() ||
        !/^[A-Za-z0-9_-]{6,100}$/.test(String(orderId || '')) ||
        !Number.isInteger(minutes) || minutes < 5 || minutes > 30) {
      return { updated: false, reason: 'INVALID_DELAY' };
    }
    const revisedEta = Date.now() + minutes * 60 * 1000;
    const result = await this.db.prepare(`UPDATE restaurant_orders
      SET prep_status='DELAYED', prep_deadline_at=?, prep_revised_deadline_at=?,
          prep_delay_customer_notice_state='PENDING',
          prep_delay_customer_notice_error=NULL, updated_at=?
      WHERE order_id=? AND status='PAID' AND payment_status='PAID'
        AND payment_split_state='VERIFIED'
        AND prep_status IN ('PREPARING','DELAYED','OVERDUE')
        AND prep_revised_deadline_at IS NULL
        AND courier_booking_id IS NULL
        AND EXISTS (
          SELECT 1 FROM restaurant_menus m
          WHERE m.restaurant_id=restaurant_orders.restaurant_id
            AND m.owner_phone=? AND m.status='ACTIVE'
        )`).bind(revisedEta, revisedEta, Date.now(), String(orderId), String(ownerPhone)).run();
    return Number(result?.meta?.changes || 0) === 1
      ? { updated: true, revisedEta }
      : { updated: false, reason: 'ORDER_NOT_ELIGIBLE_FOR_DELAY' };
  }

  async requestUnresolvedPaidOrderCancellation(customerPhone, orderId) {
    if (!this.db?.batch || !String(customerPhone || '').trim() ||
        !String(orderId || '').trim()) {
      return { updated: false, reason: 'INVALID_REQUEST' };
    }
    const now = Date.now();
    const eventId = `${String(orderId)}:PAID_PREP_UNRESOLVED_CANCEL_REQUESTED`;
    const message = `⚠️ *Customer requested cancellation of an unresolved paid order*\\n\\nOrder: *${String(orderId)}*\\nThe customer has requested cancellation after the agreed preparation target and escalation window. Do not dispatch or hand over food. A full original-payment refund is subject to the independent two-person review process; no refund has been submitted yet.`;
    const results = await this.db.batch([
      this.db.prepare(`UPDATE restaurant_orders
        SET customer_cancel_requested_at=?, updated_at=?
        WHERE order_id=? AND customer_phone=?
          AND status='PAID' AND payment_status='PAID'
          AND payment_split_state='VERIFIED'
          AND prep_status='UNRESOLVED'
          AND courier_booking_state='NOT_STARTED'
          AND courier_booking_id IS NULL
          AND customer_cancel_requested_at IS NULL
          AND NOT EXISTS (
            SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
            WHERE r.order_id=restaurant_orders.order_id AND (
              r.payment_state IN ('PENDING','VERIFIED','UNCERTAIN') OR
              r.offer_state IN ('APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED',
                'BOOKING_PROCESSING','BOOKED','UNCERTAIN')
            )
          )`).bind(now, now, String(orderId), String(customerPhone)),
      this.db.prepare(`INSERT OR IGNORE INTO restaurant_order_cancellation_notifications
        (event_id, order_id, recipient_phone, message_text, notification_state, created_at, updated_at)
        SELECT ?, o.order_id, m.owner_phone, ?, 'PENDING', ?, ?
        FROM restaurant_orders o
        JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.order_id=? AND o.customer_phone=?
          AND o.customer_cancel_requested_at=? AND m.owner_phone IS NOT NULL
          AND TRIM(m.owner_phone)<>''`)
        .bind(eventId, message, now, now, String(orderId), String(customerPhone), now)
    ]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
      const row = await this.db.prepare(`SELECT customer_phone, status, payment_status,
        payment_split_state, prep_status, courier_booking_state, courier_booking_id,
        customer_cancel_requested_at
        FROM restaurant_orders WHERE order_id=? LIMIT 1`).bind(String(orderId)).first();
      if (!row) return { updated: false, reason: 'NOT_FOUND' };
      if (String(row.customer_phone) !== String(customerPhone)) return { updated: false, reason: 'NOT_AUTHORISED' };
      if (row.customer_cancel_requested_at) return { updated: false, reason: 'ALREADY_REQUESTED' };
      return { updated: false, reason: 'NOT_ELIGIBLE' };
    }
    return { updated: true, notificationQueued: Number(results?.[1]?.meta?.changes || 0) === 1 };
  }

  async cancelPendingOrder(customerPhone, orderId) {
    if (!this.db?.batch || !String(customerPhone || '').trim() || !String(orderId || '').trim()) {
      return { updated: false, reason: 'INVALID_REQUEST' };
    }
    const row = await this.db.prepare(
      `SELECT o.*, m.owner_phone, m.restaurant_name AS current_restaurant_name
       FROM restaurant_orders o
       LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
       WHERE o.order_id=? AND o.status='PENDING_RESTAURANT' LIMIT 1`
    ).bind(String(orderId)).first();
    if (!row) return { updated: false, reason: 'NOT_PENDING' };
    if (String(row.customer_phone) !== String(customerPhone)) {
      return { updated: false, reason: 'NOT_AUTHORISED' };
    }
    const now = Date.now();
    const eventId = `${String(orderId)}:CUSTOMER_CANCELLED`;
    const message = `❌ *Customer cancelled order request*\\n\\nOrder: *${String(orderId)}*\\nThe customer cancelled before restaurant acceptance. Do not prepare this order.`;
    const results = await this.db.batch([
      this.db.prepare(
        `UPDATE restaurant_orders SET status='CANCELLED', updated_at=?
         WHERE order_id=? AND customer_phone=? AND status='PENDING_RESTAURANT' AND quote_expires_at>?`
      ).bind(now, String(orderId), String(customerPhone), now),
      this.db.prepare(`INSERT OR IGNORE INTO restaurant_order_cancellation_notifications
        (event_id, order_id, recipient_phone, message_text, notification_state, created_at, updated_at)
        SELECT ?, o.order_id, m.owner_phone, ?, 'PENDING', ?, ?
        FROM restaurant_orders o
        JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.order_id=? AND o.status='CANCELLED' AND m.owner_phone IS NOT NULL AND TRIM(m.owner_phone)<>''`)
        .bind(eventId, message, now, now, String(orderId))
    ]);
    if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
      return { updated: false, reason: Number(row.quote_expires_at) <= now ? 'QUOTE_EXPIRED' : 'ALREADY_DECIDED' };
    }
    return {
      updated: true,
      order: row,
      ownerPhone: row.owner_phone || null,
      restaurantName: row.current_restaurant_name || row.restaurant_name,
      customerPhone: row.customer_phone,
      notificationQueued: Number(results?.[1]?.meta?.changes || 0) === 1
    };
  }

  async claimRestaurantOrderCancellationNotification(eventId) {
    if (!this.db || !String(eventId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_order_cancellation_notifications
      SET notification_state='PROCESSING', notification_error=NULL, updated_at=?
      WHERE event_id=? AND notification_state='PENDING'`)
      .bind(Date.now(), String(eventId)).run();
    return Number(result?.meta?.changes || 0) === 1;
  }

  async finishRestaurantOrderCancellationNotification(eventId, state, reason = null) {
    if (!this.db || !['SENT','UNCERTAIN','REJECTED'].includes(state) || !String(eventId || '').trim()) return false;
    const result = await this.db.prepare(`UPDATE restaurant_order_cancellation_notifications
      SET notification_state=?, notification_error=?, updated_at=?
      WHERE event_id=? AND notification_state='PROCESSING'`)
      .bind(state, reason ? String(reason).slice(0, 120) : null, Date.now(), String(eventId)).run();
    return Number(result?.meta?.changes || 0) === 1;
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
