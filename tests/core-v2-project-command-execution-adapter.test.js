import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectCommandExecutionAdapter } from '../src/core/projects/projectCommandExecutionAdapter.js';
import { prepareCoreAction, executeCoreAction } from '../src/core/execution/executionGateway.js';

function fixture(overrides = {}) {
  const calls = [];
  const service = {
    async previewCommand(input) {
      calls.push(['previewCommand', input]);
      return { ok: true, command: { ...input.command, expectedVersion: 7 },
        project: { projectId: input.projectId, name: 'Rental renovation', version: 7 },
        preview: { commandType: input.command.type, expectedVersion: 7, resultingVersion: 8 } };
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
  }, { userId: 'actor-1', action: 'project.command.apply' });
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
  await assert.rejects(adapter.prepare({ projectId: 'project-1', command: { type: 'WORK_ITEM_CREATE' } }, { userId: '' , action: 'project.command.apply' }),
    /PROJECT_COMMAND_INPUT_INVALID/);
  await assert.rejects(adapter.prepare({ projectId: 'project-1', command: { type: 'WORK_ITEM_CREATE' } }, { userId: 'actor-1', action: 'other.action' }),
    /PROJECT_COMMAND_INPUT_INVALID/);
});

test('Core-approved project commands apply through trusted project service and verify persisted event', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
  const prepared = await adapter.prepare({
    projectId: 'project-1',
    command: { type: 'WORK_ITEM_CREATE', workItem: { workItemId: 'task-1', type: 'TASK', title: 'Inspect unit' } }
  }, { userId: 'actor-1', action: 'project.command.apply' });
  const submission = await adapter.execute(prepared.operation, { userId: 'actor-1', executionId: 'execution-1', action: 'project.command.apply' });
  assert.equal(submission.status, 'COMMAND_APPLIED');
  assert.equal(submission.projectVersion, 8);
  assert.equal(f.calls.some(([name]) => name === 'issueApproval'), false);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), true);
  const verified = await adapter.verify(submission, { userId: 'actor-1', action: 'project.command.apply' });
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
  }, { userId: 'actor-1', action: 'project.command.apply' });
  await adapter.execute(prepared.operation, { userId: 'actor-1', executionId: 'execution-1', action: 'project.command.apply' });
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
  }, { userId: 'actor-1', action: 'project.command.apply' });
  await assert.rejects(adapter.execute(prepared.operation, { userId: 'actor-1', executionId: 'execution-1', action: 'project.command.apply' }),
    /PROJECT_ACTION_NOT_AUTHORIZED/);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), false);
});

test('project command operation cannot be replayed under another actor', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service });
  await assert.rejects(adapter.execute({
    kind: 'core.project_command', actorId: 'actor-1', projectId: 'project-1',
    command: { commandId: 'command-1', type: 'WORK_ITEM_CREATE', expectedVersion: 7 }
  }, { userId: 'actor-2', executionId: 'execution-1', action: 'project.command.apply' }), /PROJECT_COMMAND_OPERATION_INVALID/);
  await assert.rejects(adapter.execute({
    kind: 'core.project_command', actorId: 'actor-1', projectId: 'project-1',
    command: { commandId: 'command-1', type: 'WORK_ITEM_CREATE', expectedVersion: 7 }
  }, { userId: 'actor-1', executionId: 'execution-1', action: 'other.action' }), /PROJECT_COMMAND_OPERATION_INVALID/);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), false);
});


test('unsupported project operations that lack a project-service approval verifier stay blocked', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service });
  for (const type of ['EVIDENCE_UNREGISTER']) {
    await assert.rejects(adapter.prepare({
      projectId: 'project-1', command: { type }
    }, { userId: 'actor-1' }), /PROJECT_COMMAND_INPUT_INVALID/);
  }
});


test('project command runs through Core single-use action approval before the project service write', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
  const items = new Map();
  const registry = { resolve() { return { adapter }; } };
  const executionService = {
    registry,
    store: { async get(id) { return items.has(id) ? structuredClone(items.get(id)) : null; } },
    async prepare(input) {
      const prepared = await adapter.prepare(input.input, { userId: input.userId, action: input.action });
      const item = {
        id: 'execution-core-1', userId: input.userId, provider: input.provider,
        domain: input.domain, action: input.action, accountId: null,
        state: 'PREPARED', previewVersion: 1,
        preview: prepared.preview, operation: prepared.operation
      };
      items.set(item.id, structuredClone(item));
      return { id: item.id, state: item.state, previewVersion: 1, preview: item.preview };
    },
    async approveAndExecute({ executionId, userId, approval, previewVersion }) {
      const item = items.get(executionId);
      assert.equal(approval, true);
      assert.equal(item.userId, userId);
      assert.equal(item.previewVersion, previewVersion);
      const submission = await adapter.execute(item.operation, { userId, executionId, action: item.action });
      const verification = await adapter.verify(submission, { userId, executionId, action: item.action });
      const result = { ...item, state: verification.verified ? 'SUCCEEDED' : 'UNKNOWN',
        submission, evidence: verification.evidence };
      items.set(executionId, structuredClone(result));
      return result;
    }
  };
  const approvals = new Map();
  const approvalStore = {
    async insert(record) {
      const key = record.actorId + ':' + record.approvalId;
      if (approvals.has(key)) return false;
      approvals.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, approvalId) {
      const item = approvals.get(actorId + ':' + approvalId);
      return item ? structuredClone(item) : null;
    },
    async compareAndSwap(actorId, approvalId, version, next) {
      const key = actorId + ':' + approvalId;
      const item = approvals.get(key);
      if (!item || item.version !== version || item.status !== 'PENDING') return false;
      approvals.set(key, structuredClone(next));
      return true;
    }
  };
  const prepared = await prepareCoreAction({
    executionService, approvalStore, actorId: 'actor-1', taskId: 'task-project-1',
    approvalId: 'approval-project-1', expiresAt: 5000,
    provider: 'core-projects', domain: 'other', action: 'project.command.apply',
    input: { projectId: 'project-1', command: {
      type: 'WORK_ITEM_CREATE',
      workItem: { workItemId: 'task-1', type: 'TASK', title: 'Inspect unit' }
    } }, now: 100
  });
  assert.equal(prepared.ok, true);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), false);
  const executed = await executeCoreAction({
    executionService, approvalStore, actorId: 'actor-1', taskId: 'task-project-1',
    executionId: 'execution-core-1', approvalId: 'approval-project-1', now: 200
  });
  assert.equal(executed.ok, true);
  assert.equal(executed.outcome, 'VERIFIED_SUCCESS');
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), true);
});


test('budget baseline and project closeout keep their separate project approval bindings', async () => {
  for (const scenario of [
    {
      type: 'BUDGET_BASELINE_SET',
      action: 'project.budget.baseline',
      command: { baseline: { baselineId: 'budget-baseline-1', lines: [{ budgetLineId: 'budget-line-1', approvedAmountMinor: 5000 }] } },
      expectedRefPath: 'baseline'
    },
    {
      type: 'PROJECT_COMPLETE',
      action: 'project.lifecycle.complete',
      command: {},
      expectedRefPath: 'top'
    }
  ]) {
    const f = fixture();
    const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
    const prepared = await adapter.prepare({
      projectId: 'project-1', command: { type: scenario.type, ...scenario.command }
    }, { userId: 'actor-1', action: 'project.command.apply' });
    const bound = prepared.operation.command;
    assert.equal(scenario.expectedRefPath === 'baseline'
      ? bound.baseline.approvalRef : bound.approvalRef, bound.commandId);
    await adapter.execute(prepared.operation, {
      userId: 'actor-1', executionId: 'execution-1', action: 'project.command.apply'
    });
    const issued = f.calls.find(([name]) => name === 'issueApproval')?.[1];
    assert.equal(issued.action, scenario.action);
    assert.equal(issued.approvalRef, bound.commandId);
    assert.equal(f.calls.some(([name]) => name === 'applyCommand'), true);
  }
});


test('procurement award consumes its separate project-specific approval binding', async () => {
  const f = fixture();
  const adapter = new ProjectCommandExecutionAdapter({ projectService: f.service, now: () => 100 });
  const prepared = await adapter.prepare({
    projectId: 'project-1',
    command: {
      type: 'PROCUREMENT_AWARD_PROPOSE',
      award: {
        procurementRequestId: 'request-1',
        bidId: 'bid-1',
        awardId: 'award-1'
      }
    }
  }, { userId: 'actor-1', action: 'project.command.apply' });

  const bound = prepared.operation.command;
  assert.equal(bound.award.approvalRef, bound.commandId);
  assert.equal(f.calls.some(([name]) => name === 'issueApproval'), false);

  await adapter.execute(prepared.operation, {
    userId: 'actor-1', executionId: 'execution-procurement-1',
    action: 'project.command.apply'
  });

  const issued = f.calls.find(([name]) => name === 'issueApproval')?.[1];
  assert.equal(issued.action, 'project.procurement.award');
  assert.equal(issued.approvalRef, bound.commandId);
  assert.equal(issued.command.award.approvalRef, bound.commandId);
  assert.equal(issued.command.expectedVersion, 7);
  assert.equal(f.calls.some(([name]) => name === 'applyCommand'), true);
});
