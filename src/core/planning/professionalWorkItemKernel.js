/**
 * Deterministic professional work-item domain kernel.
 *
 * This module defines validated state transitions and append-only event
 * records. It is deliberately storage-agnostic: a durable repository adapter,
 * actor authentication, resource-level authorisation and scoped approvals
 * must be supplied by the runtime before production use.
 */
import { getProfessionalOperatingProfile } from './professionalOperatingProfiles.js';

export const PROFESSIONAL_WORK_ITEM_STATES = Object.freeze([
  'DRAFT', 'READY', 'IN_PROGRESS', 'BLOCKED', 'IN_REVIEW', 'ACCEPTED', 'CANCELLED'
]);

const TRANSITIONS = Object.freeze({
  DRAFT: Object.freeze(['READY', 'CANCELLED']),
  READY: Object.freeze(['IN_PROGRESS', 'BLOCKED', 'CANCELLED']),
  IN_PROGRESS: Object.freeze(['BLOCKED', 'IN_REVIEW', 'CANCELLED']),
  BLOCKED: Object.freeze(['READY', 'IN_PROGRESS', 'CANCELLED']),
  IN_REVIEW: Object.freeze(['IN_PROGRESS', 'ACCEPTED', 'BLOCKED']),
  ACCEPTED: Object.freeze([]),
  CANCELLED: Object.freeze([])
});

const fail = (code) => ({ ok: false, code });
const validText = (value, max = 160) => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= max;
const freeze = (value) => Object.freeze(value);

function appendEvent(item, event) {
  return freeze({
    ...item,
    version: item.version + 1,
    updatedAt: event.occurredAt,
    events: freeze([...item.events, freeze({ sequence: item.events.length + 1, ...event })])
  });
}

export function createProfessionalWorkItem(input = {}) {
  const {
    id, workspaceId, projectId, profileId, workstreamId, title,
    description = '', ownerActorId, createdByActorId, createdAt, dueAt = null
  } = input;
  if (!validText(id, 100) || !validText(workspaceId, 100) ||
      !validText(projectId, 100) || !validText(profileId, 100) ||
      !validText(workstreamId, 100) || !validText(title, 200) ||
      !validText(ownerActorId, 100) || !validText(createdByActorId, 100) ||
      !validText(createdAt, 64) || (description !== '' && !validText(description, 2000)) ||
      (dueAt !== null && !validText(dueAt, 64))) return fail('INVALID_WORK_ITEM');
  const profile = getProfessionalOperatingProfile(profileId);
  if (!profile) return fail('UNKNOWN_PROFESSIONAL_PROFILE');
  const stream = profile.workstreams.find((entry) => entry.id === workstreamId);
  if (!stream) return fail('UNKNOWN_PROFESSIONAL_WORKSTREAM');
  const item = {
    id: id.trim(), workspaceId: workspaceId.trim(), projectId: projectId.trim(),
    profileId, workstreamId, title: title.trim(), description: description.trim(),
    ownerActorId: ownerActorId.trim(), createdByActorId: createdByActorId.trim(),
    state: 'DRAFT', version: 1, dueAt,
    evidence: freeze([]), review: null,
    createdAt, updatedAt: createdAt,
    events: freeze([freeze({
      sequence: 1, type: 'WORK_ITEM_CREATED', actorId: createdByActorId.trim(),
      occurredAt: createdAt, fromState: null, toState: 'DRAFT'
    })])
  };
  return { ok: true, item: freeze(item) };
}

export function transitionProfessionalWorkItem(item, input = {}) {
  if (!item || !PROFESSIONAL_WORK_ITEM_STATES.includes(item.state) ||
      !validText(input.actorId, 100) || !validText(input.occurredAt, 64) ||
      !validText(input.toState, 32)) return fail('INVALID_TRANSITION');
  if (!TRANSITIONS[item.state].includes(input.toState)) return fail('TRANSITION_NOT_ALLOWED');
  if (input.toState === 'IN_REVIEW' && item.evidence.length === 0) return fail('REVIEW_REQUIRES_EVIDENCE');
  if (input.toState === 'ACCEPTED') {
    if (item.state !== 'IN_REVIEW' || !item.review ||
        item.review.status !== 'APPROVED' || item.review.reviewerActorId === input.actorId) {
      return fail('ACCEPTANCE_REQUIRES_INDEPENDENT_REVIEW');
    }
  }
  const next = appendEvent(item, {
    type: 'WORK_ITEM_STATE_CHANGED', actorId: input.actorId,
    occurredAt: input.occurredAt, fromState: item.state, toState: input.toState,
    reason: input.reason === undefined ? null : (validText(input.reason, 500) ? input.reason.trim() : null)
  });
  return { ok: true, item: freeze({ ...next, state: input.toState }) };
}

export function attachProfessionalEvidence(item, input = {}) {
  if (!item || !validText(input.actorId, 100) || !validText(input.evidenceId, 120) ||
      !validText(input.reference, 1000) || !validText(input.recordedAt, 64) ||
      !validText(input.purpose, 300)) return fail('INVALID_EVIDENCE_REFERENCE');
  if (['ACCEPTED', 'CANCELLED'].includes(item.state)) return fail('WORK_ITEM_CLOSED');
  if (item.evidence.some((entry) => entry.evidenceId === input.evidenceId)) return fail('DUPLICATE_EVIDENCE');
  const entry = freeze({
    evidenceId: input.evidenceId, reference: input.reference,
    purpose: input.purpose.trim(), recordedByActorId: input.actorId,
    recordedAt: input.recordedAt, verified: false
  });
  const next = appendEvent(item, {
    type: 'EVIDENCE_REFERENCE_ATTACHED', actorId: input.actorId,
    occurredAt: input.recordedAt, evidenceId: input.evidenceId
  });
  return { ok: true, item: freeze({ ...next, evidence: freeze([...item.evidence, entry]) }) };
}

export function requestProfessionalReview(item, input = {}) {
  if (!item || item.state !== 'IN_PROGRESS' || item.evidence.length === 0 ||
      !validText(input.requesterActorId, 100) || !validText(input.reviewerActorId, 100) ||
      !validText(input.requestedAt, 64) || input.requesterActorId === input.reviewerActorId) {
    return fail('INVALID_REVIEW_REQUEST');
  }
  const review = freeze({
    status: 'PENDING', reviewerActorId: input.reviewerActorId,
    requestedByActorId: input.requesterActorId, requestedAt: input.requestedAt,
    decisionAt: null, decisionNote: null
  });
  const next = appendEvent(item, {
    type: 'PROFESSIONAL_REVIEW_REQUESTED', actorId: input.requesterActorId,
    occurredAt: input.requestedAt, reviewerActorId: input.reviewerActorId
  });
  return { ok: true, item: freeze({ ...next, state: 'IN_REVIEW', review }) };
}

export function decideProfessionalReview(item, input = {}) {
  if (!item || item.state !== 'IN_REVIEW' || !item.review ||
      item.review.status !== 'PENDING' ||
      input.reviewerActorId !== item.review.reviewerActorId ||
      !['APPROVED', 'CHANGES_REQUIRED'].includes(input.decision) ||
      !validText(input.decidedAt, 64) || !validText(input.note, 1000)) {
    return fail('INVALID_REVIEW_DECISION');
  }
  const review = freeze({
    ...item.review, status: input.decision, decisionAt: input.decidedAt,
    decisionNote: input.note.trim()
  });
  const next = appendEvent(item, {
    type: 'PROFESSIONAL_REVIEW_DECIDED', actorId: input.reviewerActorId,
    occurredAt: input.decidedAt, decision: input.decision
  });
  return { ok: true, item: freeze({ ...next, review }) };
}

export function listAllowedProfessionalWorkItemTransitions(state) {
  if (!PROFESSIONAL_WORK_ITEM_STATES.includes(state)) return fail('INVALID_WORK_ITEM_STATE');
  return { ok: true, transitions: [...TRANSITIONS[state]] };
}
