/**
 * Core 2.0 travel preparation adapter.
 * Collects flight or accommodation requirements but does not search live
 * inventory, reserve, purchase tickets, or claim a booking exists.
 */
import { getHeavyweightGuide } from '../../lib/heavyweightGuides.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.travel-preparation.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const read = (task, names, max = 160) => {
  const entity = (task?.entities || []).find((item) => names.includes(String(item?.type || '').toLowerCase()));
  return typeof entity?.value === 'string' ? entity.value.trim().slice(0, max) : '';
};
const MODES = Object.freeze({
  FLIGHT: 'FLIGHT',
  ACCOMMODATION: 'ACCOMMODATION'
});
const stepsFor = (mode) => mode === MODES.ACCOMMODATION
  ? [
      ['destination', 'Where do you need to stay? Give the town, suburb or area.'],
      ['checkIn', 'What is your check-in date? Use YYYY-MM-DD.'],
      ['checkOut', 'What is your check-out date? Use YYYY-MM-DD.'],
      ['guests', 'How many adults and children will stay? Give the number of each.'],
      ['budget', 'What is your total budget for the stay, including taxes and fees? Give the currency.'],
      ['requirements', 'What matters most: private bathroom, parking, breakfast, accessibility, family-friendly space or something else?']
    ]
  : [
      ['origin', 'Which airport or city will you depart from?'],
      ['destination', 'Which airport, city or country are you travelling to?'],
      ['departureDate', 'What is your departure date? Use YYYY-MM-DD.'],
      ['returnDate', 'Is this one-way or return? If return, give the return date in YYYY-MM-DD.'],
      ['travellers', 'How many adults, children and infants are travelling?'],
      ['budget', 'What is your total budget and currency?'],
      ['requirements', 'Any baggage, accessibility, airline or timing requirements?']
    ];

function questionFor(mode, index) {
  if (!mode) return {
    questionId: 'travel-mode',
    text: 'Are you arranging flights or accommodation?',
    answerContract: { type: 'free_text', maxLength: 30 }
  };
  const step = stepsFor(mode)[index];
  return step ? {
    questionId: 'travel:' + mode.toLowerCase() + ':' + step[0],
    text: step[1],
    answerContract: { type: 'free_text', maxLength: 300 }
  } : null;
}

export function resolveTravelPreparationAnswerSchema(journey) {
  if (journey?.capability !== 'travel.booking' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const max = journey.currentQuestion.answerContract?.maxLength || 300;
  return {
    contract: journey.currentQuestion.answerContract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 && answer.trim().length <= max;
    }
  };
}

export function createTravelPreparationTaskAdapter({ taskStore, journeyStore } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');

  async function syncQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) return fail('TRAVEL_TASK_STATE_CONFLICT');
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, mode, answers, now) {
    const accommodationGuide = mode === MODES.ACCOMMODATION
      ? getHeavyweightGuide('ACCOMMODATION_BOOKING') : null;
    const prepared = {
      kind: mode === MODES.ACCOMMODATION ? 'ACCOMMODATION_REQUIREMENTS_PACK' : 'FLIGHT_REQUIREMENTS_PACK',
      mode,
      answers,
      officialUrl: accommodationGuide?.officialUrl || 'https://www.southafrica.net/',
      checklist: accommodationGuide?.checklist || [
        'Origin and destination airports/cities',
        'Departure and return dates, or one-way confirmation',
        'Passenger counts and relevant age categories',
        'Total budget including baggage and fees',
        'Baggage, accessibility and timing requirements'
      ],
      nextStep: accommodationGuide?.nextStep ||
        'Live flight availability, fares and ticketing are not connected. Verify the exact itinerary, baggage, fare rules, refund/change terms and total price with an authorised airline or booking provider before paying.',
      providerConnected: false,
      availabilityChecked: false,
      bookingStatus: 'NOT_BOOKED',
      paymentStatus: 'NOT_STARTED'
    };
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') return { ok: true, outcome: 'TRAVEL_REQUIREMENTS_ALREADY_PREPARED', task: found.task, replay: true };
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef: prepared,
        confirmedInputs: Object.entries(answers).map(([key, value]) => ({ key, value }))
      }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'TRAVEL_REQUIREMENTS_PREPARED', task: saved.task, preparation: prepared }
      : fail('TRAVEL_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'travel.booking',
    supportedIntents: Object.freeze(['TRAVEL_BOOKING']),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId || task.capabilityId !== this.capabilityId ||
          !this.supportedIntents.includes(task.intent)) return fail('INVALID_TRAVEL_TASK');
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') return { ok: true, outcome: 'TRAVEL_REQUIREMENTS_ALREADY_PREPARED', task: found.task, replay: true };
      const journeyId = 'travel-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (existing.ok) {
        if (existing.journey.taskId !== task.taskId || existing.journey.capability !== this.capabilityId ||
            existing.journey.data?.adapter !== ADAPTER) return fail('TRAVEL_JOURNEY_IDENTITY_CONFLICT');
        if (existing.journey.status !== 'ACTIVE') return fail('TRAVEL_JOURNEY_NOT_ACTIVE');
        const synced = await syncQuestion(actorId, task.taskId, existing.journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRAVEL_REQUIREMENTS_RESUMED', task: synced.task, journey: existing.journey, replay: true }
          : fail('TRAVEL_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }

      const declaredMode = read(task, ['travel_type', 'booking_type', 'travel_mode', 'service']).toUpperCase();
      const mode = /FLIGHT|AIR/.test(declaredMode) ? MODES.FLIGHT
        : /ACCOMMODATION|HOTEL|STAY|LODGING/.test(declaredMode) ? MODES.ACCOMMODATION : null;
      const answers = {};
      const fields = mode === MODES.ACCOMMODATION
        ? {
            destination: read(task, ['destination', 'location', 'area']),
            checkIn: read(task, ['check_in', 'checkin', 'arrival_date']),
            checkOut: read(task, ['check_out', 'checkout', 'departure_date']),
            guests: read(task, ['guests', 'guest_count', 'travellers']),
            budget: read(task, ['budget', 'total_budget']),
            requirements: read(task, ['requirements', 'amenities'])
          }
        : mode === MODES.FLIGHT
          ? {
              origin: read(task, ['origin', 'departure_city', 'departure_airport']),
              destination: read(task, ['destination', 'arrival_city', 'arrival_airport']),
              departureDate: read(task, ['departure_date', 'travel_date']),
              returnDate: read(task, ['return_date']),
              travellers: read(task, ['travellers', 'passengers', 'guest_count']),
              budget: read(task, ['budget', 'total_budget']),
              requirements: read(task, ['requirements', 'baggage', 'preferences'])
            }
          : {};
      for (const [key, value] of Object.entries(fields)) if (value) answers[key] = value;
      const index = mode ? stepsFor(mode).findIndex(([key]) => !answers[key]) : 0;
      if (mode && index === -1) return prepare(actorId, found.task, mode, answers, now);
      const currentQuestion = questionFor(mode, mode ? Math.max(0, index) : 0);
      const created = await createJourney(journeyStore, {
        actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
        currentQuestion,
        data: { adapter: ADAPTER, mode, stepIndex: mode ? Math.max(0, index) : 0, answers }
      }, now);
      if (!created.ok) return created;
      const synced = await syncQuestion(actorId, task.taskId, currentQuestion, now);
      return synced.ok
        ? { ok: true, outcome: 'TRAVEL_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
        : fail('TRAVEL_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') return fail('TRAVEL_JOURNEY_NOT_OWNED_BY_ADAPTER');
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveTravelPreparationAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('TRAVEL_ANSWER_REJECTED');
      let mode = journey.data.mode;
      let index = journey.data.stepIndex;
      const answers = { ...journey.data.answers };
      if (!mode) {
        const normalized = answer.trim().toUpperCase();
        mode = /FLIGHT|AIR/.test(normalized) ? MODES.FLIGHT
          : /ACCOMMODATION|HOTEL|STAY|LODGING/.test(normalized) ? MODES.ACCOMMODATION : null;
        if (!mode) return fail('TRAVEL_MODE_NOT_RECOGNISED');
        index = 0;
      } else {
        const key = stepsFor(mode)[index]?.[0];
        if (!key) return fail('TRAVEL_STEP_NOT_FOUND');
        answers[key] = answer.trim();
        index += 1;
      }
      const nextQuestion = questionFor(mode, index);
      const moved = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: answer.trim(),
        inboundEventId, validateAnswer: schema.validate, nextQuestion,
        nextData: { adapter: ADAPTER, mode, stepIndex: index, answers }
      }, now);
      if (!moved.ok) return moved;
      if (nextQuestion) {
        const synced = await syncQuestion(actorId, journey.taskId, nextQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRAVEL_INFORMATION_REQUIRED', journey: moved.journey, task: synced.task }
          : fail('TRAVEL_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      return prepare(actorId, taskResult.task, mode, answers, now);
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) return fail('TRAVEL_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      if (journey.status === 'ACTIVE') {
        const synced = await syncQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TRAVEL_TASK_STATE_RECONCILED', task: synced.task }
          : fail('TRAVEL_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status !== 'COMPLETED') return fail('TRAVEL_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return task;
      if (task.task.status === 'PREPARED') return { ok: true, outcome: 'TRAVEL_REQUIREMENTS_ALREADY_PREPARED', task: task.task, replay: true };
      if (task.task.status !== 'WAITING_FOR_USER_INPUT') return fail('TRAVEL_TASK_RECONCILIATION_CONFLICT');
      return prepare(actorId, task.task, journey.data.mode, journey.data.answers, now);
    }
  });
}
