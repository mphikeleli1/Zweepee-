/**
 * Core 2.0 trades intake adapter.
 *
 * Creates an actor-owned, durable request for a trades service. It does not
 * invent providers, claim availability, quote prices, contact anyone, or book
 * work. Voice transcripts arrive through the shared interpretation gate.
 */
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.trades-intake.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const readEntity = (task, names) => {
  const found = Array.isArray(task?.entities)
    ? task.entities.find((item) => names.includes(String(item?.type || '').toLowerCase()))
    : null;
  return typeof found?.value === 'string' ? found.value.trim().slice(0, 240) : '';
};
const clean = (value, max = 240) => typeof value === 'string' ? value.trim().slice(0, max) : '';

const QUESTION_ORDER = Object.freeze([
  { key: 'service', text: 'What work do you need done? Please describe the problem or job.', maxLength: 600 },
  { key: 'trade', text: 'Which trade is needed, if you know? For example plumber, electrician, builder, solar technician or handyman. You can say “not sure”.', maxLength: 120 },
  { key: 'location', text: 'Which suburb or town is the job in? You can share the street address later with the selected tradesperson.', maxLength: 240 },
  { key: 'urgency', text: 'How urgent is it: emergency, today, this week, or flexible?', maxLength: 80 }
]);

const questionFor = (index) => {
  const item = QUESTION_ORDER[index];
  return item ? {
    questionId: 'trades-intake:' + item.key,
    text: item.text,
    answerContract: { type: 'free_text', maxLength: item.maxLength }
  } : null;
};

export function resolveTradesIntakeAnswerSchema(journey) {
  if (journey?.capability !== 'commerce.trades' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const maxLength = journey.currentQuestion.answerContract?.maxLength || 600;
  return {
    contract: journey.currentQuestion.answerContract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 &&
        answer.trim().length <= maxLength;
    }
  };
}

export function createTradesTaskAdapter({ taskStore, journeyStore } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');

  async function syncTaskQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('TRADES_TASK_STATE_CONFLICT');
    }
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, data, now) {
    const service = clean(data.service);
    const trade = clean(data.trade, 120);
    const location = clean(data.location);
    const urgency = clean(data.urgency, 80);
    if (!service || !location || !urgency) return fail('TRADES_INTAKE_REQUIRED_FIELDS_MISSING');
    const brief = {
      kind: 'TRADES_SERVICE_REQUEST',
      requestId: 'trades-' + task.taskId,
      customerActorId: actorId,
      service,
      trade: trade && !/^not sure$/i.test(trade) ? trade : null,
      location,
      urgency,
      budget: clean(data.budget, 80) || null,
      photosOrDocuments: [],
      source: data.inputModality === 'VOICE_TRANSCRIPT' ? 'VOICE_TRANSCRIPT_THROUGH_SHARED_AI_GATE' : 'WHATSAPP_TEXT',
      status: 'READY_FOR_PROVIDER_DISCOVERY',
      providerDiscoveryStatus: 'NOT_CONNECTED',
      providerAvailabilityStatus: 'NOT_CHECKED',
      quoteStatus: 'NOT_REQUESTED',
      bookingStatus: 'NOT_BOOKED',
      customerContactedProvider: false,
      externalActionsPerformed: false
    };
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') {
      return { ok: true, outcome: 'TRADES_REQUEST_ALREADY_PREPARED', task: found.task, replay: true };
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef: brief,
        confirmedInputs: Object.entries({ service, trade, location, urgency, budget: brief.budget })
          .filter(([, value]) => value != null && value !== '')
          .map(([key, value]) => ({ key, value }))
      }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'TRADES_REQUEST_PREPARED', task: saved.task, request: brief,
          message: 'I have prepared your job request. I have not contacted or booked a tradesperson.' }
      : fail('TRADES_REQUEST_PERSISTENCE_PENDING', { retrySafe: true, reason: saved.code });
  }

  return Object.freeze({
    capabilityId: 'commerce.trades',
    supportedIntents: Object.freeze(['TRADES_HIRE']),

    async start({ actorId, task, professionalWorkContext = null, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId ||
          task.capabilityId !== this.capabilityId || !this.supportedIntents.includes(task.intent)) {
        return fail('INVALID_TRADES_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'TRADES_REQUEST_ALREADY_PREPARED', task: found.task, replay: true };
      }
      const existing = await getJourney(journeyStore, actorId, 'trades-intake-' + task.taskId);
      if (existing.ok) {
        const journey = existing.journey;
        if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
            journey.data?.adapter !== ADAPTER) return fail('TRADES_JOURNEY_IDENTITY_CONFLICT');
        if (journey.status !== 'ACTIVE') return fail('TRADES_JOURNEY_NOT_ACTIVE');
        const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_INTAKE_RESUMED', task: synced.task, journey, replay: true }
          : fail('TRADES_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }

      const inputModality = professionalWorkContext?.inputModality === 'VOICE_TRANSCRIPT'
        ? 'VOICE_TRANSCRIPT' : 'TEXT';
      const data = {
        adapter: ADAPTER,
        inputModality,
        service: readEntity(task, ['service', 'problem', 'job_description']),
        trade: readEntity(task, ['trade']),
        location: readEntity(task, ['location', 'suburb', 'town']),
        urgency: readEntity(task, ['urgency']),
        budget: readEntity(task, ['budget'])
      };
      let index = QUESTION_ORDER.findIndex((item) => !clean(data[item.key]));
      if (index < 0) {
        const prepared = await prepare(actorId, task, data, now);
        return prepared;
      }
      const currentQuestion = questionFor(index);
      const created = await createJourney(journeyStore, {
        actorId, journeyId: 'trades-intake-' + task.taskId, taskId: task.taskId,
        capability: this.capabilityId, currentQuestion,
        data: { ...data, adapter: ADAPTER, stepIndex: index }
      }, now);
      if (!created.ok) return created;
      const synced = await syncTaskQuestion(actorId, task.taskId, currentQuestion, now);
      return synced.ok
        ? { ok: true, outcome: 'TRADES_INTAKE_INFORMATION_REQUIRED',
            task: synced.task, journey: created.journey }
        : fail('TRADES_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') {
        return fail('TRADES_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveTradesIntakeAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('TRADES_ANSWER_REJECTED');
      const item = QUESTION_ORDER[journey.data.stepIndex];
      if (!item || journey.currentQuestion.questionId !== 'trades-intake:' + item.key) {
        return fail('TRADES_QUESTION_STATE_MISMATCH');
      }
      const data = { ...journey.data, [item.key]: clean(answer, item.maxLength) };
      const nextIndex = QUESTION_ORDER.findIndex((entry, index) => index > journey.data.stepIndex && !clean(data[entry.key]));
      const nextQuestion = nextIndex >= 0 ? questionFor(nextIndex) : null;
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: clean(answer, item.maxLength),
        inboundEventId, validateAnswer: schema.validate,
        nextQuestion, nextData: { ...data, stepIndex: nextIndex >= 0 ? nextIndex : QUESTION_ORDER.length }
      }, now);
      if (!advanced.ok) return advanced;
      if (nextQuestion) {
        const synced = await syncTaskQuestion(actorId, journey.taskId, nextQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_INTAKE_INFORMATION_REQUIRED',
              task: synced.task, journey: advanced.journey }
          : fail('TRADES_TASK_SYNC_PENDING', { retrySafe: true, reason: synced.code });
      }
      const prepared = await prepare(actorId, taskResult.task, data, now);
      return prepared.ok ? { ...prepared, journey: advanced.journey } : prepared;
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      if (!actorId || !journeyId) return fail('TRADES_RECONCILIATION_IDENTITY_REQUIRED');
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) {
        return fail('TRADES_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      if (journey.status === 'ACTIVE') {
        const synced = await syncTaskQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRADES_TASK_STATE_RECONCILED', task: synced.task }
          : fail('TRADES_RECONCILIATION_PENDING', { retrySafe: true, reason: synced.code });
      }
      if (journey.status === 'COMPLETED' && taskResult.task.status === 'PREPARED') {
        return { ok: true, outcome: 'TRADES_REQUEST_ALREADY_PREPARED', task: taskResult.task, replay: true };
      }
      return fail('TRADES_RECONCILIATION_EVIDENCE_UNAVAILABLE');
    }
  });
}
