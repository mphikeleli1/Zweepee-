import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProfessionalWorkItem,
  transitionProfessionalWorkItem,
  attachProfessionalEvidence,
  requestProfessionalReview,
  decideProfessionalReview,
  listAllowedProfessionalWorkItemTransitions
} from '../src/core/planning/professionalWorkItemKernel.js';

const base = {
  id: 'WI-1', workspaceId: 'WS-1', projectId: 'P-1',
  profileId: 'geology_geoscience_practice', workstreamId: 'fieldwork',
  title: 'Prepare field programme', ownerActorId: 'worker-1',
  createdByActorId: 'manager-1', createdAt: '2026-12-18T10:00:00Z'
};

function readyItem() {
  const created = createProfessionalWorkItem(base);
  assert.equal(created.ok, true);
  const ready = transitionProfessionalWorkItem(created.item, {
    actorId: 'manager-1', occurredAt: '2026-12-18T10:01:00Z', toState: 'READY'
  });
  assert.equal(ready.ok, true);
  return transitionProfessionalWorkItem(ready.item, {
    actorId: 'worker-1', occurredAt: '2026-12-18T10:02:00Z', toState: 'IN_PROGRESS'
  }).item;
}

test('work item creation is bound to a registered profession and declared workstream', () => {
  assert.equal(createProfessionalWorkItem(base).ok, true);
  assert.deepEqual(createProfessionalWorkItem({ ...base, profileId: 'unknown' }), {
    ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE'
  });
  assert.deepEqual(createProfessionalWorkItem({ ...base, workstreamId: 'invented' }), {
    ok: false, code: 'UNKNOWN_PROFESSIONAL_WORKSTREAM'
  });
  assert.deepEqual(createProfessionalWorkItem({ ...base, title: ' ' }), {
    ok: false, code: 'INVALID_WORK_ITEM'
  });
});

test('work item lifecycle rejects undeclared transitions and records ordered events', () => {
  const created = createProfessionalWorkItem(base).item;
  assert.deepEqual(transitionProfessionalWorkItem(created, {
    actorId: 'worker-1', occurredAt: 't2', toState: 'ACCEPTED'
  }), { ok: false, code: 'TRANSITION_NOT_ALLOWED' });
  const started = transitionProfessionalWorkItem(transitionProfessionalWorkItem(created, {
    actorId: 'manager-1', occurredAt: 't2', toState: 'READY'
  }).item, { actorId: 'worker-1', occurredAt: 't3', toState: 'IN_PROGRESS' }).item;
  assert.deepEqual(transitionProfessionalWorkItem(started, {
    actorId: 'worker-1', occurredAt: 't4', toState: 'IN_REVIEW'
  }), { ok: false, code: 'TRANSITION_NOT_ALLOWED' });
  const ready = transitionProfessionalWorkItem(created, {
    actorId: 'manager-1', occurredAt: 't2', toState: 'READY'
  }).item;
  const active = transitionProfessionalWorkItem(ready, {
    actorId: 'worker-1', occurredAt: 't3', toState: 'IN_PROGRESS'
  }).item;
  assert.equal(active.state, 'IN_PROGRESS');
  assert.deepEqual(active.events.map((event) => event.sequence), [1, 2, 3]);
  assert.equal(created.state, 'DRAFT');
  assert.equal(created.events.length, 1);
});

test('evidence references are append-only, deduplicated and never marked verified by default', () => {
  const item = readyItem();
  const attached = attachProfessionalEvidence(item, {
    actorId: 'worker-1', evidenceId: 'EV-1',
    reference: 'evidence://project/P-1/field-plan-v1',
    purpose: 'Field plan for reviewer', recordedAt: 't4'
  });
  assert.equal(attached.ok, true);
  assert.equal(attached.item.evidence[0].verified, false);
  assert.deepEqual(attachProfessionalEvidence(attached.item, {
    actorId: 'worker-1', evidenceId: 'EV-1',
    reference: 'evidence://duplicate', purpose: 'duplicate', recordedAt: 't5'
  }), { ok: false, code: 'DUPLICATE_EVIDENCE' });
  assert.equal(item.evidence.length, 0);
});

test('review requires evidence, independent reviewer and explicit recorded decision', () => {
  const item = readyItem();
  assert.deepEqual(requestProfessionalReview(item, {
    requesterActorId: 'worker-1', reviewerActorId: 'manager-1', requestedAt: 't4'
  }), { ok: false, code: 'INVALID_REVIEW_REQUEST' });
  const evidence = attachProfessionalEvidence(item, {
    actorId: 'worker-1', evidenceId: 'EV-2', reference: 'evidence://ref',
    purpose: 'Work output', recordedAt: 't4'
  }).item;
  assert.deepEqual(requestProfessionalReview(evidence, {
    requesterActorId: 'worker-1', reviewerActorId: 'worker-1', requestedAt: 't5'
  }), { ok: false, code: 'INVALID_REVIEW_REQUEST' });
  const requested = requestProfessionalReview(evidence, {
    requesterActorId: 'worker-1', reviewerActorId: 'reviewer-1', requestedAt: 't5'
  }).item;
  assert.deepEqual(decideProfessionalReview(requested, {
    reviewerActorId: 'other-person', decision: 'APPROVED', decidedAt: 't6', note: 'Looks good'
  }), { ok: false, code: 'INVALID_REVIEW_DECISION' });
  const approved = decideProfessionalReview(requested, {
    reviewerActorId: 'reviewer-1', decision: 'APPROVED', decidedAt: 't6', note: 'Reviewed'
  }).item;
  const accepted = transitionProfessionalWorkItem(approved, {
    actorId: 'worker-1', occurredAt: 't7', toState: 'ACCEPTED'
  });
  assert.equal(accepted.ok, true);
  assert.equal(accepted.item.state, 'ACCEPTED');
});

test('accepted work cannot be accepted by the reviewer alone or modified after closure', () => {
  const item = readyItem();
  const evidence = attachProfessionalEvidence(item, {
    actorId: 'worker-1', evidenceId: 'EV-3', reference: 'evidence://ref',
    purpose: 'Output', recordedAt: 't4'
  }).item;
  const requested = requestProfessionalReview(evidence, {
    requesterActorId: 'worker-1', reviewerActorId: 'reviewer-1', requestedAt: 't5'
  }).item;
  const approved = decideProfessionalReview(requested, {
    reviewerActorId: 'reviewer-1', decision: 'APPROVED', decidedAt: 't6', note: 'Approved'
  }).item;
  assert.deepEqual(transitionProfessionalWorkItem(approved, {
    actorId: 'reviewer-1', occurredAt: 't7', toState: 'ACCEPTED'
  }), { ok: false, code: 'ACCEPTANCE_REQUIRES_INDEPENDENT_REVIEW' });
  const accepted = transitionProfessionalWorkItem(approved, {
    actorId: 'worker-1', occurredAt: 't8', toState: 'ACCEPTED'
  }).item;
  assert.deepEqual(attachProfessionalEvidence(accepted, {
    actorId: 'worker-1', evidenceId: 'EV-4', reference: 'evidence://new',
    purpose: 'Late evidence', recordedAt: 't9'
  }), { ok: false, code: 'WORK_ITEM_CLOSED' });
});

test('transition catalogue fails closed for unknown states', () => {
  assert.deepEqual(listAllowedProfessionalWorkItemTransitions('UNKNOWN'), {
    ok: false, code: 'INVALID_WORK_ITEM_STATE'
  });
  assert.deepEqual(listAllowedProfessionalWorkItemTransitions('ACCEPTED'), {
    ok: true, transitions: []
  });
});
