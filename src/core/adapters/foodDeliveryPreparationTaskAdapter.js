/**
 * Core 2.0 food-delivery preparation adapter.
 * Reads owner-confirmed restaurant menus and requests authenticated live courier
 * quotes. It does not create orders, collect payment, or dispatch couriers.
 */
import { RestaurantMenuService } from '../../commerce/restaurantMenus.js';
import { TransportAggregator } from '../../transport/aggregator.js';
import { calculateFoodDeliveryPrice } from '../../commerce/foodPricing.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.food-delivery-preparation.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const entity = (task, types) => {
  const found = Array.isArray(task?.entities)
    ? task.entities.find((item) => types.includes(String(item?.type || '').toLowerCase()))
    : null;
  return typeof found?.value === 'string' ? found.value.trim().slice(0, 240) : '';
};
const fields = Object.freeze([
  { key: 'item', types: ['item', 'product', 'food_item'], question: 'What food or meal would you like to order?' },
  { key: 'merchant', types: ['store', 'merchant', 'restaurant'], question: 'Which restaurant or food shop should I check? You can also say “any nearby”.' },
  { key: 'address', types: ['delivery_location', 'delivery_address', 'location', 'address'], question: 'What is the full delivery address, including suburb and city?' }
]);
const questionFor = (key) => ({
  questionId: 'food-delivery-' + key,
  text: fields.find((item) => item.key === key).question,
  answerContract: { type: 'free_text', maxLength: 240 }
});

export function resolveFoodDeliveryPreparationAnswerSchema(journey) {
  if (journey?.capability !== 'commerce.food' || journey.data?.adapter !== ADAPTER ||
      !fields.some((item) => item.key === journey.data?.awaiting)) return null;
  return {
    contract: journey.currentQuestion?.answerContract,
    validate(answer) {
      return typeof answer === 'string' && answer.trim().length > 0 && answer.trim().length <= 240;
    }
  };
}

export function createFoodDeliveryPreparationTaskAdapter({
  taskStore, journeyStore, commerceDb, env = {}, fetchImpl
} = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');
  const menus = new RestaurantMenuService(commerceDb);
  const courier = new TransportAggregator({ env, ...(fetchImpl ? { fetchImpl } : {}) });

  async function ask(actorId, task, data, key, now) {
    const question = questionFor(key);
    const journeyId = 'food-delivery-' + task.taskId;
    let created = await createJourney(journeyStore, {
      actorId, journeyId, taskId: task.taskId, capability: 'commerce.food',
      currentQuestion: question,
      data: { adapter: ADAPTER, ...data, awaiting: key }
    }, now);
    if (!created.ok && created.code === 'JOURNEY_ALREADY_EXISTS') {
      created = await getJourney(journeyStore, actorId, journeyId);
      if (created.ok && (created.journey.taskId !== task.taskId ||
          created.journey.capability !== 'commerce.food' ||
          created.journey.data?.adapter !== ADAPTER)) return fail('FOOD_DELIVERY_JOURNEY_IDENTITY_CONFLICT');
    }
    if (!created.ok) return created;
    const latest = await getTask(taskStore, actorId, task.taskId);
    if (!latest.ok) return latest;
    if (latest.task.status === 'WAITING_FOR_USER_INPUT' &&
        JSON.stringify(latest.task.pendingQuestion) === JSON.stringify(question)) {
      return { ok: true, task: latest.task, journey: created.journey, replay: true };
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: latest.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
    return saved.ok
      ? { ok: true, task: saved.task, journey: created.journey }
      : fail('FOOD_DELIVERY_TASK_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  async function prepare(actorId, taskId, data, now) {
    if (!commerceDb || typeof commerceDb.prepare !== 'function') {
      return fail('FOOD_MENU_DATABASE_NOT_CONNECTED', { retrySafe: true });
    }
    const matches = await menus.search(data.item);
    const eligible = matches.filter((item) =>
      !data.merchant || data.merchant.toLowerCase() === 'any nearby' ||
      String(item.storeName || '').toLowerCase().includes(data.merchant.toLowerCase()));
    if (!eligible.length) return fail('NO_CURRENT_OWNER_CONFIRMED_MENU_MATCH', {
      retrySafe: true, nextQuestion: 'Tell me another meal or restaurant to check.'
    });
    const distinct = eligible.filter((item, index, all) =>
      all.findIndex((other) => other.id === item.id) === index);
    if (distinct.length > 1) return fail('FOOD_ITEM_MATCH_NEEDS_SELECTION', {
      candidates: distinct.slice(0, 8).map((item, index) => ({
        id: String(index + 1), itemId: item.id, itemName: item.name,
        restaurant: item.storeName, priceCents: item.priceCents
      }))
    });
    const item = distinct[0];
    if (!item.pickupAddress) return fail('RESTAURANT_PICKUP_ADDRESS_NOT_CONFIRMED');
    const quoteResult = await courier.getQuotes({
      pickupLocation: item.pickupAddress,
      dropoffLocation: data.address,
      items: [{ category: 'Food', name: item.name }],
      totalWeightKg: 1
    });
    const quote = quoteResult?.cheapestQuote;
    if (!quote || quote.isLive !== true || !quote.providerId || !quote.providerQuoteId ||
        !Number.isSafeInteger(quote.rawQuoteCents) || !Number.isFinite(Date.parse(quote.expiresAt)) ||
        Date.parse(quote.expiresAt) <= now) {
      return fail(quoteResult?.errorCode || 'LIVE_FOOD_DELIVERY_QUOTE_UNAVAILABLE', { retrySafe: true });
    }
    const pricing = calculateFoodDeliveryPrice({
      foodSubtotalCents: item.priceCents,
      courierQuoteCents: quote.rawQuoteCents
    });
    const preparedActionRef = {
      kind: 'FOOD_DELIVERY_QUOTE',
      item: { id: item.id, name: item.name, priceCents: item.priceCents },
      restaurant: { id: item.storeId, name: item.storeName, pickupAddress: item.pickupAddress },
      deliveryAddress: data.address,
      courier: {
        providerId: quote.providerId, providerName: quote.providerName,
        providerQuoteId: quote.providerQuoteId, etaMinutes: quote.etaMinutes,
        expiresAt: quote.expiresAt, isLive: true
      },
      pricing,
      orderStatus: 'NOT_CREATED',
      paymentStatus: 'NOT_STARTED',
      deliveryStatus: 'NOT_BOOKED'
    };
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    if (found.task.status === 'PREPARED') {
      return { ok: true, outcome: 'FOOD_DELIVERY_QUOTE_ALREADY_PREPARED', task: found.task, replay: true };
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId, expectedVersion: found.task.version, nextStatus: 'PREPARED',
      patch: { preparedActionRef }
    }, now);
    return saved.ok
      ? { ok: true, outcome: 'FOOD_DELIVERY_QUOTE_PREPARED', task: saved.task, quote: preparedActionRef }
      : fail('FOOD_DELIVERY_PREPARATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
  }

  return Object.freeze({
    capabilityId: 'commerce.food',
    supportedIntents: Object.freeze(['FOOD_GROCERY_ORDER']),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId || task.capabilityId !== this.capabilityId ||
          !this.supportedIntents.includes(task.intent)) return fail('INVALID_FOOD_DELIVERY_TASK');
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        return { ok: true, outcome: 'FOOD_DELIVERY_QUOTE_ALREADY_PREPARED', task: found.task, replay: true };
      }
      const data = {
        item: entity(task, ['item', 'product', 'food_item']),
        merchant: entity(task, ['store', 'merchant', 'restaurant']),
        address: entity(task, ['delivery_location', 'delivery_address', 'location', 'address'])
      };
      const journeyId = 'food-delivery-' + task.taskId;
      const existing = await getJourney(journeyStore, actorId, journeyId);
      if (existing.ok && existing.journey.status === 'ACTIVE' &&
          existing.journey.data?.adapter === ADAPTER) {
        return { ok: true, outcome: 'FOOD_DELIVERY_JOURNEY_RESUMED', task: found.task, journey: existing.journey, replay: true };
      }
      const missing = fields.find((item) => !data[item.key]);
      if (missing) {
        const asked = await ask(actorId, task, data, missing.key, now);
        return asked.ok ? { ok: true, outcome: 'FOOD_DELIVERY_DETAILS_REQUIRED', ...asked } : asked;
      }
      const result = await prepare(actorId, task.taskId, data, now);
      return result.ok ? result : { ...result, task: found.task };
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || journey.capability !== this.capabilityId ||
          journey.data?.adapter !== ADAPTER || journey.status !== 'ACTIVE') {
        return fail('FOOD_DELIVERY_JOURNEY_NOT_OWNED_BY_ADAPTER');
      }
      const schema = resolveFoodDeliveryPreparationAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('FOOD_DELIVERY_ANSWER_REJECTED');
      const data = { item: journey.data.item || '', merchant: journey.data.merchant || '', address: journey.data.address || '' };
      data[journey.data.awaiting] = String(answer).trim();
      const next = fields.find((item) => !data[item.key]);
      const advanced = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: String(answer).trim(),
        inboundEventId, validateAnswer: schema.validate,
        nextQuestion: next ? questionFor(next.key) : null,
        nextData: { adapter: ADAPTER, ...data, awaiting: next?.key || null }
      }, now);
      if (!advanced.ok) return advanced;
      if (next) {
        const task = await getTask(taskStore, actorId, journey.taskId);
        if (!task.ok) return task;
        const saved = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: task.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: questionFor(next.key) }
        }, now);
        return saved.ok
          ? { ok: true, outcome: 'FOOD_DELIVERY_DETAILS_REQUIRED', journey: advanced.journey, task: saved.task }
          : fail('FOOD_DELIVERY_TASK_SYNC_PENDING', { reason: saved.code, retrySafe: true });
      }
      return prepare(actorId, journey.taskId, data, now);
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.capability !== this.capabilityId || journey.data?.adapter !== ADAPTER) {
        return fail('FOOD_DELIVERY_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      const task = await getTask(taskStore, actorId, journey.taskId);
      if (!task.ok) return task;
      if (journey.status === 'ACTIVE') {
        const question = journey.currentQuestion;
        if (task.task.status === 'WAITING_FOR_USER_INPUT' &&
            JSON.stringify(task.task.pendingQuestion) === JSON.stringify(question)) {
          return { ok: true, outcome: 'FOOD_DELIVERY_TASK_STATE_ALREADY_SYNCED', task: task.task, replay: true };
        }
        if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(task.task.status)) {
          return fail('FOOD_DELIVERY_TASK_RECONCILIATION_CONFLICT');
        }
        const saved = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: task.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
        }, now);
        return saved.ok ? { ok: true, outcome: 'FOOD_DELIVERY_TASK_STATE_RECONCILED', task: saved.task } : saved;
      }
      return fail('FOOD_DELIVERY_RECONCILIATION_EVIDENCE_UNAVAILABLE');
    }
  });
}
