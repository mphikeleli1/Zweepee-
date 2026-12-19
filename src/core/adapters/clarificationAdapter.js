/**
 * Core 2.0 clarification adapter.
 *
 * OTHER is a validated classification that has no specific capability yet.
 * This adapter asks the user to restate the desired outcome; the next inbound
 * message is interpreted afresh by Core. It does not infer a destination,
 * preserve raw message text in the prompt, or call a legacy router.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const PROMPT = 'I haven’t identified the task you want help with yet. What would you like to achieve? Please describe it in your own words. You can change topics at any time.';

export function createClarificationAdapter({ taskStore } = {}) {
  if (!taskStore) throw new TypeError('Task store is required');

  async function loadTask(actorId, taskId) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.actorId !== actorId || found.task.taskId !== taskId ||
        found.task.capabilityId !== 'clarification' || found.task.intent !== 'OTHER') {
      return fail('INVALID_CLARIFICATION_TASK');
    }
    return found;
  }

  async function start({ actorId, task, now = Date.now() } = {}) {
    if (!actorId || task?.actorId !== actorId ||
        task?.capabilityId !== 'clarification' || task?.intent !== 'OTHER' ||
        typeof task?.taskId !== 'string' || !task.taskId) {
      return fail('INVALID_CLARIFICATION_TASK');
    }
    const found = await loadTask(actorId, task.taskId);
    if (!found.ok) return found;
    const durable = found.task;
    if (durable.status === 'PREPARED' &&
        durable.preparedActionRef?.kind === 'CORE_CLARIFICATION_PROMPT') {
      return { ok: true, outcome: 'CORE_CLARIFICATION_PREPARED',
        task: durable, response: durable.preparedActionRef, replay: true };
    }
    if (durable.status !== 'PLANNED') return fail('CLARIFICATION_TASK_NOT_STARTABLE');

    const response = {
      kind: 'CORE_CLARIFICATION_PROMPT',
      text: PROMPT,
      readOnly: true,
      nextMessageRequiresFreshInterpretation: true,
      preparedAt: now
    };
    const saved = await transitionTask(taskStore, {
      actorId, taskId: durable.taskId, expectedVersion: durable.version,
      nextStatus: 'PREPARED', patch: { preparedActionRef: response }
    }, now);
    if (!saved.ok) return fail('CLARIFICATION_RESPONSE_STATE_SYNC_PENDING', {
      reason: saved.code, retrySafe: true
    });
    return { ok: true, outcome: 'CORE_CLARIFICATION_PREPARED',
      task: saved.task, response: saved.task.preparedActionRef };
  }

  return Object.freeze({
    capabilityId: 'clarification',
    supportedIntents: Object.freeze(['OTHER']),
    start,
    async advance() { return fail('CLARIFICATION_TASK_HAS_NO_ANSWER_STEP'); },
    async reconcile({ actorId, taskId } = {}) {
      const found = await loadTask(actorId, taskId);
      if (!found.ok) return found;
      if (found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'CORE_CLARIFICATION_PROMPT') {
        return fail('CLARIFICATION_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'CORE_CLARIFICATION_PREPARED',
        task: found.task, response: found.task.preparedActionRef, replay: true };
    }
  });
}
