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

test('CV intent accepts only constrained operation and section enums', () => {
  const message = 'Please change my CV and add my new job at Shoprite';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'CV_REQUEST',
      summary: 'update CV with a new job',
      evidence: 'change my CV and add my new job at Shoprite',
      entities: { operation: 'UPDATE_SECTION', section: 'WORK_EXPERIENCE', change: 'new job at Shoprite' },
      missing: ['job title', 'dates', 'main duties'],
      confidence: 0.98
    }]
  }, message);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].intent, 'CV_REQUEST');
  assert.equal(result.tasks[0].entities.operation, 'UPDATE_SECTION');
  assert.equal(result.tasks[0].entities.section, 'WORK_EXPERIENCE');
  assert.equal(result.tasks[0].entities.change, 'new job at Shoprite');
  assert.deepEqual(result.tasks[0].missing, ['job title', 'dates', 'main duties']);

  const invalid = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'CV_REQUEST',
      summary: 'change CV',
      evidence: 'change my CV and update work experience',
      entities: { operation: 'change and improve', section: 'work experience' },
      missing: [],
      confidence: 0.95
    }]
  }, 'change my CV and update work experience');
  assert.equal(invalid.tasks[0].entities.operation, undefined);
  assert.equal(invalid.tasks[0].entities.section, undefined);
});

test('concurrent journey answer must identify one exact active journey type', () => {
  const contexts = [
    { type: 'employment', currentQuestion: 'What did you do?' },
    { type: 'application-pack-screening-questions', journeyLabel: 'application pack', currentQuestion: 'Why this role?' },
    { type: 'employer-screening-questions', currentQuestion: 'Describe your experience.' }
  ];
  const ambiguous = normalizeInterpretation({
    language: 'en', tasks: [],
    active_journey_response: { is_answer: true, is_help_request: false, evidence: 'I led a team', journey_type: '' }
  }, 'I led a team', { activeJourneys: contexts });
  assert.equal(ambiguous.active_journey_response.is_answer, false);
  assert.equal(ambiguous.active_journey_response.journey_type, '');
  assert.match(ambiguous.clarifying_question, /more than one unfinished task/);

  const owned = normalizeInterpretation({
    language: 'en', tasks: [],
    active_journey_response: {
      is_answer: true, is_help_request: false, evidence: 'For the application pack: I led a team',
      journey_type: 'application-pack-screening-questions'
    }
  }, 'For the application pack: I led a team', { activeJourneys: contexts });
  assert.equal(owned.active_journey_response.is_answer, true);
  assert.equal(owned.active_journey_response.journey_type, 'application-pack-screening-questions');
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


test('personal memory accepts only grounded, non-sensitive facts clearly about the user', () => {
  const message = 'I moved into a new apartment';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'PERSONAL_MEMORY',
      summary: 'The user moved into a new apartment',
      evidence: message,
      entities: { category: 'HOME', subject: 'SELF' },
      missing: [],
      confidence: 0.96
    }]
  }, message);
  assert.equal(result.tasks[0].intent, 'PERSONAL_MEMORY');
  assert.equal(result.tasks[0].entities.category, 'HOME');
  assert.equal(result.tasks[0].entities.subject, 'SELF');

  const thirdParty = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'PERSONAL_MEMORY',
      summary: 'Someone moved',
      evidence: 'He moved into a new apartment',
      entities: { category: 'HOME', subject: 'OTHER' },
      missing: [],
      confidence: 0.99
    }]
  }, 'He moved into a new apartment');
  assert.equal(thirdParty.tasks[0].intent, 'OTHER');
  assert.match(buildMessages(message)[0].content, /PERSONAL_MEMORY is only for a durable, non-sensitive fact/);
});
