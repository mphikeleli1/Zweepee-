import test from 'node:test';
import assert from 'node:assert/strict';
import { renderWhatsAppCoreOutcome } from '../src/core/transport/whatsappCoreResponse.js';

test('renders a durable onboarding question without exposing internal task data', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'EMPLOYMENT_ONBOARDING_STARTED',
    startedTask: { journey: { currentQuestion: { text: 'Which role are you looking for?' } } },
    tasks: [{ taskId: 'internal-id', actorId: '27820000000' }]
  });
  assert.equal(reply.text, 'Which role are you looking for?');
  assert.equal(reply.handled, true);
  assert.equal(reply.text.includes('27820000000'), false);
});

test('renders the durable Core greeting adapter response', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'CORE_GREETING_PREPARED',
    startedTask: {
      response: { kind: 'CORE_GREETING_RESPONSE', text: 'Hello from mrAI.' }
    }
  });
  assert.equal(reply.text, 'Hello from mrAI.');
  assert.equal(reply.outcome, 'CORE_GREETING_PREPARED');
});

test('renders the durable Core clarification adapter response', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'CORE_CLARIFICATION_PREPARED',
    startedTask: {
      response: { kind: 'CORE_CLARIFICATION_PROMPT', text: 'What would you like to achieve?' }
    }
  });
  assert.equal(reply.text, 'What would you like to achieve?');
  assert.equal(reply.outcome, 'CORE_CLARIFICATION_PREPARED');
});

test('renders the saved question when Core resumes a parked journey', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'CORE_SAVED_JOURNEY_RESUMED',
    startedTask: {
      response: {
        kind: 'CORE_SAVED_JOURNEY_RESUME',
        question: 'Which restaurant would you like?'
      }
    }
  });
  assert.equal(reply.text, 'Which restaurant would you like?');
  assert.equal(reply.outcome, 'CORE_SAVED_JOURNEY_RESUMED');
});

test('fails safely when a recognised capability has no deterministic adapter', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: false, code: 'CAPABILITY_ADAPTER_UNAVAILABLE'
  });
  assert.match(reply.text, /not connected/);
  assert.match(reply.text, /not been actioned/);
  assert.equal(reply.retrySafe, false);
});

test('does not claim completion for retryable uncertain outcomes', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: false, code: 'PROVIDER_OUTCOME_UNCERTAIN', retrySafe: true
  });
  assert.match(reply.text, /won't repeat an action/);
  assert.equal(reply.retrySafe, true);
});

test('renders pending journey clarification from the current question', () => {
  const reply = renderWhatsAppCoreOutcome({
    ok: true,
    outcome: 'EXPLAIN_PENDING_QUESTION',
    question: { text: 'What suburb should I search?' }
  });
  assert.match(reply.text, /What suburb should I search/);
});
