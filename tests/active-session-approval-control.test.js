import test from 'node:test';
import assert from 'node:assert/strict';
import { isActiveSessionApprovalControl } from '../src/employment/activeJourneyIntent.js';

test('bare YES and NO are not global approval exemptions', () => {
  assert.equal(isActiveSessionApprovalControl('YES', {}), false);
  assert.equal(isActiveSessionApprovalControl('NO', {}), false);
  assert.equal(isActiveSessionApprovalControl('CANCEL', {}), false);
  assert.equal(isActiveSessionApprovalControl('STOP', {}), false);
});

test('bare approval controls are accepted only for a pending Workspace preview', () => {
  const session = { pendingUniversalExecution: { executionId: 'exec-1', previewVersion: 3 } };
  for (const command of ['YES', 'APPROVE', 'SEND IT', 'NO', 'CANCEL', 'STOP']) {
    assert.equal(isActiveSessionApprovalControl(command, session), true, command);
  }
});

test('explicit task navigation controls remain recognised without a pending approval', () => {
  assert.equal(isActiveSessionApprovalControl('CANCEL TASK', {}), true);
  assert.equal(isActiveSessionApprovalControl('RESUME TASK 2', {}), true);
  assert.equal(isActiveSessionApprovalControl('RESUME TASK', {}), false);
});

import { shouldParkForClassifiedTask } from '../src/employment/activeJourneyIntent.js';

test('a distinct task is preserved when the same message also answers the active journey', () => {
  assert.equal(shouldParkForClassifiedTask({
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.94 }],
    active_journey_response: { is_answer: true, answer_value: 'I managed a team of five.' }
  }), true);
});

test('OTHER and low-confidence tasks do not interrupt an active journey', () => {
  assert.equal(shouldParkForClassifiedTask({
    tasks: [{ intent: 'OTHER', confidence: 0.99 }]
  }), false);
  assert.equal(shouldParkForClassifiedTask({
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.4 }]
  }), false);
});

import { canParkSessionJourney, MAX_PARKED_SESSION_JOURNEYS } from '../src/employment/activeJourneyIntent.js';

test('paused journey capacity never silently drops the oldest saved task', () => {
  assert.equal(MAX_PARKED_SESSION_JOURNEYS, 5);
  assert.equal(canParkSessionJourney([]), true);
  assert.equal(canParkSessionJourney(undefined), true);
  assert.equal(canParkSessionJourney([1, 2, 3, 4]), true);
  assert.equal(canParkSessionJourney([1, 2, 3, 4, 5]), false);
  assert.equal(canParkSessionJourney([1, 2, 3, 4, 5, 6]), false);
});

import { getSessionStateJourneyContext } from '../src/employment/activeJourneyIntent.js';

test('specialised paused journeys remain visible to the universal intent front door', () => {
  assert.equal(getSessionStateJourneyContext({
    parkedFlow: { rb: 'QUOTE', step: 3, answers: { customer: 'A' } }
  }).type, 'paused-rulebook-flow');
  assert.equal(getSessionStateJourneyContext({
    parkedHeavyweightJourney: { destinationId: 'NSFAS', stepIndex: 2, answers: { year: '2026' } }
  }).type, 'paused-rulebook-preparation');
  assert.equal(getSessionStateJourneyContext({ parkedJobOnboarding: true }).type, 'paused-employment-onboarding');
});

test('an active session step takes priority over an older paused specialist journey', () => {
  const context = getSessionStateJourneyContext({
    step: 'STATE_CART_REVIEW',
    parkedFlow: { rb: 'QUOTE', step: 3 }
  });
  assert.equal(context.type, 'whatsapp-session-step');
  assert.equal(context.step, 'STATE_CART_REVIEW');
});

import { isSentinelReferenceApprovalCommand } from '../src/employment/activeJourneyIntent.js';

test('typed Sentinel reference decisions bypass employment answer capture', () => {
  assert.equal(isSentinelReferenceApprovalCommand('YES INV-0001'), true);
  assert.equal(isSentinelReferenceApprovalCommand('NO QUO-0002'), true);
  assert.equal(isSentinelReferenceApprovalCommand('YES CALL-123'), true);
  assert.equal(isSentinelReferenceApprovalCommand('YES'), false);
  assert.equal(isSentinelReferenceApprovalCommand('I have an invoice'), false);
});

import { isSentinelGenericApprovalCommand } from '../src/employment/activeJourneyIntent.js';

test('generic Sentinel decisions are recognised without treating ordinary answers as approvals', () => {
  for (const command of ['YES', 'Y', 'APPROVE', 'SEND IT', 'NO', 'N', 'NOPE', 'DECLINE', 'CANCEL', 'STOP']) {
    assert.equal(isSentinelGenericApprovalCommand(command), true, command);
  }
  assert.equal(isSentinelGenericApprovalCommand('yes, I have five years of experience'), false);
  assert.equal(isSentinelGenericApprovalCommand('I can send it tomorrow'), false);
});
