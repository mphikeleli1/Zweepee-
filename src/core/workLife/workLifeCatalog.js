/**
 * Universal mrAI WorkLife domain registry for Core 2.0.
 *
 * This is domain configuration only. It deliberately reuses Core identity,
 * consent, vault, journey/task, approval, execution, portal handoff, audit and
 * recovery services. It does not create a second workflow or execution engine.
 */

const freezeRecords = (records) => Object.freeze(records.map((record) => Object.freeze(record)));

export const WORKLIFE_PARTICIPATION_TYPES = freezeRecords([
  { id: 'JOB_SEEKER', label: 'Looking for work', employmentRelationship: 'NONE_OR_NOT_YET_ESTABLISHED' },
  { id: 'PUBLIC_EMPLOYEE', label: 'Public-sector employee', employmentRelationship: 'EMPLOYEE' },
  { id: 'PRIVATE_EMPLOYEE', label: 'Private-sector employee', employmentRelationship: 'EMPLOYEE' },
  { id: 'DOMESTIC_WORKER', label: 'Domestic worker', employmentRelationship: 'EMPLOYEE_OR_UNRESOLVED' },
  { id: 'CASUAL_OR_SEASONAL_WORKER', label: 'Casual or seasonal worker', employmentRelationship: 'EMPLOYEE_OR_UNRESOLVED' },
  { id: 'FIXED_TERM_OR_CONTRACT_WORKER', label: 'Fixed-term or contract worker', employmentRelationship: 'EMPLOYEE_OR_INDEPENDENT_CONTRACTOR' },
  { id: 'GIG_OR_PLATFORM_WORKER', label: 'Gig or platform worker', employmentRelationship: 'CLASSIFICATION_REQUIRES_FACTS' },
  { id: 'INDEPENDENT_CONTRACTOR', label: 'Independent contractor', employmentRelationship: 'INDEPENDENT_CONTRACTOR' },
  { id: 'SELF_EMPLOYED', label: 'Self-employed', employmentRelationship: 'SELF_EMPLOYED' },
  { id: 'FORMER_WORKER', label: 'Former worker', employmentRelationship: 'FORMER_OR_ENDED' },
  { id: 'PENSIONER_OR_BENEFICIARY', label: 'Pensioner or beneficiary', employmentRelationship: 'POST_EMPLOYMENT_BENEFIT' }
]);

export const WORKLIFE_LIFECYCLE_STAGES = freezeRecords([
  { id: 'SEEKING', label: 'Seeking work' },
  { id: 'APPLYING', label: 'Applying and interviewing' },
  { id: 'OFFERED', label: 'Offer and appointment' },
  { id: 'ONBOARDING', label: 'Starting work' },
  { id: 'ACTIVE', label: 'Currently working' },
  { id: 'CHANGING', label: 'Changing work or employer' },
  { id: 'DISPUTE_OR_GRIEVANCE', label: 'Workplace issue or dispute' },
  { id: 'EXITING', label: 'Leaving work' },
  { id: 'FORMER', label: 'Former worker' },
  { id: 'RETIREMENT', label: 'Retirement and benefits' },
  { id: 'BENEFICIARY', label: 'Dependant or beneficiary support' },
  { id: 'INDEPENDENT_WORK', label: 'Independent or self-employed work' }
]);

export const WORKLIFE_CAPABILITY_GROUPS = freezeRecords([
  { id: 'OPPORTUNITY_AND_RECRUITMENT', label: 'Work opportunities and recruitment', capabilities: ['vacancy_discovery', 'candidate_profile', 'cv_and_application_pack', 'application_submission', 'interview_preparation', 'application_tracking'] },
  { id: 'APPOINTMENT_AND_ONBOARDING', label: 'Offers and onboarding', capabilities: ['offer_review_preparation', 'contract_document_review', 'onboarding_checklist', 'qualification_and_registration_records'] },
  { id: 'EMPLOYMENT_RECORDS', label: 'Employment records', capabilities: ['employment_history_vault', 'service_record_request', 'employment_confirmation', 'record_correction_request'] },
  { id: 'PAY_AND_BENEFITS', label: 'Pay, deductions and benefits', capabilities: ['payslip_organisation_and_explanation', 'salary_query_preparation', 'deduction_query_preparation', 'benefit_scheme_identification', 'benefit_statement_request'] },
  { id: 'TIME_LEAVE_AND_CONDITIONS', label: 'Time, leave and conditions', capabilities: ['leave_balance_tracking', 'leave_request_preparation', 'working_time_records', 'conditions_of_employment_navigation'] },
  { id: 'CAREER_AND_TRAINING', label: 'Career, skills and development', capabilities: ['career_history', 'training_and_bursary_discovery', 'qualification_vault', 'professional_registration_tracking', 'promotion_preparation'] },
  { id: 'WORKPLACE_RELATIONS', label: 'Workplace relations and protection', capabilities: ['grievance_evidence_pack', 'disciplinary_response_pack', 'workplace_incident_record', 'deadline_tracking', 'labour_process_navigation', 'qualified_professional_referral'] },
  { id: 'WORK_MOBILITY', label: 'Transfers and work changes', capabilities: ['transfer_preparation', 'secondment_preparation', 'new_employer_onboarding', 'employment_change_history'] },
  { id: 'INDEPENDENT_WORK', label: 'Contract, gig and self-employed work', capabilities: ['client_and_job_records', 'contract_and_invoice_vault', 'work_and_payment_tracking', 'tax_document_organisation', 'business_compliance_navigation'] },
  { id: 'EXIT_AND_RETIREMENT', label: 'Exit, retirement and post-employment', capabilities: ['resignation_and_exit_checklist', 'outstanding_pay_tracking', 'retirement_readiness', 'pension_or_fund_claim_preparation', 'beneficiary_document_preparation', 'claim_status_tracking'] }
]);

export const WORKLIFE_SEGMENTS = freezeRecords([
  { id: 'PUBLIC_SERVICE', label: 'Civil servants and public-sector workers', configurationModule: 'src/core/publicService/civilServantServiceCatalog.js' },
  { id: 'PRIVATE_SECTOR', label: 'Private-sector employees' },
  { id: 'DOMESTIC_WORK', label: 'Domestic workers' },
  { id: 'CASUAL_SEASONAL', label: 'Casual and seasonal workers' },
  { id: 'CONTRACT_AND_TEMPORARY', label: 'Fixed-term, temporary and contract workers' },
  { id: 'GIG_PLATFORM', label: 'Gig and platform workers' },
  { id: 'INDEPENDENT_AND_SELF_EMPLOYED', label: 'Independent contractors and self-employed people' },
  { id: 'FORMER_WORKERS', label: 'Former workers' },
  { id: 'PENSION_AND_BENEFICIARY', label: 'Pensioners, dependants and beneficiaries' },
  { id: 'JOB_SEEKERS', label: 'Job seekers and first-time entrants' }
]);

const PARTICIPATION = new Map(WORKLIFE_PARTICIPATION_TYPES.map((item) => [item.id, item]));
const STAGES = new Map(WORKLIFE_LIFECYCLE_STAGES.map((item) => [item.id, item]));
const SEGMENTS = new Map(WORKLIFE_SEGMENTS.map((item) => [item.id, item]));

export function resolveWorkLifeContext(input = {}) {
  const participationType = PARTICIPATION.get(String(input.participationType || '').trim().toUpperCase());
  const lifecycleStage = STAGES.get(String(input.lifecycleStage || '').trim().toUpperCase());
  const segment = SEGMENTS.get(String(input.segment || '').trim().toUpperCase());
  const missing = [
    ...(!participationType ? ['participationType'] : []),
    ...(!lifecycleStage ? ['lifecycleStage'] : []),
    ...(!segment ? ['segment'] : [])
  ];
  if (missing.length) return { ok: false, code: 'WORKLIFE_CONTEXT_INCOMPLETE', missing };

  // Employment status is not inferred from a segment label. The actual
  // relationship, employer, dates and applicable framework need evidence.
  const employerId = typeof input.employerId === 'string' && input.employerId.trim()
    ? input.employerId.trim()
    : null;
  const occupationCode = typeof input.occupationCode === 'string' && input.occupationCode.trim()
    ? input.occupationCode.trim()
    : null;
  const frameworkId = typeof input.frameworkId === 'string' && input.frameworkId.trim()
    ? input.frameworkId.trim()
    : null;

  return {
    ok: true,
    context: Object.freeze({
      participationType: participationType.id,
      employmentRelationship: participationType.employmentRelationship,
      lifecycleStage: lifecycleStage.id,
      segment: segment.id,
      employerId,
      occupationCode,
      frameworkId,
      authorityResolutionRequired: true,
      relationshipClassification: 'UNVERIFIED',
      integrationState: 'NOT_ASSESSED'
    })
  };
}
