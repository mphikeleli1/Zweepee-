/**
 * Canonical inventory of the 18 mrAI heavyweight verticals.
 *
 * This is a Core 2.0 migration crosswalk, not a claim that every provider is
 * connected or every journey is executable. Each row binds preserved legacy
 * source modules and feature-catalogue entries to existing Core capabilities.
 * Gaps remain explicit; do not delete or replace legacy implementations until
 * parity, state continuity, authorization and recovery are proven.
 */
export const HEAVYWEIGHT_VERTICALS = Object.freeze([
  {
    id: 'accommodation',
    name: 'Accommodation',
    intentIds: ['TRAVEL_BOOKING', 'ACCOMMODATION', 'COMPLAINT_DISPUTE', 'BUSINESS_HELP'],
    capabilityIds: ['travel.booking', 'trust.disputes', 'business.administration'],
    featureIds: ['travel.accommodation', 'housing.residential_accommodation', 'housing.rental_disputes', 'property.rental_management'],
    sourceModules: ['src/lib/accommodationRuleBook.js', 'src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/commerce/tripManagement.js'],
    scope: ['short-stay', 'long-stay', 'rentals', 'leases', 'tenant screening', 'Rental Housing Act / RHA navigation'],
    gaps: ['Live property inventory, tenant screening providers and rental transaction execution require separate verified adapters.']
  },
  {
    id: 'education',
    name: 'Education',
    intentIds: ['EDUCATION_APPLICATION', 'NSFAS'],
    capabilityIds: ['education.applications', 'services.sa_administration'],
    featureIds: ['education.profile_and_application_domain', 'services.nsfas'],
    sourceModules: ['src/education/domain.js', 'src/education/d1EducationStore.js', 'src/lib/nsfasRuleBook.js', 'src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/employment/sourceRegistry.js', 'src/whatsapp/round2Handlers.js', 'docs/education-journey-scope.md'],
    scope: ['schools', 'TVET', 'universities', 'NSFAS', 'matric rewrites', 'AI marking', 'placement'],
    gaps: ['The repository contains a detailed education journey scope, a school/tertiary source registry whose admissions and placement feeds are PLANNED, legacy Grade 1 placement and school-fee scenarios, and an NSFAS guided flow. Matric rewrite and AI marking are not evidenced as implemented workflows; preserve the planning/source declarations but do not present them as live.']
  },
  {
    id: 'immigration_diaspora',
    name: 'Immigration & Diaspora',
    intentIds: ['IMMIGRATION_DIASPORA'],
    capabilityIds: ['services.sa_administration', 'payments'],
    featureIds: ['services.home_affairs', 'payments.remittance'],
    sourceModules: ['src/lib/homeAffairsRuleBook.js', 'src/lib/heavyweightGuides.js', 'src/commerce/saApiStack.js'],
    scope: ['visas', 'permanent residency', 'citizenship', 'expat administration', 'cross-border navigation'],
    gaps: ['The existing VISA_CITIZENSHIP journey is preparation-only; foreign missions, VFS and immigration case execution are not connected.']
  },
  {
    id: 'family_life_events',
    name: 'Family & Life Events',
    intentIds: ['FAMILY_LIFE_EVENTS', 'GOV_APPLICATION', 'LEGAL_HELP'],
    capabilityIds: ['services.sa_administration', 'services.legal_navigation'],
    featureIds: ['services.home_affairs', 'services.legal_directory'],
    sourceModules: ['src/lib/homeAffairsRuleBook.js', 'src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/whatsapp/round2Handlers.js'],
    scope: ['births', 'marriages', 'deaths', 'deceased estates', 'lobola and customary marriage navigation', 'funeral and burial-society coordination'],
    gaps: ['The existing rulebook has birth, death, marriage, estate and customary-marriage record journeys; legacy funeral/burial-society coordination is also present. Lobola-specific preparation and any legal determinations must remain expert-routed.']
  },
  {
    id: 'home_affairs',
    name: 'Home Affairs',
    intentIds: ['GOV_APPLICATION'],
    capabilityIds: ['services.sa_administration'],
    featureIds: ['services.home_affairs', 'business.sa_submission'],
    sourceModules: ['src/lib/homeAffairsRuleBook.js', 'src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/commerce/saSubmissionChannels.js'],
    scope: ['IDs', 'passports', 'birth/death certificates', 'unabridged certificates', 'appointments'],
    gaps: ['DHA account actions, appointment booking and submissions require verified authorised channels and official receipts.']
  },
  {
    id: 'sassa',
    name: 'SASSA',
    intentIds: ['SASSA'],
    capabilityIds: ['services.sa_administration'],
    featureIds: ['services.sassa', 'services.sa_navigation'],
    sourceModules: ['src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/whatsapp/round2Handlers.js'],
    scope: ['grants', 'reviews', 'appeals', 'pay dates', 'child/foster/care dependency grants'],
    gaps: ['The existing guide supports preparation/navigation; account-specific grant status and submissions are not connected.']
  },
  {
    id: 'health',
    name: 'Health',
    intentIds: ['HEALTH_REFERRAL', 'INSURANCE'],
    capabilityIds: ['services.health_navigation', 'services.insurance_navigation'],
    featureIds: ['services.health_registers', 'services.financial_referrals'],
    sourceModules: ['src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/lib/professionalAdvicePolicy.js'],
    scope: ['clinics', 'hospitals', 'OPD queues', 'medical aid', 'HPCSA practitioners', 'maternal health'],
    gaps: ['Current feature evidence covers regulator/practitioner navigation and medical-scheme referrals; clinical records, live queues and maternal-health provider workflows need verified adapters. No diagnosis or clinical advice.']
  },
  {
    id: 'jobs_careers',
    name: 'Jobs & Careers',
    intentIds: ['JOB_SEEKING', 'CV_REQUEST'],
    capabilityIds: ['employment.candidate', 'employment.cv'],
    featureIds: ['employment.cv_profile', 'employment.cv_documents', 'employment.job_matching', 'employment.application_lodging'],
    sourceModules: ['src/employment/jobOnboarding.js', 'src/employment/journeyEngine.js', 'src/employment/jobAggregator.js', 'src/employment/vacancyFeeds.js', 'src/employment/professionalCareer.js', 'src/employment/readinessPack.js', 'src/employment/sourceRegistry.js', 'src/whatsapp/round2Handlers.js'],
    scope: ['Twelve Sector Pathways', 'learnerships', 'SETAs', 'job matching', 'CVs', 'UIF navigation'],
    gaps: ['Candidate CV and job-matching modules and the wider source network are preserved. The source registry marks many school-leaver, SETA and career feeds PLANNED; the legacy UIF reference found is employer PAYE/UIF/SDL reconciliation, not a verified individual UIF-benefit journey. Employer recruitment remains excluded from Phase 1.']
  },
  {
    id: 'business_enterprise',
    name: 'Business & Enterprise',
    intentIds: ['BUSINESS_HELP', 'BUSINESS_REGISTRATION'],
    capabilityIds: ['business.administration', 'business.registration'],
    featureIds: ['business.profiles_ledger', 'business.quote_preparation', 'business.invoice_preparation', 'business.cipc_compliance', 'business.regulatory', 'business.agriculture'],
    sourceModules: ['src/agents/businessAgent.js', 'src/lib/bizProfile.js', 'src/lib/bizLedger.js', 'src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/commerce/saSubmissionChannels.js'],
    scope: ['SME registration', 'B-BBEE', 'compliance', 'funding', 'ESD', 'back office'],
    gaps: ['Back-office reads are Core-adapted; invoice creation, mark-paid, document sending and profile changes remain disabled pending safe execution/recovery migration. Funding and ESD provider workflows need verification.']
  },
  {
    id: 'tenders',
    name: 'Tenders',
    intentIds: ['PUBLIC_TENDERS', 'BUSINESS_HELP'],
    capabilityIds: ['public.procurement', 'business.administration'],
    featureIds: ['public.tenders', 'business.tenders'],
    sourceModules: ['src/commerce/saApiStack.js', 'src/lib/destinationRegistry.js', 'src/lib/heavyweightGuides.js', 'src/commerce/saSubmissionChannels.js'],
    scope: ['eTenders', 'provincial', 'municipal', 'SOE', 'corporate procurement', 'bid preparation'],
    gaps: ['Tender discovery, eligibility checks and bid submission need authoritative source adapters, immutable bid previews, explicit approval and official receipts.']
  },
  {
    id: 'legal',
    name: 'Legal',
    intentIds: ['LEGAL_HELP', 'COMPLAINT_DISPUTE'],
    capabilityIds: ['services.legal_navigation', 'trust.disputes'],
    featureIds: ['services.legal_directory', 'services.ccma', 'housing.rental_disputes'],
    sourceModules: ['src/lib/heavyweightGuides.js', 'src/lib/accommodationRuleBook.js', 'src/lib/destinationRegistry.js', 'src/lib/professionalAdvicePolicy.js'],
    scope: ['CCMA', 'courts', 'protection orders', 'affidavits', 'oaths', 'customary law navigation'],
    gaps: ['Current code provides preparation and referral only; court filing, commissioner/notary workflows and protection-order execution require authorised providers. Legal advice remains expert-routed.']
  },
  {
    id: 'property_municipal',
    name: 'Property & Municipal',
    intentIds: ['PROPERTY_MUNICIPAL', 'COMPLAINT_DISPUTE', 'BUSINESS_HELP'],
    capabilityIds: ['services.sa_administration', 'trust.disputes', 'business.administration'],
    featureIds: ['services.municipal', 'property.rental_management', 'housing.rental_disputes'],
    sourceModules: ['src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/commerce/saApiStack.js', 'src/lib/accommodationRuleBook.js'],
    scope: ['rates', 'by-laws', 'complaints', 'building plans', 'valuations', 'transfers'],
    gaps: ['Municipal and rental preparation exists; live municipal account, valuation, building-plan and property-transfer workflows need authoritative adapters.']
  },
  {
    id: 'transport_non_e_hailing',
    name: 'Transport & E-Hailing (non-e-hailing scope proceeds)',
    intentIds: ['MOVING_TRANSPORT', 'GOV_APPLICATION'],
    capabilityIds: ['transport.ground', 'services.sa_administration'],
    featureIds: ['transport.ground', 'transport.courier', 'services.vehicle_licensing'],
    sourceModules: ['src/transport/aggregator.js', 'src/transport/multistop.js', 'src/commerce/tripManagement.js', 'src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/commerce/saApiStack.js'],
    scope: ['vehicle/driver/operator licensing', 'vehicle registration', 'fines', 'scholar transport', 'goods and courier transport'],
    excludedWorkflows: ['E-hailing ride booking and driver dispatch are parked by explicit product decision; do not block other transport services.'],
    gaps: ['Licensing and transport guides are preparation-only; live licensing, registration, fines and scholar-transport providers require verified adapters.']
  },
  {
    id: 'finance_tax',
    name: 'Finance & Tax',
    intentIds: ['TAX_SARS', 'MONEY_PAYMENTS', 'INSURANCE'],
    capabilityIds: ['services.sa_administration', 'payments', 'services.insurance_navigation'],
    featureIds: ['services.sars', 'payments.rails', 'payments.remittance', 'services.financial_referrals'],
    sourceModules: ['src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/commerce/saApiStack.js', 'src/payments/paystack.js', 'src/payments/payfast.js', 'src/payments/payshap.js'],
    scope: ['SARS', 'tax returns', 'VAT', 'provisional tax', 'banking navigation', 'credit', 'debt'],
    gaps: ['Tax and regulated financial actions remain referral/preparation-only; no regulated financial advice, credit decision or unapproved money movement.']
  },
  {
    id: 'groups_stokvels',
    name: 'Groups & Stokvels',
    intentIds: ['GROUPS_STOKVELS', 'MONEY_PAYMENTS'],
    capabilityIds: ['payments'],
    featureIds: ['payments.stokvel'],
    sourceModules: ['src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/lib/bizLedger.js', 'src/whatsapp/round2Handlers.js'],
    scope: ['stokvels', 'burial societies', 'buying pools', 'churches', 'clubs', 'co-operatives'],
    gaps: ['Stokvel and legacy burial-society/funeral coordination scenarios are present; pooled funds, member permissions, contribution ledgers and payouts need dedicated owner-scoped controls and regulated-provider review. Buying pools, churches, clubs and co-operatives need individual source and workflow parity checks.']
  },
  {
    id: 'insurance',
    name: 'Insurance',
    intentIds: ['INSURANCE'],
    capabilityIds: ['services.insurance_navigation'],
    featureIds: ['services.financial_referrals'],
    sourceModules: ['src/lib/heavyweightGuides.js', 'src/lib/destinationRegistry.js', 'src/lib/professionalAdvicePolicy.js'],
    scope: ['one-tap cover', 'claims', 'renewals', 'medical schemes'],
    gaps: ['Current code is referral/navigation only; quote, bind, claim and renewal transactions need authorised insurer/administrator adapters and action-specific approvals.']
  },
  {
    id: 'public_service_government',
    name: 'Public Service & Government',
    intentIds: ['PUBLIC_SERVICE_GOVERNMENT', 'GOV_APPLICATION', 'COMPLAINT_DISPUTE'],
    capabilityIds: ['services.sa_administration', 'trust.disputes'],
    featureIds: ['services.sa_navigation', 'business.sa_submission', 'services.municipal'],
    sourceModules: ['src/whatsapp/ruleBookRender.js', 'src/whatsapp/regressionHandlers.js', 'src/whatsapp/round2Handlers.js', 'src/commerce/saApiStack.js', 'src/commerce/saSubmissionChannels.js', 'src/lib/destinationRegistry.js'],
    scope: ['national', 'provincial', 'municipal navigation', 'SOEs', 'public-service grievances'],
    gaps: ['Navigation and submission-channel declarations are preserved; each department/SOE requires its own verified provider contract and receipt.']
  },
  {
    id: 'safety_security',
    name: 'Safety & Security',
    intentIds: ['SAFETY_SECURITY', 'COMPLAINT_DISPUTE', 'LEGAL_HELP', 'HEALTH_REFERRAL'],
    capabilityIds: ['trust.disputes', 'services.legal_navigation', 'services.health_navigation'],
    featureIds: ['trust.security_privacy', 'services.legal_directory', 'services.health_registers'],
    sourceModules: ['src/trust/antiAbuse.js', 'src/trust/scamPrevention.js', 'src/trust/disputes.js', 'src/lib/professionalAdvicePolicy.js', 'src/lib/heavyweightGuides.js', 'src/whatsapp/round2Handlers.js'],
    scope: ['panic dispatch', 'SAPS navigation', 'protection', 'victim support', 'emergency tow and incident coordination'],
    gaps: ['Legacy scenarios include emergency tow/SAPS accident-call references and protection-order preparation, but do not prove a live panic dispatch, emergency response or SAPS integration. Emergency location sharing, victim-support workflows and verified human escalation need dedicated safety design and authorised partners.']
  }
]);

export const PARKED_HEAVYWEIGHT_WORKFLOWS = Object.freeze([
  Object.freeze({
    id: 'transport.e_hailing',
    verticalId: 'transport_non_e_hailing',
    status: 'PARKED_BY_PRODUCT_DECISION',
    description: 'E-hailing booking and driver dispatch only. Other transport and licensing work continues.'
  })
]);

export function getHeavyweightVertical(id) {
  return HEAVYWEIGHT_VERTICALS.find((vertical) => vertical.id === id) || null;
}
