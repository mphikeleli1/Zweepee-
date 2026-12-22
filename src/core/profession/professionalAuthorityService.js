/**
 * Trusted professional reviewer authority boundary.
 *
 * This module does not verify credentials itself. It accepts attestations only
 * from an explicitly injected, server-side trusted provider. The reviewer
 * identity must equal the authenticated inbound actor supplied by Core; the
 * caller cannot nominate a different reviewer. Names, profile
 * text, model output and user-supplied claims are never proof of identity or
 * competence. No provider means no verification.
 */
const fail = (code) => ({ ok: false, code });
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const clean = (value, max = 180) =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;

export function createProfessionalAuthorityService({ provider } = {}) {
  if (!provider || typeof provider.verifyReviewerAuthority !== 'function') {
    throw new TypeError('Trusted professional authority provider is required');
  }

  return Object.freeze({
    async verifyReviewer({
      actorId, authenticatedActorId, reviewerActorId, productId, productVersion, jurisdiction,
      professionalBody = null, action = 'REVIEW', now = Date.now()
    } = {}) {
      if (!clean(actorId, 160) || !clean(authenticatedActorId, 160) ||
          !clean(reviewerActorId, 160) || authenticatedActorId !== reviewerActorId ||
          !clean(productId, 120) || !Number.isSafeInteger(productVersion) ||
          productVersion < 1 || !clean(jurisdiction, 100) ||
          !['REVIEW'].includes(action) || !Number.isFinite(now)) {
        return fail('PROFESSIONAL_REVIEWER_VERIFICATION_INPUT_INVALID');
      }

      let attestation;
      try {
        attestation = await provider.verifyReviewerAuthority({
          actorId, authenticatedActorId, reviewerActorId, productId, productVersion,
          jurisdiction: jurisdiction.trim(),
          professionalBody: clean(professionalBody, 160),
          action, requestedAt: now
        });
      } catch (_) {
        return fail('PROFESSIONAL_AUTHORITY_PROVIDER_UNAVAILABLE');
      }

      if (!isRecord(attestation) ||
          attestation.verified !== true ||
          attestation.identityVerified !== true ||
          attestation.credentialStatus !== 'CURRENT' ||
          attestation.authorityVerified !== true ||
          !Array.isArray(attestation.authorisedActions) ||
          !attestation.authorisedActions.includes('REVIEW') ||
          attestation.reviewerActorId !== reviewerActorId ||
          attestation.productId !== productId ||
          attestation.productVersion !== productVersion ||
          attestation.jurisdiction !== jurisdiction.trim() ||
          !clean(attestation.attestationId, 200) ||
          !Number.isFinite(attestation.verifiedAt) ||
          !Number.isFinite(attestation.validUntil) ||
          attestation.validUntil <= now) {
        return fail('PROFESSIONAL_REVIEWER_AUTHORITY_NOT_VERIFIED');
      }

      return {
        ok: true,
        outcome: 'PROFESSIONAL_REVIEWER_AUTHORITY_VERIFIED',
        attestation: {
          attestationId: attestation.attestationId,
          reviewerActorId,
          productId,
          productVersion,
          jurisdiction: jurisdiction.trim(),
          professionalBody: clean(attestation.professionalBody, 160),
          credentialStatus: 'CURRENT',
          identityVerified: true,
          authorityVerified: true,
          authorisedActions: ['REVIEW'],
          verifiedAt: attestation.verifiedAt,
          validUntil: attestation.validUntil,
          evidenceReference: clean(attestation.evidenceReference, 300)
        }
      };
    }

    async submitReviewDecision({
      actorId, authenticatedActorId, reviewerActorId, reviewRequestId,
      productId, productVersion, jurisdiction, decision, comments = null,
      professionalBody = null, now = Date.now()
    } = {}) {
      if (!clean(reviewRequestId, 160) ||
          !['ACCEPTED_WITH_COMMENTS', 'REVISION_REQUIRED', 'DECLINED'].includes(decision) ||
          (comments != null && (typeof comments !== 'string' || comments.length > 5000)) ||
          typeof provider.recordProfessionalReviewDecision !== 'function') {
        return fail('PROFESSIONAL_REVIEW_DECISION_INPUT_INVALID');
      }
      const verified = await this.verifyReviewer({
        actorId, authenticatedActorId, reviewerActorId, productId,
        productVersion, jurisdiction, professionalBody, action: 'REVIEW', now
      });
      if (!verified.ok) return verified;

      let receipt;
      try {
        receipt = await provider.recordProfessionalReviewDecision({
          reviewRequestId, productId, productVersion, reviewerActorId,
          attestation: verified.attestation, decision,
          comments: comments == null ? null : comments.trim(),
          recordedAt: now
        });
      } catch (_) {
        return fail('PROFESSIONAL_REVIEW_DECISION_STORE_UNAVAILABLE');
      }
      if (!isRecord(receipt) || receipt.persisted !== true ||
          receipt.reviewRequestId !== reviewRequestId ||
          receipt.productId !== productId ||
          receipt.productVersion !== productVersion ||
          receipt.reviewerActorId !== reviewerActorId ||
          receipt.decision !== decision ||
          !clean(receipt.decisionId, 180) ||
          !Number.isFinite(receipt.recordedAt)) {
        return fail('PROFESSIONAL_REVIEW_DECISION_RECEIPT_INVALID');
      }
      return {
        ok: true,
        outcome: 'PROFESSIONAL_REVIEW_DECISION_RECORDED',
        decision: {
          decisionId: receipt.decisionId, reviewRequestId,
          productId, productVersion, reviewerActorId, decision,
          recordedAt: receipt.recordedAt,
          approvalGranted: false, professionalSignOffGranted: false,
          finalApprovalStatus: 'NOT_APPROVED'
        }
      };
    },
  });
}
