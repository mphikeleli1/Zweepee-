import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normaliseEconomicEvent, createEconomicTrackRecord, buildEconomicEvidenceProfile
} from '../src/memory/economicTrackRecord.js';

const NOW = Date.UTC(2026, 11, 19);
const payment = (overrides = {}) => ({
  eventType: 'RENT_PAYMENT', amountMinor: 650000, currency: 'ZAR',
  occurredAt: NOW, dueAt: NOW, paidAt: NOW,
  sourceType: 'PAYMENT_PROVIDER', sourceRef: 'rent-2026-12',
  counterparty: 'Landlord', ...overrides
});

test('economic events validate type, money, date and trusted source fields', () => {
  assert.equal(normaliseEconomicEvent(payment(), { now: NOW }).ok, true);
  assert.equal(normaliseEconomicEvent(payment({ amountMinor: -1 }), { now: NOW }).code, 'EVENT_INVALID');
  assert.equal(normaliseEconomicEvent(payment({ eventType: 'UNKNOWN' }), { now: NOW }).code, 'EVENT_INVALID');
  assert.equal(normaliseEconomicEvent(payment({ paidAt: NOW, dueAt: null }), { now: NOW }).code, 'DUE_DATE_REQUIRED');
  assert.equal(normaliseEconomicEvent(payment({ eventType: 'AIRTIME_PURCHASE', dueAt: NOW }), { now: NOW }).code, 'DATES_ONLY_FOR_PAYMENT_COMMITMENTS');
});

test('economic track record saves structured evidence in the encrypted personal memory store', async () => {
  const saved = [];
  const memoryStore = {
    async remember(actor, fact) { saved.push({ actor, fact }); return { ok: true, memory: fact }; },
    async list() { return saved.map(item => ({ attributes: item.fact.attributes })); }
  };
  const track = createEconomicTrackRecord({ memoryStore, now: () => NOW });
  const result = await track.record('27820000000', payment(), { sourceType: 'PAYMENT_PROVIDER' });
  assert.equal(result.ok, true);
  assert.equal(saved[0].actor, '27820000000');
  assert.equal(saved[0].fact.category, 'economic_activity');
  assert.equal(saved[0].fact.attributes.economicEvent.eventType, 'RENT_PAYMENT');
  assert.equal(saved[0].fact.status, 'USER_PROVIDED');
  assert.equal(saved[0].fact.attributes.economicEvent.evidenceStatus, 'USER_DECLARED');
});


test('trusted provider recording is the only path that can create provider-confirmed economic evidence', async () => {
  const saved = [];
  const memoryStore = {
    async remember(actor, fact) { saved.push({ actor, fact }); return { ok: true, memory: fact }; },
    async list() { return []; }
  };
  const track = createEconomicTrackRecord({ memoryStore, now: () => NOW });
  const result = await track.recordFromTrustedProvider('27820000000', payment(), { sourceRef: 'settlement:food:123' });
  assert.equal(result.ok, true);
  assert.equal(saved[0].fact.status, 'SYSTEM_VERIFIED');
  assert.equal(saved[0].fact.attributes.economicEvent.evidenceStatus, 'PROVIDER_CONFIRMED');
});

test('airtime activity is not misrepresented as income or repayment behaviour', () => {
  const event = normaliseEconomicEvent({
    eventType: 'AIRTIME_PURCHASE', amountMinor: 2500, currency: 'ZAR',
    occurredAt: NOW, sourceType: 'USER_DECLARED'
  }, { now: NOW }).event;
  const profile = buildEconomicEvidenceProfile([{ attributes: { economicEvent: event } }]);
  assert.equal(profile.eventCount, 1);
  assert.equal(profile.counts.AIRTIME_PURCHASE, 1);
  assert.equal(profile.totalsMinorByTypeAndCurrency['AIRTIME_PURCHASE:ZAR'], 2500);
  assert.equal(profile.verifiedPaymentCommitments, 0);
  assert.equal(profile.creditScore, null);
});

test('only provider-confirmed rent payments with due and paid dates contribute to on-time evidence', () => {
  const onTime = normaliseEconomicEvent(payment(), { now: NOW }).event;
  const late = normaliseEconomicEvent(payment({ paidAt: NOW + 1000, dueAt: NOW - 1000, sourceRef: 'rent-late' }), { now: NOW }).event;
  const declared = normaliseEconomicEvent(payment({ sourceType: 'USER_DECLARED', sourceRef: 'rent-said' }), { now: NOW }).event;
  const profile = buildEconomicEvidenceProfile([onTime, late, declared].map(event => ({ attributes: { economicEvent: event } })));
  assert.equal(profile.verifiedPaymentCommitments, 2);
  assert.equal(profile.verifiedOnTimePayments, 1);
  assert.equal(profile.verifiedLatePayments, 1);
  assert.equal(profile.userDeclaredCount, 1);
  assert.equal(profile.creditScoreStatus, 'NOT_CALCULATED');
});

test('natural-language recording cannot promote an event to provider-confirmed evidence', async () => {
  const saved = [];
  const track = createEconomicTrackRecord({
    memoryStore: { async remember(actor, fact) { saved.push(fact); return { ok: true }; }, async list() { return []; } },
    now: () => NOW
  });
  await track.record('27820000000', payment({ sourceType: 'PAYMENT_PROVIDER' }), { sourceType: 'PAYMENT_PROVIDER' });
  assert.equal(saved[0].attributes.economicEvent.evidenceStatus, 'USER_DECLARED');
  assert.equal(saved[0].status, 'USER_PROVIDED');
});


test('economic evidence shows continuity across months without assigning a credit score', () => {
  const november = normaliseEconomicEvent({ eventType: 'AIRTIME_PURCHASE', amountMinor: 2500, currency: 'ZAR', occurredAt: Date.UTC(2026, 10, 4), sourceType: 'USER_DECLARED' }, { now: NOW }).event;
  const december = normaliseEconomicEvent({ eventType: 'AIRTIME_PURCHASE', amountMinor: 3000, currency: 'ZAR', occurredAt: Date.UTC(2026, 11, 4), sourceType: 'USER_DECLARED' }, { now: NOW }).event;
  const profile = buildEconomicEvidenceProfile([november, december].map(event => ({ attributes: { economicEvent: event } })));
  assert.equal(profile.activeMonthsByType.AIRTIME_PURCHASE, 2);
  assert.equal(profile.creditScore, null);
});


test('economic activity can be recorded when the person does not know or provide an amount', () => {
  const parsed = normaliseEconomicEvent({ eventType: 'RENT_PAYMENT', amountMinor: null, currency: 'ZAR', occurredAt: NOW, sourceType: 'USER_DECLARED' }, { now: NOW });
  assert.equal(parsed.ok, true);
  const profile = buildEconomicEvidenceProfile([{ attributes: { economicEvent: parsed.event } }]);
  assert.equal(profile.eventCount, 1);
  assert.deepEqual(profile.totalsMinorByTypeAndCurrency, {});
  assert.equal(profile.creditScore, null);
});


test('economic profile reports monthly activity and evidence quality separately', () => {
  const provider = normaliseEconomicEvent(payment(), { now: NOW }).event;
  const declared = normaliseEconomicEvent({ eventType: 'AIRTIME_PURCHASE', amountMinor: 2500, currency: 'ZAR', occurredAt: NOW, sourceType: 'USER_DECLARED' }, { now: NOW }).event;
  const profile = buildEconomicEvidenceProfile([provider, declared].map(event => ({ attributes: { economicEvent: event } })));
  assert.equal(profile.monthlyEventCounts['2026-12:RENT_PAYMENT'], 1);
  assert.equal(profile.monthlyEventCounts['2026-12:AIRTIME_PURCHASE'], 1);
  assert.equal(profile.evidenceCounts.PROVIDER_CONFIRMED, 1);
  assert.equal(profile.evidenceCounts.USER_DECLARED, 1);
  assert.equal(profile.creditScore, null);
});


test('an unknown event date remains unknown and does not create a false active month', () => {
  const event = normaliseEconomicEvent({
    eventType: 'RENT_PAYMENT', amountMinor: null, currency: 'ZAR',
    occurredAt: null, sourceType: 'USER_DECLARED'
  }, { now: NOW }).event;
  const profile = buildEconomicEvidenceProfile([{ attributes: { economicEvent: event } }]);
  assert.equal(profile.eventCount, 1);
  assert.equal(profile.activeMonthsByType.RENT_PAYMENT, undefined);
  assert.deepEqual(profile.monthlyEventCounts, {});
});

test('only the dedicated trusted-provider path can record provider-confirmed evidence', async () => {
  const saved = [];
  const track = createEconomicTrackRecord({
    memoryStore: { async remember(actor, fact) { saved.push(fact); return { ok: true }; }, async list() { return []; } },
    now: () => NOW
  });
  await track.recordFromTrustedProvider('27820000000', payment(), { sourceRef: 'settlement:123' });
  assert.equal(saved[0].attributes.economicEvent.evidenceStatus, 'PROVIDER_CONFIRMED');
  assert.equal(saved[0].status, 'SYSTEM_VERIFIED');
});
