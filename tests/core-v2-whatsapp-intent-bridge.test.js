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


test('WhatsApp Core bridge asks an open useful question for a vague help request', async () => {
  const message = 'Hi please help me';
  const envelope = {
    schemaVersion: '2.0',
    interpretationId: 'unclear-help',
    language: 'en',
    tasks: [],
    journey: { disposition: 'UNCLEAR' }
  };
  const result = await interpretWhatsAppWithCore({ AI: aiFor(envelope) }, message);
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.clarifying_question, 'Of course. What would you like help with? You can tell me in your own words.');
});
