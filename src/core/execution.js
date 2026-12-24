import { CoreError } from "./index.js";

export async function executeApprovedAction({ store, plan, approvalId, idempotencyKey, adapter }) {
  if (!store || !plan || !adapter || typeof adapter.execute !== "function" ||
      typeof adapter.verifyReceipt !== "function" || typeof adapter.reconcile !== "function") {
    throw new CoreError("EXECUTION_ADAPTER_CONTRACT_INVALID");
  }
  if (adapter.providerKey !== plan.providerKey) throw new CoreError("PROVIDER_PLAN_MISMATCH");
  const attempt=await store.beginExecution({planId:plan.planId,actorId:plan.actorId,approvalId,idempotencyKey,
    expectedProviderKey:plan.providerKey});
  if(!attempt?.attemptId)throw new CoreError("EXECUTION_ATTEMPT_MISSING");
  if(attempt.providerKey!==adapter.providerKey||!attempt.action||
    typeof attempt.target!=="string"||!attempt.payload||typeof attempt.payload!=="object"||
    Array.isArray(attempt.payload)) {
    await store.markUncertain({attemptId:attempt.attemptId,actorId:plan.actorId,
      failureCode:"EXECUTION_PLAN_BINDING_INVALID"});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  const authoritativePlan={...attempt,planId:attempt.planId??plan.planId,actorId:plan.actorId,
    taskId:plan.taskId,payloadHash:attempt.payloadHash,stateVersion:attempt.stateVersion,
    providerKey:attempt.providerKey};
  let outcome;
  try {
    outcome=await adapter.execute({action:authoritativePlan.action,target:authoritativePlan.target,
      payload:authoritativePlan.payload,payloadHash:authoritativePlan.payloadHash,
      idempotencyKey,attemptId:attempt.attemptId});
  } catch {
    await store.markUncertain({attemptId:attempt.attemptId,actorId:plan.actorId});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  if (!outcome || outcome.status==="uncertain") {
    await store.markUncertain({attemptId:attempt.attemptId,actorId:plan.actorId});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  if (outcome.status==="failed") {
    return store.markFailed({attemptId:attempt.attemptId,actorId:plan.actorId,
      failureCode:outcome.failureCode ?? "PROVIDER_REJECTED_ACTION"});
  }
  if (outcome.status!=="succeeded") {
    await store.markUncertain({attemptId:attempt.attemptId,actorId:plan.actorId});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  let verified;
  try {
    verified=await adapter.verifyReceipt(outcome.receipt,{plan:authoritativePlan,attempt});
  } catch {
    await store.markUncertain({attemptId:attempt.attemptId,actorId:plan.actorId,failureCode:"RECEIPT_VERIFICATION_FAILED"});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  if (!verified || verified.verified!==true || !verified.providerReference) {
    await store.markUncertain({attemptId:attempt.attemptId,actorId:plan.actorId,failureCode:"RECEIPT_NOT_VERIFIED"});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  const saved=await store.completeVerified({attemptId:attempt.attemptId,actorId:plan.actorId,
    providerReference:verified.providerReference,receipt:outcome.receipt});
  return {...saved,attemptId:attempt.attemptId};
}

export async function reconcileAttempt({ store, attempt, adapter }) {
  if (!attempt || !adapter || typeof adapter.reconcile!=="function" ||
      typeof adapter.verifyReceipt!=="function") throw new CoreError("RECONCILIATION_CONTRACT_INVALID");
  const result=await adapter.reconcile({idempotencyKey:attempt.idempotencyKey,
    providerReference:attempt.providerReference,attemptId:attempt.attemptId});
  if (!result || result.status!=="succeeded") {
    if (attempt.leaseToken) await store.releaseRecovery({attemptId:attempt.attemptId,actorId:attempt.actorId,leaseToken:attempt.leaseToken});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  const verified=await adapter.verifyReceipt(result.receipt,{attempt});
  if (!verified || verified.verified!==true || !verified.providerReference) {
    if (attempt.leaseToken) await store.releaseRecovery({attemptId:attempt.attemptId,actorId:attempt.actorId,leaseToken:attempt.leaseToken});
    return {status:"RECONCILING",attemptId:attempt.attemptId};
  }
  return store.completeVerified({attemptId:attempt.attemptId,actorId:attempt.actorId,
    providerReference:verified.providerReference,receipt:result.receipt,leaseToken:attempt.leaseToken??null});
}
