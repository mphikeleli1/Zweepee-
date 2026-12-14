import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, INTENT_WHITELIST, normalizeInterpretation } from '../src/intentLayer.js';

test('AI interpretation receives active journey context without changing the user message', () => {
  const messages = buildMessages('I need something else now', {
    activeJourney: { type: 'employment', step: 'EXPERIENCE_SKILLS', knownFields: ['targetRole'] }
  });
  assert.match(messages[0].content, /Current conversation state/);
  assert.match(messages[0].content, /EXPERIENCE_SKILLS/);
  assert.equal(messages[1].content, 'I need something else now');
  assert.ok(INTENT_WHITELIST.includes('CV_REQUEST'));
});


test('unfamiliar imperative requests must not be forced into an active interview answer', () => {
  const system = buildMessages('Get me kcf', {
    activeJourney: { type: 'employment', step: 'EXPERIENCE_SKILLS', currentQuestion: 'What results did you achieve?' }
  })[0].content;
  assert.match(system, /short imperative request remains a request/);
  assert.match(system, /preserve the unfamiliar object exactly as written/);
  assert.match(system, /ask one concise clarification question/);
  assert.match(system, /Apply this rule both with and without active journey context/);
});

test('a grounded unfamiliar-place request clears the active answer flag', () => {
  const message = 'Get me kcf';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'FOOD_GROCERY_ORDER',
      summary: 'wants to order from an unfamiliar named place',
      evidence: message,
      entities: { store: 'kcf' },
      missing: ['confirm the intended place before searching'],
      confidence: 0.72
    }],
    active_journey_response: { is_answer: true, evidence: message, answer_value: message }
  }, message, { activeJourney: { type: 'employment', step: 'EXPERIENCE_SKILLS' } });
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].entities.store, 'kcf');
  assert.equal(result.active_journey_response.is_answer, false);
});

test('CV intent output retains grounded operation and missing information for deterministic handling', () => {
  const message = 'Please change my CV and add my new job at Shoprite';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'CV_REQUEST',
      summary: 'update CV with a new job',
      evidence: 'change my CV and add my new job at Shoprite',
      entities: { operation: 'change and add work history', section: 'work experience', change: 'new job at Shoprite' },
      missing: ['job title', 'dates', 'main duties'],
      confidence: 0.98
    }]
  }, message);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].intent, 'CV_REQUEST');
  assert.equal(result.tasks[0].entities.change, 'new job at Shoprite');
  assert.deepEqual(result.tasks[0].missing, ['job title', 'dates', 'main duties']);
});


test('CV intent guidance distinguishes sending an existing CV from editing or rebuilding it', () => {
  const system = buildMessages('Send my CV again')[0].content;
  assert.match(system, /Send my CV again/);
  assert.match(system, /Distinguish CV delivery from CV editing and CV rebuilding/);
  assert.match(system, /does NOT mean edit or regenerate it/);
  assert.match(system, /must NOT be treated as a delivery request/);
});


test('active journey help is classified separately and never becomes an answer', () => {
  const message = 'I am not sure what you mean by this question';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [],
    active_journey_response: {
      is_answer: false,
      is_help_request: true,
      evidence: message,
      answer_value: ''
    }
  }, message, { activeJourney: { type: 'employment', step: 'EXPERIENCE_SKILLS' } });
  assert.ok(result);
  assert.equal(result.active_journey_response.is_help_request, true);
  assert.equal(result.active_journey_response.is_answer, false);
  assert.equal(result.active_journey_response.evidence, message);
  assert.equal(result.tasks.length, 0);
});

test('active journey help prompt accepts natural wording, not only command phrases', () => {
  const system = buildMessages('Could you explain what this involves?', {
    activeJourney: { type: 'employment', step: 'EXPERIENCE_SKILLS' }
  })[0].content;
  assert.match(system, /recognise natural-language requests for help, explanation, examples, simpler wording/);
  assert.match(system, /Do not treat the help request as an answer/);
});
