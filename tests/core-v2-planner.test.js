import test from 'node:test';
import assert from 'node:assert/strict';
import { validateInterpretationEnvelope } from '../src/core/interpretation/validator.js';
import { createCapabilityRegistry, DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { planValidatedTasks } from '../src/core/planning/planner.js';
import { ENTITY_SCHEMAS } from '../src/core/interpretation/entitySchemas.js';

function validated(message, tasks) {
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'i-plan',
    language: 'en',
    tasks,
    journey: { disposition: 'NONE' }
  }, message);
  assert.equal(result.ok, true);
  return result.value;
}

function task(message, taskId, intent, start = 0, end = message.length) {
  return {
    taskId,
    intent,
    evidence: [{ start, end, text: message.slice(start, end) }],
    entities: [],
    missing: [],
    confidence: 0.99
  };
}

test('registry provides a deterministic typed mapping for every canonical intent', async () => {
  const { CORE_INTENTS } = await import('../src/core/interpretation/schema.js');
  for (const intent of CORE_INTENTS) {
    assert.ok(DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent), intent);
  }
});

test('tradesperson hiring is not catalogued as business-owned quote preparation', () => {
  const hire = DEFAULT_CAPABILITY_REGISTRY.getByIntent('TRADES_HIRE');
  const business = DEFAULT_CAPABILITY_REGISTRY.getByIntent('BUSINESS_HELP');
  assert.equal(hire.capabilityId, 'commerce.trades');
  assert.equal(hire.featureIds.includes('business.quote_preparation'), false);
  assert.equal(business.featureIds.includes('business.quote_preparation'), true);
});

test('planner rejects plain or forged model output that did not pass the validator', () => {
  const result = planValidatedTasks({
    schemaVersion: '2.0',
    tasks: [{ taskId: 't-1', intent: 'JOB_SEEKING' }],
    journey: { disposition: 'NONE' }
  }, DEFAULT_CAPABILITY_REGISTRY);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNVALIDATED_INTERPRETATION');
});

test('planner recognises each Google Workspace operation as a typed Core capability without enabling execution', () => {
  const intents = [
    'GOOGLE_ACCOUNT_STATUS', 'GOOGLE_ACCOUNT_CONNECT', 'GOOGLE_DRIVE',
    'GOOGLE_DOCS_CREATE', 'GOOGLE_GMAIL_READ', 'GOOGLE_CALENDAR',
    'GOOGLE_GMAIL_REPLY', 'GOOGLE_GMAIL_ARCHIVE', 'GOOGLE_GMAIL_TRASH'
  ];
  for (const intent of intents) {
    const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent);
    assert.ok(capability, intent);
    assert.equal(capability.capabilityId, 'productivity.work_assistant', intent);
  }
});

test('public tenders have a distinct canonical capability and fail closed until an adapter exists', () => {
  const message = 'Find government tenders for plumbing';
  const envelope = validated(message, [task(message, 'tender-task', 'PUBLIC_TENDERS')]);
  const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent('PUBLIC_TENDERS');
  assert.equal(capability.capabilityId, 'public.procurement');
  assert.equal(capability.supportedIntents.includes('PUBLIC_TENDERS'), true);
  assert.equal(capability.availability, 'PREPARATION_ONLY');
  const result = planValidatedTasks(envelope, createCapabilityRegistry({
    'public.procurement': { availability: 'DISABLED', supportedIntents: [] }
  }));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CAPABILITY_UNAVAILABLE');
  assert.equal(result.intent, 'PUBLIC_TENDERS');
});

test('public tender entities remain exact evidence-bound fields', () => {
  const message = 'Find tender TND-2026-001 from City of Joburg';
  const ref = 'TND-2026-001';
  const buyer = 'City of Joburg';
  const refStart = message.indexOf(ref);
  const buyerStart = message.indexOf(buyer);
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'tender-evidence', language: 'en',
    tasks: [{
      taskId: 'tender-task', intent: 'PUBLIC_TENDERS',
      evidence: [{ start: 0, end: message.length, text: message }],
      entities: [
        { type: 'tender_reference', value: ref, evidence: { start: refStart, end: refStart + ref.length, text: ref } },
        { type: 'buyer', value: buyer, evidence: { start: buyerStart, end: buyerStart + buyer.length, text: buyer } }
      ], missing: [], confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, message, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(result.ok, true);
  assert.deepEqual(result.value.tasks[0].entities.map(item => item.type), ['tender_reference', 'buyer']);
});

test('planned Core tasks carry the heavyweight vertical ownership crosswalk', () => {
  const message = 'Find a public tender and a job';
  const envelope = validated(message, [
    task(message, 'tender-task', 'PUBLIC_TENDERS', 0, message.indexOf(' and')),
    task(message, 'job-task', 'JOB_SEEKING', message.indexOf('job'), message.length)
  ]);
  const result = planValidatedTasks(envelope, DEFAULT_CAPABILITY_REGISTRY);
  assert.equal(result.ok, true);
  assert.ok(result.tasks[0].capabilityVerticalIds.includes('tenders'));
  assert.ok(result.tasks[1].capabilityVerticalIds.includes('jobs_careers'));
});

test('planner maps a validated job request to the employment capability without executing it', () => {
  const message = 'Find me a job';
  const envelope = validated(message, [task(message, 't-1', 'JOB_SEEKING')]);
  const result = planValidatedTasks(envelope, DEFAULT_CAPABILITY_REGISTRY);
  assert.equal(result.ok, true);
  assert.equal(result.tasks[0].capabilityId, 'employment.candidate');
  assert.equal(result.tasks[0].status, 'PLANNED');
  assert.equal(result.tasks[0].availability, 'PREPARATION_ONLY');
});

test('planner preserves multi-intent order and gives each task its own capability', () => {
  const message = 'Find me a job and order groceries';
  const firstEnd = message.indexOf(' and');
  const secondStart = message.indexOf('order');
  const envelope = validated(message, [
    task(message, 'job-task', 'JOB_SEEKING', 0, firstEnd),
    task(message, 'food-task', 'FOOD_GROCERY_ORDER', secondStart, message.length)
  ]);
  const result = planValidatedTasks(envelope, DEFAULT_CAPABILITY_REGISTRY);
  assert.equal(result.ok, true);
  assert.deepEqual(result.tasks.map((item) => item.taskId), ['job-task', 'food-task']);
  assert.deepEqual(result.tasks.map((item) => item.capabilityId), ['employment.candidate', 'commerce.food']);
  assert.deepEqual(result.tasks.map((item) => item.order), [0, 1]);
});

test('disabled capability fails closed without planning partial work', () => {
  const message = 'Find me a job';
  const envelope = validated(message, [task(message, 't-1', 'JOB_SEEKING')]);
  const registry = createCapabilityRegistry({
    'employment.candidate': { availability: 'DISABLED' }
  });
  const result = planValidatedTasks(envelope, registry);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CAPABILITY_UNAVAILABLE');
  assert.equal(result.tasks, undefined);
});

test('planner rejects an intent outside the adapter capability allowlist', () => {
  const message = 'Apply for a grant and file my taxes';
  const envelope = validated(message, [task(message, 'tax-task', 'TAX_SARS')]);
  const registry = createCapabilityRegistry({
    'services.sa_administration': {
      availability: 'PREPARATION_ONLY',
      supportedIntents: ['GOV_APPLICATION', 'NSFAS', 'SASSA']
    }
  });
  const result = planValidatedTasks(envelope, registry);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CAPABILITY_INTENT_UNSUPPORTED');
  assert.equal(result.intent, 'TAX_SARS');
});

test('registry rejects unknown or invalid availability overrides', () => {
  assert.throws(() => createCapabilityRegistry({ unknown: { availability: 'LIVE_VERIFIED' } }));
  assert.throws(() => createCapabilityRegistry({ 'employment.candidate': { availability: 'MAYBE_LIVE' } }));
});


test('planner preserves validator-checked confidence for deterministic adapters', () => {
  const message = 'Remember that I moved to Sandton';
  const envelope = validated(message, [task(message, 'memory-confidence', 'PERSONAL_MEMORY')]);
  const plan = planValidatedTasks(envelope, DEFAULT_CAPABILITY_REGISTRY);
  assert.equal(plan.ok, true);
  assert.equal(plan.tasks[0].confidence, 0.99);
});
