import test from 'node:test';
import assert from 'node:assert/strict';
import { createInterpretationEnvelope, validateInterpretationEnvelope } from '../src/lib/interpretationEnvelope.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { normalizeInterpretation, interpretMessage } from '../src/intentLayer.js';

const allowedIntents = ['JOB_SEEKING', 'FOOD_GROCERY_ORDER', 'OTHER'];

test('creates a bounded envelope from a successful AI interpretation', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'JOB_SEEKING', evidence: 'I need work', confidence: 0.91, summary: 'invented destination', entities: { role: 'work' } }
    ] } },
    messageId: 'wamid.123', actorId: '27820000000', rawText: 'I need work and KFC for supper',
    allowedIntents
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks.length, 1);
  assert.equal('summary' in result.envelope.tasks[0], false);
  assert.equal(Object.isFrozen(result.envelope), true);
});

test('rejects unsupported intents, ungrounded evidence and weak confidence', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'JOB_SEEKING', evidence: 'find me a yacht', confidence: 0.99 },
      { intent: 'FOOD_GROCERY_ORDER', evidence: 'KFC', confidence: 0.4 },
      { intent: 'UNREGISTERED', evidence: 'I need work', confidence: 0.99 }
    ] } },
    messageId: 'm1', actorId: 'user1', rawText: 'I need work and KFC',
    allowedIntents
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks.length, 0);
  assert.equal(result.envelope.requiresClarification, true);
});

test('does not allow a message to be both a new task and an active journey answer', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [{ intent: 'JOB_SEEKING', evidence: 'find work', confidence: 0.9 }],
      active_journey_response: { is_answer: true, evidence: 'find work', answer_value: 'yes' }
    } },
    messageId: 'm2', actorId: 'user1', rawText: 'find work', allowedIntents
  });
  assert.equal(result.envelope.activeJourneyResponse.isAnswer, false);
});

test('binds envelope to the actor and inbound message and rejects stale envelopes', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'JOB_SEEKING', evidence: 'find work', confidence: 0.9 }
    ] } },
    messageId: 'm3', actorId: 'user1', rawText: 'find work', allowedIntents
  });
  assert.deepEqual(validateInterpretationEnvelope(result.envelope, {
    actorId: 'user1', messageId: 'm3', allowedIntents, now: result.envelope.createdAt + 1000
  }), { ok: true });
  assert.equal(validateInterpretationEnvelope(result.envelope, {
    actorId: 'user2', messageId: 'm3', allowedIntents
  }).code, 'INTERPRETATION_ENVELOPE_ACTOR_OR_MESSAGE_MISMATCH');
  assert.equal(validateInterpretationEnvelope(result.envelope, {
    actorId: 'user1', messageId: 'm3', allowedIntents, now: result.envelope.createdAt + 180001
  }).code, 'STALE_INTERPRETATION_ENVELOPE');
});

test('fails closed when AI interpretation is absent', () => {
  assert.deepEqual(createInterpretationEnvelope({
    interpretationResult: { ok: false }, messageId: 'm4', actorId: 'user1',
    rawText: 'hello', allowedIntents
  }), { ok: false, code: 'AI_INTERPRETATION_REQUIRED' });
});

test('session engine rejects free text without a bound AI envelope before any route can run', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = await engine.handleIncomingMessage('27820000000', 'delete my account');
  assert.match(result.text, /could not reliably understand/i);
  assert.equal(result.handled, undefined);
});

test('account deletion is not triggered by text when AI did not classify account erasure', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const messageId = 'wamid.non-erasure';
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'JOB_SEEKING', evidence: 'delete my account', confidence: 0.95 }
    ] } },
    messageId,
    actorId: '27820000000',
    rawText: 'delete my account',
    allowedIntents: [...allowedIntents, 'ACCOUNT_ERASURE']
  });
  const result = await engine.handleIncomingMessage(
    '27820000000', 'delete my account', null, null, built.envelope, messageId
  );
  assert.doesNotMatch(result.text, /account deletion request/i);
});


test('interpretation envelope preserves only allowlisted job-search control action enums', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'JOB_SEARCH_CONTROL', evidence: 'pause my job search', confidence: 0.95, entities: { action: 'PAUSE', invented: 'delete my profile' } }
    ] } },
    messageId: 'm5', actorId: 'user1', rawText: 'pause my job search',
    allowedIntents: [...allowedIntents, 'JOB_SEARCH_CONTROL']
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks[0].entities.action, 'PAUSE');
  assert.equal(result.envelope.tasks[0].entities.invented, undefined);
});


test('preserves only typed approval and mandate control enums while grounding application references', () => {
  const allowed = [...allowedIntents, 'CV_APPROVAL', 'EMPLOYMENT_MANDATE_CONTROL', 'JOB_APPLICATION_DECISION', 'JOB_APPLICATION_STATUS'];
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'CV_APPROVAL', evidence: 'approve my CV', confidence: 0.98, entities: { decision: 'approve', invented: 'delete account' } },
      { intent: 'EMPLOYMENT_MANDATE_CONTROL', evidence: 'revoke job applications', confidence: 0.98, entities: { action: 'REVOKE' } },
      { intent: 'JOB_APPLICATION_DECISION', evidence: 'approve MR-ABC-12345', confidence: 0.98, entities: { decision: 'APPROVE', applicationRef: 'MR-ABC-12345', other: 'invented' } },
      { intent: 'JOB_APPLICATION_STATUS', evidence: 'show my job applications', confidence: 0.98, entities: { action: 'LIST' } }
    ] } },
    messageId: 'approval-1', actorId: 'user1',
    rawText: 'approve my CV, revoke job applications, approve MR-ABC-12345 and show my job applications',
    allowedIntents: allowed
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks.length, 4);
  assert.equal(result.envelope.tasks[0].entities.decision, 'APPROVE');
  assert.equal(result.envelope.tasks[0].entities.invented, undefined);
  assert.equal(result.envelope.tasks[1].entities.action, 'REVOKE');
  assert.equal(result.envelope.tasks[2].entities.applicationRef, 'MR-ABC-12345');
  assert.equal(result.envelope.tasks[2].entities.other, undefined);
  assert.equal(result.envelope.tasks[3].entities.action, 'LIST');
});

test('rejects forged or unsupported control entities during envelope validation', () => {
  const allowed = [...allowedIntents, 'CV_APPROVAL'];
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'CV_APPROVAL', evidence: 'approve my CV', confidence: 0.98, entities: { decision: 'APPROVE' } }
    ] } },
    messageId: 'approval-2', actorId: 'user1', rawText: 'approve my CV', allowedIntents: allowed
  });
  const forged = { ...built.envelope, tasks: [{ ...built.envelope.tasks[0], entities: { decision: 'DELETE' } }] };
  assert.equal(validateInterpretationEnvelope(forged, { actorId: 'user1', messageId: 'approval-2', allowedIntents: allowed }).code, 'INVALID_INTERPRETATION_TASKS');
});


test('drops control intents without a required decision while allowing missing application references to be clarified', () => {
  const allowed = [...allowedIntents, 'CV_APPROVAL', 'JOB_APPLICATION_DECISION'];
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'CV_APPROVAL', evidence: 'approve my CV', confidence: 0.98, entities: {} },
      { intent: 'JOB_APPLICATION_DECISION', evidence: 'approve the application', confidence: 0.98, entities: { decision: 'APPROVE' } }
    ] } },
    messageId: 'approval-3', actorId: 'user1', rawText: 'approve my CV and approve the application', allowedIntents: allowed
  });
  assert.equal(result.envelope.tasks.length, 1);
  assert.equal(result.envelope.tasks[0].intent, 'JOB_APPLICATION_DECISION');
  assert.equal(result.envelope.tasks[0].entities.decision, 'APPROVE');
  assert.equal(result.envelope.tasks[0].entities.applicationRef, undefined);
});


test('binds active approvals to a deterministic pending-state version', async () => {
  const { createStateVersion, buildJourneyStateSnapshot } = await import('../src/lib/interpretationEnvelope.js');
  const first = buildJourneyStateSnapshot({ pendingUniversalExecution: { id: 'exec-1', previewVersion: 'v1' } }, null);
  const second = buildJourneyStateSnapshot({ pendingUniversalExecution: { id: 'exec-2', previewVersion: 'v1' } }, null);
  const firstVersion = await createStateVersion(first);
  const secondVersion = await createStateVersion(second);
  assert.notEqual(firstVersion, secondVersion);
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{ intent: 'JOB_SEEKING', evidence: 'find work', confidence: 0.9 }] } },
    messageId: 'state-1', actorId: 'user1', rawText: 'find work', stateVersion: firstVersion, allowedIntents
  });
  assert.equal(validateInterpretationEnvelope(built.envelope, { actorId: 'user1', messageId: 'state-1', allowedIntents, stateVersion: firstVersion }).ok, true);
  assert.equal(validateInterpretationEnvelope(built.envelope, { actorId: 'user1', messageId: 'state-1', allowedIntents, stateVersion: secondVersion }).code, 'INTERPRETATION_ENVELOPE_STATE_VERSION_MISMATCH');
});


test('AI normaliser preserves typed employment control enums without requiring literal enum words', () => {
  const rawText = 'please accept my CV, stop preparing applications, approve MR-ABC-12345 and show my applications';
  const parsed = {
    language: 'en',
    tasks: [
      { intent: 'CV_APPROVAL', evidence: 'accept my CV', confidence: 0.98, entities: { decision: 'APPROVE' } },
      { intent: 'EMPLOYMENT_MANDATE_CONTROL', evidence: 'stop preparing applications', confidence: 0.98, entities: { action: 'REVOKE' } },
      { intent: 'JOB_APPLICATION_DECISION', evidence: 'approve MR-ABC-12345', confidence: 0.98, entities: { decision: 'APPROVE', applicationRef: 'MR-ABC-12345' } },
      { intent: 'JOB_APPLICATION_STATUS', evidence: 'show my applications', confidence: 0.98, entities: { action: 'LIST' } }
    ],
    active_journey_response: { is_answer: false, evidence: '', answer_value: '' }
  };
  const normalised = normalizeInterpretation(parsed, rawText);
  assert.ok(normalised);
  assert.equal(normalised.tasks[0].entities.decision, 'APPROVE');
  assert.equal(normalised.tasks[1].entities.action, 'REVOKE');
  assert.equal(normalised.tasks[2].entities.applicationRef, 'MR-ABC-12345');
  assert.equal(normalised.tasks[3].entities.action, 'LIST');

  const envelope = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: normalised },
    messageId: 'normaliser-controls-1',
    actorId: 'user1',
    rawText,
    allowedIntents: [...allowedIntents, 'CV_APPROVAL', 'EMPLOYMENT_MANDATE_CONTROL', 'JOB_APPLICATION_DECISION', 'JOB_APPLICATION_STATUS']
  });
  assert.equal(envelope.ok, true);
  assert.equal(envelope.envelope.tasks.length, 4);
});

test('AI normaliser rejects unknown control entities and ungrounded application references', () => {
  const rawText = 'approve the application';
  const normalised = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'JOB_APPLICATION_DECISION',
      evidence: rawText,
      confidence: 0.98,
      entities: { decision: 'APPROVE', applicationRef: 'MR-FAKE-12345', destination: 'somewhere' }
    }],
    active_journey_response: { is_answer: false, evidence: '', answer_value: '' }
  }, rawText);
  assert.ok(normalised);
  assert.equal(normalised.tasks[0].entities.decision, 'APPROVE');
  assert.equal(normalised.tasks[0].entities.applicationRef, undefined);
  assert.equal(normalised.tasks[0].entities.destination, undefined);
});


test('active journey does not advance when independent AI verification fails to identify an answer', async () => {
  const answer = {
    language: 'en', tasks: [],
    active_journey_response: { is_answer: true, evidence: 'yes', answer_value: 'yes' }
  };
  const noAnswer = {
    language: 'en', tasks: [],
    active_journey_response: { is_answer: false, evidence: '', answer_value: '' }
  };
  const env = {
    AI_MODEL: 'model-a',
    AI: { run: async (model) => ({ response: JSON.stringify(model === 'model-a' ? answer : noAnswer) }) }
  };
  const result = await interpretMessage(env, 'yes', {
    activeJourney: {
      id: 'journey-1',
      stateVersion: 'v1',
      question: 'Would you like to continue?',
      answerContract: { type: 'choice', values: ['yes', 'no'] }
    }
  });
  assert.equal(result.ok, false);
});

test('active journey advances only when independent AI models agree on the exact answer and value', async () => {
  const answer = {
    language: 'en', tasks: [],
    active_journey_response: { is_answer: true, evidence: 'yes', answer_value: 'yes' }
  };
  const env = {
    AI_MODEL: 'model-a',
    AI: { run: async () => ({ response: JSON.stringify(answer) }) }
  };
  const result = await interpretMessage(env, 'yes', {
    activeJourney: {
      id: 'journey-2',
      stateVersion: 'v1',
      question: 'Would you like to continue?',
      answerContract: { type: 'choice', values: ['yes', 'no'] }
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.interpretation.active_journey_response.is_answer, true);
  assert.equal(result.interpretation.active_journey_response.answer_value, 'yes');
  assert.equal(result.interpretation.verification.outcome, 'independent-answer-agreement');
});
