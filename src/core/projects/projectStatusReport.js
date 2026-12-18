import { calculateProjectSchedule } from './scheduleEngine.js';

const WORK_STATUSES = new Set([
  'NOT_STARTED', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'DONE', 'CANCELLED'
]);
const ISSUE_SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);
const validId = (value) => typeof value === 'string' && /^[A-Za-z0-9:_-]{1,128}$/.test(value);
const validAmount = (value) => Number.isSafeInteger(value) && value >= 0;
const sumSafe = (values) => {
  let total = 0;
  for (const value of values) {
    total += value;
    if (!Number.isSafeInteger(total)) return null;
  }
  return total;
};

/**
 * Build a read-only, deterministic project status snapshot.
 * This reports recorded facts; it does not judge professional quality,
 * predict unrecorded costs, or recommend project decisions.
 */
export function buildProjectStatusReport({ project, asOf } = {}) {
  if (!project || project.schemaVersion !== 1 || !validId(project.projectId) ||
      !validId(project.workspaceId) || !Number.isSafeInteger(project.version) ||
      project.version < 1 || typeof project.name !== 'string' ||
      !Number.isSafeInteger(asOf) || asOf < 0) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_INPUT_INVALID' };
  }

  const workItems = Array.isArray(project.workItems) ? project.workItems : [];
  const risks = Array.isArray(project.risks) ? project.risks : [];
  const issues = Array.isArray(project.issues) ? project.issues : [];
  const budgetLines = Array.isArray(project.budgetLines) ? project.budgetLines : [];
  const costRecords = Array.isArray(project.costRecords) ? project.costRecords : [];

  if (workItems.some((item) => !item || !validId(item.workItemId) ||
      !WORK_STATUSES.has(item.status) ||
      (item.dueAt != null && (!Number.isSafeInteger(item.dueAt) || item.dueAt < 0)))) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_WORK_DATA_INVALID' };
  }
  if (risks.some((risk) => !risk || !validId(risk.riskId) ||
      !Number.isSafeInteger(risk.likelihood) || risk.likelihood < 1 || risk.likelihood > 5 ||
      !Number.isSafeInteger(risk.impact) || risk.impact < 1 || risk.impact > 5)) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_RISK_DATA_INVALID' };
  }
  if (issues.some((issue) => !issue || !validId(issue.issueId) ||
      !ISSUE_SEVERITIES.has(issue.severity) || typeof issue.status !== 'string')) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_ISSUE_DATA_INVALID' };
  }

  const counts = Object.fromEntries([...WORK_STATUSES].map((status) => [status, 0]));
  for (const item of workItems) counts[item.status] += 1;
  const progressDenominator = workItems.length - counts.CANCELLED;
  const completionPercent = progressDenominator > 0
    ? Math.round((counts.DONE / progressDenominator) * 100)
    : 0;
  const overdue = workItems.filter((item) =>
    item.dueAt != null && item.dueAt < asOf && !['DONE', 'CANCELLED'].includes(item.status));
  const pendingReviews = workItems.filter((item) => item.review?.status === 'PENDING');
  const openRisks = risks.filter((risk) => risk.status === 'OPEN')
    .map((risk) => ({
      riskId: risk.riskId,
      title: risk.title,
      likelihood: risk.likelihood,
      impact: risk.impact,
      exposureScore: risk.likelihood * risk.impact
    }))
    .sort((a, b) => b.exposureScore - a.exposureScore || a.riskId.localeCompare(b.riskId));
  const openIssues = issues.filter((issue) => issue.status === 'OPEN');
  const issuesBySeverity = Object.fromEntries([...ISSUE_SEVERITIES].map((severity) => [
    severity, openIssues.filter((issue) => issue.severity === severity).length
  ]));

  if (budgetLines.some((line) => !line || !validId(line.budgetLineId) ||
      !/^[A-Z]{3}$/.test(line.currency || '') || !validAmount(line.plannedAmountMinor))) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_BUDGET_DATA_INVALID' };
  }
  const currencies = new Set(budgetLines.map((line) => line.currency));
  if (currencies.size > 1) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_BUDGET_DATA_INVALID' };
  }
  const budgetLineIds = new Set(budgetLines.map((line) => line.budgetLineId));
  if (costRecords.some((cost) => !cost || !validId(cost.costId) ||
      !budgetLineIds.has(cost.budgetLineId) || !['COMMITMENT', 'ACTUAL'].includes(cost.kind) ||
      !validAmount(cost.amountMinor))) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_COST_DATA_INVALID' };
  }
  const plannedMinor = sumSafe(budgetLines.map((line) => line.plannedAmountMinor));
  const committedMinor = sumSafe(costRecords.filter((cost) => cost.kind === 'COMMITMENT').map((cost) => cost.amountMinor));
  const actualMinor = sumSafe(costRecords.filter((cost) => cost.kind === 'ACTUAL').map((cost) => cost.amountMinor));
  if ([plannedMinor, committedMinor, actualMinor].some((value) => value === null)) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_AMOUNT_OVERFLOW' };
  }

  const budgetBaselines = Array.isArray(project.budgetBaselines) ? project.budgetBaselines : [];
  const currentBaselines = budgetBaselines.filter((baseline) => baseline?.status === 'CURRENT');
  if (currentBaselines.length > 1) {
    return { ok: false, code: 'PROJECT_STATUS_REPORT_BUDGET_BASELINE_INVALID' };
  }
  let budgetBaseline = null;
  if (currentBaselines.length === 1) {
    const baseline = currentBaselines[0];
    if (!validId(baseline.baselineId) || !validId(baseline.approvalRef) ||
        !Array.isArray(baseline.lines) || baseline.lines.length !== budgetLines.length ||
        !budgetLines.length || baseline.currency !== (currencies.size ? [...currencies][0] : null)) {
      return { ok: false, code: 'PROJECT_STATUS_REPORT_BUDGET_BASELINE_INVALID' };
    }
    const seenBaselineLines = new Set();
    const varianceLines = [];
    for (const entry of baseline.lines) {
      if (!entry || !validId(entry.budgetLineId) ||
          !budgetLineIds.has(entry.budgetLineId) ||
          !validAmount(entry.approvedAmountMinor) ||
          seenBaselineLines.has(entry.budgetLineId)) {
        return { ok: false, code: 'PROJECT_STATUS_REPORT_BUDGET_BASELINE_INVALID' };
      }
      seenBaselineLines.add(entry.budgetLineId);
      const actualForLine = sumSafe(costRecords.filter((cost) =>
        cost.budgetLineId === entry.budgetLineId && cost.kind === 'ACTUAL'
      ).map((cost) => cost.amountMinor));
      const committedForLine = sumSafe(costRecords.filter((cost) =>
        cost.budgetLineId === entry.budgetLineId && cost.kind === 'COMMITMENT'
      ).map((cost) => cost.amountMinor));
      if (actualForLine === null || committedForLine === null) {
        return { ok: false, code: 'PROJECT_STATUS_REPORT_AMOUNT_OVERFLOW' };
      }
      varianceLines.push({
        budgetLineId: entry.budgetLineId,
        approvedAmountMinor: entry.approvedAmountMinor,
        actualMinor: actualForLine,
        committedMinor: committedForLine,
        actualVarianceMinor: actualForLine - entry.approvedAmountMinor,
        committedVarianceMinor: committedForLine - entry.approvedAmountMinor
      });
    }
    if (seenBaselineLines.size !== budgetLines.length) {
      return { ok: false, code: 'PROJECT_STATUS_REPORT_BUDGET_BASELINE_INVALID' };
    }
    const approvedMinor = sumSafe(varianceLines.map((line) => line.approvedAmountMinor));
    if (approvedMinor === null) return { ok: false, code: 'PROJECT_STATUS_REPORT_AMOUNT_OVERFLOW' };
    const actualVarianceMinor = actualMinor - approvedMinor;
    const committedVarianceMinor = committedMinor - approvedMinor;
    budgetBaseline = {
      baselineId: baseline.baselineId,
      approvedMinor,
      actualVarianceMinor,
      committedVarianceMinor,
      lines: varianceLines
    };
  }

  const attention = [];
  if (counts.BLOCKED) attention.push({ code: 'WORK_BLOCKED', count: counts.BLOCKED });
  if (overdue.length) attention.push({ code: 'WORK_OVERDUE', count: overdue.length });
  if (pendingReviews.length) attention.push({ code: 'REVIEW_PENDING', count: pendingReviews.length });
  if (openRisks.length) attention.push({ code: 'OPEN_RISKS', count: openRisks.length });
  if (issuesBySeverity.CRITICAL) attention.push({ code: 'CRITICAL_ISSUES', count: issuesBySeverity.CRITICAL });
  if (issuesBySeverity.HIGH) attention.push({ code: 'HIGH_ISSUES', count: issuesBySeverity.HIGH });
  if (budgetBaseline?.actualVarianceMinor > 0) attention.push({ code: 'BUDGET_ACTUAL_OVER_APPROVED', amountMinor: budgetBaseline.actualVarianceMinor });
  if (budgetBaseline?.committedVarianceMinor > 0) attention.push({ code: 'BUDGET_COMMITMENTS_OVER_APPROVED', amountMinor: budgetBaseline.committedVarianceMinor });

  let schedule = null;
  const scheduleReady = workItems.length > 0 &&
    workItems.every((item) => Number.isSafeInteger(item.durationDays) && item.durationDays >= 1);
  if (scheduleReady) {
    const startAt = Number.isSafeInteger(project.plannedStartAt) ? project.plannedStartAt : asOf;
    const calculated = calculateProjectSchedule({ workItems, projectStartAt: startAt });
    if (!calculated.ok) return calculated;
    schedule = {
      calendar: calculated.calendar,
      projectStartAt: calculated.projectStartAt,
      projectFinishAt: calculated.projectFinishAt,
      projectDurationDays: calculated.projectDurationDays,
      criticalWorkItemIds: calculated.criticalPath
    };
  }

  return {
    ok: true,
    reportVersion: 1,
    asOf,
    project: {
      projectId: project.projectId,
      name: project.name,
      status: project.status,
      version: project.version
    },
    progress: {
      total: workItems.length,
      ...counts,
      completionPercent,
      overdueCount: overdue.length,
      overdueWorkItemIds: overdue.map((item) => item.workItemId),
      pendingReviewCount: pendingReviews.length
    },
    budget: {
      currency: currencies.size ? [...currencies][0] : null,
      plannedMinor,
      committedMinor,
      actualMinor,
      remainingAgainstActualMinor: plannedMinor - actualMinor,
      approvedBaseline: budgetBaseline
    },
    risks: { openCount: openRisks.length, open: openRisks },
    issues: { openCount: openIssues.length, bySeverity: issuesBySeverity },
    attention,
    schedule
  };
}
