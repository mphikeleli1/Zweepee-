import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord } from '../src/core/projects/projectDomain.js';
import { buildProjectWorkQueue } from '../src/core/projects/projectWorkQueue.js';

const base = () => createProjectRecord({
  projectId: 'queue-project', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
  profileId: 'construction_project_practice', name: 'Project queue',
  objective: 'Coordinate delivery', now: 100
}).project;

test('project work queue derives overdue, due-soon, dependency and unassigned work without mutation', () => {
  const project = {
    ...base(),
    version: 7,
    workItems: [
      { workItemId: 'late', title: 'Overdue inspection', type: 'TASK', status: 'IN_PROGRESS',
        priority: 'HIGH', ownerActorId: 'worker-1', dueAt: 900, dependsOn: [] },
      { workItemId: 'soon', title: 'Upcoming report', type: 'DELIVERABLE', status: 'NOT_STARTED',
        priority: 'NORMAL', ownerActorId: 'worker-1', dueAt: 1050, dependsOn: [] },
      { workItemId: 'blocked', title: 'Dependent work', type: 'TASK', status: 'NOT_STARTED',
        priority: 'URGENT', ownerActorId: null, dueAt: null, dependsOn: ['late'] },
      { workItemId: 'done', title: 'Completed task', type: 'TASK', status: 'DONE',
        priority: 'LOW', ownerActorId: null, dueAt: 800, dependsOn: [] }
    ]
  };
  const queue = buildProjectWorkQueue(project, { now: 1000, dueSoonWindowMs: 100 });
  assert.equal(queue.ok, true);
  assert.deepEqual(queue.summary, {
    total: 4, open: 3, overdue: 1, dueSoon: 1, blocked: 1, unassigned: 1
  });
  assert.equal(queue.items[0].workItemId, 'late');
  assert.equal(queue.items[0].overdue, true);
  assert.deepEqual(queue.items.find((item) => item.workItemId === 'blocked').incompleteDependencyIds, ['late']);
  assert.equal(queue.ownerWorkload['worker-1'], 2);
  assert.equal(queue.ownerWorkload['owner-1'], undefined);
  assert.equal(project.workItems[0].status, 'IN_PROGRESS');
});

test('project work queue treats special actor identifiers as ordinary workload keys', () => {
  const project = {
    ...base(),
    workItems: [{
      workItemId: 'special-owner-task', title: 'Assigned work', type: 'TASK',
      status: 'IN_PROGRESS', ownerActorId: '__proto__', dueAt: null, dependsOn: []
    }]
  };
  const queue = buildProjectWorkQueue(project, { now: 100 });
  assert.equal(queue.ok, true);
  assert.equal(Object.hasOwn(queue.ownerWorkload, '__proto__'), true);
  assert.equal(queue.ownerWorkload['__proto__'], 1);
});

test('project work queue rejects invalid clock and malformed input', () => {
  assert.equal(buildProjectWorkQueue(base(), { now: -1 }).code, 'PROJECT_WORK_QUEUE_INPUT_INVALID');
  assert.equal(buildProjectWorkQueue(null, { now: 1 }).code, 'PROJECT_WORK_QUEUE_INPUT_INVALID');
});
