import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERRUPTIBLE_SESSION_JOURNEY_FIELDS,
  shouldUseGreetingCapabilityReply
} from '../src/whatsapp/sessionEngine.js';

function interpretation({ intent = 'SMALL_TALK_GREETING', isAnswer = false, isHelpRequest = false } = {}) {
  return {
    tasks: [{
      intent,
      confidence: 0.98,
      evidence: 'Hi. I want to see what you can help me with',
      summary: 'greeting and capability question',
      entities: {}
    }],
    active_journey_response: {
      is_answer: isAnswer,
      is_help_request: isHelpRequest,
      evidence: ''
    }
  };
}

function sessionWithJourneys(fields = {}) {
  return { ...fields };
}

for (const [label, snapshot] of [
  ['zero active journeys', sessionWithJourneys()],
  ['one active journey', sessionWithJourneys({ flow: { step: 'DETAILS' } })],
  ['multiple active journeys', sessionWithJourneys({
    flow: { step: 'DETAILS' },
    cvAwaiting: true,
    pendingDestinationClarification: { intent: 'TRAVEL_BOOKING' }
  })]
]) {
  test(`greeting/capability request welcomes with ${label} and leaves the snapshot unchanged`, () => {
    const before = structuredClone(snapshot);
    assert.equal(shouldUseGreetingCapabilityReply(interpretation(), snapshot, structuredClone(snapshot)), true);
    assert.deepEqual(snapshot, before);
  });
}

test('ambiguous non-greeting remains on the existing clarification path', () => {
  const snapshot = sessionWithJourneys({ flow: { step: 'DETAILS' } });
  const result = shouldUseGreetingCapabilityReply(
    interpretation({ intent: 'OTHER' }), snapshot, structuredClone(snapshot)
  );
  assert.equal(result, false);
});

test('a greeting mixed with a real task does not intercept that task', () => {
  const snapshot = sessionWithJourneys({ flow: { step: 'DETAILS' } });
  const mixed = interpretation();
  mixed.tasks.push({
    intent: 'JOB_SEEKING', confidence: 0.95, evidence: 'find me a job',
    summary: 'find work', entities: {}
  });
  assert.equal(shouldUseGreetingCapabilityReply(mixed, snapshot, structuredClone(snapshot)), false);
});

test('a greeting that the classifier marks as an answer or help request follows that route', () => {
  const snapshot = sessionWithJourneys({ flow: { step: 'DETAILS' } });
  assert.equal(shouldUseGreetingCapabilityReply(interpretation({ isAnswer: true }), snapshot, structuredClone(snapshot)), false);
  assert.equal(shouldUseGreetingCapabilityReply(interpretation({ isHelpRequest: true }), snapshot, structuredClone(snapshot)), false);
});

test('a changed session snapshot disables the greeting shortcut', () => {
  const snapshot = sessionWithJourneys({ flow: { step: 'DETAILS' } });
  const current = sessionWithJourneys({ flow: { step: 'NEXT' } });
  assert.equal(shouldUseGreetingCapabilityReply(interpretation(), snapshot, current), false);
  assert.ok(INTERRUPTIBLE_SESSION_JOURNEY_FIELDS.includes('flow'));
});
