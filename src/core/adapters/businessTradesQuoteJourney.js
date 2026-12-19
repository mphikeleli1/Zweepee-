/**
 * Core 2.0 owner-scoped trades quotation preparation journey.
 *
 * This prepares an unsent draft only. It never writes the legacy business
 * ledger, sends a document, contacts a customer, or executes an external action.
 * The existing TRADES Rule Book remains the deterministic question/validation
 * and calculator source; Core owns the durable task and encrypted journey.
 */
import { TRADES } from '../../lib/tradesRuleBook.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';

const ADAPTER = 'core.business-trades-quote.v1';
const PREPARED_KIND = 'BUSINESS_TRADES_QUOTE_DRAFT';
const CAPABILITY = 'business.administration';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const normalize = (value) => String(value || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');

function entityValue(task, type) {
  const entity = Array.isArray(task?.entities) ? task.entities.find((item) => item?.type === type) : null;
  return typeof entity?.value === 'string' ? entity.value.trim() : '';
}

// Only a canonical, validated Core entity may select this write-free preparation.
// Never inspect raw inbound text or fuzzy-match operation names here.
function isTradesQuoteTask(task) {
  return entityValue(task, 'business_operation') === 'CREATE_TRADES_QUOTE';
}

function questionFor(task, stepIndex, profile) {
  const definition = TRADES.problems[0].questions[stepIndex];
  if (!definition) return null;
  const state = { ctx: { profile } };
  const prompt = typeof definition.prompt === 'function' ? definition.prompt(state) : definition.prompt;
  return {
    questionId: 'business-trades-quote:' + task.taskId + ':' + stepIndex,
    text: prompt,
    answerContract: {
      type: 'free_text',
      minLength: definition.optional ? 0 : (definition.minLength || 1),
      maxLength: definition.maxLength || 3000,
      raw: definition.raw === true,
      optional: definition.optional === true
    }
  };
}

function validateAnswer(stepIndex, value) {
  const definition = TRADES.problems[0].questions[stepIndex];
  if (!definition || typeof value !== 'string') return false;
  const answer = value.trim();
  if (definition.optional && /^(skip|none|no|n\/a)$/i.test(answer)) return true;
  if (!definition.optional && answer.length < (definition.minLength || 1)) return false;
  if (answer.length > (definition.maxLength || 3000)) return false;
  if (typeof definition.validate === 'function') {
    try { if (definition.validate(answer)) return false; } catch (_) { return false; }
  }
  return true;
}

function cleanAnswer(stepIndex, value) {
  const definition = TRADES.problems[0].questions[stepIndex];
  const answer = String(value || '').trim();
  if (definition?.optional && /^(skip|none|no|n\/a)$/i.test(answer)) return '';
  return definition?.raw ? answer : answer.replace(/\s+/g, ' ');
}

export function resolveBusinessTradesQuoteAnswerSchema(journey) {
  if (!journey || journey.capability !== CAPABILITY || journey.data?.adapter !== ADAPTER ||
      journey.status !== 'ACTIVE' || !Number.isInteger(journey.data?.stepIndex)) return null;
  const stepIndex = journey.data.stepIndex;
  return Object.freeze({
    contract: journey.currentQuestion?.answerContract || null,
    validate: (value) => validateAnswer(stepIndex, value)
  });
}

export function createBusinessTradesQuoteJourneyAdapter({ taskStore, journeyStore, readAdapter } = {}) {
  if (!taskStore || !journeyStore || !readAdapter ||
      typeof readAdapter.start !== 'function' || typeof readAdapter.reconcile !== 'function') {
    throw new TypeError('Task/journey stores and the existing business read adapter are required');
  }

  const journeyIdFor = (taskId) => 'business-trades-quote-' + taskId;
  const profileFor = (task) => TRADES.contextFrom(
    (Array.isArray(task?.evidence) ? task.evidence : []).map((item) => item?.text || '').join(' ')
  ).profile;

  async function reconcileQuote({ actorId, task, journey, now = Date.now() } = {}) {
    if (!task || task.actorId !== actorId || task.capabilityId !== CAPABILITY ||
        task.intent !== 'BUSINESS_HELP' || !isTradesQuoteTask(task) ||
        !journey || journey.actorId !== actorId || journey.taskId !== task.taskId ||
        journey.capability !== CAPABILITY || journey.data?.adapter !== ADAPTER) {
      return fail('BUSINESS_TRADES_QUOTE_RECONCILIATION_IDENTITY_MISMATCH');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') {
      const ref = found.task.preparedActionRef;
      if (ref?.kind !== PREPARED_KIND || ref?.adapter !== ADAPTER || ref?.sent !== false) {
        return fail('BUSINESS_TRADES_QUOTE_PREPARATION_RECONCILIATION_CONFLICT');
      }
      return { ok: true, outcome: 'BUSINESS_TRADES_QUOTE_DRAFT_READY', task: found.task, draft: ref.draft, replay: true };
    }
    if (journey.status === 'ACTIVE') {
      if (!journey.currentQuestion) return fail('BUSINESS_TRADES_QUOTE_QUESTION_MISSING');
      if (found.task.status === 'PLANNED') {
        const waiting = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: found.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT',
          patch: { pendingQuestion: journey.currentQuestion }
        }, now);
        if (!waiting.ok) return fail('BUSINESS_TRADES_QUOTE_TASK_SYNC_PENDING', { reason: waiting.code, retrySafe: true });
        return { ok: true, outcome: 'BUSINESS_TRADES_QUOTE_INFORMATION_REQUIRED', task: waiting.task, journey };
      }
      if (found.task.status === 'WAITING_FOR_USER_INPUT') {
        return { ok: true, outcome: 'BUSINESS_TRADES_QUOTE_INFORMATION_REQUIRED', task: found.task, journey, replay: true };
      }
      return fail('BUSINESS_TRADES_QUOTE_TASK_STATE_CONFLICT');
    }
    if (journey.status !== 'COMPLETED' || !['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('BUSINESS_TRADES_QUOTE_JOURNEY_NOT_PREPARABLE');
    }
    const answers = isRecord(journey.data?.answers) ? journey.data.answers : {};
    let draft;
    try {
      draft = TRADES.problems[0].finish(answers, null, {});
    } catch (_) {
      return fail('BUSINESS_TRADES_QUOTE_DRAFT_BUILD_FAILED', { retrySafe: false });
    }
    if (typeof draft !== 'string' || !draft.includes('QUOTATION (DRAFT, not sent)')) {
      return fail('BUSINESS_TRADES_QUOTE_DRAFT_INVALID');
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: found.task.version,
      nextStatus: 'PREPARED',
      patch: {
        pendingQuestion: null,
        preparedActionRef: {
          kind: PREPARED_KIND, adapter: ADAPTER, draft,
          sent: false, externalAction: false, preparedAt: now
        }
      }
    }, now);
    if (!saved.ok) return fail('BUSINESS_TRADES_QUOTE_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
    return { ok: true, outcome: 'BUSINESS_TRADES_QUOTE_DRAFT_READY', task: saved.task, draft };
  }

  async function startQuote({ actorId, task, now = Date.now() } = {}) {
    if (!actorId || task?.actorId !== actorId || task?.capabilityId !== CAPABILITY ||
        task?.intent !== 'BUSINESS_HELP' || !task?.taskId || !isTradesQuoteTask(task)) {
      return fail('INVALID_BUSINESS_TRADES_QUOTE_TASK');
    }
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.actorId !== actorId || found.task.capabilityId !== CAPABILITY ||
        found.task.intent !== 'BUSINESS_HELP' || !isTradesQuoteTask(found.task)) {
      return fail('BUSINESS_TRADES_QUOTE_DURABLE_TASK_MISMATCH');
    }
    if (found.task.status === 'PREPARED') {
      const ref = found.task.preparedActionRef;
      if (ref?.kind !== PREPARED_KIND || ref?.adapter !== ADAPTER || ref?.sent !== false) {
        return fail('BUSINESS_TRADES_QUOTE_PREPARATION_RECONCILIATION_CONFLICT');
      }
      return { ok: true, outcome: 'BUSINESS_TRADES_QUOTE_DRAFT_READY', task: found.task, draft: ref.draft, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('BUSINESS_TRADES_QUOTE_TASK_NOT_STARTABLE');
    }
    const journeyId = journeyIdFor(found.task.taskId);
    let result = await getJourney(journeyStore, actorId, journeyId);
    if (result.ok) return reconcileQuote({ actorId, task: found.task, journey: result.journey, now });
    if (result.code !== 'JOURNEY_NOT_FOUND') return fail('BUSINESS_TRADES_QUOTE_JOURNEY_LOOKUP_PENDING', { retrySafe: true });

    const trade = entityValue(found.task, 'trade');
    const questions = TRADES.problems[0].questions;
    const tradeIsUsable = Boolean(trade) && !questions[0].validate(trade);
    const answers = tradeIsUsable ? { trade } : {};
    const stepIndex = tradeIsUsable ? 1 : 0; // Ask for the trade if the extracted value fails the Rule Book validator.
    const created = await createJourney(journeyStore, {
      actorId, journeyId, taskId: found.task.taskId, capability: CAPABILITY,
      currentQuestion: questionFor(found.task, stepIndex, profileFor(found.task)),
      data: { adapter: ADAPTER, stepIndex, answers, profile: profileFor(found.task) }
    }, now);
    if (!created.ok && created.code === 'JOURNEY_ALREADY_EXISTS') {
      result = await getJourney(journeyStore, actorId, journeyId);
      if (result.ok) return reconcileQuote({ actorId, task: found.task, journey: result.journey, now });
    }
    if (!created.ok) return fail('BUSINESS_TRADES_QUOTE_JOURNEY_CREATE_PENDING', { reason: created.code, retrySafe: true });
    return reconcileQuote({ actorId, task: found.task, journey: created.journey, now });
  }

  return Object.freeze({
    capabilityId: CAPABILITY,
    supportedIntents: Object.freeze(['BUSINESS_HELP']),
    async start(args = {}) {
      const task = args.task;
      if (isTradesQuoteTask(task)) return startQuote(args);
      return readAdapter.start(args);
    },
    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (journey?.data?.adapter !== ADAPTER) return readAdapter.advance({ actorId, journey, answer, inboundEventId, now });
      if (!journey || journey.actorId !== actorId || journey.capability !== CAPABILITY ||
          journey.status !== 'ACTIVE' || !Number.isInteger(journey.data.stepIndex)) {
        return fail('BUSINESS_TRADES_QUOTE_JOURNEY_NOT_OWNED');
      }
      const durable = await getJourney(journeyStore, actorId, journey.journeyId);
      if (!durable.ok) return durable;
      const current = durable.journey;
      const stepIndex = current.data.stepIndex;
      if (current.version !== journey.version || current.currentQuestion?.questionId !== journey.currentQuestion?.questionId) {
        return fail('BUSINESS_TRADES_QUOTE_QUESTION_STALE', { retrySafe: true });
      }
      if (!validateAnswer(stepIndex, answer)) return fail('BUSINESS_TRADES_QUOTE_ANSWER_REJECTED');
      const value = cleanAnswer(stepIndex, answer);
      const answers = { ...current.data.answers, [TRADES.problems[0].questions[stepIndex].key]: value };
      const nextIndex = stepIndex + 1;
      const nextQuestion = questionFor(
        { taskId: current.taskId }, nextIndex, current.data.profile || 'TRADE'
      );
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: current.journeyId, expectedVersion: current.version,
        questionId: current.currentQuestion.questionId, answer: value, inboundEventId,
        validateAnswer: (candidate) => validateAnswer(stepIndex, candidate),
        nextQuestion,
        nextData: { ...current.data, answers, stepIndex: nextQuestion ? nextIndex : stepIndex }
      }, now);
      if (!advanced.ok) {
        if (['JOURNEY_VERSION_CONFLICT', 'JOURNEY_QUESTION_VERSION_MISMATCH'].includes(advanced.code)) {
          return fail('BUSINESS_TRADES_QUOTE_ANSWER_RECONCILIATION_PENDING', { retrySafe: true });
        }
        return advanced;
      }
      const latest = advanced.journey || (await getJourney(journeyStore, actorId, current.journeyId)).journey;
      if (!latest) return fail('BUSINESS_TRADES_QUOTE_JOURNEY_RELOAD_PENDING', { retrySafe: true });
      const foundTask = await getTask(taskStore, actorId, current.taskId);
      if (!foundTask.ok) return foundTask;
      return reconcileQuote({ actorId, task: foundTask.task, journey: latest, now });
    },
    async reconcile({ actorId, taskId, journeyId, now = Date.now() } = {}) {
      if (!actorId || (!taskId && !journeyId)) return fail('BUSINESS_TRADES_QUOTE_RECONCILIATION_ID_REQUIRED');
      let task;
      if (taskId) {
        const found = await getTask(taskStore, actorId, taskId);
        if (!found.ok) return found;
        task = found.task;
      } else {
        const foundJourney = await getJourney(journeyStore, actorId, journeyId);
        if (!foundJourney.ok) return foundJourney;
        const foundTask = await getTask(taskStore, actorId, foundJourney.journey.taskId);
        if (!foundTask.ok) return foundTask;
        task = foundTask.task;
      }
      if (!isTradesQuoteTask(task)) return readAdapter.reconcile({ actorId, taskId: task.taskId, now });
      const foundJourney = await getJourney(journeyStore, actorId, journeyId || journeyIdFor(task.taskId));
      if (!foundJourney.ok) return foundJourney;
      return reconcileQuote({ actorId, task, journey: foundJourney.journey, now });
    }
  });
}
