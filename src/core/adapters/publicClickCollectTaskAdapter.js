/**
 * Core 2.0 public click-and-collect discovery adapter.
 * Collects missing discovery inputs through durable Core journeys. It never
 * submits orders, takes payment, or exposes browser credentials.
 */
import { AnyPublicBusinessAdapter, merchantLocationMatchesAddress } from '../../commerce/publicClickCollect.js';
import { TransportAggregator } from '../../transport/aggregator.js';
import { RestaurantMenuService } from '../../commerce/restaurantMenus.js';
import { calculateFoodDeliveryPrice } from '../../commerce/foodPricing.js';
import { isPublicHttps, isRegistrablePublicHostname } from '../../commerce/cloudflareBrowserRun.js';
import { createJourney, getJourney, advanceJourney } from '../journeys/journeyManager.js';
import { getTask, transitionTask } from '../tasks/taskManager.js';

const ADAPTER = 'core.public-click-collect.v1';
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const value = (task, type, max = 160) => {
  const item = Array.isArray(task?.entities) ? task.entities.find((entity) => String(entity?.type || '').toLowerCase() === String(type).toLowerCase()) : null;
  return typeof item?.value === 'string' ? item.value.trim().slice(0, max) : '';
};
const normaliseFulfilment = (raw) => {
  const value = String(raw || '').trim().toUpperCase().replace(/[\s-]+/g, '_');
  if (['CLICK_AND_COLLECT','COLLECT','PICKUP','PICK_UP','I_WILL_COLLECT','I_WILL_COLLECT_IT','I_WANT_TO_COLLECT','I_WANT_TO_COLLECT_IT','PICK_UP_MYSELF','SELF_COLLECTION'].includes(value)) return 'CLICK_AND_COLLECT';
  if (['DELIVERY','HOME_DELIVERY','DELIVER','COURIER'].includes(value)) return 'DELIVERY';
  return null;
};
const questionFor = (field, candidates = []) => {
  if (field === 'fulfilment') return { questionId: 'merchant-fulfilment-method', text: 'Would you like to collect it yourself, or have it delivered? Reply “collect” or “delivery”.', answerContract: { type: 'choice', values: ['CLICK_AND_COLLECT', 'DELIVERY'] } };
  if (field === 'candidate') return {
    questionId: 'merchant-channel-choice',
    text: 'I found possible ordering pages. Which one should I verify? Reply with the number:\n' +
      candidates.map((item) => item.id + '. ' + item.title).join('\n'),
    answerContract: { type: 'choice', values: candidates.map((item) => item.id) }
  };
  if (field === 'item') return { questionId: 'merchant-item', text: 'What item or meal should I find?', answerContract: { type: 'free_text', maxLength: 160 } };
  return {
    questionId: field === 'merchant' ? 'merchant-name' : field === 'area' ? 'collection-area' : 'delivery-address',
    text: field === 'merchant'
      ? 'Which shop or merchant should I check for click-and-collect?'
      : field === 'area'
        ? 'Which town, suburb or area should I check for collection?'
        : 'What is the full delivery address, including suburb and city?',
    answerContract: { type: 'free_text', maxLength: field === 'address' ? 240 : 160 }
  };
};

const MERCHANT_OPERATION_ALIASES = Object.freeze({
  ORDER: 'DISCOVER_AND_PREPARE',
  PURCHASE: 'DISCOVER_AND_PREPARE',
  BUY: 'DISCOVER_AND_PREPARE',
  SHOP: 'DISCOVER_AND_PREPARE',
  FIND: 'DISCOVER_AND_PREPARE',
  SEARCH: 'DISCOVER_AND_PREPARE',
  DISCOVER: 'DISCOVER_AND_PREPARE',
  CATALOG: 'DISCOVER_AND_PREPARE',
  CATALOGUE: 'DISCOVER_AND_PREPARE',
  MENU: 'DISCOVER_AND_PREPARE',
  CLICK_AND_COLLECT: 'DISCOVER_AND_PREPARE',
  COLLECT: 'DISCOVER_AND_PREPARE'
});
export function resolvePublicClickCollectOperation(task) {
  const raw = value(task, 'operation', 64);
  if (!raw) return { ok: true, operation: 'DISCOVER_AND_PREPARE' };
  const key = raw.trim().toUpperCase().replace(/[\s-]+/g, '_');
  const operation = MERCHANT_OPERATION_ALIASES[key];
  return operation
    ? { ok: true, operation }
    : { ok: false, code: 'MERCHANT_OPERATION_NOT_SUPPORTED', operation: key.slice(0, 64) };
}

export function resolvePublicClickCollectAnswerSchema(journey) {
  if (!journey || !['commerce.food', 'commerce.retail'].includes(journey.capability) ||
      journey.data?.adapter !== ADAPTER || !['merchant', 'area', 'address', 'item', 'candidate', 'basket', 'fulfilment', 'customer_email'].includes(journey.data?.awaiting)) return null;
  const max = journey.data.awaiting === 'merchant' || journey.data.awaiting === 'item' ? 160 : journey.data.awaiting === 'customer_email' ? 254 : 240;
  return Object.freeze({
    contract: journey.currentQuestion?.answerContract,
    validate(answer) {
      if (typeof answer !== 'string' || !answer.trim()) return false;
      if (journey.data.awaiting === 'candidate') return Array.isArray(journey.data.candidates) && journey.data.candidates.some((candidate) => candidate.id === answer.trim());
      if (journey.data.awaiting === 'fulfilment') return Boolean(normaliseFulfilment(answer));
      if (journey.data.awaiting === 'basket') return answer.trim().length <= 500;
      if (journey.data.awaiting === 'customer_email') return /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(answer.trim()) && answer.trim().length <= 254;
      return answer.trim().length <= max;
    }
  });
}

export function createPublicClickCollectTaskAdapter({
  taskStore, journeyStore, env = {}, fetchImpl, commerceDb, universalMerchantOrders,
  capabilityId = 'commerce.retail', capabilityIds = ['commerce.food', 'commerce.retail'],
  supportedIntents = ['FOOD_GROCERY_ORDER', 'RETAIL_SHOPPING']
} = {}) {
  if (!taskStore || !journeyStore) throw new TypeError('Core task and journey stores are required');
  const discovery = new AnyPublicBusinessAdapter({ env, ...(fetchImpl ? { fetchImpl } : {}) });
  const courier = new TransportAggregator({ env, ...(fetchImpl ? { fetchImpl } : {}) });
  const menus = new RestaurantMenuService(commerceDb);

  async function startBasketSelectionJourney({ actorId, task, discovery, now }) {
    const catalogue = Array.isArray(discovery?.catalogue) ? discovery.catalogue
      .filter((entry) => entry && entry.available !== false &&
        Number.isSafeInteger(entry.priceCents) && entry.priceCents > 0 &&
        typeof (entry.name || entry.itemName) === 'string' && String(entry.name || entry.itemName).trim())
      .slice(0, 100) : [];
    if (!catalogue.length) return fail('MERCHANT_LIVE_CATALOGUE_UNAVAILABLE', { retrySafe: true });
    const journeyId = 'merchant-basket-' + task.taskId;
    const question = {
      questionId: 'merchant-basket-selection',
      text: 'What would you like from this shop? List each exact catalogue item and quantity, for example: “2 x milk, 1 x bread”. I will check every item and show your subtotal before any order approval.',
      answerContract: { type: 'free_text', maxLength: 500 }
    };
    let journey = await createJourney(journeyStore, {
      actorId, journeyId, taskId: task.taskId, capability: task.capabilityId,
      currentQuestion: question,
      data: { adapter: ADAPTER, awaiting: 'basket', merchant: discovery.businessName,
        catalogue, discoveryTaskId: task.taskId }
    }, now);
    if (!journey.ok && journey.code === 'JOURNEY_ALREADY_EXISTS') {
      journey = await getJourney(journeyStore, actorId, journeyId);
      if (journey.ok && (journey.journey.taskId !== task.taskId ||
          journey.journey.data?.adapter !== ADAPTER ||
          journey.journey.data?.awaiting !== 'basket')) return fail('MERCHANT_BASKET_JOURNEY_IDENTITY_CONFLICT');
    }
    if (!journey.ok) return journey;
    return { ok: true, journey: journey.journey, question, catalogueCount: catalogue.length };
  }

  function resolveBasketSelection(answer, catalogue) {
    const raw = String(answer || '').trim();
    const requests = raw.split(/[\n;,]+/).map((part) => part.trim()).filter(Boolean);
    if (!requests.length || requests.length > 20) return fail('MERCHANT_BASKET_SELECTION_LIMIT_EXCEEDED');
    const basket = [];
    const seen = new Set();
    for (const request of requests) {
      const quantityMatch = request.match(/^([1-9]\d?)\s*(?:x|×)\s*(.+)$/i);
      const quantity = quantityMatch ? Number(quantityMatch[1]) : 1;
      const requested = (quantityMatch ? quantityMatch[2] : request).trim().toLocaleLowerCase();
      const matches = catalogue.filter((entry) => {
        const id = String(entry.id || entry.itemId || '').trim().toLocaleLowerCase();
        const name = String(entry.name || entry.itemName || '').trim().toLocaleLowerCase();
        return requested === id || requested === name;
      });
      if (matches.length !== 1) return fail(matches.length ? 'MERCHANT_BASKET_ITEM_AMBIGUOUS' : 'MERCHANT_BASKET_ITEM_NOT_IN_VERIFIED_CATALOGUE');
      const item = matches[0];
      const itemId = String(item.id || item.itemId || '').trim();
      const name = String(item.name || item.itemName || '').trim();
      const lineTotalCents = item.priceCents * quantity;
      if (!itemId || !name || !Number.isSafeInteger(item.priceCents) || item.priceCents <= 0 ||
          !Number.isSafeInteger(lineTotalCents) || lineTotalCents <= 0 || seen.has(itemId)) {
        return fail('MERCHANT_BASKET_SELECTION_INVALID');
      }
      seen.add(itemId);
      basket.push({ itemId, quantity, name, unitPriceCents: item.priceCents, lineTotalCents });
    }
    const subtotalCents = basket.reduce((sum, item) => sum + item.lineTotalCents, 0);
    if (!Number.isSafeInteger(subtotalCents) || subtotalCents <= 0) return fail('MERCHANT_BASKET_TOTAL_INVALID');
    return { ok: true, basket, subtotalCents, currency: 'ZAR' };
  }

  async function askForMissingInput({ actorId, task, merchant, area, address, fulfilment, now }) {
    const hasItem = Boolean(value(task, 'item') || value(task, 'product') || value(task, 'food_item'));
    const awaiting = !fulfilment ? 'fulfilment' : task.intent === 'FOOD_GROCERY_ORDER' && !hasItem ? 'item' : !merchant ? 'merchant' : !area ? 'area' : fulfilment === 'DELIVERY' && !address ? 'address' : 'merchant';
    const journeyId = 'public-click-collect-' + task.taskId;
    let journey = await createJourney(journeyStore, {
      actorId, journeyId, taskId: task.taskId, capability: task.capabilityId,
      currentQuestion: questionFor(awaiting),
      data: { adapter: ADAPTER, merchant, area, address, fulfilment, item: value(task, 'item') || value(task, 'product') || value(task, 'food_item'), awaiting }
    }, now);
    if (!journey.ok && journey.code === 'JOURNEY_ALREADY_EXISTS') {
      journey = await getJourney(journeyStore, actorId, journeyId);
      if (journey.ok && (journey.journey.taskId !== task.taskId ||
          journey.journey.capability !== task.capabilityId || journey.journey.data?.adapter !== ADAPTER)) {
        return fail('CLICK_COLLECT_JOURNEY_IDENTITY_CONFLICT');
      }
    }
    if (!journey.ok) return journey;
    const latest = await getTask(taskStore, actorId, task.taskId);
    if (!latest.ok) return latest;
    if (latest.task.status === 'WAITING_FOR_USER_INPUT') {
      return { ok: true, task: latest.task, journey: journey.journey, replay: true };
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: latest.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: questionFor(awaiting) }
    }, now);
    if (!saved.ok) return fail('CLICK_COLLECT_CLARIFICATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
    return { ok: true, task: saved.task, journey: journey.journey };
  }

  async function askForCandidateSelection({ actorId, task, merchant, area, address, fulfilment, item, candidates, now }) {
    const safeCandidates = (Array.isArray(candidates) ? candidates : []).slice(0, 5).flatMap((candidate, index) => {
      try {
        const url = new URL(String(candidate?.url || ''));
        if (!isPublicHttps(url.toString()) || !isRegistrablePublicHostname(url.hostname) ||
            url.username || url.password) return [];
        url.search = '';
        url.hash = '';
        return [{
          id: String(index + 1),
          title: String(candidate.title || candidate.name || ('Ordering page ' + (index + 1))).trim().slice(0, 120),
          url: url.toString()
        }];
      } catch { return []; }
    });
    if (!safeCandidates.length) return fail('NO_SAFE_MERCHANT_CANDIDATES');
    const journeyId = 'public-click-collect-' + task.taskId;
    const question = questionFor('candidate', safeCandidates);
    let journey = await createJourney(journeyStore, {
      actorId, journeyId, taskId: task.taskId, capability: task.capabilityId,
      currentQuestion: question,
      data: { adapter: ADAPTER, merchant, area, address, fulfilment, item, awaiting: 'candidate', candidates: safeCandidates }
    }, now);
    if (!journey.ok && journey.code === 'JOURNEY_ALREADY_EXISTS') journey = await getJourney(journeyStore, actorId, journeyId);
    if (!journey.ok) return journey;
    const latest = await getTask(taskStore, actorId, task.taskId);
    if (!latest.ok) return latest;
    if (latest.task.status === 'WAITING_FOR_USER_INPUT') {
      return { ok: true, task: latest.task, journey: journey.journey, replay: true };
    }
    const saved = await transitionTask(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: latest.task.version,
      nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
    }, now);
    if (!saved.ok) return fail('CLICK_COLLECT_CANDIDATE_SELECTION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
    return { ok: true, task: saved.task, journey: journey.journey };
  }

  async function findVerifiedChannel(merchant, area, intent, item) {
    try {
      if (intent === 'FOOD_GROCERY_ORDER') {
        if (!commerceDb || typeof commerceDb.prepare !== 'function') return fail('FOOD_MENU_DATABASE_NOT_CONNECTED', { retrySafe: true });
        const matches = await menus.search(item, { area, merchant });
        const eligible = matches.filter((entry) => merchantLocationMatchesAddress(area, entry.pickupAddress));
        const distinct = eligible.filter((entry,index,all) => all.findIndex(other => other.id === entry.id) === index);
        if (distinct.length !== 1) return fail(distinct.length ? 'FOOD_ITEM_MATCH_NEEDS_SELECTION' : 'NO_CURRENT_OWNER_CONFIRMED_MENU_MATCH', { retrySafe: true, candidates: distinct.slice(0,8).map((entry,index)=>({id:String(index+1),itemId:entry.id,itemName:entry.name,merchant:entry.storeName,priceCents:entry.priceCents})) });
        const entry = distinct[0];
        if (!entry.pickupAddress || !Number.isSafeInteger(entry.priceCents) || entry.priceCents <= 0) return fail('OWNER_CONFIRMED_FOOD_ITEM_OR_PICKUP_INVALID');
        return { ok: true, discovery: { businessVerified: true, businessName: entry.storeName, category: 'Food', collectionAddress: entry.pickupAddress, area, fulfilment: 'CLICK_AND_COLLECT', catalogue: [{id:entry.id,name:entry.name,priceCents:entry.priceCents,currency:'ZAR',available:true,priceStatus:'OWNER_CONFIRMED'}], catalogueStatus:'OWNER_CONFIRMED_MENU', selectedItem:{id:entry.id,name:entry.name,priceCents:entry.priceCents}, storeId:entry.storeId } };
      }
      const result = await discovery.discover({ query: merchant, area, fulfilment: 'CLICK_AND_COLLECT' });
      if (!result?.available) return fail(result?.code || 'MERCHANT_DISCOVERY_UNAVAILABLE', {
        retrySafe: ['PUBLIC_CHECKOUT_AUTOMATION_UNAVAILABLE','PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'].includes(result?.code),
        candidates: Array.isArray(result?.candidates) ? result.candidates.slice(0, 5) : []
      });
      const verified = {
        businessVerified: true,
        requestedOperation: 'DISCOVER_AND_PREPARE',
        businessId: result.businessId,
        businessName: result.businessName,
        category: result.category,
        branch: result.branch,
        branchEvidence: result.branchEvidence || null,
        collectionAddress: result.collectionAddress || null,
        area: result.area,
        channelUrl: result.channelUrl,
        verifiedHost: result.verifiedHost,
        channelType: result.channelType,
        identityEvidenceId: result.identityEvidenceId,
        fulfilment: 'CLICK_AND_COLLECT'
      };
      // Catalogue is read-only. Only normalised, currently available ZAR items
      // with fresh prices are persisted; no merchant credentials or page data.
      let catalogue = [];
      try { catalogue = await discovery.fetchCatalog(verified); } catch (_) {}
      return { ok: true, discovery: {
        ...verified,
        catalogue: catalogue.slice(0, 100),
        catalogueStatus: catalogue.length ? 'VERIFIED_ITEMS_AVAILABLE' : 'LIVE_CATALOGUE_UNAVAILABLE'
      } };
    } catch (_) { return fail('MERCHANT_DISCOVERY_PENDING', { retrySafe: true }); }
  }

  async function prepareOrder({ actorId, taskId, basket, customerEmail, orderId, idempotencyKey, now = Date.now() } = {}) {
    if (!universalMerchantOrders || typeof universalMerchantOrders.createPreparedOrder !== 'function') {
      return fail('UNIVERSAL_MERCHANT_ORDER_STORE_UNAVAILABLE');
    }
    if (typeof actorId !== 'string' || !actorId.trim() || typeof taskId !== 'string' || !taskId.trim() ||
        !Array.isArray(basket) || basket.length < 1 || basket.length > 100 ||
        typeof customerEmail !== 'string' || !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(customerEmail.trim()) || customerEmail.trim().length > 254) {
      return fail('MERCHANT_ORDER_SELECTION_INVALID');
    }
    const found = await getTask(taskStore, actorId, taskId);
    if (!found.ok) return found;
    const task = found.task;
    const prepared = task.preparedActionRef;
    if (task.status !== 'PREPARED' || prepared?.kind !== 'VERIFIED_PUBLIC_CLICK_COLLECT_CHANNEL' ||
        !prepared.discovery?.businessVerified || prepared.discovery.fulfilment !== 'CLICK_AND_COLLECT') {
      return fail('VERIFIED_MERCHANT_PREPARATION_REQUIRED');
    }
    const discoveryRecord = prepared.discovery;
    const delivery = discoveryRecord.delivery || {};
    const fulfilmentMethod = discoveryRecord.orderFulfilmentMethod;
    const isCollection = fulfilmentMethod === 'CLICK_AND_COLLECT';
    const isDelivery = fulfilmentMethod === 'DELIVERY';
    const quote = delivery.courier;
    if (!(isCollection || isDelivery)) return fail('MERCHANT_FULFILMENT_METHOD_NOT_CONFIRMED');
    if (!discoveryRecord.collectionAddress || (isDelivery && !delivery.deliveryAddress)) {
      return fail('VERIFIED_COLLECTION_AND_DELIVERY_ADDRESSES_REQUIRED');
    }
    if (isDelivery && (!quote || quote.isLive !== true || !quote.providerId || !quote.providerQuoteId ||
        !Number.isSafeInteger(quote.rawQuoteCents) || !Number.isFinite(Date.parse(quote.expiresAt)) ||
        Date.parse(quote.expiresAt) <= now)) return fail('LIVE_COURIER_QUOTE_EXPIRED_OR_INVALID', { retrySafe: true });
    const catalogue = Array.isArray(discoveryRecord.catalogue) ? discoveryRecord.catalogue : [];
    const normalisedBasket = [];
    for (const selection of basket) {
      const itemId = String(selection?.itemId || '').trim();
      const quantity = selection?.quantity;
      if (!itemId || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 99) {
        return fail('MERCHANT_ORDER_SELECTION_INVALID');
      }
      const match = catalogue.find((entry) => String(entry?.id || entry?.itemId || '') === itemId);
      if (!match || match.available === false || match.priceStatus === 'STALE' ||
          !Number.isSafeInteger(match.priceCents) || match.priceCents <= 0) {
        return fail('MERCHANT_ITEM_NOT_CURRENTLY_VERIFIED', { itemId });
      }
      const lineTotalCents = match.priceCents * quantity;
      if (!Number.isSafeInteger(lineTotalCents)) return fail('MERCHANT_ORDER_AMOUNT_INVALID');
      normalisedBasket.push({
        itemId, name: String(match.name || match.itemName || '').trim().slice(0, 160),
        quantity, unitPriceCents: match.priceCents, lineTotalCents
      });
    }
    if (normalisedBasket.some((item) => !item.name)) return fail('MERCHANT_ITEM_IDENTITY_INVALID');
    const goodsSubtotalCents = normalisedBasket.reduce((sum, item) => sum + item.lineTotalCents, 0);
    if (!Number.isSafeInteger(goodsSubtotalCents) || goodsSubtotalCents <= 0) return fail('MERCHANT_ORDER_AMOUNT_INVALID');
    // Generic retail pricing does not inherit the food-only margin schedule.
    // Until a universal fee policy is configured, the customer pays only the
    // verified goods subtotal; a courier quote is included only for delivery.
    const platformMarginCents = 0;
    const courierAmountCents = isCollection ? 0 : quote.rawQuoteCents;
    const customerTotalCents = goodsSubtotalCents + courierAmountCents;
    if (!Number.isSafeInteger(customerTotalCents) || customerTotalCents <= 0) return fail('MERCHANT_ORDER_AMOUNT_INVALID');
    const generatedOrderId = orderId || ('morder-' + crypto.randomUUID());
    const generatedIdempotencyKey = idempotencyKey || ('merchant-order-' + crypto.randomUUID());
    const payload = {
      actorId, taskId, merchantId: discoveryRecord.businessId || null,
      merchantName: String(discoveryRecord.businessName || '').trim(),
      merchantCategory: String(discoveryRecord.category || 'General Retail').trim(),
      branchId: typeof discoveryRecord.branch?.id === 'string' ? discoveryRecord.branch.id : null,
      branchName: typeof discoveryRecord.branch === 'string' ? discoveryRecord.branch :
        (typeof discoveryRecord.branch?.name === 'string' ? discoveryRecord.branch.name : null),
      collectionAddress: discoveryRecord.collectionAddress,
      deliveryAddress: isDelivery ? delivery.deliveryAddress : null,
      fulfilmentMethod,
      basket: normalisedBasket, customerEmail: customerEmail.trim().toLowerCase(), goodsSubtotalCents,
      courierProviderId: isDelivery ? quote.providerId : null,
      courierQuoteId: isDelivery ? quote.providerQuoteId : null,
      courierAmountCents, courierQuoteExpiresAt: isDelivery ? Date.parse(quote.expiresAt) : null,
      platformMarginCents, customerTotalCents, currency: 'ZAR'
    };
    let payloadHash;
    try {
      const canonicalise = (value) => Array.isArray(value) ? value.map(canonicalise) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalise(value[key])])) : value;
      const canonical = JSON.stringify(canonicalise(payload));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
      payloadHash = [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    } catch (_) { return fail('MERCHANT_ORDER_HASH_FAILED'); }
    const created = await universalMerchantOrders.createPreparedOrder({
      ...payload, orderId: generatedOrderId, idempotencyKey: generatedIdempotencyKey, payloadHash
    }, now);
    if (!created.ok) return created;
    return {
      ok: true, outcome: 'UNIVERSAL_MERCHANT_ORDER_PREPARED',
      order: created.order, replay: created.replay === true,
      approvalRequired: true, paymentStatus: 'NOT_STARTED',
      merchantSubmissionStatus: 'NOT_STARTED', courierBookingStatus: isCollection ? 'NOT_REQUIRED' : 'NOT_BOOKED'
    };
  }

  return Object.freeze({
    prepareOrder,
    capabilityId,
    capabilityIds: Object.freeze(['commerce.food', 'commerce.retail']),
    supportedIntents: Object.freeze([...supportedIntents]),

    async start({ actorId, task, now = Date.now() } = {}) {
      if (!actorId || task?.actorId !== actorId || !task.taskId ||
          !this.supportedIntents.includes(task.intent) || !['commerce.food', 'commerce.retail'].includes(task.capabilityId)) {
        return fail('INVALID_CLICK_COLLECT_TASK');
      }
      const operation = resolvePublicClickCollectOperation(task);
      if (!operation.ok) return fail(operation.code, { operation: operation.operation });
      const found = await getTask(taskStore, actorId, task.taskId);
      if (!found.ok) return found;
      if (found.task.status === 'PREPARED') {
        const preparedDiscovery = found.task.preparedActionRef?.kind === 'VERIFIED_PUBLIC_CLICK_COLLECT_CHANNEL'
          ? found.task.preparedActionRef.discovery : null;
        if (preparedDiscovery) {
          const basketJourney = await startBasketSelectionJourney({
            actorId, task: found.task, discovery: preparedDiscovery, now
          });
          if (!basketJourney.ok) return { ...basketJourney, task: found.task, retrySafe: true };
          return {
            ok: true, outcome: 'MERCHANT_CATALOGUE_READY_FOR_BASKET',
            task: found.task, discovery: preparedDiscovery,
            basketJourney: basketJourney.journey, question: basketJourney.question,
            catalogueCount: basketJourney.catalogueCount, replay: true,
            orderSubmissionEnabled: false
          };
        }
        return { ok: true, outcome: 'MERCHANT_DISCOVERY_ALREADY_PREPARED', task: found.task, replay: true };
      }
      if (found.task.status === 'WAITING_FOR_USER_INPUT') {
        const resumed = await getJourney(journeyStore, actorId, 'public-click-collect-' + task.taskId);
        return resumed.ok
          ? { ok: true, outcome: 'CLICK_COLLECT_CLARIFICATION_RESUMED', task: found.task, journey: resumed.journey, replay: true }
          : fail('CLICK_COLLECT_CLARIFICATION_RECOVERY_PENDING', { retrySafe: true });
      }
      if (found.task.status !== 'PLANNED') return fail('CLICK_COLLECT_TASK_NOT_STARTABLE');
      const merchant = value(task, 'store') || value(task, 'merchant') || value(task, 'restaurant');
      const area = value(task, 'collection_location') || value(task, 'location') || value(task, 'suburb');
      const address = value(task, 'delivery_address') || value(task, 'delivery_location', 240);
      const fulfilment = normaliseFulfilment(value(task, 'fulfilment_method') || value(task, 'fulfilment') || value(task, 'collection_or_delivery'));
      const item = value(task, 'item') || value(task, 'product') || value(task, 'food_item');
      if (!fulfilment || !merchant || !area || (fulfilment === 'DELIVERY' && !address) || (task.intent === 'FOOD_GROCERY_ORDER' && !item)) {
        const asked = await askForMissingInput({ actorId, task, merchant, area, address, fulfilment, now });
        return asked.ok ? { ok: true, outcome: 'CLICK_COLLECT_CLARIFICATION_REQUIRED', ...asked } : asked;
      }
      const checked = await findVerifiedChannel(merchant, area, task.intent, item);
      if (!checked.ok) {
        if (checked.code === 'HUMAN_SELECTION_REQUIRED') {
          const asked = await askForCandidateSelection({
            actorId, task, merchant, area, address, fulfilment, item, candidates: checked.candidates, now
          });
          return asked.ok
            ? { ok: true, outcome: 'CLICK_COLLECT_CANDIDATE_SELECTION_REQUIRED', ...asked }
            : asked;
        }
        return checked;
      }
      if (!checked.discovery.collectionAddress) return fail('MERCHANT_PICKUP_ADDRESS_NOT_VERIFIED', { retrySafe: true });
      checked.discovery.orderFulfilmentMethod = fulfilment;
      if (fulfilment === 'DELIVERY') {
        const quoteResult = await courier.getQuotes({ pickupLocation: checked.discovery.collectionAddress, dropoffLocation: address, items: [{ category: checked.discovery.category || 'General Retail', name: checked.discovery.selectedItem?.name || 'Merchant collection' }], totalWeightKg: checked.discovery.selectedItem ? 1 : 2 });
        const quote = quoteResult?.cheapestQuote;
        if (!quote || quote.isLive !== true || !quote.providerId || !quote.providerQuoteId || !Number.isSafeInteger(quote.rawQuoteCents) || !Number.isFinite(Date.parse(quote.expiresAt)) || Date.parse(quote.expiresAt) <= now) return fail(quoteResult?.errorCode || 'LIVE_MERCHANT_DELIVERY_QUOTE_UNAVAILABLE', { retrySafe: true });
        checked.discovery.delivery = { deliveryAddress: address, courier: { providerId: quote.providerId, providerName: quote.providerName, providerQuoteId: quote.providerQuoteId, rawQuoteCents: quote.rawQuoteCents, etaMinutes: quote.etaMinutes, expiresAt: quote.expiresAt, isLive: true }, ...(checked.discovery.selectedItem ? { pricing: calculateFoodDeliveryPrice({ foodSubtotalCents: checked.discovery.selectedItem.priceCents, courierQuoteCents: quote.rawQuoteCents }) } : {}), orderStatus: 'NOT_CREATED', paymentStatus: 'NOT_STARTED', deliveryStatus: 'NOT_BOOKED' };
      } else {
        checked.discovery.delivery = { orderStatus: 'NOT_CREATED', paymentStatus: 'NOT_STARTED', deliveryStatus: 'NOT_REQUIRED' };
      }
      const saved = await transitionTask(taskStore, {
        actorId, taskId: task.taskId, expectedVersion: found.task.version, nextStatus: 'PREPARED',
        patch: { preparedActionRef: { kind: 'VERIFIED_PUBLIC_CLICK_COLLECT_CHANNEL', discovery: checked.discovery } }
      }, now);
      if (!saved.ok) return fail('MERCHANT_DISCOVERY_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
      const basketJourney = await startBasketSelectionJourney({
        actorId, task: saved.task, discovery: checked.discovery, now
      });
      if (!basketJourney.ok) return { ...basketJourney, task: saved.task, retrySafe: true };
      return { ok: true, outcome: 'MERCHANT_CATALOGUE_READY_FOR_BASKET',
        task: saved.task, discovery: checked.discovery, basketJourney: basketJourney.journey,
        question: basketJourney.question, catalogueCount: basketJourney.catalogueCount,
        customerMustCompleteSensitiveSteps: true, orderSubmissionEnabled: false };
    },

    async advance({ actorId, journey, answer, inboundEventId, now = Date.now() } = {}) {
      if (!journey || !['commerce.food', 'commerce.retail'].includes(journey.capability) || journey.data?.adapter !== ADAPTER ||
          journey.taskId == null || journey.status !== 'ACTIVE') return fail('CLICK_COLLECT_JOURNEY_NOT_OWNED_BY_ADAPTER');
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      const task = taskResult.task;
      if (journey.data.awaiting === 'basket') {
        if (task.status !== 'PREPARED' || task.taskId !== journey.data.discoveryTaskId) return fail('MERCHANT_BASKET_TASK_STATE_MISMATCH');
        const selection = resolveBasketSelection(answer, journey.data.catalogue);
        if (!selection.ok) return selection;
        const schema = resolvePublicClickCollectAnswerSchema(journey);
        if (!schema || !schema.validate(answer)) return fail('CLICK_COLLECT_ANSWER_REJECTED');
        const completed = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: String(answer).trim(),
          inboundEventId, validateAnswer: schema.validate,
          nextQuestion: { questionId: 'merchant-customer-email', text: 'What email address should we use for your secure payment receipt? Paystack requires it. Nothing will be charged by providing it.', answerContract: { type: 'email', maxLength: 254 } },
          nextData: { ...journey.data, awaiting: 'customer_email', selectedBasket: selection.basket }
        }, now);
        if (!completed.ok) return completed;
        return {
          ok: true, outcome: 'MERCHANT_CUSTOMER_EMAIL_REQUIRED',
          taskId: task.taskId, journeyId: journey.journeyId,
          question: completed.journey?.currentQuestion || { questionId: 'merchant-customer-email', text: 'What email address should we use for your secure payment receipt? Paystack requires it. Nothing will be charged by providing it.' },
          nextStep: 'CUSTOMER_EMAIL_CAPTURE', orderSubmissionEnabled: false
        };
      }
      const schema = resolvePublicClickCollectAnswerSchema(journey);
      if (!schema || !schema.validate(answer)) return fail('CLICK_COLLECT_ANSWER_REJECTED');
      if (journey.data.awaiting === 'customer_email') {
        const customerEmail = String(answer).trim().toLowerCase();
        const completed = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: customerEmail,
          inboundEventId, validateAnswer: schema.validate,
          nextQuestion: null, nextData: { ...journey.data, awaiting: null, customerEmail }
        }, now);
        if (!completed.ok) return completed;
        return { ok: true, outcome: 'UNIVERSAL_MERCHANT_BASKET_SELECTED',
          taskId: task.taskId, journeyId: journey.journeyId,
          basket: journey.data.selectedBasket, customerEmail,
          nextStep: 'ORDER_APPROVAL_PREPARATION_REQUIRED', orderSubmissionEnabled: false };
      }
      const data = { ...journey.data, [journey.data.awaiting]: journey.data.awaiting === 'fulfilment' ? normaliseFulfilment(answer) : String(answer).trim() };
      const isFood = journey.capability === 'commerce.food';
      const nextAwaiting = !data.fulfilment ? 'fulfilment' : isFood && !data.item ? 'item' : !data.merchant ? 'merchant' : !data.area ? 'area' : data.fulfilment === 'DELIVERY' && !data.address ? 'address' : null;
      if (nextAwaiting) {
        const nextQuestion = questionFor(nextAwaiting);
        const advanced = await advanceJourney(journeyStore, {
          actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
          questionId: journey.currentQuestion.questionId, answer: String(answer).trim(),
          inboundEventId, validateAnswer: schema.validate, nextQuestion,
          nextData: { ...data, awaiting: nextAwaiting }
        }, now);
        if (!advanced.ok) return advanced;
        const latest = await getTask(taskStore, actorId, task.taskId);
        if (!latest.ok) return latest;
        const saved = await transitionTask(taskStore, {
          actorId, taskId: task.taskId, expectedVersion: latest.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: nextQuestion }
        }, now);
        if (!saved.ok) return fail('CLICK_COLLECT_CLARIFICATION_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
        return { ok: true, outcome: 'CLICK_COLLECT_CLARIFICATION_REQUIRED', journey: advanced.journey, task: saved.task };
      }

      let checked;
      if (journey.data.awaiting === 'candidate') {
        const candidate = Array.isArray(journey.data.candidates)
          ? journey.data.candidates.find((item) => item.id === String(answer).trim())
          : null;
        if (!candidate) return fail('MERCHANT_CANDIDATE_SELECTION_NOT_FOUND');
        let verified;
        try {
          verified = await discovery.verifyCandidate({
            query: data.merchant, area: data.area, candidate
          });
        } catch (_) {
          return fail('MERCHANT_CANDIDATE_VERIFICATION_PENDING', { retrySafe: true });
        }
        if (!verified?.available) return fail(
          verified?.code || 'MERCHANT_CANDIDATE_VERIFICATION_FAILED',
          { retrySafe: ['PUBLIC_CHECKOUT_AUTOMATION_UNAVAILABLE','PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'].includes(verified?.code) }
        );
        let catalogue = Array.isArray(verified.catalogue) ? verified.catalogue.slice(0, 100) : [];
        if (!catalogue.length) {
          try { catalogue = (await discovery.fetchCatalog(verified)).slice(0, 100); } catch (_) {}
        }
        checked = { ok: true, discovery: {
          businessVerified: true,
          requestedOperation: 'DISCOVER_AND_PREPARE',
          businessId: verified.businessId || null,
          businessName: verified.businessName,
          category: verified.category,
          branch: verified.branch,
          branchEvidence: verified.branchEvidence || verified.evidence || null,
          collectionAddress: verified.collectionAddress || null,
          area: verified.area,
          channelUrl: verified.channelUrl,
          verifiedHost: verified.verifiedHost,
          channelType: verified.channelType,
          identityEvidenceId: verified.identityEvidenceId,
          fulfilment: 'CLICK_AND_COLLECT',
          catalogue,
          catalogueStatus: catalogue.length ? 'VERIFIED_ITEMS_AVAILABLE' : 'LIVE_CATALOGUE_UNAVAILABLE'
        } };
      } else {
        checked = await findVerifiedChannel(data.merchant, data.area, task.intent, data.item);
      }
      if (!checked.ok) return checked;
      if (!checked.discovery.collectionAddress) return fail('MERCHANT_PICKUP_ADDRESS_NOT_VERIFIED', { retrySafe: true });
      checked.discovery.orderFulfilmentMethod = data.fulfilment;
      if (data.fulfilment === 'DELIVERY') {
        const quoteResult = await courier.getQuotes({ pickupLocation: checked.discovery.collectionAddress, dropoffLocation: data.address, items: [{ category: checked.discovery.category || 'General Retail', name: checked.discovery.selectedItem?.name || 'Merchant collection' }], totalWeightKg: checked.discovery.selectedItem ? 1 : 2 });
        const quote = quoteResult?.cheapestQuote;
        if (!quote || quote.isLive !== true || !quote.providerId || !quote.providerQuoteId || !Number.isSafeInteger(quote.rawQuoteCents) || !Number.isFinite(Date.parse(quote.expiresAt)) || Date.parse(quote.expiresAt) <= now) return fail(quoteResult?.errorCode || 'LIVE_MERCHANT_DELIVERY_QUOTE_UNAVAILABLE', { retrySafe: true });
        checked.discovery.delivery = { deliveryAddress: data.address, courier: { providerId: quote.providerId, providerName: quote.providerName, providerQuoteId: quote.providerQuoteId, rawQuoteCents: quote.rawQuoteCents, etaMinutes: quote.etaMinutes, expiresAt: quote.expiresAt, isLive: true }, ...(checked.discovery.selectedItem ? { pricing: calculateFoodDeliveryPrice({ foodSubtotalCents: checked.discovery.selectedItem.priceCents, courierQuoteCents: quote.rawQuoteCents }) } : {}), orderStatus: 'NOT_CREATED', paymentStatus: 'NOT_STARTED', deliveryStatus: 'NOT_BOOKED' };
      } else {
        checked.discovery.delivery = { orderStatus: 'NOT_CREATED', paymentStatus: 'NOT_STARTED', deliveryStatus: 'NOT_REQUIRED' };
      }
      const completed = await advanceJourney(journeyStore, {
        actorId, journeyId: journey.journeyId, expectedVersion: journey.version,
        questionId: journey.currentQuestion.questionId, answer: String(answer).trim(),
        inboundEventId, validateAnswer: schema.validate, nextQuestion: null,
        nextData: { ...data, awaiting: null, discovery: checked.discovery }
      }, now);
      if (!completed.ok) return completed;
      const latest = await getTask(taskStore, actorId, task.taskId);
      if (!latest.ok) return latest;
      if (latest.task.status === 'PREPARED') return { ok: true, outcome: 'MERCHANT_DISCOVERY_ALREADY_PREPARED', task: latest.task, replay: true };
      const saved = await transitionTask(taskStore, {
        actorId, taskId: task.taskId, expectedVersion: latest.task.version, nextStatus: 'PREPARED',
        patch: { preparedActionRef: { kind: 'VERIFIED_PUBLIC_CLICK_COLLECT_CHANNEL', discovery: checked.discovery } }
      }, now);
      if (!saved.ok) return fail('MERCHANT_DISCOVERY_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
      return { ok: true, outcome: 'VERIFIED_MERCHANT_CHANNEL_PREPARED', task: saved.task,
        discovery: checked.discovery, customerMustCompleteSensitiveSteps: true, orderSubmissionEnabled: false };
    },

    async reconcile({ actorId, journeyId, now = Date.now() } = {}) {
      if (!actorId || !journeyId) return fail('CLICK_COLLECT_RECONCILIATION_IDENTITY_REQUIRED');
      const found = await getJourney(journeyStore, actorId, journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (!['commerce.food', 'commerce.retail'].includes(journey.capability) || journey.data?.adapter !== ADAPTER) {
        return fail('CLICK_COLLECT_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      const taskResult = await getTask(taskStore, actorId, journey.taskId);
      if (!taskResult.ok) return taskResult;
      if (journey.status === 'ACTIVE') {
        const question = journey.currentQuestion;
        if (!question) return fail('CLICK_COLLECT_ACTIVE_QUESTION_MISSING', { retrySafe: true });
        if (taskResult.task.status === 'WAITING_FOR_USER_INPUT' &&
            JSON.stringify(taskResult.task.pendingQuestion) === JSON.stringify(question)) {
          return { ok: true, outcome: 'CLICK_COLLECT_TASK_STATE_ALREADY_SYNCED', task: taskResult.task, replay: true };
        }
        if (!['PLANNED', 'WAITING_FOR_USER_INPUT'].includes(taskResult.task.status)) {
          return fail('CLICK_COLLECT_TASK_RECONCILIATION_STATE_CONFLICT');
        }
        const synced = await transitionTask(taskStore, {
          actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version,
          nextStatus: 'WAITING_FOR_USER_INPUT', patch: { pendingQuestion: question }
        }, now);
        return synced.ok
          ? { ok: true, outcome: 'CLICK_COLLECT_TASK_STATE_RECONCILED', task: synced.task }
          : fail('CLICK_COLLECT_CLARIFICATION_STATE_SYNC_PENDING', { reason: synced.code, retrySafe: true });
      }
      if (journey.status !== 'COMPLETED' || !journey.data?.discovery) {
        return fail('CLICK_COLLECT_RECONCILIATION_EVIDENCE_UNAVAILABLE');
      }
      if (taskResult.task.status === 'PREPARED') {
        return { ok: true, outcome: 'MERCHANT_DISCOVERY_ALREADY_PREPARED', task: taskResult.task, replay: true };
      }
      if (taskResult.task.status !== 'WAITING_FOR_USER_INPUT') {
        return fail('CLICK_COLLECT_TASK_RECONCILIATION_STATE_CONFLICT');
      }
      const saved = await transitionTask(taskStore, {
        actorId, taskId: journey.taskId, expectedVersion: taskResult.task.version,
        nextStatus: 'PREPARED',
        patch: { preparedActionRef: { kind: 'VERIFIED_PUBLIC_CLICK_COLLECT_CHANNEL', discovery: journey.data.discovery } }
      }, now);
      return saved.ok
        ? { ok: true, outcome: 'VERIFIED_MERCHANT_CHANNEL_PREPARED', task: saved.task, discovery: journey.data.discovery }
        : fail('MERCHANT_DISCOVERY_STATE_SYNC_PENDING', { reason: saved.code, retrySafe: true });
    }
  });
}
