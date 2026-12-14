import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeOrchestrationPlans } from '../src/intentLayer.js';

const task = (id, intent, evidence, status = 'PENDING') => ({
  id, intent, evidence, summary: evidence, destination: 'Guided destination',
  missing: [], route: { dispatch: 'TEST' }, status
});

test('a new multi-task request creates a fresh plan when no open plan exists', () => {
  const incoming = { version: 1, status: 'AWAITING_TASK_SELECTION', tasks: [
    task(1, 'JOB_SEEKING', 'Find a drone pilot job'),
    task(2, 'FOOD_GROCERY_ORDER', 'Order KFC')
  ] };
  const result = mergeOrchestrationPlans(null, incoming, 1234);
  assert.equal(result.ok, true);
  assert.equal(result.replaced, true);
  assert.equal(result.plan.createdAt, 1234);
  assert.equal(result.plan.tasks.length, 2);
});

test('new tasks append without replacing the active task or duplicating existing work', () => {
  const existing = {
    version: 1, status: 'IN_PROGRESS', activeTaskId: 4,
    tasks: [task(4, 'JOB_SEEKING', 'Find a job', 'ACTIVE')]
  };
  const incoming = { tasks: [
    task(1, 'JOB_SEEKING', 'Find a job'),
    task(2, 'FOOD_GROCERY_ORDER', 'Order KFC'),
    task(3, 'TRADES_QUOTE', 'Prepare a plumbing quote')
  ] };
  const result = mergeOrchestrationPlans(existing, incoming, 2000);
  assert.equal(result.ok, true);
  assert.equal(result.added, 2);
  assert.equal(result.plan.activeTaskId, 4);
  assert.equal(result.plan.tasks.length, 3);
  assert.equal(result.plan.tasks[1].id, 5);
  assert.equal(result.plan.tasks[2].id, 6);
  assert.equal(result.plan.tasks[1].status, 'PENDING');
});

test('task-list capacity failure preserves all existing tasks and reports overflow', () => {
  const existing = {
    version: 1, status: 'AWAITING_TASK_SELECTION',
    tasks: Array.from({ length: 11 }, (_, i) => task(i + 1, 'OTHER', 'Existing task ' + i))
  };
  const incoming = { tasks: [
    task(1, 'JOB_SEEKING', 'Find a drone pilot job'),
    task(2, 'FOOD_GROCERY_ORDER', 'Order KFC')
  ] };
  const result = mergeOrchestrationPlans(existing, incoming, 3000);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'CAPACITY');
  assert.equal(result.plan, existing);
  assert.equal(existing.tasks.length, 11);
});

test('completed task lists are replaced by a new multi-task plan', () => {
  const existing = {
    version: 1, status: 'COMPLETED',
    tasks: [task(1, 'JOB_SEEKING', 'Old job search', 'USER_CONFIRMED_COMPLETE')]
  };
  const incoming = { tasks: [
    task(1, 'FOOD_GROCERY_ORDER', 'Order KFC'),
    task(2, 'TRADES_QUOTE', 'Prepare quote')
  ] };
  const result = mergeOrchestrationPlans(existing, incoming, 4000);
  assert.equal(result.ok, true);
  assert.equal(result.replaced, true);
  assert.equal(result.plan.tasks[0].summary, 'Order KFC');
});
