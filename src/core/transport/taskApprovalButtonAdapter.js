/**
 * Deterministic, actor-scoped WhatsApp approval button adapter.
 *
 * The button carries only an opaque approval reference. Task and execution
 * bindings are loaded from Core-owned records; no caller-supplied task ID or
 * execution metadata is trusted.
 */
const PREFIX = 'core:v1:approve:';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

function readApprovalId(buttonId) {
  if (typeof buttonId !== 'string' || !buttonId.startsWith(PREFIX)) return null;
  const id = buttonId.slice(PREFIX.length);
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(id)) return null;
  return id;
}

export function createTaskApprovalButtonAdapter({
  approvalStore, taskStore, executeTaskAction, recoverTaskAction,
  assertWriteOwnership = null
} = {}) {
  if (!approvalStore || typeof approvalStore.get !== 'function' ||
      !taskStore || typeof taskStore.get !== 'function' ||
      typeof executeTaskAction !== 'function' ||
      typeof recoverTaskAction !== 'function') {
    throw new TypeError('Task approval button adapter dependencies are required');
  }

  async function resolve({ actorId, buttonId } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim()) return fail('APPROVAL_ACTOR_REQUIRED');
    const approvalId = readApprovalId(buttonId);
    if (!approvalId) return fail('APPROVAL_BUTTON_REFERENCE_INVALID');
    if (assertWriteOwnership) {
      try { await assertWriteOwnership(); }
      catch (_) { return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true }); }
    }
    let approval;
    try { approval = await approvalStore.get(actorId, approvalId); }
    catch (_) { return fail('APPROVAL_LOOKUP_FAILED', { retrySafe: true }); }
    if (!approval || approval.actorId !== actorId || approval.approvalId !== approvalId) {
      return fail('APPROVAL_NOT_FOUND');
    }
    let task;
    try { task = await taskStore.get(actorId, approval.taskId); }
    catch (_) { return fail('TASK_LOOKUP_FAILED', { retrySafe: true }); }
    if (!task || task.actorId !== actorId || task.taskId !== approval.taskId ||
        task.approvalId !== approvalId || typeof task.executionId !== 'string' ||
        !task.executionId || task.preparedActionRef !== approval.actionId) {
      return fail('TASK_APPROVAL_BINDING_MISMATCH');
    }
    return { ok: true, approval, task };
  }

  function deliveryContext(envelope) {
    if (!envelope || !['GREEN_API', 'META_WEBHOOK'].includes(envelope.provider) ||
        typeof envelope.eventId !== 'string' || !/^\d{7,15}$/.test(envelope.authenticatedRecipientPhone || '')) return null;
    return {
      provider: envelope.provider,
      inboundEventId: envelope.eventId,
      recipient: envelope.authenticatedRecipientPhone
    };
  }

  async function reconcile(input = {}) {
    const context = deliveryContext(input.envelope);
    if (!context) return fail('AUTHENTICATED_RESPONSE_DELIVERY_CONTEXT_REQUIRED');
    const resolved = await resolve({ actorId: input.actorId, buttonId: input.envelope?.content?.buttonId });
    if (!resolved.ok) return resolved;
    const { approval, task } = resolved;
    if (task.status === 'COMPLETED') return { ok: true, outcome: 'APPROVAL_ALREADY_COMPLETED', taskId: task.taskId };
    if (task.status === 'FAILED' || task.status === 'CANCELLED') {
      return { ok: true, outcome: 'APPROVAL_NO_LONGER_ACTIONABLE', taskId: task.taskId };
    }
    if (task.status === 'EXECUTING' || task.status === 'UNCERTAIN') {
      const result = await recoverTaskAction({ actorId: input.actorId, taskId: task.taskId, now: input.now, deliveryContext: context });
      return result?.retrySafe ? { ...result, retrySafe: true } : result;
    }
    if (task.status === 'AWAITING_APPROVAL' && ['PENDING', 'CONSUMED'].includes(approval.status)) {
      const result = await executeTaskAction({
        actorId: input.actorId, taskId: task.taskId, approvalId: approval.approvalId, now: input.now,
        deliveryContext: deliveryContext(input.envelope)
      });
      return result?.retrySafe ? { ...result, retrySafe: true } : result;
    }
    return fail('APPROVAL_TASK_STATE_NOT_ACTIONABLE');
  }

  return Object.freeze({
    async handle({ envelope, actorId, now } = {}) {
      if (envelope?.content?.type !== 'BUTTON') return fail('APPROVAL_BUTTON_EVENT_REQUIRED');
      return reconcile({ envelope, actorId, now });
    },
    async reconcile({ envelope, actorId, now } = {}) {
      if (envelope?.content?.type !== 'BUTTON') return fail('APPROVAL_BUTTON_EVENT_REQUIRED');
      return reconcile({ envelope, actorId, now });
    }
  });
}
