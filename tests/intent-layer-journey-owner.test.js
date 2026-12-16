import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGroundedJourneyOwner } from '../src/intentLayer.js';

const journeys = [
  { type: 'application-pack-screening-questions', applicationRef: 'APP-4821' },
  { type: 'employment', title: 'Job seeker profile' }
];

test('a bare yes cannot be assigned to a model-invented concurrent journey owner', () => {
  assert.equal(
    resolveGroundedJourneyOwner('Yes', 'application-pack-screening-questions', journeys),
    ''
  );
});

test('an exact application reference in the user message grounds the owner', () => {
  assert.equal(
    resolveGroundedJourneyOwner('For application APP-4821, yes', 'application-pack-screening-questions', journeys),
    'application-pack-screening-questions'
  );
});

test('a valid owner enum without matching user evidence is rejected', () => {
  assert.equal(
    resolveGroundedJourneyOwner('Yes, continue', 'employment', journeys),
    ''
  );
});

test('a single active journey remains the unambiguous owner', () => {
  assert.equal(
    resolveGroundedJourneyOwner('Yes', '', [journeys[1]]),
    'employment'
  );
});

import { EmploymentJourneyEngine } from '../src/employment/journeyEngine.js';

test('application-pack progress is included in the durable D1 checkpoint', async () => {
  let boundValues;
  const db = {
    prepare() {
      return {
        bind(...values) {
          boundValues = values;
          return { run: async () => ({ success: true }) };
        }
      };
    }
  };
  const pack = { vacancySnapshot: { vacancyId: 'VAC-7' }, screeningAnswers: [{ index: 0, question: 'Are you available?', answer: '' }] };
  const engine = new EmploymentJourneyEngine(db);
  const result = await engine.saveUniversalJourneyState('+27820000000', { pendingApplicationPack: pack });
  assert.equal(result.success, true);
  const saved = JSON.parse(boundValues[1]);
  assert.deepEqual(saved.pendingApplicationPack, pack);
});
