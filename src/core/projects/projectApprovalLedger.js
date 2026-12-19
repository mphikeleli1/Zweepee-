/**
 * Single-use approval ledger binding for consequential project commands.
 *
 * Issuance creates a PENDING record only. The user's explicit, action-specific
 * confirmation is represented by the later consume operation at command apply.
 */
import { createApproval, consumeApproval } from '../policy/approvalManager.js';

const ACTIONS = Object.freeze({
  'project.schedule.baseline': 'SCHEDULE_BASELINE_SET',
  'project.budget.baseline': 'BUDGET_BASELINE_SET',
  'project.procurement.award': 'PROCUREMENT_AWARD_PROPOSE',
  'project.lifecycle.complete': 'PROJECT_COMPLETE'
});

function stableValue(value) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new TypeError('Non-finite project approval data');
    return value;
  }
  if (Array.isArray(value)) return value.map(stableValue);
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const result = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] === undefined) throw new TypeError('Undefined project approval data');
      result[key] = stableValue(value[key]);
    }
    return result;
  }
  throw new TypeError('Project approval data must be JSON-compatible');
}

async function hash(value) {
  const json = JSON.stringify(stableValue(value));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(json));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function bindingFor({ actorId, workspaceId, projectId, action, approvalRef, command, expectedProjectVersion }) {
  if (!ACTIONS[action] || command?.type !== ACTIONS[action] ||
      typeof actorId !== 'string' || !actorId.trim() ||
      typeof workspaceId !== 'string' || !workspaceId.trim() ||
      typeof projectId !== 'string' || !projectId.trim() ||
      typeof approvalRef !== 'string' || !approvalRef.trim() ||
      !Number.isInteger(expectedProjectVersion) || expectedProjectVersion < 1 ||
      command.expectedVersion !== expectedProjectVersion) return null;
  const commandApprovalRef = action === 'project.schedule.baseline' || action === 'project.budget.baseline'
    ? command?.baseline?.approvalRef
    : action === 'project.procurement.award' ? command?.award?.approvalRef : command?.approvalRef;
  if (commandApprovalRef !== approvalRef) return null;
  return {
    actorId,
    taskId: `project:${workspaceId}:${projectId}`,
    actionId: action,
    targetRef: JSON.stringify({ workspaceId, projectId }),
    payload: command,
    expectedProjectVersion
  };
}

/** Prepare the pending approval record before presenting the exact preview. */
export async function issueProjectApproval(store, input, now = Date.now()) {
  const binding = bindingFor(input || {});
  if (!binding) return { ok: false, code: 'PROJECT_APPROVAL_BINDING_INVALID' };
  let payloadHash;
  let previewHash;
  try {
    payloadHash = await hash(binding.payload);
    previewHash = await hash({
      action: binding.actionId,
      targetRef: binding.targetRef,
      expectedProjectVersion: binding.expectedProjectVersion,
      payloadHash
    });
  } catch (_) {
    return { ok: false, code: 'PROJECT_APPROVAL_HASH_FAILED' };
  }
  return createApproval(store, {
    approvalId: input.approvalRef,
    actorId: binding.actorId,
    taskId: binding.taskId,
    actionId: binding.actionId,
    targetRef: binding.targetRef,
    payloadHash,
    previewHash,
    stateVersion: binding.expectedProjectVersion,
    expiresAt: input.expiresAt
  }, now);
}

/** Atomically consume only the exact actor/project/action/version approval. */
export async function consumeProjectApproval(store, input, now = Date.now()) {
  const binding = bindingFor(input || {});
  if (!binding) return { ok: false, code: 'PROJECT_APPROVAL_BINDING_INVALID' };
  let payloadHash;
  let previewHash;
  try {
    payloadHash = await hash(binding.payload);
    previewHash = await hash({
      action: binding.actionId,
      targetRef: binding.targetRef,
      expectedProjectVersion: binding.expectedProjectVersion,
      payloadHash
    });
  } catch (_) {
    return { ok: false, code: 'PROJECT_APPROVAL_HASH_FAILED' };
  }
  return consumeApproval(store, {
    approvalId: input.approvalRef,
    actorId: binding.actorId,
    taskId: binding.taskId,
    actionId: binding.actionId,
    targetRef: binding.targetRef,
    payloadHash,
    previewHash,
    stateVersion: binding.expectedProjectVersion
  }, now);
}
