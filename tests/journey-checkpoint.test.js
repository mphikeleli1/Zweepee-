import test from 'node:test';
import assert from 'node:assert/strict';
import { appendParkedSessionJourney } from '../src/whatsapp/journeyCheckpoint.js';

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


test('parking separate journeys keeps answers and approvals isolated with no cross-talk', () => {
  let session = { parkedSessionJourneys: [] };
  const jobJourney = {
    fields: {
      flow: { step: 'WORK_HISTORY_INTERVIEW', answers: { teamSize: '9' } },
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
  session.parkedSessionJourneys = appendParkedSessionJourney(session, jobJourney);
  session.parkedSessionJourneys = appendParkedSessionJourney(session, googleJourney);

  assert.equal(session.parkedSessionJourneys.length, 2);
  assert.deepEqual(session.parkedSessionJourneys[0].fields.flow.answers, { teamSize: '9' });
  assert.equal(session.parkedSessionJourneys[0].fields.pendingUniversalExecution, null);
  assert.equal(session.parkedSessionJourneys[0].fields.pendingAgentExecution, null);
  assert.equal(session.parkedSessionJourneys[1].fields.flow, null);
  assert.equal(session.parkedSessionJourneys[1].fields.pendingUniversalExecution.actionId, 'drive-write-77');
  assert.equal(session.parkedSessionJourneys[1].fields.pendingAgentExecution.approvalId, 'agent-approval-22');

  // Restoring one checkpoint must not mutate the other parked journey.
  const [restoredJob, stillParkedGoogle] = session.parkedSessionJourneys;
  assert.equal(restoredJob.fields.flow.step, 'WORK_HISTORY_INTERVIEW');
  assert.equal(stillParkedGoogle.fields.pendingUniversalExecution.status, 'AWAITING_APPROVAL');
  assert.equal(stillParkedGoogle.fields.pendingAgentExecution.status, 'AWAITING_APPROVAL');
});
