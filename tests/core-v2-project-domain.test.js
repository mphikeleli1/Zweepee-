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
const apply = (project, type, extra = {}, context = { actorId: owner, authorize: auth }, commandId) =>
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
  result = await apply(project, 'WORK_ITEM_STATUS_SET', { workItemId: 'foundation', status: 'DONE' });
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
