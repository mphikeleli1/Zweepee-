/**
 * Core 2.0 guarded gateway over the existing universal ExecutionService.
 * Provider adapters remain in the existing execution layer; this boundary
 * adds task/action/payload-bound single-use approvals before writes.
 */

import { createApproval, consumeApproval, getApproval } from '../policy/approvalManager.js';
import { issueVerifiedCompletionEvidence } from './completionEvidence.js';

function stableValue(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Non-finite numbers cannot be hashed');
    return value;
  }
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const result = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) throw new TypeError('Undefined values cannot be hashed');
      result[key] = stableValue(value[key]);
    }
    return result;
  }
  throw new TypeError('Only JSON-compatible action data can be hashed');
}

function stableJson(value) {
  return JSON.stringify(stableValue(value));
}

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableJson(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function senderOwnershipIsValid(assertWriteOwnership) {
  if (!assertWriteOwnership) return true;
  try { await assertWriteOwnership(); return true; } catch (_) { return false; }
}

function actionBinding(item, taskId) {
  const actionId = [item.provider, item.domain, item.action].join(':');
  const targetRef = JSON.stringify({
    provider: item.provider,
    domain: item.domain,
    accountId: item.accountId || null
  });
  return { actionId, targetRef, taskId };
}

export async function prepareCoreAction({
  executionService,
  approvalStore,
  actorId,
  taskId,
  approvalId,
  expiresAt,
  provider,
  domain,
  action,
  input,
  accountId,
  assertWriteOwnership = null,
  now = Date.now()
}) {
  if (!executionService || typeof executionService.prepare !== 'function' ||
      !executionService.store || typeof executionService.store.get !== 'function') {
    return { ok: false, code: 'EXECUTION_SERVICE_UNAVAILABLE' };
  }
  if (typeof actorId !== 'string' || !actorId.trim() ||
      typeof taskId !== 'string' || !taskId.trim() ||
      typeof approvalId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(approvalId)) {
    return { ok: false, code: 'INVALID_ACTION_OWNERSHIP' };
  }

  let prepared;
  let stored;
  if (!(await senderOwnershipIsValid(assertWriteOwnership))) {
    return { ok: false, code: 'SENDER_OWNERSHIP_LOST' };
  }
  try {
    prepared = await executionService.prepare({
      userId: actorId, provider, domain, action, input, accountId
    });
    stored = await executionService.store.get(prepared.id);
  } catch (_) {
    return { ok: false, code: 'ACTION_PREPARATION_FAILED' };
  }
  if (!stored || stored.userId !== actorId || stored.state !== 'PREPARED') {
    return { ok: false, code: 'PREPARED_ACTION_NOT_DURABLE' };
  }

  let payloadHash;
  let previewHash;
  try {
    payloadHash = await sha256(stored.operation);
    previewHash = await sha256(stored.preview);
  } catch (_) {
    return { ok: false, code: 'ACTION_HASH_FAILED' };
  }

  const binding = actionBinding(stored, taskId);
  const approval = await createApproval(approvalStore, {
    approvalId,
    actorId,
    taskId,
    actionId: binding.actionId,
    targetRef: binding.targetRef,
    payloadHash,
    previewHash,
    stateVersion: stored.previewVersion,
    expiresAt
  }, now);
  if (!approval.ok) return { ok: false, code: approval.code, execution: prepared };

  return {
    ok: true,
    execution: prepared,
    approval: {
      approvalId,
      buttonId: 'core:v1:approve:' + approvalId,
      taskId,
      actionId: binding.actionId,
      targetRef: binding.targetRef,
      payloadHash,
      previewHash,
      stateVersion: stored.previewVersion,
      expiresAt
    }
  };
}

export async function executeCoreAction({
  executionService,
  approvalStore,
  actorId,
  taskId,
  executionId,
  approvalId,
  assertWriteOwnership = null,
  onExecutionClaim = null,
  now = Date.now()
}) {
  if (onExecutionClaim !== null && typeof onExecutionClaim !== 'function') return { ok: false, code: 'INVALID_EXECUTION_CLAIM_CALLBACK' };
  if (!executionService || typeof executionService.approveAndExecute !== 'function' ||
      !executionService.store || typeof executionService.store.get !== 'function') {
    return { ok: false, code: 'EXECUTION_SERVICE_UNAVAILABLE' };
  }
  if (typeof actorId !== 'string' || !actorId.trim() ||
      typeof taskId !== 'string' || !taskId.trim() ||
      typeof executionId !== 'string' || !executionId.trim() ||
      typeof approvalId !== 'string' || !approvalId.trim()) {
    return { ok: false, code: 'INVALID_ACTION_OWNERSHIP' };
  }

  let item;
  try { item = await executionService.store.get(executionId); } catch (_) {
    return { ok: false, code: 'EXECUTION_LOOKUP_FAILED' };
  }
  if (!item || item.userId !== actorId) return { ok: false, code: 'EXECUTION_NOT_FOUND' };
  if (item.state !== 'PREPARED') return { ok: false, code: 'EXECUTION_NOT_PREPARED', state: item.state };

  let payloadHash;
  let previewHash;
  try {
    payloadHash = await sha256(item.operation);
    previewHash = await sha256(item.preview);
  } catch (_) {
    return { ok: false, code: 'ACTION_HASH_FAILED' };
  }
  const binding = actionBinding(item, taskId);
  if (!(await senderOwnershipIsValid(assertWriteOwnership))) {
    return { ok: false, code: 'SENDER_OWNERSHIP_LOST' };
  }
  const approvalBinding = {
    approvalId, actorId, taskId, actionId: binding.actionId,
    targetRef: binding.targetRef, payloadHash, previewHash,
    stateVersion: item.previewVersion
  };
  const consumed = await consumeApproval(approvalStore, approvalBinding, now);
  if (!consumed.ok) {
    // A process may stop after the one-shot approval is consumed but before
    // ExecutionService atomically claims PREPARED -> APPROVED. Resume only the
    // exact consumed approval; ExecutionService's state CAS remains the final
    // single-execution fence. Never revive expired, revoked or mismatched approvals.
    const prior = await getApproval(approvalStore, actorId, approvalId);
    const saved = prior?.approval;
    const exactConsumedApproval = prior?.ok === true && saved?.status === 'CONSUMED' &&
      Number.isSafeInteger(saved.consumedAt) &&
      saved.taskId === taskId && saved.actionId === binding.actionId &&
      saved.targetRef === binding.targetRef && saved.payloadHash === payloadHash &&
      saved.previewHash === previewHash && saved.stateVersion === item.previewVersion;
    if (!exactConsumedApproval) return consumed;
  }

  // Approval consumption and provider execution are separate awaits. Recheck
  // ownership after consuming the one-shot approval, immediately before the
  // provider side effect. If the lease was lost in between, do not execute.
  if (!(await senderOwnershipIsValid(assertWriteOwnership))) {
    return { ok: false, code: 'SENDER_OWNERSHIP_LOST', retryAllowed: false };
  }

  if (onExecutionClaim) {
    let claimed;
    try { claimed = await onExecutionClaim({ executionId, approvalId, actorId, taskId }); }
    catch (_) { return { ok: false, code: 'TASK_EXECUTION_CLAIM_FAILED', retryAllowed: false }; }
    if (claimed?.ok !== true) return { ok: false, code: claimed?.code || 'TASK_EXECUTION_CLAIM_FAILED', retryAllowed: false };
  }

  try {
    const result = await executionService.approveAndExecute({
      executionId,
      userId: actorId,
      approval: true,
      previewVersion: item.previewVersion
    });
    return {
      ok: true,
      execution: result,
      outcome: result?.state === 'SUCCEEDED' ? 'VERIFIED_SUCCESS' :
        result?.state === 'UNKNOWN' ? 'UNCERTAIN_REQUIRES_RECONCILIATION' :
        result?.state === 'FAILED' ? 'FAILED' : 'NOT_VERIFIED',
      completionEvidence: result?.state === 'SUCCEEDED' &&
        typeof (result.evidence?.reference || result.evidence?.receiptId) === 'string'
        ? issueVerifiedCompletionEvidence({
            kind: 'provider_receipt',
            reference: result.evidence.reference || result.evidence.receiptId,
            taskId,
            executionId
          })
        : null
    };
  } catch (_) {
    // The approval is consumed. Never retry blindly; reconcile the execution record.
    let latest = null;
    try { latest = await executionService.store.get(executionId); } catch (_) {}
    return {
      ok: false,
      code: 'EXECUTION_OUTCOME_UNCERTAIN',
      execution: latest,
      retryAllowed: false
    };
  }
}
