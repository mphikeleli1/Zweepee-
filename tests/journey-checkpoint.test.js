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
