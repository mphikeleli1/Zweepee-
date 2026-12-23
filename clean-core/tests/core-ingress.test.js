import test from 'node:test';
import assert from 'node:assert/strict';
import { createCoreIngress } from '../src/core/ingress.js';
import { createInMemoryTaskRepository } from '../src/testing/inMemoryTaskRepository.js';

const interpretation = (overrides = {}) => ({
  intent: 'EMPLOYMENT_SEARCH',
  entities: [{ type: 'ROLE', value: 'drone specialist pilot', evidence: 'drone specialist pilot' }],
  missing: ['LOCATION'],
  confidence: 'HIGH',
  clarification: 'Which city or province should I search? ',
  ...overrides
});

test('free-form input enters the interpreter once and persists one Core task', async () => {
  let calls = 0;
  const repo = createInMemoryTaskRepository();
  const ingress = createCoreIngress({
    interpret: async () => { calls += 1; return interpretation(); },
    taskRepository: repo,
    idFactory: () => 'task-1',
    clock: () => 1000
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
    taskRepository: repo,
    idFactory: () => 'task-1',
    clock: () => 1000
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
    taskRepository: repo,
    idFactory: () => 'task-1',
    clock: () => 1000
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
