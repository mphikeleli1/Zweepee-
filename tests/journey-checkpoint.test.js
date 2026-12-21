import test from 'node:test';
import assert from 'node:assert/strict';
import { appendParkedSessionJourney } from '../src/whatsapp/journeyCheckpoint.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

test('six consecutive interruptions retain every parked question and answer', () => {
  let session = { parkedSessionJourneys: [] };
  const expected = [];
  for (let index = 1; index <= 6; index += 1) {
    const checkpoint = {
      fields: {
        currentQuestion: `Question ${index}`,
        answers: { confirmed: `Answer ${index}` }
      },
      taskSummary: `interruption ${index}`
    };
    expected.push(checkpoint);
    session.parkedSessionJourneys = appendParkedSessionJourney(session, checkpoint);
  }
  assert.equal(session.parkedSessionJourneys.length, 6);
  assert.deepEqual(session.parkedSessionJourneys, expected);
  for (let index = 0; index < 6; index += 1) {
    assert.equal(session.parkedSessionJourneys[index].fields.currentQuestion, `Question ${index + 1}`);
    assert.equal(session.parkedSessionJourneys[index].fields.answers.confirmed, `Answer ${index + 1}`);
  }
});


test('restoring and switching real session journeys preserves parked answers and approvals without cross-talk', async () => {
  const phone = '27820000000';
  const jobJourney = {
    fields: {
      flow: { rb: 'JOB', step: 4, answers: { targetRole: 'drone specialist pilot' } },
      pendingUniversalExecution: null,
      pendingAgentExecution: null
    },
    taskSummary: 'drone pilot job search'
  };
  const googleJourney = {
    fields: {
      flow: null,
      pendingUniversalExecution: { actionId: 'drive-write-77', status: 'AWAITING_APPROVAL' },
      pendingAgentExecution: { approvalId: 'agent-approval-22', status: 'AWAITING_APPROVAL' }
    },
    taskSummary: 'Google Drive document update'
  };
  const originalJob = JSON.parse(JSON.stringify(jobJourney));
  const sessions = new Map([[ `session:${phone}`, JSON.stringify({
    waId: phone,
    step: 'STATE_IDLE',
    cart: [],
    flow: { rb: 'QUOTE', step: 2, answers: { customer: 'Current task' } },
    parkedSessionJourneys: [jobJourney, googleJourney]
  }) ]]);
  const kvSessions = {
    async get(key) { return sessions.get(key) ?? null; },
    async put(key, value) { sessions.set(key, value); }
  };
  const kvUsers = { async get() { return null; }, async put() {} };
  const engine = new WhatsAppSessionEngine(kvSessions, kvUsers, null, null, {});
  const resumeEnvelope = {
    ok: true,
    interpretation: {
      tasks: [{ intent: 'RESUME_SAVED_TASK', evidence: 'resume saved task', confidence: 0.99, entities: {} }],
      active_journey_response: { is_answer: false, is_help_request: false }
    }
  };

  engine._lastAiInterpretation = { text: 'resume saved task', result: resumeEnvelope };
  const firstResume = await engine.handleIncomingMessage(phone, 'resume saved task');
  assert.match(firstResume.text, /restored/i);
  let restored = await engine.getSession(phone);
  assert.equal(restored.pendingUniversalExecution.actionId, 'drive-write-77');
  assert.equal(restored.pendingAgentExecution.approvalId, 'agent-approval-22');
  assert.equal(restored.pendingUniversalExecution.status, 'AWAITING_APPROVAL');
  assert.equal(restored.pendingAgentExecution.status, 'AWAITING_APPROVAL');
  assert.equal(restored.flow, null, 'the previous active flow must be parked, not merged into Google state');
  assert.deepEqual(
    restored.parkedSessionJourneys.find(item => item.taskSummary === jobJourney.taskSummary),
    originalJob,
    'the unrelated job interview checkpoint must remain unchanged'
  );

  engine._lastAiInterpretation = { text: 'resume saved task', result: resumeEnvelope };
  const secondResume = await engine.handleIncomingMessage(phone, 'resume saved task');
  assert.match(secondResume.text, /restored/i);
  restored = await engine.getSession(phone);
  assert.deepEqual(restored.flow, { rb: 'QUOTE', step: 2, answers: { customer: 'Current task' } });
  assert.equal(restored.pendingUniversalExecution, undefined);
  assert.equal(restored.pendingAgentExecution, undefined);
  const parkedGoogle = restored.parkedSessionJourneys.find(item => item.taskSummary === googleJourney.taskSummary);
  assert.equal(parkedGoogle.taskSummary, 'Google Drive document update',
    'a restored journey must keep its original label when parked again');
  assert.equal(parkedGoogle.fields.pendingUniversalExecution.actionId, 'drive-write-77');
  assert.equal(parkedGoogle.fields.pendingAgentExecution.approvalId, 'agent-approval-22');
  assert.equal(parkedGoogle.fields.pendingUniversalExecution.status, 'AWAITING_APPROVAL');
  assert.equal(parkedGoogle.fields.pendingAgentExecution.status, 'AWAITING_APPROVAL');
  assert.deepEqual(
    restored.parkedSessionJourneys.find(item => item.taskSummary === jobJourney.taskSummary),
    originalJob,
    'repeated resume switching must not alter the unrelated job interview'
  );
});

test('parking a KFC area prompt for a new trades request keeps the KFC journey label', async () => {
  const phone = '27820000001';
  const sessions = new Map([[ `session:${phone}`, JSON.stringify({
    waId: phone,
    step: 'STATE_IDLE',
    cart: [],
    pendingPublicRestaurantBrand: 'kfc'
  }) ]]);
  const kvSessions = {
    async get(key) { return sessions.get(key) ?? null; },
    async put(key, value) { sessions.set(key, value); }
  };
  const kvUsers = {
    async get(key) { return key === `users:${phone}` ? JSON.stringify({ name: 'Test User', address: 'Sandton, Johannesburg' }) : null; },
    async put() {}
  };
  const engine = new WhatsAppSessionEngine(kvSessions, kvUsers, null, null, {});
  const message = 'I need someone to fix a leaking tap';
  engine._lastAiInterpretation = {
    text: message,
    result: { ok: true, interpretation: { tasks: [{
      intent: 'TRADES_HIRE', summary: 'Hire a plumber', evidence: message, confidence: 0.96, entities: {}
    }] } }
  };
  engine.aiInterpreter = async () => engine._lastAiInterpretation.result;
  const reply = await engine.handleIncomingMessage(phone, message);
  assert.equal(reply.type, 'TRADES_PROVIDER_SEARCH_UNAVAILABLE');
  const parked = await engine.getSession(phone);
  assert.equal(parked.pendingPublicRestaurantBrand, undefined);
  assert.equal(parked.parkedSessionJourneys?.[0]?.taskSummary, 'Order from KFC',
    'the interrupted KFC journey must not be labelled with the new plumber request');
});
