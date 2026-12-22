/**
 * Universal professional work lifecycle.
 *
 * Shared lifecycle stages apply across professions. Specialist workflows may
 * add detail, but cannot remove authorisation, evidence, quality, review,
 * approval or change-control safeguards. This module models work; it does not
 * execute work or grant authority.
 */

export const PROFESSIONAL_WORK_STATUSES = Object.freeze([
  'NOT_STARTED',
  'IN_PROGRESS',
  'BLOCKED',
  'READY_FOR_REVIEW',
  'APPROVED',
  'COMPLETED',
  'DEFERRED',
  'NOT_APPLICABLE'
]);

export const PROFESSIONAL_WORK_LIFECYCLE = Object.freeze([
  {
    id: 'intake',
    name: 'Understand the request',
    purpose: 'Establish the intended outcome, people affected, urgency and context.',
    requiredInputs: ['purpose'],
    outputs: ['request summary', 'intended outcome', 'urgency and impact'],
    gate: 'The request is understood well enough to define the next safe step.'
  },
  {
    id: 'mandate',
    name: 'Confirm scope and responsibility',
    purpose: 'Identify who owns the work, who may decide, and what is in or out of scope.',
    requiredInputs: ['decisionOwner'],
    outputs: ['scope', 'exclusions', 'responsibility and authority map'],
    gate: 'Authority and consent are confirmed before any consequential action.'
  },
  {
    id: 'requirements',
    name: 'Agree requirements',
    purpose: 'Define needs, constraints, dependencies and what acceptable work looks like.',
    requiredInputs: ['requirements'],
    outputs: ['requirements register', 'acceptance criteria', 'constraints'],
    gate: 'Material requirements and acceptance criteria are clear or explicitly marked open.'
  },
  {
    id: 'evidence',
    name: 'Gather and check information',
    purpose: 'Collect source material and distinguish verified facts from assumptions.',
    requiredInputs: ['evidence'],
    outputs: ['evidence register', 'source and date details', 'information gaps'],
    gate: 'Important evidence is traceable; gaps and conflicts are visible.'
  },
  {
    id: 'analysis',
    name: 'Analyse and consider options',
    purpose: 'Assess the information, methods, options, uncertainty and likely consequences.',
    requiredInputs: [],
    outputs: ['analysis', 'options', 'assumptions and limitations'],
    gate: 'Material assumptions, uncertainty and risks are disclosed.'
  },
  {
    id: 'planning',
    name: 'Plan the work',
    purpose: 'Set out steps, owners, resources, timing, dependencies and risk controls.',
    requiredInputs: [],
    outputs: ['work plan', 'owners and milestones', 'risk and dependency plan'],
    gate: 'The plan is proportionate and responsibilities are understood.'
  },
  {
    id: 'execution-support',
    name: 'Support the work',
    purpose: 'Prepare or carry out approved work through verified tools and authorised people.',
    requiredInputs: [],
    outputs: ['work products', 'activity record', 'exceptions and blockers'],
    gate: 'Execution requires a verified capability, valid permission and any required explicit approval.'
  },
  {
    id: 'quality',
    name: 'Check quality and requirements',
    purpose: 'Check completeness, accuracy, safety, standards and acceptance criteria.',
    requiredInputs: [],
    outputs: ['quality checks', 'test or inspection evidence', 'open defects'],
    gate: 'Required checks are recorded and unresolved defects are visible.'
  },
  {
    id: 'professional-review',
    name: 'Obtain competent review',
    purpose: 'Route work to the responsible competent reviewer where the work requires it.',
    requiredInputs: ['reviewer'],
    outputs: ['review comments', 'review decision', 'required corrections'],
    gate: 'Regulated or specialist sign-off is performed only by an appropriately qualified and authorised person.',
    protected: true
  },
  {
    id: 'approval',
    name: 'Obtain approval',
    purpose: 'Obtain the decision of the person accountable for accepting or releasing the work.',
    requiredInputs: ['approver'],
    outputs: ['approval record', 'conditions or rejection reasons'],
    gate: 'Approval is explicit, attributable and tied to the exact version being approved.',
    protected: true
  },
  {
    id: 'delivery',
    name: 'Deliver and hand over',
    purpose: 'Provide the approved result through the agreed and authorised route.',
    requiredInputs: [],
    outputs: ['delivered work', 'handover details', 'receipt or reference where available'],
    gate: 'External submission, publication, commitment or handover is not implied by draft completion.',
    protected: true
  },
  {
    id: 'records',
    name: 'Keep records and report',
    purpose: 'Preserve decisions, evidence, versions, outcomes and outstanding actions.',
    requiredInputs: [],
    outputs: ['decision log', 'version history', 'evidence and outcome record'],
    gate: 'Records are attributable, appropriately protected and traceable.'
  },
  {
    id: 'follow-up',
    name: 'Follow up and improve',
    purpose: 'Track outcomes, maintenance, deadlines, feedback and lessons.',
    requiredInputs: [],
    outputs: ['follow-up actions', 'monitoring plan', 'lessons and improvement proposals'],
    gate: 'Outstanding obligations and next owners are visible.'
  }
]);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const hasValue = (value) => typeof value === 'string' ? value.trim().length > 0 :
  (typeof value === 'number' ? Number.isFinite(value) : Array.isArray(value) && value.length > 0);

function taskValue(task, key) {
  if (!isRecord(task)) return undefined;
  return task[key];
}

/**
 * Build a proportionate lifecycle map. All stages are represented so work is
 * traceable; callers may mark genuinely irrelevant stages NOT_APPLICABLE.
 * No stage is automatically approved or completed.
 */
export function buildProfessionalWorkLifecycle(task = {}, professionalContext = {}) {
  const requirements = Array.isArray(task.requirements) ? task.requirements : [];
  const evidence = Array.isArray(task.evidence) ? task.evidence : [];
  const complexity = ['LOW', 'MODERATE', 'HIGH', 'CRITICAL'].includes(task.complexity)
    ? task.complexity
    : 'UNASSESSED';
  const specialistNeedsReview = Boolean(
    professionalContext.professionalSpecialistProfile?.requiresCompetentReview ||
    professionalContext.specialistReviewRequirements?.competentProfessionalReviewRequired
  );
  const stages = PROFESSIONAL_WORK_LIFECYCLE.map((definition, index) => {
    const missingInputs = definition.requiredInputs.filter((key) => {
      if (key === 'requirements') return requirements.length === 0;
      if (key === 'evidence') return evidence.length === 0;
      return !hasValue(taskValue(task, key));
    });
    return Object.freeze({
      ...definition,
      order: index + 1,
      status: 'NOT_STARTED',
      missingInputs: Object.freeze(missingInputs),
      readiness: missingInputs.length ? 'INPUTS_MISSING' : 'NOT_ASSESSED',
      reviewRequired: definition.id === 'professional-review'
        ? specialistNeedsReview || Boolean(task.reviewRequired)
        : Boolean(definition.protected),
      completionRequiresEvidence: !['intake', 'mandate'].includes(definition.id),
      executionAuthority: 'NONE'
    });
  });

  return Object.freeze({
    version: 1,
    status: 'NOT_STARTED',
    complexity,
    proportionalityRule: 'Use only stages relevant to the task, but never bypass a required safeguard. Mark a stage NOT_APPLICABLE only with a recorded reason.',
    stages: Object.freeze(stages),
    nonNegotiableGates: Object.freeze([
      'No external action without verified capability, valid permission and required explicit approval.',
      'No regulated or accountable professional sign-off by the assistant.',
      'No approval or completion status without an attributable decision and supporting record.',
      'No silent change to approved scope, requirements, records, responsibilities or permissions.',
      'Keep facts, assumptions, estimates and unverified information distinct.'
    ]),
    changeControl: Object.freeze({
      required: true,
      method: 'PROPOSE_REVIEW_AND_EXPLICITLY_APPROVE',
      preserveApprovedVersion: true
    }),
    executionAuthority: 'NONE'
  });
}

/**
 * Validate a proposed stage transition. This returns a proposed next state;
 * persistence and any real-world action remain the caller's responsibility.
 */
export function transitionProfessionalWorkStage(lifecycle, stageId, nextStatus, evidence = {}) {
  if (!isRecord(lifecycle) || !Array.isArray(lifecycle.stages)) {
    return { ok: false, code: 'PROFESSIONAL_LIFECYCLE_INVALID' };
  }
  if (!PROFESSIONAL_WORK_STATUSES.includes(nextStatus)) {
    return { ok: false, code: 'PROFESSIONAL_WORK_STATUS_INVALID' };
  }
  const index = lifecycle.stages.findIndex((stage) => stage.id === stageId);
  if (index < 0) return { ok: false, code: 'PROFESSIONAL_WORK_STAGE_NOT_FOUND' };
  const current = lifecycle.stages[index];
  if (!isRecord(evidence)) return { ok: false, code: 'PROFESSIONAL_WORK_TRANSITION_EVIDENCE_INVALID' };
  const terminal = new Set(['APPROVED', 'COMPLETED', 'NOT_APPLICABLE']);
  const dependencies = {
    mandate: ['intake'],
    requirements: ['mandate'],
    evidence: ['requirements'],
    analysis: ['evidence'],
    planning: ['analysis'],
    'execution-support': ['planning'],
    quality: ['execution-support'],
    'professional-review': ['quality'],
    approval: ['professional-review'],
    delivery: ['approval'],
    records: ['delivery'],
    'follow-up': ['records']
  };
  if (['IN_PROGRESS', 'READY_FOR_REVIEW', 'APPROVED', 'COMPLETED'].includes(nextStatus)) {
    const required = dependencies[current.id] || [];
    const unfinished = required.filter((id) => {
      const prerequisite = lifecycle.stages.find((stage) => stage.id === id);
      return prerequisite && !terminal.has(prerequisite.status);
    });
    if (unfinished.length) {
      return { ok: false, code: 'PROFESSIONAL_WORK_DEPENDENCIES_NOT_CLOSED', details: unfinished };
    }
  }
  const unresolvedInputs = (current.missingInputs || []).filter((key) => !hasValue(evidence[key]));
  if (nextStatus === 'READY_FOR_REVIEW' &&
      (current.status !== 'IN_PROGRESS' || unresolvedInputs.length)) {
    return {
      ok: false,
      code: unresolvedInputs.length ? 'PROFESSIONAL_WORK_STAGE_INPUTS_MISSING' : 'PROFESSIONAL_WORK_STAGE_NOT_IN_PROGRESS',
      details: unresolvedInputs
    };
  }
  if (nextStatus === 'APPROVED' &&
      (current.status !== 'READY_FOR_REVIEW' || !hasValue(evidence.approver) ||
       !hasValue(evidence.approvalRecord) || !hasValue(evidence.version))) {
    return { ok: false, code: 'ATTRIBUTABLE_VERSIONED_APPROVAL_REQUIRED' };
  }
  if (nextStatus === 'COMPLETED') {
    if (!hasValue(evidence.completedBy) || !hasValue(evidence.completionRecord)) {
      return { ok: false, code: 'COMPLETION_EVIDENCE_REQUIRED' };
    }
    if (current.protected && current.status !== 'APPROVED') {
      return { ok: false, code: 'PROTECTED_STAGE_APPROVAL_REQUIRED' };
    }
    if (!current.protected && !['IN_PROGRESS', 'APPROVED'].includes(current.status)) {
      return { ok: false, code: 'PROFESSIONAL_WORK_STAGE_NOT_READY_TO_COMPLETE' };
    }
  }
  if (nextStatus === 'NOT_APPLICABLE' && !hasValue(evidence.reason)) {
    return { ok: false, code: 'NOT_APPLICABLE_REASON_REQUIRED' };
  }
  if (nextStatus === 'NOT_APPLICABLE' && current.id === 'professional-review' && current.reviewRequired) {
    return { ok: false, code: 'COMPETENT_PROFESSIONAL_REVIEW_CANNOT_BE_BYPASSED' };
  }
  if (current.id === 'execution-support' && nextStatus === 'IN_PROGRESS' &&
      (!hasValue(evidence.verifiedCapability) || !hasValue(evidence.permissionRecord) ||
       (evidence.approvalRequired === true && !hasValue(evidence.approvalRecord)))) {
    return { ok: false, code: 'VERIFIED_CAPABILITY_PERMISSION_AND_REQUIRED_APPROVAL_NEEDED' };
  }
  if (nextStatus === 'IN_PROGRESS' && current.status !== 'NOT_STARTED' &&
      !['BLOCKED', 'DEFERRED'].includes(current.status)) {
    return { ok: false, code: 'PROFESSIONAL_WORK_STAGE_TRANSITION_INVALID' };
  }
  if (current.id === 'delivery' && nextStatus === 'IN_PROGRESS') {
    const approvalStage = lifecycle.stages.find((stage) => stage.id === 'approval');
    if (!approvalStage || approvalStage.status !== 'APPROVED') {
      return { ok: false, code: 'EXPLICIT_WORK_APPROVAL_REQUIRED_BEFORE_DELIVERY' };
    }
  }
  const stages = lifecycle.stages.map((stage, stageIndex) => stageIndex === index
    ? Object.freeze({
        ...stage,
        status: nextStatus,
        missingInputs: nextStatus === 'READY_FOR_REVIEW' ? Object.freeze([]) : stage.missingInputs,
        readiness: nextStatus === 'READY_FOR_REVIEW' ? 'INPUTS_CONFIRMED' : stage.readiness,
        transitionEvidence: Object.freeze({ ...evidence })
      })
    : stage);
  return {
    ok: true,
    status: 'PROPOSED_TRANSITION',
    lifecycle: Object.freeze({ ...lifecycle, stages: Object.freeze(stages) }),
    executionAuthority: 'NONE'
  };
}
