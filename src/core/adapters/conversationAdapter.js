/**
 * Core 2.0 conversation adapter.
 * Handles greetings and explicit, actor-authorized resumption of one saved Core journey.
 * It never chooses between multiple saved journeys or restores legacy session state.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { resumeJourney } from '../journeys/journeyManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const GREETING = 'Hello! I’m mrAI. What would you like help with today? You can ask in your own words, and I’ll work out the next step.';

export function createConversationAdapter({ taskStore, journeyStore } = {}) {
  if (!taskStore) throw new TypeError('Task store is required');

  async function loadTask(actorId, taskId) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.actorId !== actorId || found.task.taskId !== taskId ||
        found.task.capabilityId !== 'conversation' ||
        !['SMALL_TALK_GREETING', 'RESUME_SAVED_TASK'].includes(found.task.intent)) {
      return fail('INVALID_CONVERSATION_TASK');
    }
    return found;
  }

  async function prepareTask(actorId, task, response, now) {
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: task.version,
      nextStatus: 'PREPARED', patch: { preparedActionRef: response }
    }, now);
    if (!saved.ok) return fail('CONVERSATION_RESPONSE_STATE_SYNC_PENDING', { reason: saved.code });
    return { ok: true, outcome: response.kind, task: saved.task, response: saved.task.preparedActionRef };
  }

  async function start({ actorId, task, now = Date.now() } = {}) {
    if (!actorId || task?.actorId !== actorId || task?.capabilityId !== 'conversation' || !task?.taskId) {
      return fail('INVALID_CONVERSATION_TASK');
    }
    const found = await loadTask(actorId, task.taskId);
    if (!found.ok) return found;
    const durable = found.task;
    if (durable.intent === 'SMALL_TALK_GREETING') {
      if (durable.status === 'PREPARED' && durable.preparedActionRef?.kind === 'CORE_GREETING_RESPONSE') {
        return { ok: true, outcome: 'CORE_GREETING_PREPARED', task: durable, response: durable.preparedActionRef, replay: true };
      }
      if (durable.status !== 'PLANNED') return fail('CONVERSATION_TASK_NOT_STARTABLE');
      return prepareTask(actorId, durable, {
        kind: 'CORE_GREETING_RESPONSE', text: GREETING, readOnly: true, preparedAt: now
      }, now);
    }

    if (durable.status === 'PREPARED' && durable.preparedActionRef?.kind === 'CORE_SAVED_JOURNEY_RESUME') {
      return { ok: true, outcome: 'CORE_SAVED_JOURNEY_RESUMED', task: durable, response: durable.preparedActionRef, replay: true };
    }
    if (durable.status !== 'PLANNED') return fail('CONVERSATION_TASK_NOT_STARTABLE');
    if (!journeyStore || typeof journeyStore.listByActor !== 'function') return fail('SAVED_JOURNEY_STORE_UNAVAILABLE');

    let journeys;
    try { journeys = await journeyStore.listByActor(actorId); }
    catch (_) { return fail('SAVED_JOURNEY_LOOKUP_PENDING', { retrySafe: true }); }
    const active = journeys.filter((item) => item.status === 'ACTIVE');
    if (active.length === 1 && active[0].lastResumedByTaskId === durable.taskId) {
      return prepareTask(actorId, durable, {
        kind: 'CORE_SAVED_JOURNEY_RESUME', journeyId: active[0].journeyId,
        capability: active[0].capability, questionId: active[0].currentQuestion?.questionId || null,
        question: active[0].currentQuestion?.text || null, resumedAt: now
      }, now);
    }
    if (active.length) return fail('ACTIVE_JOURNEY_ALREADY_RUNNING', { journeyId: active[0].journeyId });
    const parked = journeys.filter((item) => item.status === 'PARKED');
    if (!parked.length) return fail('NO_SAVED_JOURNEY_TO_RESUME');
    if (parked.length !== 1) return fail('MULTIPLE_SAVED_JOURNEYS_REQUIRE_SELECTION', {
      choices: parked.map((item) => ({ journeyId: item.journeyId, capability: item.capability,
        question: item.currentQuestion?.text || null }))
    });

    const saved = parked[0];
    const resumed = await resumeJourney(journeyStore, {
      actorId, journeyId: saved.journeyId, resumingTaskId: durable.taskId, actorInitiated: true
    }, now);
    if (!resumed.ok) return fail('SAVED_JOURNEY_RESUME_PENDING', { reason: resumed.code, retrySafe: true });
    const journey = resumed.journey;
    return prepareTask(actorId, durable, {
      kind: 'CORE_SAVED_JOURNEY_RESUME', journeyId: journey.journeyId,
      capability: journey.capability, questionId: journey.currentQuestion?.questionId || null,
      question: journey.currentQuestion?.text || null, resumedAt: now
    }, now);
  }

  return Object.freeze({
    capabilityId: 'conversation',
    supportedIntents: Object.freeze(['SMALL_TALK_GREETING', 'RESUME_SAVED_TASK']),
    start,
    async advance() { return fail('CONVERSATION_TASK_HAS_NO_ANSWER_STEP'); },
    async reconcile({ actorId, taskId } = {}) {
      const found = await loadTask(actorId, taskId);
      if (!found.ok) return found;
      const kind = found.task.preparedActionRef?.kind;
      if (found.task.status !== 'PREPARED' || !['CORE_GREETING_RESPONSE', 'CORE_SAVED_JOURNEY_RESUME'].includes(kind)) {
        return fail('CONVERSATION_RESPONSE_RECONCILIATION_UNAVAILABLE');
      }
      return { ok: true,
        outcome: kind === 'CORE_GREETING_RESPONSE' ? 'CORE_GREETING_PREPARED' : 'CORE_SAVED_JOURNEY_RESUMED',
        task: found.task, response: found.task.preparedActionRef, replay: true };
    }
  });
}
