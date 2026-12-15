import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { startFlow } from '../src/lib/ruleBookEngine.js';
import { QUOTE } from '../src/lib/quoteRuleBook.js';

function cacheResume(engine, text) {
  engine._lastAiInterpretation = { text, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOURNEY_CONTROL', summary: 'resume saved task', evidence: text, entities: { operation: 'RESUME' }, missing: [], confidence: 0.98 }],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null
  } } };
}

function cacheCancel(engine, text) {
  engine._lastAiInterpretation = { text, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOURNEY_CONTROL', summary: 'cancel current task', evidence: text, entities: { operation: 'CANCEL' }, missing: [], confidence: 0.98 }],
    active_journey_response: { is_answer: false, is_help_request: false, evidence: '' }, clarifying_question: null
  } } };
}

function makeEngine(session) {
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  return engine;
}

test('a classified new request parks restaurant setup without consuming the message as a menu answer', async () => {
  const session = {
    restaurantMenuStep: 'ADDRESS',
    restaurantMenuDraft: { restaurantName: 'Busi Kitchen', ownerConfirmed: true }
  };
  const engine = makeEngine(session);
  const message = 'Find me a job as a drone specialist pilot';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.98, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: null
  } } };

  await engine.handleIncomingMessage('27820000000', message);

  assert.equal(session.restaurantMenuStep, undefined);
  assert.equal(session.restaurantMenuDraft, undefined);
  const checkpoint = (session.parkedSessionJourneys || []).find(item => item.fields?.restaurantMenuStep === 'ADDRESS');
  assert.ok(checkpoint, 'restaurant setup must be retained in the shared interruption checkpoint');
  assert.deepEqual(checkpoint.fields.restaurantMenuDraft, { restaurantName: 'Busi Kitchen', ownerConfirmed: true });
});

test('an ambiguous message during restaurant setup leaves the saved step and draft untouched', async () => {
  const session = {
    restaurantMenuStep: 'ITEMS',
    restaurantMenuDraft: { restaurantName: 'Busi Kitchen', pickupAddress: '12 Main Road, Sandton' }
  };
  const engine = makeEngine(session);
  const message = 'maybe that one';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'OTHER', confidence: 0.3, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: 'Are you answering the menu question?'
  } } };

  const result = await engine.handleIncomingMessage('27820000000', message);

  assert.match(result.text, /answering the menu question/i);
  assert.equal(session.restaurantMenuStep, 'ITEMS');
  assert.deepEqual(session.restaurantMenuDraft, {
    restaurantName: 'Busi Kitchen', pickupAddress: '12 Main Road, Sandton'
  });
  assert.equal(session.parkedSessionJourneys, undefined);
});

test('a classified new request parks a Google Drive search and explicit continue restores it', async () => {
  const session = {
    driveManagementDraft: { step: 'query', mode: 'rename', accountEmail: 'owner@example.com' },
    driveFileResults: { email: 'owner@example.com', files: [{ id: 'file_1', name: 'Budget.docx' }] }
  };
  const engine = makeEngine(session);
  const message = 'Find me a job as a drone specialist pilot';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.98, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: null
  } } };

  await engine.handleIncomingMessage('27820000000', message);

  assert.equal(session.driveManagementDraft, undefined);
  assert.equal(session.driveFileResults, undefined);
  const checkpoint = (session.parkedSessionJourneys || []).find(item => item.fields?.driveManagementDraft?.step === 'query');
  assert.ok(checkpoint, 'Drive search must be retained in the shared interruption checkpoint');
  assert.equal(checkpoint.fields.driveFileResults.files[0].id, 'file_1');

  cacheResume(engine, 'continue');
  const resumed = await engine.handleIncomingMessage('27820000000', 'continue');
  assert.match(resumed.text, /previous task has been restored/i);
  assert.equal(session.driveManagementDraft.step, 'query');
  assert.equal(session.driveFileResults.files[0].id, 'file_1');
  assert.equal(session.parkedSessionJourneys?.length || 0, 0);
});


test('a classified new request parks a Google Docs draft and explicit continue restores it', async () => {
  const session = {
    googleDocDraft: { step: 'body', title: 'Quarterly report', accountEmail: 'owner@example.com' }
  };
  const engine = makeEngine(session);
  const message = 'Find me a job as a drone specialist pilot';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.98, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: null
  } } };

  await engine.handleIncomingMessage('27820000000', message);
  assert.equal(session.googleDocDraft, undefined);
  const checkpoint = (session.parkedSessionJourneys || []).find(item => item.fields?.googleDocDraft?.step === 'body');
  assert.ok(checkpoint, 'Docs draft must be retained in the shared interruption checkpoint');

  cacheResume(engine, 'continue');
  const resumed = await engine.handleIncomingMessage('27820000000', 'continue');
  assert.match(resumed.text, /previous task has been restored/i);
  assert.equal(session.googleDocDraft.step, 'body');
  assert.equal(session.googleDocDraft.title, 'Quarterly report');
  assert.equal(session.parkedSessionJourneys?.length || 0, 0);
});

test('a classified new request parks Gmail results without consuming a message number', async () => {
  const session = { gmailInboxResults: { email: 'owner@example.com', messages: [{ id: 'm1', subject: 'Invoice' }] } };
  const engine = makeEngine(session);
  const message = 'Find me a job as a drone specialist pilot';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.98, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: null
  } } };

  await engine.handleIncomingMessage('27820000000', message);
  assert.equal(session.gmailInboxResults, undefined);
  const checkpoint = (session.parkedSessionJourneys || []).find(item => item.fields?.gmailInboxResults?.messages?.[0]?.id === 'm1');
  assert.ok(checkpoint, 'Gmail results must be retained in the shared interruption checkpoint');
});

test('an unrelated message cannot approve or execute a pending Google action', async () => {
  const session = {
    pendingUniversalExecution: { id: 'exec-1', previewVersion: 3, service: 'Gmail', action: 'send email' }
  };
  const engine = makeEngine(session);
  const message = 'Find me a job as a drone specialist pilot';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.98, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: null
  } } };

  const result = await engine.handleIncomingMessage('27820000000', message);
  const checkpoint = (session.parkedSessionJourneys || []).find(item => item.fields?.pendingUniversalExecution?.id === 'exec-1');
  assert.ok(checkpoint, 'pending approval must be parked with its exact execution ID');
  assert.equal(checkpoint.fields.pendingUniversalExecution.id, 'exec-1');
});


test('an unrelated request cannot bypass a pending authority submission approval', async () => {
  const session = {
    pendingAgentExecution: {
      executionId: 'authority-1',
      destinationId: 'NSFAS',
      status: 'AWAITING_USER_APPROVAL'
    }
  };
  const engine = makeEngine(session);
  const message = 'Find me a drone pilot job';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'JOB_SEEKING', confidence: 0.98, evidence: message }],
    active_journey_response: { is_answer: false, is_help_request: false }, clarifying_question: null
  } } };
  await engine.handleIncomingMessage('27820000000', message);
  const checkpoint = (session.parkedSessionJourneys || []).find(item => item.fields?.pendingAgentExecution?.executionId === 'authority-1');
  assert.ok(checkpoint, 'authority approval must be parked with its exact execution ID');
});

test('the explicit SUBMIT, STATUS, CANCEL and user-reported reference commands retain access to a pending authority handoff', async () => {
  const session = {
    pendingAgentExecution: {
      executionId: 'authority-2',
      destinationId: 'SARS',
      status: 'AWAITING_USER_PORTAL'
    }
  };
  const engine = makeEngine(session);
  for (const command of ['SUBMIT', 'STATUS', 'CANCEL', 'SUBMITTED: SARS-REF-123']) {
    const text = command === 'SUBMITTED: SARS-REF-123' ? command : command;
    const result = await engine.handleIncomingMessage('27820000000', text);
    assert.doesNotMatch(result.text, /prepared submission is still awaiting your decision/i, command);
  }
});


test('raw Drive search wording cannot dispatch Drive without a validated universal Drive task', async () => {
  const session = { waId: '27820000000', step: 'STATE_IDLE', cart: [] };
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  let driveSearches = 0;
  engine.universalExecution = {
    googleOAuth: {
      async listAccounts() { return [{ email: 'owner@example.com' }]; },
      async listDriveFiles() { driveSearches += 1; return { files: [] }; }
    }
  };
  const message = 'search drive client contracts';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'OTHER', confidence: 0.96, evidence: message, entities: {}, missing: [] }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: 'Do you want me to search Google Drive?'
  } } };

  const result = await engine.handleIncomingMessage('27820000000', message);

  assert.equal(driveSearches, 0, 'raw phrase must not authorise Drive access');
  assert.doesNotMatch(result.text, /No Drive files matched/i);
});

test('a validated Google Drive search task uses only its structured query', async () => {
  const session = { waId: '27820000000', step: 'STATE_IDLE', cart: [] };
  const engine = new WhatsAppSessionEngine(null, null, null, null, {});
  engine.getSession = async () => session;
  engine.saveSession = async () => {};
  let searchedQuery = null;
  engine.universalExecution = {
    googleOAuth: {
      async listAccounts() { return [{ email: 'owner@example.com' }]; },
      async listDriveFiles(args) { searchedQuery = args.query; return { files: [] }; }
    }
  };
  const message = 'Find the client contracts in my Google Drive';
  engine._lastAiInterpretation = { text: message, result: { ok: true, interpretation: {
    tasks: [{ intent: 'GOOGLE_DRIVE_SEARCH', confidence: 0.96, evidence: message,
      entities: { operation: 'SEARCH', query: 'client contracts' }, missing: [] }],
    active_journey_response: { is_answer: false, is_help_request: false },
    clarifying_question: null
  } } };

  const result = await engine.handleIncomingMessage('27820000000', message);

  assert.match(result.text, /no drive files matched/i);
  assert.equal(searchedQuery, 'client contracts');
});


test('parked job onboarding resumes only with a validated JOURNEY_CONTROL intent', async () => {
  const session = { parkedJobOnboarding: true, jobOnboardingActive: false };
  const engine = makeEngine(session);
  let receivedCommand = null;
  engine.jobOnboardingEngine = {
    async handleJobSeekerMessage(_waId, command) { receivedCommand = command; return { text: 'The saved job interview is back.' }; }
  };
  cacheResume(engine, 'continue');
  const result = await engine.handleIncomingMessage('27820000000', 'continue');
  assert.equal(receivedCommand, 'RESUME');
  assert.equal(session.parkedJobOnboarding, false);
  assert.equal(session.jobOnboardingActive, true);
  assert.match(result.text, /saved job interview is back/i);
});

test('parked Rule Book flow resumes only with a validated JOURNEY_CONTROL intent', async () => {
  const started = startFlow(QUOTE, 'I need a quote for a roof repair');
  assert.ok(started.state?.problem);
  const session = { parkedFlow: { ...started.state, parkedAt: Date.now() } };
  const engine = makeEngine(session);
  engine.onboardingEngine.getUserProfile = async () => ({ name: 'Test User' });
  cacheResume(engine, 'continue');
  const result = await engine.handleIncomingMessage('27820000000', 'continue');
  assert.equal(session.flow.rb, 'QUOTE');
  assert.equal(session.parkedFlow, null);
  assert.match(result.text, /carry on/i);
});


test('an active Rule Book flow cancels only after a validated JOURNEY_CONTROL CANCEL', async () => {
  const started = startFlow(QUOTE, 'I need a quote for a roof repair');
  const session = { flow: started.state };
  const engine = makeEngine(session);
  engine.onboardingEngine.getUserProfile = async () => ({ name: 'Test User' });
  cacheCancel(engine, 'cancel');
  const result = await engine.handleIncomingMessage('27820000000', 'cancel');
  assert.equal(session.flow, null);
  assert.match(result.text, /stopped that/i);
});
