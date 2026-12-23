/**
 * Core 2.0 public tender intake adapter.
 *
 * Owns no parallel task, journey, approval, vault, execution or provider engine.
 * Uses the shared Core task/journey stores and remains preparation-only until
 * official source and submission connectors are independently verified.
 */
import { createJourney, getJourney, advanceJourney, resumeJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { TENDER_INTENT_STEPS, isTenderIntent } from '../procurement/tenderOperations.js';
import { rankTenderMatches } from '../procurement/tenderMatching.js';
import { assessTenderSupplierReadiness } from '../procurement/tenderReadiness.js';
import { buildTenderBidPack } from '../procurement/tenderBidPack.js';

const ADAPTER = 'core.public-tenders.v1';
const MAX_ANSWER = 1800;
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

function initialAnswers(task, steps) {
  const answers = {};
  for (const step of steps) {
    const entity = (Array.isArray(task?.entities) ? task.entities : []).find((item) =>
      String(item?.type || '').toLowerCase() === step.key.toLowerCase());
    const value = typeof entity?.value === 'string' ? entity.value.trim() : '';
    if (value && value.length <= MAX_ANSWER) {
      const normalized = step.allowedValues ? value.toUpperCase() : value;
      if (!step.allowedValues || step.allowedValues.includes(normalized)) answers[step.key] = normalized;
    }
  }
  return answers;
}
const nextMissing = (steps, answers) => steps.findIndex((step) => !answers[step.key]);
const questionFor = (intent, step) => ({
  questionId: 'tenders:' + intent.toLowerCase() + ':' + step.key,
  text: step.question,
  answerContract: step.allowedValues
    ? { type: 'choice', allowedValues: step.allowedValues }
    : { type: 'free_text', maxLength: MAX_ANSWER }
});

export function resolveTenderAnswerSchema(journey) {
  if (journey?.capability !== 'procurement.public_tenders' ||
      journey.data?.adapter !== ADAPTER || !journey.currentQuestion) return null;
  const contract = journey.currentQuestion.answerContract;
  return {
    contract,
    validate(answer) {
      if (contract?.type === 'choice') return typeof answer === 'string' && Array.isArray(contract.allowedValues) && contract.allowedValues.includes(answer.trim().toUpperCase());
      return typeof answer === 'string' && answer.trim().length > 0 &&
        answer.trim().length <= (contract?.maxLength || MAX_ANSWER);
    }
  };
}

export function createTenderTaskAdapter({ taskStore, journeyStore, tenderSearchClient = null } = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');
  if (tenderSearchClient !== null && typeof tenderSearchClient.search !== 'function') {
    throw new TypeError('Tender search client must expose search()');
  }

  async function syncTaskQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('TENDER_TASK_STATE_CONFLICT');
    }
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, answers, now) {
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED' &&
        found.task.preparedActionRef?.kind === 'PUBLIC_TENDER_INTAKE') {
      return { ok: true, outcome: 'TENDER_INTAKE_ALREADY_CAPTURED', task: found.task, replay: true };
    }
    let sourceSearch = null;
    let sourceLookup = null;
    let sourceFailure = null;
    if (task.intent === 'PUBLIC_TENDER_DISCOVERY') {
      if (!tenderSearchClient) sourceFailure = fail('TENDER_SOURCE_NOT_CONFIGURED', { retrySafe: true });
      else {
        try {
          sourceSearch = await tenderSearchClient.search({
            workScope: answers.work_scope,
            industryCategory: answers.industry_category,
            operatingLocation: answers.operating_location,
            limit: 20
          });
          if (sourceSearch?.ok === true && Array.isArray(sourceSearch.results)) {
            sourceSearch = {
              ...sourceSearch,
              results: rankTenderMatches(sourceSearch.results, {
                workScope: answers.work_scope,
                industryCategory: answers.industry_category,
                operatingLocation: answers.operating_location
              })
            };
          }
        } catch (_) {
          sourceSearch = null;
        }
      }
      if (!sourceSearch?.ok) sourceFailure = fail('TENDER_SOURCE_UNAVAILABLE', {
        reason: sourceSearch?.code || 'SOURCE_SEARCH_FAILED', retrySafe: true
      });
    } else if (['PUBLIC_TENDER_BID_PREPARATION', 'PUBLIC_TENDER_STATUS'].includes(task.intent)) {
      if (!tenderSearchClient || typeof tenderSearchClient.lookupReference !== 'function') {
        sourceFailure = fail('TENDER_REFERENCE_SOURCE_NOT_CONFIGURED', { retrySafe: true });
      } else {
        try {
          sourceLookup = await tenderSearchClient.lookupReference(answers.tender_reference);
        } catch (_) {
          sourceLookup = null;
        }
        if (!sourceLookup?.ok) sourceFailure = fail('TENDER_REFERENCE_SOURCE_UNAVAILABLE', {
          reason: sourceLookup?.code || 'REFERENCE_LOOKUP_FAILED', retrySafe: true
        });
      }
    }
    const supplierReadiness = task.intent === 'PUBLIC_TENDER_BID_PREPARATION'
      ? assessTenderSupplierReadiness({
          declarations: answers,
          sourceDocuments: sourceLookup?.tender?.documents || []
        }) : null;
    const bidPack = task.intent === 'PUBLIC_TENDER_BID_PREPARATION' && sourceLookup?.found === true
      ? buildTenderBidPack({ tender: sourceLookup.tender, answers, supplierReadiness }) : null;
    const preparedActionRef = {
      kind: 'PUBLIC_TENDER_INTAKE',
      version: 1,
      intent: task.intent,
      capabilityId: 'procurement.public_tenders',
      sourceTaskId: task.taskId,
      answers,
      preparationStatus: sourceFailure ? 'SOURCE_RETRY_REQUIRED'
        : task.intent === 'PUBLIC_TENDER_BID_PREPARATION' && sourceLookup?.found !== true
          ? 'REFERENCE_REQUIRES_OFFICIAL_VERIFICATION' : 'INTAKE_CAPTURED_ONLY',
      sourceState: sourceFailure ? 'SOURCE_UNAVAILABLE'
        : sourceSearch ? 'PUBLIC_SOURCE_QUERIED'
          : sourceLookup ? (sourceLookup.found === true ? 'REFERENCE_FOUND_IN_SOURCE' : 'REFERENCE_NOT_FOUND_IN_SOURCE')
            : 'NOT_ASSESSED',
      sourceFailure: sourceFailure ? { code: sourceFailure.code, retrySafe: true } : null,
      sourceSearch,
      sourceLookup,
      supplierReadiness,
      bidPack,
      listingVerification: sourceFailure ? 'SOURCE_UNAVAILABLE'
        : sourceLookup?.found === false ? 'REFERENCE_NOT_FOUND_IN_TREASURY_FEED'
          : 'OFFICIAL_NOTICE_REVIEW_REQUIRED',
      statusVerification: task.intent === 'PUBLIC_TENDER_STATUS'
        ? (sourceFailure ? 'SOURCE_UNAVAILABLE' : sourceLookup?.found === true ? 'SOURCE_SNAPSHOT_ONLY' : 'NOT_FOUND_IN_TREASURY_FEED')
        : 'NOT_REQUESTED',
      submissionStatus: 'NOT_SUBMITTED',
      createdAt: now
    };
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        preparedActionRef,
        confirmedInputs: Object.entries(answers).map(([key, value]) => ({ key, value }))
      }
    }, now);
    return saved.ok
      ? { ok: true, outcome: sourceFailure ? sourceFailure.code
          : preparedActionRef.preparationStatus === 'REFERENCE_REQUIRES_OFFICIAL_VERIFICATION'
          ? 'TENDER_REFERENCE_REQUIRES_OFFICIAL_VERIFICATION'
          : task.intent === 'PUBLIC_TENDER_STATUS' && sourceLookup?.found !== true
            ? 'TENDER_REFERENCE_NOT_FOUND_IN_FEED' : 'TENDER_INTAKE_CAPTURED',
          task: saved.task, preparedActionRef }
      : fail('TENDER_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'procurement.public_tenders',
    supportedIntents: Object.freeze(Object.keys(TENDER_INTENT_STEPS)),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId ||
          task.capabilityId !== this.capabilityId ||
          !this.supportedIntents.includes(task.intent) || !isTenderIntent(task.intent)) {
        return fail('INVALID_TENDER_TASK');
      }
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED' &&
          found.task.preparedActionRef?.kind === 'PUBLIC_TENDER_INTAKE') {
        return { ok: true, outcome: 'TENDER_INTAKE_ALREADY_CAPTURED', task: found.task, replay: true };
      }
      const journeyId = 'tender-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (!existing.ok && existing.code !== 'JOURNEY_NOT_FOUND') {
        return fail('TENDER_JOURNEY_LOOKUP_PENDING', { reason: existing.code, retrySafe: true });
      }
      if (existing.ok) {
        const journey = existing.journey;
        if (journey.taskId !== task.taskId || journey.capability !== this.capabilityId ||
            journey.data?.adapter !== ADAPTER) return fail('TENDER_JOURNEY_IDENTITY_CONFLICT');
        if (journey.status === 'PARKED') {
          if (typeof journeyStore.listByActor !== 'function') return fail('TENDER_RESUME_STATE_UNAVAILABLE', { retrySafe: true });
          let actorJourneys;
          try { actorJourneys = await journeyStore.listByActor(actorId); }
          catch (_) { return fail('TENDER_RESUME_STATE_UNAVAILABLE', { retrySafe: true }); }
          if (!Array.isArray(actorJourneys) ||
              actorJourneys.some((item) => item.actorId === actorId && item.status === 'ACTIVE')) {
            return fail('TENDER_ANOTHER_JOURNEY_ACTIVE', { retrySafe: true });
          }
          const resumed = await resumeJourney(journeyStore, {
            actorId, journeyId, resumingTaskId: journey.interruptedByTaskId
          }, now);
          if (!resumed.ok) return resumed;
          const synced = await syncTaskQuestion(actorId, task.taskId, resumed.journey.currentQuestion, now);
          return synced.ok
            ? { ok: true, outcome: 'TENDER_INTAKE_RESUMED', task: synced.task, journey: resumed.journey, replay: true }
            : fail('TENDER_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
        }
        if (journey.status !== 'ACTIVE') return fail('TENDER_JOURNEY_NOT_ACTIVE');
        const synced = await syncTaskQuestion(actorId, task.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TENDER_INTAKE_RESUMED', task: synced.task, journey, replay: true }
          : fail('TENDER_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      const steps = TENDER_INTENT_STEPS[task.intent];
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
        ? { ok: true, outcome: 'TENDER_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
        : fail('TENDER_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') {
        return fail('TENDER_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveTenderAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('TENDER_ANSWER_REJECTED');
      const steps = TENDER_INTENT_STEPS[journey.data.intent];
      const index = journey.data.stepIndex;
      const step = steps?.[index];
      if (!step) return fail('TENDER_STEP_NOT_FOUND');
      const normalizedAnswer = schema.contract?.type === 'choice' ? String(answer).trim().toUpperCase() : String(answer).trim();
      const answers = { ...journey.data.answers, [step.key]: normalizedAnswer };
      const nextIndex = nextMissing(steps, answers);
      const nextQuestion = nextIndex < 0 ? null : questionFor(journey.data.intent, steps[nextIndex]);
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: normalizedAnswer,
        inboundEventId, validateAnswer: schema.validate, nextQuestion,
        nextData: { adapter: ADAPTER, intent: journey.data.intent,
          stepIndex: nextIndex < 0 ? steps.length : nextIndex, answers }
      }, now);
      if (!advanced.ok) return advanced;
      if (advanced.journey?.status === 'ACTIVE' && advanced.journey.currentQuestion) {
        const synced = await syncTaskQuestion(actorId, journey.taskId, advanced.journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TENDER_INFORMATION_REQUIRED', journey: advanced.journey, task: synced.task, replay: advanced.replay === true }
          : fail('TENDER_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (advanced.journey?.status === 'COMPLETED') {
        const savedAnswers = advanced.journey.data?.answers;
        if (!savedAnswers || typeof savedAnswers !== 'object') return fail('TENDER_RECONCILIATION_EVIDENCE_UNAVAILABLE', { retrySafe: true });
        return prepare(actorId, taskResult.task, savedAnswers, now);
      }
      return fail('TENDER_JOURNEY_STATE_UNEXPECTED', { retrySafe: true });
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) {
        return fail('TENDER_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      if (journey.status === 'ACTIVE') {
        const synced = await syncTaskQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'TENDER_TASK_STATE_RECONCILED', task: synced.task }
          : fail('TENDER_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status === 'COMPLETED' && journey.data?.answers) {
        const task = await getTask(taskStore, actorId, journey.taskId);
        if (!task.ok) return task;
        return prepare(actorId, task.task, journey.data.answers, now);
      }
      return fail('TENDER_RECONCILIATION_EVIDENCE_UNAVAILABLE');
    }
  });
}
