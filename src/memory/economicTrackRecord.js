const EVENT_TYPES = new Set([
  'AIRTIME_PURCHASE', 'DATA_PURCHASE', 'RENT_PAYMENT', 'UTILITY_PAYMENT',
  'INCOME_RECEIVED', 'INVOICE_PAYMENT', 'STOKVEL_CONTRIBUTION',
  'WORK_COMPLETED', 'BUSINESS_SALE', 'OTHER_PURCHASE'
]);
const SOURCE_TYPES = new Set(['USER_DECLARED', 'DOCUMENT_SUPPLIED', 'CONNECTED_PROVIDER', 'PAYMENT_PROVIDER']);
const OBLIGATION_TYPES = new Set(['RENT_PAYMENT', 'UTILITY_PAYMENT', 'INVOICE_PAYMENT', 'STOKVEL_CONTRIBUTION']);
const clean = value => typeof value === 'string' ? value.trim() : '';

function validDate(value) {
  return Number.isSafeInteger(value) && value > 0;
}

export function normaliseEconomicEvent(input, { now = Date.now() } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, code: 'EVENT_INVALID' };
  const eventType = clean(input.eventType).toUpperCase();
  const sourceType = clean(input.sourceType).toUpperCase();
  const currency = clean(input.currency || 'ZAR').toUpperCase();
  const amountMinor = input.amountMinor;
  const occurredAt = input.occurredAt === undefined ? null : input.occurredAt;
  if (!EVENT_TYPES.has(eventType) || !SOURCE_TYPES.has(sourceType) ||
      !/^[A-Z]{3}$/.test(currency) || !(amountMinor === null || amountMinor === undefined || Number.isSafeInteger(amountMinor)) ||
      (amountMinor !== null && amountMinor !== undefined && (amountMinor < 0 || amountMinor > 9_000_000_000_000)) ||
      (occurredAt !== null && (!validDate(occurredAt) || occurredAt > now + 24 * 60 * 60 * 1000))) {
    return { ok: false, code: 'EVENT_INVALID' };
  }
  const dueAt = input.dueAt === undefined || input.dueAt === null ? null : input.dueAt;
  const paidAt = input.paidAt === undefined || input.paidAt === null ? null : input.paidAt;
  if ((dueAt !== null && !validDate(dueAt)) || (paidAt !== null && !validDate(paidAt))) {
    return { ok: false, code: 'EVENT_DATES_INVALID' };
  }
  if ((dueAt !== null || paidAt !== null) && !OBLIGATION_TYPES.has(eventType)) {
    return { ok: false, code: 'DATES_ONLY_FOR_PAYMENT_COMMITMENTS' };
  }
  if (paidAt !== null && dueAt === null) return { ok: false, code: 'DUE_DATE_REQUIRED' };
  const evidenceStatus = sourceType === 'PAYMENT_PROVIDER' || sourceType === 'CONNECTED_PROVIDER'
    ? 'PROVIDER_CONFIRMED'
    : sourceType === 'DOCUMENT_SUPPLIED' ? 'DOCUMENT_SUPPLIED' : 'USER_DECLARED';
  return {
    ok: true,
    event: {
      eventType, amountMinor: amountMinor === undefined ? null : amountMinor, currency, occurredAt,
      counterparty: clean(input.counterparty).slice(0, 120) || null,
      dueAt, paidAt, evidenceStatus,
      sourceType,
      sourceRef: clean(input.sourceRef).slice(0, 160) || null
    }
  };
}

function formatAmount(amountMinor, currency) {
  return amountMinor === null ? 'amount not provided' : currency + ' ' + (amountMinor / 100).toFixed(2);
}

function eventStatement(event) {
  const labels = {
    AIRTIME_PURCHASE: 'Airtime purchase',
    DATA_PURCHASE: 'Data purchase',
    RENT_PAYMENT: 'Rent payment',
    UTILITY_PAYMENT: 'Utility payment',
    INCOME_RECEIVED: 'Income received',
    INVOICE_PAYMENT: 'Invoice payment',
    STOKVEL_CONTRIBUTION: 'Stokvel contribution',
    WORK_COMPLETED: 'Work completed',
    BUSINESS_SALE: 'Business sale',
    OTHER_PURCHASE: 'Purchase'
  };
  return labels[event.eventType] + ': ' + formatAmount(event.amountMinor, event.currency) +
    (event.counterparty ? ' — ' + event.counterparty : '');
}

/**
 * Economic records are evidence, not a credit decision. Source type is supplied
 * by a trusted integration, never copied from untrusted message text.
 */
export function createEconomicTrackRecord({ memoryStore, now = () => Date.now() } = {}) {
  if (!memoryStore || typeof memoryStore.remember !== 'function' || typeof memoryStore.list !== 'function') {
    throw new TypeError('MRAI_PERSONAL_MEMORY_STORE_REQUIRED');
  }
  async function saveEvent(actor, input, sourceType, sourceRef) {
    const trustedInput = { ...input, sourceType, sourceRef };
    const parsed = normaliseEconomicEvent(trustedInput, { now: now() });
    if (!parsed.ok) return parsed;
    const event = parsed.event;
    return memoryStore.remember(actor, {
      category: 'economic_activity',
      statement: eventStatement(event),
      sourceType: sourceType === 'USER_DECLARED' ? 'WHATSAPP_MESSAGE' : 'CONNECTED_SERVICE',
      sourceRef: event.sourceRef,
      status: event.evidenceStatus === 'PROVIDER_CONFIRMED' ? 'SYSTEM_VERIFIED' : 'USER_PROVIDED',
      attributes: { economicEvent: event }
    });
  }
  return Object.freeze({
    async record(actor, input, { sourceRef = null } = {}) {
      // Natural-language capture is always self-reported. Never accept an
      // evidence level or provider source from extracted text or caller options.
      return saveEvent(actor, input, 'USER_DECLARED', sourceRef);
    },
    async recordFromTrustedProvider(actor, input, { sourceRef } = {}) {
      // Reserved for authenticated, server-side provider settlement paths.
      if (!clean(sourceRef)) return { ok: false, code: 'TRUSTED_SOURCE_REFERENCE_REQUIRED' };
      return saveEvent(actor, input, 'PAYMENT_PROVIDER', sourceRef);
    },
    async profile(actor, limit = 100) {
      const memories = await memoryStore.list(actor, limit);
      return buildEconomicEvidenceProfile(memories);
    }
  });
}

/**
 * A factual evidence summary only. It deliberately does not manufacture a
 * credit score, rank a person, or infer income from purchases.
 */
export function buildEconomicEvidenceProfile(memories = []) {
  const events = memories
    .map(memory => memory?.attributes?.economicEvent)
    .filter(event => event && EVENT_TYPES.has(event.eventType));
  const counts = {};
  const monthsByType = {};
  const totalsByTypeAndCurrency = {};
  const monthlyEventCounts = {};
  const evidenceCounts = { PROVIDER_CONFIRMED: 0, DOCUMENT_SUPPLIED: 0, USER_DECLARED: 0 };
  const verifiedObligations = [];
  let providerConfirmedCount = 0;
  let userDeclaredCount = 0;
  for (const event of events) {
    counts[event.eventType] = (counts[event.eventType] || 0) + 1;
    // Unknown dates remain in the record but never create a fabricated month.
    if (validDate(event.occurredAt)) {
      const date = new Date(event.occurredAt);
      const month = date.getUTCFullYear() + '-' + String(date.getUTCMonth() + 1).padStart(2, '0');
      if (!monthsByType[event.eventType]) monthsByType[event.eventType] = new Set();
      monthsByType[event.eventType].add(month);
      const monthKey = month + ':' + event.eventType;
      monthlyEventCounts[monthKey] = (monthlyEventCounts[monthKey] || 0) + 1;
    }
    if (Object.hasOwn(evidenceCounts, event.evidenceStatus)) evidenceCounts[event.evidenceStatus]++;
    const key = event.eventType + ':' + event.currency;
    if (Number.isSafeInteger(event.amountMinor)) {
      totalsByTypeAndCurrency[key] = (totalsByTypeAndCurrency[key] || 0) + event.amountMinor;
    }
    if (event.evidenceStatus === 'PROVIDER_CONFIRMED') providerConfirmedCount++;
    if (event.evidenceStatus === 'USER_DECLARED') userDeclaredCount++;
    if (event.evidenceStatus === 'PROVIDER_CONFIRMED' &&
        OBLIGATION_TYPES.has(event.eventType) &&
        validDate(event.dueAt) && validDate(event.paidAt)) {
      verifiedObligations.push({
        eventType: event.eventType,
        dueAt: event.dueAt,
        paidAt: event.paidAt,
        onTime: event.paidAt <= event.dueAt
      });
    }
  }
  const onTimeCount = verifiedObligations.filter(item => item.onTime).length;
  return {
    eventCount: events.length,
    counts,
    activeMonthsByType: Object.fromEntries(Object.entries(monthsByType).map(([type, months]) => [type, months.size])),
    totalsMinorByTypeAndCurrency: totalsByTypeAndCurrency,
    monthlyEventCounts,
    evidenceCounts,
    providerConfirmedCount,
    userDeclaredCount,
    verifiedPaymentCommitments: verifiedObligations.length,
    verifiedOnTimePayments: onTimeCount,
    verifiedLatePayments: verifiedObligations.length - onTimeCount,
    creditScore: null,
    creditScoreStatus: 'NOT_CALCULATED'
  };
}
