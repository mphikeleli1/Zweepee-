import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

function makeJourneyDb() {
  let row = null;
  return {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() {
              row = { state_json: values[1], updated_at: values[2] };
              return { success: true };
            },
            async first() {
              return row;
            }
          };
        }
      };
    }
  };
}

test('CV follow-up state survives the D1 universal journey save and restore path', async () => {
  const engine = new EmploymentJourneyEngine(makeJourneyDb());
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
