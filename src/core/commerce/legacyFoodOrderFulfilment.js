import { createCoreV2Runtime } from '../runtime.js';
import { createUniversalMerchantCourierAdapter } from './universalMerchantCourierAdapter.js';
import { createD1WhatsAppActorLinkStore } from '../identity/d1WhatsAppActorLinkStore.js';

/**
 * Core-owned bridge for already-paid legacy restaurant orders.
 * Payment evidence is settled before this is called. Import is idempotent,
 * courier booking is provider-lookup-first, and legacy rows are projections only.
 */
export async function processLegacyFoodPaymentWebhook({ runtime, env, restaurantOrders, paymentData, eventId } = {}) {
    const reference = typeof paymentData?.reference === 'string' ? paymentData.reference.trim() : '';
    const transactionId = String(paymentData?.transactionId || '');
    const amountCents = Number(paymentData?.amountCents);
    if (!runtime || typeof runtime.recordLegacyFoodPaymentReconciliation !== 'function' ||
        typeof runtime.settleLegacyFoodPayment !== 'function' ||
        !restaurantOrders || typeof restaurantOrders.getOrderByPaymentReference !== 'function' ||
        !reference || reference.length > 180 ||
        typeof eventId !== 'string' || !eventId.trim() || eventId.length > 256 ||
        !Number.isSafeInteger(amountCents) || amountCents <= 0 ||
        String(paymentData?.currency || '').toUpperCase() !== 'ZAR' ||
        !/^[1-9][0-9]{0,19}$/.test(transactionId)) {
      return { ok:false, reason:'CORE_FOOD_WEBHOOK_INPUT_INVALID', fulfillmentStarted:false };
    }
    const order = await restaurantOrders.getOrderByPaymentReference(reference);
    if (!order) {
      const recorded = await runtime.recordLegacyFoodPaymentReconciliation({
        eventId:String(eventId),paymentReference:reference,
        amountCents:Number(paymentData.amountCents),status:'NEEDS_RECONCILIATION',now:Date.now()
      });
      if (!recorded?.ok) return { ok:false, reason:recorded?.code || 'CORE_RECONCILIATION_STORE_UNAVAILABLE', fulfillmentStarted:false };
      return { ok:true, outcome:'RECONCILIATION_REQUIRED', paymentRecorded:false,
        fulfillmentStarted:false, reason:'UNMATCHED_PAYMENT' };
    }
    const providerTransactionId = transactionId;
    // A repeated webhook is idempotent only when the provider transaction
    // itself matches the transaction already recorded on this paid order.
    // Matching event IDs alone are not proof of the same payment transaction.
    const sameVerifiedPayment = Number(order.customer_total_cents) === amountCents &&
      order.payment_status === 'PAID' && order.payment_split_state === 'VERIFIED' &&
      providerTransactionId !== '' &&
      String(order.paystack_transaction_id || '') === providerTransactionId;
    if (Number(order.customer_total_cents) !== amountCents ||
        (!sameVerifiedPayment && (order.payment_status !== 'PENDING' || order.status !== 'PAYMENT_PENDING'))) {
      const recorded = await runtime.recordLegacyFoodPaymentReconciliation({
        eventId:String(eventId),paymentReference:String(paymentData.reference),amountCents,
        status:'NEEDS_RECONCILIATION',
        resolutionNote:'Verified charge did not match the pending order amount, transaction or state',
        now:Date.now()
      });
      if (!recorded?.ok) return { ok:false, reason:recorded?.code || 'CORE_RECONCILIATION_STORE_UNAVAILABLE', fulfillmentStarted:false };
      return { ok:true, outcome:'RECONCILIATION_REQUIRED', paymentRecorded:false,
        fulfillmentStarted:false, reason:'ORDER_AMOUNT_OR_STATE_MISMATCH' };
    }
    const settlement = await runtime.settleLegacyFoodPayment({
      env, restaurantOrders, order,
      paymentData:{...paymentData,reference,transactionId,amountCents,currency:'ZAR'},
      source:'PAYSTACK_WEBHOOK', eventId:String(eventId)
    });
    if (!settlement?.ok) {
      const recorded = await runtime.recordLegacyFoodPaymentReconciliation({
        eventId:String(eventId),paymentReference:String(paymentData.reference),amountCents,
        status:'NEEDS_RECONCILIATION',
        resolutionNote:'Shared settlement coordinator rejected payment: ' + String(settlement?.reason || 'unknown').slice(0,300),
        now:Date.now()
      });
      if (!recorded?.ok) return { ok:false, reason:recorded?.code || 'CORE_RECONCILIATION_STORE_UNAVAILABLE', fulfillmentStarted:false };
      return { ok:true, outcome:'RECONCILIATION_REQUIRED', paymentRecorded:false,
        fulfillmentStarted:false, reason:settlement.reason };
    }
    return { ...settlement, orderId:String(order.order_id) };
}

export function createFoodCoreRuntime(env, { assertWriteOwnership = null } = {}) {
  const runtime = createCoreV2Runtime({
    env,
    assertWriteOwnership,
    merchantCourierAdapter: createUniversalMerchantCourierAdapter({ env })
  });
  // Core owns the paid-order fulfilment decision. The Worker may supply the
  // guarded legacy projection reader, but cannot inject an alternate executor.
  runtime.fulfillLegacyFoodOrder = ({ restaurantOrders, order, paymentReference } = {}) =>
    fulfillVerifiedFoodOrder({ env, restaurantOrders, order, paymentReference, runtime });
  const settle = runtime.settleLegacyFoodPayment;
  runtime.settleLegacyFoodPayment = (input = {}) => {
    const { fulfillOrder: _untrustedFulfilmentOverride, ...settlementInput } = input;
    if (!input.restaurantOrders?.getOrderByPaymentReference) {
      return Promise.resolve({
        ok: false, reason: 'CORE_FOOD_LEGACY_ORDER_READER_REQUIRED',
        fulfillmentStarted: false
      });
    }
    return settle({
      ...settlementInput,
      fulfillOrder: (order, paymentReference) => runtime.fulfillLegacyFoodOrder({
        restaurantOrders: input.restaurantOrders, order, paymentReference
      })
    });
  };
  runtime.processLegacyFoodPaymentWebhook = (input = {}) => processLegacyFoodPaymentWebhook({ ...input, runtime, env });
  return runtime;
}

export async function fulfillVerifiedFoodOrder({ env, restaurantOrders, order, paymentReference, runtime = null }) {
  if (!env?.CORE_DB?.prepare || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true' ||
      !env?.DB?.prepare || !order || order.payment_status !== 'PAID' ||
      order.status !== 'PAID' || order.payment_split_state !== 'VERIFIED' ||
      !/^[1-9][0-9]{0,19}$/.test(String(order.paystack_transaction_id || ''))) {
    return { booking:{success:false,errorCode:'CORE_FOOD_FULFILMENT_NOT_CONFIGURED'} };
  }
  if (!runtime || typeof runtime.recordLegacyFoodCourierProjection !== 'function') {
    return { booking:{success:false,errorCode:'CORE_FOOD_OPERATION_LEASE_REQUIRED'} };
  }
  const phone = String(order.customer_phone || '').replace(/@c\.us$/,'');
  if (!/^\d{7,15}$/.test(phone)) {
    return { booking:{success:false,errorCode:'FOOD_CUSTOMER_IDENTITY_INVALID'} };
  }
  let basket;
  try {
    const parsed = JSON.parse(String(order.items_json || '[]'));
    const source = Array.isArray(parsed) && parsed.length ? parsed : [{
      id:'legacy-single-item',name:order.item_name,priceCents:order.item_price_cents,quantity:1
    }];
    basket = source.map((item,index) => {
      const quantity = Number(item.quantity);
      const unitPriceCents = Number(item.unitPriceCents ?? item.priceCents);
      return {
        itemId:String(item.itemId || item.id || ('food-item-'+(index+1))),
        name:String(item.name || ''),
        quantity,unitPriceCents,lineTotalCents:quantity*unitPriceCents
      };
    });
  } catch (_) {
    return { booking:{success:false,errorCode:'FOOD_ORDER_BASKET_INVALID'} };
  }
  const canonical = {
    orderId:String(order.order_id),actorPhone:phone,restaurantId:String(order.restaurant_id),
    restaurantName:String(order.restaurant_name),basket,
    goods:Number(order.expected_restaurant_share_cents),
    courier:Number(order.expected_courier_share_cents),
    platform:Number(order.expected_platform_share_cents),
    total:Number(order.customer_total_cents),paymentReference:String(paymentReference),
    transactionId:String(order.paystack_transaction_id),
    restaurantSubaccount:String(order.paystack_restaurant_subaccount_code || ''),
    courierSubaccount:String(order.paystack_courier_subaccount_code || ''),
    actualRestaurant:Number(order.actual_restaurant_share_cents),
    actualCourier:Number(order.actual_courier_share_cents),
    actualIntegration:Number(order.actual_integration_share_cents),
    actualPaystack:Number(order.actual_paystack_share_cents),
    paystackFee:order.paystack_fee_cents === null || order.paystack_fee_cents === undefined
      ? null : Number(order.paystack_fee_cents),
    quoteId:String(order.courier_quote_id),
    quoteProvider:String(order.courier_provider),quoteExpiresAt:Number(order.quote_expires_at)
  };
  const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical)));
  const payloadHash = Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  try {
    const coreRuntime = runtime;
    const actorLinks = createD1WhatsAppActorLinkStore(env.DB);
    const linked = await actorLinks.resolveActorForVerifiedSender({
      provider:'GREEN_API',senderAddress:order.customer_phone,now:Date.now()
    });
    const actorId = linked?.ok ? linked.actorId :
      linked?.code === 'WHATSAPP_SENDER_NOT_LINKED' ? phone : null;
    if (!actorId) return { booking:{success:false,errorCode:'FOOD_CUSTOMER_CORE_IDENTITY_UNAVAILABLE'} };
    const imported = await coreRuntime.importLegacyPaidFoodOrder({
      legacyOrderId:String(order.order_id),actorId,payloadHash,
      restaurantId:String(order.restaurant_id),restaurantName:String(order.restaurant_name),
      basket,goodsSubtotalCents:canonical.goods,courierProviderId:String(order.courier_provider || '').toUpperCase(),
      courierQuoteId:String(order.courier_quote_id || ''),courierAmountCents:canonical.courier,
      courierQuoteExpiresAt:canonical.quoteExpiresAt,platformMarginCents:canonical.platform,
      customerTotalCents:canonical.total,customerEmail:String(order.customer_email || ''),
      paymentReference:String(paymentReference),paymentTransactionId:String(order.paystack_transaction_id),
      paystackRestaurantSubaccountCode:String(order.paystack_restaurant_subaccount_code || ''),
      paystackCourierSubaccountCode:String(order.paystack_courier_subaccount_code || ''),
      expectedRestaurantShareCents:Number(order.expected_restaurant_share_cents),
      expectedCourierShareCents:Number(order.expected_courier_share_cents),
      expectedPlatformShareCents:Number(order.expected_platform_share_cents),
      actualRestaurantShareCents:Number(order.actual_restaurant_share_cents),
      actualCourierShareCents:Number(order.actual_courier_share_cents),
      actualIntegrationShareCents:Number(order.actual_integration_share_cents),
      actualPaystackShareCents:Number(order.actual_paystack_share_cents),
      paystackFeeCents:order.paystack_fee_cents === null || order.paystack_fee_cents === undefined
        ? null : Number(order.paystack_fee_cents),
      paidAt:Number(order.paid_at) || Date.now(),collectionAddress:String(order.pickup_address || ''),
      deliveryAddress:String(order.delivery_address || ''),existingCourierBookingId:order.courier_booking_id || null,
      existingCourierTrackingUrl:order.courier_tracking_url || null,
      existingDeliveryStatus:String(order.delivery_status || order.status || ''),
      legacyCourierBookingState:String(order.courier_booking_state || 'NOT_STARTED'),now:Date.now()
    });
    if (!imported?.ok) return { booking:{success:false,errorCode:imported?.code || 'CORE_FOOD_ORDER_IMPORT_FAILED'} };
    const courier = imported.courier || {};
    const alreadyBooked = !!imported.order.courier_booking_id;
    const booked = alreadyBooked || (courier.ok === true &&
      ['MERCHANT_COURIER_BOOKED','MERCHANT_COURIER_ALREADY_BOOKED'].includes(courier.outcome));
    const queueCoreNotice = async (targetActorId,targetPhone,responseText,kind) => {
      if (!targetActorId || !targetPhone || !coreRuntime.responseOutbox?.enqueue) return false;
      const recipient = await actorLinks.resolveRecipient({actorId:targetActorId,now:Date.now()});
      if (!recipient?.ok || recipient.verified !== true || recipient.active !== true ||
          recipient.provider !== 'GREEN_API' || typeof recipient.address !== 'string') return false;
      const actualPhone = recipient.address.replace(/@c\.us$/,'');
      if (!/^\d{7,15}$/.test(actualPhone) ||
          actualPhone !== String(targetPhone).replace(/@c\.us$/,'')) return false;
      const queued = await coreRuntime.responseOutbox.enqueue({
        actorId:targetActorId,provider:'GREEN_API',
        inboundEventId:'core-food-notice:'+String(order.order_id)+':'+kind,
        taskId:imported.order.task_id,
        executionId:'core-food-notice:'+String(order.order_id)+':'+kind,
        recipient:actualPhone,responseText
      },Date.now());
      return queued?.ok === true;
    };
    const customerPhone = String(order.customer_phone || '').replace(/@c\.us$/,'');
    const ownerRow = await env.DB.prepare(
      'SELECT owner_phone FROM restaurant_menus WHERE restaurant_id=? LIMIT 1'
    ).bind(String(order.restaurant_id)).first();
    const ownerPhone = String(ownerRow?.owner_phone || '').replace(/@c\.us$/,'');
    let ownerActorId = null;
    if (ownerPhone && /^\d{7,15}$/.test(ownerPhone)) {
      const ownerIdentity = await actorLinks.resolveActorForVerifiedSender({
        provider:'GREEN_API',senderAddress:ownerRow.owner_phone,now:Date.now()
      });
      if (ownerIdentity?.ok) ownerActorId = ownerIdentity.actorId;
    }
    if (booked) {
      const trackingUrl = imported.order.courier_tracking_url || courier.trackingUrl;
      const eta = Number(courier.etaMinutes || imported.order.courier_eta_minutes || 0);
      await queueCoreNotice(actorId,customerPhone,
        'Courier booked for your paid order '+order.order_id+'.'+(eta > 0 ? ' ETA: '+eta+' minutes.' : '')+
        (trackingUrl ? ' Track: '+trackingUrl : ''),'customer-booked');
      await queueCoreNotice(ownerActorId,ownerPhone,
        'Payment verified and courier booked for order '+order.order_id+'. Do not hand over the order until courier collection.',
        'owner-booked');
    } else {
      const quoteExpired = Number(order.quote_expires_at) <= Date.now();
      const customerMessage = quoteExpired
        ? 'Your payment is confirmed, but the delivery quote expired before a courier booking could be confirmed. A new delivery arrangement is required.'
        : 'Your payment is confirmed, but the courier booking needs reconciliation. mrAI will not submit another booking until the provider confirms the previous outcome.';
      const ownerMessage = quoteExpired
        ? 'Paid order '+order.order_id+' has no courier booking because its quote expired. Do not hand over the order until a new delivery arrangement is confirmed.'
        : 'Paid order '+order.order_id+' has an uncertain courier outcome. Do not hand over the order until support reconciles the provider record.';
      await queueCoreNotice(actorId,customerPhone,customerMessage,'customer-courier-review');
      await queueCoreNotice(ownerActorId,ownerPhone,ownerMessage,'owner-courier-review');
    }
    if (booked) {
      const bookingId = imported.order.courier_booking_id || courier.bookingId;
      const trackingUrl = imported.order.courier_tracking_url || courier.trackingUrl;
      const projection = await coreRuntime.recordLegacyFoodCourierProjection({orderId:String(order.order_id),bookingId,trackingUrl,deliveryStatus:imported.order.delivery_status||'BOOKED',now:Date.now()});
      if (!projection?.ok || projection.changes !== 1) {
        const latest = await restaurantOrders.getOrderByPaymentReference(paymentReference);
        if (latest?.courier_booking_id !== bookingId) {
          return { booking:{success:false,errorCode:'CORE_FOOD_BOOKING_PROJECTION_CONFLICT'} };
        }
      }
      return { booking:{success:true,bookingId,trackingUrl} };
    }
    return { booking:{success:false,errorCode:courier.code || 'CORE_FOOD_COURIER_PENDING'} };
  } catch (error) {
    console.error('[core-food-fulfilment] Core import or courier booking failed:',error?.message || 'unknown');
    return { booking:{success:false,errorCode:'CORE_FOOD_FULFILMENT_UNAVAILABLE'} };
  }
}
