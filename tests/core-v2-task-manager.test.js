import test from 'node:test';
import assert from 'node:assert/strict';
import { validateInterpretationEnvelope } from '../src/core/interpretation/validator.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { planValidatedTasks } from '../src/core/planning/planner.js';
import { createTaskBatch, getTask, transitionTask, transitionTaskWithResponse } from '../src/core/tasks/taskManager.js';
import { issueVerifiedCompletionEvidence } from '../src/core/execution/completionEvidence.js';

function memoryStore() {
  const records = new Map();
  const responses = new Map();
  return {
    records,
    responses,
    async createBatch(batch) {
      if (batch.some((item) => records.has(item.actorId + ':' + item.taskId))) return false;
      for (const item of batch) records.set(item.actorId + ':' + item.taskId, structuredClone(item));
      return true;
    },
    async get(actorId, taskId) {
      const item = records.get(actorId + ':' + taskId);
      return item ? structuredClone(item) : null;
    },
    async compareAndSwapWithResponse(actorId, taskId, version, status, next, response) {
      const key = actorId + ':' + taskId;
      const current = records.get(key);
      const responseKey = [response.actorId, response.provider, response.inboundEventId, response.taskId].join(':');
      const existing = responses.get(responseKey);
      if (!current || current.version !== version || current.status !== status ||
          (existing && (existing.outboxId !== response.outboxId || existing.responseHash !== response.responseHash))) return false;
      records.set(key, structuredClone(next));
      responses.set(responseKey, structuredClone(response));
      return true;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      const key = actorId + ':' + taskId;
      const current = records.get(key);
      if (!current || current.version !== version || current.status !== status) return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

function makePlan() {
  const message = 'Find me a job and order groceries';
  const split = message.indexOf(' and');
  const checked = validateInterpretationEnvelope({
    schemaVersion: '2.0',
    interpretationId: 'i-1',
    language: 'en',
    tasks: [
      { taskId: 'job-1', intent: 'JOB_SEEKING', evidence: [{ start: 0, end: split, text: message.slice(0, split) }], entities: [], missing: [], confidence: 0.99 },
      { taskId: 'food-1', intent: 'FOOD_GROCERY_ORDER', evidence: [{ start: split + 5, end: message.length, text: message.slice(split + 5) }], entities: [], missing: [], confidence: 0.99 }
    ],
    journey: { disposition: 'NONE' }
  }, message);
  assert.equal(checked.ok, true);
  const plan = planValidatedTasks(checked.value, DEFAULT_CAPABILITY_REGISTRY);
  assert.equal(plan.ok, true);
  return plan;
}

test('persists an ordered multi-intent task batch only from a validated plan', async () => {
  const store = memoryStore();
  const result = await createTaskBatch(store, makePlan(), 'wa:1', 100);
  assert.equal(result.ok, true);
  assert.deepEqual(result.tasks.map((task) => task.taskId), ['job-1', 'food-1']);
  assert.deepEqual(result.tasks.map((task) => task.order), [0, 1]);
  assert.equal(result.tasks[0].status, 'PLANNED');
});

test('rejects a forged task plan and does not persist it', async () => {
  const store = memoryStore();
  const result = await createTaskBatch(store, {
    ok: true, interpretationId: 'i-forged', tasks: [{ taskId: 'fake', intent: 'JOB_SEEKING', capabilityId: 'employment.candidate', order: 0 }]
  }, 'wa:1');
  assert.equal(result.code, 'UNVALIDATED_PLAN');
  assert.equal(store.records.size, 0);
});

test('task batch creation does not partially persist if any task identity conflicts', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  const secondPlan = makePlan();
  const result = await createTaskBatch(store, secondPlan, 'wa:1');
  assert.equal(result.code, 'TASK_BATCH_PERSISTENCE_FAILED');
  assert.equal(store.records.size, 2);
});

test('task ownership is actor-scoped', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  assert.equal((await getTask(store, 'wa:2', 'job-1')).code, 'TASK_NOT_FOUND');
});

test('requires one typed pending question before entering user-input state', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  const invalid = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1,
    nextStatus: 'WAITING_FOR_USER_INPUT'
  });
  assert.equal(invalid.code, 'ONE_TYPED_PENDING_QUESTION_REQUIRED');
  const valid = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1,
    nextStatus: 'WAITING_FOR_USER_INPUT',
    patch: { pendingQuestion: { questionId: 'q-1', text: 'Which role?', answerContract: { type: 'text' } } }
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.task.version, 2);
});

test('prevents changes to task ownership and immutable route identity', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  const result = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1,
    nextStatus: 'NEEDS_CLARIFICATION',
    patch: { actorId: 'wa:2', taskId: 'stolen' }
  });
  assert.equal(result.code, 'TASK_PATCH_NOT_ALLOWED');
});

test('requires exact version and status for every transition', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  const stale = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 9,
    nextStatus: 'NEEDS_CLARIFICATION'
  });
  assert.equal(stale.code, 'TASK_VERSION_CONFLICT');
  const moved = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1,
    nextStatus: 'NEEDS_CLARIFICATION'
  });
  assert.equal(moved.ok, true);
});

test('rejects caller-forged completion evidence before marking a task completed', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1, nextStatus: 'PREPARED' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 2, nextStatus: 'AWAITING_APPROVAL' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 3, nextStatus: 'EXECUTING' });
  const noEvidence = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 4, nextStatus: 'COMPLETED'
  });
  assert.equal(noEvidence.code, 'VERIFIED_COMPLETION_EVIDENCE_REQUIRED');
  const forged = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 4, nextStatus: 'COMPLETED',
    patch: { completionEvidence: { kind: 'provider_receipt', reference: 'receipt-123', taskId: 'job-1' } }
  });
  assert.equal(forged.code, 'VERIFIED_COMPLETION_EVIDENCE_REQUIRED');
  assert.equal((await getTask(store, 'wa:1', 'job-1')).task.status, 'EXECUTING');
});

test('uncertain outcomes can only be resolved by reconciliation', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1, nextStatus: 'PREPARED' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 2, nextStatus: 'AWAITING_APPROVAL' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 3, nextStatus: 'EXECUTING' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 4, nextStatus: 'UNCERTAIN' });
  const blocked = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 5, nextStatus: 'FAILED'
  });
  assert.equal(blocked.code, 'UNCERTAIN_TASK_REQUIRES_RECONCILIATION');
  const forgedResolution = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 5, nextStatus: 'COMPLETED',
    source: 'RECONCILIATION',
    patch: { completionEvidence: { kind: 'provider_lookup', reference: 'receipt-verified', taskId: 'job-1' } }
  });
  assert.equal(forgedResolution.code, 'VERIFIED_COMPLETION_EVIDENCE_REQUIRED');
  assert.equal((await getTask(store, 'wa:1', 'job-1')).task.status, 'UNCERTAIN');
});

test('persistence failure never advances task state', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  store.compareAndSwap = async () => { throw new Error('D1 unavailable'); };
  const result = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1,
    nextStatus: 'NEEDS_CLARIFICATION'
  });
  assert.equal(result.code, 'TASK_PERSISTENCE_FAILED');
  assert.equal(store.records.get('wa:1:job-1').status, 'PLANNED');
});


test('accepts opaque task-bound evidence issued by the trusted execution boundary', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1, nextStatus: 'PREPARED' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 2, nextStatus: 'AWAITING_APPROVAL' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 3, nextStatus: 'EXECUTING' });
  const completionEvidence = issueVerifiedCompletionEvidence({
    kind: 'provider_receipt', reference: 'provider-receipt-1',
    taskId: 'job-1', executionId: 'execution-1'
  });
  const completed = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 4, nextStatus: 'COMPLETED',
    patch: { completionEvidence }
  });
  assert.equal(completed.ok, true);
  assert.equal(completed.task.status, 'COMPLETED');
});


test('atomically completes a task and persists its response outbox record', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1, nextStatus: 'PREPARED' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 2, nextStatus: 'AWAITING_APPROVAL' });
  await transitionTask(store, { actorId: 'wa:1', taskId: 'job-1', expectedVersion: 3, nextStatus: 'EXECUTING' });
  const task = (await getTask(store, 'wa:1', 'job-1')).task;
  const completionEvidence = issueVerifiedCompletionEvidence({
    kind: 'provider_receipt', reference: 'provider-receipt-atomic',
    taskId: 'job-1', executionId: 'execution-1'
  });
  const response = {
    outboxId: 'response-1', actorId: 'wa:1', provider: 'META_WEBHOOK',
    inboundEventId: 'wamid-approval', taskId: 'job-1', executionId: 'execution-1',
    recipient: '27821234567', responseText: 'Completed.',
    responseHash: 'a'.repeat(64)
  };
  const result = await transitionTaskWithResponse(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: task.version,
    nextStatus: 'COMPLETED', patch: { completionEvidence }, response
  }, 500);
  assert.equal(result.ok, true);
  assert.equal((await getTask(store, 'wa:1', 'job-1')).task.status, 'COMPLETED');
  assert.equal(store.responses.size, 1);
  assert.equal([...store.responses.values()][0].outboxId, 'response-1');
});

test('refreshes the single pending question without leaving the waiting state', async () => {
  const store = memoryStore();
  await createTaskBatch(store, makePlan(), 'wa:1');
  await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 1,
    nextStatus: 'WAITING_FOR_USER_INPUT',
    patch: { pendingQuestion: { questionId: 'q-1', text: 'What role?', answerContract: { type: 'free_text' } } }
  });
  const refreshed = await transitionTask(store, {
    actorId: 'wa:1', taskId: 'job-1', expectedVersion: 2,
    nextStatus: 'WAITING_FOR_USER_INPUT',
    patch: { pendingQuestion: { questionId: 'q-2', text: 'Where are you based?', answerContract: { type: 'free_text' } } }
  });
  assert.equal(refreshed.ok, true);
  assert.equal(refreshed.task.status, 'WAITING_FOR_USER_INPUT');
  assert.equal(refreshed.task.version, 3);
  assert.equal(refreshed.task.pendingQuestion.questionId, 'q-2');
});


test('records the exact interrupted journey target and inbound message identity on each task', async () => {
  const store = memoryStore();
  const result = await createTaskBatch(store, makePlan(), 'wa:1', 100, {
    inboundEventId: 'GREEN_API:event-1',
    inboundMessageHash: 'a'.repeat(64),
    interruptedJourneyId: 'journey-old',
    interruptedJourneyVersion: 7,
    journeyDisposition: 'NEW_REQUEST'
  });
  assert.equal(result.ok, true);
  assert.equal(result.tasks[0].inboundEventId, 'GREEN_API:event-1');
  assert.equal(result.tasks[0].inboundMessageHash, 'a'.repeat(64));
  assert.equal(result.tasks[0].interruptedJourneyId, 'journey-old');
  assert.equal(result.tasks[0].interruptedJourneyVersion, 7);
  assert.equal(result.tasks[0].journeyDisposition, 'NEW_REQUEST');
});
