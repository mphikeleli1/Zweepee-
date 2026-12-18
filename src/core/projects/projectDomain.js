/**
 * Universal, provider-independent project domain kernel.
 *
 * This module validates and applies typed project commands. It does not interpret
 * natural language, persist records, send messages, call providers, or approve
 * external actions. Callers must supply an authoritative permission check.
 */
const ID = /^[A-Za-z0-9:_-]{1,128}$/;
const SLUG = /^[a-z][a-z0-9_:-]{1,95}$/;
const PROJECT_STATUSES = new Set(['PROPOSED','ACTIVE','PAUSED','CLOSING','COMPLETED','CANCELLED']);
const WORK_TYPES = new Set(['PHASE','WORK_PACKAGE','TASK','DELIVERABLE','MILESTONE']);
const WORK_STATUSES = new Set(['NOT_STARTED','IN_PROGRESS','BLOCKED','IN_REVIEW','DONE','CANCELLED']);
const RISK_LEVELS = new Set([1,2,3,4,5]);
const ISSUE_SEVERITIES = new Set(['LOW','MEDIUM','HIGH','CRITICAL']);
const ASSUMPTION_STATUSES = new Set(['OPEN','VALIDATED','INVALIDATED','SUPERSEDED']);

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const validId = (value) => typeof value === 'string' && ID.test(value);
const validText = (value, max = 2000) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const clone = (value) => JSON.parse(JSON.stringify(value));

function appendEvent(project, command, context, now, changes) {
  const event = {
    eventId: command.commandId,
    commandId: command.commandId,
    actorId: context.actorId,
    type: command.type,
    occurredAt: now,
    projectVersion: project.version + 1,
    fingerprint: JSON.stringify(command)
  };
  return {
    ...project,
    ...changes,
    version: project.version + 1,
    updatedAt: now,
    events: [...project.events, event]
  };
}

function hasDependencyCycle(items) {
  const byId = new Map(items.map((item) => [item.workItemId, item]));
  const visiting = new Set();
  const visited = new Set();
  function visit(id) {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;
    visiting.add(id);
    const item = byId.get(id);
    for (const dependencyId of item?.dependsOn || []) {
      if (visit(dependencyId)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  }
  return items.some((item) => visit(item.workItemId));
}

export function createProjectRecord({
  projectId, workspaceId, ownerActorId, profileId, name, objective, now = Date.now()
} = {}) {
  if (![projectId, workspaceId, ownerActorId].every(validId)) return fail('PROJECT_IDENTITY_INVALID');
  if (!SLUG.test(profileId || '')) return fail('PROJECT_PROFILE_INVALID');
  if (!validText(name, 160) || !validText(objective, 2000)) return fail('PROJECT_DESCRIPTION_INVALID');
  if (!Number.isSafeInteger(now) || now < 0) return fail('PROJECT_TIMESTAMP_INVALID');
  const project = {
    schemaVersion: 1,
    projectId,
    workspaceId,
    ownerActorId,
    profileId,
    name: name.trim(),
    objective: objective.trim(),
    status: 'PROPOSED',
    version: 1,
    createdAt: now,
    updatedAt: now,
    workItems: [],
    risks: [],
    assumptions: [],
    issues: [],
    decisions: [],
    changeRequests: [],
    resourceAssignments: [],
    budgetLines: [],
    costRecords: [],
    scheduleBaselines: [],
    budgetBaselines: [],
    evidenceRecords: [],
    procurementRequests: [],
    procurementBids: [],
    procurementAwards: [],
    events: [{
      eventId: projectId + ':created',
      commandId: projectId + ':created',
      actorId: ownerActorId,
      type: 'PROJECT_CREATED',
      occurredAt: now,
      projectVersion: 1,
      fingerprint: JSON.stringify({ projectId, workspaceId, ownerActorId, profileId, name: name.trim(), objective: objective.trim() })
    }]
  };
  return { ok: true, project };
}

/**
 * Apply one version-bound command. The supplied authorize function must query
 * authoritative organisation/project grants; caller-provided role labels are
 * deliberately ignored.
 */
export async function applyProjectCommand({ project, command, context, now = Date.now() } = {}) {
  if (!project || project.schemaVersion !== 1 || !validId(project.projectId) ||
      !validId(project.workspaceId) || !validId(project.ownerActorId) ||
      !Number.isSafeInteger(project.version) || !Array.isArray(project.events)) {
    return fail('PROJECT_RECORD_INVALID');
  }
  if (!command || !validId(command.commandId) || !validId(context?.actorId) ||
      !Number.isSafeInteger(command.expectedVersion) || !Number.isSafeInteger(now) || now < 0) {
    return fail('PROJECT_COMMAND_CONTEXT_INVALID');
  }
  // Additive fields default safely for encrypted project records created before
  // the evidence/procurement extension was introduced.
  project = {
    ...project,
    evidenceRecords: Array.isArray(project.evidenceRecords) ? project.evidenceRecords : [],
    budgetBaselines: Array.isArray(project.budgetBaselines) ? project.budgetBaselines : [],
    assumptions: Array.isArray(project.assumptions) ? project.assumptions : [],
    procurementRequests: Array.isArray(project.procurementRequests) ? project.procurementRequests : [],
    procurementBids: Array.isArray(project.procurementBids) ? project.procurementBids : [],
    procurementAwards: Array.isArray(project.procurementAwards) ? project.procurementAwards : []
  };
  const previous = project.events.find((event) => event.commandId === command.commandId);
  if (previous) {
    if (previous.actorId === context.actorId && previous.fingerprint === JSON.stringify(command)) {
      return { ok: true, duplicate: true, project };
    }
    return fail('PROJECT_COMMAND_ID_REUSED');
  }
  if (command.expectedVersion !== project.version) return fail('PROJECT_VERSION_CONFLICT', { currentVersion: project.version });
  if (typeof context.authorize !== 'function') return fail('PROJECT_AUTHORITY_CHECK_REQUIRED');

  const permissionByType = {
    WORK_ITEM_CREATE: 'project.work.create',
    WORK_ITEM_STATUS_SET: 'project.work.update',
    WORK_ITEM_UPDATE: 'project.work.update',
    WORK_ITEM_REVIEW_REQUEST: 'project.work.review.request',
    WORK_ITEM_REVIEW_DECIDE: 'project.work.review.decide',
    DEPENDENCY_ADD: 'project.work.update',
    RISK_CREATE: 'project.risk.create',
    ASSUMPTION_RECORD: 'project.assumption.record',
    ASSUMPTION_STATUS_SET: 'project.assumption.update',
    ISSUE_CREATE: 'project.issue.create',
    DECISION_RECORD: 'project.decision.record',
    CHANGE_PROPOSE: 'project.change.propose',
    RESOURCE_ASSIGN: 'project.resource.assign',
    RESOURCE_ASSIGNMENT_RELEASE: 'project.resource.assign',
    BUDGET_LINE_CREATE: 'project.budget.plan',
    COST_RECORD: 'project.cost.record',
    SCHEDULE_BASELINE_SET: 'project.schedule.baseline',
    BUDGET_BASELINE_SET: 'project.budget.baseline',
    EVIDENCE_REGISTER: 'project.evidence.register',
    EVIDENCE_UNREGISTER: 'project.evidence.delete',
    PROCUREMENT_REQUEST_CREATE: 'project.procurement.plan',
    PROCUREMENT_BID_RECORD: 'project.procurement.evaluate',
    PROCUREMENT_AWARD_PROPOSE: 'project.procurement.award',
    PROJECT_ACTIVATE: 'project.lifecycle.activate',
    PROJECT_PAUSE: 'project.lifecycle.pause',
    PROJECT_RESUME: 'project.lifecycle.resume',
    PROJECT_CLOSE: 'project.lifecycle.close',
    PROJECT_COMPLETE: 'project.lifecycle.complete'
  };
  const permission = permissionByType[command.type];
  if (!permission) return fail('PROJECT_COMMAND_UNSUPPORTED');
  let authorized = false;
  try {
    authorized = await context.authorize({
      actorId: context.actorId, workspaceId: project.workspaceId,
      projectId: project.projectId, permission, command
    }) === true;
  } catch (_) {
    return fail('PROJECT_AUTHORITY_CHECK_UNAVAILABLE', { retrySafe: true });
  }
  if (!authorized) return fail('PROJECT_ACTION_NOT_AUTHORIZED', { permission });

  const changes = {};
  if (command.type === 'WORK_ITEM_CREATE') {
    const item = command.workItem;
    if (!item || !validId(item.workItemId) || !WORK_TYPES.has(item.type) ||
        !validText(item.title, 240) || !Array.isArray(item.dependsOn || []) ||
        (item.ownerActorId != null && !validId(item.ownerActorId)) ||
        (item.workstreamId != null && !SLUG.test(item.workstreamId)) ||
        (item.description != null && (typeof item.description !== 'string' || item.description.length > 2000)) ||
        (item.priority != null && !['LOW','NORMAL','HIGH','URGENT'].includes(item.priority)) ||
        (item.dueAt != null && (!Number.isSafeInteger(item.dueAt) || item.dueAt < 0))) {
      return fail('PROJECT_WORK_ITEM_INVALID');
    }
    if (project.workItems.some((existing) => existing.workItemId === item.workItemId)) return fail('PROJECT_WORK_ITEM_EXISTS');
    if (item.ownerActorId) {
      if (typeof context.isActorInWorkspace !== 'function') return fail('PROJECT_WORK_ASSIGNMENT_AUTHORITY_REQUIRED');
      let activeOwner = false;
      try { activeOwner = await context.isActorInWorkspace({ actorId: item.ownerActorId, workspaceId: project.workspaceId }) === true; }
      catch (_) { return fail('PROJECT_WORK_ASSIGNMENT_AUTHORITY_UNAVAILABLE', { retrySafe: true }); }
      if (!activeOwner) return fail('PROJECT_WORK_ASSIGNEE_NOT_IN_WORKSPACE');
    }
    const dependsOn = [...new Set(item.dependsOn || [])];
    if (dependsOn.some((id) => !project.workItems.some((existing) => existing.workItemId === id))) {
      return fail('PROJECT_DEPENDENCY_TARGET_UNKNOWN');
    }
    const next = [...project.workItems, {
      workItemId: item.workItemId, type: item.type, title: item.title.trim(),
      description: (item.description || '').trim(), workstreamId: item.workstreamId || null,
      priority: item.priority || 'NORMAL', status: 'NOT_STARTED', ownerActorId: item.ownerActorId || null,
      createdByActorId: context.actorId, createdAt: now,
      dueAt: item.dueAt ?? null, dependsOn, acceptanceCriteria: Array.isArray(item.acceptanceCriteria) ? item.acceptanceCriteria : [],
      requiresReview: item.requiresReview === true, review: null, evidenceRefs: [],
      assignmentHistory: item.ownerActorId ? [{ actorId: context.actorId, assignedToActorId: item.ownerActorId, occurredAt: now }] : []
    }];
    if (hasDependencyCycle(next)) return fail('PROJECT_DEPENDENCY_CYCLE');
    changes.workItems = next;
  } else if (command.type === 'WORK_ITEM_UPDATE') {
    if (!validId(command.workItemId) || !command.updates || typeof command.updates !== 'object' ||
        Array.isArray(command.updates)) return fail('PROJECT_WORK_UPDATE_INVALID');
    const item = project.workItems.find((candidate) => candidate.workItemId === command.workItemId);
    if (!item) return fail('PROJECT_WORK_ITEM_NOT_FOUND');
    const updates = command.updates;
    const allowed = new Set(['ownerActorId', 'dueAt', 'priority', 'description', 'acceptanceCriteria']);
    const keys = Object.keys(updates);
    if (keys.length === 0 || keys.some((key) => !allowed.has(key))) return fail('PROJECT_WORK_UPDATE_FIELDS_INVALID');
    if (Object.hasOwn(updates, 'ownerActorId') && updates.ownerActorId !== null && !validId(updates.ownerActorId)) {
      return fail('PROJECT_WORK_ASSIGNEE_INVALID');
    }
    if (Object.hasOwn(updates, 'dueAt') && updates.dueAt !== null &&
        (!Number.isSafeInteger(updates.dueAt) || updates.dueAt < 0)) return fail('PROJECT_WORK_DUE_DATE_INVALID');
    if (Object.hasOwn(updates, 'priority') && !['LOW','NORMAL','HIGH','URGENT'].includes(updates.priority)) {
      return fail('PROJECT_WORK_PRIORITY_INVALID');
    }
    if (Object.hasOwn(updates, 'description') &&
        (typeof updates.description !== 'string' || updates.description.length > 2000)) return fail('PROJECT_WORK_DESCRIPTION_INVALID');
    if (Object.hasOwn(updates, 'acceptanceCriteria') &&
        (!Array.isArray(updates.acceptanceCriteria) || updates.acceptanceCriteria.length > 30 ||
         updates.acceptanceCriteria.some((entry) => !validText(entry, 500)))) return fail('PROJECT_WORK_ACCEPTANCE_CRITERIA_INVALID');
    let assignmentHistory = Array.isArray(item.assignmentHistory) ? item.assignmentHistory : [];
    if (Object.hasOwn(updates, 'ownerActorId') && updates.ownerActorId !== item.ownerActorId) {
      if (updates.ownerActorId !== null) {
        if (typeof context.isActorInWorkspace !== 'function') return fail('PROJECT_WORK_ASSIGNMENT_AUTHORITY_REQUIRED');
        let activeMember = false;
        try { activeMember = await context.isActorInWorkspace({ actorId: updates.ownerActorId, workspaceId: project.workspaceId }) === true; }
        catch (_) { return fail('PROJECT_WORK_ASSIGNMENT_AUTHORITY_UNAVAILABLE', { retrySafe: true }); }
        if (!activeMember) return fail('PROJECT_WORK_ASSIGNEE_NOT_IN_WORKSPACE');
      }
      assignmentHistory = [...assignmentHistory, {
        actorId: context.actorId, assignedFromActorId: item.ownerActorId || null,
        assignedToActorId: updates.ownerActorId, occurredAt: now
      }];
    }
    const nextItem = {
      ...item,
      ...updates,
      ...(Object.hasOwn(updates, 'description') ? { description: updates.description.trim() } : {}),
      ...(Object.hasOwn(updates, 'acceptanceCriteria') ? { acceptanceCriteria: [...updates.acceptanceCriteria].map((entry) => entry.trim()) } : {}),
      assignmentHistory
    };
    changes.workItems = project.workItems.map((candidate) =>
      candidate.workItemId === item.workItemId ? nextItem : candidate);
  } else if (command.type === 'WORK_ITEM_STATUS_SET') {
    if (!validId(command.workItemId) || !WORK_STATUSES.has(command.status)) return fail('PROJECT_WORK_STATUS_INVALID');
    // IN_REVIEW is entered only through the named-reviewer request command.
    if (command.status === 'IN_REVIEW') return fail('PROJECT_WORK_REVIEW_REQUEST_REQUIRED');
    const index = project.workItems.findIndex((item) => item.workItemId === command.workItemId);
    if (index < 0) return fail('PROJECT_WORK_ITEM_NOT_FOUND');
    const item = project.workItems[index];
    const allowedTransitions = {
      NOT_STARTED: ['IN_PROGRESS', 'BLOCKED', 'CANCELLED'],
      IN_PROGRESS: ['BLOCKED', 'DONE', 'CANCELLED'],
      BLOCKED: ['IN_PROGRESS', 'CANCELLED'],
      IN_REVIEW: [],
      DONE: [],
      CANCELLED: []
    };
    const approvedReviewCompletion = item.status === 'IN_REVIEW' &&
      item.review?.status === 'APPROVED' && command.status === 'DONE';
    if (!allowedTransitions[item.status]?.includes(command.status) && !approvedReviewCompletion) {
      return fail('PROJECT_WORK_STATUS_TRANSITION_INVALID');
    }
    if (command.status === 'IN_PROGRESS' && item.dependsOn.some((id) =>
      project.workItems.find((candidate) => candidate.workItemId === id)?.status !== 'DONE')) {
      return fail('PROJECT_DEPENDENCIES_NOT_COMPLETE');
    }
    if (command.status === 'DONE') {
      if (item.requiresReview === true && item.review?.status !== 'APPROVED') return fail('PROJECT_WORK_REVIEW_REQUIRED');
      const evidenceRefs = Array.isArray(command.evidenceRefs) ? [...new Set(command.evidenceRefs)] : [];
      if (item.requiresReview === true &&
          JSON.stringify([...evidenceRefs].sort()) !== JSON.stringify([...(item.review?.evidenceRefs || [])].sort())) {
        return fail('PROJECT_WORK_REVIEW_EVIDENCE_MISMATCH');
      }
      if (evidenceRefs.some((id) => !validId(id))) return fail('PROJECT_DELIVERABLE_EVIDENCE_INVALID');
      if (item.type === 'DELIVERABLE' && evidenceRefs.length === 0) return fail('PROJECT_DELIVERABLE_EVIDENCE_REQUIRED');
      if (evidenceRefs.some((id) => !project.evidenceRecords.some((record) => record.evidenceId === id))) {
        return fail('PROJECT_DELIVERABLE_EVIDENCE_NOT_FOUND');
      }
      changes.workItems = project.workItems.map((candidate) => candidate.workItemId === item.workItemId
        ? { ...candidate, status: 'DONE', evidenceRefs } : candidate);
    } else {
      changes.workItems = project.workItems.map((candidate) => candidate.workItemId === item.workItemId
        ? { ...candidate, status: command.status } : candidate);
    }
  } else if (command.type === 'WORK_ITEM_REVIEW_REQUEST') {
    if (!validId(command.workItemId) || !validId(command.reviewerActorId)) return fail('PROJECT_WORK_REVIEW_INVALID');
    const item = project.workItems.find((candidate) => candidate.workItemId === command.workItemId);
    if (!item) return fail('PROJECT_WORK_ITEM_NOT_FOUND');
    if (item.status !== 'IN_PROGRESS' || !item.evidenceRefs?.length || item.review?.status === 'PENDING' ||
        item.ownerActorId === command.reviewerActorId || item.createdByActorId === command.reviewerActorId ||
        context.actorId === command.reviewerActorId || typeof context.isActorInWorkspace !== 'function') {
      return fail('PROJECT_WORK_REVIEW_REQUEST_INVALID');
    }
    let reviewerIsMember = false;
    try { reviewerIsMember = await context.isActorInWorkspace({ actorId: command.reviewerActorId, workspaceId: project.workspaceId }) === true; }
    catch (_) { return fail('PROJECT_WORK_REVIEW_AUTHORITY_UNAVAILABLE', { retrySafe: true }); }
    if (!reviewerIsMember) return fail('PROJECT_WORK_REVIEWER_NOT_IN_WORKSPACE');
    changes.workItems = project.workItems.map((candidate) => candidate.workItemId === item.workItemId
      ? { ...candidate, status: 'IN_REVIEW', review: {
          status: 'PENDING', reviewerActorId: command.reviewerActorId,
          evidenceRefs: [...item.evidenceRefs],
          requestedByActorId: context.actorId, requestedAt: now, decisionAt: null, decisionNote: null
        } } : candidate);
  } else if (command.type === 'WORK_ITEM_REVIEW_DECIDE') {
    if (!validId(command.workItemId) || !['APPROVED','CHANGES_REQUIRED'].includes(command.decision) ||
        !validText(command.note, 1000)) return fail('PROJECT_WORK_REVIEW_DECISION_INVALID');
    const item = project.workItems.find((candidate) => candidate.workItemId === command.workItemId);
    if (!item) return fail('PROJECT_WORK_ITEM_NOT_FOUND');
    if (item.status !== 'IN_REVIEW' || item.review?.status !== 'PENDING' ||
        item.review.reviewerActorId !== context.actorId) return fail('PROJECT_WORK_REVIEW_DECISION_UNAUTHORIZED');
    changes.workItems = project.workItems.map((candidate) => candidate.workItemId === item.workItemId
      ? { ...candidate, status: command.decision === 'CHANGES_REQUIRED' ? 'IN_PROGRESS' : 'IN_REVIEW',
          review: { ...candidate.review, status: command.decision, decisionAt: now, decisionNote: command.note.trim() } }
      : candidate);
  } else if (command.type === 'DEPENDENCY_ADD') {
    const { predecessorId, successorId } = command;
    if (!validId(predecessorId) || !validId(successorId) || predecessorId === successorId) return fail('PROJECT_DEPENDENCY_INVALID');
    if (!project.workItems.some((item) => item.workItemId === predecessorId) ||
        !project.workItems.some((item) => item.workItemId === successorId)) return fail('PROJECT_DEPENDENCY_TARGET_UNKNOWN');
    const next = project.workItems.map((item) => item.workItemId === successorId
      ? { ...item, dependsOn: [...new Set([...item.dependsOn, predecessorId])] } : item);
    if (hasDependencyCycle(next)) return fail('PROJECT_DEPENDENCY_CYCLE');
    changes.workItems = next;
  } else if (command.type === 'ASSUMPTION_RECORD') {
    const assumption = command.assumption;
    if (!assumption || !validId(assumption.assumptionId) ||
        !validText(assumption.statement, 2000) ||
        (assumption.rationale != null && (typeof assumption.rationale !== 'string' || assumption.rationale.length > 2000)) ||
        (assumption.validationPlan != null && (typeof assumption.validationPlan !== 'string' || assumption.validationPlan.length > 2000)) ||
        (assumption.ownerActorId != null && !validId(assumption.ownerActorId)) ||
        (assumption.reviewAt != null && (!Number.isSafeInteger(assumption.reviewAt) || assumption.reviewAt < 0))) {
      return fail('PROJECT_ASSUMPTION_INVALID');
    }
    if (project.assumptions.some((item) => item.assumptionId === assumption.assumptionId)) {
      return fail('PROJECT_ASSUMPTION_EXISTS');
    }
    changes.assumptions = [...project.assumptions, {
      assumptionId: assumption.assumptionId,
      statement: assumption.statement.trim(),
      rationale: assumption.rationale?.trim() || null,
      validationPlan: assumption.validationPlan?.trim() || null,
      ownerActorId: assumption.ownerActorId || null,
      reviewAt: assumption.reviewAt ?? null,
      status: 'OPEN',
      recordedByActorId: context.actorId,
      recordedAt: now,
      resolutionNote: null,
      resolvedByActorId: null,
      resolvedAt: null
    }];
  } else if (command.type === 'ASSUMPTION_STATUS_SET') {
    const { assumptionId, status, resolutionNote, supersededByAssumptionId } = command;
    if (!validId(assumptionId) || !ASSUMPTION_STATUSES.has(status) || status === 'OPEN' ||
        (resolutionNote != null && (typeof resolutionNote !== 'string' || resolutionNote.length > 2000))) {
      return fail('PROJECT_ASSUMPTION_STATUS_INVALID');
    }
    const current = project.assumptions.find((item) => item.assumptionId === assumptionId);
    if (!current) return fail('PROJECT_ASSUMPTION_NOT_FOUND');
    if (current.status !== 'OPEN') return fail('PROJECT_ASSUMPTION_ALREADY_RESOLVED');
    if (status === 'SUPERSEDED') {
      if (!validId(supersededByAssumptionId) || supersededByAssumptionId === assumptionId ||
          !project.assumptions.some((item) => item.assumptionId === supersededByAssumptionId)) {
        return fail('PROJECT_ASSUMPTION_SUPERSESSION_TARGET_INVALID');
      }
    } else if (!validText(resolutionNote, 2000)) {
      return fail('PROJECT_ASSUMPTION_RESOLUTION_NOTE_REQUIRED');
    }
    changes.assumptions = project.assumptions.map((item) => item.assumptionId === assumptionId
      ? { ...item, status, resolutionNote: resolutionNote?.trim() || null,
          supersededByAssumptionId: supersededByAssumptionId || null,
          resolvedByActorId: context.actorId, resolvedAt: now }
      : item);
  } else if (command.type === 'RISK_CREATE') {
    const risk = command.risk;
    if (!risk || !validId(risk.riskId) || !validText(risk.title, 240) ||
        !RISK_LEVELS.has(risk.likelihood) || !RISK_LEVELS.has(risk.impact)) return fail('PROJECT_RISK_INVALID');
    if (project.risks.some((item) => item.riskId === risk.riskId)) return fail('PROJECT_RISK_EXISTS');
    changes.risks = [...project.risks, { ...risk, status: 'OPEN', createdByActorId: context.actorId, createdAt: now }];
  } else if (command.type === 'ISSUE_CREATE') {
    const issue = command.issue;
    if (!issue || !validId(issue.issueId) || !validText(issue.title, 240) ||
        !ISSUE_SEVERITIES.has(issue.severity)) return fail('PROJECT_ISSUE_INVALID');
    if (project.issues.some((item) => item.issueId === issue.issueId)) return fail('PROJECT_ISSUE_EXISTS');
    changes.issues = [...project.issues, { ...issue, status: 'OPEN', createdByActorId: context.actorId, createdAt: now }];
  } else if (command.type === 'DECISION_RECORD') {
    const decision = command.decision;
    if (!decision || !validId(decision.decisionId) || !validText(decision.title, 240) ||
        !validText(decision.outcome, 2000) || !validId(decision.authorityRef)) return fail('PROJECT_DECISION_INVALID');
    if (project.decisions.some((item) => item.decisionId === decision.decisionId)) return fail('PROJECT_DECISION_EXISTS');
    changes.decisions = [...project.decisions, { ...decision, decidedByActorId: context.actorId, decidedAt: now }];
  } else if (command.type === 'CHANGE_PROPOSE') {
    const change = command.change;
    if (!change || !validId(change.changeId) || !validText(change.summary, 240) ||
        !validText(change.rationale, 2000)) return fail('PROJECT_CHANGE_INVALID');
    if (project.changeRequests.some((item) => item.changeId === change.changeId)) return fail('PROJECT_CHANGE_EXISTS');
    changes.changeRequests = [...project.changeRequests, {
      ...change, status: 'PROPOSED', proposedByActorId: context.actorId, proposedAt: now
    }];
  } else if (command.type === 'RESOURCE_ASSIGN') {
    const assignment = command.assignment;
    if (!assignment || !validId(assignment.assignmentId) ||
        !validId(assignment.actorId) || !validText(assignment.role, 120) ||
        !Number.isSafeInteger(assignment.allocationPercent) ||
        assignment.allocationPercent < 1 || assignment.allocationPercent > 100 ||
        !Number.isSafeInteger(assignment.startAt) || assignment.startAt < 0 ||
        !Number.isSafeInteger(assignment.endAt) || assignment.endAt <= assignment.startAt) {
      return fail('PROJECT_RESOURCE_ASSIGNMENT_INVALID');
    }
    if (project.resourceAssignments.some((item) => item.assignmentId === assignment.assignmentId)) {
      return fail('PROJECT_RESOURCE_ASSIGNMENT_EXISTS');
    }
    if (typeof context.isActorInWorkspace !== 'function') {
      return fail('PROJECT_RESOURCE_MEMBERSHIP_CHECK_REQUIRED');
    }
    let activeMember = false;
    try {
      activeMember = await context.isActorInWorkspace({
        actorId: assignment.actorId, workspaceId: project.workspaceId,
        projectId: project.projectId
      }) === true;
    } catch (_) {
      return fail('PROJECT_RESOURCE_MEMBERSHIP_CHECK_UNAVAILABLE', { retrySafe: true });
    }
    if (!activeMember) return fail('PROJECT_RESOURCE_ACTOR_NOT_ACTIVE_MEMBER');
    const overlapping = project.resourceAssignments
      .filter((item) => item.actorId === assignment.actorId &&
        item.status !== 'RELEASED' &&
        assignment.startAt < item.endAt && item.startAt < assignment.endAt)
      .reduce((sum, item) => sum + item.allocationPercent, 0);
    if (overlapping + assignment.allocationPercent > 100) {
      return fail('PROJECT_RESOURCE_CAPACITY_EXCEEDED', { actorId: assignment.actorId });
    }
    changes.resourceAssignments = [...project.resourceAssignments, {
      assignmentId: assignment.assignmentId, actorId: assignment.actorId,
      role: assignment.role.trim(), allocationPercent: assignment.allocationPercent,
      startAt: assignment.startAt, endAt: assignment.endAt, status: 'ACTIVE',
      assignedByActorId: context.actorId, assignedAt: now
    }];
  } else if (command.type === 'RESOURCE_ASSIGNMENT_RELEASE') {
    if (!validId(command.assignmentId) || !validText(command.reason, 500)) {
      return fail('PROJECT_RESOURCE_RELEASE_INVALID');
    }
    const assignment = project.resourceAssignments.find((item) => item.assignmentId === command.assignmentId);
    if (!assignment) return fail('PROJECT_RESOURCE_ASSIGNMENT_NOT_FOUND');
    if (assignment.status === 'RELEASED') return fail('PROJECT_RESOURCE_ASSIGNMENT_ALREADY_RELEASED');
    changes.resourceAssignments = project.resourceAssignments.map((item) =>
      item.assignmentId === assignment.assignmentId
        ? { ...item, status: 'RELEASED', releasedByActorId: context.actorId,
            releasedAt: now, releaseReason: command.reason.trim() }
        : item);
  } else if (command.type === 'BUDGET_LINE_CREATE') {
    const line = command.budgetLine;
    if (!line || !validId(line.budgetLineId) || !validText(line.category, 120) ||
        !validText(line.description, 240) || !Number.isSafeInteger(line.plannedAmountMinor) ||
        line.plannedAmountMinor < 0 || typeof line.currency !== 'string' ||
        !/^[A-Z]{3}$/.test(line.currency)) return fail('PROJECT_BUDGET_LINE_INVALID');
    if (project.budgetLines.some((item) => item.budgetLineId === line.budgetLineId)) {
      return fail('PROJECT_BUDGET_LINE_EXISTS');
    }
    if (project.budgetLines.some((item) => item.currency !== line.currency)) {
      return fail('PROJECT_BUDGET_CURRENCY_MISMATCH');
    }
    changes.budgetLines = [...project.budgetLines, {
      budgetLineId: line.budgetLineId, category: line.category.trim(),
      description: line.description.trim(), plannedAmountMinor: line.plannedAmountMinor,
      currency: line.currency, createdByActorId: context.actorId, createdAt: now
    }];
  } else if (command.type === 'COST_RECORD') {
    const cost = command.cost;
    if (!cost || !validId(cost.costId) || !validId(cost.budgetLineId) ||
        !['COMMITMENT','ACTUAL'].includes(cost.kind) ||
        !Number.isSafeInteger(cost.amountMinor) || cost.amountMinor < 0 ||
        !validId(cost.sourceRef)) return fail('PROJECT_COST_RECORD_INVALID');
    const line = project.budgetLines.find((item) => item.budgetLineId === cost.budgetLineId);
    if (!line) return fail('PROJECT_BUDGET_LINE_NOT_FOUND');
    if (project.costRecords.some((item) => item.costId === cost.costId)) return fail('PROJECT_COST_RECORD_EXISTS');
    changes.costRecords = [...project.costRecords, {
      costId: cost.costId, budgetLineId: cost.budgetLineId, kind: cost.kind,
      amountMinor: cost.amountMinor, currency: line.currency, sourceRef: cost.sourceRef,
      recordedByActorId: context.actorId, recordedAt: now
    }];
  } else if (command.type === 'SCHEDULE_BASELINE_SET') {
    const baseline = command.baseline;
    if (!baseline || !validId(baseline.baselineId) || !Array.isArray(baseline.milestones) ||
        baseline.milestones.length === 0 || !validId(baseline.approvalRef)) {
      return fail('PROJECT_SCHEDULE_BASELINE_INVALID');
    }
    if (project.scheduleBaselines.some((item) => item.status === 'CURRENT')) {
      return fail('PROJECT_SCHEDULE_BASELINE_EXISTS');
    }
    const seen = new Set();
    for (const milestone of baseline.milestones) {
      if (!milestone || !validId(milestone.workItemId) ||
          !Number.isSafeInteger(milestone.plannedStartAt) || milestone.plannedStartAt < 0 ||
          !Number.isSafeInteger(milestone.plannedFinishAt) ||
          milestone.plannedFinishAt <= milestone.plannedStartAt ||
          seen.has(milestone.workItemId)) return fail('PROJECT_SCHEDULE_MILESTONE_INVALID');
      const workItem = project.workItems.find((item) => item.workItemId === milestone.workItemId);
      if (!workItem || workItem.type !== 'MILESTONE') return fail('PROJECT_SCHEDULE_MILESTONE_NOT_FOUND');
      seen.add(milestone.workItemId);
    }
    // Validate the complete baseline before consuming its one-time approval.
    if (typeof context.verifyApproval !== 'function') {
      return fail('PROJECT_APPROVAL_VERIFICATION_REQUIRED');
    }
    let approved = false;
    try {
      approved = await context.verifyApproval({
        actorId: context.actorId,
        workspaceId: project.workspaceId,
        projectId: project.projectId,
        action: 'project.schedule.baseline',
        approvalRef: baseline.approvalRef,
        command
      }) === true;
    } catch (_) {
      return fail('PROJECT_APPROVAL_VERIFICATION_UNAVAILABLE', { retrySafe: true });
    }
    if (!approved) return fail('PROJECT_APPROVAL_NOT_VALID');
    changes.scheduleBaselines = [...project.scheduleBaselines, {
      baselineId: baseline.baselineId, approvalRef: baseline.approvalRef,
      milestones: baseline.milestones.map((item) => ({ ...item })),
      status: 'CURRENT', approvedByActorId: context.actorId, approvedAt: now
    }];
  } else if (command.type === 'BUDGET_BASELINE_SET') {
    const baseline = command.baseline;
    if (!baseline || !validId(baseline.baselineId) || !validId(baseline.approvalRef) ||
        !Array.isArray(baseline.lines) || baseline.lines.length === 0 ||
        project.budgetLines.length === 0) {
      return fail('PROJECT_BUDGET_BASELINE_INVALID');
    }
    if (project.budgetBaselines.some((item) => item.status === 'CURRENT')) {
      return fail('PROJECT_BUDGET_BASELINE_EXISTS');
    }
    const seen = new Set();
    for (const entry of baseline.lines) {
      if (!entry || !validId(entry.budgetLineId) ||
          !Number.isSafeInteger(entry.approvedAmountMinor) || entry.approvedAmountMinor < 0 ||
          seen.has(entry.budgetLineId) ||
          !project.budgetLines.some((line) => line.budgetLineId === entry.budgetLineId)) {
        return fail('PROJECT_BUDGET_BASELINE_LINE_INVALID');
      }
      seen.add(entry.budgetLineId);
    }
    if (seen.size !== project.budgetLines.length) {
      return fail('PROJECT_BUDGET_BASELINE_INCOMPLETE');
    }
    if (typeof context.verifyApproval !== 'function') {
      return fail('PROJECT_APPROVAL_VERIFICATION_REQUIRED');
    }
    let approved = false;
    try {
      approved = await context.verifyApproval({
        actorId: context.actorId,
        workspaceId: project.workspaceId,
        projectId: project.projectId,
        action: 'project.budget.baseline',
        approvalRef: baseline.approvalRef,
        command
      }) === true;
    } catch (_) {
      return fail('PROJECT_APPROVAL_VERIFICATION_UNAVAILABLE', { retrySafe: true });
    }
    if (!approved) return fail('PROJECT_APPROVAL_NOT_VALID');
    changes.budgetBaselines = [...project.budgetBaselines, {
      baselineId: baseline.baselineId,
      approvalRef: baseline.approvalRef,
      currency: project.budgetLines[0].currency,
      lines: baseline.lines.map((entry) => ({
        budgetLineId: entry.budgetLineId,
        approvedAmountMinor: entry.approvedAmountMinor
      })),
      approvedByActorId: context.actorId,
      approvedAt: now,
      status: 'CURRENT'
    }];
  } else if (command.type === 'EVIDENCE_UNREGISTER') {
    if (!validId(command.evidenceId)) return fail('PROJECT_EVIDENCE_ID_INVALID');
    if (!project.evidenceRecords.some((item) => item.evidenceId === command.evidenceId)) {
      return fail('PROJECT_EVIDENCE_NOT_FOUND');
    }
    const referencingItems = project.workItems.filter((item) => (item.evidenceRefs || []).includes(command.evidenceId));
    if (referencingItems.some((item) => ['DONE', 'CANCELLED'].includes(item.status) ||
        ['PENDING', 'APPROVED'].includes(item.review?.status))) {
      return fail('PROJECT_EVIDENCE_IN_USE');
    }
    changes.evidenceRecords = project.evidenceRecords.filter((item) => item.evidenceId !== command.evidenceId);
    if (referencingItems.length) {
      changes.workItems = project.workItems.map((item) => (item.evidenceRefs || []).includes(command.evidenceId)
        ? { ...item, evidenceRefs: item.evidenceRefs.filter((id) => id !== command.evidenceId) }
        : item);
    }
  } else if (command.type === 'EVIDENCE_REGISTER') {
    const evidence = command.evidence;
    if (!evidence || !validId(evidence.evidenceId) ||
        !validText(evidence.title, 240) ||
        !['DOCUMENT','IMAGE','CERTIFICATE','INSPECTION','PHOTO','REPORT','RECEIPT','OTHER'].includes(evidence.kind) ||
        !validId(evidence.storageRef) ||
        !/^[a-f0-9]{64}$/i.test(evidence.sha256 || '') ||
        !['INTERNAL','CONFIDENTIAL','RESTRICTED'].includes(evidence.classification || 'INTERNAL') ||
        (evidence.workItemId != null && !validId(evidence.workItemId))) {
      return fail('PROJECT_EVIDENCE_INVALID');
    }
    if (project.evidenceRecords.some((item) => item.evidenceId === evidence.evidenceId)) {
      return fail('PROJECT_EVIDENCE_EXISTS');
    }
    if (evidence.workItemId && !project.workItems.some((item) => item.workItemId === evidence.workItemId)) {
      return fail('PROJECT_EVIDENCE_WORK_ITEM_NOT_FOUND');
    }
    if (evidence.workItemId) {
      const linkedItem = project.workItems.find((item) => item.workItemId === evidence.workItemId);
      if (['DONE', 'CANCELLED'].includes(linkedItem.status)) return fail('PROJECT_WORK_ITEM_CLOSED');
      if (['PENDING', 'APPROVED'].includes(linkedItem.review?.status)) return fail('PROJECT_WORK_EVIDENCE_LOCKED_DURING_REVIEW');
    }
    changes.evidenceRecords = [...project.evidenceRecords, {
      evidenceId: evidence.evidenceId, title: evidence.title.trim(), kind: evidence.kind,
      storageRef: evidence.storageRef, sha256: evidence.sha256.toLowerCase(),
      classification: evidence.classification || 'INTERNAL',
      workItemId: evidence.workItemId || null,
      registeredByActorId: context.actorId, registeredAt: now
    }];
    // Link registered evidence to its declared work item in the same aggregate
    // event, so review and acceptance use the same durable evidence references.
    if (evidence.workItemId) {
      changes.workItems = project.workItems.map((item) => item.workItemId === evidence.workItemId
        ? { ...item, evidenceRefs: [...new Set([...(item.evidenceRefs || []), evidence.evidenceId])] }
        : item);
    }
  } else if (command.type === 'PROCUREMENT_REQUEST_CREATE') {
    const request = command.request;
    if (!request || !validId(request.requestId) ||
        !validText(request.title, 240) || !validText(request.specification, 4000) ||
        !Number.isSafeInteger(request.quantity) || request.quantity < 1 ||
        request.quantity > 1000000 ||
        (request.budgetLineId != null && !validId(request.budgetLineId)) ||
        (request.requiredByAt != null && (!Number.isSafeInteger(request.requiredByAt) || request.requiredByAt < 0))) {
      return fail('PROJECT_PROCUREMENT_REQUEST_INVALID');
    }
    if (project.procurementRequests.some((item) => item.requestId === request.requestId)) {
      return fail('PROJECT_PROCUREMENT_REQUEST_EXISTS');
    }
    if (request.budgetLineId && !project.budgetLines.some((item) => item.budgetLineId === request.budgetLineId)) {
      return fail('PROJECT_BUDGET_LINE_NOT_FOUND');
    }
    changes.procurementRequests = [...project.procurementRequests, {
      requestId: request.requestId, title: request.title.trim(),
      specification: request.specification.trim(), quantity: request.quantity,
      budgetLineId: request.budgetLineId || null, requiredByAt: request.requiredByAt ?? null,
      status: 'DRAFT', createdByActorId: context.actorId, createdAt: now
    }];
  } else if (command.type === 'PROCUREMENT_BID_RECORD') {
    const bid = command.bid;
    if (!bid || !validId(bid.bidId) || !validId(bid.requestId) ||
        !validId(bid.supplierRef) || !Number.isSafeInteger(bid.amountMinor) ||
        bid.amountMinor < 0 || !/^[A-Z]{3}$/.test(bid.currency || '') ||
        !validId(bid.evidenceRef)) return fail('PROJECT_PROCUREMENT_BID_INVALID');
    const request = project.procurementRequests.find((item) => item.requestId === bid.requestId);
    if (!request) return fail('PROJECT_PROCUREMENT_REQUEST_NOT_FOUND');
    if (!project.evidenceRecords.some((item) => item.evidenceId === bid.evidenceRef)) {
      return fail('PROJECT_PROCUREMENT_BID_EVIDENCE_REQUIRED');
    }
    if (request.budgetLineId) {
      const line = project.budgetLines.find((item) => item.budgetLineId === request.budgetLineId);
      if (line && line.currency !== bid.currency) return fail('PROJECT_BUDGET_CURRENCY_MISMATCH');
    }
    if (project.procurementBids.some((item) => item.bidId === bid.bidId)) {
      return fail('PROJECT_PROCUREMENT_BID_EXISTS');
    }
    changes.procurementBids = [...project.procurementBids, {
      bidId: bid.bidId, requestId: bid.requestId, supplierRef: bid.supplierRef,
      amountMinor: bid.amountMinor, currency: bid.currency, evidenceRef: bid.evidenceRef,
      recordedByActorId: context.actorId, recordedAt: now
    }];
  } else if (command.type === 'PROCUREMENT_AWARD_PROPOSE') {
    const award = command.award;
    if (!award || !validId(award.awardId) || !validId(award.requestId) ||
        !validId(award.bidId) || !validId(award.approvalRef)) {
      return fail('PROJECT_PROCUREMENT_AWARD_INVALID');
    }
    if (project.procurementAwards.some((item) => item.awardId === award.awardId)) {
      return fail('PROJECT_PROCUREMENT_AWARD_EXISTS');
    }
    const bid = project.procurementBids.find((item) =>
      item.bidId === award.bidId && item.requestId === award.requestId);
    if (!bid) return fail('PROJECT_PROCUREMENT_BID_NOT_FOUND');
    if (typeof context.verifyApproval !== 'function') {
      return fail('PROJECT_APPROVAL_VERIFICATION_REQUIRED');
    }
    let approved = false;
    try {
      approved = await context.verifyApproval({
        actorId: context.actorId, workspaceId: project.workspaceId,
        projectId: project.projectId, action: 'project.procurement.award',
        approvalRef: award.approvalRef, command
      }) === true;
    } catch (_) {
      return fail('PROJECT_APPROVAL_VERIFICATION_UNAVAILABLE', { retrySafe: true });
    }
    if (!approved) return fail('PROJECT_APPROVAL_NOT_VALID');
    changes.procurementAwards = [...project.procurementAwards, {
      awardId: award.awardId, requestId: award.requestId, bidId: award.bidId,
      supplierRef: bid.supplierRef, amountMinor: bid.amountMinor, currency: bid.currency,
      approvalRef: award.approvalRef, status: 'PROPOSED',
      proposedByActorId: context.actorId, proposedAt: now
    }];
  } else if (command.type.startsWith('PROJECT_')) {
    const transitions = {
      PROJECT_ACTIVATE: ['PROPOSED', 'ACTIVE'],
      PROJECT_PAUSE: ['ACTIVE', 'PAUSED'],
      PROJECT_RESUME: ['PAUSED', 'ACTIVE'],
      PROJECT_CLOSE: ['ACTIVE', 'CLOSING'],
      PROJECT_COMPLETE: ['CLOSING', 'COMPLETED']
    };
    const transition = transitions[command.type];
    if (!transition || project.status !== transition[0]) return fail('PROJECT_LIFECYCLE_TRANSITION_INVALID');

    if (command.type === 'PROJECT_COMPLETE') {
      if (!validId(command.approvalRef)) return fail('PROJECT_CLOSEOUT_APPROVAL_REQUIRED');
      if (project.workItems.some((item) => !['DONE', 'CANCELLED'].includes(item.status))) {
        return fail('PROJECT_CLOSEOUT_WORK_REMAINS');
      }
      if (project.workItems.some((item) => item.type === 'DELIVERABLE' && item.status !== 'DONE')) {
        return fail('PROJECT_CLOSEOUT_DELIVERABLES_INCOMPLETE');
      }
      if (project.workItems.some((item) => item.review?.status === 'PENDING')) {
        return fail('PROJECT_CLOSEOUT_REVIEW_PENDING');
      }
      if (project.issues.some((item) => item.status === 'OPEN')) {
        return fail('PROJECT_CLOSEOUT_ISSUES_OPEN');
      }
      if (typeof context.verifyApproval !== 'function') return fail('PROJECT_APPROVAL_VERIFICATION_REQUIRED');
      let approved = false;
      try {
        approved = await context.verifyApproval({
          actorId: context.actorId, workspaceId: project.workspaceId,
          projectId: project.projectId, action: 'project.lifecycle.complete',
          approvalRef: command.approvalRef, command
        }) === true;
      } catch (_) {
        return fail('PROJECT_APPROVAL_VERIFICATION_UNAVAILABLE', { retrySafe: true });
      }
      if (!approved) return fail('PROJECT_APPROVAL_NOT_VALID');
      changes.closeout = {
        approvalRef: command.approvalRef,
        completedByActorId: context.actorId,
        completedAt: now,
        workItemCount: project.workItems.length,
        completedDeliverableCount: project.workItems.filter((item) => item.type === 'DELIVERABLE' && item.status === 'DONE').length
      };
    }
    changes.status = transition[1];
  }

  const nextProject = appendEvent(project, command, context, now, changes);
  return { ok: true, duplicate: false, project: nextProject, event: nextProject.events[nextProject.events.length - 1] };
}
