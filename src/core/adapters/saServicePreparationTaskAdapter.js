/**
 * Durable South African public-service preparation journey for Core 2.0.
 * Uses canonical task intent/destination evidence and source-backed guides.
 * It prepares a checklist and official route only; it never submits applications.
 */
import { getHeavyweightGuide } from '../../lib/heavyweightGuides.js';
import { createJourney, getJourney, advanceJourney, resumeJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.sa-service-preparation.v1';
const DESTINATIONS = Object.freeze({
  SASSA: 'SASSA',
  NSFAS: 'NSFAS',
  TAX_SARS: 'SARS',
  HOME_AFFAIRS: 'HOME_AFFAIRS',
  CIPC: 'CIPC',
  MUNICIPAL: 'MUNICIPAL',
  CCMA: 'CCMA',
  LICENSING: 'LICENSING',
  BUSINESS_REGULATORY: 'BUSINESS_REGULATORY',
  AGRICULTURE: 'AGRICULTURE',
  TENDERS: 'TENDERS',
  RENTAL_HOUSING: 'RENTAL_HOUSING',
  HEALTH: 'HEALTH',
  LEGAL: 'LEGAL',
  LICENSING: 'LICENSING',
  BUSINESS_REGULATORY: 'BUSINESS_REGULATORY',
  AGRICULTURE: 'AGRICULTURE',
  PROPERTY_RENTALS: 'PROPERTY_RENTALS',
  FINANCIAL_REFERRALS: 'FINANCIAL_REFERRALS',
  STOKVEL: 'STOKVEL',
  ACCOMMODATION_BOOKING: 'ACCOMMODATION_BOOKING',
  SUBSCRIPTIONS: 'SUBSCRIPTIONS',
  INSURANCE: 'INSURANCE'
});
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const entityValue = (task, types) => {
  const entity = Array.isArray(task?.entities)
    ? task.entities.find((item) => types.includes(String(item?.type || '').toLowerCase()))
    : null;
  return typeof entity?.value === 'string' ? entity.value.trim().slice(0, 80) : '';
};
const normalizeKey = (value) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');
const DESTINATION_ALIASES = Object.freeze({
  HOME_AFFAIRS: 'HOME_AFFAIRS', DHA: 'HOME_AFFAIRS', EHOMEAFFAIRS: 'HOME_AFFAIRS',
  SASSA: 'SASSA', SOCIAL_GRANTS: 'SASSA', SOCIAL_GRANT: 'SASSA',
  NSFAS: 'NSFAS', STUDENT_FUNDING: 'NSFAS',
  SARS: 'SARS', TAX: 'SARS', TAX_SARS: 'SARS',
  CIPC: 'CIPC', COMPANY_REGISTRATION: 'CIPC', BUSINESS_REGISTRATION: 'CIPC',
  MUNICIPAL: 'MUNICIPAL', MUNICIPALITY: 'MUNICIPAL', MUNICIPAL_SERVICES: 'MUNICIPAL',
  CITY_OF_JOHANNESBURG: 'MUNICIPAL', JOHANNESBURG: 'MUNICIPAL', JOBURG: 'MUNICIPAL',
  CITY_OF_TSHWANE: 'MUNICIPAL', TSHWANE: 'MUNICIPAL', PRETORIA: 'MUNICIPAL',
  EKURHULENI: 'MUNICIPAL', CITY_POWER: 'MUNICIPAL', CITY_OF_CAPE_TOWN: 'MUNICIPAL',
  CCMA: 'CCMA', LABOUR_DISPUTE: 'CCMA', LABOUR: 'CCMA',
  LICENSING: 'LICENSING', LICENCE: 'LICENSING', PERMIT: 'LICENSING', PERMITS: 'LICENSING',
  BUSINESS_REGULATORY: 'BUSINESS_REGULATORY', BUSINESS_APPROVAL: 'BUSINESS_REGULATORY',
  BUSINESS_LICENCE: 'BUSINESS_REGULATORY', REGULATORY_APPROVAL: 'BUSINESS_REGULATORY',
  AGRICULTURE: 'AGRICULTURE', FARMING: 'AGRICULTURE', AGRICULTURAL_SUPPORT: 'AGRICULTURE',
  TENDERS: 'TENDERS', PUBLIC_TENDERS: 'TENDERS', PROCUREMENT: 'TENDERS',
  RENTAL_HOUSING: 'RENTAL_HOUSING', RENTAL_DISPUTE: 'RENTAL_HOUSING', TENANCY_DISPUTE: 'RENTAL_HOUSING',
  HEALTH: 'HEALTH', HEALTH_REGULATOR: 'HEALTH', PRACTITIONER_COMPLAINT: 'HEALTH', MEDICAL_SCHEME_COMPLAINT: 'HEALTH',
  LEGAL: 'LEGAL', LEGAL_AID: 'LEGAL', LEGAL_SUPPORT: 'LEGAL',
  PROPERTY_RENTALS: 'PROPERTY_RENTALS', PROPERTY_RENTAL: 'PROPERTY_RENTALS',
  FINANCIAL_REFERRALS: 'FINANCIAL_REFERRALS', FINANCIAL_SERVICES: 'FINANCIAL_REFERRALS',
  STOKVEL: 'STOKVEL', COMMUNITY_SAVINGS: 'STOKVEL',
  ACCOMMODATION_BOOKING: 'ACCOMMODATION_BOOKING', ACCOMMODATION: 'ACCOMMODATION_BOOKING',
  SUBSCRIPTIONS: 'SUBSCRIPTIONS', SUBSCRIPTION: 'SUBSCRIPTIONS',
  INSURANCE: 'INSURANCE'
});
const destinationFromTask = (task) => {
  const explicit = entityValue(task, ['destination', 'destination_id', 'service']);
  const key = normalizeKey(explicit);
  if (DESTINATION_ALIASES[key]) return DESTINATION_ALIASES[key];
  return DESTINATIONS[task?.intent] || (task?.intent === 'BUSINESS_REGISTRATION' ? DESTINATIONS.CIPC : null);
};
const PREFILL_ENTITY_ALIASES = Object.freeze({
  grant_type: 'grantType', request_type: 'requestType', academic_year: 'academicYear',
  tax_type: 'taxType', company_type: 'companyType', application_type: 'applicationType'
});
const answersFromTask = (task, guide) => {
  const answers = {};
  const entities = Array.isArray(task?.entities) ? task.entities : [];
  for (const step of guide?.steps || []) {
    const key = step.key;
    const entity = entities.find((item) => {
      const type = String(item?.type || '').trim();
      return type === key || PREFILL_ENTITY_ALIASES[type.toLowerCase()] === key;
    });
    const value = typeof entity?.value === 'string' ? entity.value.trim() : '';
    if (value && value.length <= 1200) answers[key] = value;
  }
  return answers;
};
const nextUnansweredStep = (guide, answers, fromIndex = 0) => {
  const steps = guide?.steps || [];
  for (let index = Math.max(0, fromIndex); index < steps.length; index += 1) {
    if (!answers[steps[index].key]) return index;
  }
  return steps.length;
};
const destinationQuestion = {
  questionId: 'sa-service-destination',
  text: 'Which South African department, regulator or public service do you need? You can name the department, licence, permit, grant, municipal service or explain what you are trying to do.',
  answerContract: { type: 'free_text', maxLength: 40 }
};
const questionFor = (destination, index) => {
  const step = getHeavyweightGuide(destination)?.steps?.[index];
  return step ? {
    questionId: 'sa-service:' + destination.toLowerCase() + ':' + step.key,
    text: step.question,
    answerContract: { type: 'free_text', maxLength: 1200 }
  } : null;
};

export function resolveSaServicePreparationAnswerSchema(journey) {
  if (journey?.capability !== 'services.sa_administration' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const contract = journey.currentQuestion.answerContract;
  return {
    contract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 &&
        answer.trim().length <= (contract?.maxLength || 1200);
    }
  };
}

export function createSaServicePreparationTaskAdapter({ taskStore, journeyStore } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');

  async function syncTaskQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('SA_SERVICE_TASK_STATE_CONFLICT');
    }
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, destination, answers, now) {
    const guide = getHeavyweightGuide(destination);
    if (!guide || typeof guide.officialUrl !== 'string' || !guide.officialUrl.startsWith('https://')) {
      return fail('SA_SERVICE_OFFICIAL_GUIDE_UNAVAILABLE');
    }
    const prepared = {
      kind: 'SA_PUBLIC_SERVICE_PREPARATION',
      destination,
      officialUrl: guide.officialUrl,
      checklist: guide.checklist,
      nextStep: guide.nextStep,
      answers,
      submissionStatus: 'NOT_SUBMITTED',
      providerConnected: false
    };
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: { preparedActionRef: prepared, confirmedInputs: Object.entries(answers).map(([key, value]) => ({ key, value })) }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'SA_SERVICE_PACK_PREPARED', task: saved.task, preparation: prepared }
      : fail('SA_SERVICE_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'services.sa_administration',
    supportedIntents: Object.freeze(['GOVERNMENT_APPLICATIONS_LIST', 'GOVERNMENT_APPLICATION_RESUME', 'GOV_APPLICATION', 'NSFAS', 'SASSA', 'TAX_SARS', 'BUSINESS_REGISTRATION']),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId ||
          task.capabilityId !== this.capabilityId || !this.supportedIntents.includes(task.intent)) {
        return fail('INVALID_SA_SERVICE_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (task.intent === 'GOVERNMENT_APPLICATIONS_LIST') {
        if (typeof taskStore.listByActor !== 'function') return fail('SA_SERVICE_APPLICATION_LIST_UNAVAILABLE', { retrySafe: true });
        let actorTasks;
        let actorJourneys;
        try {
          [actorTasks, actorJourneys] = await Promise.all([
            taskStore.listByActor(actorId), journeyStore.listByActor(actorId)
          ]);
        } catch (_) { return fail('SA_SERVICE_APPLICATION_LIST_UNAVAILABLE', { retrySafe: true }); }
        if (!Array.isArray(actorTasks) || !Array.isArray(actorJourneys)) {
          return fail('SA_SERVICE_APPLICATION_LIST_UNAVAILABLE', { retrySafe: true });
        }
        const saved = actorTasks.filter((item) =>
          item.actorId === actorId &&
          item.capabilityId === this.capabilityId &&
          ['GOV_APPLICATION', 'NSFAS', 'SASSA', 'TAX_SARS', 'BUSINESS_REGISTRATION'].includes(item.intent) &&
          ['WAITING_FOR_USER_INPUT', 'PREPARED'].includes(item.status)
        ).sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));
        const applications = saved.slice(0, 10).map((item, index) => {
          const journey = actorJourneys.find((entry) => entry.taskId === item.taskId &&
            ['ACTIVE', 'PARKED'].includes(entry.status) &&
            entry.capability === this.capabilityId && entry.data?.adapter === ADAPTER);
          const destination = destinationFromTask(item) || item.preparedActionRef?.destination || 'South African public service';
          return {
            number: index + 1,
            destination,
            status: journey?.status === 'PARKED' ? 'PAUSED' :
              item.status === 'WAITING_FOR_USER_INPUT' ? 'IN_PROGRESS' : 'PREPARED',
            updatedAt: Number(item.updatedAt || item.createdAt || 0)
          };
        });
        const listAction = { kind: 'SA_GOVERNMENT_APPLICATION_LIST', applications };
        const savedList = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED', patch: { preparedActionRef: listAction }
        }, now);
        return savedList.ok
          ? { ok: true, outcome: 'SA_GOVERNMENT_APPLICATIONS_LISTED', task: savedList.task, applications }
          : fail('SA_SERVICE_APPLICATION_LIST_SAVE_PENDING', { retrySafe: true });
      }
      if (task.intent === 'GOVERNMENT_APPLICATION_RESUME') {
        if (typeof taskStore.listByActor !== 'function' || typeof journeyStore.listByActor !== 'function') return fail('SA_SERVICE_RESUME_STATE_UNAVAILABLE', { retrySafe: true });
        let actorTasks; let actorJourneys;
        try { [actorTasks, actorJourneys] = await Promise.all([taskStore.listByActor(actorId), journeyStore.listByActor(actorId)]); }
        catch (_) { return fail('SA_SERVICE_RESUME_STATE_UNAVAILABLE', { retrySafe: true }); }
        if (!Array.isArray(actorTasks) || !Array.isArray(actorJourneys)) return fail('SA_SERVICE_RESUME_STATE_UNAVAILABLE', { retrySafe: true });
        const saved = actorTasks.filter((item) => item.actorId === actorId && item.capabilityId === this.capabilityId &&
          ['GOV_APPLICATION', 'NSFAS', 'SASSA', 'TAX_SARS', 'BUSINESS_REGISTRATION'].includes(item.intent) &&
          ['WAITING_FOR_USER_INPUT', 'PREPARED'].includes(item.status))
          .sort((a, b) => Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0));
        const selection = (task.entities || []).find((item) => ['application_number', 'destination', 'service'].includes(String(item?.type || '').toLowerCase()));
        if (!selection || typeof selection.value !== 'string') return fail('SA_SERVICE_APPLICATION_SELECTION_REQUIRED');
        let selected = [];
        if (String(selection.type).toLowerCase() === 'application_number') {
          const raw = selection.value.trim(); const number = /^\d{1,2}$/.test(raw) ? Number(raw) : NaN;
          if (!Number.isInteger(number) || number < 1 || number > 10) return fail('SA_SERVICE_APPLICATION_SELECTION_NOT_FOUND');
          if (saved[number - 1]) selected = [saved[number - 1]];
        } else {
          const destination = DESTINATION_ALIASES[normalizeKey(selection.value)];
          if (!destination) return fail('SA_SERVICE_APPLICATION_SELECTION_NOT_FOUND');
          selected = saved.filter((item) => destinationFromTask(item) === destination);
        }
        if (selected.length !== 1) return fail(selected.length > 1 ? 'SA_SERVICE_APPLICATION_SELECTION_AMBIGUOUS' : 'SA_SERVICE_APPLICATION_SELECTION_NOT_FOUND');
        const selectedTask = selected[0]; const journeyId = 'sa-service-' + selectedTask.taskId;
        const parked = actorJourneys.find((entry) => entry.actorId === actorId && entry.taskId === selectedTask.taskId &&
          entry.journeyId === journeyId && entry.status === 'PARKED' && entry.capability === this.capabilityId &&
          entry.data?.adapter === ADAPTER && typeof entry.interruptedByTaskId === 'string' && entry.interruptedByTaskId);
        if (!parked) return fail('SA_SERVICE_APPLICATION_NOT_PAUSED_OR_NOT_RESUMABLE');
        if (actorJourneys.some((entry) => entry.actorId === actorId && entry.status === 'ACTIVE' && entry.journeyId !== journeyId))
          return fail('SA_SERVICE_ANOTHER_JOURNEY_ACTIVE', { retrySafe: true });
        const resumed = await resumeJourney(journeyStore, { actorId, journeyId, resumingTaskId: parked.interruptedByTaskId }, now);
        if (!resumed.ok) return resumed;
        const synced = await syncTaskQuestion(actorId, selectedTask.taskId, resumed.journey.currentQuestion, now);
        if (!synced.ok) return fail('SA_SERVICE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
        const requestSaved = await transitionTask(taskStore, { actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'PREPARED', patch: { preparedActionRef: { kind: 'SA_GOVERNMENT_APPLICATION_RESUME', destination: destinationFromTask(selectedTask) || selectedTask.preparedActionRef?.destination || null } } }, now);
        if (!requestSaved.ok) return fail('SA_SERVICE_RESUME_REQUEST_SAVE_PENDING', { reason: requestSaved.code, retrySafe: true });
        return { ok: true, outcome: 'SA_SERVICE_PREPARATION_RESUMED', task: requestSaved.task, resumedTask: synced.task, journey: resumed.journey, resumed: true };
      }
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'SA_SERVICE_PACK_ALREADY_PREPARED', task: found.task, replay: true };
      }
      const journeyId = 'sa-service-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (existing.ok) {
        if (existing.journey.taskId !== task.taskId ||
            existing.journey.capability !== this.capabilityId ||
            existing.journey.data?.adapter !== ADAPTER) return fail('SA_SERVICE_JOURNEY_IDENTITY_CONFLICT');
        if (existing.journey.status === 'ACTIVE') {
          const synced = await syncTaskQuestion(actorId, task.taskId, existing.journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'SA_SERVICE_PREPARATION_RESUMED', task: synced.task, journey: existing.journey, replay: true }
            : fail('SA_SERVICE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
        }
        if (existing.journey.status === 'PARKED') {
          if (typeof journeyStore.listByActor !== 'function') {
            return fail('SA_SERVICE_RESUME_STATE_UNAVAILABLE', { retrySafe: true });
          }
          let actorJourneys;
          try { actorJourneys = await journeyStore.listByActor(actorId); }
          catch (_) { return fail('SA_SERVICE_RESUME_STATE_UNAVAILABLE', { retrySafe: true }); }
          if (!Array.isArray(actorJourneys) ||
              actorJourneys.some((item) => item?.status === 'ACTIVE' && item.journeyId !== journeyId)) {
            return fail('SA_SERVICE_ANOTHER_JOURNEY_ACTIVE', { retrySafe: true });
          }
          const resumed = await resumeJourney(journeyStore, {
            actorId, journeyId,
            resumingTaskId: existing.journey.interruptedByTaskId
          }, now);
          if (!resumed.ok) return resumed;
          const synced = await syncTaskQuestion(actorId, task.taskId, resumed.journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'SA_SERVICE_PREPARATION_RESUMED', task: synced.task, journey: resumed.journey }
            : fail('SA_SERVICE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
        }
        return fail('SA_SERVICE_JOURNEY_NOT_ACTIVE');
      }
      let destination = destinationFromTask(task);
      let guide = destination ? getHeavyweightGuide(destination) : null;
      let answers = guide ? answersFromTask(task, guide) : {};
      let index = guide ? nextUnansweredStep(guide, answers) : 0;
      if (destination && guide && index >= guide.steps.length) {
        return prepare(actorId, task, destination, answers, now);
      }
      let question = destination ? questionFor(destination, index) : destinationQuestion;
      if (!question) return fail('SA_SERVICE_GUIDE_HAS_NO_INTAKE_STEPS');
      const created = await createJourney(journeyStore, {
        actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
        currentQuestion: question,
        data: { adapter: ADAPTER, destination, stepIndex: index, answers }
      }, now);
      if (!created.ok) return created;
      const synced = await syncTaskQuestion(actorId, task.taskId, question, now);
      return synced.ok
        ? { ok: true, outcome: 'SA_SERVICE_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
        : fail('SA_SERVICE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') {
        return fail('SA_SERVICE_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveSaServicePreparationAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('SA_SERVICE_ANSWER_REJECTED');
      let destination = journey.data.destination;
      let index = journey.data.stepIndex;
      const answers = { ...journey.data.answers };
      let accepted = String(answer).trim();

      if (!destination) {
        const normalized = normalizeKey(accepted);
        destination = DESTINATION_ALIASES[normalized] || null;
        if (!destination) return fail('SA_SERVICE_DESTINATION_NOT_RECOGNISED');
        const guide = getHeavyweightGuide(destination);
        if (!guide) return fail('SA_SERVICE_OFFICIAL_GUIDE_UNAVAILABLE');
        Object.assign(answers, answersFromTask(taskResult.task, guide));
        index = nextUnansweredStep(guide, answers);
      } else {
        const guide = getHeavyweightGuide(destination);
        const step = guide?.steps?.[index];
        if (!step) return fail('SA_SERVICE_STEP_NOT_FOUND');
        answers[step.key] = accepted;
        index = nextUnansweredStep(guide, answers, index + 1);
      }
      const nextQuestion = questionFor(destination, index);
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: accepted,
        inboundEventId, validateAnswer: schema.validate,
        nextQuestion,
        nextData: { adapter: ADAPTER, destination, stepIndex: index, answers }
      }, now);
      if (!advanced.ok) return advanced;
      // The journey store is authoritative after an advance or inbound replay.
      // A duplicate inbound event returns the already-persisted journey; never
      // sync the task from a locally recomputed (potentially stale) question.
      const authoritativeJourney = advanced.journey;
      if (authoritativeJourney?.status === 'ACTIVE' &&
          authoritativeJourney.currentQuestion) {
        const synced = await syncTaskQuestion(
          actorId, journey.taskId, authoritativeJourney.currentQuestion, now
        );
        return synced.ok
          ? {
              ok: true, outcome: 'SA_SERVICE_INFORMATION_REQUIRED',
              journey: authoritativeJourney, task: synced.task,
              replay: advanced.replay === true
            }
          : fail('SA_SERVICE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (authoritativeJourney?.status === 'COMPLETED') {
        const savedDestination = authoritativeJourney.data?.destination;
        const savedAnswers = authoritativeJourney.data?.answers;
        if (!savedDestination || !savedAnswers || typeof savedAnswers !== 'object') {
          return fail('SA_SERVICE_RECONCILIATION_EVIDENCE_UNAVAILABLE', { retrySafe: true });
        }
        return prepare(actorId, taskResult.task, savedDestination, savedAnswers, now);
      }
      return fail('SA_SERVICE_JOURNEY_STATE_UNEXPECTED', { retrySafe: true });
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) {
        return fail('SA_SERVICE_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      if (journey.status === 'ACTIVE') {
        const synced = await syncTaskQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'SA_SERVICE_TASK_STATE_RECONCILED', task: synced.task }
          : fail('SA_SERVICE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status !== 'COMPLETED' || !journey.data?.destination) {
        return fail('SA_SERVICE_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return task;
      if (task.task.status === 'PREPARED') return { ok: true, outcome: 'SA_SERVICE_PACK_ALREADY_PREPARED', task: task.task, replay: true };
      if (task.task.status !== 'WAITING_FOR_USER_INPUT') return fail('SA_SERVICE_TASK_RECONCILIATION_CONFLICT');
      return prepare(actorId, task.task, journey.data.destination, journey.data.answers, now);
    }
  });
}
