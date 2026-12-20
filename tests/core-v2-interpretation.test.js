import test from 'node:test';
import assert from 'node:assert/strict';
import { validateInterpretationEnvelope } from '../src/core/interpretation/validator.js';
import { CONFIDENCE_THRESHOLDS, ENTITY_SCHEMAS } from '../src/core/interpretation/entitySchemas.js';
import { getHeavyweightGuide } from '../src/lib/heavyweightGuides.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';

const message = 'Please find me a job as a drone pilot';
const activeJourney = {
  journeyId: 'journey-1',
  questionId: 'question-4',
  stateVersion: 7,
  answerSchema: { validate: (value) => ['yes', 'no'].includes(value) }
};

function task(overrides = {}) {
  return {
    taskId: 'task-1',
    intent: 'JOB_SEEKING',
    evidence: [{ start: 12, end: message.length, text: message.slice(12) }],
    entities: [],
    missing: [],
    confidence: 0.96,
    ...overrides
  };
}

function envelope(overrides = {}) {
  return {
    schemaVersion: '2.0',
    interpretationId: 'interpretation-1',
    language: 'en',
    tasks: [task()],
    journey: { disposition: 'NEW_REQUEST' },
    ...overrides
  };
}

test('accepts a grounded new request that interrupts an active journey without advancing it', () => {
  const result = validateInterpretationEnvelope(
    envelope({ journey: { disposition: 'NEW_REQUEST' } }),
    message,
    { activeJourney }
  );
  assert.equal(result.ok, true);
  assert.equal(result.value.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(result.value.journey.disposition, 'NEW_REQUEST');
});

test('rejects evidence that is not an exact span of the user message', () => {
  const result = validateInterpretationEnvelope(
    envelope({ tasks: [task({ evidence: [{ start: 12, end: message.length, text: 'find me a job as a doctor' }] })] }),
    message
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNSUPPORTED_OR_UNGROUNDED_EVIDENCE');
});

test('rejects a model-invented entity even when the intent evidence is grounded', () => {
  const result = validateInterpretationEnvelope(
    envelope({
      tasks: [task({
        entities: [{
          type: 'destination',
          value: 'CCMA',
          evidence: { start: 0, end: 6, text: 'Please' }
        }]
      })]
    }),
    message,
    { entitySchemas: { JOB_SEEKING: ['destination'] } }
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'ENTITY_VALUE_NOT_EXACT_EVIDENCE');
});

test('rejects an entity whose quoted evidence does not match its source offsets', () => {
  const result = validateInterpretationEnvelope(
    envelope({
      tasks: [task({
        entities: [{
          type: 'role',
          value: 'drone pilot',
          evidence: { start: 32, end: 43, text: 'store manager' }
        }]
      })]
    }),
    message,
    { entitySchemas: { JOB_SEEKING: ['role'] } }
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNGROUNDED_ENTITY');
});

test('rejects low-confidence interpretations rather than silently routing them', () => {
  const result = validateInterpretationEnvelope(
    envelope({ tasks: [task({ confidence: 0.2 })] }),
    message
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LOW_CONFIDENCE');
});

test('rejects an answer that also contains a new task', () => {
  const result = validateInterpretationEnvelope(
    envelope({
      journey: {
        disposition: 'ANSWER',
        journeyId: activeJourney.journeyId,
        questionId: activeJourney.questionId,
        stateVersion: activeJourney.stateVersion,
        answer: { value: 'yes', evidence: { start: 0, end: message.length, text: message } }
      }
    }),
    message,
    { activeJourney }
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'ANSWER_CANNOT_CONTAIN_NEW_TASKS');
});

test('rejects an answer attached to a stale journey version', () => {
  const result = validateInterpretationEnvelope(
    envelope({
      tasks: [],
      journey: {
        disposition: 'ANSWER',
        journeyId: activeJourney.journeyId,
        questionId: activeJourney.questionId,
        stateVersion: 6,
        answer: { value: 'yes', evidence: { start: 0, end: message.length, text: message } }
      }
    }),
    message,
    { activeJourney }
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'ACTIVE_JOURNEY_REFERENCE_MISMATCH');
});

test('accepts only a whole-message answer to the exact pending question and validates its answer schema', () => {
  const answer = 'yes';
  const result = validateInterpretationEnvelope(
    {
      schemaVersion: '2.0',
      interpretationId: 'interpretation-2',
      language: 'en',
      tasks: [],
      journey: {
        disposition: 'ANSWER',
        journeyId: activeJourney.journeyId,
        questionId: activeJourney.questionId,
        stateVersion: activeJourney.stateVersion,
        answer: { value: answer, evidence: { start: 0, end: answer.length, text: answer } }
      }
    },
    answer,
    { activeJourney }
  );
  assert.equal(result.ok, true);
  assert.equal(result.value.journey.answer.value, 'yes');
});

test('rejects an answer value outside the exact pending question contract', () => {
  const answer = 'maybe';
  const result = validateInterpretationEnvelope(
    {
      schemaVersion: '2.0',
      interpretationId: 'interpretation-3',
      language: 'en',
      tasks: [],
      journey: {
        disposition: 'ANSWER',
        journeyId: activeJourney.journeyId,
        questionId: activeJourney.questionId,
        stateVersion: activeJourney.stateVersion,
        answer: { value: answer, evidence: { start: 0, end: answer.length, text: answer } }
      }
    },
    answer,
    { activeJourney }
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'ACTIVE_ANSWER_SCHEMA_REJECTED');
});

test('rejects unsupported intent values', () => {
  const result = validateInterpretationEnvelope(
    envelope({ tasks: [task({ intent: 'KFC_ORDER_NOW' })] }),
    message
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNSUPPORTED_INTENT');
});


test('education applications are a first-class Core intent with a separate preparation-only capability', () => {
  const educationMessage = 'Help me apply for my child to high school';
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'education-1', language: 'en',
    tasks: [{
      taskId: 'education-task-1', intent: 'EDUCATION_APPLICATION',
      evidence: [{ start: 0, end: educationMessage.length, text: educationMessage }],
      entities: [], missing: [], confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, educationMessage);
  assert.equal(result.ok, true);
  const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent('EDUCATION_APPLICATION');
  assert.equal(capability.capabilityId, 'education.applications');
  assert.equal(capability.availability, 'PREPARATION_ONLY');
  assert.ok(capability.featureIds.includes('education.profile_and_application_domain'));
});

test('canonical immigration intent accepts a grounded request with details left for the guided journey', () => {
  const request = 'Please help with immigration administration';
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'immigration-intent-1', language: 'en',
    tasks: [{
      taskId: 'immigration-task', intent: 'IMMIGRATION_DIASPORA',
      evidence: [{ start: 0, end: request.length, text: request }],
      entities: [], missing: ['visa_type', 'destination_country'],
      confidence: 0.90
    }],
    journey: { disposition: 'NONE' }
  }, request, { entitySchemas: ENTITY_SCHEMAS, confidenceThresholds: CONFIDENCE_THRESHOLDS });
  assert.equal(result.ok, true);
  const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent('IMMIGRATION_DIASPORA');
  assert.equal(capability.capabilityId, 'services.sa_administration');
  assert.equal(capability.availability, 'PREPARATION_ONLY');
  const guide = getHeavyweightGuide('HOME_AFFAIRS');
  assert.ok(guide);
  assert.match(guide.steps[0].question, /visa\\/permit/i);
  assert.equal(guide.officialUrl, 'https://myhomeaffairsonline.dha.gov.za/');
});

test('immigration interpretations below the configured confidence threshold are rejected', () => {
  const request = 'Please help with immigration administration';
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'immigration-intent-low-confidence', language: 'en',
    tasks: [{
      taskId: 'immigration-task-low-confidence', intent: 'IMMIGRATION_DIASPORA',
      evidence: [{ start: 0, end: request.length, text: request }],
      entities: [], missing: [],
      confidence: 0.84
    }],
    journey: { disposition: 'NONE' }
  }, request, { entitySchemas: ENTITY_SCHEMAS, confidenceThresholds: CONFIDENCE_THRESHOLDS });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LOW_CONFIDENCE');
});

test('profile name updates require a first-class Core capability', () => {
  const nameMessage = 'My name is Busani';
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'profile-name-1', language: 'en',
    tasks: [{ taskId: 'profile-name-task', intent: 'PROFILE_MANAGEMENT',
      evidence: [{ start: 0, end: nameMessage.length, text: nameMessage }],
      entities: [
        { type: 'operation', value: 'My name is', evidence: { start: 0, end: 10, text: 'My name is' } },
        { type: 'name', value: 'Busani', evidence: { start: 11, end: 17, text: 'Busani' } }
      ],
      missing: [], confidence: 0.99 }],
    journey: { disposition: 'NONE' }
  }, nameMessage, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(result.ok, true);
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('PROFILE_MANAGEMENT').capabilityId, 'profile.personal_details');
});

test('account deletion is a Core intent with a deterministic privacy capability', () => {
  const request = 'Please delete my mrAI account';
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'account-erasure-1',
    language: 'en',
    tasks: [{
      taskId: 'account-erasure-task',
      intent: 'ACCOUNT_MANAGEMENT',
      evidence: [{ start: 0, end: request.length, text: request }],
      entities: [{
        type: 'operation',
        value: 'delete my mrAI account',
        evidence: { start: 7, end: request.length, text: 'delete my mrAI account' }
      }],
      missing: [],
      confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, request, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(result.ok, true);
  const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent('ACCOUNT_MANAGEMENT');
  assert.equal(capability.capabilityId, 'privacy.account_management');
  assert.ok(capability.featureIds.includes('privacy.account_management'));
});


test('personal memory requires a grounded self-reference and a supported non-sensitive category', () => {
  const memoryMessage = 'I moved into a new apartment';
  const span = (value, source = memoryMessage) => {
    const start = source.indexOf(value);
    assert.notEqual(start, -1);
    return { start, end: start + value.length, text: value };
  };
  const accepted = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'personal-memory-1',
    language: 'en',
    tasks: [{
      taskId: 'memory-task-1',
      intent: 'PERSONAL_MEMORY',
      evidence: [span(memoryMessage)],
      entities: [
        { type: 'subject', value: 'I', evidence: span('I') },
        { type: 'category', value: 'HOME', evidence: span('apartment') }
      ],
      missing: [],
      confidence: 0.96
    }],
    journey: { disposition: 'NONE' }
  }, memoryMessage, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.value.tasks[0].intent, 'PERSONAL_MEMORY');
  const memoryCapability = DEFAULT_CAPABILITY_REGISTRY.getByIntent('PERSONAL_MEMORY');
  assert.equal(memoryCapability.capabilityId, 'memory.personal_vault');
  assert.equal(memoryCapability.requiresApproval, false);

  const thirdPartyMessage = 'He moved into a new apartment';
  const thirdPartySpan = value => {
    const start = thirdPartyMessage.indexOf(value);
    return { start, end: start + value.length, text: value };
  };
  const rejected = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'personal-memory-2',
    language: 'en',
    tasks: [{
      taskId: 'memory-task-2',
      intent: 'PERSONAL_MEMORY',
      evidence: [thirdPartySpan(thirdPartyMessage)],
      entities: [
        { type: 'subject', value: 'He', evidence: thirdPartySpan('He') },
        { type: 'category', value: 'HOME', evidence: thirdPartySpan('apartment') }
      ],
      missing: [],
      confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, thirdPartyMessage, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(rejected.ok, false);
  assert.equal(rejected.code, 'PERSONAL_MEMORY_NOT_ABOUT_USER');
});


test('personal memory controls are first-class intent-gated requests', () => {
  const request = 'Show my saved memories';
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'memory-control-1', language: 'en',
    tasks: [{
      taskId: 'memory-control-task', intent: 'PERSONAL_MEMORY_MANAGEMENT',
      evidence: [{ start: 0, end: request.length, text: request }],
      entities: [{
        type: 'operation', value: 'Show', evidence: { start: 0, end: 4, text: 'Show' }
      }],
      missing: [], confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, request, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(result.ok, true);
});

test('personal memory controls reject an invented operation without exact evidence', () => {
  const request = 'Show my saved memories';
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'memory-control-2', language: 'en',
    tasks: [{
      taskId: 'memory-control-task', intent: 'PERSONAL_MEMORY_MANAGEMENT',
      evidence: [{ start: 0, end: request.length, text: request }],
      entities: [{
        type: 'operation', value: 'delete everything',
        evidence: { start: 0, end: 4, text: 'Show' }
      }],
      missing: [], confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, request, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'ENTITY_VALUE_NOT_EXACT_EVIDENCE');
});


test('accepts a canonical business operation only when its supporting source span is grounded', () => {
  const request = 'Prepare a plumber quote for a geyser repair';
  const operationEvidence = { start: 10, end: request.length, text: request.slice(10) };
  const tradeEvidence = { start: 10, end: 17, text: 'plumber' };
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'business-trades-quote-1', language: 'en',
    tasks: [{
      taskId: 'business-trades-quote-task', intent: 'BUSINESS_HELP',
      evidence: [{ start: 0, end: request.length, text: request }],
      entities: [
        { type: 'business_operation', value: 'CREATE_TRADES_QUOTE', evidence: operationEvidence },
        { type: 'trade', value: 'plumber', evidence: tradeEvidence }
      ],
      missing: [], confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, request, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(result.ok, true);
  assert.equal(result.value.tasks[0].entities[0].value, 'CREATE_TRADES_QUOTE');
});

test('rejects an unsupported canonical business operation even when its evidence is grounded', () => {
  const request = 'Prepare a plumber quote for a geyser repair';
  const evidence = { start: 10, end: request.length, text: request.slice(10) };
  const result = validateInterpretationEnvelope({
    schemaVersion: '2.0', interpretationId: 'business-trades-quote-2', language: 'en',
    tasks: [{
      taskId: 'business-trades-quote-task-2', intent: 'BUSINESS_HELP',
      evidence: [{ start: 0, end: request.length, text: request }],
      entities: [
        { type: 'business_operation', value: 'EXECUTE_PAYMENT', evidence },
        { type: 'trade', value: 'plumber', evidence: { start: 10, end: 17, text: 'plumber' } }
      ],
      missing: [], confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  }, request, { entitySchemas: ENTITY_SCHEMAS });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_BUSINESS_OPERATION');
});
