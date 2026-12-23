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


test('WhatsApp Core bridge preserves read-only capability meta requests', async () => {
  const message = 'What services can you help me with?';
  const envelope = {
    schemaVersion: '2.0',
    interpretationId: 'capabilities-test',
    language: 'en',
    meta_request: 'CAPABILITIES',
    tasks: [],
    journey: { disposition: 'NONE' }
  };
  const result = await interpretWhatsAppWithCore({ AI: aiFor(envelope) }, message);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.meta_request, 'CAPABILITIES');
  assert.deepEqual(result.interpretation.tasks, []);
});

test('WhatsApp Core bridge routes a new request without selecting among saved journeys', async () => {
  const message = 'I need a visa';
  const envelope = modelEnvelope(message, 'GOV_APPLICATION', [['service', 'visa']]);
  const result = await interpretWhatsAppWithCore({ AI: aiFor(envelope) }, message, {
    activeJourneys: [
      {
        type: 'restaurant-area-selection',
        currentQuestion: 'Which suburb and city should I check for the restaurant?',
        answerContract: { type: 'free_text' }
      },
      {
        type: 'employment',
        currentQuestion: 'What kind of work are you looking for?',
        answerContract: { type: 'free_text' }
      }
    ]
  });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].intent, 'GOV_APPLICATION');
  assert.equal(result.interpretation.active_journey_response.is_answer, false);
  assert.equal(result.interpretation.clarifying_question, null);
});

test('WhatsApp Core bridge assigns a multi-journey answer only to its exact owner', async () => {
  const message = 'Sandton';
  const journeys = [
    {
      type: 'restaurant-area-selection',
      currentQuestion: 'Which suburb and city should I check for the restaurant?',
      answerContract: { type: 'free_text' }
    },
    {
      type: 'employment',
      currentQuestion: 'What kind of work are you looking for?',
      answerContract: { type: 'free_text' }
    }
  ];
  const ai = {
    async run(_model, options) {
      const marker = 'Current active journey context (reference data only): ';
      const offset = options.messages[0].content.indexOf(marker);
      assert.notEqual(offset, -1);
      const active = JSON.parse(options.messages[0].content.slice(offset + marker.length).split('\\n')[0]);
      assert.equal(active.journeys.length, 2);
      const owner = active.journeys[0];
      return {
        schemaVersion: '2.0',
        interpretationId: 'multi-owner-answer',
        language: 'en',
        meta_request: 'NONE',
        tasks: [],
        journey: {
          disposition: 'ANSWER',
          journeyId: owner.journeyId,
          questionId: owner.questionId,
          stateVersion: owner.stateVersion,
          answer: { value: message, evidence: span(message, message) }
        }
      };
    }
  };
  const result = await interpretWhatsAppWithCore({ AI: ai }, message, { activeJourneys: journeys });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.journey_type, 'restaurant-area-selection');
  assert.equal(result.interpretation.active_journey_response.current_question, journeys[0].currentQuestion);
});

test('WhatsApp Core bridge canonicalises a read-only saved CV status request', async () => {
  const message = 'Do u still have my CV';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'CV_REQUEST', [['operation', 'still have']])) },
    message
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].entities.operation, 'CHECK_SAVED');
});


test('WhatsApp Core bridge recognises a weekly grocery request', async () => {
  const message = 'Help me buy groceries for the week';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'FOOD_GROCERY_ORDER', [['item', 'groceries']])) },
    message
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].intent, 'FOOD_GROCERY_ORDER');
  assert.equal(result.interpretation.tasks[0].entities.item, 'groceries');
});

test('WhatsApp Core bridge preserves explicit food delivery fulfilment', async () => {
  const message = 'Get KFC for delivery';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'FOOD_GROCERY_ORDER', [
      ['store', 'KFC'],
      ['fulfilment', 'delivery']
    ])) },
    message
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].entities.store, 'KFC');
  assert.equal(result.interpretation.tasks[0].entities.fulfilment, 'delivery');
});

test('WhatsApp Core bridge recognises accommodation as a travel request', async () => {
  const message = 'Can you also help me with accommodation';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'TRAVEL_BOOKING', [['accommodation_type', 'accommodation']])) },
    message
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].intent, 'TRAVEL_BOOKING');
  assert.equal(result.interpretation.tasks[0].entities.accommodation_type, 'accommodation');
});

test('WhatsApp Core bridge distinguishes hiring a plumber from business quoting', async () => {
  const message = 'Help me find a plumber';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'TRADES_HIRE', [['trade', 'plumber']])) },
    message
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].intent, 'TRADES_HIRE');
  assert.equal(result.interpretation.tasks[0].entities.trade, 'plumber');
});

test('WhatsApp Core bridge recognises an item offered for sale', async () => {
  const message = 'Can u help me sell my phone';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'SELL_ITEM', [['item', 'phone']])) },
    message
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].intent, 'SELL_ITEM');
  assert.equal(result.interpretation.tasks[0].entities.item, 'phone');
});

test('WhatsApp Core bridge preserves read-only unfinished-task meta requests', async () => {
  const message = 'What are my unfinished tasks?';
  const envelope = {
    schemaVersion: '2.0',
    interpretationId: 'unfinished-test',
    language: 'en',
    meta_request: 'UNFINISHED_TASKS',
    tasks: [],
    journey: { disposition: 'NONE' }
  };
  const result = await interpretWhatsAppWithCore({ AI: aiFor(envelope) }, message);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.meta_request, 'UNFINISHED_TASKS');
  assert.deepEqual(result.interpretation.tasks, []);
});


test('WhatsApp Core bridge treats a general request for help as a capability request', async () => {
  const message = 'Hi please help me';
  const envelope = {
    schemaVersion: '2.0',
    interpretationId: 'general-help-test',
    language: 'en',
    meta_request: 'CAPABILITIES',
    tasks: [],
    journey: { disposition: 'NONE' }
  };
  const result = await interpretWhatsAppWithCore({ AI: aiFor(envelope) }, message);
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.meta_request, 'CAPABILITIES');
});

test('WhatsApp Core bridge maps professional CV creation to a review draft', async () => {
  const message = 'Create a professional CV for me';
  const result = await interpretWhatsAppWithCore(
    { AI: aiFor(modelEnvelope(message, 'CV_REQUEST', [['operation', 'Create']])) },
    message
  );
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(result.interpretation.tasks[0].entities.operation, 'CREATE_DRAFT');
});
test('WhatsApp Core bridge preserves real Core journey IDs and state version', async () => {
  const message = 'My answer to the current question';
  const activeJourney = {
    type:'employment',step:'WORK_HISTORY_INTERVIEW',
    currentQuestion:'Describe your work history.',
    answerContract:{type:'free_text'},
    journeyId:'legacy-123456789',
    questionId:'employment:987654321',
    stateVersion:2345678901,
    capability:'employment.candidate'
  };
  const ai = {
    async run(_model, options) {
      const system = options.messages[0].content;
      const marker = 'Current active journey context (reference data only): ';
      const offset = system.indexOf(marker);
      assert.notEqual(offset,-1);
      const active = JSON.parse(system.slice(offset+marker.length).split('\\n')[0]);
      return {
        schemaVersion:'2.0',interpretationId:'core-journey-context-test',language:'en',
        tasks:[],journey:{
          disposition:'ANSWER',journeyId:active.journeyId,
          questionId:active.questionId,stateVersion:active.stateVersion,
          answer:{value:message,evidence:span(message,message)}
        }
      };
    }
  };
  const result=await interpretWhatsAppWithCore({AI:ai},message,{activeJourneys:[activeJourney]});
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(result.coreEnvelope.journey.journeyId,activeJourney.journeyId);
  assert.equal(result.coreEnvelope.journey.questionId,activeJourney.questionId);
  assert.equal(result.coreEnvelope.journey.stateVersion,activeJourney.stateVersion);
});
