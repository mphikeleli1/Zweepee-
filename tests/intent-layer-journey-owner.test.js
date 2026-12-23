import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveGroundedJourneyOwner } from '../src/intentLayer.js';
import { getJobSeekerAnswerContract } from '../src/employment/jobOnboarding.js';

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

import { EmploymentCandidateJourneyCoordinator } from '../src/core/adapters/employmentCandidateJourneyCoordinator.js';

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
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  const result = await engine.saveUniversalJourneyState('+27820000000', { pendingApplicationPack: pack });
  assert.equal(result.success, true);
  const saved = JSON.parse(boundValues[1]);
  assert.deepEqual(saved.pendingApplicationPack, pack);
});

test('a unique free-text clarification can own a plain location reply while unrelated journeys are parked', () => {
  const active = [
    ...journeys,
    {
      type: 'restaurant-area-selection',
      journeyLabel: 'restaurant branch location',
      currentQuestion: 'Which suburb and city should I check?',
      answerContract: { type: 'free_text' }
    }
  ];
  assert.equal(
    resolveGroundedJourneyOwner('Sandton', 'restaurant-area-selection', active, active[2].currentQuestion),
    'restaurant-area-selection'
  );
});

test('free-text clarification cannot steal an answer when more than one free-text journey is active', () => {
  const active = [
    { type: 'restaurant-area-selection', answerContract: { type: 'free_text' } },
    { type: 'moving-destination-clarification', answerContract: { type: 'free_text' } }
  ];
  assert.equal(
    resolveGroundedJourneyOwner('Sandton', 'restaurant-area-selection', active),
    ''
  );
});


test('Store Manager interview and restaurant location require the exact pending-question owner', () => {
  const savedEmploymentState = { step: 'WORK_HISTORY_INTERVIEW' };
  const interview = {
    type: 'employment',
    journeyLabel: 'Store Manager interview',
    currentQuestion: 'Tell me about your work history and practical skills.',
    answerContract: getJobSeekerAnswerContract(savedEmploymentState.step)
  };
  const restaurant = {
    type: 'restaurant-area-selection',
    journeyLabel: 'restaurant branch location',
    currentQuestion: 'Which suburb and city should I use for the pending restaurant request?',
    answerContract: { type: 'free_text' }
  };
  const active = [interview, restaurant];

  assert.equal(
    resolveGroundedJourneyOwner('Sandton', 'restaurant-area-selection', active, restaurant.currentQuestion),
    'restaurant-area-selection'
  );
  assert.equal(
    resolveGroundedJourneyOwner('Sandton', 'employment', active, restaurant.currentQuestion),
    ''
  );
  assert.equal(
    resolveGroundedJourneyOwner('Sandton', 'restaurant-area-selection', active, 'Tell me about your work history and practical skills.'),
    ''
  );
});

test('a free-text owner is rejected when its pending question is missing or stale', () => {
  const active = [{
    type: 'restaurant-area-selection',
    currentQuestion: 'Which suburb and city should I use?',
    answerContract: { type: 'free_text' }
  }, {
    type: 'employment',
    currentQuestion: 'Tell me about your work history.',
    answerContract: { type: 'free_text' }
  }];

  assert.equal(resolveGroundedJourneyOwner('Sandton', 'restaurant-area-selection', active), '');
  assert.equal(resolveGroundedJourneyOwner('Sandton', 'restaurant-area-selection', active, 'Which suburb?'), '');
});

test('a model cannot assign a free-text answer to a journey that did not declare that contract', () => {
  assert.equal(
    resolveGroundedJourneyOwner('Sandton', 'employment', journeys),
    ''
  );
});
