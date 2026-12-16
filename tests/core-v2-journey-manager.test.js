import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceJourney,
  cancelJourney,
  createJourney,
  getJourney,
  interruptJourney,
  resumeJourney
} from '../src/core/journeys/journeyManager.js';

function memoryStore() {
  const records = new Map();
  return {
    records,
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

function newJourney(overrides = {}) {
  return {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    taskId: 'task-1',
    capability: 'JOB_SEEKING',
    currentQuestion: {
      questionId: 'q-1',
      text: 'Which role are you looking for?',
      answerContract: { type: 'text', required: true }
    },
    ...overrides
  };
}

test('creates a versioned durable journey with a single exact pending question and adapter state', async () => {
  const store = memoryStore();
  const result = await createJourney(store, newJourney({ data: { adapter: 'employment', step: 'AWAITING_INTENT' } }), 100);
  assert.equal(result.ok, true);
  assert.equal(result.journey.version, 1);
  assert.equal(result.journey.status, 'ACTIVE');
  assert.equal(result.journey.currentQuestion.questionId, 'q-1');
  assert.deepEqual(result.journey.confirmedAnswers, []);
  assert.deepEqual(result.journey.data, { adapter: 'employment', step: 'AWAITING_INTENT' });
});

test('does not overwrite an existing journey ID', async () => {
  const store = memoryStore();
  assert.equal((await createJourney(store, newJourney())).ok, true);
  const duplicate = await createJourney(store, newJourney({ taskId: 'task-2' }));
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.code, 'JOURNEY_ALREADY_EXISTS');
  assert.equal((await getJourney(store, 'wa:27820000000', 'journey-1')).journey.taskId, 'task-1');
});

test('interrupts by parking without changing the exact question, answers, or pending action', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney({ pendingAction: { actionId: 'draft-1', state: 'PREPARED' } }), 10);
  const before = (await getJourney(store, 'wa:27820000000', 'journey-1')).journey;
  const result = await interruptJourney(store, {
    actorId: before.actorId,
    journeyId: before.journeyId,
    interruptingTaskId: 'task-2'
  }, 20);
  assert.equal(result.ok, true);
  assert.equal(result.journey.status, 'PARKED');
  assert.equal(result.journey.version, 2);
  assert.deepEqual(result.journey.currentQuestion, before.currentQuestion);
  assert.deepEqual(result.journey.confirmedAnswers, before.confirmedAnswers);
  assert.deepEqual(result.journey.pendingAction, before.pendingAction);
});

test('resumes only from the owning interrupting task and restores the same pending question', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  await interruptJourney(store, { actorId: 'wa:27820000000', journeyId: 'journey-1', interruptingTaskId: 'task-2' });
  const wrongOwner = await resumeJourney(store, { actorId: 'wa:27820000000', journeyId: 'journey-1', resumingTaskId: 'task-3' });
  assert.equal(wrongOwner.code, 'JOURNEY_RESUME_OWNER_MISMATCH');
  const resumed = await resumeJourney(store, { actorId: 'wa:27820000000', journeyId: 'journey-1', resumingTaskId: 'task-2' });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.journey.status, 'ACTIVE');
  assert.equal(resumed.journey.currentQuestion.questionId, 'q-1');
  assert.equal(resumed.journey.version, 3);
});

test('rejects an answer for a stale question version', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  const result = await advanceJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 0,
    questionId: 'q-1',
    answer: 'Store manager',
    validateAnswer: () => true,
    nextQuestion: null
  });
  assert.equal(result.code, 'JOURNEY_QUESTION_VERSION_MISMATCH');
});

test('rejects invalid answers without changing durable state', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  const result = await advanceJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 1,
    questionId: 'q-1',
    answer: '',
    validateAnswer: () => false,
    nextQuestion: null
  });
  assert.equal(result.code, 'ANSWER_SCHEMA_REJECTED');
  const unchanged = (await getJourney(store, 'wa:27820000000', 'journey-1')).journey;
  assert.equal(unchanged.version, 1);
  assert.equal(unchanged.status, 'ACTIVE');
  assert.deepEqual(unchanged.confirmedAnswers, []);
});

test('records validated answers with provenance and advances one question at a time', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  const nextQuestion = {
    questionId: 'q-2',
    text: 'Where are you based?',
    answerContract: { type: 'text', required: true }
  };
  const result = await advanceJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 1,
    questionId: 'q-1',
    answer: 'Store manager',
    validateAnswer: (value) => value === 'Store manager',
    nextQuestion
  }, 50);
  assert.equal(result.ok, true);
  assert.equal(result.journey.version, 2);
  assert.equal(result.journey.currentQuestion.questionId, 'q-2');
  assert.deepEqual(result.journey.confirmedAnswers, [{
    questionId: 'q-1',
    value: 'Store manager',
    confirmedAt: 50,
    journeyVersion: 1
  }]);
});

test('completes only after a valid answer when no next question remains', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  const result = await advanceJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 1,
    questionId: 'q-1',
    answer: 'Store manager',
    validateAnswer: () => true,
    nextQuestion: null
  });
  assert.equal(result.journey.status, 'COMPLETED');
  assert.equal(result.journey.currentQuestion, null);
});

test('does not silently discard a parked journey when another journey is created', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  await interruptJourney(store, { actorId: 'wa:27820000000', journeyId: 'journey-1', interruptingTaskId: 'task-2' });
  const second = await createJourney(store, newJourney({ journeyId: 'journey-2', taskId: 'task-2' }));
  assert.equal(second.ok, true);
  assert.equal((await getJourney(store, 'wa:27820000000', 'journey-1')).journey.status, 'PARKED');
  assert.equal((await getJourney(store, 'wa:27820000000', 'journey-2')).journey.status, 'ACTIVE');
});

test('cancels only the exact owned journey version', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  const stale = await cancelJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 9
  });
  assert.equal(stale.code, 'JOURNEY_VERSION_CONFLICT');
  const cancelled = await cancelJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 1
  });
  assert.equal(cancelled.journey.status, 'CANCELLED');
});

test('fails closed when persistence cannot complete a transition', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  store.compareAndSwap = async () => { throw new Error('D1 unavailable'); };
  const result = await interruptJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    interruptingTaskId: 'task-2'
  });
  assert.equal(result.code, 'JOURNEY_PERSISTENCE_FAILED');
  assert.equal(store.records.get('wa:27820000000:journey-1').status, 'ACTIVE');
});


test('adapter-owned journey data advances atomically with the exact answer version', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney({ data: { onboarding: { step: 'TARGET_ROLE', data: { name: 'Thabo' } } } }));
  const nextQuestion = {
    questionId: 'q-2',
    text: 'Where are you based?',
    answerContract: { type: 'text', required: true }
  };
  const advanced = await advanceJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 1,
    questionId: 'q-1',
    answer: 'Store Manager',
    validateAnswer: () => true,
    nextQuestion,
    nextData: { onboarding: { step: 'CONSTRAINT_LOCATION', data: { name: 'Thabo', targetRole: 'Store Manager' } } }
  });
  assert.equal(advanced.ok, true);
  assert.deepEqual(advanced.journey.data.onboarding.data, {
    name: 'Thabo', targetRole: 'Store Manager'
  });
  const parked = await interruptJourney(store, {
    actorId: 'wa:27820000000', journeyId: 'journey-1', interruptingTaskId: 'task-2'
  });
  assert.deepEqual(parked.journey.data, advanced.journey.data);
});


test('a repeated inbound event ID cannot apply the same answer to a later question', async () => {
  const store = memoryStore();
  await createJourney(store, newJourney());
  const first = await advanceJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 1,
    questionId: 'q-1',
    answer: 'Store manager',
    inboundEventId: 'provider:event-1',
    validateAnswer: () => true,
    nextQuestion: {
      questionId: 'q-2', text: 'Where are you based?',
      answerContract: { type: 'text', required: true }
    }
  });
  assert.equal(first.ok, true);
  const replay = await advanceJourney(store, {
    actorId: 'wa:27820000000',
    journeyId: 'journey-1',
    expectedVersion: 2,
    questionId: 'q-2',
    answer: 'Sandton',
    inboundEventId: 'provider:event-1',
    validateAnswer: () => true,
    nextQuestion: null
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.journey.currentQuestion.questionId, 'q-2');
  assert.equal(replay.journey.confirmedAnswers.length, 1);
  assert.equal(replay.journey.confirmedAnswers[0].value, 'Store manager');
});
