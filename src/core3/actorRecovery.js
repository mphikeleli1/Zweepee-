/**
 * Resolve the current actor's older provider operations before accepting newer
 * work. Caller must already have authenticated the inbound claim; this helper
 * verifies and retains sender-lock ownership around recovery and dispatch.
 */
export async function prepareCore3ActorForInbound({event,claims,senderLocks,executor}) {
  await claims.assertOwned(event);
  await senderLocks.assertOwned(event);
  const assertOwned=()=>senderLocks.assertOwned(event);
  const recovery=await executor.reconcilePending(10,{actorId:event.actorId,assertOwned});
  const unresolved=(recovery.results||[]).filter(item=>item.status==="RECOVERY_REQUIRED");
  if (unresolved.length) {
    return {ready:false,status:"RECOVERY_REQUIRED",pending:unresolved.length,
      code:"PRIOR_PROVIDER_OUTCOME_UNRESOLVED"};
  }
  const dispatched=await executor.dispatchPending(10,{actorId:event.actorId,assertOwned});
  await senderLocks.assertOwned(event);
  const dispatchUnresolved=(dispatched.results||[])
    .filter(item=>item.status==="RECOVERY_REQUIRED");
  if (dispatchUnresolved.length) {
    return {ready:false,status:"RECOVERY_REQUIRED",pending:dispatchUnresolved.length,
      code:"RETRIED_OPERATION_OUTCOME_UNRESOLVED"};
  }
  return {ready:true,reconciled:recovery.scanned,dispatched:dispatched.scanned};
}
