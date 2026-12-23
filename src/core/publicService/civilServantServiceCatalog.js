/**
 * Core 2.0 civil-servant/public-service lifecycle catalogue.
 *
 * Data-only domain configuration. It does not infer eligibility, access HR records,
 * contact an authority, or execute an employment/pension action.
 *
 * Authority ownership and integration availability must be verified per employer,
 * occupational framework, scheme and operation before any live adapter is enabled.
 */

const freezeList = (items) => Object.freeze(items.map((item) => Object.freeze(item)));

export const PUBLIC_SERVICE_LIFECYCLE_STAGES = freezeList([
  { id: 'APPLICANT', label: 'Applicant', description: 'A person seeking public-service employment.' },
  { id: 'APPOINTEE', label: 'Appointee', description: 'A person offered or entering a public-service post.' },
  { id: 'ACTIVE_EMPLOYEE', label: 'Serving employee', description: 'A currently employed public-service or state-workforce member.' },
  { id: 'FORMER_EMPLOYEE', label: 'Former employee', description: 'A person whose public-service employment has ended.' },
  { id: 'PENSIONER', label: 'Pensioner', description: 'A person receiving a retirement or other pension benefit.' },
  { id: 'BENEFICIARY', label: 'Beneficiary or dependant', description: 'A person with a verified relationship to a member or pensioner benefit.' }
]);

export const PUBLIC_SERVICE_EMPLOYER_FAMILIES = freezeList([
  { id: 'NATIONAL_DEPARTMENT', label: 'National department', frameworkProfile: 'PUBLIC_SERVICE_ACT_OR_APPLICABLE_STATUTE' },
  { id: 'PROVINCIAL_DEPARTMENT', label: 'Provincial department', frameworkProfile: 'PUBLIC_SERVICE_ACT_OR_APPLICABLE_STATUTE' },
  { id: 'MUNICIPALITY', label: 'Municipality', frameworkProfile: 'MUNICIPAL_EMPLOYMENT_FRAMEWORK' },
  { id: 'PUBLIC_ENTITY', label: 'Public entity or component', frameworkProfile: 'ENTITY_SPECIFIC_EMPLOYMENT_FRAMEWORK' },
  { id: 'UNIFORMED_SERVICE', label: 'Uniformed service', frameworkProfile: 'SERVICE_SPECIFIC_EMPLOYMENT_AND_PENSION_FRAMEWORK' },
  { id: 'OTHER_STATE_EMPLOYER', label: 'Other state employer', frameworkProfile: 'EMPLOYER_SPECIFIC_FRAMEWORK' }
]);

export const PUBLIC_SERVICE_CAPABILITY_GROUPS = freezeList([
  { id: 'RECRUITMENT_AND_APPOINTMENT', label: 'Recruitment and appointment', lifecycle: ['APPLICANT', 'APPOINTEE'], capabilities: ['vacancy_discovery', 'eligibility_preparation', 'application_pack_preparation', 'interview_preparation', 'appointment_checklist', 'onboarding_checklist'] },
  { id: 'EMPLOYMENT_RECORDS', label: 'Employment records', lifecycle: ['ACTIVE_EMPLOYEE', 'FORMER_EMPLOYEE'], capabilities: ['service_certificate_request', 'employment_confirmation', 'personnel_record_request', 'employment_history_vault', 'record_correction_request'] },
  { id: 'PAY_AND_CONDITIONS', label: 'Pay and conditions of service', lifecycle: ['ACTIVE_EMPLOYEE', 'FORMER_EMPLOYEE'], capabilities: ['payslip_explanation', 'salary_query_preparation', 'allowance_query_preparation', 'deduction_query_preparation', 'salary_progression_navigation', 'occupational_dispensation_navigation', 'tax_certificate_navigation'] },
  { id: 'LEAVE_AND_WELLNESS', label: 'Leave and employee wellness', lifecycle: ['ACTIVE_EMPLOYEE'], capabilities: ['leave_balance_navigation', 'leave_request_preparation', 'sick_leave_documentation', 'incapacity_process_navigation', 'employee_wellness_referral'] },
  { id: 'CAREER_AND_DEVELOPMENT', label: 'Career and professional development', lifecycle: ['APPLICANT', 'ACTIVE_EMPLOYEE'], capabilities: ['internal_vacancy_discovery', 'promotion_pack_preparation', 'training_discovery', 'bursary_discovery', 'qualification_record_vault', 'professional_registration_navigation'] },
  { id: 'MOBILITY_AND_PLACEMENT', label: 'Transfers, secondments and placement', lifecycle: ['ACTIVE_EMPLOYEE'], capabilities: ['transfer_process_navigation', 'secondment_process_navigation', 'acting_appointment_documentation', 'placement_request_preparation'] },
  { id: 'WORKPLACE_RELATIONS', label: 'Workplace relations and protection', lifecycle: ['ACTIVE_EMPLOYEE', 'FORMER_EMPLOYEE'], capabilities: ['grievance_pack_preparation', 'disciplinary_document_organisation', 'response_deadline_tracking', 'collective_agreement_navigation', 'labour_dispute_referral', 'qualified_professional_referral'] },
  { id: 'EXIT_AND_RETIREMENT', label: 'Exit and retirement', lifecycle: ['ACTIVE_EMPLOYEE', 'FORMER_EMPLOYEE'], capabilities: ['retirement_readiness', 'resignation_process_navigation', 'ill_health_retirement_navigation', 'exit_document_checklist', 'benefit_estimate_request_preparation'] },
  { id: 'PENSION_AND_BENEFITS', label: 'Pension and post-employment benefits', lifecycle: ['FORMER_EMPLOYEE', 'PENSIONER', 'BENEFICIARY'], capabilities: ['fund_membership_identification', 'benefit_statement_navigation', 'retirement_claim_preparation', 'withdrawal_claim_preparation', 'death_benefit_claim_preparation', 'funeral_benefit_navigation', 'pensioner_record_update_navigation', 'claim_status_tracking'] },
  { id: 'DEPENDANT_AND_BENEFICIARY_SUPPORT', label: 'Dependants and beneficiaries', lifecycle: ['BENEFICIARY'], capabilities: ['beneficiary_document_checklist', 'relationship_evidence_preparation', 'dependant_pension_navigation', 'unclaimed_benefit_navigation', 'claim_status_tracking'] }
]);

export const PUBLIC_SERVICE_AUTHORITIES = freezeList([
  { id: 'DPSA', label: 'Department of Public Service and Administration', owns: ['public_service_norms_and_standards', 'public_service_policy_and_guidance'], systemOfRecord: false },
  { id: 'EMPLOYING_DEPARTMENT_HR', label: 'Employing department or employer HR', owns: ['employment_record', 'leave_record', 'personnel_decision', 'employment_case'], systemOfRecord: true },
  { id: 'EMPLOYER_PAYROLL', label: 'Employer payroll authority', owns: ['payroll_record', 'payslip', 'salary_payment'], systemOfRecord: true },
  { id: 'NATIONAL_TREASURY_TRANSVERSAL_SYSTEMS', label: 'National Treasury transversal payroll systems', owns: ['PERSAL_OR_PERSOL_PAYROLL_DATA'], systemOfRecord: true },
  { id: 'GPAA', label: 'Government Pensions Administration Agency', owns: ['administered_pension_and_benefit_claims'], systemOfRecord: true },
  { id: 'GEPF', label: 'Government Employees Pension Fund', owns: ['GEPF_membership_and_benefit_rules'], systemOfRecord: true },
  { id: 'PSCBC_AND_BARGAINING_COUNCILS', label: 'Public service and applicable sector bargaining councils', owns: ['applicable_collective_agreements'], systemOfRecord: true },
  { id: 'PSC', label: 'Public Service Commission', owns: ['public_service_oversight_and_applicable_grievance_functions'], systemOfRecord: true },
  { id: 'EMPLOYER_SPECIFIC_AUTHORITY', label: 'Employer-specific HR, payroll or pension authority', owns: ['framework_specific_records_and_decisions'], systemOfRecord: true }
]);

export const PUBLIC_SERVICE_FRAMEWORK_PROFILES = freezeList([
  { id: 'PUBLIC_SERVICE_ACT_OR_APPLICABLE_STATUTE', label: 'Public Service Act and applicable legislation', requiresEmployerAndOccupationResolution: true },
  { id: 'MUNICIPAL_EMPLOYMENT_FRAMEWORK', label: 'Municipal employment framework and applicable collective agreements', requiresEmployerAndOccupationResolution: true },
  { id: 'ENTITY_SPECIFIC_EMPLOYMENT_FRAMEWORK', label: 'Public entity or component framework', requiresEmployerAndOccupationResolution: true },
  { id: 'SERVICE_SPECIFIC_EMPLOYMENT_AND_PENSION_FRAMEWORK', label: 'Uniformed-service employment and pension framework', requiresEmployerAndOccupationResolution: true },
  { id: 'EMPLOYER_SPECIFIC_FRAMEWORK', label: 'Employer-specific framework', requiresEmployerAndOccupationResolution: true }
]);

export const PUBLIC_SERVICE_INTEGRATION_STATES = Object.freeze([
  'NOT_ASSESSED',
  'OFFICIAL_GUIDANCE_ONLY',
  'OFFICIAL_PORTAL_HANDOFF',
  'DIRECT_READ_ONLY_PENDING_AUTHORITY',
  'DIRECT_WRITE_REQUIRES_EXPLICIT_APPROVAL',
  'LIVE_VERIFIED',
  'DISABLED'
]);

const byId = (items) => new Map(items.map((item) => [item.id, item]));

const STAGES = byId(PUBLIC_SERVICE_LIFECYCLE_STAGES);
const EMPLOYERS = byId(PUBLIC_SERVICE_EMPLOYER_FAMILIES);
const FRAMEWORKS = byId(PUBLIC_SERVICE_FRAMEWORK_PROFILES);

export function resolvePublicServiceContext(input = {}) {
  const lifecycleStage = STAGES.get(String(input.lifecycleStage || '').trim().toUpperCase());
  const employerFamily = EMPLOYERS.get(String(input.employerFamily || '').trim().toUpperCase());
  if (!lifecycleStage || !employerFamily) {
    return { ok: false, code: 'PUBLIC_SERVICE_CONTEXT_INCOMPLETE', missing: [
      ...(!lifecycleStage ? ['lifecycleStage'] : []),
      ...(!employerFamily ? ['employerFamily'] : [])
    ] };
  }
  const framework = FRAMEWORKS.get(employerFamily.frameworkProfile);
  return {
    ok: true,
    context: Object.freeze({
      lifecycleStage: lifecycleStage.id,
      employerFamily: employerFamily.id,
      frameworkProfile: framework.id,
      requiresEmployerAndOccupationResolution: framework.requiresEmployerAndOccupationResolution,
      authorityResolutionRequired: true,
      integrationState: 'NOT_ASSESSED'
    })
  };
}

export function getPublicServiceCapabilityGroup(groupId) {
  const id = String(groupId || '').trim().toUpperCase();
  return PUBLIC_SERVICE_CAPABILITY_GROUPS.find((group) => group.id === id) || null;
}

export function listPublicServiceCapabilityGroupsForStage(stageId) {
  const stage = String(stageId || '').trim().toUpperCase();
  if (!STAGES.has(stage)) return [];
  return PUBLIC_SERVICE_CAPABILITY_GROUPS.filter((group) => group.lifecycle.includes(stage));
}
