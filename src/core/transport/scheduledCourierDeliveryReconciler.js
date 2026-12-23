import { createD1WhatsAppActorLinkStore } from '../identity/d1WhatsAppActorLinkStore.js';
import { createCoreV2Runtime } from '../runtime.js';
import { createUniversalMerchantCourierAdapter } from '../commerce/universalMerchantCourierAdapter.js';

const fail = (code, extra = {}) => ({ ok:false, code, ...extra });

/**
 * Reconcile active Core courier deliveries from the provider's authoritative
 * booking lookup. No callback payload is trusted and no booking is created here.
 * Repeated status evidence is idempotent in the Core order store and outbox.
 */
export async function reconcileCoreCourierDeliveries({ env, now = Date.now(), limit = 50 } = {}) {
  if (!env?.CORE_DB?.prepare || !env?.DB?.prepare ||
      env?.CORE_DB_ISOLATION_CONFIRMED !== 'true' ||
      env?.CORE_V2_WHATSAPP_ENABLED !== 'true' ||
      env?.APP_ENV === 'preview' || env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true' ||
      !Number.isSafeInteger(now) || now < 0 ||
      !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    return fail('CORE_COURIER_RECONCILIATION_NOT_CONFIGURED');
  }
  const courierAdapter = createUniversalMerchantCourierAdapter({ env });
  if (!courierAdapter) return fail('UNIVERSAL_MERCHANT_COURIER_NOT_CONFIGURED');

  const runtime = createCoreV2Runtime({ env, merchantCourierAdapter:courierAdapter });
  const actorLinks = createD1WhatsAppActorLinkStore(env.DB);
  const pending = await env.CORE_DB.prepare(`
    SELECT actor_id, order_id, task_id
    FROM core_v2_merchant_orders
    WHERE lifecycle_status='IN_DELIVERY'
      AND delivery_status IN ('BOOKED','PICKED_UP','IN_TRANSIT')
      AND courier_booking_provider=?
      AND courier_booking_id IS NOT NULL
    ORDER BY updated_at ASC
    LIMIT ?
  `).bind(courierAdapter.providerId,limit).all();
  if (!Array.isArray(pending?.results)) return fail('CORE_COURIER_RECONCILIATION_QUERY_FAILED');

  let updated=0, unchanged=0, failed=0, noticesQueued=0;
  for (const row of pending.results) {
    if (typeof row?.actor_id !== 'string' || typeof row?.order_id !== 'string' ||
        typeof row?.task_id !== 'string') { failed++; continue; }
    try {
      const result = await runtime.reconcileUniversalMerchantDelivery({
        actorId:row.actor_id,orderId:row.order_id,now
      });
      if (!result?.ok) { failed++; continue; }
      if (result.outcome === 'MERCHANT_DELIVERY_ALREADY_COMPLETED') { unchanged++; continue; }
      updated++;
      // Legacy food-order tables are compatibility projections only. Core remains
      // authoritative; this mirrors verified courier status for existing screens.
      if (row.order_id.startsWith('food-')) {
        const legacyOrderId = row.order_id.slice(5);
        const legacyStatus = result.deliveryStatus === 'DELIVERED' ? 'DELIVERED' :
          result.deliveryStatus === 'FAILED' ? 'DELIVERY_FAILED' :
          result.deliveryStatus === 'PICKED_UP' ? 'PICKED_UP' :
          result.deliveryStatus === 'IN_TRANSIT' ? 'IN_TRANSIT' : 'COURIER_BOOKED';
        await env.DB.prepare(`UPDATE restaurant_orders
          SET delivery_status=?,status=?,updated_at=?
          WHERE order_id=? AND courier_booking_id IS NOT NULL
            AND payment_status='PAID' AND payment_split_state='VERIFIED'`)
          .bind(result.deliveryStatus,legacyStatus,now,legacyOrderId).run();
      }
      const linked = await actorLinks.resolveRecipient({actorId:row.actor_id,now});
      if (!linked?.ok || linked.verified !== true || linked.active !== true ||
          linked.provider !== 'GREEN_API' || typeof linked.address !== 'string') continue;
      const phone = linked.address.replace(/@c\.us$/,'');
      if (!/^\d{7,15}$/.test(phone)) continue;
      const status = result.deliveryStatus;
      const responseText = status === 'DELIVERED'
        ? 'Your order '+row.order_id+' has been delivered.'
        : status === 'FAILED'
          ? 'Your order '+row.order_id+' has a delivery issue. mrAI is checking the next step.'
          : 'Delivery update for order '+row.order_id+': '+status+'.';
      const queued = await runtime.responseOutbox.enqueue({
        actorId:row.actor_id,provider:'GREEN_API',
        inboundEventId:'core-courier-status:'+row.order_id+':'+status,
        taskId:row.task_id,
        executionId:'merchant-delivery-status:'+row.order_id+':'+status,
        recipient:phone,responseText
      },now);
      if (queued?.ok) noticesQueued++;
    } catch (_) { failed++; }
  }
  return {ok:true,checked:pending.results.length,updated,unchanged,failed,noticesQueued};
}
