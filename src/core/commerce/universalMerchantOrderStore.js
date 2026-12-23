/**
 * Core-owned universal merchant order persistence.
 *
 * This module stores an immutable, actor/task-bound order proposal and
 * token-fenced lifecycle facts. It does not call merchants, payment providers,
 * or couriers. External effects remain behind the Core execution/approval gate.
 */
const fail = (code) => ({ ok: false, code });
const id = (value) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(value);
const cents = (value, allowZero = false) => Number.isSafeInteger(value) && (allowZero ? value >= 0 : value > 0);
const validEmail = (value) => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const transitions = Object.freeze({
  PREPARED: new Set(['AWAITING_APPROVAL', 'CANCELLED']),
  AWAITING_APPROVAL: new Set(['APPROVED', 'CANCELLED']),
  APPROVED: new Set(['PAYMENT_PENDING', 'MERCHANT_PENDING', 'CANCELLED']),
  PAYMENT_PENDING: new Set(['MERCHANT_PENDING', 'UNCERTAIN', 'RECONCILIATION_REQUIRED', 'CANCELLED']),
  MERCHANT_PENDING: new Set(['READY_FOR_COLLECTION', 'READY_FOR_COURIER', 'UNCERTAIN', 'RECONCILIATION_REQUIRED']),
  READY_FOR_COLLECTION: new Set(['COMPLETED', 'UNCERTAIN', 'RECONCILIATION_REQUIRED']),
  READY_FOR_COURIER: new Set(['IN_DELIVERY', 'UNCERTAIN', 'RECONCILIATION_REQUIRED']),
  IN_DELIVERY: new Set(['COMPLETED', 'UNCERTAIN', 'RECONCILIATION_REQUIRED']),
  UNCERTAIN: new Set(['RECONCILIATION_REQUIRED', 'PAYMENT_PENDING', 'MERCHANT_PENDING', 'READY_FOR_COURIER', 'IN_DELIVERY']),
  RECONCILIATION_REQUIRED: new Set(['PAYMENT_PENDING', 'MERCHANT_PENDING', 'READY_FOR_COURIER', 'IN_DELIVERY', 'COMPLETED']),
  COMPLETED: new Set(),
  CANCELLED: new Set()
});
const safeJson = (value) => JSON.stringify(value);

export function createUniversalMerchantOrderStore(db) {
  if (!db || typeof db.prepare !== 'function') throw new TypeError('Core D1 database is required');
  return Object.freeze({
    async recordFoodPaymentSplitEvidence(input = {}, now = Date.now()) {
      const legacyOrderId = String(input.legacyOrderId || '');
      const orderId = 'food-' + legacyOrderId;
      const amount = Number(input.paymentAmountCents);
      const transactionId = String(input.paymentTransactionId || '');
      const reference = String(input.paymentReference || '');
      const restaurantCode = String(input.paystackRestaurantSubaccountCode || '');
      const courierCode = String(input.paystackCourierSubaccountCode || '');
      const expectedRestaurant = Number(input.expectedRestaurantShareCents);
      const expectedCourier = Number(input.expectedCourierShareCents);
      const expectedPlatform = Number(input.expectedPlatformShareCents);
      const actual = {
        restaurant:input.actualRestaurantShareCents == null ? null : Number(input.actualRestaurantShareCents),
        courier:input.actualCourierShareCents == null ? null : Number(input.actualCourierShareCents),
        integration:input.actualIntegrationShareCents == null ? null : Number(input.actualIntegrationShareCents),
        paystack:input.actualPaystackShareCents == null ? null : Number(input.actualPaystackShareCents)
      };
      const fee = input.paystackFeeCents == null ? null : Number(input.paystackFeeCents);
      const state = input.splitVerified === true ? 'VERIFIED' : 'MISMATCH';
      if (!Number.isSafeInteger(now) || now < 0 || !/^[A-Za-z0-9_-]{1,80}$/.test(legacyOrderId) ||
          !id(orderId) || !/^[A-Za-z0-9._:-]{8,160}$/.test(reference) ||
          !/^[1-9][0-9]{0,19}$/.test(transactionId) ||
          BigInt(transactionId) > 18446744073709551615n ||
          !cents(amount) || !/^ACCT_[A-Za-z0-9]{6,}$/.test(restaurantCode) ||
          !/^ACCT_[A-Za-z0-9]{6,}$/.test(courierCode) || restaurantCode === courierCode ||
          !cents(expectedRestaurant) || !cents(expectedCourier) ||
          !cents(expectedPlatform,true) ||
          expectedRestaurant + expectedCourier + expectedPlatform !== amount ||
          Object.values(actual).some(value => value !== null && !cents(value,true)) ||
          (fee !== null && !cents(fee,true)) ||
          (state === 'VERIFIED' &&
            (actual.restaurant !== expectedRestaurant || actual.courier !== expectedCourier ||
             actual.integration === null || actual.paystack === null ||
             actual.integration + actual.paystack !== expectedPlatform ||
             actual.restaurant + actual.courier + actual.integration + actual.paystack !== amount))) {
        return fail('FOOD_PAYMENT_SPLIT_EVIDENCE_INVALID');
      }
      const reason = state === 'MISMATCH'
        ? String(input.mismatchReason || 'PAYSTACK_SPLIT_MISMATCH').slice(0,160) : null;
      await db.prepare(`INSERT OR IGNORE INTO core_v2_food_payment_split_evidence
        (order_id,legacy_order_id,payment_provider,payment_reference,payment_transaction_id,
         payment_amount_cents,currency,restaurant_subaccount_code,courier_subaccount_code,
         expected_restaurant_share_cents,expected_courier_share_cents,expected_platform_share_cents,
         actual_restaurant_share_cents,actual_courier_share_cents,actual_integration_share_cents,
         actual_paystack_share_cents,paystack_fee_cents,split_state,mismatch_reason,recorded_at)
        VALUES (?,?,'PAYSTACK',?, ?,?,'ZAR',?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(orderId,legacyOrderId,reference,transactionId,amount,restaurantCode,courierCode,
          expectedRestaurant,expectedCourier,expectedPlatform,actual.restaurant,actual.courier,
          actual.integration,actual.paystack,fee,state,reason,now).run();
      const saved = await db.prepare('SELECT * FROM core_v2_food_payment_split_evidence WHERE order_id=? LIMIT 1')
        .bind(orderId).first();
      if (!saved || saved.legacy_order_id !== legacyOrderId ||
          saved.payment_reference !== reference || saved.payment_transaction_id !== transactionId ||
          Number(saved.payment_amount_cents) !== amount || saved.split_state !== state ||
          saved.restaurant_subaccount_code !== restaurantCode ||
          saved.courier_subaccount_code !== courierCode ||
          Number(saved.expected_restaurant_share_cents) !== expectedRestaurant ||
          Number(saved.expected_courier_share_cents) !== expectedCourier ||
          Number(saved.expected_platform_share_cents) !== expectedPlatform ||
          (saved.actual_restaurant_share_cents == null ? null : Number(saved.actual_restaurant_share_cents)) !== actual.restaurant ||
          (saved.actual_courier_share_cents == null ? null : Number(saved.actual_courier_share_cents)) !== actual.courier ||
          (saved.actual_integration_share_cents == null ? null : Number(saved.actual_integration_share_cents)) !== actual.integration ||
          (saved.actual_paystack_share_cents == null ? null : Number(saved.actual_paystack_share_cents)) !== actual.paystack ||
          (saved.paystack_fee_cents == null ? null : Number(saved.paystack_fee_cents)) !== fee) {
        return fail('FOOD_PAYMENT_SPLIT_EVIDENCE_CONFLICT');
      }
      return {ok:true,evidence:saved,replay:true};
    },

    async createPreparedOrder(input, now = Date.now()) {
      const basket = Array.isArray(input?.basket) ? input.basket : [];
      const goods = input?.goodsSubtotalCents;
      const isCollection = input?.fulfilmentMethod === 'CLICK_AND_COLLECT';
      const isDelivery = input?.fulfilmentMethod === 'DELIVERY';
      const courier = isCollection ? (input?.courierAmountCents ?? 0) : input?.courierAmountCents;
      const margin = input?.platformMarginCents;
      const total = input?.customerTotalCents;
      if (!id(input?.orderId) || !id(input?.actorId) || !id(input?.taskId) ||
          !id(input?.idempotencyKey) || !validEmail(input?.customerEmail) || !/^[a-f0-9]{64}$/i.test(String(input?.payloadHash || '')) ||
          !String(input?.merchantName || '').trim() || !String(input?.merchantCategory || '').trim() ||
          !String(input?.collectionAddress || '').trim() ||
          !(isCollection || (isDelivery && String(input?.deliveryAddress || '').trim())) ||
          !(isCollection || isDelivery) || !basket.length || basket.length > 100 ||
          !cents(goods, true) || !cents(courier, isCollection) || !cents(margin, true) ||
          !cents(total) || total !== goods + (isCollection ? 0 : courier) + margin ||
          (isDelivery && (!String(input?.courierProviderId || '').trim() || !String(input?.courierQuoteId || '').trim() ||
            !Number.isSafeInteger(input?.courierQuoteExpiresAt) || input.courierQuoteExpiresAt <= now)) ||
          (isCollection && (input?.deliveryAddress || input?.courierProviderId || input?.courierQuoteId ||
            courier !== 0 || (input?.courierQuoteExpiresAt !== null && input?.courierQuoteExpiresAt !== undefined))) ||
          input?.currency !== 'ZAR') return fail('MERCHANT_ORDER_INPUT_INVALID');
      for (const item of basket) {
        if (!String(item?.itemId || '').trim() || !String(item?.name || '').trim() ||
            !Number.isSafeInteger(item?.quantity) || item.quantity < 1 ||
            !cents(item?.unitPriceCents) || !cents(item?.lineTotalCents) ||
            item.lineTotalCents !== item.quantity * item.unitPriceCents) return fail('MERCHANT_ORDER_BASKET_INVALID');
      }
      if (basket.reduce((sum, item) => sum + item.lineTotalCents, 0) !== goods) return fail('MERCHANT_ORDER_SUBTOTAL_MISMATCH');
      const existing = await db.prepare('SELECT * FROM core_v2_merchant_orders WHERE actor_id=? AND task_id=? LIMIT 1')
        .bind(input.actorId, input.taskId).first();
      if (existing) {
        if (existing.payload_hash !== input.payloadHash) return fail('MERCHANT_ORDER_TASK_ALREADY_BOUND');
        return { ok: true, order: existing, replay: true };
      }
      const result = await db.prepare(`INSERT OR IGNORE INTO core_v2_merchant_orders
        (order_id,actor_id,task_id,idempotency_key,payload_hash,merchant_id,merchant_name,merchant_category,
         branch_id,branch_name,collection_address,delivery_address,fulfilment_method,basket_json,
         goods_subtotal_cents,courier_provider_id,courier_quote_id,courier_amount_cents,
         courier_quote_expires_at,platform_margin_cents,customer_total_cents,currency,customer_email,delivery_status,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
        .bind(input.orderId,input.actorId,input.taskId,input.idempotencyKey,input.payloadHash,
          input.merchantId || null,input.merchantName.trim(),input.merchantCategory.trim(),
          input.branchId || null,input.branchName || null,input.collectionAddress.trim(),
          input.deliveryAddress || null,input.fulfilmentMethod,safeJson(basket),goods,
          input.courierProviderId || null,input.courierQuoteId || null,isCollection ? null : courier,
          isCollection ? null : input.courierQuoteExpiresAt,
          margin,total,'ZAR',input.customerEmail.toLowerCase(),isCollection ? 'NOT_REQUIRED' : 'NOT_BOOKED',now,now).run();
      const saved = await db.prepare('SELECT * FROM core_v2_merchant_orders WHERE actor_id=? AND task_id=? LIMIT 1')
        .bind(input.actorId,input.taskId).first();
      if (!saved || saved.payload_hash !== input.payloadHash || saved.idempotency_key !== input.idempotencyKey) {
        return fail('MERCHANT_ORDER_IDEMPOTENCY_CONFLICT');
      }
      return { ok: true, order: saved, replay: Number(result?.meta?.changes || 0) !== 1 };
    },

    async importLegacyPaidFoodOrder(input = {}, now = Date.now()) {
      const basket = Array.isArray(input.basket) ? input.basket : [];
      const bookingId = input.existingCourierBookingId || null;
      const trackingUrl = input.existingCourierTrackingUrl || null;
      const existingStatus = String(input.existingDeliveryStatus || '').toUpperCase();
      const provider = String(input.courierProviderId || '').toUpperCase();
      const orderId = 'food-' + String(input.legacyOrderId || '');
      const taskId = 'food-task-' + String(input.legacyOrderId || '');
      const idempotencyKey = 'legacy-food:' + String(input.legacyOrderId || '') + ':paid';
      const goods = input.goodsSubtotalCents;
      const courier = input.courierAmountCents;
      const margin = input.platformMarginCents;
      const total = input.customerTotalCents;
      const transactionId = String(input.paymentTransactionId || '');
      const reference = String(input.paymentReference || '');
      const expiresAt = input.courierQuoteExpiresAt;
      const validBooking = bookingId === null ||
        (typeof bookingId === 'string' && /^[A-Za-z0-9._:-]{6,160}$/.test(bookingId) &&
         typeof trackingUrl === 'string' && (() => {
           try { const u = new URL(trackingUrl); return u.protocol === 'https:' && !u.username && !u.password; }
           catch { return false; }
         })());
      if (!Number.isSafeInteger(now) || now < 0 ||
          !id(input.actorId) || !id(orderId) || !id(taskId) || !id(idempotencyKey) ||
          !/^[a-f0-9]{64}$/i.test(String(input.payloadHash || '')) ||
          !String(input.legacyOrderId || '').match(/^[A-Za-z0-9_-]{1,80}$/) ||
          !String(input.restaurantId || '').trim() || !String(input.restaurantName || '').trim() ||
          !String(input.collectionAddress || '').trim() || !String(input.deliveryAddress || '').trim() ||
          !validEmail(input.customerEmail) || !Array.isArray(basket) || !basket.length || basket.length > 100 ||
          !cents(goods) || !cents(courier) || !cents(margin, true) ||
          !cents(total) || goods + courier + margin !== total ||
          !/^[A-Z0-9_-]{2,32}$/.test(provider) ||
          !String(input.courierQuoteId || '').match(/^[A-Za-z0-9._:-]{3,160}$/) ||
          !Number.isSafeInteger(expiresAt) || expiresAt <= 0 ||
          !/^[A-Za-z0-9._:-]{8,160}$/.test(reference) ||
          !/^[1-9][0-9]{0,19}$/.test(transactionId) ||
          BigInt(transactionId) > 18446744073709551615n ||
          !Number.isSafeInteger(input.paidAt) || input.paidAt <= 0 || !validBooking) {
        return fail('LEGACY_FOOD_ORDER_IMPORT_INVALID');
      }
      for (const item of basket) {
        if (!String(item?.itemId || '').trim() || !String(item?.name || '').trim() ||
            !Number.isSafeInteger(item?.quantity) || item.quantity < 1 ||
            !cents(item?.unitPriceCents) || !cents(item?.lineTotalCents) ||
            item.lineTotalCents !== item.quantity * item.unitPriceCents) {
          return fail('LEGACY_FOOD_ORDER_BASKET_INVALID');
        }
      }
      if (basket.reduce((sum,item) => sum + item.lineTotalCents,0) !== goods) {
        return fail('LEGACY_FOOD_ORDER_SUBTOTAL_MISMATCH');
      }
      let deliveryStatus = 'NOT_BOOKED';
      let lifecycleStatus = Number(expiresAt) > now ? 'READY_FOR_COURIER' : 'RECONCILIATION_REQUIRED';
      let bookingProvider = null;
      if (bookingId) {
        const map = {
          BOOKED:'BOOKED', COURIER_BOOKED:'BOOKED', PICKED_UP:'PICKED_UP',
          IN_TRANSIT:'IN_TRANSIT', DELIVERED:'DELIVERED', FAILED:'FAILED', DELIVERY_FAILED:'FAILED'
        };
        deliveryStatus = map[existingStatus] || 'BOOKED';
        bookingProvider = provider;
        lifecycleStatus = deliveryStatus === 'DELIVERED' ? 'COMPLETED' :
          deliveryStatus === 'FAILED' ? 'RECONCILIATION_REQUIRED' : 'IN_DELIVERY';
      } else if (['PROCESSING','UNCERTAIN'].includes(String(input.legacyCourierBookingState || '').toUpperCase())) {
        // Recover an ambiguous historical attempt only through the provider's
        // authoritative lookup; the coordinator never blindly rebooks.
        deliveryStatus = 'BOOKING_PENDING';
        lifecycleStatus = 'IN_DELIVERY';
      } else if (['REJECTED','RETRY_EXHAUSTED'].includes(String(input.legacyCourierBookingState || '').toUpperCase()) ||
          lifecycleStatus === 'RECONCILIATION_REQUIRED') {
        deliveryStatus = 'UNCERTAIN';
        lifecycleStatus = 'RECONCILIATION_REQUIRED';
      }
      const result = await db.prepare(`
        INSERT OR IGNORE INTO core_v2_merchant_orders
          (order_id,actor_id,task_id,idempotency_key,payload_hash,merchant_id,merchant_name,merchant_category,
           collection_address,delivery_address,fulfilment_method,basket_json,goods_subtotal_cents,
           courier_provider_id,courier_quote_id,courier_amount_cents,courier_quote_expires_at,
           platform_margin_cents,customer_total_cents,currency,customer_email,payment_provider,
           payment_reference,payment_status,payment_transaction_id,payment_paid_at,
           merchant_order_reference,merchant_status,courier_booking_id,courier_tracking_url,
           courier_booking_provider,delivery_status,lifecycle_status,version,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,? ,?,'DELIVERY',?,?,?,?,?,?,?,?, 'ZAR',?,'PAYSTACK',?,'PAID',?,?,?,'ACCEPTED',?,?,?,?,?,1,?,?)
      `).bind(
        orderId,input.actorId,taskId,idempotencyKey,input.payloadHash,
        String(input.restaurantId),String(input.restaurantName).slice(0,160),'FOOD',
        String(input.collectionAddress).slice(0,500),String(input.deliveryAddress).slice(0,500),
        JSON.stringify(basket),goods,provider,String(input.courierQuoteId),courier,expiresAt,
        margin,total,String(input.customerEmail).toLowerCase(),reference,transactionId,
        input.paidAt,'FOOD-'+String(input.legacyOrderId),
        bookingId,trackingUrl,bookingProvider,deliveryStatus,lifecycleStatus,now,now
      ).run();
      const saved = await db.prepare('SELECT * FROM core_v2_merchant_orders WHERE order_id=? LIMIT 1')
        .bind(orderId).first();
      if (!saved || saved.actor_id !== input.actorId ||
          saved.payment_reference !== reference || saved.payment_transaction_id !== transactionId ||
          saved.payload_hash !== input.payloadHash) return fail('LEGACY_FOOD_ORDER_IMPORT_CONFLICT');
      const split = {
        restaurantCode:String(input.paystackRestaurantSubaccountCode || ''),
        courierCode:String(input.paystackCourierSubaccountCode || ''),
        expectedRestaurant:Number(input.expectedRestaurantShareCents),
        expectedCourier:Number(input.expectedCourierShareCents),
        expectedPlatform:Number(input.expectedPlatformShareCents),
        actualRestaurant:Number(input.actualRestaurantShareCents),
        actualCourier:Number(input.actualCourierShareCents),
        actualIntegration:Number(input.actualIntegrationShareCents),
        actualPaystack:Number(input.actualPaystackShareCents),
        paystackFee:input.paystackFeeCents === null || input.paystackFeeCents === undefined
          ? null : Number(input.paystackFeeCents)
      };
      if (!/^ACCT_[A-Za-z0-9]{6,}$/.test(split.restaurantCode) ||
          !/^ACCT_[A-Za-z0-9]{6,}$/.test(split.courierCode) ||
          split.restaurantCode === split.courierCode ||
          !cents(split.expectedRestaurant) || !cents(split.expectedCourier) ||
          !cents(split.expectedPlatform,true) ||
          split.expectedRestaurant + split.expectedCourier + split.expectedPlatform !== total ||
          !cents(split.actualRestaurant) || !cents(split.actualCourier) ||
          !cents(split.actualIntegration,true) || !cents(split.actualPaystack,true) ||
          split.actualRestaurant !== split.expectedRestaurant ||
          split.actualCourier !== split.expectedCourier ||
          split.actualIntegration + split.actualPaystack !== split.expectedPlatform ||
          split.actualRestaurant + split.actualCourier + split.actualIntegration + split.actualPaystack !== total ||
          (split.paystackFee !== null && !cents(split.paystackFee,true))) {
        return fail('LEGACY_FOOD_PAYMENT_SPLIT_EVIDENCE_INVALID');
      }
      await db.prepare(`INSERT OR IGNORE INTO core_v2_food_payment_split_evidence
        (order_id,legacy_order_id,payment_provider,payment_reference,payment_transaction_id,
         payment_amount_cents,currency,restaurant_subaccount_code,courier_subaccount_code,
         expected_restaurant_share_cents,expected_courier_share_cents,expected_platform_share_cents,
         actual_restaurant_share_cents,actual_courier_share_cents,actual_integration_share_cents,
         actual_paystack_share_cents,paystack_fee_cents,split_state,mismatch_reason,recorded_at)
        VALUES (?,?,'PAYSTACK',?,?,?,'ZAR',?,?,?,?,?,?,?,?,?,?,'VERIFIED',NULL,?)`)
        .bind(orderId,String(input.legacyOrderId),reference,transactionId,total,split.restaurantCode,split.courierCode,
          split.expectedRestaurant,split.expectedCourier,split.expectedPlatform,
          split.actualRestaurant,split.actualCourier,split.actualIntegration,
          split.actualPaystack,split.paystackFee,now).run();
      const splitSaved = await db.prepare(`SELECT * FROM core_v2_food_payment_split_evidence
        WHERE order_id=? LIMIT 1`).bind(orderId).first();
      if (!splitSaved || splitSaved.legacy_order_id !== String(input.legacyOrderId) ||
          splitSaved.split_state !== 'VERIFIED' ||
          Number(splitSaved.payment_amount_cents) !== total ||
          splitSaved.payment_reference !== reference ||
          splitSaved.payment_transaction_id !== transactionId ||
          splitSaved.restaurant_subaccount_code !== split.restaurantCode ||
          splitSaved.courier_subaccount_code !== split.courierCode ||
          Number(splitSaved.actual_restaurant_share_cents) !== split.actualRestaurant ||
          Number(splitSaved.actual_courier_share_cents) !== split.actualCourier ||
          Number(splitSaved.actual_integration_share_cents) !== split.actualIntegration ||
          Number(splitSaved.actual_paystack_share_cents) !== split.actualPaystack) {
        return fail('LEGACY_FOOD_PAYMENT_SPLIT_CORE_CONFLICT');
      }
      return { ok:true, order:saved, paymentSplit:splitSaved, replay:Number(result?.meta?.changes || 0) !== 1 };
    },

    async getOwnedOrder(actorId, orderId) {
      if (!id(actorId) || !id(orderId)) return fail('MERCHANT_ORDER_IDENTITY_INVALID');
      const order = await db.prepare('SELECT * FROM core_v2_merchant_orders WHERE actor_id=? AND order_id=? LIMIT 1')
        .bind(actorId,orderId).first();
      return order ? { ok: true, order } : fail('MERCHANT_ORDER_NOT_FOUND');
    },

    async getByPaymentReference(provider, reference) {
      if (typeof provider !== 'string' || !/^[A-Z0-9_-]{2,32}$/.test(provider) ||
          typeof reference !== 'string' || !/^[A-Za-z0-9._:-]{8,160}$/.test(reference)) {
        return fail('MERCHANT_PAYMENT_REFERENCE_INVALID');
      }
      const order = await db.prepare(`SELECT * FROM core_v2_merchant_orders
        WHERE payment_provider=? AND payment_reference=? LIMIT 1`)
        .bind(provider,reference).first();
      return order ? { ok: true, order } : fail('MERCHANT_ORDER_NOT_FOUND');
    },

    async transition({ actorId, orderId, expectedVersion, fromStatus, toStatus, patch = {} }, now = Date.now()) {
      if (!id(actorId) || !id(orderId) || !Number.isSafeInteger(expectedVersion) ||
          !transitions[fromStatus]?.has(toStatus)) return fail('MERCHANT_ORDER_TRANSITION_INVALID');
      const allowed = new Set(['approval_id','approval_payload_hash','payment_provider','payment_reference',
        'payment_status','payment_transaction_id','payment_paid_at','merchant_order_reference','merchant_status','courier_booking_id',
        'courier_tracking_url','delivery_status']);
      const entries = Object.entries(patch);
      if (entries.some(([key]) => !allowed.has(key))) return fail('MERCHANT_ORDER_PATCH_REJECTED');
      const assignments = ['lifecycle_status=?','version=version+1','updated_at=?',...entries.map(([key]) => key+'=?')];
      const values = [toStatus,now,...entries.map(([,value]) => value),actorId,orderId,expectedVersion,fromStatus];
      const result = await db.prepare(`UPDATE core_v2_merchant_orders SET ${assignments.join(',')}
        WHERE actor_id=? AND order_id=? AND version=? AND lifecycle_status=?`)
        .bind(...values).run();
      if (Number(result?.meta?.changes || 0) !== 1) return fail('MERCHANT_ORDER_VERSION_OR_STATE_CONFLICT');
      return this.getOwnedOrder(actorId,orderId);
    },

    async recordPaymentSession({ actorId, orderId, expectedVersion, provider, reference, checkoutUrl, expiresAt }, now = Date.now()) {
      let parsedUrl;
      try { parsedUrl = new URL(checkoutUrl); } catch { return fail('MERCHANT_PAYMENT_SESSION_BINDING_INVALID'); }
      if (!id(actorId) || !id(orderId) || !Number.isSafeInteger(expectedVersion) ||
          typeof provider !== 'string' || !/^[A-Z0-9_-]{2,32}$/.test(provider) ||
          typeof reference !== 'string' || !/^[A-Za-z0-9._:-]{8,160}$/.test(reference) ||
          parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password ||
          !Number.isSafeInteger(expiresAt) || expiresAt <= now) {
        return fail('MERCHANT_PAYMENT_SESSION_BINDING_INVALID');
      }
      const current = await this.getOwnedOrder(actorId, orderId);
      if (!current.ok) return current;
      const order = current.order;
      if (order.lifecycle_status !== 'PAYMENT_PENDING') return fail('MERCHANT_PAYMENT_NOT_PENDING');
      if (order.payment_status === 'PENDING' && order.payment_provider === provider &&
          order.payment_reference === reference && order.payment_checkout_url === parsedUrl.toString() &&
          Number(order.payment_expires_at) === expiresAt) return { ok: true, order, replay: true };
      if (order.version !== expectedVersion || order.payment_status !== 'INITIALIZING' ||
          order.payment_reference) return fail('MERCHANT_PAYMENT_SESSION_STATE_CONFLICT');
      const saved = await db.prepare(`UPDATE core_v2_merchant_orders
        SET payment_provider=?,payment_reference=?,payment_checkout_url=?,payment_expires_at=?,
            payment_status='PENDING',version=version+1,updated_at=?
        WHERE actor_id=? AND order_id=? AND version=? AND lifecycle_status='PAYMENT_PENDING'
          AND payment_status='INITIALIZING' AND payment_reference IS NULL`)
        .bind(provider,reference,parsedUrl.toString(),expiresAt,now,actorId,orderId,expectedVersion).run();
      if (Number(saved?.meta?.changes || 0) !== 1) return fail('MERCHANT_PAYMENT_SESSION_STATE_CONFLICT');
      return this.getOwnedOrder(actorId,orderId);
    },

    async createRefundRequest(input = {}, now = Date.now()) {
      const { refundId, orderId, actorId, refundReference, amountCents, reason, customerNote, merchantNote } = input;
      if (!id(refundId) || !id(orderId) || !id(actorId) ||
          typeof refundReference !== 'string' || !/^MRAIR_[A-Za-z0-9_-]{16,56}$/.test(refundReference) ||
          !cents(amountCents) || typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 500 ||
          typeof customerNote !== 'string' || customerNote.trim().length < 5 || customerNote.length > 120 ||
          typeof merchantNote !== 'string' || merchantNote.trim().length < 5 || merchantNote.length > 500 ||
          !Number.isSafeInteger(now) || now < 0) return fail('MERCHANT_REFUND_REQUEST_INVALID');
      const found = await this.getOwnedOrder(actorId, orderId);
      if (!found.ok) return found;
      const order = found.order;
      const paidAt = Number(order.payment_paid_at);
      const refundWindowStart = now - 365 * 24 * 60 * 60 * 1000;
      if (order.payment_status !== 'PAID' || !order.payment_reference ||
          !order.payment_provider || !Number.isSafeInteger(paidAt) ||
          paidAt < refundWindowStart || paidAt > now + 60 * 1000 ||
          !['MERCHANT_PENDING','READY_FOR_COLLECTION','READY_FOR_COURIER','IN_DELIVERY','COMPLETED'].includes(order.lifecycle_status)) {
        return fail('MERCHANT_ORDER_NOT_REFUND_ELIGIBLE');
      }
      const totals = await db.prepare(`SELECT
        COALESCE(SUM(CASE WHEN status IN ('REQUESTED','AWAITING_REVIEW','PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION','PROCESSED')
          THEN amount_cents ELSE 0 END),0) AS reserved_cents,
        SUM(CASE WHEN status IN ('REQUESTED','AWAITING_REVIEW','PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION') THEN 1 ELSE 0 END) AS active_count
        FROM core_v2_merchant_refunds WHERE order_id=?`).bind(orderId).first();
      if (Number(totals?.active_count || 0) > 0 ||
          Number(totals?.reserved_cents || 0) + amountCents > Number(order.customer_total_cents)) {
        return fail('MERCHANT_REFUND_AMOUNT_OR_ACTIVE_REQUEST_CONFLICT');
      }
      const inserted = await db.prepare(`INSERT OR IGNORE INTO core_v2_merchant_refunds
        (refund_id,order_id,actor_id,provider,payment_reference,refund_reference,amount_cents,currency,
         reason,customer_note,merchant_note,status,requested_by,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,'ZAR',?,?,?,'REQUESTED',?,?,?)`)
        .bind(refundId,orderId,actorId,order.payment_provider,order.payment_reference,
          refundReference,amountCents,reason.trim(),customerNote.trim(),merchantNote.trim(),
          actorId,now,now).run();
      const saved = await db.prepare('SELECT * FROM core_v2_merchant_refunds WHERE refund_id=? LIMIT 1')
        .bind(refundId).first();
      if (!saved) return fail('MERCHANT_REFUND_LEDGER_WRITE_FAILED');
      if (Number(inserted?.meta?.changes || 0) !== 1) {
        if (saved.order_id === orderId && saved.actor_id === actorId &&
            saved.refund_reference === refundReference && Number(saved.amount_cents) === amountCents) {
          return { ok: true, refund: saved, replay: true };
        }
        return fail('MERCHANT_REFUND_IDEMPOTENCY_CONFLICT');
      }
      return { ok: true, refund: saved, replay: false };
    },

    async listRefundReviewersForOrder(orderId, now = Date.now()) {
      if (!id(orderId) || !Number.isSafeInteger(now) || now < 0) return fail('MERCHANT_REFUND_REVIEWER_QUERY_INVALID');
      const rows = await db.prepare(`SELECT MIN(v.actor_id) AS actor_id,v.role
        FROM core_v2_merchant_orders o
        JOIN core_v2_merchant_refund_reviewers v ON v.merchant_id=o.merchant_id
        WHERE o.order_id=? AND v.status='ACTIVE' AND v.actor_id<>o.actor_id
          AND (v.expires_at IS NULL OR v.expires_at>?)
          AND NOT EXISTS (
            SELECT 1 FROM core_v2_merchant_refund_reviewers v2
            WHERE v2.merchant_id=v.merchant_id AND v2.actor_id=v.actor_id
              AND v2.role<>v.role AND v2.status='ACTIVE'
              AND (v2.expires_at IS NULL OR v2.expires_at>?)
          )
        GROUP BY v.role ORDER BY v.role`).bind(orderId,now,now).all();
      return { ok: true, reviewers: Array.isArray(rows?.results) ? rows.results : [] };
    },

    async getRefundById(refundId) {
      if (!id(refundId)) return fail('MERCHANT_REFUND_ID_INVALID');
      const refund = await db.prepare('SELECT * FROM core_v2_merchant_refunds WHERE refund_id=? LIMIT 1')
        .bind(refundId).first();
      return refund ? { ok: true, refund } : fail('MERCHANT_REFUND_NOT_FOUND');
    },

    async recordRefundReviewApproval({ refundId, reviewerId, role } = {}, now = Date.now()) {
      if (!id(refundId) || !id(reviewerId) ||
          !['MERCHANT_REFUND_APPROVER','INDEPENDENT_REFUND_REVIEWER'].includes(role)) {
        return fail('MERCHANT_REFUND_APPROVAL_INVALID');
      }
      const current = await this.getRefundById(refundId);
      if (!current.ok) return current;
      const refund = current.refund;
      if (!['REQUESTED','AWAITING_REVIEW'].includes(refund.status)) {
        return fail('MERCHANT_REFUND_NOT_AWAITING_REVIEW');
      }
      const field = role === 'MERCHANT_REFUND_APPROVER' ? 'approved_by' : 'reviewed_by';
      const otherField = role === 'MERCHANT_REFUND_APPROVER' ? 'reviewed_by' : 'approved_by';
      const existing = refund[field];
      if (existing && String(existing).toLowerCase() !== reviewerId.toLowerCase()) {
        return fail('MERCHANT_REFUND_ROLE_ALREADY_FILLED');
      }
      if (refund[otherField] && String(refund[otherField]).toLowerCase() === reviewerId.toLowerCase()) {
        return fail('MERCHANT_REFUND_REVIEWERS_MUST_BE_DISTINCT');
      }
      if (existing) return { ok: true, refund, replay: true };
      const approvedBy = role === 'MERCHANT_REFUND_APPROVER' ? reviewerId : refund.approved_by;
      const reviewedBy = role === 'INDEPENDENT_REFUND_REVIEWER' ? reviewerId : refund.reviewed_by;
      const nextStatus = approvedBy && reviewedBy ? 'AWAITING_REVIEW' : 'REQUESTED';
      const result = await db.prepare(`UPDATE core_v2_merchant_refunds
        SET approved_by=?,reviewed_by=?,status=?,updated_at=?
        WHERE refund_id=? AND status=? AND approved_by IS ? AND reviewed_by IS ?`)
        .bind(approvedBy || null,reviewedBy || null,nextStatus,now,refundId,refund.status,
          refund.approved_by || null,refund.reviewed_by || null).run();
      if (Number(result?.meta?.changes || 0) !== 1) return fail('MERCHANT_REFUND_APPROVAL_CONFLICT');
      return this.getRefundById(refundId);
    },

    async claimRefundSubmission({ refundId } = {}, now = Date.now()) {
      if (!id(refundId)) return fail('MERCHANT_REFUND_CLAIM_INVALID');
      const result = await db.prepare(`UPDATE core_v2_merchant_refunds
        SET status='PROCESSING',updated_at=?
        WHERE refund_id=? AND status='AWAITING_REVIEW'
          AND approved_by IS NOT NULL AND reviewed_by IS NOT NULL
          AND lower(approved_by)<>lower(reviewed_by)`)
        .bind(now,refundId).run();
      const refund = await this.getRefundById(refundId);
      if (!refund.ok) return refund;
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true, refund: refund.refund }
        : fail('MERCHANT_REFUND_ALREADY_CLAIMED_OR_NOT_APPROVED');
    },

    async getRefundByReference(provider, refundReference) {
      if (typeof provider !== 'string' || !/^[A-Z0-9_-]{2,32}$/.test(provider) ||
          typeof refundReference !== 'string' || !/^MRAIR_[A-Za-z0-9_-]{16,56}$/.test(refundReference)) {
        return fail('MERCHANT_REFUND_REFERENCE_INVALID');
      }
      const refund = await db.prepare(`SELECT * FROM core_v2_merchant_refunds
        WHERE provider=? AND refund_reference=? LIMIT 1`).bind(provider,refundReference).first();
      return refund ? { ok: true, refund } : fail('MERCHANT_REFUND_NOT_FOUND');
    },

    async recordRefundProviderResult({ refundId, providerRefundId, refundReference, amountCents, currency, status } = {}, now = Date.now()) {
      const allowed = new Set(['PENDING','PROCESSING','NEEDS_ATTENTION','FAILED','PROCESSED']);
      if (!id(refundId) || typeof providerRefundId !== 'string' || !/^[0-9]{1,20}$/.test(providerRefundId) ||
          typeof refundReference !== 'string' || !/^MRAIR_[A-Za-z0-9_-]{16,56}$/.test(refundReference) ||
          !cents(amountCents) || currency !== 'ZAR' || !allowed.has(status)) return fail('MERCHANT_REFUND_PROVIDER_EVIDENCE_INVALID');
      const current = await db.prepare('SELECT * FROM core_v2_merchant_refunds WHERE refund_id=? LIMIT 1')
        .bind(refundId).first();
      if (!current || current.refund_reference !== refundReference ||
          Number(current.amount_cents) !== amountCents || current.currency !== 'ZAR') {
        return fail('MERCHANT_REFUND_STATE_CONFLICT');
      }
      if (current.status === status) return { ok: true, refund: current, replay: true };
      const progression = {
        PROCESSING: new Set(['PENDING','PROCESSING','NEEDS_ATTENTION','FAILED','PROCESSED']),
        UNCERTAIN: new Set(['PENDING','PROCESSING','NEEDS_ATTENTION','FAILED','PROCESSED']),
        PENDING: new Set(['PENDING','PROCESSING','NEEDS_ATTENTION','FAILED','PROCESSED']),
        NEEDS_ATTENTION: new Set(['NEEDS_ATTENTION','FAILED','PROCESSED']),
        FAILED: new Set(['FAILED']),
        PROCESSED: new Set(['PROCESSED'])
      };
      if (!progression[current.status]?.has(status)) return fail('MERCHANT_REFUND_STATUS_REGRESSION');
      const result = await db.prepare(`UPDATE core_v2_merchant_refunds
        SET status=?,provider_refund_id=?,provider_updated_at=?,error_code=NULL,updated_at=?
        WHERE refund_id=? AND refund_reference=? AND amount_cents=? AND currency='ZAR' AND status=?`)
        .bind(status,providerRefundId,now,now,refundId,refundReference,amountCents,current.status).run();
      const refund = await db.prepare('SELECT * FROM core_v2_merchant_refunds WHERE refund_id=? LIMIT 1')
        .bind(refundId).first();
      return Number(result?.meta?.changes || 0) === 1
        ? { ok: true, refund }
        : fail('MERCHANT_REFUND_STATE_CONFLICT');
    },

    async markRefundUncertain(refundId, reason = 'PROVIDER_OUTCOME_UNKNOWN', now = Date.now()) {
      if (!id(refundId)) return fail('MERCHANT_REFUND_ID_INVALID');
      const result = await db.prepare(`UPDATE core_v2_merchant_refunds
        SET status='UNCERTAIN',error_code=?,updated_at=?
        WHERE refund_id=? AND status='PROCESSING' AND provider_refund_id IS NULL`)
        .bind(String(reason).slice(0,120),now,refundId).run();
      return Number(result?.meta?.changes || 0) === 1 ? { ok: true } : fail('MERCHANT_REFUND_UNCERTAIN_STATE_CONFLICT');
    },

    async getCourierProviderPerformance({ since = 0, limit = 50 } = {}) {
      if (!Number.isSafeInteger(since) || since < 0 ||
          !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return fail('MERCHANT_COURIER_PERFORMANCE_QUERY_INVALID');
      }
      const rows = await db.prepare(
        "SELECT provider_id, COUNT(DISTINCT booking_id) AS bookings, " +
        "COUNT(DISTINCT CASE WHEN event_status='DELIVERED' THEN booking_id END) AS delivered, " +
        "COUNT(DISTINCT CASE WHEN event_status='FAILED' THEN booking_id END) AS failed, " +
        "AVG(CASE WHEN event_status='DELIVERED' THEN delivered_at-booked_at END) AS average_delivery_seconds " +
        "FROM core_v2_courier_delivery_events WHERE created_at>=? " +
        "GROUP BY provider_id ORDER BY delivered DESC, failed ASC, bookings DESC LIMIT ?"
      ).bind(since,limit).all();
      return { ok:true, providers:(rows?.results || []).map((row) => ({
        providerId:row.provider_id, bookings:Number(row.bookings || 0),
        delivered:Number(row.delivered || 0), failed:Number(row.failed || 0),
        averageDeliverySeconds:row.average_delivery_seconds == null ? null : Number(row.average_delivery_seconds)
      })) };
    },

    async recordCourierStatus({ actorId, orderId, expectedVersion, provider, status }, now = Date.now()) {
      const allowedStatus = new Set(['PICKED_UP','IN_TRANSIT','DELIVERED','FAILED']);
      if (!id(actorId) || !id(orderId) || !Number.isSafeInteger(expectedVersion) ||
          typeof provider !== 'string' || !/^[A-Z0-9_-]{2,32}$/.test(provider) ||
          !allowedStatus.has(status)) return fail('MERCHANT_DELIVERY_STATUS_INPUT_INVALID');
      const current = await this.getOwnedOrder(actorId,orderId);
      if (!current.ok) return current;
      const order = current.order;
      if (order.lifecycle_status !== 'IN_DELIVERY' ||
          order.courier_booking_provider !== provider ||
          !order.courier_booking_id) return fail('MERCHANT_DELIVERY_STATUS_ORDER_BINDING_MISMATCH');
      const progression = {
        BOOKED: new Set(['PICKED_UP','FAILED']),
        PICKED_UP: new Set(['IN_TRANSIT','DELIVERED','FAILED']),
        IN_TRANSIT: new Set(['DELIVERED','FAILED'])
      };
      if (order.delivery_status === status) return { ok: true, order, replay: true };
      if (!progression[order.delivery_status]?.has(status) || order.version !== expectedVersion) {
        return fail('MERCHANT_DELIVERY_STATUS_TRANSITION_REJECTED');
      }
      const completed = status === 'DELIVERED';
      const update = db.prepare("UPDATE core_v2_merchant_orders " +
        "SET delivery_status=?,lifecycle_status=?,version=version+1,updated_at=? " +
        "WHERE actor_id=? AND order_id=? AND version=? AND lifecycle_status='IN_DELIVERY' " +
        "AND delivery_status=? AND courier_booking_provider=?")
        .bind(status,completed ? 'COMPLETED' : 'IN_DELIVERY',now,actorId,orderId,
          expectedVersion,order.delivery_status,provider);
      const event = db.prepare("INSERT OR IGNORE INTO core_v2_courier_delivery_events " +
        "(provider_id,booking_id,order_id,event_status,booked_at,delivered_at,created_at) " +
        "VALUES (?,?,?,?,?,?,?)")
        .bind(provider,order.courier_booking_id,orderId,status,
          order.courier_booked_at || order.updated_at,
          status === 'DELIVERED' ? now : null,now);
      const results = await db.batch([update,event]);
      if (Number(results?.[0]?.meta?.changes || 0) !== 1) return fail('MERCHANT_DELIVERY_STATUS_VERSION_CONFLICT');
      return this.getOwnedOrder(actorId,orderId);
    },

    async recordCourierBooking({ actorId, orderId, expectedVersion, provider, bookingId, trackingUrl }, now = Date.now()) {
      let url;
      try { url = new URL(trackingUrl); } catch { return fail('MERCHANT_COURIER_BOOKING_EVIDENCE_INVALID'); }
      if (!id(actorId) || !id(orderId) || !Number.isSafeInteger(expectedVersion) ||
          typeof provider !== 'string' || !/^[A-Z0-9_-]{2,32}$/.test(provider) ||
          typeof bookingId !== 'string' || !/^[A-Za-z0-9._:-]{6,160}$/.test(bookingId) ||
          url.protocol !== 'https:' || url.username || url.password) {
        return fail('MERCHANT_COURIER_BOOKING_EVIDENCE_INVALID');
      }
      const current = await this.getOwnedOrder(actorId, orderId);
      if (!current.ok) return current;
      const order = current.order;
      if (order.lifecycle_status !== 'IN_DELIVERY') return fail('MERCHANT_ORDER_NOT_IN_DELIVERY');
      if (order.delivery_status === 'BOOKED' && order.courier_booking_id === bookingId) {
        return { ok: true, order, replay: true };
      }
      if (order.version !== expectedVersion || order.delivery_status !== 'BOOKING_PENDING' ||
          order.courier_booking_id) return fail('MERCHANT_COURIER_BOOKING_STATE_CONFLICT');
      const update = db.prepare("UPDATE core_v2_merchant_orders " +
        "SET courier_booking_id=?,courier_booking_provider=?,courier_tracking_url=?,delivery_status='BOOKED', " +
        "version=version+1,updated_at=? WHERE actor_id=? AND order_id=? AND version=? " +
        "AND lifecycle_status='IN_DELIVERY' AND delivery_status='BOOKING_PENDING' " +
        "AND courier_booking_id IS NULL AND courier_provider_id=?")
        .bind(bookingId,provider,url.toString(),now,actorId,orderId,expectedVersion,provider);
      const event = db.prepare("INSERT OR IGNORE INTO core_v2_courier_delivery_events " +
        "(provider_id,booking_id,order_id,event_status,booked_at,created_at) VALUES (?,?,?,'BOOKED',?,?)")
        .bind(provider,bookingId,orderId,now,now);
      const results = await db.batch([update,event]);
      if (Number(results?.[0]?.meta?.changes || 0) !== 1) return fail('MERCHANT_COURIER_BOOKING_STATE_CONFLICT');
      return this.getOwnedOrder(actorId,orderId);
    },

    async confirmCustomerCollection({ actorId, orderId, expectedVersion, eventId }, now = Date.now()) {
      if (!id(actorId) || !id(orderId) || !Number.isSafeInteger(expectedVersion) ||
          typeof eventId !== 'string' || !/^[A-Za-z0-9._:-]{8,160}$/.test(eventId) ||
          !Number.isSafeInteger(now) || now < 0) return fail('MERCHANT_COLLECTION_CONFIRMATION_INVALID');
      const found = await this.getOwnedOrder(actorId, orderId);
      if (!found.ok) return found;
      const order = found.order;
      if (order.fulfilment_method !== 'CLICK_AND_COLLECT') return fail('MERCHANT_ORDER_IS_NOT_COLLECTION');
      if (order.lifecycle_status === 'COMPLETED' &&
          order.collection_handover_status === 'CUSTOMER_CONFIRMED' &&
          order.collection_handover_event_id === eventId) return { ok: true, order, replay: true };
      if (order.lifecycle_status !== 'READY_FOR_COLLECTION' ||
          order.payment_status !== 'PAID' || order.merchant_status !== 'ACCEPTED' ||
          order.collection_handover_status !== 'NOT_COLLECTED') {
        return fail('MERCHANT_COLLECTION_NOT_READY_FOR_CUSTOMER_CONFIRMATION');
      }
      if (order.version !== expectedVersion) return fail('MERCHANT_COLLECTION_VERSION_CONFLICT');
      const saved = await db.prepare(`UPDATE core_v2_merchant_orders
        SET lifecycle_status='COMPLETED',collection_handover_status='CUSTOMER_CONFIRMED',
            collection_handover_at=?,collection_handover_event_id=?,
            version=version+1,updated_at=?
        WHERE actor_id=? AND order_id=? AND version=? AND lifecycle_status='READY_FOR_COLLECTION'
          AND fulfilment_method='CLICK_AND_COLLECT' AND payment_status='PAID'
          AND merchant_status='ACCEPTED' AND collection_handover_status='NOT_COLLECTED'`)
        .bind(now,eventId,now,actorId,orderId,expectedVersion).run();
      if (Number(saved?.meta?.changes || 0) !== 1) {
        const latest = await this.getOwnedOrder(actorId, orderId);
        if (latest.ok && latest.order.lifecycle_status === 'COMPLETED' &&
            latest.order.collection_handover_event_id === eventId) {
          return { ok: true, order: latest.order, replay: true };
        }
        return fail('MERCHANT_COLLECTION_VERSION_CONFLICT');
      }
      const completed = await this.getOwnedOrder(actorId, orderId);
      return completed.ok ? { ...completed, replay: false } : completed;
    },

    async bindApproval({ actorId, orderId, expectedVersion, approvalId, payloadHash }, now = Date.now()) {
      if (!id(approvalId) || !/^[a-f0-9]{64}$/i.test(String(payloadHash || ''))) return fail('MERCHANT_ORDER_APPROVAL_BINDING_INVALID');
      const found = await this.getOwnedOrder(actorId,orderId);
      if (!found.ok) return found;
      if (found.order.payload_hash !== payloadHash || found.order.lifecycle_status !== 'PREPARED') return fail('MERCHANT_ORDER_APPROVAL_PAYLOAD_MISMATCH');
      return this.transition({ actorId,orderId,expectedVersion,fromStatus:'PREPARED',toStatus:'AWAITING_APPROVAL',
        patch:{approval_id:approvalId,approval_payload_hash:payloadHash} },now);
    }
  });
}
