const TRANSITIONS = Object.freeze({
  NEEDS_CLARIFICATION: ['READY', 'CANCELLED'],
  READY: ['PREPARED', 'NEEDS_CLARIFICATION', 'CANCELLED'],
  PREPARED: ['AWAITING_APPROVAL', 'CANCELLED'],
  AWAITING_APPROVAL: ['EXECUTING', 'CANCELLED'],
  EXECUTING: ['COMPLETED', 'FAILED', 'UNCERTAIN'],
  UNCERTAIN: ['COMPLETED', 'FAILED'],
  COMPLETED: [],
  FAILED: [],
  CANCELLED: []
});

const isText = (value) => typeof value === 'string' && value.trim().length > 0;

export function createTask({ taskId, actorId, intent, interpretation, now }) {
  if (![taskId, actorId, intent].every(isText) ||
      !interpretation || !Number.isSafeInteger(now)) {
    return { ok: false, code: 'TASK_INPUT_INVALID' };
  }
  const status = interpretation.missing.length || interpretation.clarification
    ? 'NEEDS_CLARIFICATION' : 'READY';
  return {
    ok: true,
    task: {
      taskId, actorId, intent, status, version: 1,
      interpretation, createdAt: now, updatedAt: now,
      pendingQuestion: interpretation.clarification
    }
  };
}

export function transitionTask(task, { actorId, expectedVersion, nextStatus, patch = {}, now }) {
  if (!task || actorId !== task.actorId) return { ok: false, code: 'TASK_NOT_FOUND' };
  if (task.version !== expectedVersion) return { ok: false, code: 'TASK_VERSION_CONFLICT' };
  if (!Number.isSafeInteger(now) || !Object.hasOwn(TRANSITIONS, task.status) ||
      !TRANSITIONS[task.status].includes(nextStatus)) {
    return { ok: false, code: 'TASK_TRANSITION_NOT_ALLOWED' };
  }
  if (task.status === 'UNCERTAIN' && nextStatus !== 'COMPLETED' && nextStatus !== 'FAILED') {
    return { ok: false, code: 'UNCERTAIN_TASK_REQUIRES_RECONCILIATION' };
  }
  if (nextStatus === 'COMPLETED' &&
      (!patch.completionEvidence || patch.completionEvidence.verified !== true)) {
    return { ok: false, code: 'VERIFIED_COMPLETION_EVIDENCE_REQUIRED' };
  }
  return {
    ok: true,
    task: { ...task, ...patch, status: nextStatus, version: task.version + 1, updatedAt: now }
  };
}

export const TASK_TRANSITIONS = TRANSITIONS;
