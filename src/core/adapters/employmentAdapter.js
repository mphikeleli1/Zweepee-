/**
 * Core 2.0 employment capability adapter.
 *
 * Reuses the existing candidate-facing CV and vacancy logic. It intentionally
 * excludes employer recruitment, candidate unlocking, placement fees and
 * application submission. All methods here prepare/read; they do not publish,
 * share a CV, or lodge an application.
 */
import {
  generateProfessionalCv,
  analyseVacancyFit,
  buildApplicationPack
} from '../../employment/professionalCareer.js';
import { auditCvQuality } from '../../employment/cvBuilder.js';
import { createWhatsAppCandidateProfileResolver } from './whatsappCandidateIdentity.js';

const MAX_RESULTS = 25;
const clean = (value, max = 500) => typeof value === 'string'
  ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

function validProfile(profile) {
  return profile && typeof profile === 'object' && !Array.isArray(profile);
}

function normaliseVacancy(row) {
  return {
    vacancyId: clean(row.vacancy_id, 160),
    title: clean(row.title, 300),
    companyName: clean(row.company_name, 200),
    location: clean(row.location, 200),
    description: clean(row.description, 6000),
    requirements: clean(row.requirements, 3000),
    applicationUrl: clean(row.application_url, 1000),
    applicationMethod: clean(row.application_method, 200),
    sourceName: clean(row.source_name, 200),
    sourceReference: clean(row.source_reference, 1000),
    sourceVerified: row.source_verified === 1 || row.source_verified === true,
    postedAt: Number.isFinite(row.posted_at) ? row.posted_at : null,
    expiresAt: Number.isFinite(row.expires_at) ? row.expires_at : null
  };
}

function validateCandidateProfile(profile) {
  if (!validProfile(profile)) return { ok: false, code: 'CANDIDATE_PROFILE_REQUIRED' };
  const fullName = clean(profile.fullName || profile.name, 160);
  if (!fullName) return { ok: false, code: 'CANDIDATE_NAME_REQUIRED' };
  return { ok: true };
}

/**
 * Generate a candidate-owned master or vacancy-tailored CV draft.
 * Salary is excluded by the existing generator. Quality blockers are returned
 * for clarification; this function never approves or distributes the CV.
 */
export function prepareCandidateCv({ profile, vacancy = null, version = 'master' } = {}) {
  const valid = validateCandidateProfile(profile);
  if (!valid.ok) return valid;
  if (vacancy !== null && (!vacancy || typeof vacancy !== 'object' || Array.isArray(vacancy))) {
    return { ok: false, code: 'INVALID_VACANCY' };
  }
  const cv = generateProfessionalCv(profile, { vacancy, version });
  const quality = auditCvQuality({
    cvText: cv.text,
    jobProfile: profile,
    name: profile.fullName || profile.name,
    phone: profile.phone || ''
  });
  return {
    ok: true,
    outcome: 'CV_DRAFT_PREPARED',
    cv,
    quality,
    candidateApprovalRequired: true,
    shared: false,
    submitted: false
  };
}

/**
 * Search only active public vacancies already stored in the existing vacancy
 * table. All user values are bound parameters. Employer-side candidate search
 * and ranking are deliberately not exposed by this adapter.
 */
export async function searchCandidateVacancies({ db, profile, role, location = '', limit = 10 } = {}) {
  const valid = validateCandidateProfile(profile);
  if (!valid.ok) return valid;
  if (!db || typeof db.prepare !== 'function') return { ok: false, code: 'VACANCY_STORE_UNAVAILABLE' };
  const roleQuery = clean(role || (Array.isArray(profile.targetRoles) ? profile.targetRoles[0] : profile.targetRole), 120);
  if (!roleQuery) return { ok: false, code: 'TARGET_ROLE_REQUIRED' };
  const place = clean(location || profile.location || profile.locationAndTransport, 120);
  const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(MAX_RESULTS, limit)) : 10;
  const rolePattern = '%' + roleQuery.replace(/[\\%_]/g, '\\$&') + '%';
  const locationPattern = place ? '%' + place.replace(/[\\%_]/g, '\\$&') + '%' : null;
  let rows;
  try {
    const query = db.prepare(`
      SELECT vacancy_id, title, company_name, location, description,
        application_url, application_method, source_name, source_reference,
        source_verified, posted_at, expires_at
      FROM employment_vacancies
      WHERE status = 'ACTIVE'
        AND (expires_at IS NULL OR expires_at > ?)
        AND (lower(title) LIKE lower(?) ESCAPE '\\' OR lower(description) LIKE lower(?) ESCAPE '\\')
        AND (? IS NULL OR lower(location) LIKE lower(?) ESCAPE '\\')
      ORDER BY source_verified DESC, posted_at DESC
      LIMIT ?
    `).bind(Date.now(), rolePattern, rolePattern, locationPattern, locationPattern, boundedLimit);
    const result = await query.all();
    rows = Array.isArray(result?.results) ? result.results : [];
  } catch (_) {
    return { ok: false, code: 'VACANCY_SEARCH_FAILED' };
  }
  const vacancies = rows.map(normaliseVacancy).filter((item) => item.vacancyId && item.title && item.companyName);
  const matches = vacancies.map((vacancy) => ({
    vacancy,
    fit: analyseVacancyFit(profile, vacancy)
  }));
  matches.sort((a, b) => b.fit.score - a.fit.score);
  return {
    ok: true,
    outcome: 'CANDIDATE_VACANCIES_FOUND',
    matches,
    count: matches.length,
    disclaimer: 'Keyword overlap is a screening aid, not a hiring probability, qualification verification or job guarantee.'
  };
}

/**
 * Prepare (never submit) one application pack from a candidate-owned profile
 * and an exact vacancy record returned by searchCandidateVacancies.
 */
export function prepareCandidateApplication({ profile, vacancy } = {}) {
  const valid = validateCandidateProfile(profile);
  if (!valid.ok) return valid;
  if (!vacancy || typeof vacancy !== 'object' || Array.isArray(vacancy) ||
      !clean(vacancy.vacancyId || vacancy.vacancy_id) ||
      !clean(vacancy.title) || !clean(vacancy.companyName || vacancy.company_name)) {
    return { ok: false, code: 'VERIFIED_VACANCY_REQUIRED' };
  }
  const pack = buildApplicationPack(profile, vacancy, {
    candidateId: clean(profile.candidateId, 128),
    vacancyId: clean(vacancy.vacancyId || vacancy.vacancy_id, 160)
  });
  return {
    ok: true,
    outcome: 'APPLICATION_PACK_PREPARED',
    pack,
    candidateApprovalRequired: true,
    submitted: false,
    employerContacted: false
  };
}

export const EMPLOYMENT_PHASE_1_CAPABILITIES = Object.freeze([
  'candidate_profile',
  'cv_draft',
  'vacancy_search',
  'vacancy_matching',
  'application_pack_preparation'
]);


/**
 * Runtime adapter factory. The core supplies its own actor-to-candidate
 * identity resolver; this module never assumes a WhatsApp phone is a D1 ID.
 * Only candidate-owned preparation and public vacancy reads are exposed.
 */
export function createEmploymentCapabilityAdapter({ db, resolveCandidateProfile } = {}) {
  const resolveProfile = typeof resolveCandidateProfile === 'function'
    ? resolveCandidateProfile
    : createWhatsAppCandidateProfileResolver({ db });
  return Object.freeze({
    capabilityIds: Object.freeze(['employment.candidate', 'employment.cv']),
    async prepare({ actorId, intent, action, input = {} } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim()) {
        return { ok: false, code: 'ACTOR_ID_REQUIRED' };
      }
      let profile;
      try {
        profile = await resolveProfile(actorId);
      } catch (_) {
        return { ok: false, code: 'CANDIDATE_PROFILE_LOOKUP_FAILED' };
      }
      if (!profile) return { ok: false, code: 'CANDIDATE_PROFILE_NOT_FOUND' };

      if (intent === 'CV_REQUEST' && action === 'PREPARE_CV') {
        return prepareCandidateCv({ profile, version: input.version || 'master' });
      }
      if (intent === 'JOB_SEEKING' && action === 'SEARCH_VACANCIES') {
        return searchCandidateVacancies({
          db, profile, role: input.role, location: input.location, limit: input.limit
        });
      }
      if (intent === 'JOB_SEEKING' && action === 'PREPARE_APPLICATION_PACK') {
        const vacancyId = clean(input.vacancyId, 160);
        if (!vacancyId || !db?.prepare) return { ok: false, code: 'EXACT_VACANCY_ID_REQUIRED' };
        let row;
        try {
          row = await db.prepare(`
            SELECT vacancy_id, title, company_name, location, description,
              application_url, application_method, source_name, source_reference,
              source_verified, posted_at, expires_at, raw_json
            FROM employment_vacancies
            WHERE vacancy_id = ? AND status = 'ACTIVE'
              AND (expires_at IS NULL OR expires_at > ?)
            LIMIT 1
          `).bind(vacancyId, Date.now()).first();
        } catch (_) {
          return { ok: false, code: 'VACANCY_LOOKUP_FAILED' };
        }
        if (!row) return { ok: false, code: 'VACANCY_NOT_AVAILABLE' };
        const vacancy = normaliseVacancy(row);
        vacancy.raw_json = row.raw_json;
        return prepareCandidateApplication({ profile, vacancy });
      }
      // No employer-side candidate unlock, recruitment, fees or direct lodging.
      return { ok: false, code: 'EMPLOYMENT_ACTION_NOT_ALLOWED_IN_PHASE_1' };
    }
  });
}
