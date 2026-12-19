import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectManagementReadAdapter } from '../src/core/adapters/projectManagementReadAdapter.js';

function fixture({ intent = 'PROJECT_MANAGEMENT', operation = 'work queue', projectId = 'project_123' } = {}) {
  const task = {
    schemaVersion: 1, taskId: 'task_123', actorId: 'actor_123',
    intent, capabilityId: 'work.project-management', status: 'PLANNED', version: 1,
    entities: [
      { type: 'operation', value: operation },
      { type: 'project_id', value: projectId }
    ], preparedActionRef: null, updatedAt: 100
  };
  const calls = [];
  const store = {
    async get(actorId, taskId) {
      return actorId === task.actorId && taskId === task.taskId ? structuredClone(task) : null;
    },
    async compareAndSwap(actorId, taskId, expectedVersion, expectedStatus, next) {
      if (actorId !== task.actorId || taskId !== task.taskId ||
          task.version !== expectedVersion || task.status !== expectedStatus) return false;
      Object.assign(task, structuredClone(next));
      return true;
    }
  };
  const service = {
    async readWorkQueue(input) { calls.push(['queue', input]); return { ok: true, project: { projectId }, queue: { items: [] } }; },
    async readScheduleCalendar(input) { calls.push(['calendar', input]); return { ok: true, project: { projectId }, calendar: { entries: [] } }; },
    async readProjectReminderDeliveryStatus(input) { calls.push(['reminders', input]); return { ok: true, project: { projectId }, status: { delivered: 2 } }; }
  };
  return { task, calls, adapter: createProjectManagementReadAdapter({ taskStore: store, projectService: service }) };
}

test('project read adapter prepares an owner-authorised work queue and persists a read-only result', async () => {
  const { task, calls, adapter } = fixture();
  const result = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'PROJECT_READ_VIEW_PREPARED');
  assert.equal(result.view.operation, 'WORK_QUEUE');
  assert.equal(result.view.readOnly, true);
  assert.equal(result.view.externalActionsPerformed, false);
  assert.deepEqual(calls, [['queue', { actorId: 'actor_123', projectId: 'project_123' }]]);
  assert.equal(task.status, 'PREPARED');
});

test('project read adapter bounds calendar to Johannesburg time and a finite window', async () => {
  const { task, calls, adapter } = fixture({ operation: 'schedule calendar' });
  const result = await adapter.start({ actorId: task.actorId, task, now: 100 * 24 * 60 * 60 * 1000 });
  assert.equal(result.ok, true);
  assert.equal(calls[0][0], 'calendar');
  assert.equal(calls[0][1].timeZone, 'Africa/Johannesburg');
  assert.equal(calls[0][1].windowEndAt - calls[0][1].windowStartAt, 120 * 24 * 60 * 60 * 1000);
});

test('reminder status intent uses the read-only reminder service', async () => {
  const { task, calls, adapter } = fixture({ intent: 'PROJECT_REMINDER_STATUS', operation: 'ignored' });
  const result = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  assert.equal(result.ok, true);
  assert.equal(result.view.operation, 'REMINDER_STATUS');
  assert.deepEqual(calls, [['reminders', { actorId: 'actor_123', projectId: 'project_123' }]]);
});

test('project read adapter fails closed for missing IDs, write operations and service errors', async () => {
  const missing = fixture({ projectId: '' });
  const missingResult = await missing.adapter.start({ actorId: missing.task.actorId, task: missing.task, now: 1000 });
  assert.equal(missingResult.code, 'PROJECT_ID_REQUIRED');
  assert.equal(missing.task.status, 'PLANNED');

  const write = fixture({ operation: 'delete project' });
  const writeResult = await write.adapter.start({ actorId: write.task.actorId, task: write.task, now: 1000 });
  assert.equal(writeResult.code, 'PROJECT_READ_OPERATION_UNSUPPORTED');
  assert.equal(write.task.status, 'PLANNED');

  const failing = fixture();
  failing.adapter = createProjectManagementReadAdapter({
    taskStore: {
      async get() { return structuredClone(failing.task); },
      async compareAndSwap() { throw new Error('should not persist'); }
    },
    projectService: {
      async readWorkQueue() { return { ok: false, code: 'PROJECT_ACCESS_NOT_AUTHORIZED' }; },
      async readScheduleCalendar() { return { ok: false }; },
      async readProjectReminderDeliveryStatus() { return { ok: false }; }
    }
  });
  const denied = await failing.adapter.start({ actorId: failing.task.actorId, task: failing.task, now: 1000 });
  assert.equal(denied.code, 'PROJECT_ACCESS_NOT_AUTHORIZED');
  assert.equal(failing.task.status, 'PLANNED');
});

test('project read adapter reconciles only a durable read-only prepared task', async () => {
  const { task, adapter } = fixture();
  const started = await adapter.start({ actorId: task.actorId, task, now: 1000 });
  const replay = await adapter.reconcile({ actorId: task.actorId, taskId: task.taskId });
  assert.equal(started.ok, true);
  assert.equal(replay.ok, true);
  assert.equal(replay.replay, true);
  assert.equal(replay.view.readOnly, true);
});
