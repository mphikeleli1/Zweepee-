/**
 * Durable actor-owned task lifecycle for validated Core 2.0 plans.
 * All transitions use optimistic version checks and an explicit state graph.
 */
import { isValidatedPlan } from '../planning/planner.js';
import { isVerifiedCompletionEvidence } from '../execution/completionEvidence.js';

const TRANSITIONS = Object.freeze({
  PLANNED: ['NEEDS_CLARIFICATION', 'WAITING_FOR_USER_INPUT', 'PREPARED', 'CANCELLED'],
  NEEDS_CLARIFICATION: ['WAITING_FOR_USER_INPUT', 'CANCELLED'],
  WAITING_FOR_USER_INPUT: ['WAITING_FOR_USER_INPUT', 'PREPARED', 'CANCELLED'],
  PREPARED: ['AWAITING_APPROVAL', 'CANCELLED'],
  AWAITING_APPROVAL: ['EXECUTING', 'CANCELLED'],
  EXECUTING: ['COMPLETED', 'FAILED', 'UNCERTAIN'],
  UNCERTAIN: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: []
});

const PATCH_FIELDS = new Set([
  'pendingQuestion', 'confirmedInputs', 'preparedActionRef', 'approvalId',
  'executionId', 'providerReceipt', 'completionEvidence', 'failureCode',
  'clarification', 'reconciliationRef'
]);
const fail = (code) => ({ ok: false, code });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

export async function createTaskBatch(store, plan, actorId, now = Date.now(), options = {}) {
  if (!store || typeof store.createBatch !== 'function') return fail('TASK_STORE_UNAVAILABLE');
  if (!isValidatedPlan(plan) || plan.ok !== true) return fail('UNVALIDATED_PLAN');
  if (typeof actorId !== 'string' || !actorId.trim()) return fail('INVALID_TASK_ACTOR');
  if (!Array.isArray(plan.tasks) || plan.tasks.length === 0) return { ok: true, tasks: [] };

  const seen = new Set();
  const records = [];
  for (const task of plan.tasks) {
    if (!task || typeof task.taskId !== 'string' || !task.taskId.trim() ||
        seen.has(task.taskId) || typeof task.capabilityId !== 'string' ||
        typeof task.intent !== 'string' || !Number.isInteger(task.order)) {
      return fail('INVALID_PLANNED_TASK');
    }
    seen.add(task.taskId);
    records.push({
      schemaVersion: 1,
      taskId: task.taskId,
      actorId,
      interpretationId: options.interpretationId || plan.interpretationId,
      inboundEventId: options.inboundEventId || null,
      inboundMessageHash: options.inboundMessageHash || null,
      interruptedJourneyId: options.interruptedJourneyId || null,
      interruptedJourneyVersion: Number.isSafeInteger(options.interruptedJourneyVersion) ? options.interruptedJourneyVersion : null,
      journeyDisposition: options.journeyDisposition || 'NONE',
      order: task.order,
      intent: task.intent,
      ...(task.workAction ? { workAction: task.workAction } : {}),
      ...(task.workTargetTaskId ? { workTargetTaskId: task.workTargetTaskId } : {}),
      ...(task.workProductDraft ? { workProductDraft: structuredClone(task.workProductDraft) } : {}),
      capabilityId: task.capabilityId,
      availability: task.availability,
      requiresApproval: task.requiresApproval,
      featureIds: [...task.featureIds],
      evidence: task.evidence.map((span) => ({ ...span })),
      entities: task.entities.map((entity) => ({ ...entity, evidence: { ...entity.evidence } })),
      missing: [...task.missing],
      status: 'PLANNED',
      version: 1,
      pendingQuestion: null,
      confirmedInputs: [],
      preparedActionRef: null,
      approvalId: null,
      executionId: null,
      providerReceipt: null,
      completionEvidence: null,
      failureCode: null,
      createdAt: now,
      updatedAt: now
    });
  }

  try {
    const inserted = await store.createBatch(records);
    return inserted ? { ok: true, tasks: records } : fail('TASK_BATCH_PERSISTENCE_FAILED');
  } catch (_) {
    return fail('TASK_BATCH_PERSISTENCE_FAILED');
  }
}

export async function getTask(store, actorId, taskId) {
  if (!store || typeof store.get !== 'function') return fail('TASK_STORE_UNAVAILABLE');
  try {
    const task = await store.get(actorId, taskId);
    return task ? { ok: true, task } : fail('TASK_NOT_FOUND');
  } catch (_) {
    return fail('TASK_PERSISTENCE_FAILED');
  }
}

/**
 * Versioned update for a prepared internal work record. This cannot change
 * the Core task execution state or authorize external actions.
 */
export async function updatePreparedTaskRecord(store, {
  actorId, taskId, expectedVersion, update
}, now = Date.now()) {
  if (typeof update !== 'function') return fail('PREPARED_TASK_UPDATE_FUNCTION_REQUIRED');
  const found = await getTask(store, actorId, taskId);
  if (!found.ok) return found;
  const current = found.task;
  if (current.version !== expectedVersion) return fail('TASK_VERSION_CONFLICT');
  if (current.status !== 'PREPARED' ||
      current.capabilityId !== 'productivity.work_assistant' ||
      current.intent !== 'WORK_ASSISTANT' ||
      current.preparedActionRef?.kind !== 'UNIVERSAL_PROFESSIONAL_WORK_RECORD' ||
      current.preparedActionRef.actorId !== actorId ||
      current.preparedActionRef.taskId !== taskId) {
    return fail('PREPARED_PROFESSIONAL_WORK_RECORD_REQUIRED');
  }
  let preparedActionRef;
  try {
    preparedActionRef = update(structuredClone(current.preparedActionRef));
  } catch (_) {
    return fail('PROFESSIONAL_WORK_UPDATE_INVALID');
  }
  if (!isRecord(preparedActionRef) ||
      preparedActionRef.kind !== current.preparedActionRef.kind ||
      preparedActionRef.actorId !== actorId || preparedActionRef.taskId !== taskId ||
      preparedActionRef.externalActionsPerformed !== false ||
      preparedActionRef.professionalApprovalGranted !== false ||
      preparedActionRef.professionalSignOffGranted !== false) {
    return fail('PROFESSIONAL_WORK_RECORD_INVARIANT_VIOLATION');
  }
  const next = { ...current, preparedActionRef, version: current.version + 1, updatedAt: now };
  try {
    const saved = await store.compareAndSwap(actorId, taskId, current.version, current.status, next);
    return saved ? { ok: true, task: next } : fail('TASK_VERSION_CONFLICT');
  } catch (_) {
    return fail('TASK_PERSISTENCE_FAILED');
  }
}

/**
 * CAS update for metadata on a prepared task without changing its lifecycle
 * state. Callers must pin the exact capability, intent and record kind.
 */
export async function updatePreparedTaskMetadata(store, {
  actorId, taskId, expectedVersion, expectedCapabilityId, expectedIntent,
  expectedKind, update
}, now = Date.now()) {
  if (typeof update !== 'function' ||
      ![actorId, taskId, expectedCapabilityId, expectedIntent, expectedKind].every((value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 512) ||
      !Number.isInteger(expectedVersion) || expectedVersion < 1) {
    return fail('PREPARED_TASK_METADATA_INPUT_INVALID');
  }
  const found = await getTask(store, actorId, taskId);
  if (!found.ok) return found;
  const current = found.task;
  if (current.version !== expectedVersion) return fail('TASK_VERSION_CONFLICT');
  if (current.status !== 'PREPARED' || current.actorId !== actorId ||
      current.capabilityId !== expectedCapabilityId || current.intent !== expectedIntent ||
      current.preparedActionRef?.kind !== expectedKind ||
      current.preparedActionRef?.sourceTaskId !== taskId) {
    return fail('PREPARED_TASK_METADATA_SCOPE_MISMATCH');
  }
  let preparedActionRef;
  try { preparedActionRef = update(structuredClone(current.preparedActionRef)); }
  catch (_) { return fail('PREPARED_TASK_METADATA_UPDATE_INVALID'); }
  if (!isRecord(preparedActionRef) || preparedActionRef.kind !== expectedKind ||
      preparedActionRef.sourceTaskId !== taskId) {
    return fail('PREPARED_TASK_METADATA_INVARIANT_VIOLATION');
  }
  const next = { ...current, preparedActionRef, version: current.version + 1, updatedAt: now };
  try {
    const saved = await store.compareAndSwap(actorId, taskId, current.version, current.status, next);
    return saved ? { ok: true, task: next } : fail('TASK_VERSION_CONFLICT');
  } catch (_) { return fail('TASK_PERSISTENCE_FAILED'); }
}

export async function transitionTask(store, {
  actorId,
  taskId,
  expectedVersion,
  nextStatus,
  patch = {},
  source = 'USER_OR_SYSTEM'
}, now = Date.now()) {
  const found = await getTask(store, actorId, taskId);
  if (!found.ok) return found;
  const current = found.task;
  if (current.version !== expectedVersion) return fail('TASK_VERSION_CONFLICT');
  if (!Object.hasOwn(TRANSITIONS, current.status) || !TRANSITIONS[current.status].includes(nextStatus)) {
    return fail('TASK_TRANSITION_NOT_ALLOWED');
  }
  if (!isRecord(patch) || Object.keys(patch).some((key) => !PATCH_FIELDS.has(key))) {
    return fail('TASK_PATCH_NOT_ALLOWED');
  }
  if (current.status === 'UNCERTAIN' && source !== 'RECONCILIATION') {
    return fail('UNCERTAIN_TASK_REQUIRES_RECONCILIATION');
  }
  if (nextStatus === 'COMPLETED' &&
      !isVerifiedCompletionEvidence(patch.completionEvidence, taskId)) {
    return fail('VERIFIED_COMPLETION_EVIDENCE_REQUIRED');
  }
  if (nextStatus === 'WAITING_FOR_USER_INPUT' &&
      (!isRecord(patch.pendingQuestion) || typeof patch.pendingQuestion.questionId !== 'string' ||
       typeof patch.pendingQuestion.text !== 'string' || !isRecord(patch.pendingQuestion.answerContract))) {
    return fail('ONE_TYPED_PENDING_QUESTION_REQUIRED');
  }

  const next = {
    ...current,
    ...structuredClone(patch),
    status: nextStatus,
    version: current.version + 1,
    updatedAt: now
  };
  try {
    const saved = await store.compareAndSwap(actorId, taskId, current.version, current.status, next);
    return saved ? { ok: true, task: next } : fail('TASK_VERSION_CONFLICT');
  } catch (_) {
    return fail('TASK_PERSISTENCE_FAILED');
  }
}

export async function transitionTaskWithResponse(store, {
  actorId, taskId, expectedVersion, nextStatus, patch = {}, response, source = 'USER_OR_SYSTEM'
}, now = Date.now()) {
  if (!store || typeof store.get !== 'function' ||
      typeof store.compareAndSwapWithResponse !== 'function') return fail('ATOMIC_TASK_RESPONSE_STORE_UNAVAILABLE');
  const found = await getTask(store, actorId, taskId);
  if (!found.ok) return found;
  const current = found.task;
  if (current.version !== expectedVersion) return fail('TASK_VERSION_CONFLICT');
  if (!Object.hasOwn(TRANSITIONS, current.status) || !TRANSITIONS[current.status].includes(nextStatus)) {
    return fail('TASK_TRANSITION_NOT_ALLOWED');
  }
  if (!isRecord(patch) || Object.keys(patch).some((key) => !PATCH_FIELDS.has(key))) {
    return fail('TASK_PATCH_NOT_ALLOWED');
  }
  if (current.status === 'UNCERTAIN' && source !== 'RECONCILIATION') return fail('UNCERTAIN_TASK_REQUIRES_RECONCILIATION');
  if (nextStatus !== 'COMPLETED' ||
      !isVerifiedCompletionEvidence(patch.completionEvidence, taskId)) {
    return fail('VERIFIED_COMPLETION_EVIDENCE_REQUIRED');
  }
  const next = {
    ...current, ...structuredClone(patch),
    status: nextStatus, version: current.version + 1, updatedAt: now
  };
  try {
    const saved = await store.compareAndSwapWithResponse(
      actorId, taskId, current.version, current.status, next, response
    );
    return saved ? { ok: true, task: next } : fail('ATOMIC_TASK_RESPONSE_PERSISTENCE_FAILED');
  } catch (_) {
    return fail('ATOMIC_TASK_RESPONSE_PERSISTENCE_FAILED');
  }
}

export const TASK_TRANSITIONS = TRANSITIONS;
