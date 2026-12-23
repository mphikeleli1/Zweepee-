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
 async function quarantineStaleNoticeClaims({now=Date.now(),staleBefore=now-300000}={}){
  if(!Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(staleBefore)||staleBefore<0||staleBefore>now)
   return fail('LEGACY_FOOD_NOTICE_RECOVERY_INVALID');
  const updates=[
   db.prepare(`UPDATE restaurant_orders SET payment_initialization_state='UNCERTAIN',
    payment_initialization_error='STALE_PAYSTACK_INITIALIZATION_CLAIM',updated_at=?
    WHERE payment_initialization_state='PROCESSING' AND updated_at<?`).bind(now,staleBefore),
   db.prepare(`UPDATE restaurant_orders SET restaurant_notification_state='UNCERTAIN',
    restaurant_notification_error='STALE_NOTIFICATION_CLAIM',updated_at=?
    WHERE restaurant_notification_state='PROCESSING' AND restaurant_notification_attempted_at<?`).bind(now,staleBefore),
   db.prepare(`UPDATE restaurant_orders SET food_expiry_customer_notice_state='UNCERTAIN',
    food_expiry_customer_notice_error='STALE_NOTICE_CLAIM',updated_at=?
    WHERE food_expiry_customer_notice_state='PROCESSING' AND updated_at<?`).bind(now,staleBefore),
   db.prepare(`UPDATE restaurant_orders SET food_expiry_owner_notice_state='UNCERTAIN',
    food_expiry_owner_notice_error='STALE_NOTICE_CLAIM',updated_at=?
    WHERE food_expiry_owner_notice_state='PROCESSING' AND updated_at<?`).bind(now,staleBefore),
   db.prepare(`UPDATE restaurant_orders SET courier_failure_customer_notice_state='UNCERTAIN',
    courier_failure_customer_notice_error='STALE_NOTICE_CLAIM',updated_at=?
    WHERE courier_failure_customer_notice_state='PROCESSING' AND updated_at<?
      AND courier_booking_state IN ('REJECTED','UNCERTAIN')`).bind(now,staleBefore),
   db.prepare(`UPDATE restaurant_orders SET courier_failure_owner_notice_state='UNCERTAIN',
    courier_failure_owner_notice_error='STALE_NOTICE_CLAIM',updated_at=?
    WHERE courier_failure_owner_notice_state='PROCESSING' AND updated_at<?
      AND courier_booking_state IN ('REJECTED','UNCERTAIN')`).bind(now,staleBefore),
   db.prepare(`UPDATE restaurant_orders SET courier_booking_customer_notice_state='UNCERTAIN',
    courier_booking_customer_notice_error='STALE_NOTICE_CLAIM',updated_at=?
    WHERE courier_booking_customer_notice_state='PROCESSING' AND updated_at<? AND courier_booking_id IS NOT NULL`).bind(now,staleBefore),
   db.prepare(`UPDATE restaurant_orders SET courier_booking_owner_notice_state='UNCERTAIN',
    courier_booking_owner_notice_error='STALE_NOTICE_CLAIM',updated_at=?
    WHERE courier_booking_owner_notice_state='PROCESSING' AND updated_at<? AND courier_booking_id IS NOT NULL`).bind(now,staleBefore)
  ];
  const results=await db.batch(updates);
  return {ok:true,updated:results.reduce((n,r)=>n+Number(r?.meta?.changes||0),0),outcome:'STALE_FOOD_NOTICE_CLAIMS_QUARANTINED'};
 }
 async function recordFoodSettlementReconciliation({orderId,accountRole,accountCode,accountState,scanComplete,matches=[],checkedAt,reason,transactionId}={}){
  const validRoles=['restaurant','courier','platform'];
  const validStates=['SETTLED','FAILED','UNKNOWN','PARTIALLY_SETTLED','PENDING','NOT_CHECKED'];
  if(typeof orderId!=='string'||!/^[A-Za-z0-9_-]{1,128}$/.test(orderId)||
   !validRoles.includes(accountRole)||typeof accountCode!=='string'||!accountCode.trim()||accountCode.length>100||
   !validStates.includes(accountState)||typeof scanComplete!=='boolean'||!Array.isArray(matches)||matches.length>100||
   !Number.isSafeInteger(checkedAt)||checkedAt<0||typeof transactionId!=='string'||!/^[1-9][0-9]{0,19}$/.test(transactionId)||
   (reason!==undefined&&reason!==null&&(typeof reason!=='string'||reason.length>300)))
   return fail('LEGACY_FOOD_SETTLEMENT_RECONCILIATION_INVALID');
  for(const match of matches){
   if(!match||typeof match.settlementId!=='string'||!match.settlementId.trim()||match.settlementId.length>120||
    typeof match.settlementStatus!=='string'||match.settlementStatus.length>80||
    typeof match.transactionStatus!=='string'||match.transactionStatus.length>80||
    (match.transactionId!==null&&match.transactionId!==undefined&&String(match.transactionId).length>40)||
    (match.transactionReference!==null&&match.transactionReference!==undefined&&String(match.transactionReference).length>180)||
    (match.settlementDate!==null&&match.settlementDate!==undefined&&String(match.settlementDate).length>80)||
    (match.currency!==null&&match.currency!==undefined&&String(match.currency).length>12))
    return fail('LEGACY_FOOD_SETTLEMENT_EVIDENCE_INVALID');
  }
  const statements=matches.map(match=>db.prepare(`INSERT INTO food_order_settlement_evidence
   (order_id,account_role,settlement_id,settlement_status,transaction_status,transaction_id,
    transaction_reference,settlement_date,currency,checked_at)
   VALUES (?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(order_id,account_role,settlement_id) DO UPDATE SET
    settlement_status=excluded.settlement_status,transaction_status=excluded.transaction_status,
    transaction_id=excluded.transaction_id,transaction_reference=excluded.transaction_reference,
    settlement_date=excluded.settlement_date,currency=excluded.currency,checked_at=excluded.checked_at`)
   .bind(orderId,accountRole,match.settlementId,match.settlementStatus,match.transactionStatus,
    match.transactionId??null,match.transactionReference??null,match.settlementDate??null,match.currency??null,checkedAt));
  statements.push(db.prepare(`INSERT INTO food_order_settlement_checks
   (order_id,account_role,account_code,state,scan_complete,match_count,checked_at,reason)
   VALUES (?,?,?,?,?,?,?,?)
   ON CONFLICT(order_id,account_role) DO UPDATE SET account_code=excluded.account_code,state=excluded.state,
    scan_complete=excluded.scan_complete,match_count=excluded.match_count,checked_at=excluded.checked_at,reason=excluded.reason`)
   .bind(orderId,accountRole,accountCode,accountState,scanComplete?1:0,matches.length,checkedAt,reason||null));
  await db.batch(statements);
  const stored=await db.prepare('SELECT account_role,state,scan_complete,match_count FROM food_order_settlement_checks WHERE order_id=?')
   .bind(orderId).all();
  const checks=stored.results||[];
  const byRole=new Map(checks.map(item=>[item.account_role,item]));
  const roles=['restaurant','courier','platform'];
  const allSettled=roles.every(role=>{const item=byRole.get(role);return item&&item.state==='SETTLED'&&Number(item.scan_complete)===1&&Number(item.match_count)===1;});
  const anyUnknown=checks.some(item=>item.state==='UNKNOWN'||Number(item.scan_complete)!==1);
  const anySettled=checks.some(item=>item.state==='SETTLED');
  const anyFailed=checks.some(item=>item.state==='FAILED');
  const aggregateState=allSettled?'SETTLED':anyUnknown?'UNKNOWN':anySettled?'PARTIALLY_SETTLED':anyFailed?'FAILED':checks.length?'PENDING':'NOT_CHECKED';
  const reasons=checks.filter(item=>item.state==='UNKNOWN').map(item=>item.account_role);
  const updated=await db.prepare(`UPDATE restaurant_orders SET settlement_reconciliation_state=?,
   settlement_reconciliation_checked_at=?,settlement_reconciliation_error=?
   WHERE order_id=? AND payment_status='PAID' AND paystack_transaction_id=?`)
   .bind(aggregateState,checkedAt,reasons.length?'REVIEW_REQUIRED:'+reasons.join(','):null,orderId,transactionId).run();
  if(Number(updated?.meta?.changes||0)!==1)return fail('LEGACY_FOOD_SETTLEMENT_ORDER_NOT_CURRENT',{aggregateState});
  return {ok:true,aggregateState,accountState,scanComplete,matchCount:matches.length,checkedAt};
 }
 async function resolveRestaurantNotification({reconciliationId,orderId,resolution,reviewer,evidenceReference,now=Date.now(),staleBefore=now-300000}={}){
  if(typeof reconciliationId!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(reconciliationId)||
   typeof orderId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)||
   !['SENT','REJECTED'].includes(resolution)||typeof reviewer!=='string'||reviewer.trim().length<2||reviewer.length>120||
   typeof evidenceReference!=='string'||evidenceReference.trim().length<8||evidenceReference.length>500||
   !Number.isSafeInteger(now)||now<0||!Number.isSafeInteger(staleBefore)||staleBefore<0||staleBefore>now)
   return fail('LEGACY_FOOD_NOTIFICATION_RESOLUTION_INVALID');
  const audit=db.prepare(`INSERT INTO operations_reconciliation_audit
   (reconciliation_id,subject_type,subject_id,previous_state,resolved_state,reviewer,evidence_reference,created_at)
   SELECT ?,'FOOD_ORDER',order_id,restaurant_notification_state,?,?,?,?
   FROM restaurant_orders WHERE order_id=? AND (
    restaurant_notification_state='UNCERTAIN' OR
    (restaurant_notification_state='PROCESSING' AND restaurant_notification_attempted_at<?))`)
   .bind(reconciliationId,resolution,reviewer,evidenceReference,now,orderId,staleBefore);
  const update=db.prepare(`UPDATE restaurant_orders SET restaurant_notification_state=?,
   restaurant_notification_error=NULL,updated_at=? WHERE order_id=? AND (
    restaurant_notification_state='UNCERTAIN' OR
    (restaurant_notification_state='PROCESSING' AND restaurant_notification_attempted_at<?))`)
   .bind(resolution,now,orderId,staleBefore);
  const results=await db.batch([audit,update]);
  const auditChanges=Number(results?.[0]?.meta?.changes||0);
  const changes=Number(results?.[1]?.meta?.changes||0);
  if(auditChanges!==1||changes!==1)return fail('LEGACY_FOOD_NOTIFICATION_NOT_RESOLVABLE',{changes,auditChanges});
  return {ok:true,changes,auditChanges,outcome:'FOOD_NOTIFICATION_RESOLVED'};
 }
 async function recordCoreNotificationQueued({orderId,outboxId,now=Date.now()}={}){
  if(typeof orderId!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(orderId)||
   typeof outboxId!=='string'||!outboxId.trim()||outboxId.length>200||!Number.isSafeInteger(now)||now<0)
   return fail('LEGACY_FOOD_NOTIFICATION_QUEUE_INVALID');
  const result=await db.prepare(`UPDATE restaurant_orders SET
   core_notification_queued_at=COALESCE(core_notification_queued_at,?),
   core_notification_outbox_id=COALESCE(core_notification_outbox_id,?)
   WHERE order_id=?`).bind(now,outboxId,orderId).run();
  return {ok:true,changes:Number(result?.meta?.changes||0),outcome:'CORE_FOOD_NOTIFICATION_QUEUE_RECORDED'};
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
 return Object.freeze({recordPaymentReconciliationEvent,writeOperatorAudit,updateCourierProjection,quarantineStaleNoticeClaims,recordCoreNotificationQueued,resolveRestaurantNotification,recordFoodSettlementReconciliation});
}
