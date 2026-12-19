import test from 'node:test';
import assert from 'node:assert/strict';
import { createGuidedDisputeTaskAdapter } from '../src/core/adapters/guidedDisputeTaskAdapter.js';
import { resolveGuidedPublicServiceAnswerSchema } from '../src/core/adapters/guidedPublicServiceTaskAdapter.js';

function makeTaskStore(task) {
  let current = structuredClone(task);
  return {
    async get(actorId, taskId) {
      return actorId === current.actorId && taskId === current.taskId ? structuredClone(current) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (actorId !== current.actorId || taskId !== current.taskId ||
          version !== current.version || status !== current.status) return false;
      current = structuredClone(next);
      return true;
    },
    current: () => structuredClone(current)
  };
}

function makeJourneyStore() {
  const records = new Map();
  return {
    async insert(record) {
      const key = record.actorId + ':' + record.journeyId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, journeyId) {
      const record = records.get(actorId + ':' + journeyId);
      return record ? structuredClone(record) : null;
    },
    async compareAndSwap(actorId, journeyId, version, next) {
      const key = actorId + ':' + journeyId;
      const current = records.get(key);
      if (!current || current.version !== version) return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

function disputeTask(destination = null) {
  return {
    actorId: 'wa:+27000000000', taskId: 'dispute-task-1',
    intent: 'COMPLAINT_DISPUTE', capabilityId: 'trust.disputes',
    status: 'PLANNED', version: 1,
    entities: destination ? [{ type: 'destination', value: destination }] : []
  };
}

test('dispute adapter routes rental housing, workplace and subscription disputes to their specific guides', async () => {
  for (const [destination, expectedGuide] of [
    ['Rental Housing Tribunal', 'RENTAL_HOUSING'],
    ['CCMA', 'CCMA'],
    ['fibre cancellation', 'SUBSCRIPTIONS']
  ]) {
    const task = disputeTask(destination);
    const adapter = createGuidedDisputeTaskAdapter({
      taskStore: makeTaskStore(task), journeyStore: makeJourneyStore()
    });
    const result = await adapter.start({ actorId: task.actorId, task, now: 1000 });
    assert.equal(result.ok, true, destination);
    assert.equal(result.journey.data.guideId, expectedGuide, destination);
    assert.equal(result.task.status, 'WAITING_FOR_USER_INPUT');
    assert.ok(result.journey.currentQuestion.text.length > 10);
  }
});

test('general dispute uses a legal-support preparation guide, not legal advice', async () => {
  const task = disputeTask();
  const adapter = createGuidedDisputeTaskAdapter({
    taskStore: makeTaskStore(task), journeyStore: makeJourneyStore()
  });
  const result = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.journey.data.guideId, 'LEGAL');
  assert.match(result.journey.currentQuestion.text, /matter/);
  assert.equal(resolveGuidedPublicServiceAnswerSchema(result.journey).validate('A contract dispute'), true);
});

test('dispute adapter advances one question and prepares only after the complete guided checklist', async () => {
  const task = disputeTask('CCMA');
  const taskStore = makeTaskStore(task);
  const journeyStore = makeJourneyStore();
  const adapter = createGuidedDisputeTaskAdapter({ taskStore, journeyStore });
  const result = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(result.journey.currentQuestion.questionId, 'public-service-province');
  const first = await adapter.advance({
    actorId: task.actorId, journey: result.journey, answer: 'Gauteng',
    inboundEventId: 'GREEN_API:dispute-answer-1', now: 2000
  });
  assert.equal(first.ok, true);
  assert.equal(first.outcome, 'PUBLIC_SERVICE_INFORMATION_REQUIRED');
  assert.equal(first.journey.currentQuestion.questionId, 'public-service-role');
  assert.equal(taskStore.current().status, 'WAITING_FOR_USER_INPUT');
});

test('dispute adapter rejects other intents and cancelled tasks without creating journeys', async () => {
  const task = { ...disputeTask('CCMA'), status: 'CANCELLED', version: 2 };
  const taskStore = makeTaskStore(task);
  const journeyStore = makeJourneyStore();
  const adapter = createGuidedDisputeTaskAdapter({ taskStore, journeyStore });
  const cancelled = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.code, 'PUBLIC_SERVICE_TASK_NOT_STARTABLE');
  assert.equal(await journeyStore.get(task.actorId, 'guided-public-service-' + task.taskId), null);
  const wrong = await adapter.start({ actorId: task.actorId, task: { ...task, intent: 'SAFETY_SECURITY' }, now: 1000 });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.code, 'INVALID_DISPUTE_PREPARATION_TASK');
});
