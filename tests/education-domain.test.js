import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateEducationProfile,
  createEducationApplication,
  transitionEducationApplication
} from '../src/education/domain.js';

test('learner profiles require a separate guardian relationship and recorded consent', () => {
  const base = { profileId: 'child-1', actorId: 'guardian-actor', profileType: 'LEARNER', displayName: 'Learner One' };
  assert.equal(validateEducationProfile(base).code, 'LEARNER_GUARDIAN_REQUIRED');
  assert.equal(validateEducationProfile({ ...base, guardianProfileId: 'guardian-1' }).code, 'GUARDIAN_AUTHORITY_NOT_CONFIRMED');
  assert.equal(validateEducationProfile({
    ...base, guardianProfileId: 'guardian-1', guardianAuthorityConfirmed: true
  }).code, 'GUARDIAN_CONSENT_REQUIRED');
  const valid = validateEducationProfile({
    ...base, guardianProfileId: 'guardian-1', guardianAuthorityConfirmed: true, guardianConsentAt: 1800000000000
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.profile.guardianProfileId, 'guardian-1');
});

test('learner records cannot point to themselves or accept guardian links on unrelated profile types', () => {
  assert.equal(validateEducationProfile({
    profileId: 'same', actorId: 'actor', profileType: 'LEARNER', displayName: 'Learner',
    guardianProfileId: 'same', guardianAuthorityConfirmed: true, guardianConsentAt: 1800000000000
  }).code, 'LEARNER_GUARDIAN_REQUIRED');
  assert.equal(validateEducationProfile({
    profileId: 'student-1', actorId: 'actor', profileType: 'TERTIARY_STUDENT',
    displayName: 'Student', guardianProfileId: 'guardian-1'
  }).code, 'UNEXPECTED_GUARDIAN_LINK');
});

test('education applications start as isolated drafts for one subject, institution and academic year', () => {
  const result = createEducationApplication({
    applicationId: 'app-child-1-school-a', ownerActorId: 'guardian-actor',
    subjectProfileId: 'child-1', providerId: 'province-portal',
    institutionId: 'school-a', applicationType: 'SCHOOL_ADMISSION',
    academicYear: 2027, createdAt: 1800000000000
  });
  assert.equal(result.ok, true);
  assert.equal(result.application.status, 'DRAFT');
  assert.equal(result.application.subjectProfileId, 'child-1');
  assert.equal(result.application.institutionId, 'school-a');
  assert.equal(createEducationApplication({
    applicationId: 'bad', ownerActorId: 'actor', subjectProfileId: 'student',
    providerId: 'provider', institutionId: 'college', applicationType: 'ADMISSION',
    academicYear: 2010
  }).code, 'EDUCATION_ACADEMIC_YEAR_INVALID');
});

test('approval is application-specific and bound to the exact preview', () => {
  const draft = createEducationApplication({
    applicationId: 'app-1', ownerActorId: 'guardian-actor', subjectProfileId: 'child-1',
    providerId: 'province-portal', institutionId: 'school-a', applicationType: 'SCHOOL_ADMISSION',
    academicYear: 2027
  }).application;
  const reviewed = transitionEducationApplication(draft, {
    type: 'PREPARE_REVIEW', applicationId: 'app-1', previewHash: 'hash-a', now: 1800000000000
  }).application;
  assert.equal(transitionEducationApplication(reviewed, {
    type: 'APPROVE_SUBMISSION', applicationId: 'app-1', actorId: 'guardian-actor',
    approvalId: 'approval-a', action: 'SUBMIT_THIS_APPLICATION', previewHash: 'hash-b', now: 1800000001000
  }).code, 'EDUCATION_APPROVAL_PREVIEW_MISMATCH');
  assert.equal(transitionEducationApplication(reviewed, {
    type: 'APPROVE_SUBMISSION', applicationId: 'different-app', actorId: 'guardian-actor',
    approvalId: 'approval-a', action: 'SUBMIT_THIS_APPLICATION', previewHash: 'hash-a', now: 1800000001000
  }).code, 'EDUCATION_APPLICATION_ID_MISMATCH');
  assert.equal(transitionEducationApplication(reviewed, {
    type: 'APPROVE_SUBMISSION', applicationId: 'app-1', actorId: 'guardian-actor',
    approvalId: 'approval-a', action: 'PAY_FEE', previewHash: 'hash-a', now: 1800000001000, expiresAt: 1800000601000
  }).code, 'EDUCATION_ACTION_APPROVAL_SCOPE_INVALID');
});

test('provider success requires authoritative receipt evidence; unknown outcomes do not auto-retry', () => {
  const draft = createEducationApplication({
    applicationId: 'app-1', ownerActorId: 'student-actor', subjectProfileId: 'student-1',
    providerId: 'university-portal', institutionId: 'university-a',
    applicationType: 'TERTIARY_ADMISSION', academicYear: 2027
  }).application;
  const reviewed = transitionEducationApplication(draft, {
    type: 'PREPARE_REVIEW', applicationId: 'app-1', previewHash: 'immutable-preview', now: 1800000000000
  }).application;
  const approved = transitionEducationApplication(reviewed, {
    type: 'APPROVE_SUBMISSION', applicationId: 'app-1', actorId: 'student-actor',
    approvalId: 'approval-1', action: 'SUBMIT_THIS_APPLICATION',
    previewHash: 'immutable-preview', now: 1800000001000, expiresAt: 1800000601000
  }).application;
  const pending = transitionEducationApplication(approved, {
    type: 'BEGIN_SUBMISSION', applicationId: 'app-1', now: 1800000002000
  }).application;
  assert.equal(transitionEducationApplication(pending, {
    type: 'CONFIRM_PROVIDER_RECEIPT', applicationId: 'app-1',
    providerReference: 'REF-123', now: 1800000003000
  }).code, 'EDUCATION_PROVIDER_EVIDENCE_REQUIRED');
  const unknown = transitionEducationApplication(pending, {
    type: 'MARK_SUBMISSION_UNKNOWN', applicationId: 'app-1', now: 1800000003000
  }).application;
  assert.equal(unknown.status, 'SUBMISSION_UNKNOWN');
  assert.equal(transitionEducationApplication(unknown, {
    type: 'BEGIN_SUBMISSION', applicationId: 'app-1', now: 1800000004000
  }).code, 'EDUCATION_SUBMISSION_NOT_APPROVED');
  const confirmed = transitionEducationApplication(unknown, {
    type: 'CONFIRM_PROVIDER_RECEIPT', applicationId: 'app-1',
    providerReference: 'REF-123', evidenceId: 'portal-receipt-1', now: 1800000005000
  });
  assert.equal(confirmed.ok, true);
  assert.equal(confirmed.application.status, 'PROVIDER_CONFIRMED');
  assert.equal(confirmed.application.providerReceipt.providerReference, 'REF-123');
});


test('submission approval expires and cannot be reused', () => {
  const draft = createEducationApplication({
    applicationId: 'app-expiry', ownerActorId: 'actor', subjectProfileId: 'student-1',
    providerId: 'provider', institutionId: 'institution', applicationType: 'ADMISSION', academicYear: 2027
  }).application;
  const reviewed = transitionEducationApplication(draft, {
    type: 'PREPARE_REVIEW', applicationId: 'app-expiry', previewHash: 'preview', now: 1800000000000
  }).application;
  const approved = transitionEducationApplication(reviewed, {
    type: 'APPROVE_SUBMISSION', applicationId: 'app-expiry', actorId: 'actor', approvalId: 'once',
    action: 'SUBMIT_THIS_APPLICATION', previewHash: 'preview', now: 1800000001000,
    expiresAt: 1800000301000
  }).application;
  assert.equal(transitionEducationApplication(approved, {
    type: 'BEGIN_SUBMISSION', applicationId: 'app-expiry', now: 1800000301001
  }).code, 'EDUCATION_SUBMISSION_NOT_APPROVED');
  assert.equal(transitionEducationApplication(approved, {
    type: 'BEGIN_SUBMISSION', applicationId: 'app-expiry', now: 1800000200000
  }).application.status, 'SUBMISSION_PENDING');
});
