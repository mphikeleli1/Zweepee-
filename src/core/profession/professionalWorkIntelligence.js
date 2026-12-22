/**
 * Professional operating intelligence.
 *
 * Produces a concise, evidence-led operating brief from a professional's
 * active work record. It organises known information; it does not invent
 * deadlines, commitments, status, authority or professional conclusions.
 */
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, limit = 500) => typeof value === 'string' && value.trim()
  ? value.trim().slice(0, limit) : null;
const strings = (value, limit = 20) => Array.isArray(value)
  ? value.map((item) => text(item, 500)).filter(Boolean).slice(0, limit) : [];

export function buildProfessionalOperatingBrief(workRecord = {}, options = {}) {
  if (!isRecord(workRecord) || !isRecord(workRecord.workSystem)) {
    return { ok: false, code: 'PROFESSIONAL_WORK_RECORD_INVALID' };
  }
  const system = workRecord.workSystem;
  const packages = Array.isArray(system.workPackages) ? system.workPackages : [];
  const openPackages = packages.filter((item) =>
    isRecord(item) && !['COMPLETED', 'APPROVED', 'NOT_APPLICABLE'].includes(item.status));
  const blockers = openPackages.filter((item) =>
    item.status === 'BLOCKED' || item.blocked === true).map((item) => ({
      workPackageId: item.id, issue: text(item.blocker || item.instruction)
    }));
  const inProgress = openPackages.filter((item) => item.status === 'IN_PROGRESS');
  const unstarted = openPackages.filter((item) => item.status === 'NOT_STARTED');
  const risks = Array.isArray(system.riskRegister) ? system.riskRegister
    .filter((item) => isRecord(item) && item.status !== 'CLOSED')
    .slice(0, 12).map((item) => ({
      risk: text(item.risk), status: text(item.status) || 'UNASSESSED'
    })) : [];
  const missingEvidence = openPackages.filter((item) =>
    item.evidenceRequired === true && !(Array.isArray(item.evidence) && item.evidence.length))
    .map((item) => ({ workPackageId: item.id, work: text(item.instruction) }));
  const decisions = openPackages.filter((item) => item.decisionRequired === true)
    .slice(0, 12).map((item) => ({
      workPackageId: item.id, decision: text(item.instruction)
    }));
  const outputs = strings(system.expectedDeliverables, 20);
  const actions = Array.isArray(workRecord.actions) ? workRecord.actions : [];
  const decisionsLog = Array.isArray(workRecord.decisions) ? workRecord.decisions : [];
  const now = Number.isFinite(options.now) ? options.now : Date.now();
  const openActions = actions.filter((item) => isRecord(item) && !['DONE', 'CANCELLED'].includes(item.status));
  const overdueActions = openActions.filter((item) => Number.isFinite(item.dueAt) && item.dueAt < now);
  const dueSoonActions = openActions.filter((item) =>
    Number.isFinite(item.dueAt) && item.dueAt >= now && item.dueAt <= now + 7 * 24 * 60 * 60 * 1000
  );
  const dueWithin24Hours = openActions.filter((item) =>
    Number.isFinite(item.dueAt) && item.dueAt >= now && item.dueAt <= now + 24 * 60 * 60 * 1000
  );
  const pendingDecisions = decisionsLog.filter((item) => isRecord(item) && !['DECIDED', 'WITHDRAWN'].includes(item.status));
  const pendingChanges = (Array.isArray(workRecord.changeRequests) ? workRecord.changeRequests : [])
    .filter((item) => isRecord(item) && item.status === 'AWAITING_EXPLICIT_CONFIRMATION');
  const qualityReviews = Array.isArray(workRecord.qualityReviews) ? workRecord.qualityReviews : [];
  const latestQualityReview = qualityReviews[qualityReviews.length - 1] || null;
  const latestMeeting = Array.isArray(workRecord.meetings) ? workRecord.meetings.slice(-1)[0] || null : null;
  const completed = packages.filter((item) =>
    ['COMPLETED', 'APPROVED'].includes(item.status)).length;
  const urgentAction = overdueActions[0] || dueWithin24Hours[0] || openActions.find((item) => item.priority === 'URGENT') ||
    openActions.find((item) => item.priority === 'HIGH') || null;
  const next = urgentAction
    ? { id: urgentAction.actionId, instruction: urgentAction.description, output: null }
    : inProgress[0] || unstarted[0] || openPackages[0] || null;
  const attentionItems = [
    ...overdueActions.slice(0, 10).map((item) => ({ type: 'OVERDUE_ACTION', id: item.actionId, description: item.description, dueAt: item.dueAt })),
    ...dueSoonActions.slice(0, 10).map((item) => ({ type: 'UPCOMING_ACTION', id: item.actionId, description: item.description, dueAt: item.dueAt })),
    ...blockers.slice(0, 10).map((item) => ({ type: 'BLOCKER', ...item })),
    ...pendingDecisions.slice(0, 10).map((item) => ({ type: 'DECISION_REQUIRED', id: item.decisionId, description: item.question })),
    ...missingEvidence.slice(0, 10).map((item) => ({ type: 'EVIDENCE_REQUIRED', ...item })),
    ...pendingChanges.slice(0, 10).map((item) => ({ type: 'CHANGE_CONFIRMATION_REQUIRED', id: item.changeId, description: item.description })),
    ...(latestQualityReview && !['NO_OBVIOUS_ISSUES_FOUND'].includes(latestQualityReview.status)
      ? [{ type: 'QUALITY_REVIEW_REQUIRED', productId: latestQualityReview.productId, status: latestQualityReview.status }]
      : [])
  ];
  const suppliedUpdates = Array.isArray(options.updates) ? options.updates
    .filter((item) => isRecord(item)).slice(-10).map((item) => ({
      text: text(item.text, 500), recordedAt: Number.isFinite(item.recordedAt) ? item.recordedAt : null
    })) : [];

  return {
    ok: true,
    schemaVersion: 1,
    generatedAt: Number.isFinite(options.now) ? options.now : null,
    profession: text(system.profession, 160),
    task: text(system.task?.summary, 500),
    progress: { completedPackages: completed, totalPackages: packages.length, openPackages: openPackages.length },
    nextBestStep: next ? {
      kind: urgentAction ? 'ACTION' : 'WORK_PACKAGE',
      workPackageId: urgentAction ? null : text(next.id, 80),
      actionId: urgentAction ? text(urgentAction.actionId, 80) : null,
      instruction: text(next.instruction),
      expectedOutput: text(next.output)
    } : null,
    blockers,
    missingEvidence,
    decisionsToMake: decisions,
    risks,
    expectedDeliverables: outputs,
    operatingRegisters: {
      openActions: openActions.length,
      overdueActions: overdueActions.length,
      dueWithin24Hours: dueWithin24Hours.length,
      dueWithinSevenDays: dueSoonActions.length,
      pendingDecisions: pendingDecisions.length,
      pendingChangeConfirmations: pendingChanges.length,
      recordedMeetings: Array.isArray(workRecord.meetings) ? workRecord.meetings.length : 0,
      knowledgeEntries: Array.isArray(workRecord.knowledge) ? workRecord.knowledge.length : 0,
      researchSources: Array.isArray(workRecord.researchSources) ? workRecord.researchSources.length : 0,
      handovers: Array.isArray(workRecord.handovers) ? workRecord.handovers.length : 0,
      practiceOperations: Array.isArray(workRecord.practiceOperations) ? workRecord.practiceOperations.length : 0,
      clientRecords: Array.isArray(workRecord.clientRecords) ? workRecord.clientRecords.length : 0
    },
    attentionItems,
    pendingDecisions,
    latestMeeting,
    latestQualityReview,
    recentUpdates: suppliedUpdates,
    operatingRules: [
      'Only show commitments and deadlines that are explicitly recorded.',
      'Separate confirmed facts from assumptions and professional judgement.',
      'Surface contradictions and missing information before consequential work.',
      'Do not mark work complete, approved or delivered without the required evidence and accountable human decision.',
      'Do not perform external actions without verified tools, permission and required approval.'
    ],
    status: blockers.length ? 'ATTENTION_REQUIRED'
      : missingEvidence.length ? 'EVIDENCE_REQUIRED'
      : openPackages.length ? 'WORK_ACTIVE'
      : 'NO_OPEN_WORK'
  };
}
