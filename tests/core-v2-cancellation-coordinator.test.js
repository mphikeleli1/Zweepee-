import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelCoreTask } from '../src/core/orchestration/cancellationCoordinator.js';
import { createJourney, getJourney } from '../src/core/journeys/journeyManager.js';

function stores(taskStatus = 'WAITING_FOR_USER_INPUT') {
  const taskRecords = new Map();
  const journeyRecords = new Map();
  const taskStore = {
    async get(actorId, taskId) {
      const value = taskRecords.get(actorId + ':' + taskId);
      return value ? structuredClone(value) : null;
    },
    async listByActor(actorId) {
      return [...taskRecords.values()].filter((item) => item.actorId === actorId).map((item) => structuredClone(item));
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      const key = actorId + ':' + taskId;
      const current = taskRecords.get(key);
      if (!current || current.version !== version || current.status !== status) return false;
      taskRecords.set(key, structuredClone(next));
      return true;
    }
  };
  const journeyStore = {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (journeyRecords.has(key)) return false;
      journeyRecords.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, journeyId) {
      const value = journeyRecords.get(actorId + ':' + journeyId);
      return value ? structuredClone(value) : null;
    },
    async listByActor(actorId) {
      return [...journeyRecords.values()].filter((item) => item.actorId === actorId).map((item) => structuredClone(item));
    },
    async compareAndSwap(actorId, journeyId, version, next) {
      const key = actorId + ':' + journeyId;
      const current = journeyRecords.get(key);
      if (!current || current.version !== version) return false;
      journeyRecords.set(key, structuredClone(next));
      return true;
    }
  };
  taskRecords.set('actor-1:task-1', {
    taskId: 'task-1', actorId: 'actor-1', capabilityId: 'employment.candidate',
    intent: 'JOB_SEEKING', status: taskStatus, version: 1, updatedAt: 1
  });
  return { taskStore, journeyStore, taskRecords, journeyRecords };
}

async function addJourney(journeyStore, overrides = {}) {
  return createJourney(journeyStore, {
    actorId: 'actor-1',
    journeyId: 'journey-1',
    taskId: 'task-1',
    capability: 'employment.candidate',
    currentQuestion: {
      questionId: 'q-1',
      text: 'Which role are you looking for?',
      answerContract: { type: 'text' }
    },
    ...overrides
  }, 10);
}

test('cancels the actor-owned task and its linked active journey', async () => {
  const state = stores();
  await addJourney(state.journeyStore);
  const result = await cancelCoreTask({
    actorId: 'actor-1', taskId: 'task-1',
    taskStore: state.taskStore, journeyStore: state.journeyStore, now: 20
  });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'CANCELLED');
  assert.equal(result.journeyCancelled, true);
  assert.equal((await getJourney(state.journeyStore, 'actor-1', 'journey-1')).journey.status, 'CANCELLED');
});

test('cancellation is actor-scoped', async () => {
  const state = stores();
  await addJourney(state.journeyStore);
  const result = await cancelCoreTask({
    actorId: 'actor-2', taskId: 'task-1',
    taskStore: state.taskStore, journeyStore: state.journeyStore
  });
  assert.equal(result.code, 'TASK_NOT_FOUND');
  assert.equal((await getJourney(state.journeyStore, 'actor-1', 'journey-1')).journey.status, 'ACTIVE');
});

for (const status of ['EXECUTING', 'UNCERTAIN']) {
  test('does not claim cancellation for externally active ' + status + ' work', async () => {
    const state = stores(status);
    await addJourney(state.journeyStore);
    const result = await cancelCoreTask({
      actorId: 'actor-1', taskId: 'task-1',
      taskStore: state.taskStore, journeyStore: state.journeyStore
    });
    assert.equal(result.code, 'TASK_EXTERNAL_OUTCOME_REQUIRES_RECONCILIATION');
    assert.equal((await getJourney(state.journeyStore, 'actor-1', 'journey-1')).journey.status, 'ACTIVE');
  });
}

test('retries safely when the journey was cancelled but the task write failed', async () => {
  const state = stores();
  await addJourney(state.journeyStore);
  const compareAndSwap = state.taskStore.compareAndSwap;
  state.taskStore.compareAndSwap = async () => false;
  const first = await cancelCoreTask({
    actorId: 'actor-1', taskId: 'task-1',
    taskStore: state.taskStore, journeyStore: state.journeyStore
  });
  assert.equal(first.code, 'TASK_CANCELLATION_TASK_PENDING');
  assert.equal(first.journeyCancelled, true);
  assert.equal((await getJourney(state.journeyStore, 'actor-1', 'journey-1')).journey.status, 'CANCELLED');
  state.taskStore.compareAndSwap = compareAndSwap;
  const retry = await cancelCoreTask({
    actorId: 'actor-1', taskId: 'task-1',
    taskStore: state.taskStore, journeyStore: state.journeyStore
  });
  assert.equal(retry.ok, true);
  assert.equal(retry.task.status, 'CANCELLED');
  assert.equal(retry.journeyCancelled, true);
});

test('rejects ambiguous multiple journeys linked to one task', async () => {
  const state = stores();
  await addJourney(state.journeyStore);
  await addJourney(state.journeyStore, { journeyId: 'journey-2' });
  const result = await cancelCoreTask({
    actorId: 'actor-1', taskId: 'task-1',
    taskStore: state.taskStore, journeyStore: state.journeyStore
  });
  assert.equal(result.code, 'TASK_JOURNEY_LINK_AMBIGUOUS');
  assert.equal((await getJourney(state.journeyStore, 'actor-1', 'journey-1')).journey.status, 'ACTIVE');
});

test('reconciles an already-cancelled task with its still-active journey', async () => {
  const state = stores('CANCELLED');
  await addJourney(state.journeyStore);
  const result = await cancelCoreTask({
    actorId: 'actor-1', taskId: 'task-1',
    taskStore: state.taskStore, journeyStore: state.journeyStore
  });
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'CANCELLED');
  assert.equal(result.journeyCancelled, true);
});
