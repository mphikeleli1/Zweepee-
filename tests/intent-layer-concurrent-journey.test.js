import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOrchestrationTasks, interpretMessage, normalizeInterpretation } from '../src/intentLayer.js';
import { isPendingBusinessOperationClarificationFresh } from '../src/whatsapp/sessionEngine.js';

function envReturning(result) {
  let calls = 0;
  return {
    calls: () => calls,
    AI: {
      run: async () => {
        calls += 1;
        return { response: JSON.stringify(result) };
      }
    }
  };
}

const journeys = [
  { type: 'employment', currentQuestion: 'What was your last job title?' },
  { type: 'application-pack-screening-questions', currentQuestion: 'Why do you want this role?' }
];

test('ambiguous answer cannot advance either of two concurrent journeys', async () => {
  const env = envReturning({
    language: 'en',
    tasks: [],
    active_journey_response: { is_answer: true, is_help_request: false, evidence: 'Yes', answer_value: 'Yes' },
    clarifying_question: null
  });

  const result = await interpretMessage(env, 'Yes', {
    activeJourney: { type: 'multiple-active-journeys' },
    activeJourneys: journeys
  });

  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.match(result.interpretation.clarifying_question, /more than one unfinished task/i);
  assert.equal(result.interpretation.concurrentJourneyGuard, true);
  assert.equal(env.calls(), 1, 'no verifier may assign a generic answer to one journey');
});

test('a unique choice answer is matched against all active journey contracts', async () => {
  const activeJourneys = [
    { type: 'employment', currentQuestion: 'What was your last job title?', answerContract: { type: 'free_text' } },
    {
      type: 'business-operation-clarification',
      currentQuestion: 'What would you like to prepare?',
      answerContract: { type: 'choice', values: ['quote', 'trades_quote', 'invoice', 'other', 'cancel'] }
    }
  ];
  const result = await interpretMessage(null, 'an invoice', {
    activeJourney: {
      type: 'multiple-active-journeys',
      currentQuestion: 'There are multiple unfinished tasks.'
    },
    activeJourneys
  });
  assert.equal(result.ok, true);
  assert.equal(result.model, 'deterministic-choice');
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.answer_value, 'invoice');
  assert.equal(result.interpretation.active_journey_response.journey_type, 'business-operation-clarification');
});

test('a choice shared by multiple active journeys is never assigned arbitrarily', async () => {
  const activeJourneys = [
    { type: 'employment-consent', answerContract: { type: 'choice', values: ['yes', 'no'] } },
    { type: 'business-approval', answerContract: { type: 'choice', values: ['yes', 'no'] } }
  ];
  const env = envReturning({
    language: 'en',
    tasks: [],
    active_journey_response: { is_answer: true, is_help_request: false, evidence: 'Yes', answer_value: 'yes' },
    clarifying_question: null
  });
  const result = await interpretMessage(env, 'Yes', {
    activeJourney: { type: 'multiple-active-journeys' },
    activeJourneys
  });
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.interpretation.clarifying_question, 'You have more than one unfinished task. Which task are you answering or would you like to continue? Your saved progress is unchanged.');
});

test('a separately classified new request survives the concurrent-journey guard', async () => {
  const message = 'Get me kcf';
  const env = envReturning({
    language: 'en',
    tasks: [{
      intent: 'FOOD_GROCERY_ORDER',
      summary: 'request food from an unfamiliar store',
      evidence: message,
      entities: { item: 'kcf' },
      missing: [],
      confidence: 0.96
    }],
    active_journey_response: { is_answer: true, is_help_request: false, evidence: message, answer_value: message },
    clarifying_question: null
  });

  const result = await interpretMessage(env, message, {
    activeJourney: { type: 'multiple-active-journeys' },
    activeJourneys: journeys
  });

  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.interpretation.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.interpretation.tasks[0].entities.item, 'kcf');
  assert.equal(result.interpretation.clarifying_question, null);
});

test('CV operation and section enums survive entity grounding without phrase matching', () => {
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'CV_REQUEST',
      summary: 'update work experience',
      evidence: 'update my work experience',
      entities: { operation: 'UPDATE_SECTION', section: 'WORK_EXPERIENCE' },
      missing: [],
      confidence: 0.98
    }],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
    clarifying_question: null
  }, 'update my work experience');

  assert.equal(result.tasks[0].entities.operation, 'UPDATE_SECTION');
  assert.equal(result.tasks[0].entities.section, 'WORK_EXPERIENCE');
});



test('business quote subtype is validated from structured task entities, not raw words', () => {
  const userText = 'Prepare a quote for my plumber customer';
  const normalized = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'BUSINESS_HELP', summary: 'prepare trades quote', evidence: userText,
      entities: { business_operation: 'CREATE_TRADES_QUOTE', trade: 'plumber' },
      missing: [], confidence: 0.97
    }],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
    clarifying_question: null
  }, userText);
  const [task] = buildOrchestrationTasks(normalized);
  assert.equal(task.intent, 'BUSINESS_HELP');
  assert.equal(task.entities.business_operation, 'CREATE_TRADES_QUOTE');
  assert.equal(task.entities.trade, 'plumber');
  assert.equal(task.route.dispatch, 'TRADES_QUOTE_FLOW');
  assert.equal(task.destinationId, 'TRADES');
});

test('business request without a structured quote operation cannot create a quote route', () => {
  const userText = 'I need a quote for a plumber';
  const normalized = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'BUSINESS_HELP', summary: 'business assistance', evidence: userText,
      entities: {}, missing: [], confidence: 0.97
    }],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '' },
    clarifying_question: 'Are you looking to hire a plumber, or prepare a quote for your own customer?'
  }, userText);
  const [task] = buildOrchestrationTasks(normalized);
  assert.equal(task.route.dispatch, 'SESSION_DISPATCH');
  assert.equal(task.entities.business_operation, undefined);
});

test('model summary cannot invent a legal destination absent from user evidence', () => {
  const [task] = buildOrchestrationTasks({
    tasks: [{
      intent: 'LEGAL_HELP',
      summary: 'CCMA unfair dismissal case',
      evidence: 'I need help',
      entities: {},
      missing: [],
      confidence: 0.98
    }]
  });

  assert.equal(task.route.dispatch, 'DESTINATION_CLARIFICATION');
  assert.equal(task.destinationId, null);
  assert.ok(task.destinationOptions.some(item => item.id === 'CCMA'));
  assert.ok(task.destinationOptions.some(item => item.id === 'LEGAL'));
  assert.equal(task.summary, 'CCMA unfair dismissal case', 'summary remains display-only');
  assert.equal(task.providerStatus, 'DESTINATION_NEEDS_CLARIFICATION');
});

test('model summary cannot break a real ambiguity between grounded legal destinations', () => {
  const [task] = buildOrchestrationTasks({
    tasks: [{
      intent: 'LEGAL_HELP',
      summary: 'CCMA unfair dismissal case',
      evidence: 'employment and CCMA',
      entities: {},
      missing: [],
      confidence: 0.98
    }]
  });

  assert.equal(task.route.dispatch, 'DESTINATION_CLARIFICATION');
  assert.equal(task.destinationId, null);
  assert.ok(task.destinationOptions.length > 1);
  assert.deepEqual(
    task.destinationOptions.map((item) => item.id).sort(),
    ['CCMA', 'EMPLOYMENT']
  );
});


const businessClarificationContext = {
  activeJourney: {
    type: 'business-operation-clarification',
    currentQuestion: 'What would you like to prepare: a quote, an invoice, or something else?',
    answerContract: { type: 'choice', values: ['quote', 'trades_quote', 'invoice', 'other', 'cancel'] }
  },
  activeJourneys: [{
    type: 'business-operation-clarification',
    currentQuestion: 'What would you like to prepare: a quote, an invoice, or something else?',
    answerContract: { type: 'choice', values: ['quote', 'invoice', 'other'] }
  }]
};

for (const [message, answerValue] of [
  ['a quote', 'quote'],
  ['an invoice', 'invoice'],
  ['a trades quote', 'trades_quote'],
  ['something else', 'other']
]) {
  test(`business clarification recognises the complete answer contract: ${answerValue}`, async () => {
    const env = envReturning({
      language: 'en',
      tasks: [],
      active_journey_response: {
        is_answer: true, is_help_request: false, evidence: message,
        answer_value: answerValue, journey_type: 'business-operation-clarification'
      },
      clarifying_question: null
    });
    const result = await interpretMessage(env, message, businessClarificationContext);
    assert.equal(result.ok, true);
    assert.equal(result.interpretation.active_journey_response.is_answer, true);
    assert.equal(result.interpretation.active_journey_response.answer_value, answerValue);
    assert.equal(result.interpretation.active_journey_response.journey_type, 'business-operation-clarification');
  });
}

test('a separate request cannot be consumed as a business clarification answer', async () => {
  const message = 'Find me a plumber';
  const env = envReturning({
    language: 'en',
    tasks: [{
      intent: 'TRADES_HIRE', summary: 'find a plumber', evidence: message,
      entities: { trade: 'plumber' }, missing: [], confidence: 0.98
    }],
    active_journey_response: {
      is_answer: true, is_help_request: false, evidence: message,
      answer_value: 'quote', journey_type: 'business-operation-clarification'
    },
    clarifying_question: null
  });
  const result = await interpretMessage(env, message, businessClarificationContext);
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.interpretation.tasks[0].intent, 'TRADES_HIRE');
});

test('business clarification expires after ten minutes and cannot remain a stale owner', () => {
  const now = 2_000_000;
  assert.equal(isPendingBusinessOperationClarificationFresh({ createdAt: now - 9 * 60 * 1000 }, now), true);
  assert.equal(isPendingBusinessOperationClarificationFresh({ createdAt: now - 11 * 60 * 1000 }, now), false);
  assert.equal(isPendingBusinessOperationClarificationFresh({ createdAt: now + 1 }, now), false);
  assert.equal(isPendingBusinessOperationClarificationFresh({}, now), false);
});


test('business clarification exact choices are deterministically owned by the pending journey', async () => {
  const context = {
    activeJourney: {
      type: 'business-operation-clarification',
      answerContract: { type: 'choice', values: ['quote', 'trades_quote', 'invoice', 'other', 'cancel'] }
    },
    activeJourneys: [{
      type: 'business-operation-clarification',
      answerContract: { type: 'choice', values: ['quote', 'trades_quote', 'invoice', 'other', 'cancel'] }
    }]
  };
  for (const [message, expected] of [
    ['a quote', 'quote'],
    ['a trades quote', 'trades_quote'],
    ['an invoice', 'invoice'],
    ['something else', 'other'],
    ['cancel', 'cancel']
  ]) {
    const result = await interpretMessage(null, message, context);
    assert.equal(result.ok, true, message);
    assert.equal(result.model, 'deterministic-choice', message);
    assert.equal(result.interpretation.active_journey_response.is_answer, true, message);
    assert.equal(result.interpretation.active_journey_response.answer_value, expected, message);
    assert.equal(result.interpretation.active_journey_response.journey_type, 'business-operation-clarification', message);
  }
});

test('a separate request cannot be consumed as a business clarification choice', async () => {
  const result = await interpretMessage(envReturning({
    language: 'en',
    tasks: [{
      intent: 'FOOD_GROCERY_ORDER', summary: 'order food',
      evidence: 'Get me KFC', entities: {}, missing: [], confidence: 0.98
    }],
    active_journey_response: {
      is_answer: false, is_help_request: false, evidence: 'Get me KFC'
    },
    clarifying_question: null
  }), 'Get me KFC', {
    activeJourney: {
      type: 'business-operation-clarification',
      answerContract: { type: 'choice', values: ['quote', 'trades_quote', 'invoice', 'other', 'cancel'] }
    },
    activeJourneys: [{
      type: 'business-operation-clarification',
      answerContract: { type: 'choice', values: ['quote', 'trades_quote', 'invoice', 'other', 'cancel'] }
    }]
  });
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.interpretation.tasks[0].intent, 'FOOD_GROCERY_ORDER');
});
