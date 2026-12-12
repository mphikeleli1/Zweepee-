import test from 'node:test';
import assert from 'node:assert/strict';
import { createInterpretationEnvelope, validateInterpretationEnvelope } from '../src/lib/interpretationEnvelope.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { startFlow, stepFlow } from '../src/lib/ruleBookEngine.js';
import { NSFAS } from '../src/lib/nsfasRuleBook.js';
import { INTENT_WHITELIST, normalizeInterpretation, buildMessages } from '../src/intentLayer.js';
import { isProfessionalAdviceRequest, PROFESSIONAL_ADVICE_BLOCK_MESSAGE } from '../src/lib/professionalAdvicePolicy.js';

// Neutral test-only standalone classifier for active-journey fixtures.
WhatsAppSessionEngine.prototype.aiStandaloneInterpreter = async () => ({ ok: true, interpretation: { tasks: [] } });

const allowedIntents = ['JOB_SEEKING', 'FOOD_GROCERY_ORDER', 'OTHER'];




test('professional-advice classification cannot be truncated after six other intents', () => {
  const tasks = Array.from({ length: 6 }, (_, index) => ({
    intent: 'FOOD_GROCERY_ORDER',
    evidence: 'KFC',
    confidence: 0.95
  }));
  tasks.push({
    intent: 'PROFESSIONAL_ADVICE',
    evidence: 'unmatched advice paraphrase',
    confidence: 0.98
  });
  const interpretation = normalizeInterpretation(
    { tasks },
    'Order KFC and tell me what I should do legally',
    null
  );
  assert.equal(interpretation.tasks.length, 6);
  assert.ok(interpretation.tasks.some(task => task.intent === 'PROFESSIONAL_ADVICE'));
  assert.equal(isProfessionalAdviceRequest(interpretation), true);
  assert.equal(isProfessionalAdviceRequest({ ok: true, interpretation }), true);
});


test('professional-advice policy checks both envelope and raw interpretation task arrays', () => {
  assert.equal(isProfessionalAdviceRequest({
    tasks: [],
    interpretation: { tasks: [{ intent: ' professional_advice ' }] }
  }), true);
});


test('intent prompt explicitly classifies career and employment decisions as professional advice', () => {
  const messages = buildMessages('What career should I choose?');
  assert.match(messages[0].content, /career or employment decision/i);
  assert.match(messages[0].content, /whether a job offer or qualification is suitable/i);
});

test('professional-advice intent matching is case- and whitespace-insensitive', () => {
  const interpretation = normalizeInterpretation({
    tasks: [{
      intent: ' professional_advice ',
      evidence: 'unmatched paraphrase',
      confidence: 0.4
    }]
  }, 'What should I do legally?', null);
  assert.equal(interpretation.tasks[0].intent, 'PROFESSIONAL_ADVICE');
  assert.equal(isProfessionalAdviceRequest(interpretation), true);
});

test('professional-advice classification survives evidence-grounding rejection and blocks mixed intents', () => {
  const interpretation = normalizeInterpretation({
    language: 'en',
    tasks: [
      { intent: 'PROFESSIONAL_ADVICE', summary: 'asks for legal advice', evidence: 'paraphrased legal question', confidence: 0.98, entities: {} },
      { intent: 'FOOD_GROCERY_ORDER', summary: 'orders food', evidence: 'KFC', confidence: 0.95, entities: {} }
    ]
  }, 'What legal action should I take? Also order KFC', null);
  assert.ok(interpretation.tasks.some(task => task.intent === 'PROFESSIONAL_ADVICE'));
  assert.ok(interpretation.tasks.some(task => task.intent === 'FOOD_GROCERY_ORDER'));
  assert.equal(isProfessionalAdviceRequest(interpretation), true);
});

test('restaurant payout and order payment routes require structured actions and exact entities', () => {
  const payout = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'BUSINESS_HELP',
      evidence: 'set payout account ACCT_ABC12345',
      confidence: 0.95,
      entities: { action: 'SET_RESTAURANT_PAYOUT_ACCOUNT', subaccountCode: 'ACCT_ABC12345' }
    }] } },
    messageId: 'payout-action-1', actorId: '27820000000',
    rawText: 'set payout account ACCT_ABC12345', allowedIntents: INTENT_WHITELIST
  });
  assert.equal(payout.ok, true);
  assert.equal(payout.envelope.tasks[0].entities.action, 'SET_RESTAURANT_PAYOUT_ACCOUNT');
  assert.equal(payout.envelope.tasks[0].entities.subaccountCode, 'ACCT_ABC12345');

  const payment = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'FOOD_GROCERY_ORDER',
      evidence: 'pay order ORD_123456 customer@example.com',
      confidence: 0.95,
      entities: { action: 'PAY_ORDER', orderId: 'ORD_123456', email: 'customer@example.com' }
    }] } },
    messageId: 'payment-action-1', actorId: '27820000000',
    rawText: 'pay order ORD_123456 customer@example.com', allowedIntents: INTENT_WHITELIST
  });
  assert.equal(payment.ok, true);
  assert.equal(payment.envelope.tasks[0].entities.action, 'PAY_ORDER');
  assert.equal(payment.envelope.tasks[0].entities.orderId, 'ORD_123456');
  assert.equal(payment.envelope.tasks[0].entities.email, 'customer@example.com');
});

test('business ledger operations require a validated action and exact invoice reference', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: {
      ok: true,
      interpretation: {
        tasks: [{
          intent: 'BUSINESS_HELP',
          evidence: 'INV-0007 paid',
          confidence: 0.95,
          entities: { action: 'MARK_INVOICE_PAID', invoiceRef: 'INV-0007' }
        }]
      }
    },
    messageId: 'ledger-action-1',
    actorId: '27820000000',
    rawText: 'INV-0007 paid',
    allowedIntents: INTENT_WHITELIST
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks[0].entities.action, 'MARK_INVOICE_PAID');
  assert.equal(result.envelope.tasks[0].entities.invoiceRef, 'INV-0007');
});

test('photo evidence requests use a validated WORK_ASSISTANT action enum', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: {
      ok: true,
      interpretation: {
        tasks: [{
          intent: 'WORK_ASSISTANT',
          evidence: 'read photo proof',
          confidence: 0.95,
          entities: { action: 'PROCESS_PHOTO_EVIDENCE' }
        }]
      }
    },
    messageId: 'photo-action-1',
    actorId: '27820000000',
    rawText: 'read photo proof',
    allowedIntents: INTENT_WHITELIST
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks[0].entities.action, 'PROCESS_PHOTO_EVIDENCE');
});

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


test('location captions with no classified task fail closed before location routing', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const messageId = 'location-caption-no-task';
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [] } },
    messageId, actorId: '27820000000',
    rawText: 'what should I do about this injury',
    allowedIntents: INTENT_WHITELIST
  });
  const result = await engine.handleIncomingMessage(
    '27820000000', 'what should I do about this injury', null,
    { latitude: -26.2, longitude: 28.0 }, built.envelope, messageId
  );
  assert.match(result.text, /could not confirm what you want/i);
});

test('session engine rejects free text without a bound AI envelope before any route can run', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  let secondClassifierCalled = false;
  engine.aiInterpreter = async () => {
    secondClassifierCalled = true;
    return { ok: true, interpretation: { tasks: [{ intent: 'ACCOUNT_ERASURE', evidence: 'delete my account', confidence: 1 }] } };
  };
  const result = await engine.handleIncomingMessage('27820000000', 'delete my account');
  assert.match(result.text, /could not reliably understand|cannot safely interpret/i);
  assert.equal(result.handled, undefined);
  assert.equal(secondClassifierCalled, false);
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


test('production heavyweight guide dispatch requires the validated destination route, not raw text', () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {};
  const rejected = engine.startHeavyweightGuideFromRoute({
    dispatch: 'HEAVYWEIGHT_GUIDE', destinationId: 'NOT_A_REAL_DESTINATION', taskId: 1
  }, session);
  assert.match(rejected.text, /cannot safely start/i);
  assert.equal(session.heavyweightJourney, undefined);

  const started = engine.startHeavyweightGuideFromRoute({
    dispatch: 'HEAVYWEIGHT_GUIDE', destinationId: 'SASSA', taskId: 2
  }, session);
  assert.equal(started.type, 'HEAVYWEIGHT_GUIDE');
  assert.equal(session.heavyweightJourney.destinationId, 'SASSA');
  assert.equal(session.heavyweightJourney.orchestrationTaskId, 2);
  assert.equal(session.heavyweightJourney.questionKey, 'grantType');
  assert.match(started.text, /Which grant/i);
});


test('heavyweight guide answer requires the exact current journey state version', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-guide',
    step: 'STATE_IDLE',
    cart: [],
    heavyweightJourney: {
      destinationId: 'SASSA', destinationLabel: 'SASSA and social grants',
      stepIndex: 0, questionKey: 'grantType', stateVersion: 3, status: 'ACTIVE',
      answers: {}, orchestrationTaskId: null
    }
  };
  engine.inMemorySessions.set('session:user-guide', session);
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: true, evidence: 'Older persons grant', answer_value: 'Older persons' }
    } },
    messageId: 'guide-answer-1', actorId: 'user-guide', rawText: 'Older persons grant',
    stateVersion: 2, allowedIntents
  });
  const result = await engine.handleIncomingMessage('user-guide', 'Older persons grant', null, null, built.envelope, 'guide-answer-1');
  assert.match(result.text, /question has changed/i);
  assert.equal(session.heavyweightJourney.answers.grantType, undefined);
});

test('heavyweight guide answer advances only after AI confirms the current exact answer and version', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-guide-2',
    step: 'STATE_IDLE',
    cart: [],
    heavyweightJourney: {
      destinationId: 'SASSA', destinationLabel: 'SASSA and social grants',
      stepIndex: 0, questionKey: 'grantType', stateVersion: 3, status: 'ACTIVE',
      answers: {}, orchestrationTaskId: null
    }
  };
  engine.inMemorySessions.set('session:user-guide-2', session);
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: true, evidence: 'Older persons grant', answer_value: 'Older persons' }
    } },
    messageId: 'guide-answer-2', actorId: 'user-guide-2', rawText: 'Older persons grant',
    stateVersion: 3, allowedIntents
  });
  const result = await engine.handleIncomingMessage('user-guide-2', 'Older persons grant', null, null, built.envelope, 'guide-answer-2');
  assert.match(result.text, /Is this a new application/i);
  assert.equal(session.heavyweightJourney.answers.grantType, 'Older persons grant');
  assert.equal(session.heavyweightJourney.stepIndex, 1);
  assert.equal(session.heavyweightJourney.stateVersion, 4);
});


test('journey control pauses only the exact active preparation journey', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-guide-control', step: 'STATE_IDLE', cart: [],
    heavyweightJourney: {
      destinationId: 'SASSA', destinationLabel: 'SASSA and social grants',
      stepIndex: 1, questionKey: 'requestType', stateVersion: 5, status: 'ACTIVE',
      answers: { grantType: 'Older persons' }, orchestrationTaskId: 4
    },
    pendingOrchestration: {
      tasks: [{ id: 4, intent: 'SASSA', status: 'ACTIVE' }],
      activeTaskId: 4, status: 'IN_PROGRESS'
    }
  };
  engine.inMemorySessions.set('session:user-guide-control', session);
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [{ intent: 'JOURNEY_CONTROL', evidence: 'pause this preparation', confidence: 0.98, entities: { action: 'PAUSE' } }],
      active_journey_response: { is_answer: false, evidence: '', answer_value: '' }
    } },
    messageId: 'guide-control-1', actorId: 'user-guide-control',
    rawText: 'pause this preparation', stateVersion: 5,
    allowedIntents: [...allowedIntents, 'JOURNEY_CONTROL']
  });
  const result = await engine.handleIncomingMessage('user-guide-control', 'pause this preparation', null, null, built.envelope, 'guide-control-1');
  assert.match(result.text, /journey is paused/i);
  assert.equal(session.heavyweightJourney.status, 'PAUSED');
  assert.equal(session.heavyweightJourney.answers.grantType, 'Older persons');
  assert.equal(session.pendingOrchestration.tasks[0].status, 'PAUSED');
  assert.equal(session.pendingOrchestration.activeTaskId, null);
});


test('document classification fails closed when the AI envelope is for an older document question', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-doc-stale', step: 'STATE_IDLE', cart: [],
    onboardingStep: 'ONBOARDING_COMPLETED',
    pendingDocumentIntake: { objectKey: 'doc-1', fileName: 'cv.pdf', contentType: 'application/pdf', stateVersion: 4 }
  };
  engine.inMemorySessions.set('session:user-doc-stale', session);
  engine.onboardingEngine.getUserProfile = async () => ({ name: 'Test', pendingDocuments: [] });
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: true, evidence: 'CV', answer_value: 'CV' }
    } },
    messageId: 'doc-stale-1', actorId: 'user-doc-stale', rawText: 'CV',
    stateVersion: 3, allowedIntents
  });
  const result = await engine.handleIncomingMessage('user-doc-stale', 'CV', null, null, built.envelope, 'doc-stale-1');
  assert.match(result.text, /current document question/i);
  assert.equal(session.pendingDocumentIntake.stateVersion, 4);
});

test('document classification uses the AI-mapped answer value, not raw-text matching', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-doc-ai', step: 'STATE_IDLE', cart: [],
    onboardingStep: 'ONBOARDING_COMPLETED',
    pendingDocumentIntake: { objectKey: 'doc-2', fileName: 'cv.pdf', contentType: 'application/pdf', stateVersion: 1 }
  };
  engine.inMemorySessions.set('session:user-doc-ai', session);
  engine.onboardingEngine.getUserProfile = async () => ({
    name: 'Test', pendingDocuments: [{ objectKey: 'doc-2', extractedText: '' }]
  });
  engine.onboardingEngine.saveUserProfile = async () => ({ success: true });
  engine.employmentJourney.upsertCandidate = async () => ({ success: true });
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: true, evidence: 'My CV', answer_value: 'CV' }
    } },
    messageId: 'doc-ai-1', actorId: 'user-doc-ai', rawText: 'My CV',
    stateVersion: 1, allowedIntents
  });
  const result = await engine.handleIncomingMessage('user-doc-ai', 'My CV', null, null, built.envelope, 'doc-ai-1');
  assert.match(result.text, /attached privately/i);
  assert.equal(session.pendingDocumentIntake, undefined);
});


test('interpretation envelope preserves only allowlisted Google Workspace action enums', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'WORKSPACE_ACTION', evidence: 'find my invoices in Google Drive',
      confidence: 0.97, entities: { action: 'SEARCH_DRIVE', query: 'invoices', injected: 'delete all files' }
    }] } },
    messageId: 'workspace-action-1', actorId: 'user-workspace',
    rawText: 'find my invoices in Google Drive',
    allowedIntents: [...allowedIntents, 'WORKSPACE_ACTION']
  });
  assert.equal(result.envelope.tasks[0].entities.action, 'SEARCH_DRIVE');
  assert.equal(result.envelope.tasks[0].entities.query, 'invoices');
  assert.equal(result.envelope.tasks[0].entities.injected, undefined);
});


test('empty AI classification cannot fall through to a legacy phrase handler', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const messageId = 'wamid.empty-classification';
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: false, evidence: '', answer_value: '' }
    } },
    messageId,
    actorId: '27820000000',
    rawText: 'pause my restaurant',
    allowedIntents
  });
  const result = await engine.handleIncomingMessage(
    '27820000000', 'pause my restaurant', null, null, built.envelope, messageId
  );
  assert.match(result.text, /could not confirm what you want/i);
  assert.equal(result.handled, undefined);
});


test('delivery address step rejects a stale AI answer envelope', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-address-stale', step: 'AWAITING_NEW_ADDRESS', stepVersion: 5, onboardingStep: 'ONBOARDING_COMPLETED',
    _lastSavedStep: 'AWAITING_NEW_ADDRESS', cart: []
  };
  engine.inMemorySessions.set('session:user-address-stale', session);
  engine.onboardingEngine.getUserProfile = async () => ({ name: 'Test' });
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [], active_journey_response: { is_answer: true, evidence: '12 Main Road, Sandton', answer_value: '12 Main Road, Sandton' }
    } },
    messageId: 'address-stale-1', actorId: 'user-address-stale',
    rawText: '12 Main Road, Sandton', stateVersion: 4, allowedIntents
  });
  const result = await engine.handleIncomingMessage('user-address-stale', '12 Main Road, Sandton', null, null, built.envelope, 'address-stale-1');
  assert.match(result.text, /not confirmed as an answer/i);
  assert.equal(session.activeAddress, undefined);
});

test('P2P listing intake never invents a default price or category', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-p2p-no-price', step: 'AWAITING_P2P_LISTING_DETAILS', stepVersion: 2, onboardingStep: 'ONBOARDING_COMPLETED',
    _lastSavedStep: 'AWAITING_P2P_LISTING_DETAILS', cart: []
  };
  engine.inMemorySessions.set('session:user-p2p-no-price', session);
  engine.onboardingEngine.getUserProfile = async () => ({ name: 'Test' });
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [], active_journey_response: { is_answer: true, evidence: 'iPhone 12, Electronics', answer_value: 'iPhone 12, Electronics' }
    } },
    messageId: 'p2p-no-price-1', actorId: 'user-p2p-no-price',
    rawText: 'iPhone 12, Electronics', stateVersion: 2, allowedIntents
  });
  const result = await engine.handleIncomingMessage('user-p2p-no-price', 'iPhone 12, Electronics', null, null, built.envelope, 'p2p-no-price-1');
  assert.match(result.text, /explicit asking price/i);
  assert.equal(session.step, 'AWAITING_P2P_LISTING_DETAILS');
});


test('a new AI-classified task pauses an active commerce step without discarding it', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-step-interrupt', step: 'AWAITING_NEW_ADDRESS', stepVersion: 3,
    _lastSavedStep: 'AWAITING_NEW_ADDRESS', cart: [{ id: 'item-1', name: 'Meal' }]
  };
  engine.inMemorySessions.set('session:user-step-interrupt', session);
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'WORKSPACE_ACTION', summary: 'search Drive invoices',
      evidence: 'find invoices in Google Drive', confidence: 0.97,
      entities: { action: 'SEARCH_DRIVE', query: 'invoices' }
    }] } },
    messageId: 'step-interrupt-1', actorId: 'user-step-interrupt',
    rawText: 'find invoices in Google Drive', stateVersion: 3,
    allowedIntents: [...allowedIntents, 'WORKSPACE_ACTION']
  });
  const result = await engine.handleIncomingMessage('user-step-interrupt', 'find invoices in Google Drive', null, null, built.envelope, 'step-interrupt-1');
  assert.equal(result.type, 'UNIVERSAL_TASK_PLAN');
  assert.equal(session.step, 'STATE_IDLE');
  assert.equal(session.pausedStep.step, 'AWAITING_NEW_ADDRESS');
  assert.equal(session.cart.length, 1);
});



test('selected task redispatch uses the saved validated intent without a second AI classification', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-plan-dispatch', step: 'STATE_IDLE', cart: [],
    pendingOrchestration: {
      version: 1, activeTaskId: null, status: 'AWAITING_TASK_SELECTION',
      tasks: [{
        id: 1, intent: 'LEGAL_HELP', summary: 'Prepare a legal-support pack',
        evidence: 'I need help finding an attorney',
        route: { dispatch: 'GUIDED_PREPARATION', handler: 'LEGAL_HELP' },
        entities: {}, status: 'PENDING'
      }]
    }
  };
  engine.inMemorySessions.set('session:user-plan-dispatch', session);
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: true, evidence: '1', answer_value: '1' }
    } },
    messageId: 'plan-dispatch-1', actorId: 'user-plan-dispatch', rawText: '1',
    stateVersion: 1, allowedIntents
  });
  const result = await engine.handleIncomingMessage(
    'user-plan-dispatch', '1', null, null, built.envelope, 'plan-dispatch-1'
  );
  assert.equal(result.type, 'GUIDED_PREPARATION');
  assert.match(result.text, /Task 1: Prepare a legal-support pack/);
  assert.equal(session.pendingOrchestration.tasks[0].status, 'ACTIVE');
  assert.equal(session.orchestrationDispatch, undefined);
});

test('task selection rejects a stale orchestration-plan answer', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const session = {
    waId: 'user-plan-stale', step: 'STATE_IDLE', cart: [],
    pendingOrchestration: {
      version: 2, activeTaskId: null, status: 'AWAITING_TASK_SELECTION',
      tasks: [{ id: 1, intent: 'WORKSPACE_ACTION', summary: 'Search Drive', evidence: 'find invoices in Google Drive',
        route: { dispatch: 'SESSION_DISPATCH', handler: 'WORK_SESSION' }, status: 'PENDING' }]
    }
  };
  engine.inMemorySessions.set('session:user-plan-stale', session);
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [], active_journey_response: { is_answer: true, evidence: '1', answer_value: '1' }
    } },
    messageId: 'plan-stale-1', actorId: 'user-plan-stale', rawText: '1',
    stateVersion: 1, allowedIntents
  });
  const result = await engine.handleIncomingMessage('user-plan-stale', '1', null, null, built.envelope, 'plan-stale-1');
  assert.match(result.text, /task list changed/i);
  assert.equal(session.pendingOrchestration.tasks[0].status, 'PENDING');
  assert.equal(session.orchestrationDispatch, undefined);
});


test('Rule Book problem selection requires an AI-mapped registered problem ID', () => {
  const unclassified = startFlow(NSFAS, 'my NSFAS application was rejected', 'there');
  assert.equal(unclassified.state.problem, null);
  assert.match(unclassified.text, /What is happening with your NSFAS/i);

  const classified = startFlow(NSFAS, 'my NSFAS application was rejected', 'there', null, 'APPEAL');
  assert.equal(classified.state.problem, 'APPEAL');
  assert.match(classified.text, /Which academic year/i);

  const state = { rb: 'NSFAS', problem: null, i: 0, stateVersion: 1, answers: {}, askedClarify: false, at: Date.now(), ctx: {} };
  const rawOnly = stepFlow(NSFAS, state, 'my application was rejected');
  assert.equal(rawOnly.state.problem, null);
  assert.match(rawOnly.text, /What is happening with your NSFAS/i);

  const selected = stepFlow(NSFAS, rawOnly.state, 'my application was rejected', 'APPEAL');
  assert.equal(selected.state.problem, 'APPEAL');
  assert.match(selected.text, /Which academic year/i);
});


test('interpretation envelope retains only a registered AI-selected Rule Book problem', () => {
  const valid = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'NSFAS', evidence: 'my NSFAS application was rejected', confidence: 0.95, entities: { problemId: 'APPEAL' } }
    ] } },
    messageId: 'nsfas-problem-1', actorId: 'user-nsfas', rawText: 'my NSFAS application was rejected',
    allowedIntents: [...allowedIntents, 'NSFAS']
  });
  assert.equal(valid.envelope.tasks[0].entities.problemId, 'APPEAL');

  const invalid = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'FOOD_GROCERY_ORDER', evidence: 'order food', confidence: 0.95, entities: { problemId: 'APPEAL' } }
    ] } },
    messageId: 'nsfas-problem-2', actorId: 'user-food', rawText: 'order food', allowedIntents
  });
  assert.equal(invalid.envelope.tasks[0].entities.problemId, undefined);
});


test('document sending requires an explicit action and grounded document and recipient fields', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'BUSINESS_HELP', evidence: 'send invoice 7 to 0821234567', confidence: 0.95,
      entities: { action: 'SEND_DOCUMENT', documentKind: 'INVOICE', documentNumber: '7', recipientPhone: '0821234567' }
    }] } },
    messageId: 'send-document-1', actorId: '27820000000',
    rawText: 'send invoice 7 to 0821234567', allowedIntents: INTENT_WHITELIST
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks[0].entities.action, 'SEND_DOCUMENT');
  assert.equal(result.envelope.tasks[0].entities.documentKind, 'INVOICE');
  assert.equal(result.envelope.tasks[0].entities.documentNumber, '7');
  assert.equal(result.envelope.tasks[0].entities.recipientPhone, '0821234567');
});

test('phone calls require an explicit action and grounded number and purpose', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'WORK_ASSISTANT', evidence: 'call 0821234567 about confirming my appointment', confidence: 0.95,
      entities: { action: 'PLACE_PHONE_CALL', phoneNumber: '0821234567', purpose: 'confirming my appointment' }
    }] } },
    messageId: 'phone-call-1', actorId: '27820000000',
    rawText: 'call 0821234567 about confirming my appointment', allowedIntents: INTENT_WHITELIST
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks[0].entities.action, 'PLACE_PHONE_CALL');
  assert.equal(result.envelope.tasks[0].entities.phoneNumber, '0821234567');
  assert.equal(result.envelope.tasks[0].entities.purpose, 'confirming my appointment');
});

test('unstructured legacy send and call wording cannot create external-action enums by itself', () => {
  const result = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'BUSINESS_HELP', evidence: 'send invoice 7 to 0821234567', confidence: 0.95,
        entities: { documentKind: 'INVOICE', documentNumber: '7', recipientPhone: '0821234567' } },
      { intent: 'WORK_ASSISTANT', evidence: 'call 0821234567 about confirming my appointment', confidence: 0.95,
        entities: { phoneNumber: '0821234567', purpose: 'confirming my appointment' } }
    ] } },
    messageId: 'legacy-no-action-1', actorId: '27820000000',
    rawText: 'send invoice 7 to 0821234567; call 0821234567 about confirming my appointment',
    allowedIntents: INTENT_WHITELIST
  });
  assert.equal(result.ok, true);
  assert.equal(result.envelope.tasks[0].entities.action, undefined);
  assert.equal(result.envelope.tasks[1].entities.action, undefined);
});




test('standalone journey advice is blocked before evidence filtering can discard it', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  engine.aiStandaloneInterpreter = async () => ({
    ok: true,
    interpretation: {
      tasks: [{
        intent: 'PROFESSIONAL_ADVICE',
        evidence: 'paraphrased advice evidence',
        confidence: 0.99
      }]
    }
  });
  const messageId = 'standalone-advice-1';
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: {
      tasks: [],
      active_journey_response: { is_answer: true, evidence: 'yes', answer_value: 'yes' }
    } },
    messageId, actorId: '27820000000', rawText: 'yes',
    allowedIntents: INTENT_WHITELIST
  });
  const result = await engine.handleIncomingMessage(
    '27820000000', 'yes', null, null, built.envelope, messageId
  );
  assert.match(result.text, /cannot provide advice/i);
});


test('button events carrying unclassified text fail closed instead of executing the button action', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const result = await engine.handleIncomingMessage(
    '27820000000', 'what should I do about this contract',
    'existing_button_payload', null
  );
  assert.match(result.text, /cannot safely interpret this message/i);
});

test('button events with a valid but empty task envelope cannot consume unrelated text', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const messageId = 'button-empty-envelope-1';
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [] } },
    messageId, actorId: '27820000000',
    rawText: 'what should I do about this contract',
    allowedIntents: INTENT_WHITELIST
  });
  const result = await engine.handleIncomingMessage(
    '27820000000', 'what should I do about this contract',
    'existing_button_payload', null, built.envelope, messageId
  );
  assert.match(result.text, /could not confirm what you want/i);
});

test('professional advice is blocked when a button event also carries free text', async () => {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  const messageId = 'button-advice-1';
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'PROFESSIONAL_ADVICE',
      evidence: 'what should I do about this contract',
      confidence: 0.99
    }] } },
    messageId, actorId: '27820000000',
    rawText: 'what should I do about this contract',
    allowedIntents: INTENT_WHITELIST
  });
  const result = await engine.handleIncomingMessage(
    '27820000000', 'what should I do about this contract', 'existing_button_payload',
    null, built.envelope, messageId
  );
  assert.match(result.text, /cannot provide advice/i);
});

test('professional advice prohibition catches advice mixed with an otherwise executable task', () => {
  const built = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [
      { intent: 'WORKSPACE_ACTION', evidence: 'create a folder in Drive', confidence: 0.95,
        entities: { action: 'CREATE_DRIVE_FOLDER', title: 'Invoices' } },
      { intent: 'PROFESSIONAL_ADVICE', evidence: 'tell me whether this contract is legally safe', confidence: 0.99 }
    ] } },
    messageId: 'mixed-advice-1', actorId: '27820000000',
    rawText: 'create a folder in Drive and tell me whether this contract is legally safe',
    allowedIntents: INTENT_WHITELIST
  });
  assert.equal(built.ok, true);
  assert.equal(built.envelope.tasks.length, 2);
  assert.equal(isProfessionalAdviceRequest(built.envelope), true);
  assert.match(PROFESSIONAL_ADVICE_BLOCK_MESSAGE, /qualified professional|responsible authority/i);
  assert.equal(isProfessionalAdviceRequest({ tasks: [{ intent: 'WORKSPACE_ACTION' }] }), false);
});


test('external-action phone numbers and document numbers must match complete source tokens', () => {
  const document = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'BUSINESS_HELP', evidence: 'send invoice 7 to 0821234567', confidence: 0.95,
      entities: { action: 'SEND_DOCUMENT', documentKind: 'INVOICE', documentNumber: '8', recipientPhone: '0821234567' }
    }] } },
    messageId: 'send-document-spoof-1', actorId: '27820000000',
    rawText: 'send invoice 7 to 0821234567', allowedIntents: INTENT_WHITELIST
  });
  assert.equal(document.envelope.tasks[0].entities.documentNumber, undefined);
  assert.equal(document.envelope.tasks[0].entities.recipientPhone, '0821234567');

  const call = createInterpretationEnvelope({
    interpretationResult: { ok: true, interpretation: { tasks: [{
      intent: 'WORK_ASSISTANT', evidence: 'call 0821234567 about confirming my appointment', confidence: 0.95,
      entities: { action: 'PLACE_PHONE_CALL', phoneNumber: '821234567', purpose: 'confirming my appointment' }
    }] } },
    messageId: 'phone-call-spoof-1', actorId: '27820000000',
    rawText: 'call 0821234567 about confirming my appointment', allowedIntents: INTENT_WHITELIST
  });
  assert.equal(call.envelope.tasks[0].entities.phoneNumber, undefined);
  assert.equal(call.envelope.tasks[0].entities.purpose, 'confirming my appointment');
});
