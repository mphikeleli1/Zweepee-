import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectRecord, applyProjectCommand } from '../src/core/projects/projectDomain.js';

test('invalid schedule baseline is rejected before its one-time approval is consumed', async () => {
  const project = createProjectRecord({
    projectId: 'project-1', workspaceId: 'workspace-1', ownerActorId: 'owner-1',
    profileId: 'construction_project_practice', name: 'Clinic', objective: 'Build clinic', now: 1
  }).project;
  project.workItems.push({
    workItemId: 'milestone-1', type: 'MILESTONE', title: 'Foundation',
    status: 'NOT_STARTED', ownerActorId: null, dueAt: null,
    dependsOn: [], acceptanceCriteria: [], evidenceRefs: []
  });
  let approvalCalls = 0;
  const result = await applyProjectCommand({
    project,
    command: {
      commandId: 'bad-baseline', expectedVersion: 1, type: 'SCHEDULE_BASELINE_SET',
      baseline: {
        baselineId: 'baseline-1', approvalRef: 'approval-1',
        milestones: [{ workItemId: 'milestone-1', plannedStartAt: 50, plannedFinishAt: 10 }]
      }
    },
    context: {
      actorId: 'owner-1',
      authorize: async () => true,
      verifyApproval: async () => { approvalCalls += 1; return true; }
    },
    now: 2
  });
  assert.equal(result.code, 'PROJECT_SCHEDULE_MILESTONE_INVALID');
  assert.equal(approvalCalls, 0);
});
