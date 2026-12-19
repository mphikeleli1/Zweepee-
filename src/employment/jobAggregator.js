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

}
