/**
 * mrAI's employment discovery network.
 *
 * This catalogue is deliberately independent of any aggregator. It records
 * implementation state honestly: PLANNED sources are not searched yet, and
 * CONFIGURABLE adapters are not live until their employer boards are set up.
 */
export const EMPLOYMENT_SOURCE_NETWORK = Object.freeze([
  {
    lane: 'GOVERNMENT_AND_PUBLIC_SERVICE',
    label: 'Government and public service',
    sources: [
      { id: 'DPSA_CIRCULARS', label: 'DPSA Public Service Vacancy Circulars', state: 'INTEGRATED', adapter: 'official_dpsa_document_index' },
      { id: 'DEPARTMENT_CAREER_SITES', label: 'National and provincial department career sites', state: 'PLANNED' },
      { id: 'ESSA', label: 'Employment Services of South Africa', state: 'PLANNED' },
      { id: 'MUNICIPALITIES', label: 'Municipal and metropolitan career portals', state: 'PLANNED' },
      { id: 'PUBLIC_ENTITIES', label: 'State-owned entities and public agencies', state: 'PLANNED' }
    ]
  },
  {
    lane: 'DIRECT_EMPLOYERS',
    label: 'Direct employer career sites',
    sources: [
      { id: 'EMPLOYER_CAREER_SITES', label: 'Employer-owned career pages', state: 'PLANNED' },
      { id: 'EMPLOYER_RECRUITMENT_PORTALS', label: 'Employer-hosted recruitment portals', state: 'PLANNED' }
    ]
  },
  {
    lane: 'RECRUITMENT_PLATFORMS',
    label: 'Public recruitment platforms',
    sources: [
      { id: 'LEVER', label: 'Lever public job boards', state: 'CONFIGURABLE', adapter: 'lever_feed' },
      { id: 'GREENHOUSE', label: 'Greenhouse public job boards', state: 'CONFIGURABLE', adapter: 'greenhouse_feed' },
      { id: 'WORKDAY', label: 'Workday career sites', state: 'PLANNED' },
      { id: 'SMARTRECRUITERS', label: 'SmartRecruiters career sites', state: 'PLANNED' },
      { id: 'ASHBY', label: 'Ashby job boards', state: 'PLANNED' },
      { id: 'WORKABLE', label: 'Workable career sites', state: 'PLANNED' },
      { id: 'RECRUITEE', label: 'Recruitee career sites', state: 'PLANNED' }
    ]
  },
  {
    lane: 'JOB_BOARDS_AND_AGENCIES',
    label: 'Job boards and recruitment agencies',
    sources: [
      { id: 'ADZUNA', label: 'Adzuna', state: 'PERMISSION_GATED', adapter: 'adzuna_feed' },
      { id: 'GOVPOSTS', label: 'GovPosts', state: 'PERMISSION_GATED', adapter: 'govposts_feed' },
      { id: 'PNET', label: 'PNet', state: 'PLANNED' },
      { id: 'CAREERS24', label: 'Careers24', state: 'PLANNED' },
      { id: 'CAREERJUNCTION', label: 'CareerJunction', state: 'PLANNED' },
      { id: 'RECRUITMENT_AGENCIES', label: 'Recruitment agency vacancy pages', state: 'PLANNED' }
    ]
  },
  {
    lane: 'EARLY_CAREER_AND_SPECIALIST',
    label: 'Learnerships and specialist opportunities',
    sources: [
      { id: 'LEARNERSHIPS', label: 'Learnerships and apprenticeships', state: 'PLANNED' },
      { id: 'INTERNSHIPS', label: 'Internships and graduate programmes', state: 'PLANNED' },
      { id: 'PROFESSIONAL_BODIES', label: 'Professional bodies and specialist career portals', state: 'PLANNED' },
      { id: 'YOUTH_PROGRAMMES', label: 'Youth employment programmes', state: 'PLANNED' }
    ]
  }
]);

export function getEmploymentSourceNetwork() {
  return EMPLOYMENT_SOURCE_NETWORK.map((lane) => ({
    lane: lane.lane,
    label: lane.label,
    sources: lane.sources.map((source) => ({ ...source }))
  }));
}
