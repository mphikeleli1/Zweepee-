import test from 'node:test';
import assert from 'node:assert/strict';
import { redactProjectForRead } from '../src/core/projects/d1ProjectApplicationService.js';

const project = {
  projectId: 'project-1',
  evidenceRecords: [
    { evidenceId: 'internal-1', classification: 'INTERNAL', title: 'Public progress photo' },
    { evidenceId: 'confidential-1', classification: 'CONFIDENTIAL', title: 'Commercial quotation' },
    { evidenceId: 'restricted-1', classification: 'RESTRICTED', title: 'Personnel investigation' }
  ],
  risks: [{ riskId: 'risk-1', title: 'Supplier failure' }],
  issues: [{ issueId: 'issue-1', title: 'Permit delay' }],
  decisions: [{ decisionId: 'decision-1', outcome: 'Approved' }],
  changeRequests: [{ changeId: 'change-1', summary: 'Scope change' }],
  resourceAssignments: [{ assignmentId: 'resource-1', actorId: 'person-1' }],
  budgetLines: [{ budgetLineId: 'budget-1', plannedAmountMinor: 500000 }],
  costRecords: [{ costId: 'cost-1', amountMinor: 100000 }],
  procurementRequests: [{ requestId: 'request-1', title: 'Steel' }],
  procurementBids: [{ bidId: 'bid-1', amountMinor: 90000 }],
  procurementAwards: [{ awardId: 'award-1', status: 'PROPOSED' }],
  events: [
    { eventId: 'event-1', type: 'EVIDENCE_REGISTER', fingerprint: '{"private":"command payload"}' }
  ]
};

test('project.read reveals internal evidence only by default', () => {
  const result = redactProjectForRead(project);
  assert.deepEqual(result.evidenceRecords.map(item => item.evidenceId), ['internal-1']);
  assert.equal('fingerprint' in result.events[0], false);
  assert.equal(result.events[0].eventId, 'event-1');
});

test('confidential evidence requires its own explicit permission', () => {
  const result = redactProjectForRead(project, { canReadConfidentialEvidence: true });
  assert.deepEqual(result.evidenceRecords.map(item => item.evidenceId), ['internal-1', 'confidential-1']);
  assert.equal(result.evidenceRecords.some(item => item.classification === 'RESTRICTED'), false);
});

test('restricted evidence requires a separate explicit permission', () => {
  const result = redactProjectForRead(project, {
    canReadConfidentialEvidence: true,
    canReadRestrictedEvidence: true
  });
  assert.equal(result.evidenceRecords.length, 3);
});

test('does not mutate the authoritative stored project', () => {
  const before = structuredClone(project);
  redactProjectForRead(project);
  assert.deepEqual(project, before);
});

test('project.read alone does not disclose finance, procurement, resource or governance records', () => {
  const result = redactProjectForRead(project);
  assert.deepEqual(result.risks, []);
  assert.deepEqual(result.issues, []);
  assert.deepEqual(result.decisions, []);
  assert.deepEqual(result.changeRequests, []);
  assert.deepEqual(result.resourceAssignments, []);
  assert.deepEqual(result.budgetLines, []);
  assert.deepEqual(result.costRecords, []);
  assert.deepEqual(result.procurementRequests, []);
  assert.deepEqual(result.procurementBids, []);
  assert.deepEqual(result.procurementAwards, []);
});

test('each sensitive project domain requires its own explicit read permission', () => {
  const result = redactProjectForRead(project, {
    canReadRisks: true,
    canReadGovernance: true,
    canReadResources: true,
    canReadFinance: true,
    canReadProcurement: true
  });
  assert.equal(result.risks.length, 1);
  assert.equal(result.issues.length, 1);
  assert.equal(result.decisions.length, 1);
  assert.equal(result.changeRequests.length, 1);
  assert.equal(result.resourceAssignments.length, 1);
  assert.equal(result.budgetLines.length, 1);
  assert.equal(result.costRecords.length, 1);
  assert.equal(result.procurementRequests.length, 1);
  assert.equal(result.procurementBids.length, 1);
  assert.equal(result.procurementAwards.length, 1);
});
