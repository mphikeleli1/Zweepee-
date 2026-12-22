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
  const completed = packages.filter((item) =>
    ['COMPLETED', 'APPROVED'].includes(item.status)).length;
  const next = inProgress[0] || unstarted[0] || openPackages[0] || null;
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
      workPackageId: text(next.id, 80),
      instruction: text(next.instruction),
      expectedOutput: text(next.output)
    } : null,
    blockers,
    missingEvidence,
    decisionsToMake: decisions,
    risks,
    expectedDeliverables: outputs,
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
