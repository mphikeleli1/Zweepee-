/**
 * Deterministic Core 2.0 adapter for source-backed public-service preparation.
 *
 * It gathers one answer at a time, stores the journey in encrypted Core D1
 * state, and prepares a checklist plus the official destination. It never
 * submits forms, makes eligibility decisions, gives professional advice,
 * accesses a government account or claims a filing has been lodged.
 */
import { getHeavyweightGuide } from '../../lib/heavyweightGuides.js';
import { resolveDestination } from '../../lib/destinationRegistry.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.guided-public-service.v1';
const FINANCIAL_ADAPTER = 'core.guided-financial-referral.v1';
const EDUCATION_ADAPTER = 'core.guided-education-application.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const clean = (value, max = 500) => typeof value === 'string'
  ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

function questionFor(guide, index) {
  const step = guide?.steps?.[index];
  if (!step || typeof step.key !== 'string' || typeof step.question !== 'string') return null;
  return {
    questionId: 'public-service-' + step.key,
    text: step.question,
    answerContract: { type: 'free_text', maxLength: 500 }
  };
}

function validGuide(guide) {
  return !!guide && Array.isArray(guide.steps) && guide.steps.length > 0 &&
    guide.steps.every((step) => typeof step?.key === 'string' && typeof step?.question === 'string') &&
    ((guide.providerPending === true && guide.officialUrl === null) ||
      (typeof guide.officialUrl === 'string' && guide.officialUrl.startsWith('https://'))) &&
    Array.isArray(guide.checklist) && typeof guide.nextStep === 'string';
}

function preparedReference(guideId, guide, answers, now, adapterId = ADAPTER, preparationKind = 'GUIDED_PUBLIC_SERVICE_PREPARATION') {
  const governmentRoute = guideId === 'GOVERNMENT_NAVIGATION'
    ? resolveDestination(answers?.serviceNeed || '') : null;
  const governmentGuideIds = { HOME_AFFAIRS: 'HOME_AFFAIRS', SASSA: 'SASSA', SARS: 'SARS', MUNICIPAL: 'MUNICIPAL' };
  const suggestedGuideId = governmentRoute && governmentRoute.category === 'GOVERNMENT' && !governmentRoute.ambiguous
    ? governmentGuideIds[governmentRoute.id] : null;
  const suggestedGuide = suggestedGuideId ? getHeavyweightGuide(suggestedGuideId) : null;
  const suggestedDestination = suggestedGuide ? {
    id: governmentRoute.id, label: governmentRoute.label,
    category: governmentRoute.category, providerStatus: governmentRoute.providerStatus
  } : null;
  const destinationResolution = governmentRoute?.category === 'GOVERNMENT'
    ? governmentRoute.ambiguous
      ? { status: 'AMBIGUOUS', alternatives: governmentRoute.alternatives }
      : suggestedDestination
        ? { status: 'SUGGESTED', destination: suggestedDestination }
        : { status: 'NOT_MAPPED', destination: { id: governmentRoute.id, label: governmentRoute.label } }
    : (guideId === 'GOVERNMENT_NAVIGATION' ? { status: 'GENERAL_DIRECTORY' } : null);
  const nextStep = guideId !== 'GOVERNMENT_NAVIGATION' ? guide.nextStep
    : suggestedDestination
      ? guide.nextStep + ' Suggested official route: ' + suggestedDestination.label + '. Confirm that this is the correct service before proceeding.'
      : destinationResolution?.status === 'AMBIGUOUS'
        ? guide.nextStep + ' More than one government destination may fit: ' + destinationResolution.alternatives.map((item) => item.label).join(' or ') + '. Do not choose one until the service is clarified.'
        : guide.nextStep;
  return {
    kind: preparationKind,
    adapter: adapterId,
    guideId,
    officialUrl: suggestedGuide?.officialUrl || guide.officialUrl || null,
    providerPending: guide.providerPending === true,
    suggestedDestination,
    destinationResolution,
    answers: { ...answers },
    checklist: [...guide.checklist],
    nextStep,
    preparationOnly: true,
    externalSubmissionEnabled: false,
    professionalAdviceProvided: false,
    preparedAt: now
  };
}

export function resolveGuidedPublicServiceAnswerSchema(journey, expectedAdapter = ADAPTER) {
  if (!journey || journey.data?.adapter !== expectedAdapter ||
      typeof journey.data?.guideId !== 'string' ||
      !Number.isInteger(journey.data?.stepIndex) ||
      !['ACTIVE', 'PARKED'].includes(journey.status)) return null;
  const guide = getHeavyweightGuide(journey.data.guideId);
  const question = questionFor(guide, journey.data.stepIndex);
  if (!question || question.questionId !== journey.currentQuestion?.questionId) return null;
  return Object.freeze({
    contract: journey.currentQuestion.answerContract,
    validate(answer) {
      return typeof answer === 'string' && clean(answer, 500).length > 0 &&
        clean(answer, 500).length <= 500;
    }
  });
}

export function createGuidedPublicServiceTaskAdapter({
  taskStore, journeyStore, capabilityId, intentGuideMap,
  adapterId = ADAPTER, preparationKind = 'GUIDED_PUBLIC_SERVICE_PREPARATION'
} = {}) {
  if (!taskStore || !journeyStore || typeof capabilityId !== 'string' ||
      !capabilityId.trim() || !intentGuideMap || typeof intentGuideMap !== 'object' ||
      Array.isArray(intentGuideMap) || !Object.keys(intentGuideMap).length) {
    throw new TypeError('Task/journey stores, capability ID and explicit intent-to-guide map are required');
  }
  if (typeof adapterId !== 'string' || !adapterId.trim() || typeof preparationKind !== 'string' || !preparationKind.trim()) throw new TypeError('A stable adapter ID and preparation kind are required');
  const supportedIntents = Object.freeze(Object.keys(intentGuideMap));
  for (const [intent, guideId] of Object.entries(intentGuideMap)) {
    if (typeof intent !== 'string' || typeof guideId !== 'string' || !validGuide(getHeavyweightGuide(guideId))) {
      throw new TypeError('Every supported intent must map to an existing source-backed public-service guide');
    }
  }

  const journeyIdFor = (taskId) => 'guided-public-service-' + taskId;

  async function reconcileTask({ actorId, task, journey, now = Date.now() } = {}) {
    if (!task || task.actorId !== actorId || task.capabilityId !== capabilityId ||
        !supportedIntents.includes(task.intent) || !journey ||
        journey.actorId !== actorId || journey.taskId !== task.taskId ||
        journey.capability !== capabilityId || journey.data?.adapter !== adapterId) {
      return fail('PUBLIC_SERVICE_RECONCILIATION_IDENTITY_MISMATCH');
    }
    const guide = getHeavyweightGuide(journey.data.guideId);
    if (!validGuide(guide) || intentGuideMap[task.intent] !== journey.data.guideId) {
      return fail('PUBLIC_SERVICE_GUIDE_RECONCILIATION_INVALID');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') {
      const ref = found.task.preparedActionRef;
      if (ref?.kind !== preparationKind || ref?.adapter !== adapterId) {
        return fail('PUBLIC_SERVICE_PREPARATION_RECONCILIATION_CONFLICT');
      }
      return { ok: true, outcome: 'PUBLIC_SERVICE_PREPARATION_READY', task: found.task, preparation: ref, replay: true };
    }
    if (journey.status === 'ACTIVE') {
      if (!journey.currentQuestion) return fail('PUBLIC_SERVICE_CURRENT_QUESTION_MISSING');
      if (found.task.status === 'PLANNED') {
        const waiting = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT',
          patch: { pendingQuestion: journey.currentQuestion }
        }, now);
        if (!waiting.ok) return fail('PUBLIC_SERVICE_TASK_LINK_PENDING', { reason: waiting.code, retrySafe: true });
        return { ok: true, outcome: 'PUBLIC_SERVICE_INFORMATION_REQUIRED', task: waiting.task, journey };
      }
      if (found.task.status === 'WAITING_FOR_USER_INPUT') {
        return { ok: true, outcome: 'PUBLIC_SERVICE_INFORMATION_REQUIRED', task: found.task, journey, replay: true };
      }
      return fail('PUBLIC_SERVICE_TASK_STATE_CONFLICT');
    }
    if (journey.status !== 'COMPLETED') return fail('PUBLIC_SERVICE_JOURNEY_NOT_COMPLETED');
    if (!['WAITING_FOR_USER_INPUT', 'PLANNED'].includes(found.task.status)) {
      return fail('PUBLIC_SERVICE_TASK_NOT_PREPARABLE');
    }
    const answers = journey.data?.answers && typeof journey.data.answers === 'object'
      ? journey.data.answers : {};
    const ref = preparedReference(journey.data.guideId, guide, answers, now, adapterId, preparationKind);
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED', patch: { preparedActionRef: ref }
    }, now);
    if (!saved.ok) return fail('PUBLIC_SERVICE_PREPARATION_STATE_SYNC_PENDING', {
      reason: saved.code, retrySafe: true
    });
    return { ok: true, outcome: 'PUBLIC_SERVICE_PREPARATION_READY', task: saved.task, preparation: ref };
  }

  return Object.freeze({
    capabilityId,
    supportedIntents,

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId || !task?.taskId ||
          task.capabilityId !== capabilityId || !supportedIntents.includes(task.intent)) {
        return fail('INVALID_GUIDED_PUBLIC_SERVICE_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.actorId !== actorId || found.task.capabilityId !== capabilityId ||
          found.task.intent !== task.intent) return fail('GUIDED_PUBLIC_SERVICE_DURABLE_TASK_MISMATCH');
      if (found.task.status === 'PREPARED') {
        const ref = found.task.preparedActionRef;
        if (ref?.kind !== preparationKind || ref?.adapter !== adapterId) {
          return fail('PUBLIC_SERVICE_PREPARATION_RECONCILIATION_CONFLICT');
        }
        return { ok: true, outcome: 'PUBLIC_SERVICE_PREPARATION_READY', task: found.task, preparation: ref, replay: true };
      }
      if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
        return fail('PUBLIC_SERVICE_TASK_NOT_STARTABLE');
      }
      const guideId = intentGuideMap[found.task.intent];
      const guide = getHeavyweightGuide(guideId);
      if (!validGuide(guide)) return fail('PUBLIC_SERVICE_GUIDE_UNAVAILABLE');
      const journeyId = journeyIdFor(found.task.taskId);
      let journey = await getJourney(journeyStore, actorId, journeyId);
      if (journey.ok) return reconcileTask({ actorId, task: found.task, journey: journey.journey, now });
      if (journey.code !== 'JOURNEY_NOT_FOUND') return fail('PUBLIC_SERVICE_JOURNEY_LOOKUP_PENDING', { retrySafe: true });
      const firstQuestion = questionFor(guide, 0);
      journey = await createJourney(journeyStore, {
        actorId, journeyId, taskId: found.task.taskId, capability: capabilityId,
        currentQuestion: firstQuestion,
        data: { adapter: adapterId, guideId, stepIndex: 0, answers: {} }
      }, now);
      if (!journey.ok && journey.code === 'JOURNEY_ALREADY_EXISTS') {
        journey = await getJourney(journeyStore, actorId, journeyId);
      }
      if (!journey.ok) return fail('PUBLIC_SERVICE_JOURNEY_CREATE_PENDING', { reason: journey.code, retrySafe: true });
      return reconcileTask({ actorId, task: found.task, journey: journey.journey, now });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.actorId !== actorId || journey.capability !== capabilityId ||
          journey.data?.adapter !== adapterId || journey.status !== 'ACTIVE' ||
          !supportedIntents.some((intent) => intentGuideMap[intent] === journey.data?.guideId)) {
        return fail('GUIDED_PUBLIC_SERVICE_JOURNEY_NOT_OWNED');
      }
      const durable = await getJourney(journeyStore, actorId, journey.journeyId);
      if (!durable.ok) return durable;
      const current = durable.journey;
      const guide = getHeavyweightGuide(current.data?.guideId);
      if (!validGuide(guide) || current.version !== journey.version ||
          current.currentQuestion?.questionId !== journey.currentQuestion?.questionId) {
        return fail('PUBLIC_SERVICE_QUESTION_STALE', { retrySafe: true });
      }
      const value = clean(answer, 500);
      const schema = resolveGuidedPublicServiceAnswerSchema(current, adapterId);
      if (!schema?.validate(value)) return fail('PUBLIC_SERVICE_ANSWER_REJECTED');
      const index = current.data.stepIndex;
      const step = guide.steps[index];
      const nextIndex = index + 1;
      const nextQuestion = questionFor(guide, nextIndex);
      const answers = { ...(current.data.answers || {}), [step.key]: value };
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: current.journeyId, expectedVersion: current.version,
        questionId: current.currentQuestion.questionId, answer: value,
        inboundEventId, validateAnswer: (candidate) => schema.validate(candidate),
        nextQuestion,
        nextData: { ...current.data, answers, stepIndex: nextQuestion ? nextIndex : index }
      }, now);
      if (!advanced.ok) {
        if (advanced.code === 'JOURNEY_VERSION_CONFLICT' || advanced.code === 'JOURNEY_QUESTION_VERSION_MISMATCH') {
          return fail('PUBLIC_SERVICE_ANSWER_RECONCILIATION_PENDING', { retrySafe: true });
        }
        return advanced;
      }
      const latestJourney = advanced.journey || (await getJourney(journeyStore, actorId, current.journeyId)).journey;
      if (!latestJourney) return fail('PUBLIC_SERVICE_JOURNEY_RELOAD_PENDING', { retrySafe: true });
      const latestTask = await getTask(taskStore, actorId, current.taskId);
      if (!latestTask.ok) return latestTask;
      return reconcileTask({ actorId, task: latestTask.task, journey: latestJourney, now });
    },

    async reconcile({ actorId, taskId, journeyId, now = Date.now() } = {}) {
      let task;
      if (taskId) {
        const found = await getTask(taskStore, actorId, taskId);
        if (!found.ok) return found;
        task = found.task;
      } else if (journeyId) {
        const foundJourney = await getJourney(journeyStore, actorId, journeyId);
        if (!foundJourney.ok) return foundJourney;
        const foundTask = await getTask(taskStore, actorId, foundJourney.journey.taskId);
        if (!foundTask.ok) return foundTask;
        task = foundTask.task;
      } else return fail('PUBLIC_SERVICE_RECONCILIATION_ID_REQUIRED');
      const foundJourney = await getJourney(journeyStore, actorId, journeyId || journeyIdFor(task.taskId));
      if (!foundJourney.ok) return foundJourney;
      return reconcileTask({ actorId, task, journey: foundJourney.journey, now });
    }
  });
}

export function resolveGuidedFinancialReferralAnswerSchema(journey) { return resolveGuidedPublicServiceAnswerSchema(journey, FINANCIAL_ADAPTER); }
export function resolveGuidedEducationApplicationAnswerSchema(journey) { return resolveGuidedPublicServiceAnswerSchema(journey, EDUCATION_ADAPTER); }
