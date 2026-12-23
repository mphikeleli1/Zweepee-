/**
 * Core-native Marketplace intake and preparation journey.
 *
 * This is deliberately preparation-only: it captures a buyer request or seller
 * draft/request in durable actor-owned Core Marketplace records. It does not publish listings,
 * expose seller contact details, negotiate, take payment, or arrange delivery.
 * Publication requires a separately consumed, listing-bound Core approval.
 * Enquiries and messages are actor-scoped and durable; no contact details are exposed.
 */
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.marketplace-preparation.v1';
const CAPABILITY = 'commerce.marketplace';
const INTENTS = Object.freeze(['SELL_ITEM', 'BUY_USED_ITEM']);
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

const readEntity = (task, aliases) => {
  const entity = (Array.isArray(task?.entities) ? task.entities : []).find((item) =>
    aliases.includes(String(item?.type || '').toLowerCase()));
  if (typeof entity?.value !== 'string') return '';
  return entity.value.trim().slice(0, 500);
};

const stepsFor = (intent) => intent === 'SELL_ITEM'
  ? [
      ['item', 'What item are you selling? Include the make, model or important details.'],
      ['condition', 'What condition is it in? Be specific about any faults or damage.'],
      ['price', 'What price are you asking in rand?'],
      ['location', 'Which suburb or town is the item in?']
    ]
  : [
      ['item', 'What used item are you looking for? Include the make, model or important details.'],
      ['condition', 'What condition would you accept?'],
      ['budget', 'What is your maximum budget in rand?'],
      ['location', 'Which suburb or town should the search cover?']
    ];

const questionFor = (intent, index) => {
  const step = stepsFor(intent)[index];
  return step ? {
    questionId: 'marketplace:' + intent.toLowerCase() + ':' + step[0],
    text: step[1],
    answerContract: { type: 'free_text', maxLength: 500 }
  } : null;
};

export function resolveMarketplacePreparationAnswerSchema(journey) {
  if (journey?.capability !== CAPABILITY || journey.data?.adapter !== ADAPTER ||
      !journey.currentQuestion) return null;
  const maxLength = journey.currentQuestion.answerContract?.maxLength || 500;
  return {
    contract: journey.currentQuestion.answerContract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 &&
        answer.trim().length <= maxLength;
    }
  };
}

export function createMarketplacePreparationTaskAdapter({ taskStore, journeyStore, marketplaceStore } = {}) {
  if (!taskStore || !journeyStore || !marketplaceStore) throw new TypeError('Core task, journey and Marketplace stores are required');

  async function syncQuestion(actorId, taskId, question, now) {
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(found.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: found.task, replay: true };
    }
    if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(found.task.status)) {
      return fail('MARKETPLACE_TASK_STATE_CONFLICT');
    }
    return transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
  }

  async function prepare(actorId, task, answers, now) {
    const intent = task.intent;
    const record = intent === 'SELL_ITEM'
      ? await marketplaceStore.createSellerDraft({
          actorId, taskId: task.taskId, item: answers.item,
          description: answers.item, condition: answers.condition,
          price: answers.price, locality: answers.location
        }, now)
      : await marketplaceStore.createBuyerRequest({
          actorId, taskId: task.taskId, itemQuery: answers.item,
          condition: answers.condition, budget: answers.budget,
          locality: answers.location
        }, now);
    if (!record?.ok) return fail('MARKETPLACE_DURABLE_RECORD_SAVE_FAILED', { reason: record?.code || 'UNKNOWN' });
    const search = intent === 'BUY_USED_ITEM'
      ? await marketplaceStore.searchPublished({
          query: answers.item, locality: answers.location,
          maxPrice: answers.budget, limit: 20
        }, now)
      : null;
    if (search && !search.ok) return fail('MARKETPLACE_LISTING_SEARCH_UNAVAILABLE', { reason: search.code });
    const prepared = intent === 'SELL_ITEM'
      ? {
          kind: 'MARKETPLACE_SELLER_LISTING_DRAFT', intent, listingId: record.listing.listing_id,
          answers, publicationStatus: 'DRAFT_NOT_PUBLISHED', sellerContactConsent: false,
          transactionStatus: 'NOT_STARTED', paymentStatus: 'NOT_STARTED', fulfilmentStatus: 'NOT_ARRANGED'
        }
      : {
          kind: 'MARKETPLACE_BUYER_SEARCH_REQUEST', intent, requestId: record.request.request_id,
          answers, requestStatus: 'OPEN', liveListingSearchStatus: 'SEARCHED',
          matchingListings: search.results, nextCursor: search.nextCursor,
          transactionStatus: 'NOT_STARTED', paymentStatus: 'NOT_STARTED', fulfilmentStatus: 'NOT_ARRANGED'
        };
    const found = await getTask(taskStore, actorId, task.taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') {
      return { ok: true, outcome: 'MARKETPLACE_PREPARATION_ALREADY_SAVED', task: found.task, replay: true };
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
      ? { ok: true, outcome: 'MARKETPLACE_PREPARATION_SAVED', task: saved.task, preparation: prepared, marketplaceRecord: record }
      : fail('MARKETPLACE_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: CAPABILITY,
    supportedIntents: INTENTS,

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId || task.capabilityId !== CAPABILITY ||
          !INTENTS.includes(task.intent)) return fail('INVALID_MARKETPLACE_TASK');
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'MARKETPLACE_PREPARATION_ALREADY_SAVED', task: found.task, replay: true };
      }
      const journeyId = 'marketplace-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (existing.ok) {
        if (existing.journey.taskId !== task.taskId || existing.journey.capability !== CAPABILITY ||
            existing.journey.data?.adapter !== ADAPTER || existing.journey.data?.intent !== task.intent) {
          return fail('MARKETPLACE_JOURNEY_IDENTITY_CONFLICT');
        }
        if (existing.journey.status !== 'ACTIVE') return fail('MARKETPLACE_JOURNEY_NOT_ACTIVE');
        const synced = await syncQuestion(actorId, task.taskId, existing.journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'MARKETPLACE_PREPARATION_RESUMED', task: synced.task, journey: existing.journey, replay: true }
          : fail('MARKETPLACE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }

      const steps = stepsFor(task.intent);
      const answers = {};
      const aliases = task.intent === 'SELL_ITEM'
        ? { item: ['item', 'product', 'description'], condition: ['condition'], price: ['price', 'asking_price'], location: ['location', 'area', 'suburb'] }
        : { item: ['item', 'product', 'description'], condition: ['condition'], budget: ['budget', 'max_budget', 'price'], location: ['location', 'area', 'suburb'] };
      for (const [key] of steps) {
        const value = readEntity(task, aliases[key]);
        if (value) answers[key] = value;
      }
      const index = steps.findIndex(([key]) => !answers[key]);
      if (index === -1) return prepare(actorId, found.task, answers, now);
      const question = questionFor(task.intent, index);
      const created = await createJourney(journeyStore, {
        actorId, journeyId, taskId: task.taskId, capability: CAPABILITY,
        currentQuestion: question,
        data: { adapter: ADAPTER, intent: task.intent, stepIndex: index, answers }
      }, now);
      if (!created.ok) return created;
      const synced = await syncQuestion(actorId, task.taskId, question, now);
      return synced.ok
        ? { ok: true, outcome: 'MARKETPLACE_INFORMATION_REQUIRED', task: synced.task, journey: created.journey }
        : fail('MARKETPLACE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== CAPABILITY || journey.data?.adapter !== ADAPTER ||
          !INTENTS.includes(journey.data?.intent) || journey.status !== 'ACTIVE') {
        return fail('MARKETPLACE_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const schema = resolveMarketplacePreparationAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('MARKETPLACE_ANSWER_REJECTED');
      const intent = journey.data.intent;
      const steps = stepsFor(intent);
      const index = journey.data.stepIndex;
      const step = steps[index];
      if (!step) return fail('MARKETPLACE_STEP_NOT_FOUND');
      const answers = { ...journey.data.answers, [step[0]]: String(answer).trim() };
      const nextQuestion = questionFor(intent, index + 1);
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: String(answer).trim(),
        inboundEventId, validateAnswer: schema.validate, nextQuestion,
        nextData: { adapter: ADAPTER, intent, stepIndex: index + 1, answers }
      }, now);
      if (!advanced.ok) return advanced;
      if (nextQuestion) {
        const synced = await syncQuestion(actorId, journey.taskId, nextQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'MARKETPLACE_INFORMATION_REQUIRED', journey: advanced.journey, task: synced.task }
          : fail('MARKETPLACE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      return prepare(actorId, taskResult.task, answers, now);
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== CAPABILITY || journey.data?.adapter !== ADAPTER ||
          !INTENTS.includes(journey.data?.intent)) return fail('MARKETPLACE_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      if (journey.status === 'ACTIVE') {
        const synced = await syncQuestion(actorId, journey.taskId, journey.currentQuestion, now);
        return synced.ok
          ? { ok: true, outcome: 'MARKETPLACE_TASK_STATE_RECONCILED', task: synced.task }
          : fail('MARKETPLACE_TASK_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status !== 'COMPLETED' ||
          !journey.data?.answers || typeof journey.data.answers !== 'object') {
        return fail('MARKETPLACE_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return task;
      if (task.task.status === 'PREPARED') {
        return { ok: true, outcome: 'MARKETPLACE_PREPARATION_ALREADY_SAVED', task: task.task, replay: true };
      }
      if (task.task.status !== 'WAITING_FOR_USER_INPUT') return fail('MARKETPLACE_TASK_RECONCILIATION_CONFLICT');
      return prepare(actorId, task.task, journey.data.answers, now);
    }
  });
}
