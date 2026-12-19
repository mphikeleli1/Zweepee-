import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectCommandExecutionAdapter } from '../src/core/projects/projectCommandExecutionAdapter.js';

function fixture(overrides = {}) {
  const calls = [];
  const service = {
    async readWorkQueue(input) {
      calls.push(['readWorkQueue', input]);
      return { ok: true, project: { projectId: input.projectId, name: 'Rental renovation', version: 7 }, queue: { items: [] } };
    },
    async issueApproval(input) {
      calls.push(['issueApproval', input]);
      return { ok: true, approval: { status: 'PENDING' } };
    },
    async applyCommand(input) {
      calls.push(['applyCommand', input]);
      return { ok: true, project: { version: 8 }, event: { projectVersion: 8 } };
    },
    async readCommandStatus(input) {
      calls.push(['readCommandStatus', input]);
      return { ok: true, applied: true, event: {
        actorId: 'actor-1', type: 'WORK_ITEM_CREATE', projectVersion: 8
      } };
    },
    ...overrides
  };
  return { service, calls };
}

test('project command preparation is read-only and binds exact command to current version', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
  const prepared = await adapter.prepare({
    projectId: 'project-1',
    command: { type: 'WORK_ITEM_CREATE', workItem: { workItemId: 'task-1', type: 'TASK', title: 'Inspect unit' } }
  }, { userId: 'actor-1' });
  assert.equal(prepared.operation.command.expectedVersion, 7);
  assert.equal(prepared.operation.command.type, 'WORK_ITEM_CREATE');
  assert.equal(prepared.preview.currentVersion, 7);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), false);
  assert.equal(f.calls.some(([name]) => name === 'issueApproval'), false);
});

test('project command preparation rejects unsupported or malformed commands', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service });
  await assert.rejects(adapter.prepare({ projectId: 'project-1', command: { type: 'EVIDENCE_UNREGISTER' } }, { userId: 'actor-1' }),
    /PROJECT_COMMAND_INPUT_INVALID/);
  await assert.rejects(adapter.prepare({ projectId: 'project-1', command: { type: 'WORK_ITEM_CREATE' } }, { userId: '' }),
    /PROJECT_COMMAND_INPUT_INVALID/);
});

test('Core-approved project commands apply through trusted project service and verify persisted event', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
  const prepared = await adapter.prepare({
    projectId: 'project-1',
    command: { type: 'WORK_ITEM_CREATE', workItem: { workItemId: 'task-1', type: 'TASK', title: 'Inspect unit' } }
  }, { userId: 'actor-1' });
  const submission = await adapter.execute(prepared.operation, { userId: 'actor-1', executionId: 'execution-1' });
  assert.equal(submission.status, 'COMMAND_APPLIED');
  assert.equal(submission.projectVersion, 8);
  assert.equal(f.calls.some(([name]) => name === 'issueApproval'), false);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), true);
  const verified = await adapter.verify(submission, { userId: 'actor-1' });
  assert.equal(verified.verified, true);
});

test('schedule baseline command consumes its separate project-specific approval', async () => {
  const f = fixture({
    async readCommandStatus(input) {
      return { ok: true, applied: true, event: {
        actorId: 'actor-1', type: 'SCHEDULE_BASELINE_SET', projectVersion: 8
      } };
    }
  });
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
  const prepared = await adapter.prepare({
    projectId: 'project-1',
    command: { type: 'SCHEDULE_BASELINE_SET', baseline: { baselineId: 'baseline-1' } }
  }, { userId: 'actor-1' });
  await adapter.execute(prepared.operation, { userId: 'actor-1', executionId: 'execution-1' });
  const issue = f.calls.find(([name]) => name === 'issueApproval')?.[1];
  assert.equal(issue.action, 'project.schedule.baseline');
  assert.equal(issue.approvalRef, prepared.operation.command.commandId);
  assert.equal(issue.command.baseline.approvalRef, prepared.operation.command.commandId);
  assert.equal(issue.command.expectedVersion, 7);
  assert.equal(issue.expiresAt, 600100);
});

test('project-specific approval failure prevents baseline command application', async () => {
  const f = fixture({
    async issueApproval() { return { ok: false, code: 'PROJECT_ACTION_NOT_AUTHORIZED' }; }
  });
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
  const prepared = await adapter.prepare({
    projectId: 'project-1',
    command: { type: 'SCHEDULE_BASELINE_SET', baseline: { baselineId: 'baseline-1' } }
  }, { userId: 'actor-1' });
  await assert.rejects(adapter.execute(prepared.operation, { userId: 'actor-1', executionId: 'execution-1' }),
    /PROJECT_ACTION_NOT_AUTHORIZED/);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), false);
});

test('project command operation cannot be replayed under another actor', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service });
  await assert.rejects(adapter.execute({
    kind: 'core.project_command', actorId: 'actor-1', projectId: 'project-1',
    command: { commandId: 'command-1', type: 'WORK_ITEM_CREATE', expectedVersion: 7 }
  }, { userId: 'actor-2', executionId: 'execution-1' }), /PROJECT_COMMAND_OPERATION_INVALID/);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), false);
});


test('unsupported project operations that lack a project-service approval verifier stay blocked', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service });
  for (const type of ['BUDGET_BASELINE_SET', 'PROJECT_COMPLETE', 'EVIDENCE_UNREGISTER']) {
    await assert.rejects(adapter.prepare({
      projectId: 'project-1', command: { type }
    }, { userId: 'actor-1' }), /PROJECT_COMMAND_INPUT_INVALID/);
  }
});
