/**
 * Education domain contracts and deterministic application state transitions.
 *
 * This module is intentionally storage- and provider-neutral. It does not
 * persist child data, submit applications, or claim provider outcomes.
 */
export const EDUCATION_PROFILE_TYPES = Object.freeze([
  'PARENT_GUARDIAN', 'LEARNER', 'TERTIARY_STUDENT', 'ADULT_LEARNER'
]);

export const EDUCATION_APPLICATION_STATES = Object.freeze([
  'DRAFT',
  'READY_FOR_REVIEW',
  'APPROVED',
  'SUBMISSION_PENDING',
  'SUBMISSION_UNKNOWN',
  'PROVIDER_CONFIRMED',
  'REJECTED',
  'WAITLISTED',
  'WITHDRAWN'
]);

const PROFILE_TYPES = new Set(EDUCATION_PROFILE_TYPES);
const APPLICATION_STATES = new Set(EDUCATION_APPLICATION_STATES);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clean = (value, max = 160) => typeof value === 'string' ? value.trim().slice(0, max) : '';

function fail(code) {
  return { ok: false, code };
}

/**
 * Validate a minimal profile relationship. Callers must keep each child/student
 * record separate and store sensitive documents only in an approved encrypted
 * document store, never in generic journey JSON.
 */
export function validateEducationProfile(input = {}) {
  if (!isRecord(input)) return fail('EDUCATION_PROFILE_INVALID');
  const profileId = clean(input.profileId, 128);
  const actorId = clean(input.actorId, 160);
  const profileType = input.profileType;
  if (!profileId || !actorId || !PROFILE_TYPES.has(profileType)) {
    return fail('EDUCATION_PROFILE_IDENTITY_INVALID');
  }

  const displayName = clean(input.displayName, 160);
  if (!displayName) return fail('EDUCATION_PROFILE_NAME_REQUIRED');

  if (profileType === 'LEARNER') {
    const guardianProfileId = clean(input.guardianProfileId, 128);
    if (!guardianProfileId || guardianProfileId === profileId) {
      return fail('LEARNER_GUARDIAN_REQUIRED');
    }
    if (input.guardianAuthorityConfirmed !== true) {
      return fail('GUARDIAN_AUTHORITY_NOT_CONFIRMED');
    }
    if (input.guardianConsentAt == null || !Number.isSafeInteger(input.guardianConsentAt) || input.guardianConsentAt <= 0) {
      return fail('GUARDIAN_CONSENT_REQUIRED');
    }
  }

  if (profileType !== 'LEARNER' && input.guardianProfileId != null) {
    return fail('UNEXPECTED_GUARDIAN_LINK');
  }

  return {
    ok: true,
    profile: Object.freeze({
      profileId,
      actorId,
      profileType,
      displayName,
      ...(profileType === 'LEARNER' ? {
        guardianProfileId: clean(input.guardianProfileId, 128),
        guardianAuthorityConfirmed: true,
        guardianConsentAt: input.guardianConsentAt
      } : {}),
      createdAt: Number.isSafeInteger(input.createdAt) && input.createdAt > 0 ? input.createdAt : null
    })
  };
}

export function createEducationApplication(input = {}) {
  if (!isRecord(input)) return fail('EDUCATION_APPLICATION_INVALID');
  const required = ['applicationId', 'ownerActorId', 'subjectProfileId', 'providerId', 'institutionId', 'applicationType'];
  for (const key of required) {
    if (!clean(input[key], 180)) return fail('EDUCATION_APPLICATION_FIELD_REQUIRED:' + key);
  }
  if (!Number.isInteger(input.academicYear) || input.academicYear < 2020 || input.academicYear > 2200) {
    return fail('EDUCATION_ACADEMIC_YEAR_INVALID');
  }
  if (input.status != null && input.status !== 'DRAFT') return fail('EDUCATION_APPLICATION_MUST_START_DRAFT');
  return {
    ok: true,
    application: Object.freeze({
      applicationId: clean(input.applicationId, 180),
      ownerActorId: clean(input.ownerActorId, 160),
      subjectProfileId: clean(input.subjectProfileId, 128),
      providerId: clean(input.providerId, 180),
      institutionId: clean(input.institutionId, 180),
      applicationType: clean(input.applicationType, 100),
      academicYear: input.academicYear,
      status: 'DRAFT',
      previewHash: null,
      approval: null,
      providerReceipt: null,
      createdAt: Number.isSafeInteger(input.createdAt) && input.createdAt > 0 ? input.createdAt : null,
      updatedAt: Number.isSafeInteger(input.createdAt) && input.createdAt > 0 ? input.createdAt : null
    })
  };
}

/**
 * Every transition is bound to one application ID and one immutable preview.
 * This is a domain contract only: external execution must still use the
 * universal execution layer and an authorised provider adapter.
 */
export function transitionEducationApplication(application, command = {}) {
  if (!isRecord(application) || !APPLICATION_STATES.has(application.status)) {
    return fail('EDUCATION_APPLICATION_STATE_INVALID');
  }
  if (!isRecord(command) || command.applicationId !== application.applicationId) {
    return fail('EDUCATION_APPLICATION_ID_MISMATCH');
  }
  if (!Number.isSafeInteger(command.now) || command.now <= 0) return fail('EDUCATION_TRANSITION_TIME_INVALID');

  const next = { ...application, updatedAt: command.now };
  switch (command.type) {
    case 'PREPARE_REVIEW': {
      if (application.status !== 'DRAFT') return fail('EDUCATION_REVIEW_TRANSITION_INVALID');
      const previewHash = clean(command.previewHash, 128);
      if (!previewHash) return fail('EDUCATION_PREVIEW_HASH_REQUIRED');
      next.status = 'READY_FOR_REVIEW';
      next.previewHash = previewHash;
      break;
    }
    case 'APPROVE_SUBMISSION': {
      if (application.status !== 'READY_FOR_REVIEW') return fail('EDUCATION_APPROVAL_TRANSITION_INVALID');
      if (clean(command.previewHash, 128) !== application.previewHash) return fail('EDUCATION_APPROVAL_PREVIEW_MISMATCH');
      if (clean(command.actorId, 160) !== application.ownerActorId) return fail('EDUCATION_APPROVER_MISMATCH');
      const approvalId = clean(command.approvalId, 180);
      if (!approvalId) return fail('EDUCATION_ACTION_APPROVAL_ID_REQUIRED');
      if (!Number.isSafeInteger(command.expiresAt) || command.expiresAt <= command.now || command.expiresAt > command.now + 15 * 60 * 1000) return fail('EDUCATION_APPROVAL_EXPIRY_INVALID');
      if (command.action !== 'SUBMIT_THIS_APPLICATION') return fail('EDUCATION_ACTION_APPROVAL_SCOPE_INVALID');
      next.status = 'APPROVED';
      next.approval = Object.freeze({
        approvalId,
        applicationId: application.applicationId,
        actorId: command.actorId,
        action: command.action,
        previewHash: application.previewHash,
        approvedAt: command.now,
        expiresAt: command.expiresAt
      });
      break;
    }
    case 'BEGIN_SUBMISSION': {
      if (!Number.isSafeInteger(command.now) || !application.approval || !Number.isSafeInteger(application.approval.expiresAt) || command.now > application.approval.expiresAt ||
          application.status !== 'APPROVED' ||
          application.approval.applicationId !== application.applicationId ||
          application.approval.previewHash !== application.previewHash ||
          application.approval.action !== 'SUBMIT_THIS_APPLICATION') {
        return fail('EDUCATION_SUBMISSION_NOT_APPROVED');
      }
      next.status = 'SUBMISSION_PENDING';
      break;
    }
    case 'MARK_SUBMISSION_UNKNOWN': {
      if (application.status !== 'SUBMISSION_PENDING') return fail('EDUCATION_UNKNOWN_TRANSITION_INVALID');
      next.status = 'SUBMISSION_UNKNOWN';
      break;
    }
    case 'CONFIRM_PROVIDER_RECEIPT': {
      if (!['SUBMISSION_PENDING', 'SUBMISSION_UNKNOWN'].includes(application.status)) {
        return fail('EDUCATION_PROVIDER_CONFIRMATION_TRANSITION_INVALID');
      }
      const providerReference = clean(command.providerReference, 180);
      const evidenceId = clean(command.evidenceId, 180);
      if (!providerReference || !evidenceId) return fail('EDUCATION_PROVIDER_EVIDENCE_REQUIRED');
      next.status = 'PROVIDER_CONFIRMED';
      next.providerReceipt = Object.freeze({
        providerReference,
        evidenceId,
        confirmedAt: command.now
      });
      break;
    }
    case 'MARK_REJECTED':
    case 'MARK_WAITLISTED': {
      if (!['SUBMISSION_PENDING', 'SUBMISSION_UNKNOWN', 'PROVIDER_CONFIRMED'].includes(application.status)) {
        return fail('EDUCATION_PROVIDER_STATUS_TRANSITION_INVALID');
      }
      if (!clean(command.evidenceId, 180)) return fail('EDUCATION_PROVIDER_EVIDENCE_REQUIRED');
      next.status = command.type === 'MARK_REJECTED' ? 'REJECTED' : 'WAITLISTED';
      break;
    }
    case 'WITHDRAW': {
      if (['PROVIDER_CONFIRMED', 'REJECTED', 'WAITLISTED', 'WITHDRAWN'].includes(application.status)) {
        return fail('EDUCATION_WITHDRAW_TRANSITION_INVALID');
      }
      next.status = 'WITHDRAWN';
      break;
    }
    default:
      return fail('EDUCATION_TRANSITION_UNSUPPORTED');
  }
  return { ok: true, application: Object.freeze(next) };
}
