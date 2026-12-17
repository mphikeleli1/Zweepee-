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
    lane: 'EDUCATION_FUNDING_AND_FREE_TRAINING',
    label: 'Bursaries, study funding and free training',
    sources: [
      { id: 'BURSARIES_AND_SCHOLARSHIPS', label: 'University, college, school and private bursaries and scholarships', state: 'PLANNED' },
      { id: 'STUDY_GRANTS_AND_FINANCIAL_AID', label: 'Study grants, financial aid and employer study assistance', state: 'PLANNED' },
      { id: 'FREE_ONLINE_COURSES', label: 'Free online courses and no-cost certifications', state: 'PLANNED' },
      { id: 'FREE_VOCATIONAL_TRAINING', label: 'Free vocational, artisan and digital skills training', state: 'PLANNED' },
      { id: 'TVET_SETA_AND_PUBLIC_TRAINING', label: 'TVET colleges, SETAs and public training programmes', state: 'PLANNED' }
    ]
  },
  {
    lane: 'SCHOOL_ADMISSIONS_AND_PLACEMENT',
    label: 'School discovery, admissions and placement',
    sources: [
      { id: 'PROVINCIAL_SCHOOL_ADMISSIONS', label: 'Provincial education department online admissions portals', state: 'PLANNED' },
      { id: 'PUBLIC_HIGH_SCHOOL_ADMISSIONS', label: 'Public high-school applications, placement and transfers', state: 'PLANNED' },
      { id: 'INDEPENDENT_SCHOOL_ADMISSIONS', label: 'Independent and private school admissions', state: 'PLANNED' },
      { id: 'SCHOOL_ADMISSIONS_APPEALS', label: 'Admissions appeals, waitlists and placement follow-up', state: 'PLANNED' },
      { id: 'SCHOOL_FEES_AND_ASSISTANCE', label: 'School fees, statutory exemptions, financial assistance and scholarships', state: 'PLANNED' },
      { id: 'SCHOOL_ADMISSIONS_DOCUMENTS', label: 'Birth certificates, proof of residence, previous reports and application document checks', state: 'PLANNED' },
      { id: 'SCHOOL_TRANSFERS_AND_RELOCATIONS', label: 'In-year school transfers, relocation and cross-province placement', state: 'PLANNED' },
      { id: 'SCHOOL_WAITLIST_AND_APPEALS', label: 'Placement status, waitlists, admission decisions and appeals follow-up', state: 'PLANNED' },
      { id: 'SCHOOL_SUPPORT_SERVICES', label: 'Learner support, inclusive education referrals and school transport information', state: 'PLANNED' }
    ]
  },
  {
    lane: 'SCHOOL_LEAVER_TRANSITIONS',
    label: 'Final-year school learners and next-step applications',
    sources: [
      { id: 'GRADE_12_POSTSCHOOL_APPLICATIONS', label: 'Grade 12 and school-leaver university, university of technology and TVET applications', state: 'PLANNED' },
      { id: 'SCHOOL_LEAVER_BURSARIES', label: 'School-leaver bursaries, scholarships and financial aid', state: 'PLANNED' },
      { id: 'SCHOOL_LEAVER_TRAINING', label: 'School-leaver learnerships, apprenticeships and skills programmes', state: 'PLANNED' },
      { id: 'SCHOOL_LEAVER_GAP_YEAR', label: 'Structured gap-year, youth and volunteering opportunities', state: 'PLANNED' },
      { id: 'MATRIC_EXAM_AND_RESULTS', label: 'Final-year exam registration, examination timetables, results and result queries', state: 'PLANNED' },
      { id: 'MATRIC_CERTIFICATE_SERVICES', label: 'Senior Certificate and National Senior Certificate replacement and verification routes', state: 'PLANNED' },
      { id: 'POSTSCHOOL_APPLICATION_TRACKING', label: 'Application references, missing-document requests, offers, acceptances and deadlines', state: 'PLANNED' }
    ]
  },
  {
    lane: 'TERTIARY_ADMISSIONS_AND_STUDENT_LIFECYCLE',
    label: 'College, university and student registration journey',
    sources: [
      { id: 'UNIVERSITY_ADMISSIONS', label: 'University and university of technology applications and admission requirements', state: 'PLANNED' },
      { id: 'TVET_COLLEGE_ADMISSIONS', label: 'TVET and public college applications, programmes and entry requirements', state: 'PLANNED' },
      { id: 'PRIVATE_COLLEGE_ADMISSIONS', label: 'Accredited private college and skills-provider applications', state: 'PLANNED' },
      { id: 'STUDENT_RESIDENCE_APPLICATIONS', label: 'Campus residence and student accommodation applications', state: 'PLANNED' },
      { id: 'STUDENT_REGISTRATION', label: 'Offer acceptance, subject or programme selection, registration and enrolment', state: 'PLANNED' },
      { id: 'STUDENT_FINANCIAL_AID', label: 'NSFAS portal handoff, institutional aid, appeals and funding-status follow-up', state: 'PLANNED' },
      { id: 'STUDENT_APPLICATION_TRACKING', label: 'Application status, reference numbers, outstanding conditions and registration deadlines', state: 'PLANNED' }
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
