/**
 * Core 2.0 South African legal-navigation preparation adapter.
 * It organises facts and identifies official support routes; it gives no legal
 * advice, represents nobody, and never files or contacts a third party.
 */
import { getHeavyweightGuide } from '../../lib/heavyweightGuides.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.legal-navigation-preparation.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const guide = () => getHeavyweightGuide('LEGAL');
const questionFor = (index) => {
  const step = guide()?.steps?.[index];
  return step ? {
    questionId: 'legal-navigation:' + step.key,
    text: step.question,
    answerContract: { type: 'free_text', maxLength: 1200 }
  } : null;
};

export function resolveLegalNavigationAnswerSchema(journey) {
  if (journey?.capability !== 'services.legal_navigation' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const maxLength = journey.currentQuestion.answerContract?.maxLength || 1200;
  return {
    contract: journey.currentQuestion.answerContract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 &&
        answer.trim().length <= maxLength;
    }
  };
}

export function createLegalNavigationTaskAdapter({ taskStore, journeyStore } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');

  async function syncQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('LEGAL_NAVIGATION_TASK_STATE_CONFLICT');
    }
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, answers, now) {
    const currentGuide = guide();
    if (!currentGuide || !currentGuide.officialUrl?.startsWith('https://')) {
      return fail('LEGAL_NAVIGATION_OFFICIAL_ROUTE_UNAVAILABLE');
    }
    const prepared = {
      kind: 'SOUTH_AFRICAN_LEGAL_SUPPORT_PREPARATION',
      officialUrl: currentGuide.officialUrl,
      checklist: currentGuide.checklist,
      nextStep: currentGuide.nextStep,
      answers,
      legalAdviceProvided: false,
      representationProvided: false,
      submissionStatus: 'NOT_SUBMITTED',
      providerConnected: false
    };
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') {
      return { ok: true, outcome: 'LEGAL_NAVIGATION_PACK_ALREADY_PREPARED', task: found.task, replay: true };
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef: prepared,
        confirmedInputs: Object.entries(answers).map(([key, value]) => ({ key, value }))
      }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'LEGAL_SUPPORT_PACK_PREPARED', task: saved.task, preparation: prepared }
      : fail('LEGAL_NAVIGATION_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'services.legal_navigation',
    supportedIntents: Object.freeze(['LEGAL_HELP']),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId ||
          task.capabilityId !== this.capabilityId || !this.supportedIntents.includes(task.intent)) {
        return fail('INVALID_LEGAL_NAVIGATION_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'LEGAL_NAVIGATION_PACK_ALREADY_PREPARED', task: found.task, replay: true };
      }
      const journeyId = 'legal-navigation-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (existing.ok) {
        if (existing.journey.taskId !== task.taskId ||
            existing.journey.capability !== this.capabilityId ||
            existing.journey.data?.adapter !== ADAPTER) return fail('LEGAL_NAVIGATION_JOURNEY_IDENTITY_CONFLICT');
        if (existing.journey.status === 'ACTIVE') {
          const synced = await syncQuestion(actorId, task.taskId, existing.journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'LEGAL_NAVIGATION_RESUMED', task: synced.task, journey: existing.journey, replay: true }
            : fail('LEGAL_NAVIGATION_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
        }
        return fail('LEGAL_NAVIGATION_JOURNEY_NOT_ACTIVE');
      }
      const currentQuestion = questionFor(0);
      if (!currentQuestion) return fail('LEGAL_NAVIGATION_GUIDE_HAS_NO_INTAKE_STEPS');
      const created = await createJourney(journeyStore, {
        actorId, journeyId, taskId: task.taskId,
        capability: this.capabilityId, currentQuestion,
        data: { adapter: ADAPTER, stepIndex: 0, answers: {} }
      }, now);
      if (!created.ok) return created;
      const synced = await syncQuestion(actorId, task.taskId, currentQuestion, now);
      return synced.ok
        ? { ok: true, outcome: 'LEGAL_NAVIGATION_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
        : fail('LEGAL_NAVIGATION_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') {
        return fail('LEGAL_NAVIGATION_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveLegalNavigationAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('LEGAL_NAVIGATION_ANSWER_REJECTED');
      const currentGuide = guide();
      const step = currentGuide?.steps?.[journey.data.stepIndex];
      if (!step) return fail('LEGAL_NAVIGATION_STEP_NOT_FOUND');
      const answers = { ...journey.data.answers, [step.key]: answer.trim() };
      const nextIndex = journey.data.stepIndex + 1;
      const nextQuestion = questionFor(nextIndex);
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: answer.trim(),
        inboundEventId, validateAnswer: schema.validate, nextQuestion,
        nextData: { adapter: ADAPTER, stepIndex: nextIndex, answers }
      }, now);
      if (!advanced.ok) return advanced;
      if (nextQuestion) {
        const synced = await syncQuestion(actorId, journey.taskId, nextQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'LEGAL_NAVIGATION_INFORMATION_REQUIRED', journey: advanced.journey, task: synced.task }
          : fail('LEGAL_NAVIGATION_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      return prepare(actorId, taskResult.task, answers, now);
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) {
        return fail('LEGAL_NAVIGATION_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      if (journey.status === 'ACTIVE') {
        const synced = await syncQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'LEGAL_NAVIGATION_TASK_STATE_RECONCILED', task: synced.task }
          : fail('LEGAL_NAVIGATION_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status !== 'COMPLETED') return fail('LEGAL_NAVIGATION_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return task;
      if (task.task.status === 'PREPARED') {
        return { ok: true, outcome: 'LEGAL_NAVIGATION_PACK_ALREADY_PREPARED', task: task.task, replay: true };
      }
      if (task.task.status !== 'WAITING_FOR_USER_INPUT') return fail('LEGAL_NAVIGATION_TASK_RECONCILIATION_CONFLICT');
      return prepare(actorId, task.task, journey.data.answers, now);
    }
  });
}
