/**
 * Deterministic employment execution pipeline.
 *
 * Candidate onboarding is the source of truth. With the applicant's standing
 * mandate, this engine queues employer introductions and job applications,
 * then tracks provider-confirmed outcomes. It never reports a queued item as sent.
 */
const now = () => Date.now();
const id = (prefix) => `${prefix}_${now()}_${Math.random().toString(36).slice(2, 10)}`;
const parseJson = (value, fallback = {}) => {
  try { return JSON.parse(value); } catch (_) { return fallback; }
};
const normalise = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\\s+/g, ' ').trim();
const words = (value) => normalise(value).split(' ').filter((word) => word.length > 2);

export class EmploymentJourneyEngine {
  constructor(db, adapters = {}) {
    this.db = db;
    this.employerOutreachAdapter = adapters.employerOutreach || null;
    this.applicationAdapter = adapters.application || null;
  }

  async upsertCandidate({ phone, name, profile = {} } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', message: 'Employment database is not connected.' };
    const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
    const fullName = String(name || '').trim();
    const targetRole = String(profile.intent || '').trim();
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
    const authorised = profile.employerOutreachConsent === true && profile.applicationMandate === true;
    const timestamp = now();
    await this.db.prepare(`
      INSERT INTO employment_candidates (
        candidate_id, phone_number, full_name, target_role, location, profile_json,
        employer_outreach_consent, application_mandate, consent_version, consent_at,
        consent_revoked_at, status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'ACTIVE', ?, ?)
      ON CONFLICT(phone_number) DO UPDATE SET
        full_name=excluded.full_name, target_role=excluded.target_role,
        location=excluded.location, profile_json=excluded.profile_json,
        employer_outreach_consent=excluded.employer_outreach_consent,
        application_mandate=excluded.application_mandate,
        consent_version=excluded.consent_version,
        consent_at=CASE WHEN excluded.employer_outreach_consent=1 THEN excluded.consent_at ELSE employment_candidates.consent_at END,
        consent_revoked_at=CASE WHEN excluded.employer_outreach_consent=0 THEN excluded.updated_at ELSE NULL END,
        status='ACTIVE', updated_at=excluded.updated_at
    `).bind(
      candidateId, phoneNumber, fullName, targetRole, location, JSON.stringify(profile),
      authorised ? 1 : 0, authorised ? 1 : 0, profile.consentVersion || null,
      authorised ? (Number(profile.consentAt) || timestamp) : null, timestamp, timestamp
    ).run();
    const row = await this.db.prepare('SELECT * FROM employment_candidates WHERE phone_number = ?').bind(phoneNumber).first();
    return { success: true, candidate: row, authorised };
  }

  async findMatchingVacancies(profile = {}, { limit = 20 } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', vacancies: [] };
    const result = await this.db.prepare(`
      SELECT * FROM employment_vacancies
      WHERE status = 'ACTIVE' AND source_verified = 1
        AND (expires_at IS NULL OR expires_at > ?)
      ORDER BY COALESCE(posted_at, created_at) DESC
      LIMIT 250
    `).bind(now()).all();
    const roleTerms = words(profile.intent);
    const locationText = normalise(String(profile.locationAndTransport || '').split(';')[0]);
    const ranked = (result.results || []).map((vacancy) => {
      const roleText = normalise(`${vacancy.title} ${vacancy.description || ''}`);
      const locationMatch = !locationText || normalise(vacancy.location).includes(locationText) ||
        words(locationText).some((term) => normalise(vacancy.location).includes(term));
      const roleScore = roleTerms.filter((term) => roleText.includes(term)).length;
      return { vacancy, roleScore, locationMatch };
    }).filter((item) => item.roleScore > 0 && item.locationMatch)
      .sort((a, b) => b.roleScore - a.roleScore)
      .slice(0, Math.max(1, Math.min(50, Number(limit) || 20)));
    return { success: true, vacancies: ranked.map((item) => ({ ...item.vacancy, matchScore: item.roleScore })) };
  }

  async queueEmployerOutreach(candidateId) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP', queued: 0 };
    const candidate = await this.db.prepare('SELECT * FROM employment_candidates WHERE candidate_id = ?').bind(candidateId).first();
    if (!candidate) return { success: false, status: 'CANDIDATE_NOT_FOUND', queued: 0 };
    if (!candidate.employer_outreach_consent) return { success: false, status: 'CONSENT_REQUIRED', queued: 0 };
    const employers = await this.db.prepare(`
      SELECT employer_id, roles_json, locations_json FROM employment_employers
      WHERE active = 1 AND verified_at IS NOT NULL
    `).all();
    let queued = 0;
    for (const employer of employers.results || []) {
      const roles = parseJson(employer.roles_json, []);
      const locations = parseJson(employer.locations_json, []);
      const roleMatches = !roles.length || roles.some((role) => words(role).some((term) => normalise(candidate.target_role).includes(term)));
      const locationMatches = !locations.length || locations.some((place) => normalise(candidate.location).includes(normalise(place)) || normalise(place).includes(normalise(candidate.location)));
      if (!roleMatches || !locationMatches) continue;
      const result = await this.db.prepare(`
        INSERT OR IGNORE INTO employment_outreach
          (outreach_id, candidate_id, employer_id, status, created_at, updated_at)
        VALUES (?, ?, ?, 'QUEUED', ?, ?)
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
        INSERT OR IGNORE INTO employment_applications
          (application_id, candidate_id, vacancy_id, status, created_at, updated_at)
        VALUES (?, ?, ?, 'QUEUED', ?, ?)
      `).bind(id('application'), candidateId, vacancy.vacancy_id, now(), now()).run();
      queued += Number(result.meta?.changes || 0);
    }
    return { success: true, status: queued ? 'QUEUED' : 'NO_MATCHING_VACANCIES', queued, vacancies: matches.vacancies || [] };
  }

  async startCandidateCampaign({ phone, name, profile = {} } = {}) {
    const saved = await this.upsertCandidate({ phone, name, profile });
    if (!saved.success) return saved;
    if (!saved.authorised) return { success: true, candidateId: saved.candidate.candidate_id, authorised: false, outreach: { queued: 0 }, applications: { queued: 0 } };
    const [outreach, applications] = await Promise.all([
      this.queueEmployerOutreach(saved.candidate.candidate_id),
      this.queueMatchingApplications(saved.candidate.candidate_id, profile)
    ]);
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
    await this.db.prepare('UPDATE employment_applications SET status = ?, last_checked_at = ?, updated_at = ? WHERE application_id = ?')
      .bind(String(eventType).toUpperCase(), timestamp, timestamp, applicationId).run();
    return { success: true, applicationId, status: String(eventType).toUpperCase() };
  }

  async dispatchQueuedWork({ limit = 20 } = {}) {
    if (!this.db) return { success: false, status: 'DECLARED_GAP' };
    const result = { outreachSent: 0, applicationsSubmitted: 0, waitingForOutreachIntegration: 0, waitingForApplicationIntegration: 0 };
    const outreachRows = await this.db.prepare(`
      SELECT o.outreach_id, c.full_name, c.phone_number, c.profile_json, e.*
      FROM employment_outreach o
      JOIN employment_candidates c ON c.candidate_id = o.candidate_id
      JOIN employment_employers e ON e.employer_id = o.employer_id
      WHERE o.status = 'QUEUED' AND c.employer_outreach_consent = 1
      ORDER BY o.created_at ASC LIMIT ?
    `).bind(limit).all();
    for (const row of outreachRows.results || []) {
      if (!this.employerOutreachAdapter?.sendCandidateProfile) { result.waitingForOutreachIntegration++; continue; }
      const sent = await this.employerOutreachAdapter.sendCandidateProfile({
        employer: row,
        candidate: { fullName: row.full_name, phone: row.phone_number, profile: parseJson(row.profile_json, {}) }
      });
      if (sent?.success === true) {
        await this.db.prepare('UPDATE employment_outreach SET status = ?, channel = ?, provider_reference = ?, sent_at = ?, updated_at = ? WHERE outreach_id = ?')
          .bind('SENT', sent.channel || null, sent.reference || null, now(), now(), row.outreach_id).run();
        result.outreachSent++;
      }
    }
    const applicationRows = await this.db.prepare(`
      SELECT a.application_id, c.full_name, c.phone_number, c.profile_json, v.*
      FROM employment_applications a
      JOIN employment_candidates c ON c.candidate_id = a.candidate_id
      JOIN employment_vacancies v ON v.vacancy_id = a.vacancy_id
      WHERE a.status = 'QUEUED' AND c.application_mandate = 1
      ORDER BY a.created_at ASC LIMIT ?
    `).bind(limit).all();
    for (const row of applicationRows.results || []) {
      if (!this.applicationAdapter?.submitApplication) { result.waitingForApplicationIntegration++; continue; }
      const submitted = await this.applicationAdapter.submitApplication({
        vacancy: row,
        candidate: { fullName: row.full_name, phone: row.phone_number, profile: parseJson(row.profile_json, {}) }
      });
      if (submitted?.success === true && submitted.submitted === true) {
        await this.db.prepare('UPDATE employment_applications SET status = ?, submission_channel = ?, provider_reference = ?, submitted_at = ?, updated_at = ? WHERE application_id = ?')
          .bind('SUBMITTED', submitted.channel || null, submitted.reference || null, now(), now(), row.application_id).run();
        await this.recordApplicationEvent(row.application_id, 'SUBMITTED', 'Provider confirmed application submission.', submitted.reference || null);
        result.applicationsSubmitted++;
      }
    }
    return { success: true, ...result };
  }
}
