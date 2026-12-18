/**
 * Profession-adaptive operating profiles for the universal mrAI work engine.
 *
 * These profiles describe configurable workflows and boundaries. They are not
 * proof of provider connectivity, professional competence, or permission to
 * perform regulated work. The planner may propose setup; deterministic
 * capability adapters and scoped approvals are still required for execution.
 */

const freezeProfile = (profile) => Object.freeze({
  ...profile,
  practiceModels: Object.freeze([...profile.practiceModels]),
  setupAreas: Object.freeze([...profile.setupAreas]),
  workstreams: Object.freeze(profile.workstreams.map((item) => Object.freeze({
    ...item,
    records: Object.freeze([...item.records]),
    actions: Object.freeze([...item.actions])
  }))),
  dataClasses: Object.freeze(profile.dataClasses.map((item) => Object.freeze({ ...item }))),
  integrations: Object.freeze(profile.integrations.map((item) => Object.freeze({
    ...item,
    permissions: Object.freeze([...item.permissions])
  }))),
  professionalBoundaries: Object.freeze([...profile.professionalBoundaries])
});

export const PROFESSIONAL_OPERATING_PROFILES = Object.freeze([
  freezeProfile({
    id: 'industrial_psychology_practice',
    profession: 'Industrial psychologist',
    domain: 'professional_services',
    practiceModels: ['SOLO', 'SMALL_PRACTICE', 'MULTI_PRACTITIONER', 'CORPORATE_CONSULTANCY'],
    setupAreas: [
      'practice_identity_and_services', 'client_intake_and_consent',
      'appointments_and_capacity', 'assessment_workflow_tracking',
      'corporate_client_engagements', 'documents_and_reports',
      'billing_and_reconciliation', 'team_and_supervision',
      'records_retention_and_access', 'referrals_and_growth'
    ],
    workstreams: [
      { id: 'enquiries_intake', name: 'Enquiries and client intake', records: ['enquiry', 'client_profile', 'consent_record'], actions: ['capture_enquiry', 'request_consent', 'schedule_intake'] },
      { id: 'appointments', name: 'Appointments and capacity', records: ['appointment', 'availability', 'attendance'], actions: ['check_availability', 'prepare_booking', 'send_reminder'] },
      { id: 'assessment_operations', name: 'Assessment operations', records: ['assessment_request', 'assessment_session', 'instrument_authorisation', 'completion_status'], actions: ['schedule_assessment', 'track_completion', 'request_human_review'] },
      { id: 'corporate_engagements', name: 'Corporate client engagements', records: ['client_organisation', 'engagement', 'deliverable', 'milestone'], actions: ['open_engagement', 'assign_work', 'track_deliverables', 'prepare_status_report'] },
      { id: 'reports_and_documents', name: 'Reports and documents', records: ['document', 'document_version', 'review_record', 'release_approval'], actions: ['prepare_document', 'request_professional_review', 'record_release_approval'] },
      { id: 'practice_finance', name: 'Practice administration and billing', records: ['quote', 'invoice', 'payment_claim', 'reconciliation_record'], actions: ['prepare_quote', 'prepare_invoice', 'track_payment', 'reconcile_evidence'] },
      { id: 'team_operations', name: 'Team and supervision coordination', records: ['team_member', 'delegation', 'supervision_session', 'handover'], actions: ['assign_administration', 'request_supervision', 'record_handover'] }
    ],
    dataClasses: [
      { id: 'public_practice_information', sensitivity: 'PUBLIC', defaultAccess: 'PUBLIC' },
      { id: 'business_administration', sensitivity: 'CONFIDENTIAL', defaultAccess: 'OWNER_AND_EXPLICIT_DELEGATES' },
      { id: 'client_identity_and_contact', sensitivity: 'RESTRICTED_CLIENT', defaultAccess: 'ASSIGNED_PRACTITIONER_ONLY' },
      { id: 'assessment_material_and_results', sensitivity: 'HIGHLY_RESTRICTED_PROFESSIONAL', defaultAccess: 'AUTHORISED_QUALIFIED_PRACTITIONER_ONLY' },
      { id: 'clinical_or_professional_reports', sensitivity: 'HIGHLY_RESTRICTED_PROFESSIONAL', defaultAccess: 'AUTHOR_AND_APPROVED_REVIEWERS_ONLY' }
    ],
    integrations: [
      { id: 'calendar', optional: true, permissions: ['availability.read', 'events.create_with_approval'] },
      { id: 'email', optional: true, permissions: ['messages.read_if_selected', 'drafts.create', 'messages.send_with_approval'] },
      { id: 'document_storage', optional: true, permissions: ['files.read_if_selected', 'files.create', 'files.share_with_approval'] },
      { id: 'accounting', optional: true, permissions: ['invoices.prepare', 'payments.read_if_selected', 'reconciliation.read_if_selected'] },
      { id: 'video_meetings', optional: true, permissions: ['meetings.create_with_approval'] }
    ],
    professionalBoundaries: [
      'mrAI coordinates practice administration; it does not practise psychology.',
      'Only an appropriately qualified and authorised professional selects, administers, scores, interprets or signs off assessments and professional opinions.',
      'mrAI must not recommend an assessment instrument or interpret results as professional advice.',
      'Client records, assessment materials and reports require purpose-limited, least-privilege access and auditable disclosure approval.',
      'Consent, applicable professional rules and South African privacy obligations must be confirmed by the practitioner; the profile is not legal or regulatory advice.',
      'Administrative delegation never grants access to restricted client or assessment records by default.'
    ]
  }),
  freezeProfile({
    id: 'construction_project_practice',
    profession: 'Construction and built-environment practice',
    domain: 'project_delivery',
    practiceModels: ['SOLE_PRACTITIONER', 'CONTRACTOR', 'CONSULTANCY', 'MULTI_DISCIPLINARY_FIRM'],
    setupAreas: ['project_intake', 'scope_and_deliverables', 'programme_and_dependencies', 'site_diaries_and_evidence', 'procurement_and_suppliers', 'quality_review_and_signoff', 'commercial_administration', 'team_and_subcontractors'],
    workstreams: [
      { id: 'project_controls', name: 'Project controls', records: ['project', 'work_package', 'milestone', 'dependency'], actions: ['plan_work', 'assign_owner', 'track_variance'] },
      { id: 'site_operations', name: 'Site operations', records: ['site_diary', 'instruction', 'photo_evidence', 'inspection'], actions: ['capture_site_update', 'request_inspection', 'escalate_blocker'] },
      { id: 'procurement', name: 'Procurement and suppliers', records: ['requisition', 'quote', 'purchase_order', 'delivery'], actions: ['request_quotes', 'compare_submissions', 'track_delivery'] }
    ],
    dataClasses: [{ id: 'project_records', sensitivity: 'CONFIDENTIAL', defaultAccess: 'PROJECT_MEMBERS_BY_ROLE' }, { id: 'commercial_records', sensitivity: 'RESTRICTED_COMMERCIAL', defaultAccess: 'EXPLICIT_COMMERCIAL_AUTHORITY' }],
    integrations: [{ id: 'calendar', optional: true, permissions: ['availability.read', 'events.create_with_approval'] }, { id: 'document_storage', optional: true, permissions: ['files.read_if_selected', 'files.create', 'files.share_with_approval'] }, { id: 'accounting', optional: true, permissions: ['invoices.prepare', 'payments.read_if_selected'] }],
    professionalBoundaries: ['mrAI coordinates records and workflows but does not provide engineering design, certify compliance, approve safety, or replace competent-person sign-off.', 'Technical calculations and regulated professional decisions remain with appropriately qualified people.']
  }),
  freezeProfile({
    id: 'academic_research_practice',
    profession: 'Academic and research team',
    domain: 'research',
    practiceModels: ['INDIVIDUAL_RESEARCHER', 'SUPERVISED_STUDENT', 'RESEARCH_GROUP', 'INSTITUTIONAL_PROGRAMME'],
    setupAreas: ['research_question_and_protocol', 'literature_and_sources', 'ethics_and_permissions', 'study_work_packages', 'data_management', 'analysis_workflow', 'supervision_and_review', 'outputs_and_publication'],
    workstreams: [
      { id: 'research_design', name: 'Research design and governance', records: ['protocol', 'ethics_submission', 'approval_record', 'amendment'], actions: ['draft_protocol', 'track_ethics_review', 'record_approval'] },
      { id: 'research_delivery', name: 'Research delivery', records: ['work_package', 'dataset_reference', 'analysis_run', 'research_output'], actions: ['assign_work', 'track_progress', 'prepare_review_pack'] },
      { id: 'publication', name: 'Outputs and publication', records: ['manuscript', 'review', 'submission', 'publication'], actions: ['coordinate_review', 'prepare_submission_pack', 'track_decision'] }
    ],
    dataClasses: [{ id: 'research_administration', sensitivity: 'CONFIDENTIAL', defaultAccess: 'RESEARCH_TEAM_BY_ROLE' }, { id: 'participant_data', sensitivity: 'RESTRICTED_RESEARCH', defaultAccess: 'APPROVED_PROTOCOL_ACCESS_ONLY' }],
    integrations: [{ id: 'calendar', optional: true, permissions: ['availability.read', 'events.create_with_approval'] }, { id: 'document_storage', optional: true, permissions: ['files.read_if_selected', 'files.create', 'files.share_with_approval'] }],
    professionalBoundaries: ['mrAI coordinates research operations but does not fabricate evidence, data, citations or findings.', 'Human researchers retain responsibility for methodology, ethics, interpretation, authorship and publication approval.']
  }),
  freezeProfile({
    id: 'rental_property_operations',
    profession: 'Rental property operator',
    domain: 'property_operations',
    practiceModels: ['SINGLE_PROPERTY_OWNER', 'PROPERTY_PORTFOLIO', 'PROPERTY_MANAGER', 'DEVELOPMENT_OPERATOR'],
    setupAreas: ['property_register', 'marketing_and_enquiries', 'viewings_and_applications', 'lease_administration', 'rent_and_deposit_tracking', 'maintenance_and_inspections', 'supplier_coordination', 'owner_reporting'],
    workstreams: [
      { id: 'tenant_lifecycle', name: 'Tenant lifecycle administration', records: ['property', 'enquiry', 'viewing', 'application', 'lease_record'], actions: ['coordinate_viewing', 'track_application', 'prepare_lease_pack'] },
      { id: 'property_care', name: 'Maintenance and inspections', records: ['maintenance_request', 'supplier_job', 'inspection', 'evidence'], actions: ['log_request', 'assign_supplier', 'track_completion'] },
      { id: 'rent_operations', name: 'Rent and owner reporting', records: ['rent_schedule', 'invoice', 'payment_evidence', 'owner_statement'], actions: ['prepare_invoice', 'track_claimed_payment', 'reconcile_payment_evidence', 'prepare_statement'] }
    ],
    dataClasses: [{ id: 'tenant_personal_data', sensitivity: 'RESTRICTED_PERSONAL', defaultAccess: 'PROPERTY_TEAM_BY_ROLE' }, { id: 'financial_records', sensitivity: 'RESTRICTED_FINANCIAL', defaultAccess: 'EXPLICIT_FINANCIAL_AUTHORITY' }],
    integrations: [{ id: 'calendar', optional: true, permissions: ['availability.read', 'events.create_with_approval'] }, { id: 'document_storage', optional: true, permissions: ['files.read_if_selected', 'files.create', 'files.share_with_approval'] }, { id: 'accounting', optional: true, permissions: ['invoices.prepare', 'payments.read_if_selected'] }],
    professionalBoundaries: ['mrAI coordinates property administration but does not provide legal, tax, investment or financial advice.', 'A tenant or owner statement is not proof of cleared payment; payment status must be reconciled against trusted evidence.']
  })
].map(Object.freeze));

const PROFILE_BY_ID = new Map(PROFESSIONAL_OPERATING_PROFILES.map((profile) => [profile.id, profile]));

export function getProfessionalOperatingProfile(profileId) {
  return PROFILE_BY_ID.get(profileId) ?? null;
}

/**
 * Build a setup proposal from a selected profile and declared practice model.
 * This is planning output only: no account connection, invitation, message,
 * booking, disclosure, invoice issue, or other external action is performed.
 */
export function buildProfessionalOperatingBlueprint({ profileId, practiceModel, practiceName = null } = {}) {
  const profile = getProfessionalOperatingProfile(profileId);
  if (!profile) return { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' };
  if (typeof practiceModel !== 'string' || !profile.practiceModels.includes(practiceModel)) {
    return { ok: false, code: 'UNSUPPORTED_PRACTICE_MODEL' };
  }
  if (practiceName !== null &&
      (typeof practiceName !== 'string' || !practiceName.trim() || practiceName.length > 160)) {
    return { ok: false, code: 'INVALID_PRACTICE_NAME' };
  }
  return {
    ok: true,
    mode: 'PROPOSAL_ONLY',
    profileId: profile.id,
    profession: profile.profession,
    practiceModel,
    practiceName: practiceName?.trim() || null,
    setupAreas: [...profile.setupAreas],
    workstreams: profile.workstreams.map((workstream) => ({
      id: workstream.id,
      name: workstream.name,
      records: [...workstream.records],
      actions: [...workstream.actions]
    })),
    optionalIntegrations: profile.integrations.map((integration) => ({
      id: integration.id,
      permissions: [...integration.permissions]
    })),
    dataClasses: profile.dataClasses.map((dataClass) => ({ ...dataClass })),
    professionalBoundaries: [...profile.professionalBoundaries],
    requiresOwnerReview: true,
    externalActionsPerformed: false
  };
}
