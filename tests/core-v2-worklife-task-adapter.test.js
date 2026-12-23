import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkLifeTaskAdapter } from '../src/core/adapters/workLifeTaskAdapter.js';

function makeStores(initialTask) {
  let task = structuredClone(initialTask);
  const journeys = new Map();
  const taskStore = {
    async get(actorId, taskId) {
      return actorId === task.actorId && taskId === task.taskId ? structuredClone(task) : null;
    },
    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, next) {
      if (actorId !== task.actorId || taskId !== task.taskId ||
          task.version !== expectedVersion || task.status !== expectedStatus) return false;
      task = structuredClone(next);
      return true;
    },
    current() { return structuredClone(task); }
  };
  const journeyStore = {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (journeys.has(key)) return false;
      journeys.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, journeyId) {
      const value = journeys.get(actorId + ':' + journeyId);
      return value ? structuredClone(value) : null;
    },
    async compareAndSwap(actorId, journeyId, expectedVersion, next) {
      const key = actorId + ':' + journeyId;
      const current = journeys.get(key);
      if (!current || current.version !== expectedVersion) return false;
      journeys.set(key, structuredClone(next));
      return true;
    },
    async listByActor(actorId) {
      return [...journeys.values()].filter((item) => item.actorId === actorId).map((item) => structuredClone(item));
    }
  };
  return { taskStore, journeyStore, currentTask: () => structuredClone(task) };
}

function plannedTask(overrides = {}) {
  return {
    taskId: 'worklife-task-1',
    actorId: 'actor:one',
    capabilityId: 'employment.worklife',
    intent: 'EMPLOYMENT_RECORD_REQUEST',
    status: 'PLANNED',
    version: 1,
    entities: [],
    pendingQuestion: null,
    confirmedInputs: [],
    preparedActionRef: null,
    ...overrides
  };
}

test('WorkLife starts one Core journey and asks only for missing information', async () => {
  const stores = makeStores(plannedTask());
  const adapter = createWorkLifeTaskAdapter(stores);
  const result = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'WORKLIFE_INFORMATION_REQUIRED');
  assert.equal(result.journey.capability, 'employment.worklife');
  assert.equal(result.journey.currentQuestion.questionId, 'worklife:employment_record_request:employer');
  assert.equal(stores.currentTask().status, 'WAITING_FOR_USER_INPUT');
});

test('WorkLife collects required details and prepares a task without submitting anything', async () => {
  const stores = makeStores(plannedTask());
  const adapter = createWorkLifeTaskAdapter(stores);
  const started = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  const employer = await adapter.advance({
    actorId: 'actor:one', journey: started.journey, answer: 'Example Manufacturing',
    inboundEventId: 'message-1', now: 200
  });
  assert.equal(employer.ok, true);
  assert.equal(employer.journey.currentQuestion.questionId, 'worklife:employment_record_request:record_needed');
  const prepared = await adapter.advance({
    actorId: 'actor:one', journey: employer.journey, answer: 'My service certificate',
    inboundEventId: 'message-2', now: 300
  });
  assert.equal(prepared.ok, true);
  assert.equal(prepared.outcome, 'WORKLIFE_REQUEST_PREPARED');
  assert.equal(prepared.task.status, 'PREPARED');
  assert.equal(prepared.task.preparedActionRef.kind, 'WORKLIFE_PREPARATION');
  assert.deepEqual(prepared.task.preparedActionRef.answers, {
    employer: 'Example Manufacturing',
    record_needed: 'My service certificate'
  });
  assert.equal(prepared.task.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(prepared.task.preparedActionRef.integrationState, 'NOT_ASSESSED');
});

test('WorkLife refuses cross-actor task starts', async () => {
  const stores = makeStores(plannedTask());
  const adapter = createWorkLifeTaskAdapter(stores);
  const result = await adapter.start({ actorId: 'actor:other', task: stores.currentTask() });
  assert.deepEqual(result, { ok: false, code: 'INVALID_WORKLIFE_TASK' });
});

test('WorkLife replay adopts the persisted journey and does not create a duplicate', async () => {
  const stores = makeStores(plannedTask());
  const adapter = createWorkLifeTaskAdapter(stores);
  const first = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  const replay = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 200 });
  assert.equal(first.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.journey.journeyId, first.journey.journeyId);
  assert.equal(replay.task.version, stores.currentTask().version);
});

test('WorkLife adapter rejects unsupported intents even inside its capability', async () => {
  const stores = makeStores(plannedTask({ intent: 'JOB_SEEKING' }));
  const adapter = createWorkLifeTaskAdapter(stores);
  const result = await adapter.start({ actorId: 'actor:one', task: stores.currentTask() });
  assert.deepEqual(result, { ok: false, code: 'INVALID_WORKLIFE_TASK' });
});

import { interruptJourney } from '../src/core/journeys/journeyManager.js';

test('WorkLife safely resumes its own parked journey when no other journey is active', async () => {
  const stores = makeStores(plannedTask());
  const adapter = createWorkLifeTaskAdapter(stores);
  const started = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 100 });
  const parked = await interruptJourney(stores.journeyStore, {
    actorId: 'actor:one', journeyId: started.journey.journeyId,
    interruptingTaskId: 'temporary-interrupting-task'
  }, 200);
  assert.equal(parked.ok, true);
  const resumed = await adapter.start({ actorId: 'actor:one', task: stores.currentTask(), now: 300 });
  assert.equal(resumed.ok, true);
  assert.equal(resumed.outcome, 'WORKLIFE_INTAKE_RESUMED');
  assert.equal(resumed.journey.status, 'ACTIVE');
  assert.equal(resumed.journey.journeyId, started.journey.journeyId);
});
