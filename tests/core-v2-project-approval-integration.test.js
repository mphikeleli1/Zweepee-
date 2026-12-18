import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectApplicationService } from '../src/core/projects/d1ProjectApplicationService.js';
import { createProjectRecord } from '../src/core/projects/projectDomain.js';
import { encryptCoreRecord } from '../src/core/persistence/encryptedRecord.js';

const KEY = 'test-only-project-approval-encryption-key';

async function setup(verifyProjectApproval, { updateChanges = 1 } = {}) {
  const project = createProjectRecord({
    projectId: 'project-approval-1', workspaceId: 'workspace-1',
    ownerActorId: 'owner-1', profileId: 'construction_project_practice',
    name: 'Build a clinic', objective: 'Complete approved clinic works', now: 100
  }).project;
  project.workItems.push({
    workItemId: 'milestone-1', type: 'MILESTONE', title: 'Foundation complete',
    status: 'NOT_STARTED', ownerActorId: null, dueAt: null,
    dependsOn: [], acceptanceCriteria: [], evidenceRefs: []
  });
  const encrypted = await encryptCoreRecord(project, KEY, {
    table: 'core_v2_projects', actorId: project.ownerActorId,
    recordId: project.projectId, version: project.version, status: project.status
  });
  const row = {
    project_id: project.projectId, workspace_id: project.workspaceId,
    owner_actor_id: project.ownerActorId, status: project.status,
    version: project.version, record_json: encrypted,
    created_at: project.createdAt, updated_at: project.updatedAt
  };
  const updates = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async first() { return sql.includes('FROM core_v2_projects') ? row : null; },
            async all() { return { results: [{ max_amount_minor: null, currency: null }] }; },
            async run() { updates.push({ sql, values }); return { meta: { changes: updateChanges } }; }
          };
        }
      };
    },
    async batch() { return []; }
  };
  const service = createD1ProjectApplicationService({
    db, encryptionSecret: KEY,
    resolveWorkspaceAuthorityContext: async ({ actorId, workspaceId }) => ({
      actorId, workspaceId, organizationId: 'org-1', businessId: null
    }),
    verifyProjectApproval,
    now: () => 200
  });
  return { service, updates };
}

const command = {
  commandId: 'baseline-command-1',
  expectedVersion: 1,
  type: 'SCHEDULE_BASELINE_SET',
  baseline: {
    baselineId: 'baseline-1',
    approvalRef: 'approval-1',
    milestones: [{ workItemId: 'milestone-1', plannedStartAt: 300, plannedFinishAt: 500 }]
  }
};

test('project baseline remains fail-closed when no trusted approval verifier is injected', async () => {
  const { service, updates } = await setup(undefined);
  const result = await service.applyCommand({
    actorId: 'owner-1', projectId: 'project-approval-1', command
  });
  assert.equal(result.code, 'PROJECT_APPROVAL_VERIFICATION_REQUIRED');
  assert.equal(updates.length, 0);
});

test('application service delegates exact project/action binding to trusted approval verifier', async () => {
  const received = [];
  const { service, updates } = await setup(async (binding) => {
    received.push(binding);
    return true;
  });
  const result = await service.applyCommand({
    actorId: 'owner-1', projectId: 'project-approval-1', command
  });
  assert.equal(result.ok, true);
  assert.equal(received.length, 1);
  assert.equal(received[0].actorId, 'owner-1');
  assert.equal(received[0].workspaceId, 'workspace-1');
  assert.equal(received[0].organizationId, 'org-1');
  assert.equal(received[0].projectId, 'project-approval-1');
  assert.equal(received[0].action, 'project.schedule.baseline');
  assert.equal(received[0].approvalRef, 'approval-1');
  assert.equal(received[0].expectedProjectVersion, 1);
  assert.equal(updates.length, 1);
});

test('a rejected project approval never persists the proposed baseline', async () => {
  const { service, updates } = await setup(async () => false);
  const result = await service.applyCommand({
    actorId: 'owner-1', projectId: 'project-approval-1', command
  });
  assert.equal(result.code, 'PROJECT_APPROVAL_NOT_VALID');
  assert.equal(updates.length, 0);
});

test('consumed approval is not reported as safely retryable when project CAS loses a race', async () => {
  const { service } = await setup(async () => true, { updateChanges: 0 });
  const result = await service.applyCommand({
    actorId: 'owner-1', projectId: 'project-approval-1', command
  });
  assert.equal(result.code, 'PROJECT_VERSION_CONFLICT_APPROVAL_CONSUMED');
  assert.equal(result.retrySafe, false);
  assert.equal(result.approvalConsumed, true);
});
