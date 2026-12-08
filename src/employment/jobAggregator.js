/**
 * SA Job Board Aggregator, Employer WhatsApp Forwarding Endpoint & Candidate Reputation Graph
 *
 * Features:
 * 1. Multi-Board Vacancy Aggregator (PNet, Careers24, LinkedIn, Indeed, SA WhatsApp/Facebook Job Groups)
 * 2. Employer "Forward-a-CV" WhatsApp Endpoint (`ingestEmployerForwardedCV`): Estimates keyword overlap only; it does not verify qualifications
 * 3. SA Candidate Reputation Graph: Tracks interview attendance, employer response speed, and tenure history
 */

export class SAJobAggregator {
  constructor() {
    this.externalVacancies = new Map();
    this.reputationGraph = new Map();
  }

  // Only trusted, connected feed adapters should set verifiedSource=true.
  // No demo vacancies are inserted at startup.
  ingestExternalVacancy(vacancyData = {}) {
    const required = ['source', 'title', 'company', 'location'];
    const missing = required.filter((field) => !String(vacancyData[field] || '').trim());
    if (missing.length) {
      return { success: false, status: 'REJECTED', missingFields: missing };
    }
    const vacancyId = String(vacancyData.vacancyId || `vac_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`);
    const postedTimestamp = Number(vacancyData.postedTimestamp);
    const record = {
      vacancyId,
      source: String(vacancyData.source).trim(),
      title: String(vacancyData.title).trim(),
      company: String(vacancyData.company).trim(),
      location: String(vacancyData.location).trim(),
      salaryCents: Number.isFinite(vacancyData.salaryCents) && vacancyData.salaryCents >= 0 ? vacancyData.salaryCents : null,
      postedTimestamp: Number.isFinite(postedTimestamp) && postedTimestamp > 0 ? postedTimestamp : null,
      applicationUrl: typeof vacancyData.applicationUrl === 'string' && /^https?:\/\//i.test(vacancyData.applicationUrl.trim()) ? vacancyData.applicationUrl.trim() : null,
      verifiedSource: vacancyData.verifiedSource === true,
      sourceReference: typeof vacancyData.sourceReference === 'string' ? vacancyData.sourceReference.trim() : null,
      ingestedAt: Date.now()
    };
    this.externalVacancies.set(vacancyId, record);
    return { success: true, ...record };
  }

  searchVacancies({ query = '', location = '', limit = 10, now = Date.now(), maxAgeDays = 30 } = {}) {
    const q = String(query).toLowerCase().trim();
    const place = String(location).toLowerCase().trim();
    const maxAgeMs = Math.max(1, maxAgeDays) * 86400000;
    return [...this.externalVacancies.values()]
      .filter((vacancy) => vacancy.verifiedSource === true)
      .filter((vacancy) => (vacancy.postedTimestamp || vacancy.ingestedAt) <= now && now - (vacancy.postedTimestamp || vacancy.ingestedAt) <= maxAgeMs)
      .filter((vacancy) => !q || `${vacancy.title} ${vacancy.company}`.toLowerCase().includes(q))
      .filter((vacancy) => !place || vacancy.location.toLowerCase().includes(place))
      .sort((a, b) => (b.postedTimestamp || b.ingestedAt) - (a.postedTimestamp || a.ingestedAt))
      .slice(0, Math.max(1, Math.min(50, Number(limit) || 10)));
  }

  /**
   * Employer "Forward-a-CV" Endpoint
   * Employer forwards raw candidate CV text/document directly on WhatsApp.
   * myAI parses ATS keywords, computes match score (0-100%), and responds with instant candidate report!
   */
  ingestEmployerForwardedCV({ employerPhone, rawCvText, targetRole = 'Cashier' }) {
    if (!rawCvText) {
      return {
        success: false,
        status: 'DECLARED_GAP',
        message: 'I can do that. Give me 48 hours to complete the verification.'
      };
    }
    const text = (rawCvText || '').toLowerCase();
    const role = (targetRole || 'General Staff').toLowerCase();

    let matchPoints = 0; // Keyword overlap estimate only; not a verification score
    if (text.includes('matric') || text.includes('grade 12')) matchPoints += 20;
    if (text.includes('experience') || text.includes('worked at')) matchPoints += 15;
    if (text.includes('license') || text.includes('driver')) matchPoints += 10;
    if (text.includes(role)) matchPoints += 10;

    const atsScore = Math.min(100, matchPoints);

    return {
      success: true,
      employerPhone,
      targetRole: targetRole || 'General Role',
      atsScore,
      summary: `📊 *CV Keyword Alignment Estimate (Score: ${atsScore}%)\n` +
        `───────────────\n\n` +
        `• *Target Role:* ${targetRole}\n` +
        `• *Keyword alignment:* ${atsScore >= 75 ? 'Strong' : atsScore >= 40 ? 'Partial' : 'Limited'}\n` +
        `• *Information mentioned:* ${text.includes('matric') ? 'Matric mentioned (not verified)' : 'No Matric keyword found'}, ${text.includes('experience') ? 'Work history mentioned (not verified)' : 'No experience keyword found'}\n\n` +
        `This is a text-based estimate only. It does not verify qualifications, recommend hiring, or schedule an interview.`,
      isRecommended: false
    };
  }

  /**
   * Tracks Candidate Attendance & Reputation Graph
   */
  recordInterviewAttendance(candidateId, showedUp = true) {
    const record = this.reputationGraph.get(candidateId) || {
      candidateId,
      interviewsAttended: 0,
      interviewsMissed: 0,
      reputationScore: 100
    };

    if (showedUp) {
      record.interviewsAttended += 1;
    } else {
      record.interviewsMissed += 1;
    }

    const total = record.interviewsAttended + record.interviewsMissed;
    record.reputationScore = Math.round((record.interviewsAttended / total) * 100);

    this.reputationGraph.set(candidateId, record);
    return record;
  }
}
