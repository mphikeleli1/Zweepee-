import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreIngress } from '../src/core/ingress.js';
import { createInMemoryTaskRepository } from '../src/testing/inMemoryTaskRepository.js';
import { createTask, transitionTask } from '../src/core/taskLifecycle.js';

const interpretation = (overrides = {}) => ({
  intent: 'EMPLOYMENT_SEARCH',
  entities: [{ type: 'ROLE', value: 'drone specialist pilot', evidence: 'drone specialist pilot' }],
  missing: ['LOCATION'],
  confidence: 'HIGH',
  clarification: 'Which city or province should I search?',
  ...overrides
});

test('free-form input enters the interpreter once and persists one Core task', async () => {
  let calls = 0;
  const repo = createInMemoryTaskRepository();
  const ingress = createCoreIngress({
    interpret: async () => { calls += 1; return interpretation(); },
    taskRepository: repo, idFactory: () => 'task-1', clock: () => 1000
  });
  const result = await ingress.handleFreeformMessage({
    actorId: 'actor-1', message: 'Find me a drone specialist pilot job', inboundEventId: 'event-1'
  });
  assert.equal(calls, 1);
  assert.equal(result.ok, true);
  assert.equal(result.disposition, 'CLARIFY');
  assert.equal(result.task.status, 'NEEDS_CLARIFICATION');
  assert.equal(await repo.count(), 1);
});

test('low confidence interpretation creates no task and has no side effects', async () => {
  const repo = createInMemoryTaskRepository();
  const ingress = createCoreIngress({
    interpret: async () => interpretation({ confidence: 'LOW' }),
    taskRepository: repo, idFactory: () => 'task-1', clock: () => 1000
  });
  const result = await ingress.handleFreeformMessage({
    actorId: 'actor-1', message: '???', inboundEventId: 'event-2'
  });
  assert.equal(result.disposition, 'CLARIFY');
  assert.equal(await repo.count(), 0);
});

test('invalid model output creates no task', async () => {
  const repo = createInMemoryTaskRepository();
  const ingress = createCoreIngress({
    interpret: async () => ({ intent: 'X', entities: 'not-an-array', missing: [], confidence: 'HIGH' }),
    taskRepository: repo, idFactory: () => 'task-1', clock: () => 1000
  });
  const result = await ingress.handleFreeformMessage({
    actorId: 'actor-1', message: 'Do something', inboundEventId: 'event-3'
  });
  assert.equal(result.disposition, 'CLARIFY');
  assert.equal(await repo.count(), 0);
});

test('task repository never returns another actor task', async () => {
  const repo = createInMemoryTaskRepository();
  await repo.create({ taskId: 'task-1', actorId: 'actor-1', status: 'READY' });
  assert.equal(await repo.get('actor-2', 'task-1'), null);
  assert.equal((await repo.get('actor-1', 'task-1')).actorId, 'actor-1');
});

test('task transitions reject actor changes and protected-field patching', () => {
  const created = createTask({
    taskId: 'task-2', actorId: 'actor-1', intent: 'EMPLOYMENT_SEARCH',
    interpretation: interpretation(), now: 1000
  });
  assert.equal(created.ok, true);
  assert.equal(transitionTask(created.task, {
    actorId: 'actor-2', expectedVersion: 1, nextStatus: 'CANCELLED', now: 1001
  }).code, 'TASK_NOT_FOUND');
  assert.equal(transitionTask(created.task, {
    actorId: 'actor-1', expectedVersion: 1, nextStatus: 'CANCELLED',
    patch: { actorId: 'actor-2' }, now: 1001
  }).code, 'TASK_PATCH_NOT_ALLOWED');
});

test('completion requires verified evidence and a valid state transition', () => {
  const created = createTask({
    taskId: 'task-3', actorId: 'actor-1', intent: 'EMPLOYMENT_SEARCH',
    interpretation: interpretation({ missing: [], clarification: null }), now: 1000
  });
  const ready = transitionTask(created.task, {
    actorId: 'actor-1', expectedVersion: 1, nextStatus: 'PREPARED', now: 1001
  });
  const awaiting = transitionTask(ready.task, {
    actorId: 'actor-1', expectedVersion: 2, nextStatus: 'AWAITING_APPROVAL', now: 1002
  });
  const executing = transitionTask(awaiting.task, {
    actorId: 'actor-1', expectedVersion: 3, nextStatus: 'EXECUTING', now: 1003
  });
  assert.equal(transitionTask(executing.task, {
    actorId: 'actor-1', expectedVersion: 4, nextStatus: 'COMPLETED', now: 1004
  }).code, 'VERIFIED_COMPLETION_EVIDENCE_REQUIRED');
  assert.equal(transitionTask(executing.task, {
    actorId: 'actor-1', expectedVersion: 4, nextStatus: 'COMPLETED',
    patch: { completionEvidence: { verified: true } }, now: 1004
  }).ok, true);
});
