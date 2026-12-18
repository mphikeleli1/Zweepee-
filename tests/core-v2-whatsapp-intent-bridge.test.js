import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretWhatsAppWithCore } from '../src/core/compatibility/whatsappIntentBridge.js';

function span(message, text) {
  const start = message.indexOf(text);
  assert.notEqual(start, -1);
  return { start, end: start + text.length, text };
}

function modelEnvelope(message, intent, entities = []) {
  return {
    schemaVersion: '2.0',
    interpretationId: 'test-interpretation',
    language: 'en',
    tasks: [{
      taskId: 'task-1',
      intent,
      evidence: [span(message, message)],
      entities: entities.map(([type, value]) => ({
        type, value, evidence: span(message, value)
      })),
      missing: [],
      confidence: 0.99
    }],
    journey: { disposition: 'NONE' }
  };
}

function aiFor(envelope) {
  return { run: async () => envelope };
}

test('WhatsApp Core bridge returns grounded job intent in the legacy handler contract', async () => {
  const message = 'Find me a job as a drone specialist pilot';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'JOB_SEEKING', [['role', 'drone specialist pilot']])) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(result.interpretation.tasks[0].entities.target_role, 'drone specialist pilot');
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.coreSchemaVersion, '2.0');
  assert.equal(result.validatedEnvelope.schemaVersion, '2.0');
  assert.equal(result.validatedEnvelope.tasks[0].intent, 'JOB_SEEKING');
  assert.equal(result.validatedEnvelope.tasks[0].entities[0].value, 'drone specialist pilot');
});

test('WhatsApp Core bridge preserves KFC food intent without a legacy phrase classifier', async () => {
  const message = 'Get khc';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'FOOD_GROCERY_ORDER', [['store', 'khc']])) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.interpretation.tasks[0].entities.store, 'khc');
});

test('WhatsApp Core bridge supports the application-pack answer intent', async () => {
  const message = 'ANSWER APPLICATION QUESTION 2: I can start immediately';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'APPLICATION_PACK_ANSWER', [
      ['question_number', '2'],
      ['answer', 'I can start immediately']
    ]) ) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].intent, 'APPLICATION_PACK_ANSWER');
  assert.equal(result.interpretation.tasks[0].entities.question_number, '2');
  assert.equal(result.interpretation.tasks[0].entities.answer, 'I can start immediately');
});


test('WhatsApp Core bridge canonicalises only exact grounded Google operation values', async () => {
  const message = 'Show my Drive files';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'GOOGLE_DRIVE', [['operation', 'Show']])) },
    message
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].entities.operation, 'LIST');
});

test('WhatsApp Core bridge maps grounded CV operation and section to legacy enums', async () => {
  const message = 'Change my work experience';
  const envelope = modelEnvelope(message, 'CV_REQUEST', [
    ['operation', 'Change'],
    ['section', 'work experience']
  ]);
  const result = await interpretWhatsAppWithCore({ AI: aiFor(envelope) }, message);
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].entities.operation, 'UPDATE_SECTION');
  assert.equal(result.interpretation.tasks[0].entities.section, 'WORK_EXPERIENCE');
});

test('WhatsApp Core bridge preserves active-journey answer ownership and evidence', async () => {
  const message = 'I managed a team of nine people';
  const ai = {
    async run(_model, options) {
      const system = options.messages[0].content;
      const marker = 'Current active journey context (reference data only): ';
      const offset = system.indexOf(marker);
      assert.notEqual(offset, -1);
      const activeJson = system.slice(offset + marker.length).split('\\n')[0];
      const active = JSON.parse(activeJson);
      return {
        schemaVersion: '2.0',
        interpretationId: 'answer-test',
        language: 'en',
        tasks: [],
        journey: {
          disposition: 'ANSWER',
          journeyId: active.journeyId,
          questionId: active.questionId,
          stateVersion: active.stateVersion,
          answer: { value: message, evidence: span(message, message) }
        }
      };
    }
  };
  const result = await interpretWhatsAppWithCore({ AI: ai }, message, {
    activeJourney: {
      type: 'work-history-interview',
      step: 'TEAM_SIZE',
      currentQuestion: 'How many people did you manage?',
      answerContract: { type: 'free_text' }
    }
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.evidence, message);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'work-history-interview');
});

test('WhatsApp Core bridge fails closed when Core interpretation is unavailable', async () => {
  const result = await interpretWhatsAppWithCore({}, 'Find me a job');
  assert.equal(result.ok, false);
  assert.match(result.reason, /AI_UNAVAILABLE/);
});


test('WhatsApp Core bridge normalizes repeated whitespace in exact operation evidence', async () => {
  const message = 'Show my Drive files';
  const operation = 'show   files';
  const source = 'Please show   files in my Drive';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(source, 'GOOGLE_DRIVE', [['operation', operation]])) },
    source
  );
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.tasks[0].entities.operation, 'LIST');
});


test('WhatsApp Core bridge exposes safe failure diagnostics without model response content', async () => {
  const secret = 'PRIVATE MODEL OUTPUT MUST NOT APPEAR';
  const result = await interpretWhatsAppWithCore({
    AI: { run: async () => ({ response: secret }) }
  }, 'Get KFC');
  assert.equal(result.ok, false);
  assert.match(result.reason, /INTERPRETATION_NOT_OBJECT/);
  assert.match(result.reason, /responseShape/);
  assert.match(result.reason, /response/);
  assert.equal(result.reason.includes(secret), false);
});


function journeyAnswerAi(message, answerValue = 'yes') {
  return {
    async run(_model, options) {
      const marker = 'All active journey candidates (reference data only): ';
      const offset = options.messages[0].content.indexOf(marker);
      assert.notEqual(offset, -1);
      const candidates = JSON.parse(options.messages[0].content.slice(offset + marker.length).split('\\n')[0]);
      const normalized = message.trim().toLowerCase();
      const matches = candidates.filter((candidate) => {
        const contract = candidate.answerContract || {};
        const values = Array.isArray(contract.values) ? contract.values.map(value => String(value).toLowerCase()) : [];
        const aliases = Object.values(contract.aliases || {}).flat().map(value => String(value).toLowerCase());
        return values.includes(normalized) || aliases.includes(normalized);
      });
      assert.equal(matches.length, 1, 'the model fixture must identify one exact candidate');
      const active = matches[0];
      return {
        schemaVersion: '2.0',
        interpretationId: 'multi-journey-answer',
        language: 'en',
        tasks: [],
        journey: {
          disposition: 'ANSWER',
          journeyId: active.journeyId,
          questionId: active.questionId,
          stateVersion: active.stateVersion,
          answer: { value: answerValue, evidence: span(message, message) }
        }
      };
    }
  };
}

test('Core selects a uniquely matching saved answer contract across merchants and service families', async () => {
  const savedOperations = [
    { label: 'KFC order', type: 'blocked-operation-expiry-confirmation' },
    { label: 'McDonald’s order', type: 'blocked-operation-expiry-confirmation' },
    { label: 'Checkers grocery order', type: 'blocked-operation-expiry-confirmation' },
    { label: 'Home Affairs preparation', type: 'blocked-operation-expiry-confirmation' },
    { label: 'accommodation request', type: 'blocked-operation-expiry-confirmation' },
    { label: 'transport booking', type: 'blocked-operation-expiry-confirmation' }
  ];
  for (const operation of savedOperations) {
    const message = 'Retry';
    const activeJourneys = [
      {
        type: 'employment',
        currentQuestion: 'What role are you looking for?',
        answerContract: { type: 'free_text' }
      },
      {
        type: operation.type,
        selector: operation.label,
        journeyLabel: operation.label,
        currentQuestion: 'The saved ' + operation.label + ' expired. Confirm whether to retry this exact operation.',
        answerContract: { type: 'choice', values: ['yes', 'no'], aliases: { yes: ['retry', 'try again', 'continue'] } }
      },
      {
        type: 'business-operation-clarification',
        currentQuestion: 'Which business document should be prepared?',
        answerContract: { type: 'choice', values: ['quote', 'invoice', 'cancel'] }
      }
    ];
    const result = await interpretWhatsAppWithCore(
      { AI: journeyAnswerAi(message, 'yes') },
      message,
      { activeJourney: { type: 'multiple-active-journeys' }, activeJourneys }
    );
    assert.equal(result.ok, true, operation.label + ': ' + JSON.stringify(result));
    assert.equal(result.interpretation.active_journey_response.is_answer, true, operation.label);
    assert.equal(result.interpretation.active_journey_response.journey_type, operation.type, operation.label);
  }
});

test('Core receives every active journey and asks for clarification when the message does not distinguish them', async () => {
  const message = 'Retry';
  let seenCandidates = [];
  const ai = {
    async run(_model, options) {
      const marker = 'All active journey candidates (reference data only): ';
      const offset = options.messages[0].content.indexOf(marker);
      const candidates = JSON.parse(options.messages[0].content.slice(offset + marker.length).split('\\n')[0]);
      seenCandidates = candidates;
      return {
        schemaVersion: '2.0',
        interpretationId: 'ambiguous-multi-journey',
        language: 'en',
        tasks: [],
        journey: { disposition: 'UNCLEAR' }
      };
    }
  };
  const activeJourneys = ['food-order-checkout', 'transport-booking-recovery'].map(type => ({
    type,
    currentQuestion: 'Do you want to retry?',
    answerContract: { type: 'choice', values: ['yes', 'no'], aliases: { yes: ['retry'] } }
  }));
  const result = await interpretWhatsAppWithCore(
    { AI: ai },
    message,
    { activeJourney: { type: 'multiple-active-journeys' }, activeJourneys }
  );
  assert.equal(result.ok, true);
  assert.equal(seenCandidates.length, 2);
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.match(result.interpretation.clarifying_question, /unfinished task/i);
});


test('Core recognises a separate new request while multiple legacy journeys remain active', async () => {
  const message = 'Get khc';
  const ai = {
    async run(_model, options) {
      const marker = 'All active journey candidates (reference data only): ';
      const offset = options.messages[0].content.indexOf(marker);
      const candidates = JSON.parse(options.messages[0].content.slice(offset + marker.length).split('\\n')[0]);
      assert.equal(candidates.length, 2);
      return {
        ...modelEnvelope(message, 'FOOD_GROCERY_ORDER', [['store', 'khc']]),
        journey: { disposition: 'NEW_REQUEST' }
      };
    }
  };
  const result = await interpretWhatsAppWithCore({ AI: ai }, message, {
    activeJourneys: [
      { type: 'employment-interview', currentQuestion: 'What role are you looking for?', answerContract: { type: 'free_text' } },
      { type: 'business-invoice', currentQuestion: 'Which invoice?', answerContract: { type: 'free_text' } }
    ]
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.interpretation.clarifying_question, null);
});


test('same-type active journeys retain distinct stable references when their saved operations differ', async () => {
  const message = 'Retry';
  let candidates = [];
  const ai = {
    async run(_model, options) {
      const marker = 'All active journey candidates (reference data only): ';
      const offset = options.messages[0].content.indexOf(marker);
      candidates = JSON.parse(options.messages[0].content.slice(offset + marker.length).split('\\n')[0]);
      const selected = candidates.find(candidate => candidate.question.includes('McDonald'));
      assert.ok(selected);
      return {
        schemaVersion: '2.0',
        interpretationId: 'same-type-distinct-journeys',
        language: 'en',
        tasks: [],
        journey: {
          disposition: 'ANSWER',
          journeyId: selected.journeyId,
          questionId: selected.questionId,
          stateVersion: selected.stateVersion,
          answer: { value: 'yes', evidence: span(message, message) }
        }
      };
    }
  };
  const activeJourneys = ['KFC', 'McDonald'].map(merchant => ({
    type: 'blocked-operation-expiry-confirmation',
    selector: merchant,
    currentQuestion: 'The saved ' + merchant + ' order expired. Retry this exact order?',
    answerContract: { type: 'choice', values: ['yes', 'no'], aliases: { yes: ['retry'] } }
  }));
  const result = await interpretWhatsAppWithCore({ AI: ai }, message, { activeJourneys });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(candidates.length, 2);
  assert.notEqual(candidates[0].journeyId, candidates[1].journeyId);
  assert.notEqual(candidates[0].questionId, candidates[1].questionId);
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'blocked-operation-expiry-confirmation');
});
