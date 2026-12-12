import './legacy-session-test-adapter.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { createInterpretationEnvelope } from '../src/lib/interpretationEnvelope.js';
import { INTENT_WHITELIST } from '../src/intentLayer.js';
import { getHeavyweightGuide } from '../src/lib/heavyweightGuides.js';

const WA_ID = '27820000000';
let messageSequence = 0;

function confirmedAnswer(rawText, stateVersion) {
  const messageId = `heavyweight-answer-${++messageSequence}`;
  const built = createInterpretationEnvelope({
    interpretationResult: {
      ok: true,
      interpretation: {
        tasks: [],
        active_journey_response: {
          is_answer: true,
          evidence: rawText,
          answer_value: rawText
        }
      }
    },
    messageId,
    actorId: WA_ID,
    rawText,
    stateVersion,
    allowedIntents: INTENT_WHITELIST
  });
  assert.equal(built.ok, true);
  return { envelope: built.envelope, messageId };
}

async function answerCurrentQuestion(engine, rawText) {
  const session = await engine.getSession(WA_ID);
  const { envelope, messageId } = confirmedAnswer(rawText, session.heavyweightJourney.stateVersion);
  return engine.handleIncomingMessage(WA_ID, rawText, null, null, envelope, messageId);
}

test('raw phrases cannot select or start a heavyweight destination', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  for (const phrase of [
    'My landlord is withholding my rental deposit',
    'I need to renew my passport',
    'Help me apply for a SASSA disability grant',
    'I need a SARS VAT return',
    'Find government tenders for plumbing'
  ]) {
    assert.equal(engine.processHeavyweightRuleBookRequest(WA_ID, phrase, session, {}), null);
  }
  assert.equal(session.heavyweightJourney, undefined);
});

test('only a validated route to a registered guide starts preparation', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  const result = engine.startHeavyweightGuideFromRoute({
    dispatch: 'HEAVYWEIGHT_GUIDE',
    destinationId: 'RENTAL_HOUSING',
    taskId: 7
  }, session);
  assert.equal(result.type, 'HEAVYWEIGHT_GUIDE');
  assert.match(result.text, /Which province and municipality/i);
  assert.match(result.text, /Official starting point/i);
  assert.match(result.text, /Nothing will be submitted/i);
  assert.equal(session.heavyweightJourney.destinationId, 'RENTAL_HOUSING');
  assert.equal(session.heavyweightJourney.orchestrationTaskId, 7);
});

test('unregistered or mismatched routes cannot start a guide', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  const result = engine.startHeavyweightGuideFromRoute({
    dispatch: 'HEAVYWEIGHT_GUIDE',
    destinationId: 'MADE_UP_DESTINATION'
  }, session);
  assert.match(result.text, /guide is unavailable/i);
  assert.equal(session.heavyweightJourney, undefined);
  assert.equal(engine.startHeavyweightGuideFromRoute({
    dispatch: 'RULEBOOK_FLOW', destinationId: 'RENTAL_HOUSING'
  }, session).type, 'HEAVYWEIGHT_GUIDE');
  assert.equal(session.heavyweightJourney, undefined);
});

test('each heavyweight answer must be AI-confirmed and bound to the exact current state version', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  engine.startHeavyweightGuideFromRoute({
    dispatch: 'HEAVYWEIGHT_GUIDE', destinationId: 'RENTAL_HOUSING'
  }, session);
  await engine.saveSession(WA_ID, session);

  const before = await engine.getSession(WA_ID);
  const beforeStateVersion = Number(before.heavyweightJourney.stateVersion);
  const stale = confirmedAnswer('Gauteng, Johannesburg', beforeStateVersion - 1);
  const rejected = await engine.handleIncomingMessage(WA_ID, 'Gauteng, Johannesburg', null, null, stale.envelope, stale.messageId);
  assert.match(rejected.text, /question has changed/i);
  assert.deepEqual((await engine.getSession(WA_ID)).heavyweightJourney.answers, {});

  const accepted = await answerCurrentQuestion(engine, 'Gauteng, Johannesburg');
  assert.match(accepted.text, /Are you the tenant/i);
  const after = await engine.getSession(WA_ID);
  assert.equal(after.heavyweightJourney.answers.province, 'Gauteng, Johannesburg');
  assert.equal(after.heavyweightJourney.stateVersion, beforeStateVersion + 1);
});

test('a complete rental-housing preparation journey stores answers but never claims filing', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    pendingOrchestration: {
      version: 1, activeTaskId: 4, status: 'IN_PROGRESS',
      tasks: [{ id: 4, status: 'ACTIVE', summary: 'Rental housing preparation' }]
    }
  };
  engine.startHeavyweightGuideFromRoute({
    dispatch: 'HEAVYWEIGHT_GUIDE', destinationId: 'RENTAL_HOUSING', taskId: 4
  }, session);
  await engine.saveSession(WA_ID, session);

  const answers = [
    'Gauteng, Johannesburg',
    'Tenant',
    'Deposit and repairs',
    'The issue started last month',
    'I have the lease, messages and payment proof',
    'Return my deposit and arrange repairs'
  ];
  let result;
  for (const answer of answers) result = await answerCurrentQuestion(engine, answer);

  assert.match(result.text, /preparation summary/i);
  assert.match(result.text, /Rental Housing Tribunal process is provincial/i);
  assert.match(result.text, /No application, payment, booking or submission has been made/i);
  const completed = await engine.getSession(WA_ID);
  assert.equal(completed.heavyweightJourney, null);
  assert.equal(completed.lastCompletedHeavyweightJourney.answers.province, 'Gauteng, Johannesburg');
  assert.equal(completed.pendingOrchestration.tasks[0].status, 'PREPARATION_READY');
});

test('sensitive identifiers are rejected without being stored in a heavyweight journey', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  engine.startHeavyweightGuideFromRoute({
    dispatch: 'HEAVYWEIGHT_GUIDE', destinationId: 'SARS'
  }, session);
  await engine.saveSession(WA_ID, session);

  const result = await answerCurrentQuestion(engine, 'My ID number is 9001015009087');
  assert.match(result.text, /do not send ID numbers/i);
  const saved = await engine.getSession(WA_ID);
  assert.deepEqual(saved.heavyweightJourney.answers, {});
  assert.equal(saved.heavyweightJourney.stepIndex, 0);
});

test('heavyweight guide registry exposes source-backed official routes and preparation checklists', () => {
  for (const id of ['RENTAL_HOUSING', 'HOME_AFFAIRS', 'SASSA', 'SARS', 'CIPC', 'TENDERS', 'CCMA']) {
    const guide = getHeavyweightGuide(id);
    assert.ok(guide?.steps?.length >= 3, id);
    assert.match(guide.officialUrl, /^https:\/\//, id);
    assert.ok(guide.checklist.length >= 3, id);
    assert.ok(guide.nextStep, id);
  }
});
