/**
 * Independent trades-provider verification and reviewer workflow.
 * No self-approval: both reviewer authority and provider credentials must be
 * independently attested by an injected trusted server-side integration.
 */
const fail = (code) => ({ ok: false, code });
const clean = (v, max = 200) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;
const record = (v) => v && typeof v === 'object' && !Array.isArray(v);

export function createTradesProviderVerificationService({ db, provider, now = () => Date.now() } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Core D1 database is required for trades verification');
  }
  const configured = provider &&
    typeof provider.authorizeTradesReviewer === 'function' &&
    typeof provider.verifyTradesProviderCredentials === 'function';
  return Object.freeze({
    async listPending({ authenticatedReviewerId, limit = 25 } = {}) {
      if (!configured) return fail('TRADES_VERIFICATION_PROVIDER_NOT_CONFIGURED');
      if (!clean(authenticatedReviewerId, 128) || !Number.isInteger(limit) || limit < 1 || limit > 50) {
        return fail('TRADES_VERIFICATION_REVIEWER_INPUT_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_VERIFICATION_CLOCK_INVALID');
      let authority;
      try {
        authority = await provider.authorizeTradesReviewer({ reviewerActorId: authenticatedReviewerId, action: 'LIST_PENDING_TRADES_PROVIDERS' });
      } catch (_) { return fail('TRADES_VERIFICATION_AUTHORITY_UNAVAILABLE'); }
      if (!record(authority) || authority.authorized !== true ||
          authority.reviewerActorId !== authenticatedReviewerId ||
          !clean(authority.attestationId, 200) || !Number.isFinite(authority.validUntil) ||
          authority.validUntil <= timestamp) return fail('TRADES_VERIFICATION_REVIEWER_NOT_AUTHORIZED');
      try {
        const result = await db.prepare(`
          SELECT p.actor_id,p.business_name,p.trade,p.specialisations_json,p.service_areas_json,
            p.experience_json,p.credential_claims_json,p.authority_credentials_json,p.profile_version,
            p.verification_status,p.verification_valid_until,p.created_at,p.updated_at,
            (SELECT a.decision_id FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_decision_id,
            (SELECT a.decision FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_decision,
            (SELECT a.reason FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_review_reason,
            (SELECT a.authority_id FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_authority_id,
            (SELECT a.verification_route FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_verification_route,
            (SELECT a.authority_reference FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_authority_reference,
            (SELECT a.authority_checked_at FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_authority_checked_at,
            (SELECT a.verification_scopes_json FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_verification_scopes_json,
            (SELECT r.response_id FROM core_trades_provider_evidence_responses r
              WHERE r.actor_id=p.actor_id AND r.review_decision_id=(
                SELECT a.decision_id FROM core_trades_provider_verification_audit a
                WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1
              ) LIMIT 1) AS response_id,
            (SELECT r.response_text FROM core_trades_provider_evidence_responses r
              WHERE r.actor_id=p.actor_id AND r.review_decision_id=(
                SELECT a.decision_id FROM core_trades_provider_verification_audit a
                WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1
              ) LIMIT 1) AS provider_response,
            (SELECT r.evidence_reference FROM core_trades_provider_evidence_responses r
              WHERE r.actor_id=p.actor_id AND r.review_decision_id=(
                SELECT a.decision_id FROM core_trades_provider_verification_audit a
                WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1
              ) LIMIT 1) AS provider_evidence_reference,
            (SELECT r.submitted_at FROM core_trades_provider_evidence_responses r
              WHERE r.actor_id=p.actor_id AND r.review_decision_id=(
                SELECT a.decision_id FROM core_trades_provider_verification_audit a
                WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1
              ) LIMIT 1) AS response_submitted_at
          FROM core_trades_providers p
          WHERE p.public_listing_consent=1 AND (
            p.verification_status='PENDING_REVIEW' OR
            (p.verification_status='VERIFIED' AND p.verification_valid_until <= ?)
          )
          ORDER BY CASE WHEN response_submitted_at IS NOT NULL THEN 0 ELSE 1 END,
            p.created_at ASC LIMIT ?
        `).bind(timestamp, limit).all();
        return { ok: true, cases: (result.results || []).map((row) => ({
          providerActorId: row.actor_id, businessName: row.business_name, trade: row.trade,
          specialisations: JSON.parse(row.specialisations_json),
          serviceAreas: JSON.parse(row.service_areas_json),
          experience: JSON.parse(row.experience_json),
          credentialClaims: JSON.parse(row.credential_claims_json),
          authorityCredentials: JSON.parse(row.authority_credentials_json || '[]'),
          profileVersion: row.profile_version,
          reviewReason: row.latest_decision === 'MORE_EVIDENCE_REQUIRED'
            ? (row.response_submitted_at ? 'PROVIDER_RESPONSE_RECEIVED' : 'AWAITING_PROVIDER_RESPONSE')
            : row.verification_status === 'VERIFIED' ? 'REVERIFICATION_REQUIRED' : 'NEW_PROVIDER',
          latestDecisionId: row.latest_decision_id || null,
          latestDecision: row.latest_decision || null,
          latestReviewReason: row.latest_review_reason || null,
          verificationAuthorityId: row.latest_authority_id || null,
          verificationRoute: row.latest_verification_route || null,
          verificationAuthorityReference: row.latest_authority_reference || null,
          verificationAuthorityCheckedAt: row.latest_authority_checked_at || null,
          verifiedScopes: JSON.parse(row.latest_verification_scopes_json || '[]'),
          providerResponse: row.provider_response || null,
          providerEvidenceReference: row.provider_evidence_reference || null,
          responseSubmittedAt: row.response_submitted_at || null,
          verificationValidUntil: row.verification_valid_until,
          submittedAt: row.created_at, updatedAt: row.updated_at
        })) };
      } catch (_) { return fail('TRADES_VERIFICATION_QUEUE_UNAVAILABLE'); }
    },

    async review({ authenticatedReviewerId, providerActorId, expectedProfileVersion, decision, reason = null } = {}) {
      if (!configured) return fail('TRADES_VERIFICATION_PROVIDER_NOT_CONFIGURED');
      if (!clean(authenticatedReviewerId, 128) || !clean(providerActorId, 128) ||
          !Number.isSafeInteger(expectedProfileVersion) || expectedProfileVersion < 1 ||
          !['VERIFY','REJECT','REQUEST_MORE_EVIDENCE'].includes(decision) ||
          (reason != null && (typeof reason !== 'string' || reason.length > 2000))) {
        return fail('TRADES_VERIFICATION_REVIEW_INPUT_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_VERIFICATION_CLOCK_INVALID');
      let reviewer;
      try {
        reviewer = await provider.authorizeTradesReviewer({
          reviewerActorId: authenticatedReviewerId, action: 'REVIEW_TRADES_PROVIDER',
          providerActorId, profileVersion: expectedProfileVersion
        });
      } catch (_) { return fail('TRADES_VERIFICATION_AUTHORITY_UNAVAILABLE'); }
      if (!record(reviewer) || reviewer.authorized !== true ||
          reviewer.reviewerActorId !== authenticatedReviewerId ||
          !clean(reviewer.attestationId, 200) || !Number.isFinite(reviewer.validUntil) ||
          reviewer.validUntil <= timestamp) return fail('TRADES_VERIFICATION_REVIEWER_NOT_AUTHORIZED');

      let row;
      try {
        row = await db.prepare(`
          SELECT actor_id,business_name,trade,specialisations_json,service_areas_json,
            experience_json,credential_claims_json,authority_credentials_json,public_listing_consent,profile_version,verification_status,verification_valid_until
          FROM core_trades_providers WHERE actor_id=? LIMIT 1
        `).bind(providerActorId).first();
      } catch (_) { return fail('TRADES_VERIFICATION_PROFILE_LOOKUP_FAILED'); }
      const reverifyExpired = row?.verification_status === 'VERIFIED' &&
        Number.isFinite(row.verification_valid_until) && row.verification_valid_until <= timestamp;
      if (!row || (row.verification_status !== 'PENDING_REVIEW' && !reverifyExpired) ||
          row.profile_version !== expectedProfileVersion || row.public_listing_consent !== 1) {
        return fail('TRADES_VERIFICATION_PROFILE_STALE_OR_INELIGIBLE');
      }

      try {
        const latestRequest = await db.prepare(`
          SELECT a.decision_id,a.decision,
            (SELECT r.response_id FROM core_trades_provider_evidence_responses r
              WHERE r.actor_id=a.actor_id AND r.review_decision_id=a.decision_id
                AND r.profile_version=a.profile_version LIMIT 1) AS response_id
          FROM core_trades_provider_verification_audit a
          WHERE a.actor_id=? AND a.profile_version=? ORDER BY a.decided_at DESC LIMIT 1
        `).bind(providerActorId, expectedProfileVersion).first();
        if (latestRequest?.decision === 'MORE_EVIDENCE_REQUIRED' && !latestRequest.response_id) {
          return fail('TRADES_VERIFICATION_PROVIDER_RESPONSE_REQUIRED');
        }
      } catch (_) { return fail('TRADES_VERIFICATION_RESPONSE_LOOKUP_FAILED'); }

      let credential = null;
      if (decision === 'VERIFY') {
        try {
          credential = await provider.verifyTradesProviderCredentials({
            providerActorId, profileVersion: expectedProfileVersion,
            businessName: row.business_name, trade: row.trade,
            specialisations: JSON.parse(row.specialisations_json),
            credentialClaims: JSON.parse(row.credential_claims_json),
            authorityCredentials: JSON.parse(row.authority_credentials_json || '[]')
          });
        } catch (_) { return fail('TRADES_CREDENTIAL_VERIFICATION_UNAVAILABLE'); }
        const declaredScopes = [row.trade, ...JSON.parse(row.specialisations_json)]
          .map((scope) => clean(scope, 160)?.toLocaleLowerCase()).filter(Boolean);
        const verifiedScopeMatch = Array.isArray(credential?.verifiedScopes) &&
          credential.verifiedScopes.some((scope) => {
            const value = clean(scope, 160)?.toLocaleLowerCase();
            return value && declaredScopes.includes(value);
          });
        if (!record(credential) || credential.verified !== true ||
            credential.identityVerified !== true || credential.identityAccountBindingVerified !== true ||
            credential.businessVerified !== true || credential.credentialsCurrent !== true ||
            credential.issuerConfirmed !== true || credential.scopeMatch !== true || !verifiedScopeMatch ||
            !clean(credential.authorityId, 160) || !clean(credential.verificationRoute, 100) ||
            (credential.verificationRoute === 'CONTRACTED_VERIFICATION_PARTNER' && credential.statutoryAuthorityStatus !== 'NON_STATUTORY') ||
            (credential.verificationRoute !== 'CONTRACTED_VERIFICATION_PARTNER' && credential.statutoryAuthorityStatus !== 'STATUTORY_AUTHORITY_CONFIRMED') ||
            !clean(credential.authorityReference, 300) ||
            !Array.isArray(credential.verifiedScopes) || credential.verifiedScopes.length < 1 ||
            credential.verifiedScopes.length > 30 || credential.verifiedScopes.some((scope) => !clean(scope, 160)) ||
            !Number.isFinite(credential.authorityCheckedAt) || credential.authorityCheckedAt > timestamp ||
            !Number.isFinite(credential.validUntil) || credential.validUntil <= timestamp ||
            credential.providerActorId !== providerActorId ||
            credential.profileVersion !== expectedProfileVersion ||
            !clean(credential.verificationProvider, 120) ||
            !clean(credential.attestationId, 200) ||
            !Array.isArray(credential.evidenceReferences) || credential.evidenceReferences.length === 0 ||
            credential.evidenceReferences.some((item) => !clean(item, 300))) {
          return fail('TRADES_CREDENTIALS_NOT_INDEPENDENTLY_VERIFIED');
        }
      }

      const status = decision === 'VERIFY' ? 'VERIFIED'
        : decision === 'REJECT' ? 'REJECTED' : 'PENDING_REVIEW';
      const auditDecision = decision === 'VERIFY' ? 'VERIFIED'
        : decision === 'REJECT' ? 'REJECTED' : 'MORE_EVIDENCE_REQUIRED';
      const decisionId = 'tpv-' + crypto.randomUUID();
      const evidenceRefs = credential?.evidenceReferences || [];
      const verifiedScopes = credential?.verifiedScopes || [];
      try {
        const update = db.prepare(`
          UPDATE core_trades_providers SET verification_status=?, verification_evidence_json=?,
            verification_valid_until=?, verification_authority_id=?, verification_route=?,
            verification_authority_reference=?, verification_authority_checked_at=?,
            verification_scopes_json=?, updated_at=?
          WHERE actor_id=? AND profile_version=? AND verification_status=?
            AND (verification_status='PENDING_REVIEW' OR verification_valid_until<=?)
            AND public_listing_consent=1
        `).bind(status, JSON.stringify(evidenceRefs), credential?.validUntil || null,
          credential?.authorityId || null, credential?.verificationRoute || null,
          credential?.authorityReference || null, credential?.authorityCheckedAt || null,
          JSON.stringify(verifiedScopes), timestamp,
          providerActorId, expectedProfileVersion, row.verification_status, timestamp);
        const audit = db.prepare(`
          INSERT INTO core_trades_provider_verification_audit
          (decision_id,actor_id,profile_version,reviewer_actor_id,decision,verification_provider,
           attestation_id,evidence_references_json,reason,decided_at,verification_valid_until,
           authority_id,verification_route,authority_reference,authority_checked_at,verification_scopes_json)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?
          WHERE EXISTS (
            SELECT 1 FROM core_trades_providers
            WHERE actor_id=? AND profile_version=? AND verification_status=? AND updated_at=?
          )
        `).bind(decisionId, providerActorId, expectedProfileVersion, authenticatedReviewerId,
          auditDecision, credential?.verificationProvider || 'REVIEWER_ONLY',
          credential?.attestationId || reviewer.attestationId, JSON.stringify(evidenceRefs),
          reason == null ? null : reason.trim(), timestamp, credential?.validUntil || null,
          credential?.authorityId || null, credential?.verificationRoute || null,
          credential?.authorityReference || null, credential?.authorityCheckedAt || null,
          JSON.stringify(verifiedScopes), providerActorId, expectedProfileVersion, status, timestamp);
        const results = await db.batch([update, audit]);
        const changed = Number(results?.[0]?.meta?.changes || 0);
        const audited = Number(results?.[1]?.meta?.changes || 0);
        if (changed !== 1 || audited !== 1) return fail('TRADES_VERIFICATION_PROFILE_CHANGED_RETRY_REQUIRED');
      } catch (_) { return fail('TRADES_VERIFICATION_DECISION_PERSISTENCE_FAILED'); }
      return {
        ok: true, outcome: 'TRADES_PROVIDER_VERIFICATION_DECISION_RECORDED',
        providerStatus: status, decisionId, profileVersion: expectedProfileVersion,
        publicDiscoveryEligible: status === 'VERIFIED',
        note: status === 'VERIFIED'
          ? 'Independent verification recorded. Public discovery still requires consent and declared availability.'
          : status === 'REJECTED'
            ? 'Provider rejected and excluded from discovery.'
            : 'Additional evidence requested. Provider remains hidden from discovery.'
      };
    }
  });
}
