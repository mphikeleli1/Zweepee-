import test from 'node:test';
import assert from 'node:assert/strict';
import { isCoreV2ExecutionEnabledForActor } from '../src/worker.js';
import { validateInterpretationEnvelope } from '../src/core/interpretation/validator.js';

function envelope({ tasks = [], disposition = 'UNCLEAR' } = {}) {
  return {
    schemaVersion: '2.0',
    interpretationId: 'unclear-without-journey-test',
    language: 'en',
    tasks,
    journey: { disposition }
  };
}

function taskFor(message) {
  return {
    taskId: 'task-1',
    intent: 'OTHER',
    evidence: [{ start: 0, end: message.length, text: message }],
    entities: [],
    missing: [],
    confidence: 0.99
  };
}

test('a vague request with no tasks is accepted as a clarification without an active journey', () => {
  const message = 'Can you help me with something?';
  const result = validateInterpretationEnvelope(envelope(), message);
  assert.equal(result.ok, true);
  assert.equal(result.value.journey.disposition, 'UNCLEAR');
  assert.equal(result.value.tasks.length, 0);
});

test('an unclear interpretation carrying a task fails closed', () => {
  const message = 'Can you help me with something?';
  const result = validateInterpretationEnvelope(
    envelope({ tasks: [taskFor(message)] }),
    message
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNCLEAR_MUST_NOT_DISPATCH');
});

test('dispositions other than NONE or task-free UNCLEAR still require an active journey', () => {
  const message = 'Please do this';
  const result = validateInterpretationEnvelope(
    envelope({ tasks: [taskFor(message)], disposition: 'NEW_REQUEST' }),
    message
  );
  assert.equal(result.ok, false);
  assert.equal(result.code, 'JOURNEY_WITHOUT_ACTIVE_JOURNEY');
});

test('Core execution is off by default and enabled only for explicitly listed actors', () => {
  assert.equal(isCoreV2ExecutionEnabledForActor({}, '27820000000'), false);
  assert.equal(isCoreV2ExecutionEnabledForActor({ CORE_V2_EXECUTION_ACTORS: '' }, '27820000000'), false);
  assert.equal(isCoreV2ExecutionEnabledForActor({ CORE_V2_EXECUTION_ACTORS: '27820000000' }, '27820000000'), true);
  assert.equal(isCoreV2ExecutionEnabledForActor({ CORE_V2_EXECUTION_ACTORS: '+27 82 000 0000' }, '27820000000'), true);
  assert.equal(isCoreV2ExecutionEnabledForActor({ CORE_V2_EXECUTION_ACTORS: '27829999999' }, '27820000000'), false);
});
