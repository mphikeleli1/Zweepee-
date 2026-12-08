/**
 * SA Job Board Aggregator and Candidate Reputation Graph.
 *
 * Vacancy records enter this in-memory adapter only when an upstream collector
 * supplies a real source and the basic vacancy facts. No demo vacancies are
 * seeded: an empty feed must remain empty rather than look like live inventory.
 */
export class SAJobAggregator {
  constructor() {
    this.externalVacancies = new Map();
    this.reputationGraph = new Map();
  }

  ingestExternalVacancy(vacancyData = {}) {
    const title = String(vacancyData.title || '').trim();
    const company = String(vacancyData.company || '').trim();
    const location = String(vacancyData.location || '').trim();
    const source = String(vacancyData.source || '').trim();
    const sourceReference = String(vacancyData.sourceReference || '').trim();
    if (!title || !company || !location || !source || !sourceReference) {
      return {
        success: false,
        status: 'REJECTED_INCOMPLETE_SOURCE',
        missing: [
          !title && 'title',
          !company && 'company',
          !location && 'location',
          !source && 'source',
          !sourceReference && 'sourceReference'
        ].filter(Boolean)
      };
    }

    const vacancyId = String(vacancyData.vacancyId || `vac_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
    const record = {
      vacancyId,
      source,
      sourceReference,
      sourceVerified: vacancyData.verifiedSource === true,
      title,
      company,
      location,
      salaryCents: Number.isFinite(vacancyData.salaryCents) ? vacancyData.salaryCents : null,
      postedTimestamp: Number.isFinite(vacancyData.postedTimestamp) ? vacancyData.postedTimestamp : Date.now(),
      expiresAt: Number.isFinite(vacancyData.expiresAt) ? vacancyData.expiresAt : null
    };

    this.externalVacancies.set(vacancyId, record);
    return { success: true, vacancy: record };
  }

  /**
   * Employer-forwarded CV intake. This is a basic keyword signal only; it does
   * not verify qualifications, certify an ATS score, or recommend a candidate.
   */
  ingestEmployerForwardedCV({ employerPhone, rawCvText, targetRole = 'Cashier' } = {}) {
    if (!rawCvText) {
      return {
        success: false,
        status: 'DECLARED_GAP',
        message: 'A CV is required before a keyword comparison can be prepared.'
      };
    }
    const text = String(rawCvText).toLowerCase();
    const role = String(targetRole || 'General Staff').toLowerCase();

    let matchPoints = 50;
    if (text.includes('matric') || text.includes('grade 12')) matchPoints += 20;
    if (text.includes('experience') || text.includes('worked at')) matchPoints += 15;
    if (text.includes('license') || text.includes('driver')) matchPoints += 10;
    if (text.includes(role)) matchPoints += 10;

    const keywordScore = Math.min(100, matchPoints);
    return {
      success: true,
      employerPhone,
      targetRole: targetRole || 'General Role',
      keywordScore,
      summary: `Keyword overlap indicator: ${keywordScore}%. This is not an independently validated ATS score or a hiring recommendation.`,
      isRecommended: false
    };
  }

  recordInterviewAttendance(candidateId, showedUp = true) {
    const record = this.reputationGraph.get(candidateId) || {
      candidateId,
      interviewsAttended: 0,
      interviewsMissed: 0,
      reputationScore: 100
    };

    if (showedUp) record.interviewsAttended += 1;
    else record.interviewsMissed += 1;

    const total = record.interviewsAttended + record.interviewsMissed;
    record.reputationScore = Math.round((record.interviewsAttended / total) * 100);
    this.reputationGraph.set(candidateId, record);
    return record;
  }
}
