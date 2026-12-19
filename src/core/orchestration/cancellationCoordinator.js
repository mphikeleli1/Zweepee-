/**
 * Actor-bound Core 2.0 task cancellation coordinator.
 *
 * Cancellation is deliberately limited to work that has not entered external
 * execution. A task and its linked journey live in separate durable stores,
 * so cancellation is ordered and retryable rather than falsely described as
 * an atomic cross-store transaction.
 */
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { cancelJourney, getJourney } from '../journeys/journeyManager.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const CANCELLABLE_TASK_STATES = new Set([
  'PLANNED',
  'NEEDS_CLARIFICATION',
  'WAITING_FOR_USER_INPUT',
  'PREPARED',
  'AWAITING_APPROVAL'
]);

/**
 * Cancel an actor-owned task and its unique task-owned journey, if present.
 *
 * EXECUTING and UNCERTAIN tasks are never reported as cancelled: an external
 * provider may already have acted and must be reconciled first.
 */
export async function cancelCoreTask({
  actorId,
  taskId,
  taskStore,
  journeyStore,
  now = Date.now()
} = {}) {
  if (typeof actorId !== 'string' || !actorId.trim() ||
      typeof taskId !== 'string' || !taskId.trim()) {
    return fail('TASK_CANCELLATION_IDENTITY_INVALID');
  }
  if (!taskStore || typeof taskStore.listByActor !== 'function' ||
      !journeyStore || typeof journeyStore.listByActor !== 'function') {
    return fail('TASK_CANCELLATION_STORES_UNAVAILABLE', { retrySafe: true });
  }

  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return found;
  let task = found.task;
  if (task.actorId !== actorId || task.taskId !== taskId) {
    return fail('TASK_CANCELLATION_OWNERSHIP_MISMATCH');
  }
  if (task.status === 'EXECUTING' || task.status === 'UNCERTAIN') {
    return fail('TASK_EXTERNAL_OUTCOME_REQUIRES_RECONCILIATION', {
      status: task.status,
      externalActionMayHaveStarted: true
    });
  }
  if (!CANCELLABLE_TASK_STATES.has(task.status) && task.status !== 'CANCELLED') {
    return fail('TASK_NOT_CANCELLABLE', { status: task.status });
  }

  let journeys;
  try {
    journeys = await journeyStore.listByActor(actorId);
  } catch (_) {
    return fail('TASK_CANCELLATION_JOURNEY_LOOKUP_PENDING', { retrySafe: true });
  }
  const linked = journeys.filter((journey) =>
    journey?.actorId === actorId && journey?.taskId === taskId
  );
  if (linked.length > 1) {
    return fail('TASK_JOURNEY_LINK_AMBIGUOUS', { retrySafe: false });
  }

  let journeyCancelled = false;
  if (linked.length === 1) {
    const journey = linked[0];
    const durableJourney = await getJourney(journeyStore, actorId, journey.journeyId);
    if (!durableJourney.ok) {
      return fail('TASK_CANCELLATION_JOURNEY_LOOKUP_PENDING', { retrySafe: true });
    }
    const current = durableJourney.journey;
    if (current.taskId !== taskId || current.actorId !== actorId) {
      return fail('TASK_JOURNEY_LINK_OWNERSHIP_MISMATCH');
    }
    if (current.status === 'ACTIVE' || current.status === 'PARKED') {
      const cancelled = await cancelJourney(journeyStore, {
        actorId,
        journeyId: current.journeyId,
        expectedVersion: current.version
      }, now);
      if (!cancelled.ok) {
        return fail('TASK_CANCELLATION_JOURNEY_PENDING', {
          reason: cancelled.code,
          retrySafe: true
        });
      }
      journeyCancelled = true;
    } else if (current.status === 'CANCELLED') {
      journeyCancelled = true;
    } else {
      return fail('TASK_JOURNEY_NOT_CANCELLABLE', {
        journeyStatus: current.status
      });
    }
  }

  if (task.status === 'CANCELLED') {
    return { ok: true, outcome: 'TASK_CANCELLED', task, journeyCancelled };
  }

  const saved = await transitionTask(taskStore, {
    actorId,
    taskId,
    expectedVersion: task.version,
    nextStatus: 'CANCELLED'
  }, now);
  if (!saved.ok) {
    return fail('TASK_CANCELLATION_TASK_PENDING', {
      reason: saved.code,
      journeyCancelled,
      retrySafe: true
    });
  }
  task = saved.task;
  return { ok: true, outcome: 'TASK_CANCELLED', task, journeyCancelled };
}
