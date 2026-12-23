import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentCandidateJourneyCoordinator } from '../src/core/adapters/employmentCandidateJourneyCoordinator.js';
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';

function makeJourneyDb() {
  let row = null;
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              if (/INSERT INTO mrai_journey_state/i.test(sql)) {
                row = { state_json: values[1], updated_at: values[2] };
              }
              return { success: true };
            },
            async first() {
              return /SELECT state_json, updated_at FROM mrai_journey_state/i.test(sql) ? row : null;
            }
          };
        }
      };
    }
  };
}

test('CV follow-up state survives the D1 universal journey save and restore path', async () => {
  const engine = new EmploymentCandidateJourneyCoordinator(makeJourneyDb());
  const session = {
    cvAwaiting: true,
    parkedSessionJourneys: [{
      journeyType: 'cv-follow-up',
      fields: { question: 'Tell me about your work history.', answers: { role: 'Store Manager' } }
    }]
  };

  const saved = await engine.saveUniversalJourneyState('27820000000', session);
  assert.equal(saved.success, true);

  const restored = await engine.getUniversalJourneyState('27820000000');
  assert.equal(restored.success, true);
  assert.equal(restored.state.cvAwaiting, true);
  assert.deepEqual(restored.state.parkedSessionJourneys, session.parkedSessionJourneys);

  const cleared = await engine.saveUniversalJourneyState('27820000000', {
    cvAwaiting: false,
    parkedSessionJourneys: []
  });
  assert.equal(cleared.success, true);
  const afterCompletion = await engine.getUniversalJourneyState('27820000000');
  assert.equal(afterCompletion.state.cvAwaiting, false, 'explicit completion must clear the old durable prompt');
});


test('a restarted WhatsApp session restores cvAwaiting from D1 and clears it after completion', async () => {
  const db = makeJourneyDb();
  const phone = '27820000001';
  const firstProcess = new WhatsAppSessionEngine(null, null, null, db);
  firstProcess.selfAwareness = { checkpoint: async () => ({ success: true }) };

  await firstProcess.saveSession(phone, { waId: phone, cvAwaiting: true });

  const restartedProcess = new WhatsAppSessionEngine(null, null, null, db);
  const restored = await restartedProcess.getSession(phone);
  assert.equal(restored.cvAwaiting, true, 'the exact CV follow-up flag must survive a process restart');

  await restartedProcess.saveSession(phone, { waId: phone, cvAwaiting: false });
  const secondRestart = new WhatsAppSessionEngine(null, null, null, db);
  const completed = await secondRestart.getSession(phone);
  assert.equal(completed.cvAwaiting, false, 'completed CV follow-up must not reappear after another restart');
});


test('selected Gmail message context survives the D1 universal journey save and restore path', async () => {
  const engine = new EmploymentCandidateJourneyCoordinator(makeJourneyDb());
  const selectedGmailMessage = {
    id: 'gmail-message-123',
    threadId: 'gmail-thread-456',
    from: 'sender@example.com',
    subject: 'Project update',
    snippet: 'The requested update'
  };

  const saved = await engine.saveUniversalJourneyState('27820000002', { selectedGmailMessage });
  assert.equal(saved.success, true);

  const restored = await engine.getUniversalJourneyState('27820000002');
  assert.deepEqual(restored.state.selectedGmailMessage, selectedGmailMessage);
});
