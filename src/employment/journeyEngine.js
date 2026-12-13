import { hashApprovalPayload, reserveActionApproval, releaseActionApproval } from '../lib/approvalLedger.js';
/**
 * Deterministic employment execution pipeline.
 *
 * Candidate onboarding is the source of truth. With the applicant's standing
 * mandate, this engine queues employer introductions and job applications,
 * then tracks provider-confirmed outcomes. It never reports a queued item as sent.
 */
import { AgentSelfAwareness } from '../agents/selfAwareness.js';

const now = () => Date.now();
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

async function buildApprovedSubmissionSnapshot(row, fallbackPhone, applicationAdapter) {
  let candidate = {
    fullName: row.full_name,
    phone: row.phone_number || fallbackPhone,
    profile: parseJson(row.profile_json, {})
  };
  if (applicationAdapter?.prepareApprovalSnapshot) {
    let prepared;
    try {
      prepared = await applicationAdapter.prepareApprovalSnapshot({ candidate, vacancy: row });
    } catch (_) {
      return { success: false, status: 'APPROVED_APPLICATION_DATA_UNAVAILABLE' };
    }
    if (prepared?.success !== true || !prepared.candidate) {
      return { success: false, status: prepared?.status || 'APPROVED_APPLICATION_DATA_UNAVAILABLE' };
    }
    candidate = prepared.candidate;
  }
  if (!candidate.fullName || !candidate.profile ||
      typeof candidate.profile !== 'object' || Array.isArray(candidate.profile)) {
    return { success: false, status: 'APPROVED_APPLICATION_DATA_UNAVAILABLE' };
  }
  return {
    success: true,
    snapshot: {
      candidate,
      vacancy: {
        vacancy_id: row.vacancy_id,
        employer_id: row.employer_id,
        title: row.title,
        company_name: row.company_name,
        location: row.location,
        description: row.description,
        salary_min_cents: row.salary_min_cents,
        salary_max_cents: row.salary_max_cents,
        application_url: row.application_url,
        application_method: row.application_method,
        source_name: row.source_name,
        source_reference: row.source_reference,
        source_verified: row.source_verified,
        posted_at: row.posted_at,
        expires_at: row.expires_at,
        status: row.vacancy_status || row.status,
        raw_json: row.raw_json || '{}'
      }
    }
  };
}

export class EmploymentJourneyEngine {
  constructor(db, adapters = {}) {
    this.db = db;
    this.employerOutreachAdapter = adapters.employerOutreach || null;
    this.applicationAdapter = adapters.application || null;
    this.selfAwareness = adapters.selfAwareness || new AgentSelfAwareness(db);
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
      'pendingDestinationClarification',
      'workspaceStateVersion',
      'activeOrchestrationTaskId',
      'lastCompletedHeavyweightJourney',
      'pendingAccountErasure',
      'pendingUberRide',
      'parkedJobOnboarding',
      'jobOnboardingActive',
      'parkedFlow',
      'flow'
    ];
    const durable = {};
    for (const key of allowed) {
      // Explicit nulls are meaningful: they clear a completed/cancelled journey.
      if (Object.prototype.hasOwnProperty.call(state, key)) durable[key] = state[key] ?? null;
    }
    if (!Object.keys(durable).length) return { success: true, status: 'NO_DURABLE_STATE' };
    const timestamp = now();
    await this.db.prepare(`
      INSERT INTO mrai_journey_state (phone_number, state_json, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(phone_number) DO UPDATE SET
        state_json=excluded.state_json, updated_at=excluded.updated_at
    `).bind(phoneNumber, JSON.stringify(durable), timestamp).run();
    return { success: true, status: 'SAVED', updatedAt: timestamp };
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
      'SELECT candidate_id, profile_json FROM employment_candidates WHERE phone_number = ?'
    ).bind(phoneNumber).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND' };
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

    // Employer-required answers alter the application payload. They never
    // resume the consumed approval; completion triggers a fresh approval cycle.
    const applicationId = String(question.applicationId || '').trim();
    if (!applicationId) return { success: true, status: 'ANSWERS_SAVED' };
    const pendingByApplication = profile.leverPendingApplications &&
      typeof profile.leverPendingApplications === 'object' && !Array.isArray(profile.leverPendingApplications)
      ? profile.leverPendingApplications : {};
    const pending = pendingByApplication[applicationId];
    if (!pending || !Array.isArray(pending.questions) || !pending.questions.length) {
      return { success: true, status: 'ANSWERS_SAVED_NO_PENDING_APPLICATION' };
    }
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
    // New employer-required answers change the application payload. The old
    // approval is consumed and cannot authorise these additions. Require a
    // fresh, individual candidate approval with a new expiry-bound approval ID.
    const resumed = await this.db.prepare(`
      UPDATE employment_applications
      SET status='AWAITING_APPROVAL', approval_status='PENDING',
          approval_expires_at=?, approved_at=NULL,
          approved_submission_json=NULL, approved_submission_hash=NULL,
          approval_preview_json=NULL, approval_preview_hash=NULL,
          updated_at=?
      WHERE application_id=? AND status='AWAITING_CANDIDATE_ANSWERS'
        AND approval_status='APPROVED'
        AND EXISTS (
          SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id=employment_applications.candidate_id
            AND c.phone_number=? AND c.application_mandate=1
        )
        AND EXISTS (
          SELECT 1 FROM employment_vacancies v
          WHERE v.vacancy_id=employment_applications.vacancy_id
            AND v.status='ACTIVE' AND v.source_verified=1
            AND (v.expires_at IS NULL OR v.expires_at > ?)
        )
    `).bind(resumedAt + 24 * 60 * 60 * 1000, resumedAt, applicationId, phoneNumber, resumedAt).run();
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
      'CANDIDATE_ANSWERS_COMPLETED_REAPPROVAL_REQUIRED',
      'Employer-required answers changed the application payload. Previous approval was not reused; fresh candidate approval is required.',
      null
    );
    return { success: true, status: 'AWAITING_FRESH_APPROVAL' };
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
    const previousVersion = Number(pendingByApplication[pending.applicationId]?.stateVersion) || 0;
    const suppliedVersion = Number(pending.stateVersion) || 0;
    pendingByApplication[pending.applicationId] = {
      ...pending,
      index: Math.max(0, Math.min(Number(pending.index) || 0, pending.questions.length)),
      stateVersion: Math.max(previousVersion, suppliedVersion) + 1,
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
    const selectedPending = Object.values(pendingByApplication)
      .filter((item) => item && item.applicationId && Array.isArray(item.questions) && item.index < item.questions.length)
      .sort((a, b) => Number(b.updatedAt || 0) - Number(a.updatedAt || 0))[0] || null;
    const pending = selectedPending ? { ...selectedPending, stateVersion: Number(selectedPending.stateVersion) || 1 } : null;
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
      WHERE candidate_id=? AND status IN ('AWAITING_APPROVAL', 'QUEUED', 'AWAITING_CANDIDATE_ANSWERS')`)
      .bind(timestamp, candidate.candidate_id).run();
    return { success: true, status: 'MANDATE_REVOKED', candidateId: candidate.candidate_id };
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
        SELECT a.application_id, a.application_ref, a.approval_status, a.status, a.submitted_at, a.provider_reference, a.outcome, v.title, v.company_name, v.location
        FROM employment_applications a JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
        WHERE a.candidate_id = ? ORDER BY a.created_at DESC LIMIT 30
      `).bind(candidate.candidate_id).all(),
      this.db.prepare(`
        SELECT o.status, o.sent_at, o.response_summary, e.company_name
        FROM employment_outreach o JOIN employment_employers e ON e.employer_id = o.employer_id
        WHERE o.candidate_id = ? ORDER BY o.created_at DESC LIMIT 30
      `).bind(candidate.candidate_id).all()
    ]);
    return { success: true, applications: applications.results || [], outreach: outreach.results || [] };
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
    const result = await this.db.prepare(`
      SELECT * FROM employment_vacancies
      WHERE status = 'ACTIVE' AND source_verified = 1
        AND (
          employer_id IS NULL
          OR employer_id IN (SELECT employer_id FROM employment_employers WHERE verified_at IS NOT NULL AND active = 1)
          OR source_name LIKE 'Lever public job board — %'
        )
        AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY posted_at DESC
      LIMIT 250
    `).bind(now()).all();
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
    const locationText = normalise(String(profile.locationAndTransport || '').split(';')[0]);
    const locationTerms = words(locationText);
    const ranked = (result.results || []).map((vacancy) => {
      const titleText = normalise(vacancy.title);
      const descriptionText = normalise(vacancy.description || '');
      const roleText = `${titleText} ${descriptionText}`;
      const locationValue = normalise(vacancy.location);
      // Prefer exact token/phrase boundaries: "car" must not match "career",
      // and generic words such as "work" must not inflate a candidate's score.
      const locationMatch = !locationText || containsTerm(locationValue, locationText) ||
        locationTerms.some((term) => containsTerm(locationValue, term));
      const directPhraseMatch = [...rolePhrases].some((phrase) => phrase.length > 3 &&
        (containsTerm(titleText, phrase) || (phrase === targetRole && containsTerm(descriptionText, phrase))));
      const directTermMatches = roleTerms.filter((term) => containsTerm(roleText, term)).length;
      const synonymMatches = [...rolePhrases].filter((phrase) => phrase !== targetRole &&
        phrase.length > 3 && containsTerm(titleText, phrase)).length;
      const skillMatches = skillTerms.filter((term) => containsTerm(roleText, term)).length;
      const roleScore = (directPhraseMatch ? 5 : 0) + directTermMatches * 2 +
        synonymMatches * 3 + Math.min(skillMatches, 4);
      return { vacancy, roleScore, locationMatch, directPhraseMatch, skillMatches };
    }).filter((item) => item.roleScore > 0 && item.locationMatch)
      .sort((a, b) => b.roleScore - a.roleScore || Number(b.vacancy.posted_at || 0) - Number(a.vacancy.posted_at || 0))
      .slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));
    return {
      success: true,
      vacancies: ranked.map((item) => ({
        ...item.vacancy,
        keywordOverlapScore: item.roleScore,
        keywordMatchEvidence: { rolePhrase: item.directPhraseMatch, relevantSkillTerms: item.skillMatches },
        matchDisclaimer: 'Keyword overlap only. This is not a recommendation or a job-suitability assessment.'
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
    if (!candidate.application_mandate) return { success: false, status: 'CONSENT_REQUIRED', queued: 0, vacancies: [] };
    const matches = await this.findMatchingVacancies(profile, { limit: 20 });
    let queued = 0;
    for (const vacancy of matches.vacancies || []) {
      const result = await this.db.prepare(`
        INSERT INTO employment_applications
          (application_id, application_ref, candidate_id, vacancy_id, status, approval_status,
           approval_expires_at, created_at, updated_at)
        SELECT ?, ?, candidate_id, ?, 'AWAITING_APPROVAL', 'PENDING', ?, ?, ?
        FROM employment_candidates
        WHERE candidate_id = ? AND application_mandate = 1
        ON CONFLICT(candidate_id, vacancy_id) DO UPDATE SET
          application_ref=excluded.application_ref,
          status='AWAITING_APPROVAL', approval_status='PENDING', approved_at=NULL,
          approval_expires_at=excluded.approval_expires_at,
          approved_submission_json=NULL, approved_submission_hash=NULL,
          approval_preview_json=NULL, approval_preview_hash=NULL,
          updated_at=excluded.updated_at
        WHERE employment_applications.status IN ('CANCELLED', 'DECLINED')
      `).bind(id('application'), `MR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`, vacancy.vacancy_id, now() + 24 * 60 * 60 * 1000, now(), now(), candidateId).run();
      queued += Number(result.meta?.changes || 0);
    }
    return { success: true, status: queued ? 'QUEUED' : 'NO_MATCHING_VACANCIES', queued, vacancies: matches.vacancies || [] };
  }

  async getPendingApplications(phone, { limit = 10 } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', applications: [] };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const result = await this.db.prepare(`
      SELECT a.application_id, a.application_ref, a.status, a.approval_expires_at,
             c.candidate_id, c.full_name, c.phone_number, c.profile_json,
             v.vacancy_id, v.employer_id, v.status AS vacancy_status, v.source_verified, v.expires_at,
             v.title, v.company_name, v.location, v.description, v.salary_min_cents, v.salary_max_cents,
             v.application_url, v.application_method, v.source_name, v.source_reference, v.posted_at, v.raw_json
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE c.phone_number = ? AND a.status = 'AWAITING_APPROVAL'
        AND a.approval_status = 'PENDING' AND a.approval_expires_at > ?
        AND v.status = 'ACTIVE' AND v.source_verified = 1
        AND (v.expires_at IS NULL OR v.expires_at > ?)
      ORDER BY a.created_at DESC LIMIT ?
    `).bind(phoneNumber, now(), now(), Math.max(1, Math.min(20, Number(limit) || 10))).all();
    const applications = [];
    let previewUnavailable = 0;
    const previewUnavailableStatuses = [];
    for (const row of result.results || []) {
      const prepared = await buildApprovedSubmissionSnapshot(row, phoneNumber, this.applicationAdapter);
      if (!prepared.success) { previewUnavailable++; previewUnavailableStatuses.push(prepared.status || 'PREVIEW_UNAVAILABLE'); continue; }
      const previewJson = JSON.stringify(prepared.snapshot);
      const previewHash = await hashApprovalPayload(prepared.snapshot);
      const previewAt = now();
      const saved = await this.db.prepare(`
        UPDATE employment_applications
        SET approval_preview_json=?, approval_preview_hash=?, updated_at=?
        WHERE application_id=? AND status='AWAITING_APPROVAL' AND approval_status='PENDING'
          AND approval_expires_at > ?
          AND EXISTS (
            SELECT 1 FROM employment_candidates c
            WHERE c.candidate_id=employment_applications.candidate_id
              AND c.phone_number=? AND c.application_mandate=1
              AND c.full_name=? AND c.profile_json=?
          )
          AND EXISTS (
            SELECT 1 FROM employment_vacancies v
            WHERE v.vacancy_id=employment_applications.vacancy_id
              AND v.status='ACTIVE' AND v.source_verified=1
              AND (v.expires_at IS NULL OR v.expires_at > ?)
              AND v.title=? AND v.company_name=?
              AND COALESCE(v.employer_id, '') = COALESCE(?, '')
              AND COALESCE(v.salary_min_cents, 0) = COALESCE(?, 0)
              AND COALESCE(v.salary_max_cents, 0) = COALESCE(?, 0)
              AND v.source_name=?
              AND COALESCE(v.expires_at, 0) = COALESCE(?, 0)
              AND COALESCE(v.application_url, '') = COALESCE(?, '')
              AND COALESCE(v.raw_json, '{}') = COALESCE(?, '{}')
              AND COALESCE(v.description, '') = COALESCE(?, '')
              AND COALESCE(v.location, '') = COALESCE(?, '')
              AND COALESCE(v.application_method, '') = COALESCE(?, '')
              AND COALESCE(v.source_reference, '') = COALESCE(?, '')
              AND COALESCE(v.posted_at, 0) = COALESCE(?, 0)
          )
      `).bind(
        previewJson, previewHash, previewAt, row.application_id, previewAt,
        phoneNumber, row.full_name, row.profile_json, previewAt,
        row.title, row.company_name, row.employer_id || null,
        row.salary_min_cents || 0, row.salary_max_cents || 0, row.source_name,
        row.expires_at || 0, row.application_url || null, row.raw_json || '{}',
        row.description || '', row.location || '', row.application_method || '',
        row.source_reference || '', row.posted_at || 0
      ).run();
      if (Number(saved.meta?.changes || 0) !== 1) continue;
      applications.push({
        ...row,
        full_name: prepared.snapshot.candidate.fullName,
        phone_number: prepared.snapshot.candidate.phone,
        profile_json: JSON.stringify(prepared.snapshot.candidate.profile),
        approval_preview_hash: previewHash
      });
    }
    return { success: true, applications, previewUnavailable, previewUnavailableStatuses };
  }

  async approveApplication(phone, applicationRef) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const ref = String(applicationRef || '').trim().toUpperCase();
    const row = await this.db.prepare(`
      SELECT a.application_id, a.status, a.application_ref, a.approval_expires_at,
             a.approval_preview_json, a.approval_preview_hash, c.candidate_id,
             c.full_name, c.phone_number, c.profile_json,
             v.vacancy_id, v.employer_id, v.status AS vacancy_status, v.source_verified, v.expires_at,
             v.title, v.company_name, v.location, v.description, v.salary_min_cents, v.salary_max_cents,
             v.application_url, v.application_method, v.source_name, v.source_reference, v.posted_at, v.raw_json
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE c.phone_number = ? AND a.application_ref = ?
    `).bind(phoneNumber, ref).first();
    if (!row) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    if (row.status !== 'AWAITING_APPROVAL') return { success: false, status: 'NOT_AWAITING_APPROVAL' };
    if (row.vacancy_status !== 'ACTIVE' || Number(row.source_verified) !== 1 ||
        (row.expires_at != null && Number(row.expires_at) <= now())) {
      await this.db.prepare(`UPDATE employment_applications SET status='EXPIRED', approval_status='EXPIRED', updated_at=? WHERE application_id=?`)
        .bind(now(), row.application_id).run();
      await this.recordApplicationEvent(row.application_id, 'EXPIRED', 'Vacancy was no longer current and verified at approval time.', ref);
      return { success: false, status: 'VACANCY_STALE' };
    }
    const approvedAt = now();
    const approvalExpiresAt = Number(row.approval_expires_at || 0);
    if (!approvalExpiresAt || approvalExpiresAt <= approvedAt) {
      await this.db.prepare(`UPDATE employment_applications SET status='EXPIRED', approval_status='EXPIRED', updated_at=? WHERE application_id=? AND status='AWAITING_APPROVAL' AND approval_status='PENDING' AND (approval_expires_at IS NULL OR approval_expires_at <= ?)`)
        .bind(approvedAt, row.application_id, approvedAt).run();
      await this.recordApplicationEvent(row.application_id, 'EXPIRED', 'Candidate approval window expired before the application was approved.', ref);
      return { success: false, status: 'APPROVAL_EXPIRED' };
    }
    const previewSnapshot = parseJson(row.approval_preview_json, null);
    const previewHash = String(row.approval_preview_hash || '');
    if (!previewSnapshot || !/^[a-f0-9]{64}$/i.test(previewHash) ||
        await hashApprovalPayload(previewSnapshot) !== previewHash) {
      return { success: false, status: 'APPROVAL_PREVIEW_REQUIRED' };
    }
    const currentSnapshot = await buildApprovedSubmissionSnapshot(row, phoneNumber, this.applicationAdapter);
    if (!currentSnapshot.success ||
        await hashApprovalPayload(currentSnapshot.snapshot) !== previewHash) {
      return { success: false, status: 'APPROVAL_PREVIEW_STALE' };
    }
    const approvedSubmission = previewSnapshot;
    const approvedSubmissionJson = JSON.stringify(approvedSubmission);
    const approvedSubmissionHash = previewHash;
    const approvalId = `employment:${row.application_id}:${approvalExpiresAt}`;
    const approvalPayloadHash = await hashApprovalPayload({
      applicationId: row.application_id, applicationRef: ref, candidateId: row.candidate_id,
      approvedSubmissionHash
    });
    const reserved = await reserveActionApproval(this.db, {
      userId: phoneNumber, approvalId, domain: 'EMPLOYMENT_APPLICATION',
      action: 'SUBMIT_JOB_APPLICATION', resourceId: row.application_id,
      payloadHash: approvalPayloadHash, expiresAt: approvalExpiresAt, now: approvedAt
    });
    if (!reserved) return { success: false, status: 'ANOTHER_ACTION_APPROVAL_PENDING' };
    if (typeof this.db.batch !== 'function') {
      await releaseActionApproval(this.db, {
        userId: phoneNumber, approvalId, domain: 'EMPLOYMENT_APPLICATION',
        action: 'SUBMIT_JOB_APPLICATION', resourceId: row.application_id,
        payloadHash: approvalPayloadHash
      });
      return { success: false, status: 'ATOMIC_APPROVAL_STORAGE_UNAVAILABLE' };
    }
    const action = 'SUBMIT_JOB_APPLICATION';
    const approvalUpdate = this.db.prepare(`
      UPDATE employment_applications
      SET status='QUEUED', approval_status='APPROVED', approved_at=?,
          approved_submission_json=?, approved_submission_hash=?, updated_at=?
      WHERE application_id=? AND application_ref=? AND candidate_id=?
        AND status='AWAITING_APPROVAL' AND approval_status='PENDING' AND approval_expires_at > ?
        AND approval_preview_hash=?
        AND EXISTS (
          SELECT 1 FROM employment_candidates c
          WHERE c.candidate_id=employment_applications.candidate_id
            AND c.phone_number=? AND c.application_mandate=1
            AND c.full_name=? AND c.profile_json=?
        )
        AND EXISTS (
          SELECT 1 FROM employment_vacancies v
          WHERE v.vacancy_id=employment_applications.vacancy_id
            AND v.status='ACTIVE' AND v.source_verified=1
            AND (v.expires_at IS NULL OR v.expires_at > ?)
            AND v.title=? AND v.company_name=?
            AND COALESCE(v.employer_id, '') = COALESCE(?, '')
            AND COALESCE(v.salary_min_cents, 0) = COALESCE(?, 0)
            AND COALESCE(v.salary_max_cents, 0) = COALESCE(?, 0)
            AND v.source_name=?
            AND COALESCE(v.expires_at, 0) = COALESCE(?, 0)
            AND COALESCE(v.application_url, '') = COALESCE(?, '')
            AND COALESCE(v.raw_json, '{}') = COALESCE(?, '{}')
            AND COALESCE(v.description, '') = COALESCE(?, '')
            AND COALESCE(v.location, '') = COALESCE(?, '')
            AND COALESCE(v.application_method, '') = COALESCE(?, '')
            AND COALESCE(v.source_reference, '') = COALESCE(?, '')
            AND COALESCE(v.posted_at, 0) = COALESCE(?, 0)
        )
        AND EXISTS (
          SELECT 1 FROM mrai_action_approval_locks l
          WHERE l.user_id=? AND l.approval_id=? AND l.domain='EMPLOYMENT_APPLICATION'
            AND l.action=? AND l.resource_id=? AND l.payload_hash=? AND l.expires_at > ?
        )
    `).bind(
      approvedAt, approvedSubmissionJson, approvedSubmissionHash, approvedAt,
      row.application_id, ref, row.candidate_id,
      approvedAt, previewHash, phoneNumber, row.full_name, row.profile_json, approvedAt,
      row.title, row.company_name, row.employer_id || null, row.salary_min_cents || 0,
      row.salary_max_cents || 0, row.source_name, row.expires_at || 0,
      row.application_url || null, row.raw_json || '{}',
      row.description || '', row.location || '', row.application_method || '',
      row.source_reference || '', row.posted_at || 0,
      phoneNumber, approvalId, action, row.application_id, approvalPayloadHash, approvedAt
    );
    const consumeTombstone = this.db.prepare(`
      INSERT INTO mrai_action_approval_tombstones
        (approval_id, user_id, domain, action, resource_id, payload_hash,
         expires_at, terminal_state, terminal_at)
      SELECT l.approval_id, l.user_id, l.domain, l.action, l.resource_id,
        l.payload_hash, l.expires_at, 'CONSUMED', ?
      FROM mrai_action_approval_locks l
      WHERE l.user_id=? AND l.approval_id=? AND l.domain='EMPLOYMENT_APPLICATION'
        AND l.action=? AND l.resource_id=? AND l.payload_hash=? AND l.expires_at > ?
        AND EXISTS (
          SELECT 1 FROM employment_applications
          WHERE application_id=? AND candidate_id=?
            AND status='QUEUED' AND approval_status='APPROVED' AND approved_at=?
        )
      ON CONFLICT(approval_id) DO NOTHING
    `).bind(
      approvedAt, phoneNumber, approvalId, action, row.application_id,
      approvalPayloadHash, approvedAt, row.application_id, row.candidate_id, approvedAt
    );
    const consumeExactApproval = this.db.prepare(`
      DELETE FROM mrai_action_approval_locks
      WHERE user_id=? AND approval_id=? AND domain='EMPLOYMENT_APPLICATION'
        AND action=? AND resource_id=? AND payload_hash=? AND expires_at > ?
        AND EXISTS (
          SELECT 1 FROM mrai_action_approval_tombstones t
          WHERE t.approval_id=? AND t.user_id=? AND t.domain='EMPLOYMENT_APPLICATION'
            AND t.action=? AND t.resource_id=? AND t.payload_hash=?
            AND t.terminal_state='CONSUMED' AND t.terminal_at=?
        )
    `).bind(
      phoneNumber, approvalId, action, row.application_id, approvalPayloadHash, approvedAt,
      approvalId, phoneNumber, action, row.application_id, approvalPayloadHash, approvedAt
    );
    const releaseTombstone = this.db.prepare(`
      INSERT INTO mrai_action_approval_tombstones
        (approval_id, user_id, domain, action, resource_id, payload_hash,
         expires_at, terminal_state, terminal_at)
      SELECT l.approval_id, l.user_id, l.domain, l.action, l.resource_id,
        l.payload_hash, l.expires_at, 'RELEASED', ?
      FROM mrai_action_approval_locks l
      WHERE l.user_id=? AND l.approval_id=? AND l.domain='EMPLOYMENT_APPLICATION'
        AND l.action=? AND l.resource_id=? AND l.payload_hash=?
        AND EXISTS (
          SELECT 1 FROM employment_applications
          WHERE application_id=?
            AND NOT (status='QUEUED' AND approval_status='APPROVED')
        )
      ON CONFLICT(approval_id) DO NOTHING
    `).bind(
      approvedAt, phoneNumber, approvalId, action, row.application_id,
      approvalPayloadHash, row.application_id
    );
    const releaseIfNotApproved = this.db.prepare(`
      DELETE FROM mrai_action_approval_locks
      WHERE user_id=? AND approval_id=? AND domain='EMPLOYMENT_APPLICATION'
        AND action=? AND resource_id=? AND payload_hash=?
        AND EXISTS (
          SELECT 1 FROM mrai_action_approval_tombstones t
          WHERE t.approval_id=? AND t.user_id=? AND t.domain='EMPLOYMENT_APPLICATION'
            AND t.action=? AND t.resource_id=? AND t.payload_hash=?
            AND t.terminal_state='RELEASED' AND t.terminal_at=?
        )
    `).bind(
      phoneNumber, approvalId, action, row.application_id, approvalPayloadHash,
      approvalId, phoneNumber, action, row.application_id, approvalPayloadHash, approvedAt
    );
    const auditEventId = id('application_event');
    const auditEvent = this.db.prepare(`
      INSERT INTO employment_application_events
        (event_id, application_id, event_type, event_detail, evidence_reference, occurred_at)
      SELECT ?, ?, 'APPROVED_BY_CANDIDATE', ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM employment_applications
        WHERE application_id=? AND candidate_id=?
          AND status='QUEUED' AND approval_status='APPROVED' AND approved_at=?
      )
    `).bind(
      auditEventId, row.application_id,
      'Candidate explicitly approved this individual application in WhatsApp.',
      ref, approvedAt, row.application_id, row.candidate_id, approvedAt
    );
    const approvalResults = await this.db.batch([
      approvalUpdate, consumeTombstone, consumeExactApproval,
      releaseTombstone, releaseIfNotApproved, auditEvent
    ]);
    if (Number(approvalResults?.[0]?.meta?.changes || 0) !== 1 ||
        Number(approvalResults?.[1]?.meta?.changes || 0) !== 1 ||
        Number(approvalResults?.[2]?.meta?.changes || 0) !== 1 ||
        Number(approvalResults?.[5]?.meta?.changes || 0) !== 1) {
      return { success: false, status: 'NOT_AWAITING_APPROVAL' };
    }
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
      SELECT a.application_id, a.status, v.title, v.company_name
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE c.phone_number = ? AND a.application_ref = ?
    `).bind(phoneNumber, ref).first();
    if (!row) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    if (!['QUEUED', 'AWAITING_APPROVAL'].includes(row.status)) {
      return { success: false, status: 'NOT_REPORTABLE', currentStatus: row.status };
    }
    const timestamp = now();
    await this.db.prepare(`
      UPDATE employment_applications SET status='CANDIDATE_REPORTED_SUBMITTED',
        submission_channel='CANDIDATE_EXTERNAL', submitted_at=?, updated_at=?
      WHERE application_id=?
    `).bind(timestamp, timestamp, row.application_id).run();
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
    await this.db.prepare(`
      UPDATE employment_applications SET status='DECLINED', approval_status='DECLINED', updated_at=?
      WHERE application_id=?
    `).bind(now(), row.application_id).run();
    await this.recordApplicationEvent(row.application_id, 'DECLINED_BY_CANDIDATE', 'Candidate declined this individual application.', ref);
    return { success: true, status: 'DECLINED', applicationRef: ref };
  }

  async startCandidateCampaign({ phone, name, profile = {} } = {}) {
    const saved = await this.upsertCandidate({ phone, name, profile });
    if (!saved.success) return saved;
    if (!saved.authorised) return { success: true, candidateId: saved.candidate.candidate_id, authorised: false, outreach: { queued: 0 }, applications: { queued: 0 } };
    // A standing mandate allows mrAI to prepare matches only. It never authorises
    // sending a CV or submitting an application without a separate YES per vacancy.
    const applications = await this.queueMatchingApplications(saved.candidate.candidate_id, profile);
    const outreach = { success: true, status: 'DISABLED_PENDING_PER_TARGET_APPROVAL', queued: 0 };
    return { success: true, candidateId: saved.candidate.candidate_id, authorised: true, outreach, applications };
  }

  async recordApplicationEvent(applicationId, eventType, detail = '', evidenceReference = null) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const application = await this.db.prepare('SELECT application_id FROM employment_applications WHERE application_id = ?').bind(applicationId).first();
    if (!application) return { success: false, status: 'APPLICATION_NOT_FOUND' };
    const timestamp = now();
    await this.db.prepare(`
      INSERT INTO employment_application_events (event_id, application_id, event_type, event_detail, evidence_reference, occurred_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).bind(id('application_event'), applicationId, String(eventType), String(detail).slice(0, 2000), evidenceReference, timestamp).run();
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
      SELECT application_id, updated_at
      FROM employment_applications
      WHERE status='SUBMITTING' AND updated_at<?
      ORDER BY updated_at ASC LIMIT ?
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
      SELECT a.application_id, a.approved_submission_json, a.approved_submission_hash,
             c.candidate_id, c.full_name, c.phone_number, c.profile_json,
             v.*, e.contact_phone AS employer_contact_phone
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      LEFT JOIN employment_employers e ON e.employer_id = v.employer_id
      WHERE a.status = 'QUEUED' AND a.approval_status = 'APPROVED'
        AND c.application_mandate = 1 AND v.status = 'ACTIVE'
        AND v.source_verified = 1 AND (v.expires_at IS NULL OR v.expires_at > ?)
        AND (? IS NULL OR a.application_id = ?)
      ORDER BY a.created_at ASC LIMIT ?
    `).bind(now(), applicationId, applicationId, limit).all();
    for (const row of applicationRows.results || []) {
      if (!this.applicationAdapter?.submitApplication) { result.waitingForApplicationIntegration++; continue; }

      const approvedSubmission = parseJson(row.approved_submission_json, null);
      const verifiedSnapshot = approvedSubmission &&
        approvedSubmission.candidate && approvedSubmission.vacancy &&
        typeof approvedSubmission.candidate.profile === 'object' &&
        await hashApprovalPayload(approvedSubmission) === row.approved_submission_hash;
      const selectedVacancy = {
        vacancy_id: row.vacancy_id,
        employer_id: row.employer_id,
        title: row.title,
        company_name: row.company_name,
        location: row.location,
        description: row.description,
        salary_min_cents: row.salary_min_cents,
        salary_max_cents: row.salary_max_cents,
        application_url: row.application_url,
        application_method: row.application_method,
        source_name: row.source_name,
        source_reference: row.source_reference,
        source_verified: row.source_verified,
        posted_at: row.posted_at,
        expires_at: row.expires_at,
        status: row.status,
        raw_json: row.raw_json || '{}'
      };
      const vacancyStillMatchesApproval = verifiedSnapshot &&
        await hashApprovalPayload(selectedVacancy) === await hashApprovalPayload(approvedSubmission.vacancy);
      if (!verifiedSnapshot || !vacancyStillMatchesApproval) {
        await this.db.prepare("UPDATE employment_applications SET status='SUBMISSION_FAILED', updated_at=? WHERE application_id=? AND status='QUEUED' AND approval_status='APPROVED'")
          .bind(now(), row.application_id).run();
        await this.recordApplicationEvent(
          row.application_id,
          'APPROVED_SNAPSHOT_INVALID',
          'The approved application snapshot is missing, changed, or no longer matches the current verified vacancy. No external application was sent; fresh candidate approval is required.',
          null
        );
        result.applicationsFailed = (result.applicationsFailed || 0) + 1;
        result.lastApplicationStatus = 'APPROVED_SNAPSHOT_INVALID';
        continue;
      }

      // Atomically claim the approved application before any external request.
      // Concurrent scheduled/manual dispatchers cannot submit the same row twice.
      const claimedAt = now();
      const claim = await this.db.prepare(`
        UPDATE employment_applications
        SET status='SUBMITTING', updated_at=?
        WHERE application_id=? AND status='QUEUED' AND approval_status='APPROVED'
          AND EXISTS (
            SELECT 1 FROM employment_candidates
            WHERE candidate_id=employment_applications.candidate_id AND application_mandate=1
          )
          AND EXISTS (
            SELECT 1 FROM employment_vacancies v
            WHERE v.vacancy_id=employment_applications.vacancy_id
              AND v.status='ACTIVE' AND v.source_verified=1
              AND (v.expires_at IS NULL OR v.expires_at > ?)
              AND v.title=? AND v.company_name=?
              AND COALESCE(v.employer_id, '') = COALESCE(?, '')
              AND COALESCE(v.salary_min_cents, 0) = COALESCE(?, 0)
              AND COALESCE(v.salary_max_cents, 0) = COALESCE(?, 0)
              AND v.source_name=?
              AND COALESCE(v.expires_at, 0) = COALESCE(?, 0)
              AND COALESCE(v.application_url, '') = COALESCE(?, '')
              AND COALESCE(v.raw_json, '{}') = COALESCE(?, '{}')
              AND COALESCE(v.description, '') = COALESCE(?, '')
              AND COALESCE(v.location, '') = COALESCE(?, '')
              AND COALESCE(v.application_method, '') = COALESCE(?, '')
              AND COALESCE(v.source_reference, '') = COALESCE(?, '')
              AND COALESCE(v.posted_at, 0) = COALESCE(?, 0)
          )
      `).bind(
        claimedAt, row.application_id, claimedAt,
        row.title, row.company_name, row.employer_id || null,
        row.salary_min_cents || 0, row.salary_max_cents || 0, row.source_name,
        row.expires_at || 0, row.application_url || null, row.raw_json || '{}',
        row.description || '', row.location || '', row.application_method || '',
        row.source_reference || '', row.posted_at || 0
      ).run();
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
        } else {
          const refreshedApprovalAt = now();
          const refreshedApproval = await this.db.prepare(`
            UPDATE employment_applications
            SET status='AWAITING_APPROVAL', approval_status='PENDING',
                approval_expires_at=?, approved_at=NULL,
                approved_submission_json=NULL, approved_submission_hash=NULL,
                approval_preview_json=NULL, approval_preview_hash=NULL,
                updated_at=?
            WHERE application_id=? AND status='QUEUED' AND approval_status='APPROVED'
              AND EXISTS (
                SELECT 1 FROM employment_vacancies v
                WHERE v.vacancy_id=employment_applications.vacancy_id
                  AND v.status='ACTIVE' AND v.source_verified=1
                  AND (v.expires_at IS NULL OR v.expires_at > ?)
                  AND NOT (
                    v.title=? AND v.company_name=?
                    AND COALESCE(v.employer_id, '') = COALESCE(?, '')
                    AND COALESCE(v.salary_min_cents, 0) = COALESCE(?, 0)
                    AND COALESCE(v.salary_max_cents, 0) = COALESCE(?, 0)
                    AND v.source_name=?
                    AND COALESCE(v.expires_at, 0) = COALESCE(?, 0)
                    AND COALESCE(v.application_url, '') = COALESCE(?, '')
                    AND COALESCE(v.raw_json, '{}') = COALESCE(?, '{}')
                    AND COALESCE(v.description, '') = COALESCE(?, '')
                    AND COALESCE(v.location, '') = COALESCE(?, '')
                    AND COALESCE(v.application_method, '') = COALESCE(?, '')
                    AND COALESCE(v.source_reference, '') = COALESCE(?, '')
                    AND COALESCE(v.posted_at, 0) = COALESCE(?, 0)
                  )
              )
          `).bind(
            refreshedApprovalAt + 24 * 60 * 60 * 1000, refreshedApprovalAt,
            row.application_id, refreshedApprovalAt,
            row.title, row.company_name, row.employer_id || null,
            row.salary_min_cents || 0, row.salary_max_cents || 0, row.source_name,
            row.expires_at || 0, row.application_url || null, row.raw_json || '{}',
            row.description || '', row.location || '', row.application_method || '',
            row.source_reference || '', row.posted_at || 0
          ).run();
          if (Number(refreshedApproval.meta?.changes || 0) === 1) {
            await this.recordApplicationEvent(
              row.application_id,
              'APPROVAL_PREVIEW_REFRESH_REQUIRED',
              'Verified vacancy details changed after candidate approval. The old approval was not used; a fresh preview and approval are required.',
              null
            );
            result.applicationsAwaitingFreshApproval = (result.applicationsAwaitingFreshApproval || 0) + 1;
          }
        }
        continue;
      }

      let submitted = null;
      let thrownError = false;
      try {
        submitted = await this.applicationAdapter.submitApplication({
          vacancy: approvedSubmission.vacancy,
          candidate: approvedSubmission.candidate
        });
      } catch (_) {
        // A thrown network/runtime error may occur after the provider accepted
        // the request. Treat it as unknown, never as safe-to-retry.
        thrownError = true;
        submitted = { uncertain: true, status: 'APPLICATION_ADAPTER_OUTCOME_UNKNOWN' };
      }
      if (submitted?.success === true && submitted.submitted === true && submitted.reference) {
        const confirmedAt = now();
        await this.db.prepare(`
          UPDATE employment_applications
          SET status='SUBMITTED', submission_channel=?, provider_reference=?,
              submitted_at=?, updated_at=?
          WHERE application_id=? AND status='SUBMITTING'
        `).bind(submitted.channel || null, submitted.reference, confirmedAt, confirmedAt, row.application_id).run();
        await this.recordApplicationEvent(row.application_id, 'SUBMITTED', 'Provider confirmed application submission.', submitted.reference);
        await this.reflectApplicationOutcome(row, 'VERIFIED_COMPLETION', { providerReference: submitted.reference, verified: true, status: 'SUBMITTED' });
        if (notifyCandidate) {
          const timestamp = now();
          await this.db.prepare(`
            INSERT INTO employment_candidate_notifications
              (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
            VALUES (?, ?, ?, 'APPLICATION_SUBMITTED', ?, 'QUEUED', ?, ?)
          `).bind(
            id('candidate_notification'), row.application_id, row.candidate_id,
            `✅ Your application for ${row.title} at ${row.company_name} was received by the recruitment system. Reference: ${submitted.reference}. This is not a job offer.`,
            timestamp, timestamp
          ).run();
        }
        result.applicationsSubmitted++;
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
        await this.reflectApplicationOutcome(row, 'OUTCOME_UNCERTAIN', { status: submitted?.status || 'SUBMISSION_UNCERTAIN' });
        result.submissionUncertain = (result.submissionUncertain || 0) + 1;
      } else {
        const failureStatus = submitted?.status || 'APPLICATION_SUBMISSION_FAILED';
        if (submitted?.status === 'LEVER_FORM_CHANGED_AFTER_APPROVAL') {
          const refreshedAt = now();
          const refreshed = await this.db.prepare(`
            UPDATE employment_applications
            SET status='AWAITING_APPROVAL', approval_status='PENDING',
                approval_expires_at=?, approved_at=NULL,
                approved_submission_json=NULL, approved_submission_hash=NULL,
                approval_preview_json=NULL, approval_preview_hash=NULL,
                updated_at=?
            WHERE application_id=? AND status='SUBMITTING' AND approval_status='APPROVED'
              AND EXISTS (
                SELECT 1 FROM employment_candidates c
                WHERE c.candidate_id=employment_applications.candidate_id
                  AND c.application_mandate=1 AND c.phone_number=?
              )
              AND EXISTS (
                SELECT 1 FROM employment_vacancies v
                WHERE v.vacancy_id=employment_applications.vacancy_id
                  AND v.status='ACTIVE' AND v.source_verified=1
                  AND (v.expires_at IS NULL OR v.expires_at > ?)
              )
          `).bind(
            refreshedAt + 24 * 60 * 60 * 1000, refreshedAt,
            row.application_id, row.phone_number, refreshedAt
          ).run();
          if (Number(refreshed.meta?.changes || 0) === 1) {
            await this.recordApplicationEvent(
              row.application_id,
              'LEVER_FORM_CHANGED_REAPPROVAL_REQUIRED',
              'The employer changed the application form after candidate approval. No application was submitted; the candidate must review the new form and approve again.',
              null
            );
            result.applicationsAwaitingFreshApproval = (result.applicationsAwaitingFreshApproval || 0) + 1;
          } else {
            await this.db.prepare("UPDATE employment_applications SET status='SUBMISSION_FAILED', updated_at=? WHERE application_id=? AND status='SUBMITTING'")
              .bind(refreshedAt, row.application_id).run();
          }
          result.lastApplicationStatus = submitted.status;
        } else if (submitted?.status === 'LEVER_REQUIRED_ANSWERS_MISSING' &&
            Array.isArray(submitted?.missingFields) && submitted.missingFields.length) {
          // Pause outside the dispatch queue until the candidate supplies the
          // missing answers. Re-queueing here would repeatedly call the ATS
          // every cron cycle without any new candidate input.
          const paused = await this.db.prepare("UPDATE employment_applications SET status='AWAITING_CANDIDATE_ANSWERS', updated_at=? WHERE application_id=? AND status='SUBMITTING' AND approval_status='APPROVED'")
            .bind(now(), row.application_id).run();
          await this.recordApplicationEvent(
            row.application_id,
            'AWAITING_CANDIDATE_ANSWERS',
            'Employer form requires additional candidate answers. Existing candidate approval remains recorded; no application was submitted.',
            null
          );
          if (notifyCandidate && Number(paused.meta?.changes || 0) === 1) {
            const firstQuestion = submitted.missingFields[0];
            const label = firstQuestion?.label || firstQuestion?.text || firstQuestion?.fieldName || 'an additional employer question';
            const timestamp = now();
            await this.db.prepare(`
              INSERT INTO employment_candidate_notifications
                (notification_id, application_id, candidate_id, notification_type, message_text, status, created_at, updated_at)
              VALUES (?, ?, ?, 'APPLICATION_ANSWERS_REQUIRED', ?, 'QUEUED', ?, ?)
            `).bind(
              id('candidate_notification'), row.application_id, row.candidate_id,
              `The employer needs additional answers for your approved application to ${row.title} at ${row.company_name}. No application has been submitted. Please reply in WhatsApp to answer: ${label}`,
              timestamp, timestamp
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
