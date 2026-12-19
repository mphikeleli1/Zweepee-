/**
 * Core 2.0 guarded gateway over the existing universal ExecutionService.
 * Provider adapters remain in the existing execution layer; this boundary
 * adds task/action/payload-bound single-use approvals before writes.
 */

import { createApproval, consumeApproval } from '../policy/approvalManager.js';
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
  executionId = null,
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
      typeof approvalId !== 'string' || !approvalId.trim()) {
    return { ok: false, code: 'INVALID_ACTION_OWNERSHIP' };
  }

  let prepared;
  let stored;
  if (!(await senderOwnershipIsValid(assertWriteOwnership))) {
    return { ok: false, code: 'SENDER_OWNERSHIP_LOST' };
  }
  try {
    prepared = await executionService.prepare({
      userId: actorId, provider, domain, action, input, accountId, executionId
    });
    stored = await executionService.store.get(prepared.id);
  } catch (error) {
    const code = typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
      ? error.code : 'ACTION_PREPARATION_FAILED';
    return { ok: false, code };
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
  const approvalInput = {
    approvalId,
    actorId,
    taskId,
    actionId: binding.actionId,
    targetRef: binding.targetRef,
    payloadHash,
    previewHash,
    stateVersion: stored.previewVersion,
    expiresAt
  };
  let approval;
  if (typeof approvalStore.get === 'function') {
    let existing;
    try { existing = await approvalStore.get(actorId, approvalId); }
    catch (_) { return { ok: false, code: 'APPROVAL_PERSISTENCE_FAILED', execution: prepared }; }
    if (existing) {
      const sameBinding = existing.actorId === actorId &&
        existing.taskId === taskId &&
        existing.actionId === binding.actionId &&
        existing.targetRef === binding.targetRef &&
        existing.payloadHash === payloadHash &&
        existing.previewHash === previewHash &&
        existing.stateVersion === stored.previewVersion &&
        existing.expiresAt === expiresAt &&
        existing.status === 'PENDING';
      if (!sameBinding) return { ok: false, code: 'APPROVAL_ALREADY_EXISTS', execution: prepared };
      approval = { ok: true, approval: existing };
    } else {
      approval = await createApproval(approvalStore, approvalInput, now);
    }
  } else {
    approval = await createApproval(approvalStore, approvalInput, now);
  }
  if (!approval.ok) return { ok: false, code: approval.code, execution: prepared };

  return {
    ok: true,
    execution: prepared,
    approval: {
      approvalId,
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
  now = Date.now()
}) {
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
  const consumed = await consumeApproval(approvalStore, {
    approvalId,
    actorId,
    taskId,
    actionId: binding.actionId,
    targetRef: binding.targetRef,
    payloadHash,
    previewHash,
    stateVersion: item.previewVersion
  }, now);
  if (!consumed.ok) return consumed;

  // Approval consumption and provider execution are separate awaits. Recheck
  // ownership after consuming the one-shot approval, immediately before the
  // provider side effect. If the lease was lost in between, do not execute.
  if (!(await senderOwnershipIsValid(assertWriteOwnership))) {
    return { ok: false, code: 'SENDER_OWNERSHIP_LOST', retryAllowed: false };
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
      outcome: result?.state === 'SUCCEEDED' && result.evidence?.status === 'REQUEST_CREATED'
        ? 'PAYMENT_REQUEST_CREATED'
        : result?.state === 'SUCCEEDED' && result.evidence?.status === 'PAYMENT_LINK_CREATED'
          ? 'PAYMENT_LINK_CREATED'
          : result?.state === 'SUCCEEDED' ? 'VERIFIED_SUCCESS' :
        result?.state === 'UNKNOWN' ? 'UNCERTAIN_REQUIRES_RECONCILIATION' :
        result?.state === 'FAILED' ? 'FAILED' : 'NOT_VERIFIED',
      completionEvidence: result?.state === 'SUCCEEDED' &&
        !['REQUEST_CREATED', 'PAYMENT_LINK_CREATED'].includes(result.evidence?.status) &&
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
