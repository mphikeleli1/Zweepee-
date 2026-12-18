import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProjectStatusReport } from '../src/core/projects/projectStatusReport.js';

const project = () => ({
  schemaVersion: 1,
  projectId: 'project-1',
  workspaceId: 'workspace-1',
  version: 7,
  name: 'Clinic build',
  status: 'ACTIVE',
  plannedStartAt: 1_000,
  workItems: [
    { workItemId: 'design', status: 'DONE', dueAt: 900, durationDays: 2, dependsOn: [] },
    { workItemId: 'build', status: 'IN_PROGRESS', dueAt: 1_500, durationDays: 5, dependsOn: ['design'] },
    { workItemId: 'permit', status: 'BLOCKED', dueAt: 1_900, durationDays: 1, dependsOn: [] },
    { workItemId: 'review', status: 'IN_REVIEW', review: { status: 'PENDING' } },
    { workItemId: 'cancelled', status: 'CANCELLED' },
    { workItemId: 'new', status: 'NOT_STARTED' }
  ],
  risks: [
    { riskId: 'risk-low', title: 'Minor delay', likelihood: 2, impact: 2, status: 'OPEN' },
    { riskId: 'risk-high', title: 'Supply disruption', likelihood: 4, impact: 5, status: 'OPEN' },
    { riskId: 'risk-closed', title: 'Resolved issue', likelihood: 5, impact: 5, status: 'CLOSED' }
  ],
  issues: [
    { issueId: 'issue-critical', title: 'Permit hold', severity: 'CRITICAL', status: 'OPEN' },
    { issueId: 'issue-high', title: 'Late delivery', severity: 'HIGH', status: 'OPEN' },
    { issueId: 'issue-closed', title: 'Old issue', severity: 'LOW', status: 'CLOSED' }
  ],
  budgetLines: [
    { budgetLineId: 'works', currency: 'ZAR', plannedAmountMinor: 10_000 }
  ],
  costRecords: [
    { costId: 'commit-1', budgetLineId: 'works', kind: 'COMMITMENT', amountMinor: 3_000 },
    { costId: 'actual-1', budgetLineId: 'works', kind: 'ACTUAL', amountMinor: 2_500 }
  ]
});

test('builds a read-only project progress snapshot with overdue work and pending reviews', () => {
  const report = buildProjectStatusReport({ project: project(), asOf: 2_000 });
  assert.equal(report.ok, true);
  assert.deepEqual(report.project, {
    projectId: 'project-1', name: 'Clinic build', status: 'ACTIVE', version: 7
  });
  assert.equal(report.progress.total, 6);
  assert.equal(report.progress.DONE, 1);
  assert.equal(report.progress.BLOCKED, 1);
  assert.equal(report.progress.overdueCount, 2);
  assert.equal(report.progress.pendingReviewCount, 1);
  assert.equal(report.progress.completionPercent, 20);
  assert.deepEqual(report.progress.overdueWorkItemIds, ['build', 'permit']);
});

test('reports budget totals without mixing commitments and actual spending', () => {
  const report = buildProjectStatusReport({ project: project(), asOf: 2_000 });
  assert.deepEqual(report.budget, {
    currency: 'ZAR',
    plannedMinor: 10_000,
    committedMinor: 3_000,
    actualMinor: 2_500,
    remainingAgainstActualMinor: 7_500,
    approvedBaseline: null
  });
});

test('surfaces open risks, serious issues and attention flags without making decisions', () => {
  const report = buildProjectStatusReport({ project: project(), asOf: 2_000 });
  assert.equal(report.risks.openCount, 2);
  assert.equal(report.risks.open[0].riskId, 'risk-high');
  assert.equal(report.risks.open[0].exposureScore, 20);
  assert.equal(report.issues.openCount, 2);
  assert.equal(report.issues.bySeverity.CRITICAL, 1);
  assert.deepEqual(report.attention.map((item) => item.code), [
    'WORK_BLOCKED', 'WORK_OVERDUE', 'REVIEW_PENDING',
    'OPEN_RISKS', 'CRITICAL_ISSUES', 'HIGH_ISSUES'
  ]);
});

test('includes a schedule forecast only when every work item has a valid duration', () => {
  const input = project();
  input.workItems = input.workItems.slice(0, 2);
  const report = buildProjectStatusReport({ project: input, asOf: 2_000 });
  assert.equal(report.ok, true);
  assert.equal(report.schedule.projectDurationDays, 7);
  assert.deepEqual(report.schedule.criticalWorkItemIds, ['design', 'build']);
});

test('does not invent a schedule when duration information is incomplete', () => {
  const report = buildProjectStatusReport({ project: project(), asOf: 2_000 });
  assert.equal(report.ok, true);
  assert.equal(report.schedule, null);
});

test('rejects invalid project, risk, issue, budget and cost records', () => {
  assert.equal(buildProjectStatusReport({ project: null, asOf: 1 }).code,
    'PROJECT_STATUS_REPORT_INPUT_INVALID');
  const invalidRisk = project();
  invalidRisk.risks[0].likelihood = 8;
  assert.equal(buildProjectStatusReport({ project: invalidRisk, asOf: 2_000 }).code,
    'PROJECT_STATUS_REPORT_RISK_DATA_INVALID');
  const invalidIssue = project();
  invalidIssue.issues[0].severity = 'EXTREME';
  assert.equal(buildProjectStatusReport({ project: invalidIssue, asOf: 2_000 }).code,
    'PROJECT_STATUS_REPORT_ISSUE_DATA_INVALID');
  const invalidBudget = project();
  invalidBudget.budgetLines.push({
    budgetLineId: 'other', currency: 'USD', plannedAmountMinor: 100
  });
  assert.equal(buildProjectStatusReport({ project: invalidBudget, asOf: 2_000 }).code,
    'PROJECT_STATUS_REPORT_BUDGET_DATA_INVALID');
  const invalidCost = project();
  invalidCost.costRecords[0].budgetLineId = 'missing';
  assert.equal(buildProjectStatusReport({ project: invalidCost, asOf: 2_000 }).code,
    'PROJECT_STATUS_REPORT_COST_DATA_INVALID');
});

test('handles an empty project without division errors', () => {
  const input = project();
  input.workItems = [];
  input.risks = [];
  input.issues = [];
  input.budgetLines = [];
  input.costRecords = [];
  const report = buildProjectStatusReport({ project: input, asOf: 2_000 });
  assert.equal(report.ok, true);
  assert.equal(report.progress.completionPercent, 0);
  assert.equal(report.schedule, null);
});


test('compares actual and committed costs with the approved budget baseline by line', () => {
  const input = project();
  input.budgetBaselines = [{
    baselineId: 'budget-v1',
    approvalRef: 'approval-1',
    currency: 'ZAR',
    status: 'CURRENT',
    lines: [{ budgetLineId: 'works', approvedAmountMinor: 9_000 }]
  }];
  const report = buildProjectStatusReport({ project: input, asOf: 2_000 });
  assert.equal(report.ok, true);
  assert.deepEqual(report.budget.approvedBaseline, {
    baselineId: 'budget-v1',
    approvedMinor: 9_000,
    actualVarianceMinor: -6_500,
    committedVarianceMinor: -6_000,
    lines: [{
      budgetLineId: 'works',
      approvedAmountMinor: 9_000,
      actualMinor: 2_500,
      committedMinor: 3_000,
      actualVarianceMinor: -6_500,
      committedVarianceMinor: -6_000
    }]
  });
});

test('flags actual spending and commitments above the approved budget without choosing an action', () => {
  const input = project();
  input.costRecords = [
    { costId: 'actual-1', budgetLineId: 'works', kind: 'ACTUAL', amountMinor: 10_000 },
    { costId: 'commit-1', budgetLineId: 'works', kind: 'COMMITMENT', amountMinor: 11_000 }
  ];
  input.budgetBaselines = [{
    baselineId: 'budget-v1', approvalRef: 'approval-1',
    currency: 'ZAR', status: 'CURRENT',
    lines: [{ budgetLineId: 'works', approvedAmountMinor: 9_000 }]
  }];
  const report = buildProjectStatusReport({ project: input, asOf: 2_000 });
  assert.equal(report.ok, true);
  assert.equal(report.budget.approvedBaseline.actualVarianceMinor, 1_000);
  assert.equal(report.budget.approvedBaseline.committedVarianceMinor, 2_000);
  assert.deepEqual(report.attention.slice(-2), [
    { code: 'BUDGET_ACTUAL_OVER_APPROVED', amountMinor: 1_000 },
    { code: 'BUDGET_COMMITMENTS_OVER_APPROVED', amountMinor: 2_000 }
  ]);
});

test('rejects incomplete, duplicate or competing current budget baselines', () => {
  const input = project();
  const valid = {
    baselineId: 'budget-v1', approvalRef: 'approval-1',
    currency: 'ZAR', status: 'CURRENT',
    lines: [{ budgetLineId: 'works', approvedAmountMinor: 9_000 }]
  };
  input.budgetBaselines = [{ ...valid, lines: [] }];
  assert.equal(buildProjectStatusReport({ project: input, asOf: 2_000 }).code,
    'PROJECT_STATUS_REPORT_BUDGET_BASELINE_INVALID');
  input.budgetBaselines = [
    valid,
    { ...valid, baselineId: 'budget-v2', approvalRef: 'approval-2' }
  ];
  assert.equal(buildProjectStatusReport({ project: input, asOf: 2_000 }).code,
    'PROJECT_STATUS_REPORT_BUDGET_BASELINE_INVALID');
});
