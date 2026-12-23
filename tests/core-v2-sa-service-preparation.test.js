import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaServicePreparationTaskAdapter } from '../src/core/adapters/saServicePreparationTaskAdapter.js';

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
