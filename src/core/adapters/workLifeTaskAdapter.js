/**
 * Universal WorkLife intake and preparation adapter for Core 2.0.
 *
 * It owns no identity, vault, approval, execution, portal or recovery engine.
 * It persists the user's working-life request as a normal Core task/journey.
 * Actual filing remains with the shared Core execution and official handoff.
 */
import { createJourney, getJourney, advanceJourney, resumeJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { WORKLIFE_INTENT_STEPS, isWorkLifeIntent } from '../workLife/workLifeOperations.js';

const ADAPTER = 'core.worklife-intake.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const MAX_ANSWER = 2400;

function initialAnswers(task, steps) {
  const answers = {};
  const entities = Array.isArray(task?.entities) ? task.entities : [];
  for (const step of steps) {
    const entity = entities.find((item) =>
      String(item?.type || '').trim().toLowerCase() === step.key.toLowerCase());
    const value = typeof entity?.value === 'string' ? entity.value.trim() : '';
    if (value && value.length <= MAX_ANSWER) answers[step.key] = value;
  }
  return answers;
}

function nextMissing(steps, answers) {
  return steps.findIndex((step) => !answers[step.key]);
}

function questionFor(intent, step) {
  return {
    questionId: 'worklife:' + intent.toLowerCase() + ':' + step.key,
    text: step.question,
    answerContract: { type: 'free_text', maxLength: MAX_ANSWER }
  };
}

function buildPreparedAction(task, answers, now) {
  return {
    kind: 'WORKLIFE_PREPARATION',
    version: 1,
    intent: task.intent,
    capabilityId: 'employment.worklife',
    sourceTaskId: task.taskId,
    answers,
    preparationStatus: 'PREPARED',
    submissionStatus: 'NOT_SUBMITTED',
    authorityResolution: 'REQUIRED_BEFORE_EXTERNAL_ACTION',
    integrationState: 'NOT_ASSESSED',
    createdAt: now
  };
}

export function resolveWorkLifeAnswerSchema(journey) {
  if (journey?.capability !== 'employment.worklife' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const contract = journey.currentQuestion.answerContract;
  return {
    contract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 &&
        answer.trim().length <= (contract?.maxLength || MAX_ANSWER);
    }
  };
}

export function createWorkLifeTaskAdapter({ taskStore, journeyStore } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');

  async function syncTaskQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('WORKLIFE_TASK_STATE_CONFLICT');
    }
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, answers, now) {
    const preparedActionRef = buildPreparedAction(task, answers, now);
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED' &&
        found.task.preparedActionRef?.kind === 'WORKLIFE_PREPARATION') {
      return { ok: true, outcome: 'WORKLIFE_REQUEST_ALREADY_PREPARED', task: found.task, replay: true };
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef,
        confirmedInputs: Object.entries(answers).map(([key, value]) => ({ key, value }))
      }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'WORKLIFE_REQUEST_PREPARED', task: saved.task, preparedActionRef }
      : fail('WORKLIFE_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'employment.worklife',
    supportedIntents: Object.freeze(Object.keys(WORKLIFE_INTENT_STEPS)),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId ||
          task.capabilityId !== this.capabilityId ||
          !this.supportedIntents.includes(task.intent) || !isWorkLifeIntent(task.intent)) {
        return fail('INVALID_WORKLIFE_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED' &&
          found.task.preparedActionRef?.kind === 'WORKLIFE_PREPARATION') {
        return { ok: true, outcome: 'WORKLIFE_REQUEST_ALREADY_PREPARED', task: found.task, replay: true };
      }

      const journeyId = 'worklife-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (!existing.ok && existing.code !== 'JOURNEY_NOT_FOUND') {
        return fail('WORKLIFE_JOURNEY_LOOKUP_PENDING', { reason: existing.code, retrySafe: true });
      }
      if (existing.ok) {
        const journey = existing.journey;
        if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
            journey.data?.adapter !== ADAPTER) return fail('WORKLIFE_JOURNEY_IDENTITY_CONFLICT');
        if (journey.status === 'PARKED') {
          if (typeof journeyStore.listByActor !== 'function') return fail('WORKLIFE_RESUME_STATE_UNAVAILABLE', { retrySafe: true });
          let actorJourneys;
          try { actorJourneys = await journeyStore.listByActor(actorId); }
          catch (_) { return fail('WORKLIFE_RESUME_STATE_UNAVAILABLE', { retrySafe: true }); }
          if (!Array.isArray(actorJourneys) ||
              actorJourneys.some((item) => item.actorId === actorId && item.status === 'ACTIVE')) {
            return fail('WORKLIFE_ANOTHER_JOURNEY_ACTIVE', { retrySafe: true });
          }
          const resumed = await resumeJourney(journeyStore, {
            actorId, journeyId, resumingTaskId: journey.interruptedByTaskId
          }, now);
          if (!resumed.ok) return resumed;
          const synced = await syncTaskQuestion(actorId, task.taskId, resumed.journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'WORKLIFE_INTAKE_RESUMED', task: synced.task, journey: resumed.journey, replay: true }
            : fail('WORKLIFE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
        }
        if (journey.status !== 'ACTIVE') return fail('WORKLIFE_JOURNEY_NOT_ACTIVE');
        const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'WORKLIFE_INTAKE_RESUMED', task: synced.task, journey, replay: true }
          : fail('WORKLIFE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }

      const steps = WORKLIFE_INTENT_STEPS[task.intent];
      const answers = initialAnswers(task, steps);
      const index = nextMissing(steps, answers);
      if (index < 0) return prepare(actorId, found.task, answers, now);

      const question = questionFor(task.intent, steps[index]);
      const created = await createJourney(journeyStore, {
        actorId, journeyId, taskId: task.taskId, capability: this.capabilityId,
        currentQuestion: question,
        data: { adapter: ADAPTER, intent: task.intent, stepIndex: index, answers }
      }, now);
      if (!created.ok) return created;
      const synced = await syncTaskQuestion(actorId, task.taskId, question, now);
      return synced.ok
        ? { ok: true, outcome: 'WORKLIFE_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
        : fail('WORKLIFE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') {
        return fail('WORKLIFE_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveWorkLifeAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('WORKLIFE_ANSWER_REJECTED');

      const steps = WORKLIFE_INTENT_STEPS[journey.data.intent];
      const index = journey.data.stepIndex;
      const step = steps?.[index];
      if (!step) return fail('WORKLIFE_STEP_NOT_FOUND');
      const answers = { ...journey.data.answers, [step.key]: String(answer).trim() };
      const nextIndex = nextMissing(steps, answers);
      const nextQuestion = nextIndex < 0 ? null : questionFor(journey.data.intent, steps[nextIndex]);
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: String(answer).trim(),
        inboundEventId, validateAnswer: schema.validate,
        nextQuestion,
        nextData: { adapter: ADAPTER, intent: journey.data.intent,
          stepIndex: nextIndex < 0 ? steps.length : nextIndex, answers }
      }, now);
      if (!advanced.ok) return advanced;
      const authoritativeJourney = advanced.journey;
      if (authoritativeJourney?.status === 'ACTIVE' && authoritativeJourney.currentQuestion) {
        const synced = await syncTaskQuestion(actorId, journey.taskId, authoritativeJourney.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'WORKLIFE_INFORMATION_REQUIRED',
              journey: authoritativeJourney, task: synced.task, replay: advanced.replay === true }
          : fail('WORKLIFE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (authoritativeJourney?.status === 'COMPLETED') {
        const savedAnswers = authoritativeJourney.data?.answers;
        if (!savedAnswers || typeof savedAnswers !== 'object') {
          return fail('WORKLIFE_RECONCILIATION_EVIDENCE_UNAVAILABLE', { retrySafe: true });
        }
        return prepare(actorId, taskResult.task, savedAnswers, now);
      }
      return fail('WORKLIFE_JOURNEY_STATE_UNEXPECTED', { retrySafe: true });
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) {
        return fail('WORKLIFE_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      if (journey.status === 'ACTIVE') {
        const synced = await syncTaskQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'WORKLIFE_TASK_STATE_RECONCILED', task: synced.task }
          : fail('WORKLIFE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status === 'COMPLETED' && journey.data?.answers) {
        const task = await getTask(taskStore, actorId, journey.taskId);
        if (!task.ok) return task;
        return prepare(actorId, task.task, journey.data.answers, now);
      }
      return fail('WORKLIFE_RECONCILIATION_EVIDENCE_UNAVAILABLE');
    }
  });
}
