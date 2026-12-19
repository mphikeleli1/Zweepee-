/**
 * Core 2.0 conversation adapter.
 * Handles the bounded, low-risk greeting intent. Saved-task resume remains
 * disabled here until the legacy session checkpoint is migrated into Core.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';

const fail = (code) => ({ ok: false, code });
const GREETING = 'Hello! I’m mrAI. What would you like help with today? You can ask in your own words, and I’ll work out the next step.';

export function createConversationAdapter({ taskStore } = {}) {
  if (!taskStore) throw new TypeError('Task store is required');

  async function start({ actorId, task, now = Date.now() } = {}) {
    if (!actorId || task?.actorId !== actorId || task?.capabilityId !== 'conversation' ||
        task?.intent !== 'SMALL_TALK_GREETING' || !task?.taskId) {
      return fail('INVALID_CONVERSATION_TASK');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.actorId !== actorId || found.task.taskId !== task.taskId ||
        found.task.capabilityId !== 'conversation' || found.task.intent !== 'SMALL_TALK_GREETING') {
      return fail('INVALID_CONVERSATION_TASK');
    }
    if (found.task.status === 'PREPARED') {
      if (found.task.preparedActionRef?.kind !== 'CORE_GREETING_RESPONSE') {
        return fail('CONVERSATION_RESPONSE_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'CORE_GREETING_PREPARED', task: found.task,
        response: found.task.preparedActionRef, replay: true };
    }
    if (found.task.status !== 'PLANNED') return fail('CONVERSATION_TASK_NOT_STARTABLE');
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: { preparedActionRef: {
        kind: 'CORE_GREETING_RESPONSE', text: GREETING, readOnly: true, preparedAt: now
      } }
    }, now);
    if (!saved.ok) return fail('CONVERSATION_RESPONSE_STATE_SYNC_PENDING');
    return { ok: true, outcome: 'CORE_GREETING_PREPARED',
      task: saved.task, response: saved.task.preparedActionRef };
  }

  return Object.freeze({
    capabilityId: 'conversation',
    supportedIntents: Object.freeze(['SMALL_TALK_GREETING']),
    start,
    async advance() { return fail('CONVERSATION_GREETING_HAS_NO_ANSWER_STEP'); },
    async reconcile({ actorId, taskId } = {}) {
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.status !== 'PREPARED' ||
          found.task.preparedActionRef?.kind !== 'CORE_GREETING_RESPONSE') {
        return fail('CONVERSATION_RESPONSE_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true, outcome: 'CORE_GREETING_PREPARED',
        task: found.task, response: found.task.preparedActionRef, replay: true };
    }
  });
}
