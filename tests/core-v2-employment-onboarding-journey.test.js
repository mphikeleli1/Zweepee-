import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceEmploymentOnboardingJourney,
  getMissingCandidateProfileStep,
  prepareEmploymentOnboardingAnswer,
  resolveEmploymentOnboardingAnswerSchema,
  startEmploymentOnboardingJourney
} from '../src/core/adapters/employmentOnboardingJourney.js';

function memoryStore() {
  const records = new Map();
  return {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, journeyId) {
      const value = records.get(actorId + ':' + journeyId);
      return value ? structuredClone(value) : null;
    },
    async compareAndSwap(actorId, journeyId, expectedVersion, next) {
      const key = actorId + ':' + journeyId;
      const current = records.get(key);
      if (!current || current.version !== expectedVersion) return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

test('starts a candidate onboarding journey with one name question and durable adapter state', async () => {
  const store = memoryStore();
  const result = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: '27820000000@c.us', taskId: 'task-1', now: 100
  });
  assert.equal(result.ok, true);
  assert.equal(result.journey.status, 'ACTIVE');
  assert.equal(result.journey.currentQuestion.questionId, 'employment:CORE_AWAITING_NAME');
  assert.equal(result.journey.currentQuestion.text, 'What name should appear on your CV?');
  assert.equal(result.journey.data.adapter, 'employment.job_seeker_onboarding');
  assert.equal(result.journey.data.onboardingState.step, 'CORE_AWAITING_NAME');
});

test('starting the same task is idempotent and cannot take over another task journey', async () => {
  const store = memoryStore();
  const first = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:1', taskId: 'task-1'
  });
  const replay = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:1', taskId: 'task-1', candidateName: 'Different Name'
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.journey.currentQuestion.questionId, first.journey.currentQuestion.questionId);
  const otherActor = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:2', taskId: 'task-1'
  });
  assert.equal(otherActor.ok, true);
});

test('name answer advances to the existing role-intent question through version CAS', async () => {
  const store = memoryStore();
  const started = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:1', taskId: 'task-1'
  });
  const result = await advanceEmploymentOnboardingJourney({
    journeyStore: store,
    journey: started.journey,
    actorId: 'actor:1',
    answer: 'Thabo Example',
    evidence: { start: 0, end: 12, text: 'Thabo Example' },
    now: 200
  });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'EMPLOYMENT_QUESTION_ADVANCED');
  assert.equal(result.journey.version, 2);
  assert.equal(result.journey.currentQuestion.questionId, 'employment:AWAITING_INTENT');
  assert.equal(result.journey.data.onboardingState.data.name, 'Thabo Example');
  assert.deepEqual(result.journey.confirmedAnswers[0].evidence, { start: 0, end: 12, text: 'Thabo Example' });
});

test('candidate answers use the existing onboarding interview engine without writing duplicate KV state', async () => {
  const store = memoryStore();
  const started = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:1', taskId: 'task-1', candidateName: 'Thabo Example'
  });
  const schema = resolveEmploymentOnboardingAnswerSchema(started.journey);
  assert.equal(schema.validate('Retail store manager'), true);
  assert.equal(schema.validate(''), false);
  const prepared = await prepareEmploymentOnboardingAnswer({
    journey: started.journey, actorId: 'actor:1', answer: 'Retail store manager'
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.nextQuestion.questionId, 'employment:AWAITING_CV');
  assert.equal(prepared.nextData.onboardingState.data.intent, 'Retail store manager');
});

test('onboarding answer schema rejects invalid email and disallows unsupported CV upload text', async () => {
  const store = memoryStore();
  const started = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:1', taskId: 'task-1', candidateName: 'Thabo Example'
  });
  const state = structuredClone(started.journey);
  state.data.onboardingState.step = 'EMAIL';
  assert.equal(resolveEmploymentOnboardingAnswerSchema(state).validate('not-an-email'), false);
  assert.equal(resolveEmploymentOnboardingAnswerSchema(state).validate('thabo@example.com'), true);
  state.data.onboardingState.step = 'AWAITING_CV_UPLOAD';
  assert.equal(resolveEmploymentOnboardingAnswerSchema(state).validate('Here is my CV'), false);
  assert.equal(resolveEmploymentOnboardingAnswerSchema(state).validate('skip'), true);
});

test('answer cannot be applied to a different actor or a different journey adapter', async () => {
  const store = memoryStore();
  const started = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:1', taskId: 'task-1'
  });
  const wrongActor = await prepareEmploymentOnboardingAnswer({
    journey: started.journey, actorId: 'actor:2', answer: 'Thabo Example'
  });
  assert.deepEqual(wrongActor, { ok: false, code: 'EMPLOYMENT_ACTOR_MISMATCH' });
  const wrongAdapter = structuredClone(started.journey);
  wrongAdapter.data.adapter = 'another.adapter';
  assert.equal(resolveEmploymentOnboardingAnswerSchema(wrongAdapter), null);
});


test('a grounded role from the new job request is retained instead of asking the candidate to repeat it', async () => {
  const store = memoryStore();
  const started = await startEmploymentOnboardingJourney({
    journeyStore: store,
    actorId: 'actor:1',
    taskId: 'task-role',
    initialRole: 'Drone Specialist Pilot'
  });
  assert.equal(started.ok, true);
  assert.equal(started.journey.data.onboardingState.data.targetRole, 'Drone Specialist Pilot');
  assert.equal(started.journey.currentQuestion.questionId, 'employment:CORE_AWAITING_NAME');
  const next = await prepareEmploymentOnboardingAnswer({
    journey: started.journey,
    actorId: 'actor:1',
    answer: 'Thabo Example'
  });
  assert.equal(next.nextQuestion.questionId, 'employment:AWAITING_CV');
  assert.equal(next.nextData.onboardingState.data.targetRole, 'Drone Specialist Pilot');
});


test('replayed onboarding event cannot be applied to the next interview question', async () => {
  const store = memoryStore();
  const started = await startEmploymentOnboardingJourney({
    journeyStore: store, actorId: 'actor:1', taskId: 'task-1'
  });
  const first = await advanceEmploymentOnboardingJourney({
    journeyStore: store,
    journey: started.journey,
    actorId: 'actor:1',
    answer: 'Thabo Example',
    inboundEventId: 'GREEN_API:event-1',
    evidence: { start: 0, end: 12, text: 'Thabo Example' }
  });
  assert.equal(first.ok, true);
  const replay = await advanceEmploymentOnboardingJourney({
    journeyStore: store,
    journey: first.journey,
    actorId: 'actor:1',
    answer: 'Retail store manager',
    inboundEventId: 'GREEN_API:event-1'
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.outcome, 'EMPLOYMENT_QUESTION_ALREADY_APPLIED');
  assert.equal(replay.journey.currentQuestion.questionId, 'employment:AWAITING_INTENT');
  assert.equal(replay.journey.confirmedAnswers.length, 1);
});


test('greetings and pause commands do not consume or advance the pending onboarding question', async () => {
  for (const answer of ['hello', 'pause']) {
    const store = memoryStore();
    const started = await startEmploymentOnboardingJourney({
      journeyStore: store, actorId: 'actor:1', taskId: 'task-' + answer, candidateName: 'Thabo Example'
    });
    const result = await advanceEmploymentOnboardingJourney({
      journeyStore: store,
      journey: started.journey,
      actorId: 'actor:1',
      answer,
      inboundEventId: 'GREEN_API:' + answer,
      evidence: { start: 0, end: answer.length, text: answer }
    });
    assert.equal(result.ok, true);
    assert.equal(result.outcome, 'EMPLOYMENT_ANSWER_NOT_ACCEPTED');
    assert.equal(result.journey.version, started.journey.version);
    assert.equal(result.journey.currentQuestion.questionId, started.journey.currentQuestion.questionId);
    assert.equal(result.journey.confirmedAnswers.length, 0);
  }
});


test('candidate onboarding cannot complete without the same fields required by profile persistence', () => {
  assert.equal(getMissingCandidateProfileStep({ name: 'Thabo' }), 'AWAITING_INTENT');
  assert.equal(getMissingCandidateProfileStep({ name: 'Thabo', targetRole: 'Driver' }), 'CONSTRAINT_LOCATION');
  assert.equal(getMissingCandidateProfileStep({ targetRole: 'Driver', locationAndTransport: 'Sandton' }), 'CORE_AWAITING_NAME');
  assert.equal(getMissingCandidateProfileStep({
    name: 'Thabo', targetRole: 'Driver', locationAndTransport: 'Sandton; public transport'
  }), null);
});
