import { hasProviderAdapterContract } from '../core/execution/providerAdapterContract.js';
/**
 * Deterministic employment execution pipeline.
 *
 * Candidate onboarding is the source of truth. With the applicant's standing
 * mandate, this engine queues employer introductions and job applications,
 * then tracks provider-confirmed outcomes. It never reports a queued item as sent.
 */
import { AgentSelfAwareness } from '../agents/selfAwareness.js';
import { rankEmploymentVacanciesWithAI } from './intelligence.js';

const now = () => Date.now();
// Public Lever boards refresh every six hours. If the source has not been
// successfully refreshed for 48 hours, its vacancies are no longer safe to
// present or submit against, even when the provider omitted a closing date.
const LEVER_SOURCE_FRESHNESS_MS = 48 * 60 * 60 * 1000;
const id = (prefix) => `${prefix}_${now()}_${Math.random().toString(36).slice(2, 10)}`;
const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch (_) { return fallback; }
};
const normalise = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const STOP_WORDS = new Set(['and', 'the', 'for', 'with', 'from', 'have', 'has', 'had', 'you', 'your', 'are', 'was', 'were', 'this', 'that', 'job', 'work', 'looking', 'experience', 'years', 'year']);
const words = (value) => normalise(value).split(' ').filter((word) => word.length > 2 && !STOP_WORDS.has(word));
const containsTerm = (text, term) => {
  const haystack = ' ' + normalise(text) + ' ';
  const needle = normalise(term);
  if (!needle) return false;
  if (haystack.includes(' ' + needle + ' ')) return true;
  // Small, deterministic singular/plural bridge for common skill wording.
  if (!needle.includes(' ')) {
    const singular = needle.endsWith('s') && !needle.endsWith('ss') ? needle.slice(0, -1) : null;
    const plural = !needle.endsWith('s') ? needle + 's' : null;
    return Boolean((singular && haystack.includes(' ' + singular + ' ')) ||
      (plural && haystack.includes(' ' + plural + ' ')));
  }
  return false;
};

// Optional structured vacancy requirements are read only when the feed supplies
// them. Missing candidate information is unknown, not an automatic rejection.
function candidateMeetsDeclaredVacancyRequirements(profile = {}, vacancy = {}) {
  const raw = parseJson(vacancy.raw_json, {});
  const requirements = raw?.requirements && typeof raw.requirements === 'object' ? raw.requirements : {};
  const list = (value) => Array.isArray(value) ? value.map(normalise).filter(Boolean) : [];
  const matchesAny = (candidateText, allowed) => {
    const candidate = normalise(candidateText);
    return !candidate || allowed.some((item) => containsTerm(candidate, item) || containsTerm(item, candidate));
  };

  const eligibility = normalise(profile.workEligibility);
  const allowedEligibility = list(requirements.allowedWorkEligibility);
  if (eligibility && allowedEligibility.length) {
    // Candidates often answer conversationally ("I need employer sponsorship")
    // while provider metadata is categorical ("sponsorship available"). Match
    // this explicit shared category without weakening unrelated eligibility rules.
    const needsSponsorship = /\b(sponsor|sponsorship|visa)\b/.test(eligibility);
    const sponsorshipAllowed = allowedEligibility.some((item) => /\b(sponsor|sponsorship|visa)\b/.test(item));
    if (needsSponsorship && sponsorshipAllowed) {
      // Explicitly compatible sponsorship category.
    } else if (!matchesAny(eligibility, allowedEligibility)) {
      return false;
    }
  }

  const workType = normalise(profile.workType);
  const allowedWorkTypes = list(requirements.allowedWorkTypes);
  if (workType && allowedWorkTypes.length && !matchesAny(workType, allowedWorkTypes)) return false;

  const workMode = normalise(profile.workMode);
  const allowedWorkModes = list(requirements.allowedWorkModes);
  if (workMode && allowedWorkModes.length && !matchesAny(workMode, allowedWorkModes)) return false;

  const requiredCredentials = list(requirements.requiredCredentials);
  const declaredCredentials = normalise([
    profile.professionalCredentials, profile.certifications, profile.certificates,
    profile.licenseCode, profile.driverLicence, profile.tradeTest
  ].filter(Boolean).join(' '));
  const explicitlyNoCredentials = /^(none|no|not applicable|n a|skip)$/i.test(declaredCredentials);
  if (requiredCredentials.length && explicitlyNoCredentials) return false;
  if (requiredCredentials.length && declaredCredentials &&
      !requiredCredentials.every((credential) => containsTerm(declaredCredentials, credential))) return false;

  return true;
}

export class EmploymentJourneyEngine {
  constructor(db, adapters = {}) {
    this.db = db;
    this.employerOutreachAdapter = adapters.employerOutreach || null;
    this.applicationAdapter = adapters.application || null;
    if (this.applicationAdapter && !hasProviderAdapterContract(this.applicationAdapter, ['submitApplication'], { requireProviderId: false })) {
      throw new TypeError('Employment application provider must satisfy the shared Core adapter contract');
    }
    this.selfAwareness = adapters.selfAwareness || new AgentSelfAwareness(db);
    this.aiEnv = adapters.aiEnv || null;
  }

  /**
   * Persist the resumable, cross-destination portion of a WhatsApp session.
   * Ephemeral UI state stays in KV; active work and task progress live in D1.
   */
  async saveUniversalJourneyState(phone, state = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) return { success: false, status: 'INVALID_PHONE' };
    const allowed = [
      'heavyweightJourney',
      'pendingOrchestration',
      'pendingDestinationClarification', 'pendingBusinessOperationClarification', 'blockedOperations',
      'activeOrchestrationTaskId',
      'lastCompletedHeavyweightJourney',
      'parkedJobOnboarding',
      'jobOnboardingActive',
      'parkedFlow',
      'flow',
      // Interruptions must survive KV expiry/restarts, including commerce checkout.
      'parkedSessionJourneys',
      'pendingUniversalExecution', 'pendingAgentExecution', 'employerRegistrationDraft',
      'universalEmailDraft', 'gmailInboxResults', 'selectedGmailMessage', 'workspaceDraft',
      'driveBrowseDraft', 'driveManagementDraft', 'driveFileResults', 'googleDocDraft',
      'restaurantMenuStep', 'restaurantMenuDraft', 'pendingPublicRestaurantBrand', 'pendingPublicBranchSelection',
      'pendingLeverQuestions', 'pendingApplicationPack', 'cvAwaiting', 'foodRecommendationPending', 'foodRecommendationAwaitingFoodType', 'foodRecommendationBudgetCents',
      'cart', 'deliveryQuote', 'pricing', 'transactionId',
      'restaurantOrderId', 'activeAddress', 'step'
    ];
    const durable = {};
    for (const key of allowed) {
      // Explicit nulls are meaningful: they clear a completed/cancelled journey.
      if (Object.prototype.hasOwnProperty.call(state, key)) durable[key] = state[key] ?? null;
      else {
        // This is a complete session snapshot, not a patch. Missing fields mean
        // that journey/approval has been parked elsewhere, completed or cleared.
        durable[key] = null;
      }
    }
    if (!Object.keys(durable).length) return { success: true, status: 'NO_DURABLE_STATE' };
    const timestamp = now();
    const result = await this.db.prepare(`
      INSERT INTO mrai_journey_state (phone_number, state_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(phone_number) DO UPDATE SET
        state_json=excluded.state_json, updated_at=excluded.updated_at
      WHERE mrai_journey_state.journey_owner = 'LEGACY'
    `).bind(phoneNumber, JSON.stringify(durable), timestamp).run();
    if (Number(result?.meta?.changes ?? 1) !== 1) {
      return { success: false, status: 'OWNERSHIP_TRANSFERRED' };
    }
    return { success: true, status: 'SAVED', updatedAt: timestamp };
  }

  async claimBlockedOperation(phone, operationId, claimToken, timestamp = Date.now()) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber || !operationId || !claimToken) return { success: false, status: 'INVALID_INPUT' };
    const row = await this.db.prepare(
      'SELECT state_json, updated_at FROM mrai_journey_state WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!row) return { success: false, status: 'NOT_FOUND' };
    const state = parseJson(row.state_json, {});
    const operations = Array.isArray(state.blockedOperations) ? state.blockedOperations : [];
    const index = operations.findIndex(item => item?.id === operationId);
    if (index < 0) return { success: false, status: 'NOT_FOUND' };
    const operation = operations[index];
    if (Number(operation.expiresAt) > 0 && Number(operation.expiresAt) <= timestamp) {
      return { success: false, status: 'EXPIRED', operation };
    }
    if (operation.status === 'CLAIMED' && Number(operation.leaseUntil) > timestamp) {
      return { success: false, status: 'BUSY', operation };
    }
    const retryCooldownMs = 15000;
    const lastAttemptAt = Number(operation.lastAttemptAt || 0);
    if (lastAttemptAt > 0 && timestamp - lastAttemptAt < retryCooldownMs) {
      return {
        success: false,
        status: 'RATE_LIMITED',
        retryAfterMs: retryCooldownMs - Math.max(0, timestamp - lastAttemptAt),
        operation
      };
    }
    if (operation.status !== 'BLOCKED' &&
        !(operation.status === 'CLAIMED' && Number(operation.leaseUntil) <= timestamp)) {
      return { success: false, status: 'NOT_RETRYABLE', operation };
    }
    const claimed = {
      ...operation,
      status: 'CLAIMED',
      claimToken,
      leaseUntil: timestamp + 60000,
      attempts: Number(operation.attempts || 0) + 1,
      lastAttemptAt: timestamp,
      updatedAt: timestamp
    };
    operations[index] = claimed;
    state.blockedOperations = operations;
    const result = await this.db.prepare(
      "UPDATE mrai_journey_state SET state_json = ?, updated_at = ? WHERE phone_number = ? AND updated_at = ? AND state_json = ? AND journey_owner = 'LEGACY'"
    ).bind(JSON.stringify(state), timestamp, phoneNumber, row.updated_at, row.state_json).run();
    if (Number(result?.meta?.changes || 0) !== 1) return { success: false, status: 'CLAIM_CONFLICT' };
    return { success: true, status: 'CLAIMED', operation: claimed };
  }

  async renewBlockedOperationClaim(phone, operationId, claimToken, timestamp = Date.now()) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber || !operationId || !claimToken) return { success: false, status: 'INVALID_INPUT' };
    const row = await this.db.prepare(
      'SELECT state_json, updated_at FROM mrai_journey_state WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!row) return { success: false, status: 'NOT_FOUND' };
    const state = parseJson(row.state_json, {});
    const operations = Array.isArray(state.blockedOperations) ? state.blockedOperations : [];
    const index = operations.findIndex(item => item?.id === operationId);
    if (index < 0) return { success: false, status: 'NOT_FOUND' };
    const operation = operations[index];
    if (operation.status !== 'CLAIMED' || operation.claimToken !== claimToken ||
        Number(operation.leaseUntil || 0) <= timestamp) {
      return { success: false, status: 'CLAIM_LOST', operation };
    }
    const renewed = { ...operation, leaseUntil: timestamp + 60000, updatedAt: timestamp };
    operations[index] = renewed;
    state.blockedOperations = operations;
    const result = await this.db.prepare(
      "UPDATE mrai_journey_state SET state_json = ?, updated_at = ? WHERE phone_number = ? AND updated_at = ? AND state_json = ? AND journey_owner = 'LEGACY'"
    ).bind(JSON.stringify(state), timestamp, phoneNumber, row.updated_at, row.state_json).run();
    if (Number(result?.meta?.changes || 0) !== 1) return { success: false, status: 'CLAIM_CONFLICT' };
    return { success: true, status: 'RENEWED', operation: renewed };
  }

  async getUniversalJourneyState(phone) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', state: {} };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) return { success: false, status: 'INVALID_PHONE', state: {} };
    const row = await this.db.prepare(
      'SELECT state_json, updated_at FROM mrai_journey_state WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    return {
      success: true,
      status: row ? 'RESTORED' : 'EMPTY',
      state: parseJson(row?.state_json, {}),
      updatedAt: Number(row?.updated_at) || null
    };
  }

  async upsertCandidate({ phone, name, profile = {} } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', message: 'Employment database is not connected.' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const fullName = String(name || '').trim();
    const targetRole = String(profile.targetRole || profile.intent || '').trim();
    const location = String(profile.locationAndTransport || '').split(';')[0].trim();
    if (!phoneNumber || !fullName || !targetRole || !location) {
      return { success: false, status: 'INCOMPLETE_PROFILE', missing: ['phone', 'name', 'target role', 'town or suburb'].filter((field) => {
        if (field === 'phone') return !phoneNumber;
        if (field === 'name') return !fullName;
        if (field === 'target role') return !targetRole;
        return !location;
      }) };
    }
    const candidateId = `candidate_${phoneNumber}`;
    const existingCandidate = await this.db.prepare(
      'SELECT profile_json, application_mandate, employer_outreach_consent, consent_version, consent_at, consent_revoked_at FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    const existingProfile = parseJson(existingCandidate?.profile_json, {});
    // Treat a profile refresh as a patch, not a replacement. Missing/blank values
    // must not erase information already supplied by the candidate.
    const durableProfile = { ...existingProfile };
    for (const [key, value] of Object.entries(profile)) {
      if (value === undefined || value === null) continue;
      if (typeof value === 'string' && !value.trim()) continue;
      if (Array.isArray(value) && value.length === 0) continue;
      if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) continue;
      durableProfile[key] = value;
    }
    // Keep accumulated documents and ATS answers when a CV refresh sends only
    // a partial profile or an empty document list.
    for (const key of ['leverAnswers', 'leverPersonalInformation', 'leverUrls']) {
      const saved = existingProfile[key] && typeof existingProfile[key] === 'object' && !Array.isArray(existingProfile[key])
        ? existingProfile[key] : {};
      const incoming = profile[key] && typeof profile[key] === 'object' && !Array.isArray(profile[key])
        ? profile[key] : {};
      durableProfile[key] = { ...saved, ...incoming };
    }
    for (const key of ['pendingDocuments', 'documents']) {
      const saved = Array.isArray(existingProfile[key]) ? existingProfile[key] : [];
      const incoming = Array.isArray(profile[key]) ? profile[key] : [];
      const byKey = new Map();
      for (const document of [...saved, ...incoming]) {
        const identity = document?.objectKey || document?.id || document?.fileName;
        if (identity) byKey.set(identity, { ...(byKey.get(identity) || {}), ...document });
      }
      durableProfile[key] = [...byKey.values()];
    }
    // Absence of a consent field means "no change", not "revoke". Explicit
    // revocation is handled by revokeCandidateMandate and explicit false values.
    const timestamp = now();
    const revokedAt = Number(existingCandidate?.consent_revoked_at) || 0;
    const suppliedConsentAt = Number(profile.consentAt) || 0;
    // A stale KV/profile snapshot must never restore permission after revocation.
    // Re-consent is accepted only when the candidate has just answered YES in
    // the explicit EMPLOYMENT_MANDATE step (which stamps a newer consentAt).
    const freshExplicitConsent = profile.applicationMandate === true &&
      suppliedConsentAt > 0 && suppliedConsentAt > revokedAt;
    const authorised = revokedAt > 0
      ? (Number(existingCandidate?.application_mandate) === 1 || freshExplicitConsent)
      : (typeof profile.applicationMandate === 'boolean'
          ? profile.applicationMandate
          : Number(existingCandidate?.application_mandate) === 1);
    const outreachConsent = revokedAt > 0 && !freshExplicitConsent
      ? false
      : (typeof profile.employerOutreachConsent === 'boolean'
          ? profile.employerOutreachConsent
          : Number(existingCandidate?.employer_outreach_consent) === 1);
    const consentVersion = freshExplicitConsent
      ? (profile.consentVersion || 'employment-search-and-prepare-v2')
      : (existingCandidate?.consent_version || profile.consentVersion || null);
    const consentAt = freshExplicitConsent
      ? suppliedConsentAt
      : (Number(existingCandidate?.consent_at) || (authorised ? timestamp : Number(profile.consentAt) || null));
    const consentRevokedAt = freshExplicitConsent
      ? null
      : (profile.applicationMandate === false && Number(existingCandidate?.application_mandate) === 1
          ? timestamp
          : (existingCandidate?.consent_revoked_at || null));
    await this.db.prepare(`
      INSERT INTO employment_candidates (
        candidate_id, phone_number, full_name, target_role, location, profile_json,
        employer_outreach_consent, application_mandate, consent_version, consent_at,
        consent_revoked_at, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)
      ON CONFLICT(phone_number) DO UPDATE SET
        full_name=excluded.full_name, target_role=excluded.target_role,
        location=excluded.location, profile_json=excluded.profile_json,
        employer_outreach_consent=excluded.employer_outreach_consent,
        application_mandate=excluded.application_mandate,
        consent_version=excluded.consent_version,
        consent_at=CASE WHEN excluded.application_mandate=1 THEN excluded.consent_at ELSE employment_candidates.consent_at END,
        consent_revoked_at=excluded.consent_revoked_at,
        status='ACTIVE', updated_at=excluded.updated_at
    `).bind(
      candidateId, phoneNumber, fullName, targetRole, location, JSON.stringify(durableProfile),
      outreachConsent ? 1 : 0, authorised ? 1 : 0, consentVersion,
      consentAt, consentRevokedAt, timestamp, timestamp
    ).run();
    const row = await this.db.prepare('SELECT * FROM employment_candidates WHERE phone_number = ?').bind(phoneNumber).first();
    // Callers that queue applications need the canonical candidate ID. Return it
    // explicitly instead of forcing them to infer it from a database row.
    return { success: true, candidateId, candidate: row, authorised };
  }

  // Feed adapters call these methods after validating the originating source.
  async ingestEmployer(data = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const companyName = String(data.companyName || '').trim();
    const sourceName = String(data.sourceName || '').trim();
    if (!companyName || !sourceName) return { success: false, status: 'REJECTED', missing: ['companyName', 'sourceName'].filter((key) => !String(data[key] || '').trim()) };
    const employerId = String(data.employerId || id('employer'));
    const contactPhone = String(data.contactPhone || '').replace(/[^0-9]/g, '');
    const timestamp = now();
    const verifiedAt = data.verifiedSource === true ? (Number(data.verifiedAt) || timestamp) : null;
    await this.db.prepare(`
      INSERT INTO employment_employers (
        employer_id, company_name, contact_name, contact_email, contact_phone,
        website_url, source_name, source_reference, verified_at, roles_json,
        locations_json, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(employer_id) DO UPDATE SET
        company_name=excluded.company_name, contact_name=excluded.contact_name,
        contact_email=excluded.contact_email, contact_phone=excluded.contact_phone,
        website_url=excluded.website_url, source_name=excluded.source_name,
        source_reference=excluded.source_reference, verified_at=excluded.verified_at,
        roles_json=excluded.roles_json, locations_json=excluded.locations_json,
        active=excluded.active, updated_at=excluded.updated_at
    `).bind(
      employerId, companyName, data.contactName || null, data.contactEmail || null,
      contactPhone || null, data.websiteUrl || null, sourceName,
      data.sourceReference || null, verifiedAt, JSON.stringify(Array.isArray(data.roles) ? data.roles : []),
      JSON.stringify(Array.isArray(data.locations) ? data.locations : []),
      data.active === false ? 0 : 1, timestamp, timestamp
    ).run();
    return { success: true, employerId, verified: verifiedAt !== null };
  }

  async ingestVacancy(data = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const required = ['title', 'companyName', 'location', 'sourceName'];
    const missing = required.filter((key) => !String(data[key] || '').trim());
    if (missing.length) return { success: false, status: 'REJECTED', missing };
    const vacancyId = String(data.vacancyId || id('vacancy'));
    const timestamp = now();
    const verified = data.verifiedSource === true;
    const suppliedUrl = typeof data.applicationUrl === 'string' ? data.applicationUrl.trim() : '';
    const applicationUrl = suppliedUrl.startsWith('https://') || suppliedUrl.startsWith('http://') ? suppliedUrl : null;
    await this.db.prepare(`
      INSERT INTO employment_vacancies (
        vacancy_id, employer_id, title, company_name, location, description,
        salary_min_cents, salary_max_cents, application_url, application_method,
        source_name, source_reference, source_verified, posted_at, expires_at,
        status, raw_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(vacancy_id) DO UPDATE SET
        employer_id=excluded.employer_id, title=excluded.title,
        company_name=excluded.company_name, location=excluded.location,
        description=excluded.description, salary_min_cents=excluded.salary_min_cents,
        salary_max_cents=excluded.salary_max_cents, application_url=excluded.application_url,
        application_method=excluded.application_method, source_name=excluded.source_name,
        source_reference=excluded.source_reference, source_verified=excluded.source_verified,
        posted_at=excluded.posted_at, expires_at=excluded.expires_at,
        status=excluded.status, raw_json=excluded.raw_json, updated_at=excluded.updated_at
    `).bind(
      vacancyId, data.employerId || null, String(data.title).trim(),
      String(data.companyName).trim(), String(data.location).trim(),
      data.description || null, Number.isFinite(data.salaryMinCents) ? data.salaryMinCents : null,
      Number.isFinite(data.salaryMaxCents) ? data.salaryMaxCents : null, applicationUrl,
      data.applicationMethod || null, String(data.sourceName).trim(),
      data.sourceReference || null, verified ? 1 : 0,
      Number.isFinite(data.postedAt) ? data.postedAt : timestamp,
      Number.isFinite(data.expiresAt) ? data.expiresAt : null,
      data.active === false ? 'CLOSED' : 'ACTIVE', JSON.stringify(data.raw || {}),
      timestamp, timestamp
    ).run();
    return { success: true, vacancyId, verified };
  }

  async updateCandidateProfile(phone, patch = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber || !patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return { success: false, status: 'INVALID_PROFILE_PATCH' };
    }
    const candidate = await this.db.prepare(
      'SELECT candidate_id, profile_json FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
    const profile = parseJson(candidate.profile_json, {});
    for (const [key, value] of Object.entries(patch)) {
      if (!/^(cvObjectKey|cvFileName|cvGeneratedAt|cvApproval|cvApprovedAt|applicationCvDocuments)$/.test(key)) continue;
      if (key === 'applicationCvDocuments' && value && typeof value === 'object' && !Array.isArray(value)) {
        profile[key] = { ...(profile[key] && typeof profile[key] === 'object' && !Array.isArray(profile[key]) ? profile[key] : {}), ...value };
      } else {
        profile[key] = value;
      }
    }
    await this.db.prepare(
      'UPDATE employment_candidates SET profile_json = ?, updated_at = ? WHERE candidate_id = ?'
    ).bind(JSON.stringify(profile), now(), candidate.candidate_id).run();
    return { success: true, status: 'PROFILE_UPDATED' };
  }

  async getCandidateApplicationAnswers(phone) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', answers: {} };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) return { success: false, status: 'INVALID_PHONE', answers: {} };
    const candidate = await this.db.prepare(
      'SELECT profile_json FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND', answers: {} };
    const profile = parseJson(candidate.profile_json, {});
    const objectMap = (value) => value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const answers = objectMap(profile.leverAnswers);
    return {
      success: true,
      status: 'ANSWERS_LOADED',
      answers,
      personalInformation: objectMap(profile.leverPersonalInformation),
      urls: objectMap(profile.leverUrls)
    };
  }

  async saveCandidateApplicationAnswer(phone, question, answer) {
    if (!this.db || !question || typeof question !== 'object') return { success: false, status: 'INVALID_ANSWER' };
    const key = String(question.fieldId || question.fieldName || '').trim();
    const value = String(answer || '').trim();
    if (!key || !value || value.length > 1000) return { success: false, status: 'INVALID_ANSWER' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) return { success: false, status: 'INVALID_PHONE' };
    const candidate = await this.db.prepare(
      'SELECT candidate_id, profile_json, application_mandate, consent_revoked_at FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
    const applicationId = String(question.applicationId || '').trim();
    if (applicationId && (Number(candidate.application_mandate) !== 1 || candidate.consent_revoked_at)) {
      return { success: false, status: 'APPLICATION_PERMISSION_REVOKED' };
    }
    const profile = parseJson(candidate.profile_json, {});
    const target = question.kind === 'personal' ? 'leverPersonalInformation'
      : question.kind === 'url' ? 'leverUrls' : 'leverAnswers';
    const aliases = [...new Set([
      key,
      String(question.fieldName || '').trim(),
      String(question.label || question.text || '').trim()
    ].filter(Boolean))];
    profile[target] = { ...(profile[target] || {}) };
    for (const alias of aliases) profile[target][alias] = value;
    await this.db.prepare(
      'UPDATE employment_candidates SET profile_json = ?, updated_at = ? WHERE candidate_id = ?'
    ).bind(JSON.stringify(profile), now(), candidate.candidate_id).run();

    // Resume only the exact approved application whose required questions have
    // all been answered. A candidate's answer never creates new approval.
    if (!applicationId) return { success: true, status: 'ANSWERS_SAVED' };
    const pendingByApplication = profile.leverPendingApplications &&
      typeof profile.leverPendingApplications === 'object' && !Array.isArray(profile.leverPendingApplications)
      ? profile.leverPendingApplications : {};
    const pending = pendingByApplication[applicationId];
    if (!pending || !Array.isArray(pending.questions) || !pending.questions.length) {
      return { success: true, status: 'ANSWERS_SAVED_NO_PENDING_APPLICATION' };
    }
    const matchesQuestion = (item) => {
      if (String(item.kind || 'custom') !== String(question.kind || 'custom')) return false;
      const pendingAliases = [item.fieldId, item.fieldName, item.label, item.text]
        .map((entry) => String(entry || '').trim()).filter(Boolean);
      return aliases.some((alias) => pendingAliases.includes(alias));
    };
    if (!pending.questions.some(matchesQuestion)) {
      return { success: true, status: 'ANSWERS_SAVED_NO_MATCHING_PENDING_QUESTION' };
    }
    // The extra answer is candidate-supplied, but it still belongs only to this
    // already-approved application. Patch that application's frozen snapshot
    // and its digest; never rebuild it from the mutable live profile.
    const application = await this.db.prepare(`
      SELECT approved_snapshot_json, approved_snapshot_hash
      FROM employment_applications
      WHERE application_id=? AND candidate_id=?
        AND status='AWAITING_CANDIDATE_ANSWERS' AND approval_status='APPROVED'
    `).bind(applicationId, candidate.candidate_id).first();
    if (!application?.approved_snapshot_json || !application?.approved_snapshot_hash) {
      return { success: true, status: 'ANSWERS_SAVED_APPLICATION_NOT_RESUMED' };
    }
    let approvedSnapshot;
    try { approvedSnapshot = JSON.parse(application.approved_snapshot_json); } catch { approvedSnapshot = null; }
    if (!approvedSnapshot?.candidateProfile) {
      return { success: true, status: 'ANSWERS_SAVED_APPLICATION_NOT_RESUMED' };
    }
    const frozenAnswers = approvedSnapshot.candidateProfile[target] &&
      typeof approvedSnapshot.candidateProfile[target] === 'object' && !Array.isArray(approvedSnapshot.candidateProfile[target])
      ? { ...approvedSnapshot.candidateProfile[target] } : {};
    for (const alias of aliases) frozenAnswers[alias] = value;
    approvedSnapshot.candidateProfile[target] = frozenAnswers;
    const snapshotJson = JSON.stringify(approvedSnapshot);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshotJson));
    const snapshotHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const snapshotUpdated = await this.db.prepare(`
      UPDATE employment_applications
      SET approved_snapshot_json=?, approved_snapshot_hash=?, updated_at=?
      WHERE application_id=? AND candidate_id=? AND status='AWAITING_CANDIDATE_ANSWERS'
        AND approval_status='APPROVED' AND approved_snapshot_hash=?
    `).bind(snapshotJson, snapshotHash, now(), applicationId, candidate.candidate_id, application.approved_snapshot_hash).run();
    if (Number(snapshotUpdated.meta?.changes || 0) !== 1) {
      return { success: true, status: 'ANSWERS_SAVED_APPLICATION_NOT_RESUMED' };
    }
    await this.recordApplicationEvent(
      applicationId,
      'CANDIDATE_ANSWER_ADDED',
      'Candidate supplied an additional employer-form answer. The exact approved application snapshot was updated; this answer did not authorise any other application.',
      null
    );
    const answered = (item) => {
      const mapName = item.kind === 'personal' ? 'leverPersonalInformation'
        : item.kind === 'url' ? 'leverUrls' : 'leverAnswers';
      const map = profile[mapName] && typeof profile[mapName] === 'object' ? profile[mapName] : {};
      const candidates = [item.fieldId, item.fieldName, item.label, item.text]
        .map((entry) => String(entry || '').trim()).filter(Boolean);
      return candidates.some((alias) => typeof map[alias] === 'string' && map[alias].trim().length > 0);
    };
    if (!pending.questions.every(answered)) {
      return { success: true, status: 'ANSWERS_SAVED_MORE_REQUIRED' };
    }
    const resumedAt = now();
    const resumed = await this.db.prepare(`
      UPDATE employment_applications
      SET status='QUEUED', updated_at=?
      WHERE application_id=? AND status='AWAITING_CANDIDATE_ANSWERS'
        AND approval_status='APPROVED'
        AND EXISTS (
          SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id=employment_applications.candidate_id
            AND c.phone_number=? AND c.application_mandate=1
            AND c.consent_revoked_at IS NULL
        )
        AND EXISTS (
          SELECT 1 FROM employment_vacancies v
          WHERE v.vacancy_id=employment_applications.vacancy_id
            AND v.status='ACTIVE' AND v.source_verified=1
            AND (v.expires_at IS NULL OR v.expires_at > ?)
        )
    `).bind(resumedAt, applicationId, phoneNumber, resumedAt).run();
    if (Number(resumed.meta?.changes || 0) !== 1) {
      return { success: true, status: 'ANSWERS_SAVED_APPLICATION_NOT_RESUMED' };
    }
    const remaining = { ...pendingByApplication };
    delete remaining[applicationId];
    profile.leverPendingApplications = remaining;
    await this.db.prepare(
      'UPDATE employment_candidates SET profile_json = ?, updated_at = ? WHERE candidate_id = ?'
    ).bind(JSON.stringify(profile), now(), candidate.candidate_id).run();
    await this.recordApplicationEvent(
      applicationId,
      'CANDIDATE_ANSWERS_COMPLETED',
      'All required employer-form answers were supplied. The previously approved application returned to the submission queue.',
      null
    );
    return { success: true, status: 'APPLICATION_RESUMED' };
  }

  async savePendingLeverQuestions(phone, pending) {
    if (!this.db || !pending || !pending.applicationId || !Array.isArray(pending.questions)) {
      return { success: false, status: 'INVALID_PENDING_QUESTIONS' };
    }
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) return { success: false, status: 'INVALID_PHONE' };
    const candidate = await this.db.prepare(
      'SELECT candidate_id, profile_json FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
    const profile = parseJson(candidate.profile_json, {});
    const pendingByApplication = profile.leverPendingApplications &&
      typeof profile.leverPendingApplications === 'object' && !Array.isArray(profile.leverPendingApplications)
      ? { ...profile.leverPendingApplications } : {};
    pendingByApplication[pending.applicationId] = {
      ...pending,
      index: Math.max(0, Math.min(Number(pending.index) || 0, pending.questions.length)),
      updatedAt: now()
    };
    profile.leverPendingApplications = pendingByApplication;
    await this.db.prepare(
      'UPDATE employment_candidates SET profile_json = ?, updated_at = ? WHERE candidate_id = ?'
    ).bind(JSON.stringify(profile), now(), candidate.candidate_id).run();
    return { success: true, status: 'PENDING_QUESTIONS_SAVED' };
  }

  async getPendingLeverQuestions(phone) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', pending: null };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    if (!phoneNumber) return { success: false, status: 'INVALID_PHONE', pending: null };
    const candidate = await this.db.prepare(
      'SELECT profile_json FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND', pending: null };
    const profile = parseJson(candidate.profile_json, {});
    const pendingByApplication = profile.leverPendingApplications &&
      typeof profile.leverPendingApplications === 'object' && !Array.isArray(profile.leverPendingApplications)
      ? profile.leverPendingApplications : {};
    const pending = Object.values(pendingByApplication)
      .filter((item) => item && item.applicationId && Array.isArray(item.questions) && item.index < item.questions.length)
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))[0] || null;
    return { success: true, status: pending ? 'PENDING_QUESTIONS_FOUND' : 'NO_PENDING_QUESTIONS', pending };
  }

  async clearPendingLeverQuestions(phone, applicationId) {
    if (!this.db || !applicationId) return { success: false, status: 'INVALID_PENDING_QUESTIONS' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const candidate = await this.db.prepare(
      'SELECT candidate_id, profile_json FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
    const profile = parseJson(candidate.profile_json, {});
    const pendingByApplication = profile.leverPendingApplications &&
      typeof profile.leverPendingApplications === 'object' && !Array.isArray(profile.leverPendingApplications)
      ? { ...profile.leverPendingApplications } : {};
    delete pendingByApplication[applicationId];
    profile.leverPendingApplications = pendingByApplication;
    await this.db.prepare(
      'UPDATE employment_candidates SET profile_json = ?, updated_at = ? WHERE candidate_id = ?'
    ).bind(JSON.stringify(profile), now(), candidate.candidate_id).run();
    return { success: true, status: 'PENDING_QUESTIONS_CLEARED' };
  }

  async revokeCandidateMandate(phone) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const candidate = await this.db.prepare('SELECT candidate_id, profile_json FROM employment_candidates WHERE phone_number = ?').bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
    const timestamp = now();
    // Remove outstanding employer-form prompts as well as stopping future work.
    // A candidate who has withdrawn must not keep being asked to complete an application.
    const profile = parseJson(candidate.profile_json, {});
    if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
      profile.leverPendingApplications = {};
    }
    const consentUpdate = await this.db.prepare(`
      UPDATE employment_candidates SET employer_outreach_consent=0, application_mandate=0,
        consent_revoked_at=?, updated_at=?, profile_json=?
      WHERE candidate_id=?
    `).bind(timestamp, timestamp, JSON.stringify(profile), candidate.candidate_id).run();
    if (Number(consentUpdate?.meta?.changes || 0) !== 1) {
      return { success: false, status: 'MANDATE_REVOCATION_NOT_CONFIRMED' };
    }
    await this.db.prepare(`UPDATE employment_outreach SET status='CANCELLED', updated_at=? WHERE candidate_id=? AND status='QUEUED'`)
      .bind(timestamp, candidate.candidate_id).run();
    // Applications paused for employer-form answers are still unsubmitted work.
    // Cancel them alongside queued applications; SUBMITTING is deliberately untouched.
    await this.db.prepare(`UPDATE employment_applications
      SET status='CANCELLED', approval_status='REVOKED', updated_at=?
      WHERE candidate_id=? AND status IN ('AWAITING_APPROVAL', 'QUEUED', 'AWAITING_CANDIDATE_ANSWERS', 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION')`)
      .bind(timestamp, candidate.candidate_id).run();
    // Queued application links and prompts must not be sent after withdrawal.
    await this.db.prepare(`
      UPDATE employment_candidate_notifications SET status='CANCELLED', updated_at=?
      WHERE candidate_id=? AND status='QUEUED'
    `).bind(timestamp, candidate.candidate_id).run();
    // SUBMITTING means the provider request may already be in flight. Keep
    // it out of the cancellation sweep; its definitive response or uncertainty
    // must be recorded rather than falsely claiming it was stopped.
    const inFlight = await this.db.prepare(`
      SELECT application_id FROM employment_applications
      WHERE candidate_id=? AND status='SUBMITTING'
    `).bind(candidate.candidate_id).all();
    for (const application of inFlight.results || []) {
      await this.recordApplicationEvent(
        application.application_id,
        'MANDATE_REVOKED_DURING_SUBMISSION',
        'Candidate revoked job-application permission while the external request was already in flight. No further applications will start. This request cannot reliably be recalled; its provider outcome will be recorded or marked uncertain.',
        null
      );
    }
    return {
      success: true, status: 'MANDATE_REVOKED',
      candidateId: candidate.candidate_id,
      submissionsAlreadyInFlight: (inFlight.results || []).length
    };
  }

  async captureEmployerReply(phone, message) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const text = String(message || '').trim();
    if (!phoneNumber || !text) return { success: false, status: 'INVALID_REPLY' };
    const reference = text.match(/\b(MR-[A-Z0-9-]+)\b/i)?.[1]?.toUpperCase() || null;
    const outreachRows = await this.db.prepare(`
      SELECT o.outreach_id, c.candidate_id, c.full_name, c.phone_number, e.company_name
      FROM employment_outreach o
      JOIN employment_candidates c ON c.candidate_id = o.candidate_id
      JOIN employment_employers e ON e.employer_id = o.employer_id
      WHERE e.contact_phone = ? AND o.status = 'SENT'
      ORDER BY o.sent_at DESC LIMIT 2
    `).bind(phoneNumber).all();
    const outreachMatches = outreachRows.results || [];
    if (outreachMatches.length > 1) return { success: false, status: 'AMBIGUOUS_EMPLOYER_THREAD', message: 'Employer reply needs a unique application reference.' };
    if (outreachMatches.length === 1) {
      const outreach = outreachMatches[0];
      await this.recordEmployerResponse(outreach.outreach_id, text);
      return {
        success: true,
        type: 'EMPLOYER_OUTREACH_REPLY',
        candidatePhone: outreach.phone_number,
        candidateName: outreach.full_name,
        employerName: outreach.company_name,
        summary: text.slice(0, 500)
      };
    }
    const applicationSql = `
      SELECT a.application_id, a.application_ref, c.full_name, c.phone_number, e.company_name, v.title
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      JOIN employment_employers e ON e.employer_id = v.employer_id
      WHERE e.contact_phone = ? AND a.status = 'SUBMITTED'
        ${reference ? 'AND a.application_ref = ?' : ''}
      ORDER BY a.submitted_at DESC LIMIT 2
    `;
    const applicationRows = await this.db.prepare(applicationSql).bind(...(reference ? [phoneNumber, reference] : [phoneNumber])).all();
    const applicationMatches = applicationRows.results || [];
    if (!applicationMatches.length) return { success: false, status: 'NO_ACTIVE_EMPLOYMENT_THREAD' };
    if (applicationMatches.length > 1) return { success: false, status: 'AMBIGUOUS_EMPLOYER_THREAD', message: 'Please include the application reference in your reply so it reaches the correct applicant.' };
    const application = applicationMatches[0];
    await this.recordApplicationEvent(application.application_id, 'EMPLOYER_RESPONSE', text);
    return {
      success: true,
      type: 'EMPLOYER_APPLICATION_REPLY',
      candidatePhone: application.phone_number,
      candidateName: application.full_name,
      employerName: application.company_name,
      vacancyTitle: application.title,
      summary: text.slice(0, 500)
    };
  }

  async getCandidateJourney(phone) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', applications: [], outreach: [] };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const candidate = await this.db.prepare('SELECT candidate_id FROM employment_candidates WHERE phone_number = ?').bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND', applications: [], outreach: [] };
    const [applications, outreach] = await Promise.all([
      this.db.prepare(`
        SELECT a.application_id, a.application_ref, a.approval_status, a.status, a.updated_at, a.submitted_at, a.provider_reference, a.outcome, v.title, v.company_name, v.location
        FROM employment_applications a JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
        WHERE a.candidate_id = ? ORDER BY a.created_at DESC LIMIT 30
      `).bind(candidate.candidate_id).all(),
      this.db.prepare(`
        SELECT o.status, o.sent_at, o.response_summary, e.company_name
        FROM employment_outreach o JOIN employment_employers e ON e.employer_id = o.employer_id
        WHERE o.candidate_id = ? ORDER BY o.created_at DESC LIMIT 30
      `).bind(candidate.candidate_id).all()
    ]);
    const staleSubmissionCutoff = now() - 15 * 60 * 1000;
    const applicationItems = (applications.results || []).map((row) => ({
      ...row,
      submissionDelayed: row.status === 'SUBMITTING' && Number(row.updated_at) > 0 && Number(row.updated_at) < staleSubmissionCutoff
    }));
    return { success: true, applications: applicationItems, outreach: outreach.results || [] };
  }

  async getApplicationDisclosure(phone, applicationRef = null) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', disclosures: [] };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const candidate = await this.db.prepare(
      'SELECT candidate_id FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND', disclosures: [] };
    const ref = String(applicationRef || '').trim().toUpperCase();
    // Select one latest disclosure receipt per application. A direct event JOIN
    // multiplies rows and can let many receipts for recent applications crowd
    // older applications out of the history limit.
    const rows = await this.db.prepare(`
      SELECT a.application_ref, a.status, a.submitted_at, a.provider_reference,
             v.title, v.company_name,
             (SELECT e.event_detail FROM employment_application_events e
               WHERE e.application_id = a.application_id AND e.event_type = 'CANDIDATE_DATA_SHARED'
               ORDER BY e.occurred_at DESC LIMIT 1) AS event_detail,
             (SELECT e.evidence_reference FROM employment_application_events e
               WHERE e.application_id = a.application_id AND e.event_type = 'CANDIDATE_DATA_SHARED'
               ORDER BY e.occurred_at DESC LIMIT 1) AS evidence_reference,
             (SELECT e.occurred_at FROM employment_application_events e
               WHERE e.application_id = a.application_id AND e.event_type = 'CANDIDATE_DATA_SHARED'
               ORDER BY e.occurred_at DESC LIMIT 1) AS occurred_at
      FROM employment_applications a
      LEFT JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE a.candidate_id = ? AND (? = '' OR a.application_ref = ?)
      ORDER BY a.created_at DESC LIMIT 21
    `).bind(candidate.candidate_id, ref, ref).all();
    const selected = rows.results || [];
    const hasMore = selected.length > 20;
    const disclosures = [];
    for (const row of selected.slice(0, 20)) {
      let manifest = null;
      try { manifest = row.event_detail ? JSON.parse(row.event_detail) : null; } catch {}
      disclosures.push({
        applicationRef: row.application_ref, title: row.title, company: row.company_name,
        status: row.status, submittedAt: row.submitted_at, providerReference: row.provider_reference,
        evidenceReference: row.evidence_reference, occurredAt: row.occurred_at, manifest
      });
    }
    return { success: true, disclosures, hasMore };
  }

  async recordEmployerResponse(outreachId, responseSummary, evidenceReference = null) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const timestamp = now();
    const result = await this.db.prepare(`
      UPDATE employment_outreach SET status='RESPONDED', response_at=?,
        response_summary=?, provider_reference=COALESCE(?, provider_reference), updated_at=?
      WHERE outreach_id=?
    `).bind(timestamp, String(responseSummary || '').slice(0, 2000), evidenceReference, timestamp, outreachId).run();
    return { success: Number(result.meta?.changes || 0) > 0, status: 'RESPONDED' };
  }

  async refreshAuthorisedCampaigns() {
    if (!this.db) return { candidates: 0, outreachQueued: 0, applicationsQueued: 0 };
    const rows = await this.db.prepare(`
      SELECT candidate_id, profile_json FROM employment_candidates
      WHERE status='ACTIVE' AND application_mandate=1
    `).all();
    let outreachQueued = 0;
    let applicationsQueued = 0;
    for (const candidate of rows.results || []) {
      const profile = parseJson(candidate.profile_json, {});
      // Candidate CVs are never broadcast automatically. Employer introductions
      // remain disabled until each destination has its own explicit approval.
      const applications = await this.queueMatchingApplications(candidate.candidate_id, profile);
      applicationsQueued += applications.queued || 0;
    }
    return { candidates: (rows.results || []).length, outreachQueued, applicationsQueued };
  }

  async findMatchingVacancies(profile = {}, { limit = 20 } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', vacancies: [] };
    const rawLocation = String(profile.locationAndTransport || '').split(';')[0];
    // Split before normalising: normalisation removes commas. The first
    // comma-delimited segment is the candidate's locality, not their province.
    const primaryLocation = normalise(rawLocation.split(',')[0]);
    const result = await this.db.prepare(`
      SELECT * FROM employment_vacancies
      WHERE status = 'ACTIVE' AND source_verified = 1
        AND (
          employer_id IS NULL
          OR employer_id IN (SELECT employer_id FROM employment_employers WHERE verified_at IS NOT NULL AND active = 1)
          OR source_name LIKE 'Lever public job board — %'
        )
        AND (expires_at IS NULL OR expires_at > ?)
        AND ((source_name NOT LIKE 'Lever public job board — %' AND source_name NOT LIKE 'Greenhouse public job board — %') OR updated_at > ?)
        AND (? = '' OR lower(location) LIKE '%' || lower(?) || '%')
      ORDER BY posted_at DESC
      LIMIT 250
    `).bind(now(), now() - LEVER_SOURCE_FRESHNESS_MS, primaryLocation, primaryLocation).all();
    // Deterministic role families widen wording without inventing qualifications.
    // The original role remains mandatory evidence; synonyms only improve recall.
    const roleFamilies = [
      ['cashier', 'till operator', 'checkout operator', 'retail cashier'],
      ['shop assistant', 'sales assistant', 'retail assistant', 'store assistant'],
      ['driver', 'delivery driver', 'truck driver', 'code 10 driver', 'code 14 driver'],
      ['administrator', 'admin clerk', 'office administrator', 'administrative assistant'],
      ['cleaner', 'cleaning staff', 'housekeeper', 'general cleaner'],
      ['security guard', 'security officer', 'security personnel'],
      ['warehouse worker', 'picker packer', 'picker', 'packer', 'warehouse assistant'],
      ['waiter', 'waitress', 'food server', 'restaurant server'],
      ['general worker', 'general labourer', 'labourer', 'production worker']
    ];
    const targetRole = normalise(profile.targetRole || profile.intent);
    const roleTerms = words(targetRole);
    const rolePhrases = new Set([targetRole]);
    for (const family of roleFamilies) {
      if (family.some((phrase) => targetRole.includes(normalise(phrase)))) {
        family.forEach((phrase) => rolePhrases.add(normalise(phrase)));
      }
    }
    const experienceEvidence = Array.isArray(profile.experience)
      ? profile.experience.flatMap((item) => [item.title, item.role, item.description, ...(Array.isArray(item.achievements) ? item.achievements : [])])
      : [];
    const educationEvidence = Array.isArray(profile.education)
      ? profile.education.flatMap((item) => [item.qualification, item.field, item.institution])
      : [];
    const projectEvidence = Array.isArray(profile.projects)
      ? profile.projects.flatMap((item) => [item.name, item.title, item.description])
      : [];
    const skillTerms = words([
      profile.experienceAndSkills, profile.highestEducation, profile.qualification,
      profile.interests, profile.skills, profile.coreSkills, profile.certifications,
      profile.certificates, profile.languages, ...experienceEvidence, ...educationEvidence, ...projectEvidence
    ].filter(Boolean).join(' ')).filter((term) => !roleTerms.includes(term));

    const scored = (result.results || []).map((vacancy) => {
      const titleText = normalise(vacancy.title);
      const descriptionText = normalise(vacancy.description || '');
      const roleText = `${titleText} ${descriptionText}`;
      const locationValue = normalise(vacancy.location);
      const locationMatch = !primaryLocation || containsTerm(locationValue, primaryLocation);
      const directPhraseMatch = [...rolePhrases].some((phrase) => phrase.length > 3 &&
        (containsTerm(titleText, phrase) || (phrase === targetRole && containsTerm(descriptionText, phrase))));
      const directTermMatches = roleTerms.filter((term) => containsTerm(roleText, term)).length;
      const synonymMatches = [...rolePhrases].filter((phrase) => phrase !== targetRole &&
        phrase.length > 3 && containsTerm(titleText, phrase)).length;
      const skillMatches = skillTerms.filter((term) => containsTerm(roleText, term)).length;
      const roleScore = (directPhraseMatch ? 5 : 0) + directTermMatches * 2 +
        synonymMatches * 3 + Math.min(skillMatches, 4);
      return { vacancy, roleScore, locationMatch, directPhraseMatch, skillMatches };
    }).filter((item) => item.locationMatch &&
      candidateMeetsDeclaredVacancyRequirements(profile, item.vacancy));
    const byRole = [...scored].filter((item) => item.roleScore > 0)
      .sort((a, b) => b.roleScore - a.roleScore || Number(b.vacancy.posted_at || 0) - Number(a.vacancy.posted_at || 0));
    const fallbackRanked = byRole.slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));

    // AI sees a bounded, diverse shortlist: deterministic role matches plus
    // recent vacancies that may fit through transferable skills despite title
    // or wording differences. Location and explicit eligibility filters have
    // already run and remain authoritative.
    let semanticRankings = null;
    if (this.aiEnv && scored.length) {
      const roleIds = new Set(byRole.slice(0, 20).map((item) => item.vacancy.vacancy_id));
      const recent = [...scored].sort((a, b) =>
        Number(b.vacancy.posted_at || 0) - Number(a.vacancy.posted_at || 0)).slice(0, 30);
      const shortlist = [...scored.filter((item) => roleIds.has(item.vacancy.vacancy_id)), ...recent]
        .filter((item, index, all) => all.findIndex((other) => other.vacancy.vacancy_id === item.vacancy.vacancy_id) === index)
        .slice(0, 50).map((item) => item.vacancy);
      const ai = await rankEmploymentVacanciesWithAI(this.aiEnv, profile, shortlist);
      if (ai.success) semanticRankings = ai.rankings;
    }

    if (semanticRankings?.length) {
      const byId = new Map(scored.map((item) => [item.vacancy.vacancy_id, item]));
      const aiById = new Map(semanticRankings.map((item) => [item.vacancyId, item]));
      const semantic = semanticRankings.map((item) => ({
        ...byId.get(item.vacancyId),
        aiMatch: item
      })).filter((item) => item.vacancy);
      // Preserve direct deterministic matches when the model omits them, but
      // let evidence-grounded transferable matches compete on the same list.
      const included = new Set(semantic.map((item) => item.vacancy.vacancy_id));
      for (const item of fallbackRanked) {
        if (semantic.length >= Math.max(1, Math.min(50, Number(limit) || 20))) break;
        if (!included.has(item.vacancy.vacancy_id)) {
          semantic.push({ ...item, aiMatch: null });
          included.add(item.vacancy.vacancy_id);
        }
      }
      semantic.sort((a, b) =>
        (Number(b.aiMatch?.score) || 0) - (Number(a.aiMatch?.score) || 0) ||
        b.roleScore - a.roleScore ||
        Number(b.vacancy.posted_at || 0) - Number(a.vacancy.posted_at || 0));
      return {
        success: true,
        vacancies: semantic.slice(0, Math.max(1, Math.min(50, Number(limit) || 20))).map((item) => ({
          ...item.vacancy,
          matchScore: item.aiMatch ? item.aiMatch.score : item.roleScore,
          matchEvidence: item.aiMatch
            ? { type: item.aiMatch.kind, reason: item.aiMatch.reason, evidence: item.aiMatch.evidence }
            : { rolePhrase: item.directPhraseMatch, relevantSkillTerms: item.skillMatches }
        }))
      };
    }

    return {
      success: true,
      vacancies: fallbackRanked.slice(0, Math.max(1, Math.min(50, Number(limit) || 20))).map((item) => ({
        ...item.vacancy, matchScore: item.roleScore,
        matchEvidence: { rolePhrase: item.directPhraseMatch, relevantSkillTerms: item.skillMatches }
      }))
    };
  }

  async queueEmployerOutreach(candidateId) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', queued: 0 };
    const candidate = await this.db.prepare('SELECT * FROM employment_candidates WHERE candidate_id = ?').bind(candidateId).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND', queued: 0 };
    if (!candidate.employer_outreach_consent) return { success: false, status: 'CONSENT_REQUIRED', queued: 0 };
    const employers = await this.db.prepare(`
      SELECT employer_id, roles_json, locations_json FROM employment_employers
      WHERE active = 1 AND verified_at IS NOT NULL AND contact_phone IS NOT NULL AND contact_phone != ''
    `).all();
    let queued = 0;
    for (const employer of employers.results || []) {
      const roles = parseJson(employer.roles_json, []);
      const locations = parseJson(employer.locations_json, []);
      const roleMatches = !roles.length || roles.some((role) => words(role).some((term) => normalise(candidate.target_role).includes(term)));
      const locationMatches = !locations.length || locations.some((place) => normalise(candidate.location).includes(normalise(place)) || normalise(place).includes(normalise(candidate.location)));
      if (!roleMatches || !locationMatches) continue;
      const result = await this.db.prepare(`
        INSERT INTO employment_outreach
          (outreach_id, candidate_id, employer_id, status, created_at, updated_at)
        VALUES (?, ?, ?, 'QUEUED', ?, ?)
        ON CONFLICT(candidate_id, employer_id) DO UPDATE SET
          status='QUEUED', updated_at=excluded.updated_at
        WHERE employment_outreach.status='CANCELLED'
      `).bind(id('outreach'), candidateId, employer.employer_id, now(), now()).run();
      queued += Number(result.meta?.changes || 0);
    }
    return { success: true, status: queued ? 'QUEUED' : 'NO_VERIFIED_EMPLOYER_MATCHES', queued };
  }

  async queueMatchingApplications(candidateId, profile = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', queued: 0, vacancies: [] };
    const candidate = await this.db.prepare('SELECT * FROM employment_candidates WHERE candidate_id = ?').bind(candidateId).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND', queued: 0, vacancies: [] };
    // This permission covers vacancy discovery and preparation only; it is not
    // application approval. Every individual application still needs its own YES.
    if (!candidate.application_mandate) return { success: false, status: 'JOB_SEARCH_PERMISSION_REQUIRED', queued: 0, vacancies: [] };
    const matches = await this.findMatchingVacancies(profile, { limit: 20 });
    let queued = 0;
    for (const vacancy of matches.vacancies || []) {
      const result = await this.db.prepare(`
        INSERT INTO employment_applications
          (application_id, application_ref, candidate_id, vacancy_id, status, approval_status, created_at, updated_at)
        SELECT ?, ?, c.candidate_id, ?, 'AWAITING_APPROVAL', 'PENDING', ?, ?
        FROM employment_candidates c
        WHERE c.candidate_id = ? AND c.application_mandate = 1
          -- Scheduled matching must not reopen a terminal attempt. Reapplication
          -- is an explicit candidate action with a new reference and fresh approval.
          AND NOT EXISTS (
            SELECT 1 FROM employment_applications prior
            WHERE prior.candidate_id = c.candidate_id AND prior.vacancy_id = ?
          )
      `).bind(id('application'), `MR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`, vacancy.vacancy_id, now(), now(), candidateId, vacancy.vacancy_id).run();
      queued += Number(result.meta?.changes || 0);
    }
    return { success: true, status: queued ? 'QUEUED' : 'NO_MATCHING_VACANCIES', queued, vacancies: matches.vacancies || [] };
  }

  async reapplyToVacancy(phone, previousApplicationRef) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const ref = String(previousApplicationRef || '').trim().toUpperCase();
    if (!phoneNumber || !/^MR-[A-Z0-9-]+$/.test(ref)) return { success: false, status: 'INVALID_REFERENCE' };
    const previous = await this.db.prepare(`
      SELECT a.candidate_id, a.vacancy_id, c.application_mandate,
             v.status AS vacancy_status, v.source_verified, v.expires_at,
             v.source_name, v.updated_at, v.title, v.company_name
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id=a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id=a.vacancy_id
      WHERE c.phone_number=? AND a.application_ref=?
    `).bind(phoneNumber, ref).first();
    if (!previous) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    if (Number(previous.application_mandate) !== 1) return { success: false, status: 'JOB_SEARCH_PERMISSION_REQUIRED' };
    const timestamp = now();
    if (previous.vacancy_status !== 'ACTIVE' || Number(previous.source_verified) !== 1 ||
        (previous.expires_at != null && Number(previous.expires_at) <= timestamp) ||
        (['Lever public job board — ', 'Greenhouse public job board — '].some(prefix => String(previous.source_name || '').startsWith(prefix)) &&
          Number(previous.updated_at || 0) <= timestamp - LEVER_SOURCE_FRESHNESS_MS)) {
      return { success: false, status: 'VACANCY_STALE' };
    }
    const applicationRef = `MR-${timestamp.toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const inserted = await this.db.prepare(`
      INSERT INTO employment_applications
        (application_id, application_ref, candidate_id, vacancy_id, status, approval_status, created_at, updated_at)
      SELECT ?, ?, c.candidate_id, ?, 'AWAITING_APPROVAL', 'PENDING', ?, ?
      FROM employment_candidates c
      WHERE c.phone_number=? AND c.application_mandate=1 AND c.consent_revoked_at IS NULL
        AND NOT EXISTS (
          SELECT 1 FROM employment_applications active
          WHERE active.candidate_id=c.candidate_id AND active.vacancy_id=?
            AND active.status IN ('AWAITING_APPROVAL','QUEUED','SUBMITTING','SUBMISSION_UNCERTAIN',
              'AWAITING_CANDIDATE_ANSWERS','AWAITING_CANDIDATE_EXTERNAL_SUBMISSION')
        )
    `).bind(id('application'), applicationRef, previous.vacancy_id, timestamp, timestamp, phoneNumber, previous.vacancy_id).run();
    if (Number(inserted.meta?.changes || 0) !== 1) {
      return { success: false, status: 'APPLICATION_ALREADY_IN_PROGRESS' };
    }
    return { success: true, status: 'REAPPLICATION_CREATED', applicationRef, title: previous.title, companyName: previous.company_name };
  }

  async getPendingApplications(phone, { limit = 10 } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', applications: [] };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const result = await this.db.prepare(`
      SELECT a.application_id, a.application_ref, a.status,
             a.candidate_id, v.vacancy_id, c.full_name, c.profile_json,
             v.title, v.company_name, v.location, v.salary_min_cents, v.salary_max_cents,
             v.source_name, v.source_reference, v.application_url, v.description,
             v.raw_json, v.expires_at
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE c.phone_number = ? AND a.status = 'AWAITING_APPROVAL'
        AND a.approval_status = 'PENDING' AND v.status = 'ACTIVE'
        AND v.source_verified = 1 AND (v.expires_at IS NULL OR v.expires_at > ?)
        AND ((v.source_name NOT LIKE 'Lever public job board — %' AND v.source_name NOT LIKE 'Greenhouse public job board — %') OR v.updated_at > ?)
      ORDER BY a.created_at DESC LIMIT ?
    `).bind(phoneNumber, now(), now() - LEVER_SOURCE_FRESHNESS_MS, Math.max(1, Math.min(20, Number(limit) || 10))).all();
    return { success: true, applications: result.results || [] };
  }

  async approveApplication(phone, applicationRef, approvedSnapshot = null) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const ref = String(applicationRef || '').trim().toUpperCase();
    const row = await this.db.prepare(`
      SELECT a.application_id, a.status, a.application_ref, c.candidate_id,
             c.updated_at AS candidate_updated_at, v.vacancy_id,
             v.status AS vacancy_status, v.source_verified, v.expires_at,
             v.title, v.company_name, v.application_url, v.source_name, v.updated_at
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE c.phone_number = ? AND a.application_ref = ?
    `).bind(phoneNumber, ref).first();
    if (!row) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    if (row.status !== 'AWAITING_APPROVAL') return { success: false, status: 'NOT_AWAITING_APPROVAL' };
    if (row.vacancy_status !== 'ACTIVE' || Number(row.source_verified) !== 1 ||
        (row.expires_at != null && Number(row.expires_at) <= now()) ||
        (['Lever public job board — ', 'Greenhouse public job board — '].some((prefix) => String(row.source_name || '').startsWith(prefix)) &&
          Number(row.updated_at || 0) <= now() - LEVER_SOURCE_FRESHNESS_MS)) {
      await this.db.prepare(`UPDATE employment_applications SET status='EXPIRED', approval_status='EXPIRED', updated_at=? WHERE application_id=?`)
        .bind(now(), row.application_id).run();
      await this.recordApplicationEvent(row.application_id, 'EXPIRED', 'Vacancy was no longer current and verified at approval time.', ref);
      return { success: false, status: 'VACANCY_STALE' };
    }
    if (!approvedSnapshot || typeof approvedSnapshot !== 'object' || Array.isArray(approvedSnapshot) || !approvedSnapshot.candidateProfile || !approvedSnapshot.vacancySnapshot || !approvedSnapshot.cvObjectKey || !/^[a-f0-9]{64}$/.test(approvedSnapshot.cvSha256 || '') || !approvedSnapshot.packVersion) return { success: false, status: 'APPROVED_SNAPSHOT_REQUIRED' };
    const candidateProfileUpdatedAt = approvedSnapshot.profileRevisionRequired === true &&
      Number.isSafeInteger(approvedSnapshot.candidateProfile.profileUpdatedAt)
      ? approvedSnapshot.candidateProfile.profileUpdatedAt : null;
    if (candidateProfileUpdatedAt !== null &&
        Number(row.candidate_updated_at) !== candidateProfileUpdatedAt) {
      return { success:false, status:'CANDIDATE_PROFILE_CHANGED' };
    }
    if (String(approvedSnapshot.vacancySnapshot.id || '') !== String(row.vacancy_id || '') ||
        String(approvedSnapshot.candidateId || '') !== String(row.candidate_id || '') ||
        String(approvedSnapshot.applicationRef || '').toUpperCase() !== ref || !approvedSnapshot.cvObjectKey ||
        approvedSnapshot.candidateProfile.applicationCvDocuments?.[ref]?.objectKey !== approvedSnapshot.cvObjectKey ||
        approvedSnapshot.candidateProfile.applicationCvDocuments?.[ref]?.approved !== true ||
        approvedSnapshot.candidateProfile.applicationCvDocuments?.[ref]?.sha256 !== approvedSnapshot.cvSha256) {
      return { success: false, status: 'APPROVED_SNAPSHOT_INVALID' };
    }
    const snapshotJson = JSON.stringify(approvedSnapshot);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(snapshotJson));
    const snapshotHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const approvedAt = now();
    const updated = await this.db.prepare(`
      UPDATE employment_applications
      SET status='QUEUED', approval_status='APPROVED', approved_snapshot_json=?, approved_snapshot_hash=?, approved_at=?, updated_at=?
      WHERE application_id=? AND status='AWAITING_APPROVAL' AND approval_status='PENDING'
        AND EXISTS (
          SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id=employment_applications.candidate_id
            AND c.phone_number=? AND c.application_mandate=1
            AND c.consent_revoked_at IS NULL
            AND (? IS NULL OR c.updated_at = ?)
        )
        AND EXISTS (
          SELECT 1 FROM employment_vacancies v
          WHERE v.vacancy_id=employment_applications.vacancy_id
            AND v.status='ACTIVE' AND v.source_verified=1
            AND (v.expires_at IS NULL OR v.expires_at > ?)
            AND ((v.source_name NOT LIKE 'Lever public job board — %' AND v.source_name NOT LIKE 'Greenhouse public job board — %') OR v.updated_at > ?)
        )
    `).bind(snapshotJson, snapshotHash, approvedAt, approvedAt, row.application_id,
      phoneNumber, candidateProfileUpdatedAt, candidateProfileUpdatedAt, approvedAt,
      approvedAt - LEVER_SOURCE_FRESHNESS_MS).run();
    if (Number(updated.meta?.changes || 0) !== 1) {
      return { success: false, status: 'NOT_AWAITING_APPROVAL' };
    }
    await this.recordApplicationEvent(row.application_id, 'APPROVED_BY_CANDIDATE', 'Candidate explicitly approved this individual application in WhatsApp.', ref);
    return {
      success: true, status: 'APPROVED', applicationId: row.application_id,
      applicationRef: ref, title: row.title, companyName: row.company_name,
      applicationUrl: row.application_url || null
    };
  }

  async recordCandidateReportedApplication(phone, applicationRef) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const ref = String(applicationRef || '').trim().toUpperCase();
    const row = await this.db.prepare(`
      SELECT a.application_id, a.status, a.approval_status, v.title, v.company_name
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE c.phone_number = ? AND a.application_ref = ?
    `).bind(phoneNumber, ref).first();
    if (!row) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    // A candidate may report completing an external application only after
    // explicitly approving this exact vacancy. Discovery or a pending pack is
    // never enough. The transition is atomic to prevent racing the dispatcher.
    if (row.status !== 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION' || row.approval_status !== 'APPROVED') {
      return { success: false, status: 'NOT_REPORTABLE', currentStatus: row.status };
    }
    const timestamp = now();
    const updated = await this.db.prepare(`
      UPDATE employment_applications SET status='CANDIDATE_REPORTED_SUBMITTED',
        submission_channel='CANDIDATE_EXTERNAL', submitted_at=?, updated_at=?
      WHERE application_id=? AND status='AWAITING_CANDIDATE_EXTERNAL_SUBMISSION'
        AND approval_status='APPROVED'
    `).bind(timestamp, timestamp, row.application_id).run();
    if (Number(updated.meta?.changes || 0) !== 1) {
      return { success: false, status: 'NOT_REPORTABLE', currentStatus: 'APPLICATION_STATE_CHANGED' };
    }
    await this.recordApplicationEvent(
      row.application_id,
      'CANDIDATE_REPORTED_SUBMITTED',
      'Candidate reported completing the external application. Provider submission was not independently verified.',
      ref
    );
    return {
      success: true, status: 'CANDIDATE_REPORTED_SUBMITTED',
      applicationRef: ref, title: row.title, companyName: row.company_name
    };
  }

  async recordCandidateReportedOutcome(phone, applicationRef, outcome) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const ref = String(applicationRef || '').trim().toUpperCase();
    const allowed = {
      INTERVIEW: 'INTERVIEW_INVITATION',
      REJECTED: 'REJECTION',
      OFFER: 'OFFER_RECEIVED',
      WITHDRAWN: 'CANDIDATE_WITHDRAWAL'
    };
    const canonical = allowed[String(outcome || '').trim().toUpperCase()];
    if (!phoneNumber || !/^MR-[A-Z0-9-]+$/.test(ref) || !canonical) {
      return { success: false, status: 'INVALID_OUTCOME_REPORT' };
    }
    const row = await this.db.prepare(`
      SELECT a.application_id, a.status, v.title, v.company_name
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE c.phone_number=? AND a.application_ref=?
    `).bind(phoneNumber, ref).first();
    if (!row) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    if (!['SUBMITTED', 'CANDIDATE_REPORTED_SUBMITTED'].includes(row.status)) {
      return { success: false, status: 'APPLICATION_NOT_SUBMITTED', currentStatus: row.status };
    }
    const updatedAt = now();
    const updated = await this.db.prepare(`
      UPDATE employment_applications SET outcome=?, updated_at=?
      WHERE application_id=? AND status IN ('SUBMITTED', 'CANDIDATE_REPORTED_SUBMITTED')
    `).bind(canonical, updatedAt, row.application_id).run();
    if (Number(updated.meta?.changes || 0) !== 1) {
      return { success: false, status: 'APPLICATION_STATE_CHANGED' };
    }
    await this.recordApplicationEvent(
      row.application_id,
      'CANDIDATE_REPORTED_OUTCOME',
      `Candidate reported application outcome: ${canonical}. This has not been independently verified by the employer.`,
      ref
    );
    return {
      success: true, status: 'OUTCOME_RECORDED', outcome: canonical,
      applicationRef: ref, title: row.title, companyName: row.company_name,
      verified: false
    };
  }

  async declineApplication(phone, applicationRef) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const ref = String(applicationRef || '').trim().toUpperCase();
    const row = await this.db.prepare(`
      SELECT a.application_id FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      WHERE c.phone_number = ? AND a.application_ref = ? AND a.status = 'AWAITING_APPROVAL'
    `).bind(phoneNumber, ref).first();
    if (!row) return { success: false, status: 'APPLICATION_NOT_FOUND_OR_NOT_PENDING' };
    const updated = await this.db.prepare(`
      UPDATE employment_applications SET status='DECLINED', approval_status='DECLINED', updated_at=?
      WHERE application_id=? AND status='AWAITING_APPROVAL' AND approval_status='PENDING'
    `).bind(now(), row.application_id).run();
    if (Number(updated.meta?.changes || 0) !== 1) {
      return { success: false, status: 'APPLICATION_STATE_CHANGED' };
    }
    await this.recordApplicationEvent(row.application_id, 'DECLINED_BY_CANDIDATE', 'Candidate declined this individual application.', ref);
    return { success: true, status: 'DECLINED', applicationRef: ref };
  }

  async startCandidateCampaign({ phone, name, profile = {} } = {}) {
    const saved = await this.upsertCandidate({ phone, name, profile });
    if (!saved.success) return saved;
    // Candidate onboarding and a job-search request allow vacancy discovery and
    // preparation only. Submission remains blocked until this exact application
    // receives its own explicit approval.
    const applications = await this.queueMatchingApplications(saved.candidate.candidate_id, profile);
    const outreach = { success: true, status: 'DISABLED_PHASE_ONE', queued: 0 };
    return { success: true, candidateId: saved.candidate.candidate_id, authorised: false, outreach, applications };
  }

  async recordApplicationEvent(applicationId, eventType, detail = '', evidenceReference = null) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const application = await this.db.prepare('SELECT application_id FROM employment_applications WHERE application_id = ?').bind(applicationId).first();
    if (!application) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    const timestamp = now();
    await this.db.prepare(`
      INSERT INTO employment_application_events (event_id, application_id, event_type, event_detail, evidence_reference, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(id('application_event'), applicationId, String(eventType), String(detail).slice(0, 6000), evidenceReference, timestamp).run();
    // Events are audit evidence, not application state transitions. Callers must
    // update the canonical status explicitly before recording an event; otherwise
    // an audit label such as APPROVED_BY_CANDIDATE can overwrite QUEUED and make
    // a correctly approved application invisible to the submission dispatcher.
    return { success: true, applicationId, eventType: String(eventType).toUpperCase() };
  }

  async reflectApplicationOutcome(row, outcome, details = {}) {
    // Observability must never become a dependency of the application state machine.
    try {
      if (!this.selfAwareness?.recordOutcome || !row?.phone_number) return;
      await this.selfAwareness.recordOutcome(row.phone_number, {
        action: 'EMPLOYMENT_APPLICATION_SUBMISSION',
        destination: row.source_name || row.company_name || 'EMPLOYER',
        outcome,
        providerReference: details.providerReference || null,
        verified: details.verified === true,
        status: details.status || outcome
      });
    } catch (_) { /* provider outcome remains authoritative */ }
  }

  async reconcileStaleSubmissions({ staleAfterMs = 5 * 60 * 1000, limit = 100 } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', reconciled: 0 };
    const cutoff = now() - Math.max(60 * 1000, Number(staleAfterMs) || 5 * 60 * 1000);
    const rows = await this.db.prepare(`
      SELECT a.application_id, a.updated_at, a.candidate_id, a.application_ref,
             c.phone_number, c.full_name, v.title, v.company_name
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id=a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id=a.vacancy_id
      WHERE a.status='SUBMITTING' AND a.updated_at<?
      ORDER BY a.updated_at ASC LIMIT ?
    `).bind(cutoff, Math.min(500, Math.max(1, Number(limit) || 100))).all();
    let reconciled = 0;
    for (const row of rows.results || []) {
      const timestamp = now();
      const updated = await this.db.prepare(`
        UPDATE employment_applications
        SET status='SUBMISSION_UNCERTAIN', updated_at=?
        WHERE application_id=? AND status='SUBMITTING' AND updated_at=?
      `).bind(timestamp, row.application_id, row.updated_at).run();
      if (Number(updated.meta?.changes || 0) !== 1) continue;
      await this.recordApplicationEvent(
        row.application_id,
        'SUBMISSION_UNCERTAIN',
        'The worker stopped while this application was SUBMITTING. Provider acceptance is unknown; reconcile with the employer before any further submission.',
        null
      );
      const noticeAt = now();
      await this.db.prepare(`
        INSERT INTO employment_candidate_notifications
          (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
        SELECT ?, ?, ?, 'APPLICATION_SUBMISSION_UNCERTAIN', ?, 'QUEUED', ?, ?
        WHERE EXISTS (
          SELECT 1 FROM employment_candidates
          WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL
        )
      `).bind(
        id('candidate_notification'), row.application_id, row.candidate_id,
        `I could not confirm whether your application for ${row.title} at ${row.company_name} reached the employer. Please do not apply again yet; that could create a duplicate. I have marked it for checking and will not retry automatically. Reference: ${row.application_ref}.`,
        noticeAt, noticeAt, row.candidate_id
      ).run();
      reconciled++;
    }
    return { success: true, reconciled };
  }

  async dispatchQueuedWork({ limit = 20, applicationId = null, notifyCandidate = false } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const staleSubmissions = await this.reconcileStaleSubmissions();
    const refreshed = await this.refreshAuthorisedCampaigns();
    const result = { staleSubmissionsReconciled: staleSubmissions.reconciled || 0, outreachSent: 0, applicationsSubmitted: 0, waitingForOutreachIntegration: 0, waitingForApplicationIntegration: 0, ...refreshed };
    const outreachRows = await this.db.prepare(`
      SELECT o.outreach_id, c.full_name, c.phone_number, c.profile_json, e.*
      FROM employment_outreach o
      JOIN employment_candidates c ON c.candidate_id = o.candidate_id
      JOIN employment_employers e ON e.employer_id = o.employer_id
      WHERE 1 = 0
      ORDER BY o.created_at ASC LIMIT ?
    `).bind(limit).all();
    for (const row of outreachRows.results || []) {
      if (!this.employerOutreachAdapter?.sendCandidateProfile) { result.waitingForOutreachIntegration++; continue; }
      let sent = null;
      try {
        sent = await this.employerOutreachAdapter.sendCandidateProfile({
          employer: row,
          candidate: { fullName: row.full_name, phone: row.phone_number, profile: parseJson(row.profile_json, {}) }
        });
      } catch (_) {
        result.waitingForOutreachIntegration++;
        continue;
      }
      if (sent?.success === true) {
        await this.db.prepare('UPDATE employment_outreach SET status = ?, channel = ?, provider_reference = ?, sent_at = ?, updated_at = ? WHERE outreach_id = ?')
          .bind('SENT', sent.channel || null, sent.reference || null, now(), now(), row.outreach_id).run();
        result.outreachSent++;
      } else {
        result.waitingForOutreachIntegration++;
      }
    }
    const applicationRows = await this.db.prepare(`
      SELECT a.application_id, a.application_ref, a.approved_snapshot_json, a.approved_snapshot_hash, c.candidate_id, c.full_name, c.phone_number, c.profile_json, v.*, e.contact_phone AS employer_contact_phone
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      LEFT JOIN employment_employers e ON e.employer_id = v.employer_id
      WHERE a.status = 'QUEUED' AND a.approval_status = 'APPROVED'
        AND EXISTS (
          SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id=a.candidate_id AND c.application_mandate=1
            AND c.consent_revoked_at IS NULL
        )
        AND v.status = 'ACTIVE'
        AND v.source_verified = 1 AND (v.expires_at IS NULL OR v.expires_at > ?)
        AND ((v.source_name NOT LIKE 'Lever public job board — %' AND v.source_name NOT LIKE 'Greenhouse public job board — %') OR v.updated_at > ?)
        AND (? IS NULL OR a.application_id = ?)
      ORDER BY a.created_at ASC LIMIT ?
    `).bind(now(), now() - LEVER_SOURCE_FRESHNESS_MS, applicationId, applicationId, limit).all();
    for (const row of applicationRows.results || []) {
      let approvedSnapshot = null;
      let snapshotInvalidReason = null;
      if (!row.approved_snapshot_json || !row.approved_snapshot_hash) {
        snapshotInvalidReason = 'The approved application snapshot or its integrity digest is missing.';
      } else {
        try { approvedSnapshot = JSON.parse(row.approved_snapshot_json); } catch { approvedSnapshot = null; }
        if (!approvedSnapshot) {
          snapshotInvalidReason = 'The approved application snapshot is not valid JSON.';
        } else {
          const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.approved_snapshot_json));
          const actualHash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
          if (actualHash !== row.approved_snapshot_hash) snapshotInvalidReason = 'The approved application snapshot failed its integrity check.';
          else if (!approvedSnapshot.candidateProfile || !approvedSnapshot.vacancySnapshot || !approvedSnapshot.cvObjectKey ||
              approvedSnapshot.candidateId !== row.candidate_id || approvedSnapshot.applicationRef !== row.application_ref ||
              approvedSnapshot.vacancySnapshot.id !== row.vacancy_id ||
              approvedSnapshot.candidateProfile.applicationCvDocuments?.[row.application_ref]?.objectKey !== approvedSnapshot.cvObjectKey ||
              approvedSnapshot.candidateProfile.applicationCvDocuments?.[row.application_ref]?.approved !== true ||
              approvedSnapshot.candidateProfile.applicationCvDocuments?.[row.application_ref]?.sha256 !== approvedSnapshot.cvSha256 ||
              !/^[a-f0-9]{64}$/.test(approvedSnapshot.cvSha256 || '')) {
            snapshotInvalidReason = 'The approved snapshot does not match the candidate, vacancy, application reference or approved CV.';
          }
        }
      }
      if (snapshotInvalidReason) {
        // A QUEUED row has not yet been handed to the external provider. Quarantine
        // malformed approval evidence as terminal, rather than retrying it forever
        // or ever falling back to the candidate's mutable live profile.
        const invalidatedAt = now();
        const invalidated = await this.db.prepare(`
          UPDATE employment_applications
          SET status='CANCELLED', approval_status='INVALID', updated_at=?
          WHERE application_id=? AND status='QUEUED' AND approval_status='APPROVED'
        `).bind(invalidatedAt, row.application_id).run();
        if (Number(invalidated.meta?.changes || 0) === 1) {
          await this.recordApplicationEvent(
            row.application_id,
            'APPROVED_SNAPSHOT_INVALIDATED',
            `No application was sent. ${snapshotInvalidReason} This approval is closed; the candidate must review and approve a fresh application pack.`,
            null
          );
          result.invalidApprovalsQuarantined = (result.invalidApprovalsQuarantined || 0) + 1;
        }
        continue;
      }
      if (!this.applicationAdapter?.submitApplication) { result.waitingForApplicationIntegration++; continue; }

      // Atomically claim the approved application before any external request.
      // Concurrent scheduled/manual dispatchers cannot submit the same row twice.
      const claimedAt = now();
      const claim = await this.db.prepare(`
        UPDATE employment_applications
        SET status='SUBMITTING', updated_at=?
        WHERE application_id=? AND status='QUEUED' AND approval_status='APPROVED'
          AND EXISTS (
            SELECT 1 FROM employment_candidates
            WHERE candidate_id=employment_applications.candidate_id
              AND application_mandate=1 AND consent_revoked_at IS NULL
          )
          AND EXISTS (
            SELECT 1 FROM employment_vacancies v
            WHERE v.vacancy_id=employment_applications.vacancy_id
              AND v.status='ACTIVE' AND v.source_verified=1
              AND (v.expires_at IS NULL OR v.expires_at > ?)
              AND ((v.source_name NOT LIKE 'Lever public job board — %' AND v.source_name NOT LIKE 'Greenhouse public job board — %') OR v.updated_at > ?)
          )
      `).bind(claimedAt, row.application_id, claimedAt, claimedAt - LEVER_SOURCE_FRESHNESS_MS).run();
      if (Number(claim.meta?.changes || 0) !== 1) {
        // If the vacancy went stale after selection, close this approved queue
        // item instead of leaving it silently stranded or attempting submission.
        const expiredAt = now();
        const expired = await this.db.prepare(`
          UPDATE employment_applications
          SET status='EXPIRED', approval_status='EXPIRED', updated_at=?
          WHERE application_id=? AND status='QUEUED' AND approval_status='APPROVED'
            AND EXISTS (
              SELECT 1 FROM employment_vacancies v
              WHERE v.vacancy_id=employment_applications.vacancy_id
                AND (v.status <> 'ACTIVE' OR COALESCE(v.source_verified, 0) <> 1
                  OR (v.expires_at IS NOT NULL AND v.expires_at <= ?))
            )
        `).bind(expiredAt, row.application_id, expiredAt).run();
        if (Number(expired.meta?.changes || 0) === 1) {
          await this.recordApplicationEvent(
            row.application_id,
            'EXPIRED',
            'The vacancy became closed, unverified, or expired before the application could be submitted. No external application was sent.',
            null
          );
          result.applicationsExpired = (result.applicationsExpired || 0) + 1;
        }
        continue;
      }

      // The candidate may revoke permission after the queue read/claim.
      // Recheck immediately before handing any payload to the external adapter.
      const permissionAtHandoff = await this.db.prepare(`
        SELECT candidate_id FROM employment_candidates
        WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL
      `).bind(row.candidate_id).first();
      if (!permissionAtHandoff) {
        const stoppedAt = now();
        const stopped = await this.db.prepare(`
          UPDATE employment_applications
          SET status='CANCELLED', approval_status='REVOKED', updated_at=?
          WHERE application_id=? AND status='SUBMITTING' AND approval_status='APPROVED'
        `).bind(stoppedAt, row.application_id).run();
        if (Number(stopped.meta?.changes || 0) === 1) {
          await this.recordApplicationEvent(
            row.application_id,
            'MANDATE_REVOKED_BEFORE_PROVIDER_HANDOFF',
            'Candidate revoked job-application permission after the dispatch claim but before the external adapter handoff. No application request was sent.',
            row.application_ref
          );
          result.applicationsCancelledAfterClaim = (result.applicationsCancelledAfterClaim || 0) + 1;
        }
        continue;
      }

      let submitted = null;
      let thrownError = false;
      try {
        submitted = await this.applicationAdapter.submitApplication({
          vacancy: { ...row, vacancy_id: approvedSnapshot.vacancySnapshot.id, title: approvedSnapshot.vacancySnapshot.title, company_name: approvedSnapshot.vacancySnapshot.company, location: approvedSnapshot.vacancySnapshot.location, application_url: approvedSnapshot.vacancySnapshot.applicationUrl || null, source_name: approvedSnapshot.vacancySnapshot.source, source_reference: approvedSnapshot.vacancySnapshot.sourceReference, raw_json: approvedSnapshot.vacancyRawJson || row.raw_json },
          candidate: { fullName: approvedSnapshot.candidateProfile.fullName || approvedSnapshot.candidateProfile.name || row.full_name, phone: row.phone_number, profile: approvedSnapshot.candidateProfile }
        });
      } catch (_) {
        // A thrown network/runtime error may occur after the provider accepted
        // the request. Treat it as unknown, never as safe-to-retry.
        thrownError = true;
        submitted = { uncertain: true, status: 'APPLICATION_ADAPTER_OUTCOME_UNKNOWN' };
      }
      if (submitted?.disclosure && typeof submitted.disclosure === 'object' &&
          Array.isArray(submitted.disclosure.documents) && submitted.disclosure.documents.length) {
        // Lever document uploads are a separate transfer from the final application POST.
        // Preserve that disclosure even when later form validation or submission fails.
        await this.recordApplicationEvent(
          row.application_id,
          'CANDIDATE_DATA_SHARED',
          JSON.stringify(submitted.disclosure).slice(0, 6000),
          submitted.reference || null
        );
      }
      if (submitted?.success === true && submitted.submitted === true && submitted.reference) {
        const confirmedAt = now();
        const confirmed = await this.db.prepare(`
          UPDATE employment_applications
          SET status='SUBMITTED', submission_channel=?, provider_reference=?,
              submitted_at=?, updated_at=?
          WHERE application_id=? AND status IN ('SUBMITTING', 'SUBMISSION_UNCERTAIN')
        `).bind(submitted.channel || null, submitted.reference, confirmedAt, confirmedAt, row.application_id).run();
        if (Number(confirmed.meta?.changes || 0) !== 1) {
          // Do not issue a success receipt or notification if this exact
          // application is no longer in a state that can accept confirmation.
          result.applicationOutcomesNotUpdated = (result.applicationOutcomesNotUpdated || 0) + 1;
          continue;
        }
        await this.recordApplicationEvent(row.application_id, 'SUBMITTED', 'Provider confirmed application submission.', submitted.reference);
        await this.reflectApplicationOutcome(row, 'VERIFIED_COMPLETION', { providerReference: submitted.reference, verified: true, status: 'SUBMITTED' });
        if (notifyCandidate) {
          const timestamp = now();
          await this.db.prepare(`
            INSERT INTO employment_candidate_notifications
              (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
            SELECT ?, ?, ?, 'APPLICATION_SUBMITTED', ?, 'QUEUED', ?, ?
              WHERE EXISTS (
                SELECT 1 FROM employment_candidates
                WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL
              )
          `).bind(
            id('candidate_notification'), row.application_id, row.candidate_id,
            `✅ Your application for ${row.title} at ${row.company_name} was received by the recruitment system. Reference: ${submitted.reference}. This is not a job offer.`,
            timestamp, timestamp, row.candidate_id
          ).run();
        }
        result.applicationsSubmitted++;
      } else if (submitted?.status === 'EXTERNAL_APPLICATION_REQUIRED' && submitted.externalUrl) {
        // Public vacancy discovery does not imply ATS submission access. Keep
        // the approved application alive and give the candidate a direct,
        // honest hand-off instead of recording a false submission failure.
        const waitingAt = now();
        const waiting = await this.db.prepare(`
          UPDATE employment_applications
          SET status='AWAITING_CANDIDATE_EXTERNAL_SUBMISSION', updated_at=?
          WHERE application_id=? AND status='SUBMITTING' AND approval_status='APPROVED'
            AND EXISTS (SELECT 1 FROM employment_candidates c WHERE c.candidate_id=employment_applications.candidate_id AND c.application_mandate=1 AND c.consent_revoked_at IS NULL)
        `).bind(waitingAt, row.application_id).run();
        if (Number(waiting.meta?.changes || 0) === 1) {
          await this.recordApplicationEvent(
            row.application_id,
            'EXTERNAL_APPLICATION_ACTION_REQUIRED',
            'No authorised employer ATS connection is available. Candidate was given the employer application link; no application was submitted by mrAI.',
            submitted.externalUrl
          );
          if (notifyCandidate) {
            await this.db.prepare(`
              INSERT INTO employment_candidate_notifications
                (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
              SELECT ?, ?, ?, 'EXTERNAL_APPLICATION_ACTION_REQUIRED', ?, 'QUEUED', ?, ?
              WHERE EXISTS (
                SELECT 1 FROM employment_applications a
                JOIN employment_candidates c ON c.candidate_id=a.candidate_id
                WHERE a.application_id=? AND a.status='AWAITING_CANDIDATE_EXTERNAL_SUBMISSION'
                  AND a.approval_status='APPROVED' AND c.application_mandate=1
                  AND c.consent_revoked_at IS NULL
              )
            `).bind(
              id('candidate_notification'), row.application_id, row.candidate_id,
              `Your reviewed application for ${row.title} at ${row.company_name} is ready. This employer's portal is not connected to mrAI, so I cannot submit it directly. Please complete it here: ${submitted.externalUrl}\\n\\nWhen finished, reply *APPLIED ${row.application_ref}*. I will record that you reported submitting it; it will not be labelled as independently verified.`,
              waitingAt, waitingAt, row.application_id
            ).run();
          }
          result.applicationsAwaitingExternalAction = (result.applicationsAwaitingExternalAction || 0) + 1;
        }
      } else if (submitted?.uncertain === true) {
        // Provider may have accepted the request but the response was lost.
        // Remove it from the automatic queue to prevent duplicate applications.
        await this.db.prepare("UPDATE employment_applications SET status='SUBMISSION_UNCERTAIN', updated_at=? WHERE application_id=? AND status='SUBMITTING'")
          .bind(now(), row.application_id).run();
        await this.recordApplicationEvent(
          row.application_id,
          'SUBMISSION_UNCERTAIN',
          thrownError
            ? 'The application adapter failed without a definitive provider response. Do not retry automatically; reconcile with the employer first.'
            : 'The recruitment provider response was inconclusive. Do not retry automatically; reconcile with the employer first.',
          null
        );
        if (notifyCandidate) {
          const noticeAt = now();
          await this.db.prepare(`
            INSERT INTO employment_candidate_notifications
              (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
            SELECT ?, ?, ?, 'APPLICATION_SUBMISSION_UNCERTAIN', ?, 'QUEUED', ?, ?
              WHERE EXISTS (
                SELECT 1 FROM employment_candidates
                WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL
              )
          `).bind(
            id('candidate_notification'), row.application_id, row.candidate_id,
            `I could not confirm whether your application for ${row.title} at ${row.company_name} reached the employer. Please do not submit it again yet; that could create a duplicate. I have marked it for checking and will not retry automatically.`,
            noticeAt, noticeAt, row.candidate_id
          ).run();
        }
        await this.reflectApplicationOutcome(row, 'OUTCOME_UNCERTAIN', { status: submitted?.status || 'SUBMISSION_UNCERTAIN' });
        result.submissionUncertain = (result.submissionUncertain || 0) + 1;
      } else {
        const failureStatus = submitted?.status || 'APPLICATION_SUBMISSION_FAILED';
        if (submitted?.status === 'LEVER_REQUIRED_ANSWERS_MISSING' &&
            Array.isArray(submitted?.missingFields) && submitted.missingFields.length) {
          // Pause outside the dispatch queue until the candidate supplies the
          // missing answers. Re-queueing here would repeatedly call the ATS
          // every cron cycle without any new candidate input.
          const paused = await this.db.prepare(`
            UPDATE employment_applications
            SET status='AWAITING_CANDIDATE_ANSWERS', updated_at=?
            WHERE application_id=? AND status='SUBMITTING' AND approval_status='APPROVED'
              AND EXISTS (
                SELECT 1 FROM employment_candidates c
                WHERE c.candidate_id=employment_applications.candidate_id
                  AND c.application_mandate=1 AND c.consent_revoked_at IS NULL
              )
          `)
            .bind(now(), row.application_id).run();
          if (Number(paused.meta?.changes || 0) === 1) {
            await this.recordApplicationEvent(
              row.application_id,
              'AWAITING_CANDIDATE_ANSWERS',
              'Employer form requires additional candidate answers. Existing candidate approval remains recorded; no application was submitted.',
              null
            );
          }
          if (notifyCandidate && Number(paused.meta?.changes || 0) === 1) {
            const firstQuestion = submitted.missingFields[0];
            const label = firstQuestion?.label || firstQuestion?.text || firstQuestion?.fieldName || 'an additional employer question';
            const timestamp = now();
            await this.db.prepare(`
              INSERT INTO employment_candidate_notifications
                (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
              SELECT ?, ?, ?, 'APPLICATION_ANSWERS_REQUIRED', ?, 'QUEUED', ?, ?
              WHERE EXISTS (
                SELECT 1 FROM employment_candidates
                WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL
              )
            `).bind(
              id('candidate_notification'), row.application_id, row.candidate_id,
              `The employer needs additional answers for your approved application to ${row.title} at ${row.company_name}. No application has been submitted. Please reply in WhatsApp to answer: ${label}`,
              timestamp, timestamp, row.candidate_id
            ).run();
          }
          if (Number(paused.meta?.changes || 0) === 1) {
            await this.savePendingLeverQuestions(row.phone_number, {
              applicationId: row.application_id,
              questions: submitted.missingFields,
              index: 0
            });
            result.applicationsAwaitingCandidateAnswers = (result.applicationsAwaitingCandidateAnswers || 0) + 1;
          }
          result.lastApplicationStatus = failureStatus;
          result.missingFields = Array.isArray(submitted.missing) ? submitted.missing : [];
          result.missingQuestions = submitted.missingFields;
        } else {
          await this.db.prepare("UPDATE employment_applications SET status='SUBMISSION_FAILED', updated_at=? WHERE application_id=? AND status='SUBMITTING'")
            .bind(now(), row.application_id).run();
          await this.recordApplicationEvent(
            row.application_id,
            'SUBMISSION_FAILED',
            `Provider did not confirm submission (${String(failureStatus).slice(0, 120)}). Candidate action or operator review is required; no success receipt was issued.`,
            null
          );
          if (notifyCandidate) {
            const noticeAt = now();
            await this.db.prepare(`
              INSERT INTO employment_candidate_notifications
                (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
              SELECT ?, ?, ?, 'APPLICATION_SUBMISSION_FAILED', ?, 'QUEUED', ?, ?
              WHERE EXISTS (
                SELECT 1 FROM employment_candidates
                WHERE candidate_id=? AND application_mandate=1 AND consent_revoked_at IS NULL
              )
            `).bind(
              id('candidate_notification'), row.application_id, row.candidate_id,
              `Your application for ${row.title} at ${row.company_name} was not submitted. The employer system did not confirm receipt. No automatic retry will be made. You can check the application status in WhatsApp by sending *MY JOB APPLICATIONS*.`,
              noticeAt, noticeAt, row.candidate_id
            ).run();
          }
          await this.reflectApplicationOutcome(row, 'DEFINITE_FAILURE', { status: failureStatus });
          result.applicationsFailed = (result.applicationsFailed || 0) + 1;
          result.lastApplicationStatus = failureStatus;
          if (Array.isArray(submitted?.missing)) result.missingFields = submitted.missing;
          if (Array.isArray(submitted?.missingFields)) result.missingQuestions = submitted.missingFields;
        }
      }
    }
    return { success: true, ...result };
  }
}
