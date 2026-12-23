const fail=(code,extra={})=>({ok:false,code,...extra});
export function createLegacyFoodOrderStore(db){
 if(!db||typeof db.prepare!=='function')throw new TypeError('A sender-fenced legacy D1 binding is required');
 async function recordPaymentReconciliationEvent({eventId,paymentReference,amountCents,status,resolutionNote,now=Date.now()}={}){
  if(typeof eventId!=='string'||!eventId.trim()||eventId.length>200||typeof paymentReference!=='string'||!paymentReference.trim()||
   !Number.isSafeInteger(amountCents)||amountCents<=0||!['NEEDS_RECONCILIATION','RECONCILED'].includes(status)||
   (resolutionNote!==undefined && resolutionNote!==null && (typeof resolutionNote!=='string'||resolutionNote.length>1000))||!Number.isSafeInteger(now)||now<0)
   return fail('LEGACY_FOOD_RECONCILIATION_EVENT_INVALID');
  await db.prepare(`INSERT INTO payment_reconciliation_events
   (provider,provider_event_id,payment_reference,amount_cents,currency,status,received_at,resolution_note)
   VALUES ('PAYSTACK',?,?,?,'ZAR',?,?,?) ON CONFLICT(provider,provider_event_id) DO UPDATE SET
   status=excluded.status,resolution_note=excluded.resolution_note`).bind(eventId,paymentReference,amountCents,status,now,resolutionNote ? String(resolutionNote) : null).run();
  return {ok:true,outcome:'LEGACY_FOOD_RECONCILIATION_EVENT_RECORDED'};
 }
 async function writeOperatorAudit({transactionId,orderId,reviewer,evidenceReference,previousState,resolvedState,now=Date.now()}={}){
  if(typeof transactionId!=='string'||!/^[1-9][0-9]{0,19}$/.test(transactionId)||typeof orderId!=='string'||!orderId.trim()||
   typeof reviewer!=='string'||reviewer.trim().length<2||typeof evidenceReference!=='string'||evidenceReference.trim().length<8||
   typeof resolvedState!=='string'||!resolvedState.trim()||!Number.isSafeInteger(now)||now<0)return fail('LEGACY_FOOD_OPERATOR_AUDIT_INVALID');
  await db.prepare(`INSERT OR IGNORE INTO operations_reconciliation_audit
   (reconciliation_id,subject_type,subject_id,previous_state,resolved_state,reviewer,evidence_reference,created_at)
   VALUES (?,'FOOD_ORDER',?,?,?,?,?,?)`).bind(`food-paystack-${transactionId}-${resolvedState.slice(0,80)}`,orderId,
   String(previousState||'PENDING'),resolvedState,reviewer,evidenceReference,now).run();
  return {ok:true,outcome:'LEGACY_FOOD_OPERATOR_AUDIT_RECORDED'};
 }
 async function updateCourierProjection({orderId,bookingId,trackingUrl,deliveryStatus,now=Date.now()}={}){
  let url;try{url=new URL(trackingUrl);}catch(_){return fail('LEGACY_FOOD_COURIER_PROJECTION_INVALID');}
  if(typeof orderId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)||typeof bookingId!=='string'||!/^[A-Za-z0-9._:-]{6,160}$/.test(bookingId)||
   url.protocol!=='https:'||url.username||url.password||!['BOOKED','PICKED_UP','IN_TRANSIT','DELIVERED'].includes(deliveryStatus)||
   !Number.isSafeInteger(now)||now<0)return fail('LEGACY_FOOD_COURIER_PROJECTION_INVALID');
  const result=await db.prepare(`UPDATE restaurant_orders SET courier_booking_id=?,courier_tracking_url=?,delivery_status=?,courier_booking_state='BOOKED',
   status=CASE WHEN ?='DELIVERED' THEN 'DELIVERED' WHEN status='PAID' THEN 'COURIER_BOOKED' ELSE status END,updated_at=?
   WHERE order_id=? AND payment_status='PAID' AND payment_split_state='VERIFIED' AND (courier_booking_id IS NULL OR courier_booking_id=?)`)
   .bind(bookingId,url.toString(),deliveryStatus,deliveryStatus,now,orderId,bookingId).run();
  return {ok:true,changes:Number(result?.meta?.changes||0),outcome:'LEGACY_FOOD_COURIER_PROJECTION_UPDATED'};
 }
 return Object.freeze({recordPaymentReconciliationEvent,writeOperatorAudit,updateCourierProjection});
}
