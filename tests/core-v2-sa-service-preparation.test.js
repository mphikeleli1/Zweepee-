import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaServicePreparationTaskAdapter } from '../src/core/adapters/saServicePreparationTaskAdapter.js';
import { interruptJourney } from '../src/core/journeys/journeyManager.js';

function taskStore(initial) {
  let record = structuredClone(initial);
  return {
    async get(actorId, taskId) {
      return actorId === record.actorId && taskId === record.taskId ? structuredClone(record) : null;
    },
    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, next) {
      if (actorId !== record.actorId || taskId !== record.taskId ||
          record.version !== expectedVersion || record.status !== expectedStatus) return false;
      record = structuredClone(next);
      return true;
    },
    current() { return structuredClone(record); }
  };
}

function journeyStore() {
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
    },
    async listByActor(actorId) {
      return [...records.values()].filter((item) => item.actorId === actorId).map((item) => structuredClone(item));
    }
  };
}

test('duplicate government-service answer synchronises task from persisted journey question', async () => {
  const actorId = 'wa:27820000000';
  const taskId = 'task-gov-1';
  const tasks = taskStore({
    taskId, actorId, capabilityId: 'services.sa_administration',
    intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
    entities: [], pendingQuestion: null, confirmedInputs: []
  });
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({
    taskStore: tasks, journeyStore: journeys
  });
  const started = await adapter.start({ actorId, task: tasks.current(), now: 100 });
  assert.equal(started.ok, true);
  assert.equal(started.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');

  const first = await adapter.advance({
    actorId, journey: started.journey, answer: 'SASSA',
    inboundEventId: 'green-api:event-1', now: 200
  });
  assert.equal(first.ok, true);
  assert.equal(first.outcome, 'SA_SERVICE_INFORMATION_REQUIRED');
  const savedQuestion = first.journey.currentQuestion;

  const replay = await adapter.advance({
    actorId, journey: started.journey, answer: 'different duplicate answer',
    inboundEventId: 'green-api:event-1', now: 300
  });
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.deepEqual(replay.journey.currentQuestion, savedQuestion);
  assert.deepEqual(tasks.current().pendingQuestion, savedQuestion);
});

test('resumes a parked government journey only when no other actor journey is active', async () => {
  const actorId = 'wa:27820000000';
  const taskId = 'task-gov-resume';
  const tasks = taskStore({
    taskId, actorId, capabilityId: 'services.sa_administration',
    intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
    entities: [], pendingQuestion: null, confirmedInputs: []
  });
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
  const started = await adapter.start({ actorId, task: tasks.current(), now: 100 });
  assert.equal(started.ok, true);
  const parked = await interruptJourney(journeys, {
    actorId, journeyId: started.journey.journeyId, interruptingTaskId: 'task-interrupting'
  }, 200);
  assert.equal(parked.ok, true);
  const resumed = await adapter.start({ actorId, task: tasks.current(), now: 300 });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.outcome, 'SA_SERVICE_PREPARATION_RESUMED');
  assert.equal(resumed.journey.status, 'ACTIVE');
  assert.equal(resumed.journey.currentQuestion.questionId, started.journey.currentQuestion.questionId);
});

test('does not resume a parked government journey while another journey is active', async () => {
  const actorId = 'wa:27820000000';
  const taskId = 'task-gov-blocked';
  const tasks = taskStore({
    taskId, actorId, capabilityId: 'services.sa_administration',
    intent: 'GOV_APPLICATION', status: 'PLANNED', version: 1,
    entities: [], pendingQuestion: null, confirmedInputs: []
  });
  const journeys = journeyStore();
  const adapter = createSaServicePreparationTaskAdapter({ taskStore: tasks, journeyStore: journeys });
  const started = await adapter.start({ actorId, task: tasks.current(), now: 100 });
  assert.equal(started.ok, true);
  await interruptJourney(journeys, {
    actorId, journeyId: started.journey.journeyId, interruptingTaskId: 'task-interrupting'
  }, 200);
  await journeys.insert({
    ...started.journey,
    journeyId: 'another-active-journey',
    taskId: 'another-task',
    status: 'ACTIVE',
    version: 1,
    createdAt: 250,
    updatedAt: 250
  });
  const blocked = await adapter.start({ actorId, task: tasks.current(), now: 300 });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.code, 'SA_SERVICE_ANOTHER_JOURNEY_ACTIVE');
});
