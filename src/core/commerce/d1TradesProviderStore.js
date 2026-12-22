import { normaliseLocality, locationComponents } from '../location/localityMatching.js';
/**
 * Private, actor-owned tradesperson registration with consent-gated discovery.
 * Self-registration is never verification. Public search returns only records
 * independently marked VERIFIED and explicitly opted into public listing.
 */
const fail = (code) => ({ ok: false, code });
const validOwner = (v) => typeof v === 'string' && v.trim().length > 0 && v.length <= 128;
const clean = (v, max) => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').slice(0, max) : '';
const list = (v, maxItems, maxLength) => Array.isArray(v) && v.length > 0 &&
  v.length <= maxItems && v.every((x) => clean(x, maxLength).length > 0);

export function createD1TradesProviderStore(db, { now = () => Date.now() } = {}) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Core D1 trades provider store is required');
  }
  return Object.freeze({
    async register(actorId, input) {
      if (!validOwner(actorId) || !input || typeof input !== 'object' ||
          !clean(input.businessName, 160) || !clean(input.trade, 120) ||
          !list(input.specialisations, 20, 120) || !list(input.serviceAreas, 30, 120) ||
          !clean(input.experience, 500) || !list(input.credentialClaims, 20, 200) ||
          !clean(input.authorityCredentials, 400) || input.publicListingConsent !== true) return fail('TRADES_PROVIDER_REGISTRATION_INVALID');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_PROVIDER_CLOCK_INVALID');
      const businessName = clean(input.businessName, 160);
      const trade = clean(input.trade, 120);
      const specialisationsJson = JSON.stringify(input.specialisations.map((v) => clean(v, 120)));
      const serviceAreasJson = JSON.stringify(input.serviceAreas.map((v) => clean(v, 120)));
      const experienceJson = JSON.stringify({ description: clean(input.experience, 500) });
      const credentialClaimsJson = JSON.stringify(input.credentialClaims.map((v) => clean(v, 200)));
      const authorityCredentialsJson = JSON.stringify([clean(input.authorityCredentials, 400)]);
      try {
        const existing = await db.prepare(`
          SELECT business_name,trade,specialisations_json,service_areas_json,experience_json,
            credential_claims_json,authority_credentials_json,public_listing_consent,verification_status
          FROM core_trades_providers WHERE actor_id=? LIMIT 1
        `).bind(actorId).first();
        if (existing && existing.business_name === businessName && existing.trade === trade &&
            existing.specialisations_json === specialisationsJson &&
            existing.service_areas_json === serviceAreasJson && existing.experience_json === experienceJson &&
            existing.credential_claims_json === credentialClaimsJson &&
            existing.authority_credentials_json === authorityCredentialsJson && existing.public_listing_consent === 1) {
          return { ok: true, outcome: 'TRADES_PROVIDER_REGISTRATION_ALREADY_CURRENT',
            verificationStatus: existing.verification_status, publicListingConsent: true };
        }
      } catch (_) { return fail('TRADES_PROVIDER_REGISTRATION_LOOKUP_FAILED'); }
      const values = [
        actorId, businessName, trade, specialisationsJson, serviceAreasJson,
        experienceJson, credentialClaimsJson, authorityCredentialsJson, 'WHATSAPP_ACCOUNT', 1,
        'PENDING_REVIEW', '[]', 'NOT_DECLARED', timestamp, timestamp
      ];
      try {
        await db.prepare(`
          INSERT INTO core_trades_providers
          (actor_id,business_name,trade,specialisations_json,service_areas_json,experience_json,
           credential_claims_json,authority_credentials_json,contact_method,public_listing_consent,verification_status,
           verification_evidence_json,availability_status,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
          ON CONFLICT(actor_id) DO UPDATE SET
            business_name=excluded.business_name, trade=excluded.trade,
            specialisations_json=excluded.specialisations_json, service_areas_json=excluded.service_areas_json,
            experience_json=excluded.experience_json, credential_claims_json=excluded.credential_claims_json,
            authority_credentials_json=excluded.authority_credentials_json,
            public_listing_consent=excluded.public_listing_consent,
            verification_status='PENDING_REVIEW', verification_evidence_json='[]',
            verification_valid_until=NULL, verification_authority_id=NULL, verification_route=NULL,
            verification_authority_reference=NULL, verification_authority_checked_at=NULL,
            verification_scopes_json='[]', availability_status='NOT_DECLARED',
            profile_version=core_trades_providers.profile_version+1,
            updated_at=excluded.updated_at
        `).bind(...values).run();
        return { ok: true, outcome: 'TRADES_PROVIDER_REGISTERED_PENDING_VERIFICATION',
          verificationStatus: 'PENDING_REVIEW', publicListingConsent: true,
          message: 'Your provider profile is saved privately and awaiting verification. It is not yet visible to customers.' };
      } catch (_) {
        return fail('TRADES_PROVIDER_REGISTRATION_PERSISTENCE_FAILED');
      }
    },
    async withdrawPublicListingConsent(actorId) {
      if (!validOwner(actorId)) return fail('TRADES_PROVIDER_OWNER_REQUIRED');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_PROVIDER_CLOCK_INVALID');
      let current;
      try {
        current = await db.prepare(`
          SELECT profile_version,public_listing_consent
          FROM core_trades_providers WHERE actor_id=? LIMIT 1
        `).bind(actorId).first();
      } catch (_) { return fail('TRADES_PROVIDER_CONSENT_LOOKUP_FAILED'); }
      if (!current) return fail('TRADES_PROVIDER_NOT_FOUND');
      if (current.public_listing_consent !== 1) {
        return { ok: true, outcome: 'TRADES_PROVIDER_LISTING_ALREADY_WITHDRAWN', publicListingConsent: false };
      }
      const eventId = 'tpc-' + crypto.randomUUID();
      try {
        const results = await db.batch([
          db.prepare(`
            UPDATE core_trades_providers
            SET public_listing_consent=0, updated_at=?
            WHERE actor_id=? AND profile_version=? AND public_listing_consent=1
          `).bind(timestamp, actorId, current.profile_version),
          db.prepare(`
            INSERT INTO core_trades_provider_consent_audit (event_id,actor_id,event_type,recorded_at)
            SELECT ?,?,'PUBLIC_LISTING_WITHDRAWN',?
            WHERE EXISTS (
              SELECT 1 FROM core_trades_providers
              WHERE actor_id=? AND profile_version=? AND public_listing_consent=0 AND updated_at=?
            )
          `).bind(eventId, actorId, timestamp, actorId, current.profile_version, timestamp)
        ]);
        const changed = Number(results?.[0]?.meta?.changes || 0);
        const audited = Number(results?.[1]?.meta?.changes || 0);
        if (changed !== 1 || audited !== 1) return fail('TRADES_PROVIDER_CONSENT_CHANGED_RETRY_REQUIRED');
        return { ok: true, outcome: 'TRADES_PROVIDER_LISTING_WITHDRAWN', publicListingConsent: false };
      } catch (_) { return fail('TRADES_PROVIDER_CONSENT_WITHDRAWAL_FAILED'); }
    },
    async setAvailability(actorId, availabilityStatus) {
      if (!validOwner(actorId) ||
          !['AVAILABLE', 'LIMITED', 'UNAVAILABLE'].includes(availabilityStatus)) {
        return fail('TRADES_PROVIDER_AVAILABILITY_INPUT_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_PROVIDER_CLOCK_INVALID');
      try {
        const result = await db.prepare(`
          UPDATE core_trades_providers
          SET availability_status=?, updated_at=?
          WHERE actor_id=?
        `).bind(availabilityStatus, timestamp, actorId).run();
        const changed = Number(result?.meta?.changes || 0);
        if (changed !== 1) return fail('TRADES_PROVIDER_NOT_FOUND');
        return { ok: true, outcome: 'TRADES_PROVIDER_AVAILABILITY_UPDATED',
          availabilityStatus, updatedAt: timestamp };
      } catch (_) { return fail('TRADES_PROVIDER_AVAILABILITY_UPDATE_FAILED'); }
    },
    async getVerificationProgress(actorId) {
      if (!validOwner(actorId)) return fail('TRADES_PROVIDER_OWNER_REQUIRED');
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_PROVIDER_CLOCK_INVALID');
      try {
        const row = await db.prepare(`
          SELECT p.business_name,p.trade,p.verification_status,p.verification_valid_until,
            p.verification_authority_id,p.verification_route,p.verification_authority_reference,
            p.verification_authority_checked_at,p.verification_scopes_json,
            p.public_listing_consent,p.availability_status,
            (SELECT a.decision FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_decision,
            (SELECT a.decided_at FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_decided_at,
            (SELECT a.reason FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS latest_review_reason
          FROM core_trades_providers p WHERE p.actor_id=? LIMIT 1
        `).bind(actorId).first();
        if (!row) return { ok: true, provider: null };
        const expired = row.verification_status === 'VERIFIED' &&
          (!Number.isFinite(row.verification_valid_until) || row.verification_valid_until <= timestamp);
        const status = expired ? 'REVERIFICATION_REQUIRED'
          : row.latest_decision === 'MORE_EVIDENCE_REQUIRED' ? 'MORE_EVIDENCE_REQUIRED'
            : row.verification_status === 'VERIFIED' ? 'VERIFIED_CURRENT'
              : row.verification_status === 'REJECTED' || row.latest_decision === 'REJECTED'
                ? 'NOT_APPROVED' : row.verification_status === 'PENDING_REVIEW'
                  ? 'AWAITING_INDEPENDENT_REVIEW' : 'STATUS_REQUIRES_SUPPORT';
        const publicListingStatus = row.public_listing_consent !== 1 ? 'CONSENT_NOT_ACTIVE'
          : status === 'VERIFIED_CURRENT' && ['AVAILABLE', 'LIMITED'].includes(row.availability_status)
            ? 'ELIGIBLE_FOR_PUBLIC_SEARCH' : 'NOT_CURRENTLY_DISCOVERABLE';
        return {
          ok: true,
          provider: {
            businessName: row.business_name,
            trade: row.trade,
            verificationStatus: status,
            verificationValidUntil: row.verification_valid_until,
            verificationAuthorityId: row.verification_authority_id || null,
            verificationRoute: row.verification_route || null,
            verificationAuthorityReference: row.verification_authority_reference || null,
            verificationAuthorityCheckedAt: row.verification_authority_checked_at || null,
            verifiedScopes: JSON.parse(row.verification_scopes_json || '[]'),
            lastReviewOutcome: row.latest_decision || null,
            lastReviewedAt: row.latest_decided_at || null,
            evidenceRequest: row.latest_decision === 'MORE_EVIDENCE_REQUIRED'
              ? (typeof row.latest_review_reason === 'string' ? row.latest_review_reason.slice(0, 1000) : null)
              : null,
            publicListingConsent: row.public_listing_consent === 1,
            publicListingStatus,
            availabilityStatus: row.availability_status
          }
        };
      } catch (_) { return fail('TRADES_PROVIDER_VERIFICATION_PROGRESS_UNAVAILABLE'); }
    },
    async getEvidenceRequest(actorId) {
      if (!validOwner(actorId)) return fail('TRADES_PROVIDER_OWNER_REQUIRED');
      try {
        const row = await db.prepare(`
          SELECT p.profile_version,
            (SELECT a.decision_id FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS decision_id,
            (SELECT a.reason FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS reason,
            (SELECT a.decision FROM core_trades_provider_verification_audit a
              WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1) AS decision,
            (SELECT r.response_id FROM core_trades_provider_evidence_responses r
              WHERE r.actor_id=p.actor_id AND r.review_decision_id=(
                SELECT a.decision_id FROM core_trades_provider_verification_audit a
                WHERE a.actor_id=p.actor_id AND a.profile_version=p.profile_version ORDER BY a.decided_at DESC LIMIT 1
              ) LIMIT 1) AS response_id
          FROM core_trades_providers p WHERE p.actor_id=? LIMIT 1
        `).bind(actorId).first();
        if (!row) return { ok: true, request: null };
        if (row.decision !== 'MORE_EVIDENCE_REQUIRED' || !row.decision_id) {
          return { ok: true, request: null };
        }
        return { ok: true, request: {
          reviewDecisionId: row.decision_id, profileVersion: row.profile_version,
          reason: typeof row.reason === 'string' ? row.reason.slice(0, 1000) : null,
          alreadyResponded: Boolean(row.response_id)
        }};
      } catch (_) { return fail('TRADES_PROVIDER_EVIDENCE_REQUEST_LOOKUP_FAILED'); }
    },
    async submitEvidenceResponse(actorId, { reviewDecisionId, profileVersion, response, evidenceReference = null } = {}) {
      if (!validOwner(actorId) || typeof reviewDecisionId !== 'string' ||
          !/^tpv-[0-9a-f-]{36}$/i.test(reviewDecisionId) ||
          !Number.isSafeInteger(profileVersion) || profileVersion < 1 ||
          typeof response !== 'string' || !response.trim() || response.trim().length > 2000 ||
          (evidenceReference != null && (typeof evidenceReference !== 'string' || evidenceReference.trim().length > 500))) {
        return fail('TRADES_PROVIDER_EVIDENCE_RESPONSE_INVALID');
      }
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_PROVIDER_CLOCK_INVALID');
      const responseId = 'tpr-' + crypto.randomUUID();
      try {
        const result = await db.prepare(`
          INSERT INTO core_trades_provider_evidence_responses
            (response_id,review_decision_id,actor_id,profile_version,response_text,evidence_reference,submitted_at)
          SELECT ?,a.decision_id,p.actor_id,p.profile_version,?,?,?
          FROM core_trades_providers p
          JOIN core_trades_provider_verification_audit a ON a.actor_id=p.actor_id AND a.profile_version=p.profile_version
          WHERE p.actor_id=? AND p.profile_version=? AND a.decision_id=?
            AND a.decision='MORE_EVIDENCE_REQUIRED'
            AND a.decision_id=(SELECT latest.decision_id FROM core_trades_provider_verification_audit latest
              WHERE latest.actor_id=p.actor_id AND latest.profile_version=p.profile_version ORDER BY latest.decided_at DESC LIMIT 1)
        `).bind(responseId, response.trim(), evidenceReference?.trim() || null,
          timestamp, actorId, profileVersion, reviewDecisionId).run();
        if (Number(result?.meta?.changes || 0) !== 1) {
          const existing = await db.prepare(`
            SELECT response_id,response_text,evidence_reference,profile_version,submitted_at
            FROM core_trades_provider_evidence_responses
            WHERE actor_id=? AND review_decision_id=? LIMIT 1
          `).bind(actorId, reviewDecisionId).first();
          if (existing && existing.profile_version === profileVersion &&
              existing.response_text === response.trim() &&
              (existing.evidence_reference || null) === (evidenceReference?.trim() || null)) {
            return { ok: true, outcome: 'TRADES_PROVIDER_EVIDENCE_RESPONSE_SUBMITTED',
              responseId: existing.response_id, submittedAt: existing.submitted_at,
              status: 'AWAITING_INDEPENDENT_REVIEW', replay: true,
              note: 'Your response is already recorded for the reviewer. Verification status has not changed.' };
          }
          return existing ? fail('TRADES_PROVIDER_EVIDENCE_RESPONSE_ALREADY_SUBMITTED')
            : fail('TRADES_PROVIDER_EVIDENCE_REQUEST_STALE');
        }
        return { ok: true, outcome: 'TRADES_PROVIDER_EVIDENCE_RESPONSE_SUBMITTED',
          responseId, submittedAt: timestamp, status: 'AWAITING_INDEPENDENT_REVIEW',
          note: 'Your response is recorded for the reviewer. Verification status has not changed.' };
      } catch (_) { return fail('TRADES_PROVIDER_EVIDENCE_RESPONSE_PERSISTENCE_FAILED'); }
    },
    async getOwned(actorId) {
      if (!validOwner(actorId)) return fail('TRADES_PROVIDER_OWNER_REQUIRED');
      const row = await db.prepare(`SELECT * FROM core_trades_providers WHERE actor_id=? LIMIT 1`).bind(actorId).first();
      if (!row) return { ok: true, provider: null };
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_PROVIDER_CLOCK_INVALID');
      try {
        return { ok: true, provider: {
          actorId: row.actor_id, businessName: row.business_name, trade: row.trade,
          specialisations: JSON.parse(row.specialisations_json), serviceAreas: JSON.parse(row.service_areas_json),
          experience: JSON.parse(row.experience_json), credentialClaims: JSON.parse(row.credential_claims_json),
          authorityCredentials: JSON.parse(row.authority_credentials_json || '[]'),
          publicListingConsent: row.public_listing_consent === 1,
          verificationStatus: row.verification_status === 'VERIFIED' &&
            (!Number.isFinite(row.verification_valid_until) || row.verification_valid_until <= timestamp)
            ? 'REVERIFICATION_REQUIRED' : row.verification_status,
          verificationValidUntil: row.verification_valid_until,
          availabilityStatus: row.availability_status, profileVersion: row.profile_version
        }};
      } catch (_) { return fail('TRADES_PROVIDER_RECORD_INVALID'); }
    },
    async listVerified({ trade = '', specialisation = '', location, limit = 10 } = {}) {
      const wantedTrade = clean(trade, 120).toLocaleLowerCase();
      const wantedSpecialisation = clean(specialisation, 160).toLocaleLowerCase();
      const wantedLocation = clean(location, 120);
      // A customer may provide a suburb and its parent town/city, e.g. "Sandton, Johannesburg".
      // Match only declared area names/components; never infer a radius or neighbouring suburb.
      const requestedAreas = locationComponents(wantedLocation);
      const timestamp = now();
      if (!Number.isSafeInteger(timestamp) || timestamp < 0) return fail('TRADES_PROVIDER_CLOCK_INVALID');
      if ((!wantedTrade && !wantedSpecialisation) || !wantedLocation ||
          !Number.isInteger(limit) || limit < 1 || limit > 25) {
        return fail('TRADES_PROVIDER_SEARCH_INVALID');
      }
      const providers = [];
      const pageSize = 250;
      let cursor = '';
      // Keyset pagination ensures matching providers are not hidden behind an
      // arbitrary first-page cutoff as the verified provider directory grows.
      while (true) {
        const result = await db.prepare(`
          SELECT actor_id,business_name,trade,specialisations_json,service_areas_json,
            experience_json,availability_status,profile_version,verification_valid_until,
            verification_authority_id,verification_route,verification_authority_reference,
            verification_authority_checked_at,verification_scopes_json
          FROM core_trades_providers
          WHERE verification_status='VERIFIED' AND verification_valid_until > ? AND public_listing_consent=1
            AND availability_status IN ('AVAILABLE','LIMITED')
            AND actor_id > ?
            AND CASE
              WHEN ? <> '' AND ? <> '' THEN
                lower(trim(trade))=? AND EXISTS (
                  SELECT 1 FROM json_each(core_trades_providers.specialisations_json) AS skill
                  WHERE lower(trim(skill.value))=?
                )
              WHEN ? <> '' THEN lower(trim(trade))=?
              ELSE EXISTS (
                SELECT 1 FROM json_each(core_trades_providers.specialisations_json) AS skill
                WHERE lower(trim(skill.value))=?
              )
            END
            AND CASE
              WHEN ? <> '' AND ? <> '' THEN
                EXISTS (SELECT 1 FROM json_each(core_trades_providers.verification_scopes_json) AS verified_scope
                  WHERE lower(trim(verified_scope.value))=?)
                AND EXISTS (SELECT 1 FROM json_each(core_trades_providers.verification_scopes_json) AS verified_scope
                  WHERE lower(trim(verified_scope.value))=?)
              WHEN ? <> '' THEN EXISTS (
                SELECT 1 FROM json_each(core_trades_providers.verification_scopes_json) AS verified_scope
                WHERE lower(trim(verified_scope.value))=?
              )
              ELSE EXISTS (
                SELECT 1 FROM json_each(core_trades_providers.verification_scopes_json) AS verified_scope
                WHERE lower(trim(verified_scope.value))=?
              )
            END
          ORDER BY actor_id ASC LIMIT ?
        `).bind(timestamp, cursor,
          wantedTrade, wantedSpecialisation, wantedTrade, wantedSpecialisation,
          wantedTrade, wantedTrade, wantedSpecialisation,
          wantedTrade, wantedSpecialisation, wantedTrade, wantedSpecialisation,
          wantedTrade, wantedTrade, wantedSpecialisation, pageSize).all();
        const rows = Array.isArray(result?.results) ? result.results : [];
        for (const row of rows) {
          try {
            const areas = JSON.parse(row.service_areas_json);
            const declaredAreas = Array.isArray(areas)
              ? areas.flatMap((area) => String(area).split(',')).map(normaliseLocality).filter(Boolean)
              : [];
            const matchedAreas = declaredAreas.filter((area) => requestedAreas.includes(area));
            if (!matchedAreas.length) continue;
            const specificity = Math.max(...matchedAreas.map((area) => area.length));
            const verifiedScopes = JSON.parse(row.verification_scopes_json || '[]');
            const verifiedScopeSet = new Set(verifiedScopes.map((scope) => normaliseLocality(scope)));
            const verifiedSpecialisations = JSON.parse(row.specialisations_json)
              .filter((scope) => verifiedScopeSet.has(normaliseLocality(scope)));
            providers.push({
              providerId: row.actor_id, businessName: row.business_name, trade: row.trade,
              specialisations: verifiedSpecialisations, verifiedScopes, serviceAreas: areas,
              matchedServiceArea: matchedAreas.sort((a, b) => b.length - a.length)[0],
              availabilityStatus: row.availability_status, profileVersion: row.profile_version,
              verificationAuthorityId: row.verification_authority_id || null,
              verificationRoute: row.verification_route || null,
              verificationAuthorityReference: row.verification_authority_reference || null,
              verificationAuthorityCheckedAt: row.verification_authority_checked_at || null,
              _locationSpecificity: specificity
            });
          } catch (_) { /* Invalid provider records are excluded from discovery. */ }
        }
        if (rows.length < pageSize) break;
        const nextCursor = String(rows[rows.length - 1]?.actor_id || '');
        if (!nextCursor || nextCursor <= cursor) return fail('TRADES_PROVIDER_SEARCH_PAGINATION_FAILED');
        cursor = nextCursor;
      }
      providers.sort((a, b) => b._locationSpecificity - a._locationSpecificity ||
        a.businessName.localeCompare(b.businessName));
      return { ok: true, providers: providers.slice(0, limit).map(({ _locationSpecificity, ...provider }) => provider) };
    }
  });
}

