import test from 'node:test';
import assert from 'node:assert/strict';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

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

  assert.equal(session.restaurantMenuStep, null);
  assert.deepEqual(session.restaurantMenuDraft, null);
  assert.equal(session.parkedRestaurantMenu.step, 'ADDRESS');
  assert.deepEqual(session.parkedRestaurantMenu.draft, {
    restaurantName: 'Busi Kitchen', ownerConfirmed: true
  });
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
  assert.equal(session.parkedRestaurantMenu, undefined);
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
  assert.equal(session.parkedDriveJourney.driveManagementDraft.step, 'query');
  assert.equal(session.parkedDriveJourney.driveFileResults.files[0].id, 'file_1');

  const resumed = await engine.handleIncomingMessage('27820000000', 'continue drive');
  assert.match(resumed.text, /Google Drive task is restored/i);
  assert.equal(session.driveManagementDraft.step, 'query');
  assert.equal(session.driveFileResults.files[0].id, 'file_1');
  assert.equal(session.parkedDriveJourney, undefined);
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
  assert.equal(session.parkedGoogleWorkspaceDrafts.googleDocDraft.step, 'body');

  const resumed = await engine.handleIncomingMessage('27820000000', 'continue email');
  assert.match(resumed.text, /Docs draft is restored/i);
  assert.equal(session.googleDocDraft.step, 'body');
  assert.equal(session.googleDocDraft.title, 'Quarterly report');
  assert.equal(session.parkedGoogleWorkspaceDrafts, undefined);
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
  assert.equal(session.parkedGmailInbox.results.messages[0].id, 'm1');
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
  assert.match(result.text, /awaiting approval/i);
  assert.equal(session.pendingUniversalExecution.id, 'exec-1');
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
  const result = await engine.handleIncomingMessage('27820000000', 'Find me a drone pilot job');
  assert.match(result.text, /awaiting your decision/i);
  assert.match(result.text, /SUBMIT/);
  assert.equal(session.pendingAgentExecution.executionId, 'authority-1');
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
