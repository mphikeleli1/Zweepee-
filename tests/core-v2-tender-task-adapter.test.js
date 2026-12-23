import test from 'node:test';
import assert from 'node:assert/strict';
import { createTenderTaskAdapter, resolveTenderAnswerSchema } from '../src/core/adapters/tenderTaskAdapter.js';

function makeStores(initialTask) {
  let task = structuredClone(initialTask);
  const journeys = new Map();
  const taskStore = {
    async get(actorId, taskId) {
      return actorId === task.actorId && taskId === task.taskId ? structuredClone(task) : null;
    },
    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, next) {
      if (actorId !== task.actorId || taskId !== task.taskId ||
          task.version !== expectedVersion || task.status !== expectedStatus) return false;
      task = structuredClone(next);
      return true;
    },
    current() { return structuredClone(task); }
  };
  const journeyStore = {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (journeys.has(key)) return false;
      journeys.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, journeyId) {
      const value = journeys.get(actorId + ':' + journeyId);
      return value ? structuredClone(value) : null;
    },
    async compareAndSwap(actorId, journeyId, expectedVersion, next) {
      const key = actorId + ':' + journeyId;
      const current = journeys.get(key);
      if (!current || current.version !== expectedVersion) return false;
      journeys.set(key, structuredClone(next));
      return true;
    },
    async listByActor(actorId) {
      return [...journeys.values()]
        .filter((item) => item.actorId === actorId)
        .map((item) => structuredClone(item));
    }
  };
  return { taskStore, journeyStore, currentTask: () => structuredClone(task) };
}

function plannedTask(intent = 'PUBLIC_TENDER_DISCOVERY', entities = []) {
  return {
    taskId: 'tender-task-1',
    actorId: 'actor:one',
    capabilityId: 'procurement.public_tenders',
    intent,
    status: 'PLANNED',
    version: 1,
    entities,
    pendingQuestion: null,
    confirmedInputs: [],
    preparedActionRef: null
  };
}

const entity = (type, value) => ({ type, value });

test('discovery uses one Core journey, includes operating area in direct source search and never submits', async () => {
  const stores = makeStores(plannedTask());
  let sourceInput;
  const adapter = createTenderTaskAdapter({
    ...stores,
    tenderSearchClient: {
      async search(input) {
        sourceInput = input;
        return { ok: true, source: 'NATIONAL_TREASURY_ETENDERS_OCDS', checkedAt: '2026-12-23T10:00:00Z',
          results: [{ sourceId: 'ocds-1', title: 'Protective clothing', deliveryLocations: ['Gauteng'] }],
          sideEffects: false };
      }
    }
  });
  const started = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  assert.equal(started.ok, true);
  assert.equal(started.journey.capability, 'procurement.public_tenders');
  assert.equal(started.journey.currentQuestion.questionId, 'tenders:public_tender_discovery:work_scope');
  const area = await adapter.advance({ actorId: 'actor:one', journey: started.journey,
    answer: 'Protective clothing', inboundEventId: 'm1', now: 200 });
  const category = await adapter.advance({ actorId: 'actor:one', journey: area.journey,
    answer: 'Gauteng', inboundEventId: 'm2', now: 300 });
  const prepared = await adapter.advance({ actorId: 'actor:one', journey: category.journey,
    answer: 'Workwear', inboundEventId: 'm3', now: 400 });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.outcome, 'TENDER_INTAKE_CAPTURED');
  assert.equal(sourceInput.operatingLocation, 'Gauteng');
  assert.equal(prepared.task.status, 'PREPARED');
  assert.equal(prepared.task.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(prepared.task.preparedActionRef.sourceSearch.results[0].sourceId, 'ocds-1');
  assert.equal(prepared.task.preparedActionRef.sourceSearch.results[0].businessMatch.relevanceScore, 67);
  assert.equal(prepared.task.preparedActionRef.sourceSearch.results[0].businessMatch.eligibility, 'NOT_ASSESSED');
  assert.equal(prepared.task.preparedActionRef.sourceSearch.sideEffects, false);
});

test('bid preparation records an unlisted reference as unverified, never as a verified tender', async () => {
  const stores = makeStores(plannedTask('PUBLIC_TENDER_BID_PREPARATION', [
    entity('tender_reference', 'TND-UNKNOWN'),
    entity('business_name', 'Example Supplies'),
    entity('bid_scope', 'Protective clothing'),
    entity('supplier_csd_status', 'NOT_SURE'),
    entity('supplier_tax_status', 'NOT_SURE'),
    entity('supplier_bbbee_status', 'NOT_SURE'),
    entity('supplier_industry_certification_status', 'NOT_SURE')
  ]));
  const adapter = createTenderTaskAdapter({
    ...stores,
    tenderSearchClient: {
      async lookupReference(reference) {
        assert.equal(reference, 'TND-UNKNOWN');
        return { ok: true, found: false, reference, source: 'NATIONAL_TREASURY_ETENDERS_OCDS',
          coverageWarning: 'Not found in this feed; this is not proof no notice exists.' };
      }
    }
  });
  const result = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'TENDER_REFERENCE_REQUIRES_OFFICIAL_VERIFICATION');
  assert.equal(result.task.preparedActionRef.preparationStatus, 'REFERENCE_REQUIRES_OFFICIAL_VERIFICATION');
  assert.equal(result.task.preparedActionRef.listingVerification, 'REFERENCE_NOT_FOUND_IN_TREASURY_FEED');
  assert.equal(result.task.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
});

test('status lookup reports an absent feed match without inventing a tender status', async () => {
  const stores = makeStores(plannedTask('PUBLIC_TENDER_STATUS', [
    entity('tender_reference', 'TND-UNKNOWN'),
    entity('procuring_entity', 'Example Department')
  ]));
  const adapter = createTenderTaskAdapter({
    ...stores,
    tenderSearchClient: { async lookupReference() {
      return { ok: true, found: false, reference: 'TND-UNKNOWN', source: 'NATIONAL_TREASURY_ETENDERS_OCDS' };
    } }
  });
  const result = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'TENDER_REFERENCE_NOT_FOUND_IN_FEED');
  assert.equal(result.task.preparedActionRef.statusVerification, 'NOT_FOUND_IN_TREASURY_FEED');
  assert.equal(result.task.preparedActionRef.sourceLookup.found, false);
});

test('tender adapter refuses cross-actor task starts', async () => {
  const stores = makeStores(plannedTask());
  const adapter = createTenderTaskAdapter(stores);
  const result = await adapter.start({ actorId: 'actor:other', task: stores.currentTask() });
  assert.deepEqual(result, { ok: false, code: 'INVALID_TENDER_TASK' });
});

test('replayed tender starts reuse the same Core journey and do not duplicate it', async () => {
  const stores = makeStores(plannedTask());
  const adapter = createTenderTaskAdapter(stores);
  const first = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  const replay = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 200 });
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.journey.journeyId, first.journey.journeyId);
  assert.equal(replay.task.version, stores.currentTask().version);
});

test('missing official source fails closed after intake without fabricating results', async () => {
  const stores = makeStores(plannedTask('PUBLIC_TENDER_DISCOVERY', [
    entity('work_scope', 'Construction'),
    entity('operating_location', 'Gauteng'),
    entity('industry_category', 'Construction')
  ]));
  const adapter = createTenderTaskAdapter(stores);
  const result = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'TENDER_SOURCE_NOT_CONFIGURED');
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.task.preparedActionRef.preparationStatus, 'SOURCE_RETRY_REQUIRED');
  assert.equal(result.task.preparedActionRef.sourceState, 'SOURCE_UNAVAILABLE');
  assert.equal(result.task.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
});

test('source exceptions park a complete tender request in a durable retry-required state', async () => {
  const stores = makeStores(plannedTask('PUBLIC_TENDER_DISCOVERY', [
    entity('work_scope', 'Construction'),
    entity('operating_location', 'Gauteng'),
    entity('industry_category', 'Construction')
  ]));
  const adapter = createTenderTaskAdapter({
    ...stores,
    tenderSearchClient: { async search() { throw new Error('network unavailable'); } }
  });
  const result = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'TENDER_SOURCE_UNAVAILABLE');
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.task.preparedActionRef.sourceFailure.code, 'TENDER_SOURCE_UNAVAILABLE');
  assert.equal(result.task.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
});


test('discovery attaches conservative relevance evidence without claiming supplier eligibility', async () => {
  const stores = makeStores(plannedTask('PUBLIC_TENDER_DISCOVERY', [
    entity('work_scope', 'Protective clothing'),
    entity('operating_location', 'Gauteng'),
    entity('industry_category', 'Workwear')
  ]));
  const adapter = createTenderTaskAdapter({
    ...stores,
    tenderSearchClient: {
      async search() {
        return {
          ok: true,
          source: 'NATIONAL_TREASURY_ETENDERS_OCDS',
          results: [{
            sourceId: 'ocds-match-1',
            title: 'Protective clothing and workwear supply',
            matchEvidence: { operatingLocation: 'NOT_STATED_BY_SOURCE' }
          }],
          sideEffects: false
        };
      }
    }
  });
  const result = await adapter.start({
    actorId: 'actor:one', task: stores.currentTask(), now: 500
  });
  assert.equal(result.ok, true);
  const match = result.task.preparedActionRef.sourceSearch.results[0].businessMatch;
  assert.equal(match.relevanceScore, 100);
  assert.equal(match.locationEvidence, 'NOT_CONFIRMED_BY_SOURCE');
  assert.equal(match.eligibility, 'NOT_ASSESSED');
  assert.equal(match.compliance, 'NOT_VERIFIED');
});


test('bid preparation records supplier declarations as unverified and builds source-document review items', async () => {
  const stores = makeStores(plannedTask('PUBLIC_TENDER_BID_PREPARATION', [
    entity('tender_reference', 'TND-123'),
    entity('business_name', 'Example Supplies'),
    entity('bid_scope', 'Protective clothing'),
    entity('supplier_csd_status', 'YES'),
    entity('supplier_tax_status', 'NOT_SURE'),
    entity('supplier_bbbee_status', 'YES'),
    entity('supplier_industry_certification_status', 'NO')
  ]));
  const adapter = createTenderTaskAdapter({
    ...stores,
    tenderSearchClient: {
      async lookupReference() {
        return {
          ok: true, found: true, source: 'NATIONAL_TREASURY_ETENDERS_OCDS',
          tender: {
            title: 'Protective clothing supply',
            documents: [{ title: 'Invitation to Bid', url: 'https://example.gov.za/itb.pdf' }]
          }
        };
      }
    }
  });
  const result = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 700 });
  assert.equal(result.ok, true);
  const readiness = result.task.preparedActionRef.supplierReadiness;
  assert.equal(readiness.state, 'SUPPLIER_DECLARATIONS_CAPTURED_UNVERIFIED');
  assert.equal(readiness.checks.find((item) => item.key === 'csd_registration').status, 'USER_DECLARED_YES');
  assert.equal(readiness.checks.find((item) => item.key === 'csd_registration').verified, false);
  assert.equal(readiness.sourceDocumentChecklist[0].mandatory, 'NOT_ASSESSED');
  assert.equal(readiness.eligibility, 'NOT_ASSESSED');
  const bidPack = result.task.preparedActionRef.bidPack;
  assert.equal(bidPack.state, 'PREPARATION_CHECKLIST_ONLY');
  assert.equal(bidPack.listedDocuments[0].title, 'Invitation to Bid');
  assert.equal(bidPack.listedDocuments[0].mandatory, 'NOT_ASSESSED');
  assert.equal(bidPack.rawDocumentsStoredInTask, false);
  assert.equal(bidPack.submission, 'NOT_SUBMITTED');
  assert.equal(result.task.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
});


test('supplier readiness questions accept only structured yes/no/not-sure choices', () => {
  const schema = resolveTenderAnswerSchema({
    capability: 'procurement.public_tenders',
    data: { adapter: 'core.public-tenders.v1' },
    currentQuestion: {
      answerContract: { type: 'choice', allowedValues: ['YES', 'NO', 'NOT_SURE'] }
    }
  });
  assert.equal(schema.validate('yes'), true);
  assert.equal(schema.validate('NOT_SURE'), true);
  assert.equal(schema.validate('maybe'), false);
  assert.equal(schema.validate(''), false);
});
