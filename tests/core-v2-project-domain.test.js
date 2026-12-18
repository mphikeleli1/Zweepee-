import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord, applyProjectCommand } from '../src/core/projects/projectDomain.js';

const owner = 'actor-owner';
const auth = async ({ actorId }) => actorId === owner;
const base = () => createProjectRecord({
  projectId: 'project-1', workspaceId: 'workspace-1', ownerActorId: owner,
  profileId: 'construction_project_practice', name: 'Clinic build',
  objective: 'Deliver a safe, completed clinic', now: 100
}).project;
const command = (project, type, extra = {}, commandId = 'cmd-' + (project.version + 1)) => ({
  commandId, expectedVersion: project.version, type, ...extra
});
const apply = (project, type, extra = {}, context = { actorId: owner, authorize: auth, isActorInWorkspace: async () => true }, commandId) =>
  applyProjectCommand({ project, command: command(project, type, extra, commandId), context, now: 200 + project.version });

test('creates a universal project record without performing external actions', () => {
  const result = createProjectRecord({
    projectId: 'project-1', workspaceId: 'workspace-1', ownerActorId: owner,
    profileId: 'academic_research_practice', name: 'Research study',
    objective: 'Complete the approved research study', now: 10
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.status, 'PROPOSED');
  assert.equal(result.project.version, 1);
  assert.deepEqual(result.project.workItems, []);
  assert.equal(createProjectRecord({ projectId: 'bad id' }).code, 'PROJECT_IDENTITY_INVALID');
});

test('project changes fail closed without authoritative authority checking', async () => {
  const result = await apply(base(), 'PROJECT_ACTIVATE', {}, { actorId: owner });
  assert.equal(result.code, 'PROJECT_AUTHORITY_CHECK_REQUIRED');
  const denied = await apply(base(), 'PROJECT_ACTIVATE', {}, { actorId: 'intruder', authorize: async () => false });
  assert.equal(denied.code, 'PROJECT_ACTION_NOT_AUTHORIZED');
});

test('project commands use optimistic versions and idempotent command IDs', async () => {
  const project = base();
  const first = await apply(project, 'PROJECT_ACTIVATE', {}, undefined, 'activate-1');
  assert.equal(first.ok, true);
  assert.equal(first.project.version, 2);
  const duplicate = await applyProjectCommand({
    project: first.project,
    command: { commandId: 'activate-1', expectedVersion: 1, type: 'PROJECT_ACTIVATE' },
    context: { actorId: owner, authorize: auth }, now: 300
  });
  assert.equal(duplicate.ok, true);
  assert.equal(duplicate.duplicate, true);
  const conflict = await applyProjectCommand({
    project: first.project,
    command: { commandId: 'activate-2', expectedVersion: 1, type: 'PROJECT_PAUSE' },
    context: { actorId: owner, authorize: auth }, now: 301
  });
  assert.equal(conflict.code, 'PROJECT_VERSION_CONFLICT');
});

test('work items, dependencies and evidence-based deliverables are validated', async () => {
  let project = base();
  let result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'foundation', type: 'WORK_PACKAGE', title: 'Complete foundations' }
  });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'structure', type: 'DELIVERABLE', title: 'Structural works', dependsOn: ['foundation'] }
  });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'WORK_ITEM_STATUS_SET', { workItemId: 'structure', status: 'IN_PROGRESS' });
  assert.equal(result.code, 'PROJECT_DEPENDENCIES_NOT_COMPLETE');
  result = await apply(project, 'WORK_ITEM_STATUS_SET', { workItemId: 'foundation', status: 'IN_PROGRESS' });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'WORK_ITEM_STATUS_SET', { workItemId: 'foundation', status: 'DONE' });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'WORK_ITEM_STATUS_SET', { workItemId: 'structure', status: 'IN_PROGRESS' });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'WORK_ITEM_STATUS_SET', { workItemId: 'structure', status: 'DONE' });
  assert.equal(result.code, 'PROJECT_DELIVERABLE_EVIDENCE_REQUIRED');
  result = await apply(project, 'WORK_ITEM_STATUS_SET', {
    workItemId: 'structure', status: 'DONE', evidenceRefs: ['evidence-1']
  });
  assert.equal(result.code, 'PROJECT_DELIVERABLE_EVIDENCE_NOT_FOUND');
  result = await apply(project, 'EVIDENCE_REGISTER', {
    evidence: {
      evidenceId: 'evidence-1', title: 'Structural inspection report',
      kind: 'INSPECTION', storageRef: 'r2-evidence-1',
      sha256: 'a'.repeat(64), workItemId: 'structure'
    }
  });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'WORK_ITEM_STATUS_SET', {
    workItemId: 'structure', status: 'DONE', evidenceRefs: ['evidence-1']
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.project.workItems[1].evidenceRefs, ['evidence-1']);
});

test('dependency cycles are rejected', async () => {
  let project = base();
  let result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'a', type: 'TASK', title: 'A' }
  }); project = result.project;
  result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'b', type: 'TASK', title: 'B', dependsOn: ['a'] }
  }); project = result.project;
  result = await apply(project, 'DEPENDENCY_ADD', { predecessorId: 'b', successorId: 'a' });
  assert.equal(result.code, 'PROJECT_DEPENDENCY_CYCLE');
});

test('risks, issues, decisions and change proposals are distinct project records', async () => {
  let project = base();
  let result = await apply(project, 'RISK_CREATE', {
    risk: { riskId: 'risk-1', title: 'Material price volatility', likelihood: 3, impact: 4 }
  }); assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'ISSUE_CREATE', {
    issue: { issueId: 'issue-1', title: 'Permit delayed', severity: 'HIGH' }
  }); assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'DECISION_RECORD', {
    decision: { decisionId: 'decision-1', title: 'Change supplier', outcome: 'Use approved alternate supplier', authorityRef: 'approval-1' }
  }); assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'CHANGE_PROPOSE', {
    change: { changeId: 'change-1', summary: 'Add solar backup', rationale: 'Improve resilience' }
  }); assert.equal(result.ok, true); project = result.project;
  assert.equal(project.risks.length, 1);
  assert.equal(project.issues.length, 1);
  assert.equal(project.decisions.length, 1);
  assert.equal(project.changeRequests.length, 1);
});

test('project lifecycle transitions are explicit and versioned', async () => {
  let project = base();
  let result = await apply(project, 'PROJECT_ACTIVATE');
  assert.equal(result.project.status, 'ACTIVE'); project = result.project;
  result = await apply(project, 'PROJECT_PAUSE');
  assert.equal(result.project.status, 'PAUSED'); project = result.project;
  result = await apply(project, 'PROJECT_RESUME');
  assert.equal(result.project.status, 'ACTIVE');
  const invalid = await apply(base(), 'PROJECT_RESUME');
  assert.equal(invalid.code, 'PROJECT_LIFECYCLE_TRANSITION_INVALID');
});

test('project completion requires a complete closeout and action-specific approval', async () => {
  let project = base();
  let result = await apply(project, 'PROJECT_ACTIVATE');
  project = result.project;
  result = await apply(project, 'PROJECT_CLOSE');
  project = result.project;
  assert.equal(project.status, 'CLOSING');

  let completion = await apply(project, 'PROJECT_COMPLETE');
  assert.equal(completion.code, 'PROJECT_CLOSEOUT_APPROVAL_REQUIRED');

  completion = await apply(project, 'PROJECT_COMPLETE', { approvalRef: 'closeout-approval' });
  assert.equal(completion.code, 'PROJECT_APPROVAL_VERIFICATION_REQUIRED');

  completion = await apply(project, 'PROJECT_COMPLETE', { approvalRef: 'closeout-approval' }, {
    actorId: owner, authorize: auth, verifyApproval: async () => true
  });
  assert.equal(completion.ok, true);
  assert.equal(completion.project.status, 'COMPLETED');
  assert.equal(completion.project.closeout.approvalRef, 'closeout-approval');

  let blocked = base();
  let activated = await apply(blocked, 'PROJECT_ACTIVATE');
  blocked = (await apply(activated.project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'unfinished', type: 'TASK', title: 'Outstanding work' }
  })).project;
  blocked = (await apply(blocked, 'PROJECT_CLOSE')).project;
  const rejected = await apply(blocked, 'PROJECT_COMPLETE', { approvalRef: 'closeout-approval' }, {
    actorId: owner, authorize: auth, verifyApproval: async () => true
  });
  assert.equal(rejected.code, 'PROJECT_CLOSEOUT_WORK_REMAINS');
});

test('unregisters project evidence only with the dedicated deletion permission',async()=>{
 const project={...base(),evidenceRecords:[{evidenceId:'evidence-1',title:'Inspection',storageRef:'ev:internal-reference',
   sha256:'a'.repeat(64),classification:'INTERNAL'}]};
 const denied=await apply(project,'EVIDENCE_UNREGISTER',{evidenceId:'evidence-1'},
   {actorId:'member-2',authorize:async({permission})=>permission==='project.evidence.register'});
 assert.equal(denied.code,'PROJECT_ACTION_NOT_AUTHORIZED');
 const removed=await apply(project,'EVIDENCE_UNREGISTER',{evidenceId:'evidence-1'});
 assert.equal(removed.ok,true);
 assert.deepEqual(removed.project.evidenceRecords,[]);
});


test('assumptions are tracked separately from risks and can only be resolved with an auditable outcome', async () => {
  let project = base();
  let result = await apply(project, 'ASSUMPTION_RECORD', {
    assumption: {
      assumptionId: 'assumption-1',
      statement: 'The site access road will remain usable during fieldwork.',
      rationale: 'Current access conditions support the planned schedule.',
      validationPlan: 'Confirm access with the site coordinator before mobilisation.',
      ownerActorId: owner,
      reviewAt: 500
    }
  });
  assert.equal(result.ok, true);
  project = result.project;
  assert.equal(project.assumptions[0].status, 'OPEN');
  assert.equal(project.assumptions[0].ownerActorId, owner);
  assert.equal(project.risks.length, 0);

  result = await apply(project, 'ASSUMPTION_STATUS_SET', {
    assumptionId: 'assumption-1', status: 'VALIDATED'
  });
  assert.equal(result.code, 'PROJECT_ASSUMPTION_RESOLUTION_NOTE_REQUIRED');

  result = await apply(project, 'ASSUMPTION_STATUS_SET', {
    assumptionId: 'assumption-1', status: 'VALIDATED',
    resolutionNote: 'Access was inspected and confirmed by the site coordinator.'
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.assumptions[0].status, 'VALIDATED');
  assert.equal(result.project.assumptions[0].resolvedByActorId, owner);

  const repeated = await apply(result.project, 'ASSUMPTION_STATUS_SET', {
    assumptionId: 'assumption-1', status: 'INVALIDATED',
    resolutionNote: 'Later evidence contradicted the assumption.'
  });
  assert.equal(repeated.code, 'PROJECT_ASSUMPTION_ALREADY_RESOLVED');
});

test('assumption changes use dedicated authority and reject invalid supersession', async () => {
  let project = base();
  const denied = await apply(project, 'ASSUMPTION_RECORD', {
    assumption: { assumptionId: 'assumption-1', statement: 'A stated premise.' }
  }, { actorId: 'member-2', authorize: async ({ permission }) => permission === 'project.risk.create' });
  assert.equal(denied.code, 'PROJECT_ACTION_NOT_AUTHORIZED');

  let result = await apply(project, 'ASSUMPTION_RECORD', {
    assumption: { assumptionId: 'assumption-1', statement: 'Original premise.' }
  });
  project = result.project;
  result = await apply(project, 'ASSUMPTION_STATUS_SET', {
    assumptionId: 'assumption-1', status: 'SUPERSEDED',
    supersededByAssumptionId: 'missing-assumption'
  });
  assert.equal(result.code, 'PROJECT_ASSUMPTION_SUPERSESSION_TARGET_INVALID');
});

test('professional work items require independent workspace review before acceptance', async () => {
  let project = base();
  let result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: {
      workItemId: 'specialist-deliverable', type: 'DELIVERABLE',
      title: 'Prepare specialist deliverable', description: 'Role-specific work output',
      workstreamId: 'fieldwork', priority: 'HIGH', ownerActorId: 'worker-1',
      requiresReview: true
    }
  });
  assert.equal(result.ok, true);
  project = result.project;
  assert.equal(project.workItems[0].createdByActorId, owner);
  assert.equal(project.workItems[0].workstreamId, 'fieldwork');
  assert.equal(project.workItems[0].priority, 'HIGH');

  result = await apply(project, 'EVIDENCE_REGISTER', {
    evidence: {
      evidenceId: 'specialist-evidence', title: 'Specialist output',
      kind: 'REPORT', storageRef: 'r2-specialist-evidence',
      sha256: 'b'.repeat(64), workItemId: 'specialist-deliverable'
    }
  });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'WORK_ITEM_STATUS_SET', {
    workItemId: 'specialist-deliverable', status: 'IN_PROGRESS'
  });
  assert.equal(result.ok, true); project = result.project;
  const bypassReview = await apply(project, 'WORK_ITEM_STATUS_SET', {
    workItemId: 'specialist-deliverable', status: 'IN_REVIEW'
  });
  assert.equal(bypassReview.code, 'PROJECT_WORK_REVIEW_REQUEST_REQUIRED');
  result = await apply(project, 'WORK_ITEM_STATUS_SET', {
    workItemId: 'specialist-deliverable', status: 'DONE', evidenceRefs: ['specialist-evidence']
  });
  assert.equal(result.code, 'PROJECT_WORK_REVIEW_REQUIRED');

  const memberContext = {
    actorId: owner, authorize: auth,
    isActorInWorkspace: async ({ actorId }) => actorId === 'reviewer-1'
  };
  result = await applyProjectCommand({
    project,
    command: command(project, 'WORK_ITEM_REVIEW_REQUEST', {
      workItemId: 'specialist-deliverable', reviewerActorId: 'reviewer-1'
    }, 'review-request-1'),
    context: memberContext, now: 300
  });
  assert.equal(result.ok, true); project = result.project;
  assert.equal(project.workItems[0].status, 'IN_REVIEW');
  const evidenceChangedDuringReview = await apply(project, 'EVIDENCE_REGISTER', {
    evidence: { evidenceId: 'late-evidence', title: 'Late addition', kind: 'REPORT',
      storageRef: 'r2-late-evidence', sha256: 'd'.repeat(64), workItemId: 'specialist-deliverable' }
  });
  assert.equal(evidenceChangedDuringReview.code, 'PROJECT_WORK_EVIDENCE_LOCKED_DURING_REVIEW');
  const evidenceDeletedDuringReview = await apply(project, 'EVIDENCE_UNREGISTER', {
    evidenceId: 'specialist-evidence'
  });
  assert.equal(evidenceDeletedDuringReview.code, 'PROJECT_EVIDENCE_IN_USE');

  const wrongReviewer = await applyProjectCommand({
    project,
    command: command(project, 'WORK_ITEM_REVIEW_DECIDE', {
      workItemId: 'specialist-deliverable', decision: 'APPROVED', note: 'Approved'
    }, 'review-wrong-1'),
    context: { actorId: 'worker-1', authorize: async () => true }, now: 301
  });
  assert.equal(wrongReviewer.code, 'PROJECT_WORK_REVIEW_DECISION_UNAUTHORIZED');

  result = await applyProjectCommand({
    project,
    command: command(project, 'WORK_ITEM_REVIEW_DECIDE', {
      workItemId: 'specialist-deliverable', decision: 'APPROVED', note: 'Evidence and output reviewed.'
    }, 'review-decision-1'),
    context: { actorId: 'reviewer-1', authorize: async () => true }, now: 302
  });
  assert.equal(result.ok, true); project = result.project;
  const changedEvidence = await apply(project, 'WORK_ITEM_STATUS_SET', {
    workItemId: 'specialist-deliverable', status: 'DONE', evidenceRefs: []
  });
  assert.equal(changedEvidence.code, 'PROJECT_WORK_REVIEW_EVIDENCE_MISMATCH');
  result = await apply(project, 'WORK_ITEM_STATUS_SET', {
    workItemId: 'specialist-deliverable', status: 'DONE', evidenceRefs: ['specialist-evidence']
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.workItems[0].review.status, 'APPROVED');
});

test('initial work assignment rejects actors outside the project workspace', async () => {
  const result = await apply(base(), 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'outsider-task', type: 'TASK', title: 'External assignment', ownerActorId: 'outsider' }
  }, { actorId: owner, authorize: auth, isActorInWorkspace: async () => false });
  assert.equal(result.code, 'PROJECT_WORK_ASSIGNEE_NOT_IN_WORKSPACE');
});

test('work assignment and schedule changes are versioned and limited to active workspace members', async () => {
  let project = base();
  let result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'assigned-task', type: 'TASK', title: 'Prepare field report' }
  });
  assert.equal(result.ok, true); project = result.project;

  const outsider = await apply(project, 'WORK_ITEM_UPDATE', {
    workItemId: 'assigned-task', updates: { ownerActorId: 'outsider' }
  }, { actorId: owner, authorize: auth, isActorInWorkspace: async () => false });
  assert.equal(outsider.code, 'PROJECT_WORK_ASSIGNEE_NOT_IN_WORKSPACE');

  result = await apply(project, 'WORK_ITEM_UPDATE', {
    workItemId: 'assigned-task',
    updates: { ownerActorId: 'member-2', dueAt: 900, priority: 'HIGH', description: 'Prepare the agreed report.' }
  }, { actorId: owner, authorize: auth, isActorInWorkspace: async ({ actorId }) => actorId === 'member-2' });
  assert.equal(result.ok, true); project = result.project;
  const item = project.workItems[0];
  assert.equal(item.ownerActorId, 'member-2');
  assert.equal(item.dueAt, 900);
  assert.equal(item.priority, 'HIGH');
  assert.equal(item.description, 'Prepare the agreed report.');
  assert.deepEqual(item.assignmentHistory, [{
    actorId: owner, assignedFromActorId: null, assignedToActorId: 'member-2', occurredAt: 202
  }]);

  result = await apply(project, 'WORK_ITEM_UPDATE', {
    workItemId: 'assigned-task', updates: { ownerActorId: null, dueAt: null }
  });
  assert.equal(result.ok, true);
  assert.equal(result.project.workItems[0].ownerActorId, null);
  assert.equal(result.project.workItems[0].dueAt, null);
  assert.equal(result.project.workItems[0].assignmentHistory.length, 2);
  const invalid = await apply(result.project, 'WORK_ITEM_UPDATE', {
    workItemId: 'assigned-task', updates: { status: 'DONE' }
  });
  assert.equal(invalid.code, 'PROJECT_WORK_UPDATE_FIELDS_INVALID');
});

test('professional review rejects self-review and reviewers without workspace membership', async () => {
  let project = base();
  let result = await apply(project, 'WORK_ITEM_CREATE', {
    workItem: { workItemId: 'reviewable', type: 'TASK', title: 'Reviewable task', requiresReview: true, ownerActorId: 'worker-1' }
  });
  project = result.project;
  result = await apply(project, 'EVIDENCE_REGISTER', {
    evidence: { evidenceId: 'review-evidence', title: 'Evidence', kind: 'REPORT',
      storageRef: 'r2-review-evidence', sha256: 'c'.repeat(64), workItemId: 'reviewable' }
  }); project = result.project;
  result = await apply(project, 'WORK_ITEM_STATUS_SET', { workItemId: 'reviewable', status: 'IN_PROGRESS' });
  project = result.project;
  const noMember = await applyProjectCommand({
    project,
    command: command(project, 'WORK_ITEM_REVIEW_REQUEST', {
      workItemId: 'reviewable', reviewerActorId: 'outsider'
    }, 'review-outsider-1'),
    context: { actorId: owner, authorize: auth, isActorInWorkspace: async () => false }, now: 303
  });
  assert.equal(noMember.code, 'PROJECT_WORK_REVIEWER_NOT_IN_WORKSPACE');
  const self = await applyProjectCommand({
    project,
    command: command(project, 'WORK_ITEM_REVIEW_REQUEST', {
      workItemId: 'reviewable', reviewerActorId: owner
    }, 'review-self-1'),
    context: { actorId: owner, authorize: auth, isActorInWorkspace: async () => true }, now: 304
  });
  assert.equal(self.code, 'PROJECT_WORK_REVIEW_REQUEST_INVALID');
});


test('approved budget baselines capture every planned line and cannot be silently replaced', async () => {
  let project = base();
  let result = await apply(project, 'BUDGET_LINE_CREATE', {
    budgetLine: {
      budgetLineId: 'materials', category: 'Materials',
      description: 'Construction materials', plannedAmountMinor: 1_000_000, currency: 'ZAR'
    }
  });
  assert.equal(result.ok, true); project = result.project;
  result = await apply(project, 'BUDGET_LINE_CREATE', {
    budgetLine: {
      budgetLineId: 'labour', category: 'Labour',
      description: 'Construction labour', plannedAmountMinor: 500_000, currency: 'ZAR'
    }
  });
  assert.equal(result.ok, true); project = result.project;

  const baseline = {
    baselineId: 'budget-v1',
    approvalRef: 'budget-approval-1',
    lines: [
      { budgetLineId: 'materials', approvedAmountMinor: 950_000 },
      { budgetLineId: 'labour', approvedAmountMinor: 525_000 }
    ]
  };
  const missingApproval = await apply(project, 'BUDGET_BASELINE_SET', { baseline });
  assert.equal(missingApproval.code, 'PROJECT_APPROVAL_VERIFICATION_REQUIRED');

  const incomplete = await apply(project, 'BUDGET_BASELINE_SET', {
    baseline: { ...baseline, lines: baseline.lines.slice(0, 1) }
  }, { actorId: owner, authorize: auth, verifyApproval: async () => true });
  assert.equal(incomplete.code, 'PROJECT_BUDGET_BASELINE_INCOMPLETE');

  const rejected = await apply(project, 'BUDGET_BASELINE_SET', { baseline }, {
    actorId: owner, authorize: auth, verifyApproval: async ({ action, approvalRef }) =>
      action === 'project.budget.baseline' && approvalRef === 'budget-approval-1' && false
  });
  assert.equal(rejected.code, 'PROJECT_APPROVAL_NOT_VALID');

  result = await apply(project, 'BUDGET_BASELINE_SET', { baseline }, {
    actorId: owner, authorize: auth, verifyApproval: async ({ action, approvalRef }) =>
      action === 'project.budget.baseline' && approvalRef === 'budget-approval-1'
  });
  assert.equal(result.ok, true);
  project = result.project;
  assert.deepEqual(project.budgetBaselines[0], {
    ...baseline, currency: 'ZAR', approvedByActorId: owner,
    approvedAt: 203, status: 'CURRENT'
  });

  const replacement = await apply(project, 'BUDGET_BASELINE_SET', {
    baseline: { ...baseline, baselineId: 'budget-v2', approvalRef: 'budget-approval-2' }
  }, { actorId: owner, authorize: auth, verifyApproval: async () => true });
  assert.equal(replacement.code, 'PROJECT_BUDGET_BASELINE_EXISTS');
});


test('resource assignments can be released with an audit trail and capacity becomes available again', async () => {
  let project = base();
  const memberContext = {
    actorId: owner, authorize: async () => true,
    isActorInWorkspace: async ({ actorId, workspaceId }) =>
      actorId === 'member-1' && workspaceId === 'workspace-1'
  };
  let result = await apply(project, 'RESOURCE_ASSIGN', {
    assignment: { assignmentId: 'resource-a1', actorId: 'member-1', role: 'Site engineer',
      allocationPercent: 80, startAt: 1000, endAt: 2000 }
  }, memberContext);
  assert.equal(result.ok, true);
  project = result.project;
  assert.equal(project.resourceAssignments[0].status, 'ACTIVE');

  result = await apply(project, 'RESOURCE_ASSIGN', {
    assignment: { assignmentId: 'resource-a2', actorId: 'member-1', role: 'Project reviewer',
      allocationPercent: 30, startAt: 1500, endAt: 1800 }
  }, memberContext);
  assert.equal(result.code, 'PROJECT_RESOURCE_CAPACITY_EXCEEDED');

  result = await apply(project, 'RESOURCE_ASSIGNMENT_RELEASE', {
    assignmentId: 'resource-a1', reason: 'Assignment completed'
  });
  assert.equal(result.ok, true);
  project = result.project;
  assert.deepEqual({
    status: project.resourceAssignments[0].status,
    releasedByActorId: project.resourceAssignments[0].releasedByActorId,
    releasedAt: project.resourceAssignments[0].releasedAt,
    releaseReason: project.resourceAssignments[0].releaseReason
  }, {
    status: 'RELEASED', releasedByActorId: owner,
    releasedAt: 202, releaseReason: 'Assignment completed'
  });

  result = await apply(project, 'RESOURCE_ASSIGN', {
    assignment: { assignmentId: 'resource-a2', actorId: 'member-1', role: 'Project reviewer',
      allocationPercent: 100, startAt: 1500, endAt: 1800 }
  }, memberContext);
  assert.equal(result.ok, true);
  assert.equal(result.project.resourceAssignments.length, 2);
  assert.equal(result.project.resourceAssignments[1].status, 'ACTIVE');

  const duplicateRelease = await apply(result.project, 'RESOURCE_ASSIGNMENT_RELEASE', {
    assignmentId: 'resource-a1', reason: 'Repeated release'
  });
  assert.equal(duplicateRelease.code, 'PROJECT_RESOURCE_ASSIGNMENT_ALREADY_RELEASED');
});
