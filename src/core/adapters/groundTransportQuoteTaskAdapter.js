/**
 * Core 2.0 ground-transport quote adapter.
 * Uses the authenticated courier quote boundary only; never books or pays.
 */
import { TransportAggregator } from '../../transport/aggregator.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.ground-transport-quote.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const read = (task, names, max = 180) => {
  const item = (task?.entities || []).find((entity) => names.includes(entity?.type));
  return typeof item?.value === 'string' ? item.value.trim().slice(0, max) : '';
};
const question = (field) => ({
  questionId: field === 'pickup' ? 'transport-pickup-location' : 'transport-dropoff-location',
  text: field === 'pickup'
    ? 'Where should the driver collect from? Please give the suburb, town or address.'
    : 'Where must the driver deliver to? Please give the suburb, town or address.',
  answerContract: { type: 'free_text', maxLength: 180 }
});

export function resolveGroundTransportAnswerSchema(journey) {
  if (journey?.capability !== 'transport.ground' || journey.data?.adapter !== ADAPTER ||
      !['pickup', 'dropoff'].includes(journey.data?.awaiting)) return null;
  return Object.freeze({
    contract: journey.currentQuestion?.answerContract,
    validate(answer) { return typeof answer === 'string' && answer.trim().length > 0 && answer.trim().length <= 180; }
  });
}

export function createGroundTransportQuoteTaskAdapter({ taskStore, journeyStore, env = {}, fetchImpl } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');
  const courier = new TransportAggregator({ env, ...(fetchImpl ? { fetchImpl } : {}) });

  async function ask({ actorId, task, pickup, dropoff, now }) {
    const awaiting = pickup ? 'dropoff' : 'pickup';
    const journeyId = 'ground-transport-' + task.taskId;
    const currentQuestion = question(awaiting);
    let created = await createJourney(journeyStore, {
      actorId, journeyId, taskId: task.taskId, capability: 'transport.ground',
      currentQuestion, data: { adapter: ADAPTER, pickup, dropoff, awaiting }
    }, now);
    if (!created.ok && created.code === 'JOURNEY_ALREADY_EXISTS') {
      created = await getJourney(journeyStore, actorId, journeyId);
    }
    if (!created.ok) return created;
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT') return { ok: true, task: found.task, journey: created.journey, replay: true };
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: currentQuestion }
    }, now);
    return saved.ok ? { ok: true, task: saved.task, journey: created.journey } :
      fail('GROUND_TRANSPORT_QUESTION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  async function prepareQuote({ actorId, task, pickup, dropoff, now }) {
    const quote = await courier.getQuotes({ pickupLocation: pickup, dropoffLocation: dropoff });
    if (!quote?.cheapestQuote) return fail(quote?.errorCode || 'LIVE_COURIER_QUOTE_UNAVAILABLE', {
      retrySafe: ['COURIER_PROVIDER_UNAVAILABLE'].includes(quote?.errorCode)
    });
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') return { ok: true, outcome: 'GROUND_TRANSPORT_QUOTE_ALREADY_PREPARED', task: found.task, replay: true };
    const prepared = {
      kind: 'LIVE_COURIER_QUOTE',
      pickupLocation: pickup,
      dropoffLocation: dropoff,
      currency: 'ZAR',
      requiredVehicleClass: quote.requiredVehicleClass,
      quotes: quote.allQuotes,
      selectedQuote: quote.cheapestQuote,
      quotedAt: now,
      bookingStatus: 'NOT_BOOKED'
    };
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED', patch: { preparedActionRef: prepared }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'LIVE_GROUND_TRANSPORT_QUOTE_PREPARED', task: saved.task, quote: prepared, bookingEnabled: false }
      : fail('GROUND_TRANSPORT_QUOTE_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'transport.ground',
    supportedIntents: Object.freeze(['MOVING_TRANSPORT']),
    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId || task.capabilityId !== this.capabilityId ||
          !this.supportedIntents.includes(task.intent)) return fail('INVALID_GROUND_TRANSPORT_TASK');
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') return { ok: true, outcome: 'GROUND_TRANSPORT_QUOTE_ALREADY_PREPARED', task: found.task, replay: true };
      if (found.task.status === 'WAITING_FOR_USER_INPUT') {
        const resumed = await getJourney(journeyStore, actorId, 'ground-transport-' + task.taskId);
        return resumed.ok ? { ok: true, outcome: 'GROUND_TRANSPORT_CLARIFICATION_RESUMED', task: found.task, journey: resumed.journey, replay: true } : fail('GROUND_TRANSPORT_RECOVERY_PENDING', { retrySafe: true });
      }
      if (found.task.status !== 'PLANNED') return fail('GROUND_TRANSPORT_TASK_NOT_STARTABLE');
      const pickup = read(task, ['pickup_location', 'pickup', 'origin', 'collection_location']);
      const dropoff = read(task, ['dropoff_location', 'dropoff', 'destination', 'delivery_location']);
      if (!pickup || !dropoff) return ask({ actorId, task, pickup, dropoff, now });
      return prepareQuote({ actorId, task, pickup, dropoff, now });
    },
    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      const schema = resolveGroundTransportAnswerSchema(journey);
      if (!schema || !schema.validate(answer) || journey.status !== 'ACTIVE') return fail('GROUND_TRANSPORT_ANSWER_REJECTED');
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const data = { ...journey.data, [journey.data.awaiting]: answer.trim() };
      if (!data.pickup || !data.dropoff) {
        const next = data.pickup ? 'dropoff' : 'pickup';
        const nextQuestion = question(next);
        const moved = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: answer.trim(),
          inboundEventId, validateAnswer: schema.validate, nextQuestion,
          nextData: { ...data, awaiting: next }
        }, now);
        if (!moved.ok) return moved;
        const latest = await getTask(taskStore, actorId, journey.taskId);
        if (!latest.ok) return latest;
        const saved = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: latest.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: nextQuestion }
        }, now);
        return saved.ok ? { ok: true, outcome: 'GROUND_TRANSPORT_CLARIFICATION_REQUIRED', journey: moved.journey, task: saved.task } : fail('GROUND_TRANSPORT_QUESTION_STATE_SYNC_PENDING', { retrySafe: true });
      }
      const completed = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: answer.trim(),
        inboundEventId, validateAnswer: schema.validate, nextQuestion: null,
        nextData: { ...data, awaiting: null }
      }, now);
      if (!completed.ok) return completed;
      return prepareQuote({ actorId, task: taskResult.task, pickup: data.pickup, dropoff: data.dropoff, now });
    },
    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== 'transport.ground' || journey.data?.adapter !== ADAPTER) return fail('GROUND_TRANSPORT_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      if (journey.status === 'ACTIVE' && journey.currentQuestion) {
        if (taskResult.task.status === 'WAITING_FOR_USER_INPUT' && JSON.stringify(taskResult.task.pendingQuestion) === JSON.stringify(journey.currentQuestion)) return { ok: true, outcome: 'GROUND_TRANSPORT_TASK_STATE_ALREADY_SYNCED', task: taskResult.task, replay: true };
        if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(taskResult.task.status)) return fail('GROUND_TRANSPORT_TASK_STATE_CONFLICT');
        const saved = await transitionTask(taskStore, { actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version, nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: journey.currentQuestion } }, now);
        return saved.ok ? { ok: true, outcome: 'GROUND_TRANSPORT_TASK_STATE_RECONCILED', task: saved.task } : fail('GROUND_TRANSPORT_RECONCILIATION_PENDING', { retrySafe: true });
      }
      return fail('GROUND_TRANSPORT_RECONCILIATION_EVIDENCE_UNAVAILABLE');
    }
  });
}
