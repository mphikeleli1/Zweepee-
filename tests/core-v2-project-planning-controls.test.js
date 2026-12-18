import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord, applyProjectCommand } from '../src/core/projects/projectDomain.js';

const owner = 'owner-1';
const authorize = async () => true;
const create = () => createProjectRecord({
  projectId: 'project-1', workspaceId: 'workspace-1', ownerActorId: owner,
  profileId: 'construction_project_practice', name: 'Clinic build',
  objective: 'Deliver the approved clinic', now: 100
}).project;
async function apply(project, type, extra = {}, commandId = 'cmd-' + (project.version + 1)) {
  return applyProjectCommand({
    project,
    command: { commandId, expectedVersion: project.version, type, ...extra },
    context: { actorId: owner, authorize, verifyApproval: async () => true, isActorInWorkspace: async () => true },
    now: 200 + project.version
  });
}

test('resource assignments enforce valid allocations and prevent overbooking', async () => {
  let project = create();
  let result = await apply(project, 'RESOURCE_ASSIGN', {
    assignment: {
      assignmentId: 'assignment-1', actorId: 'worker-1', role: 'Site supervisor',
      allocationPercent: 60, startAt: 1000, endAt: 3000
    }
  });
  assert.equal(result.ok, true);
  project = result.project;
  result = await apply(project, 'RESOURCE_ASSIGN', {
    assignment: {
      assignmentId: 'assignment-2', actorId: 'worker-1', role: 'Project coordinator',
      allocationPercent: 50, startAt: 2000, endAt: 4000
    }
  });
  assert.equal(result.code, 'PROJECT_RESOURCE_CAPACITY_EXCEEDED');
  result = await apply(project, 'RESOURCE_ASSIGN', {
    assignment: {
      assignmentId: 'assignment-3', actorId: 'worker-1', role: 'Project coordinator',
      allocationPercent: 40, startAt: 3000, endAt: 4000
    }
  });
  assert.equal(result.ok, true);
});

test('budget lines and cost records are currency-consistent and evidence-referenced', async () => {
  let project = create();
  let result = await apply(project, 'BUDGET_LINE_CREATE', {
    budgetLine: {
      budgetLineId: 'materials', category: 'Materials', description: 'Construction materials',
      plannedAmountMinor: 25000000, currency: 'ZAR'
    }
  });
  assert.equal(result.ok, true);
  project = result.project;
  result = await apply(project, 'BUDGET_LINE_CREATE', {
    budgetLine: {
      budgetLineId: 'labour', category: 'Labour', description: 'Site labour',
      plannedAmountMinor: 10000000, currency: 'USD'
    }
  });
  assert.equal(result.code, 'PROJECT_BUDGET_CURRENCY_MISMATCH');
  result = await apply(project, 'COST_RECORD', {
    cost: {
      costId: 'commitment-1', budgetLineId: 'materials', kind: 'COMMITMENT',
      amountMinor: 5000000, sourceRef: 'supplier-quote-1'
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.costRecords[0].currency, 'ZAR');
  result = await apply(project, 'COST_RECORD', {
    cost: {
      costId: 'actual-1', budgetLineId: 'materials', kind: 'ACTUAL',
      amountMinor: 1200000, sourceRef: 'invoice-1'
    }
  });
  assert.equal(result.ok, true);
});

test('schedule baseline only accepts existing milestones and explicit approval references', async () => {
  let project = create();
  let result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'gate-1', type: 'MILESTONE', title: 'Foundation sign-off' }
  });
  assert.equal(result.ok, true);
  project = result.project;
  result = await apply(project, 'SCHEDULE_BASELINE_SET', {
    baseline: {
      baselineId: 'baseline-1', approvalRef: 'approval-1',
      milestones: [{ workItemId: 'gate-1', plannedStartAt: 1000, plannedFinishAt: 2000 }]
    }
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.scheduleBaselines[0].status, 'CURRENT');
  result = await apply(result.project, 'SCHEDULE_BASELINE_SET', {
    baseline: {
      baselineId: 'baseline-2', approvalRef: 'approval-2',
      milestones: [{ workItemId: 'gate-1', plannedStartAt: 2000, plannedFinishAt: 3000 }]
    }
  });
  assert.equal(result.code, 'PROJECT_SCHEDULE_BASELINE_EXISTS');
});

test('schedule and resource commands require distinct explicit permissions', async () => {
  const project = create();
  const denied = await applyProjectCommand({
    project,
    command: {
      commandId: 'resource-denied', expectedVersion: 1, type: 'RESOURCE_ASSIGN',
      assignment: {
        assignmentId: 'assignment-1', actorId: 'worker-1', role: 'Engineer',
        allocationPercent: 50, startAt: 1, endAt: 2
      }
    },
    context: { actorId: owner, authorize: async ({ permission }) => permission !== 'project.resource.assign', verifyApproval: async () => true },
    now: 200
  });
  assert.equal(denied.code, 'PROJECT_ACTION_NOT_AUTHORIZED');
  assert.equal(denied.permission, 'project.resource.assign');
});

test('schedule baseline fails closed without a verified approval service', async () => {
  let project = create();
  const created = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'gate-1', type: 'MILESTONE', title: 'Design freeze' }
  });
  project = created.project;
  const result = await applyProjectCommand({
    project,
    command: {
      commandId: 'baseline-no-approval', expectedVersion: project.version,
      type: 'SCHEDULE_BASELINE_SET',
      baseline: {
        baselineId: 'baseline-1', approvalRef: 'approval-1',
        milestones: [{ workItemId: 'gate-1', plannedStartAt: 100, plannedFinishAt: 200 }]
      }
    },
    context: { actorId: owner, authorize },
    now: 300
  });
  assert.equal(result.code, 'PROJECT_APPROVAL_VERIFICATION_REQUIRED');
});

test('resource assignment fails closed unless the assignee is an active organisation member', async () => {
  const project = create();
  const assignment = {
    assignmentId: 'assignment-membership', actorId: 'external-person', role: 'Engineer',
    allocationPercent: 50, startAt: 1000, endAt: 2000
  };
  const missingCheck = await applyProjectCommand({
    project,
    command: { commandId: 'missing-membership-check', expectedVersion: 1, type: 'RESOURCE_ASSIGN', assignment },
    context: { actorId: owner, authorize },
    now: 200
  });
  assert.equal(missingCheck.code, 'PROJECT_RESOURCE_MEMBERSHIP_CHECK_REQUIRED');
  const notMember = await applyProjectCommand({
    project,
    command: { commandId: 'not-a-member', expectedVersion: 1, type: 'RESOURCE_ASSIGN', assignment },
    context: { actorId: owner, authorize, isActorInWorkspace: async () => false },
    now: 200
  });
  assert.equal(notMember.code, 'PROJECT_RESOURCE_ACTOR_NOT_ACTIVE_MEMBER');
  const member = await applyProjectCommand({
    project,
    command: { commandId: 'active-member', expectedVersion: 1, type: 'RESOURCE_ASSIGN', assignment },
    context: { actorId: owner, authorize, isActorInWorkspace: async () => true },
    now: 200
  });
  assert.equal(member.ok, true);
});
