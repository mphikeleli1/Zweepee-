import test from 'node:test';
import assert from 'node:assert/strict';
import { issueProjectApproval, consumeProjectApproval } from '../src/core/projects/projectApprovalLedger.js';

function memoryStore() {
  const records = new Map();
  return {
    async insert(record) {
      const key = record.actorId + ':' + record.approvalId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, approvalId) {
      const value = records.get(actorId + ':' + approvalId);
      return value ? structuredClone(value) : null;
    },
    async compareAndSwap(actorId, approvalId, expectedVersion, next) {
      const key = actorId + ':' + approvalId;
      const current = records.get(key);
      if (!current || current.version !== expectedVersion || current.status !== 'PENDING') return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

const approvalInput = (overrides = {}) => ({
  actorId: 'wa:owner',
  workspaceId: 'workspace-a',
  projectId: 'project-a',
  action: 'project.schedule.baseline',
  approvalRef: 'approval-a',
  expectedProjectVersion: 7,
  expiresAt: 1000,
  command: {
    commandId: 'baseline-command',
    expectedVersion: 7,
    type: 'SCHEDULE_BASELINE_SET',
    baseline: {
      baselineId: 'baseline-a',
      approvalRef: 'approval-a',
      milestones: [{ workItemId: 'milestone-a', plannedStartAt: 200, plannedFinishAt: 400 }]
    }
  },
  ...overrides
});

test('project approval is pending until exact command confirmation consumes it once', async () => {
  const store = memoryStore();
  const input = approvalInput();
  const issued = await issueProjectApproval(store, input, 100);
  assert.equal(issued.ok, true);
  assert.equal(issued.approval.status, 'PENDING');

  const consumed = await consumeProjectApproval(store, input, 200);
  assert.equal(consumed.ok, true);
  assert.equal(consumed.approval.status, 'CONSUMED');

  const replay = await consumeProjectApproval(store, input, 201);
  assert.equal(replay.code, 'APPROVAL_NOT_PENDING');
});

test('project approval cannot be replayed by another actor, project, action or version', async () => {
  for (const changed of [
    { actorId: 'wa:other', expectedCode: 'APPROVAL_NOT_FOUND' },
    { projectId: 'project-b', expectedCode: 'APPROVAL_BINDING_MISMATCH' },
    { action: 'project.procurement.award', command: { commandId: 'award-command', expectedVersion: 7, type: 'PROCUREMENT_AWARD_PROPOSE', award: { awardId: 'award-a', requestId: 'request-a', bidId: 'bid-a', approvalRef: 'approval-a' } }, expectedCode: 'APPROVAL_BINDING_MISMATCH' },
    { expectedProjectVersion: 8, command: { commandId: 'baseline-command', expectedVersion: 8, type: 'SCHEDULE_BASELINE_SET', baseline: { baselineId: 'baseline-a', approvalRef: 'approval-a', milestones: [{ workItemId: 'milestone-a', plannedStartAt: 200, plannedFinishAt: 400 }] } }, expectedCode: 'APPROVAL_BINDING_MISMATCH' }
  ]) {
    const store = memoryStore();
    const input = approvalInput();
    assert.equal((await issueProjectApproval(store, input, 100)).ok, true);
    const result = await consumeProjectApproval(store, { ...input, ...changed }, 200);
    assert.equal(result.code, changed.expectedCode);
  }
});

test('project approval cannot authorize a modified command or mismatched approval reference', async () => {
  const store = memoryStore();
  const input = approvalInput();
  assert.equal((await issueProjectApproval(store, input, 100)).ok, true);
  const changed = structuredClone(input);
  changed.command.baseline.milestones[0].plannedFinishAt = 999;
  assert.equal((await consumeProjectApproval(store, changed, 200)).code, 'APPROVAL_BINDING_MISMATCH');

  assert.equal((await issueProjectApproval(store, {
    ...input, approvalRef: 'different-ref'
  }, 100)).code, 'PROJECT_APPROVAL_BINDING_INVALID');
});

test('project approval issuance rejects unknown command/action pairs', async () => {
  const result = await issueProjectApproval(memoryStore(), approvalInput({
    action: 'project.procurement.award'
  }), 100);
  assert.equal(result.code, 'PROJECT_APPROVAL_BINDING_INVALID');
});


test('budget baseline and project closeout approvals are action and payload bound', async () => {
  const cases = [
    {
      action: 'project.budget.baseline',
      approvalRef: 'budget-approval',
      command: {
        commandId: 'budget-command', expectedVersion: 7, type: 'BUDGET_BASELINE_SET',
        baseline: { baselineId: 'budget-baseline', approvalRef: 'budget-approval',
          lines: [{ budgetLineId: 'line-a', approvedAmountMinor: 5000 }] }
      }
    },
    {
      action: 'project.lifecycle.complete',
      approvalRef: 'closeout-approval',
      command: {
        commandId: 'closeout-command', expectedVersion: 7, type: 'PROJECT_COMPLETE',
        approvalRef: 'closeout-approval'
      }
    }
  ];
  for (const item of cases) {
    const store = memoryStore();
    const input = { ...approvalInput(), ...item, expectedProjectVersion: 7, expiresAt: 1000 };
    assert.equal((await issueProjectApproval(store, input, 100)).ok, true);
    assert.equal((await consumeProjectApproval(store, input, 200)).ok, true);
    assert.equal((await consumeProjectApproval(store, input, 201)).code, 'APPROVAL_NOT_PENDING');
  }
});
