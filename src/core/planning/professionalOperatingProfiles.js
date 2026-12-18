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
    actions: Object.freeze([...item.actions]),
    requiresReview: item.requiresReview === true,
    dependsOn: Object.freeze([...(item.dependsOn || [])])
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
      { id: 'reports_and_documents', name: 'Reports and documents', requiresReview: true, records: ['document', 'document_version', 'review_record', 'release_approval'], actions: ['prepare_document', 'request_professional_review', 'record_release_approval'] },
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
      { id: 'site_operations', name: 'Site operations', dependsOn: ['project_controls'], records: ['site_diary', 'instruction', 'photo_evidence', 'inspection'], actions: ['capture_site_update', 'request_inspection', 'escalate_blocker'] },
      { id: 'procurement', name: 'Procurement and suppliers', dependsOn: ['project_controls'], records: ['requisition', 'quote', 'purchase_order', 'delivery'], actions: ['request_quotes', 'compare_submissions', 'track_delivery'] }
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
  }),

  ...[
    {
      id: 'law_practice', profession: 'Lawyer', domain: 'regulated_professional_services',
      practiceModels: ['SOLE_PRACTITIONER', 'SMALL_FIRM', 'MULTI_PARTNER_FIRM', 'IN_HOUSE_TEAM'],
      setupAreas: ['matter_intake_and_conflicts', 'client_identity_and_mandates', 'matter_plans_and_deadlines', 'court_and_filing_calendar', 'document_and_version_control', 'billing_and_trust_accounting_workflows', 'delegation_and_supervision', 'closure_and_retention'],
      workstreams: [
        ['matter_intake', 'Matter intake and conflicts', ['prospective_client', 'conflict_check_record', 'engagement_mandate'], ['capture_enquiry', 'route_conflict_check_to_lawyer', 'prepare_engagement_pack']],
        ['matter_delivery', 'Matter and deadline management', ['matter', 'work_item', 'limitation_date', 'hearing_event'], ['open_matter', 'assign_work', 'track_deadlines', 'escalate_overdue']],
        ['documents_billing', 'Documents and billing administration', ['document_version', 'review_record', 'fee_note', 'trust_ledger_reference'], ['prepare_document_pack', 'request_lawyer_review', 'prepare_fee_note', 'reconcile_ledger_evidence']]
      ],
      dataClasses: [['client_confidentiality', 'HIGHLY_RESTRICTED_CLIENT', 'ASSIGNED_LEGAL_TEAM_ONLY'], ['privileged_matter_material', 'LEGALLY_PRIVILEGED', 'EXPLICIT_MATTER_AUTHORITY_ONLY'], ['firm_administration', 'CONFIDENTIAL', 'FIRM_ROLE_BY_SCOPE']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI provides legal-practice administration only; it does not give legal advice, select legal strategy, interpret law or represent a client.', 'Only an authorised legal practitioner approves legal opinions, pleadings, filings, settlements and client-facing legal advice.', 'Client confidentiality, privilege, trust-account controls and professional conduct obligations require practitioner-defined safeguards and review.']
    },
    {
      id: 'chartered_accountancy_practice', profession: 'CA / Chartered accountant', domain: 'regulated_professional_services',
      practiceModels: ['SOLE_PRACTITIONER', 'ACCOUNTING_PRACTICE', 'AUDIT_FIRM', 'CORPORATE_FINANCE_TEAM'],
      setupAreas: ['client_onboarding_and_engagements', 'accounting_periods_and_close', 'bookkeeping_work_queues', 'tax_and_statutory_deadline_tracking', 'audit_evidence_and_review', 'payroll_administration', 'billing_and_wip', 'quality_control_and_signoff'],
      workstreams: [
        ['client_accounts', 'Client accounts and close', ['client_entity', 'accounting_period', 'reconciliation_task', 'close_checklist'], ['open_period', 'assign_reconciliation', 'track_close']],
        ['tax_compliance', 'Tax and statutory administration', ['filing_obligation', 'supporting_document', 'submission_receipt'], ['track_due_date', 'prepare_support_pack', 'record_verified_receipt']],
        ['assurance', 'Assurance and evidence workflow', ['engagement', 'audit_request', 'evidence_item', 'review_note'], ['issue_evidence_request', 'track_evidence', 'route_review']]
      ],
      dataClasses: [['client_financial_data', 'HIGHLY_RESTRICTED_FINANCIAL', 'ASSIGNED_CLIENT_TEAM_ONLY'], ['tax_identity_data', 'RESTRICTED_PERSONAL', 'AUTHORISED_TAX_TEAM_ONLY'], ['audit_evidence', 'RESTRICTED_ASSURANCE', 'ENGAGEMENT_SCOPE_ONLY']],
      integrations: ['accounting', 'document_storage', 'calendar', 'email'],
      boundaries: ['mrAI coordinates accounting workflows and evidence; it does not provide tax, audit, investment or accounting opinions.', 'A qualified practitioner approves accounting treatments, tax positions, assurance conclusions, statutory submissions and sign-offs.', 'Never represent a prepared return or draft report as filed, audited or approved without authoritative evidence.']
    },
    {
      id: 'medical_practice_administration', profession: 'Doctor / Medical practice', domain: 'regulated_healthcare_administration',
      practiceModels: ['SOLO_PRACTITIONER', 'GROUP_PRACTICE', 'SPECIALIST_ROOMS', 'MULTI_SITE_PRACTICE'],
      setupAreas: ['practice_setup_and_services', 'patient_registration_and_consent', 'appointments_and_rosters', 'referrals_and_document_requests', 'billing_and_claims_administration', 'staff_and_room_operations', 'records_access_and_retention', 'complaints_and_followups'],
      workstreams: [
        ['patient_admin', 'Patient administration', ['patient_identity_reference', 'consent_record', 'administrative_request'], ['capture_registration', 'record_consent_status', 'route_patient_request']],
        ['appointments_referrals', 'Appointments and referrals', ['appointment', 'referral_record', 'attendance'], ['coordinate_booking', 'track_referral_receipt', 'send_approved_reminder']],
        ['practice_accounts', 'Practice accounts administration', ['account_item', 'claim_pack', 'payment_reconciliation_reference'], ['prepare_account_pack', 'track_claim_status', 'reconcile_payment_evidence']]
      ],
      dataClasses: [['patient_identifiers', 'SPECIAL_PERSONAL_HEALTH', 'ASSIGNED_CARE_TEAM_ONLY'], ['clinical_records', 'HIGHLY_RESTRICTED_HEALTH', 'AUTHORISED_CARE_PROFESSIONAL_ONLY'], ['practice_admin', 'CONFIDENTIAL', 'ADMIN_ROLE_MINIMUM_NECESSARY']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI handles administrative coordination only; it does not triage, diagnose, prescribe, recommend treatment or make clinical decisions.', 'Clinical records are excluded from general assistant and administrative access unless a lawful, purpose-limited permission explicitly allows it.', 'A qualified clinician remains responsible for clinical content, patient care, referrals and professional sign-off; emergencies must be directed to emergency services.']
    },
    {
      id: 'estate_agency_operations', profession: 'Estate agent / Property agency', domain: 'property_services',
      practiceModels: ['SOLE_AGENT', 'SMALL_AGENCY', 'MULTI_BRANCH_AGENCY', 'PROPERTY_LETTINGS_TEAM'],
      setupAreas: ['mandates_and_listing_intake', 'property_media_and_documents', 'seller_buyer_tenant_leads', 'viewings_and_feedback', 'offers_and_transaction_milestones', 'compliance_document_checklists', 'commission_and_pipeline_tracking', 'aftercare'],
      workstreams: [
        ['property_mandates', 'Property mandates and listings', ['property', 'mandate', 'listing_asset', 'compliance_check'], ['capture_mandate', 'prepare_listing', 'track_required_documents']],
        ['lead_viewings', 'Leads and viewings', ['lead', 'buyer_requirement', 'viewing', 'feedback'], ['route_lead', 'schedule_viewing', 'capture_feedback']],
        ['transactions', 'Offers and transaction coordination', ['offer_record', 'condition_milestone', 'transfer_milestone', 'commission_record'], ['track_offer_status', 'chase_milestone', 'prepare_commission_statement']]
      ],
      dataClasses: [['consumer_identity', 'RESTRICTED_PERSONAL', 'ASSIGNED_AGENT_ONLY'], ['mandate_and_transaction', 'CONFIDENTIAL_COMMERCIAL', 'TRANSACTION_TEAM_BY_ROLE']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI coordinates listings and transaction administration; it does not provide legal, valuation, credit or investment advice.', 'Mandates, disclosures, offers and transaction documents require review and approval by the responsible authorised person.', 'Do not expose buyer, seller or tenant personal information across unrelated mandates.']
    },
    {
      id: 'trades_service_business', profession: 'Tradesperson / Trade contractor', domain: 'field_service_operations',
      practiceModels: ['SOLE_TRADESPERSON', 'SMALL_CREW', 'TRADE_CONTRACTOR', 'MULTI_TRADE_COMPANY'],
      setupAreas: ['service_catalogue_and_coverage', 'customer_enquiries', 'site_visits_and_photos', 'quotes_and_approvals', 'job_cards_and_scheduling', 'materials_and_suppliers', 'completion_evidence_and_certificates', 'invoicing_and_warranty_followup'],
      workstreams: [
        ['jobs_quotes', 'Enquiries, site visits and quotes', ['service_request', 'site_visit', 'photo_evidence', 'quote'], ['log_job', 'schedule_site_visit', 'prepare_quote']],
        ['field_delivery', 'Job cards and field delivery', ['job_card', 'crew_assignment', 'materials_request', 'completion_checklist'], ['assign_crew', 'track_materials', 'record_job_progress']],
        ['handover_billing', 'Completion and customer handover', ['completion_evidence', 'certificate_reference', 'invoice', 'warranty_record'], ['assemble_handover_pack', 'prepare_invoice', 'schedule_warranty_followup']]
      ],
      dataClasses: [['customer_contact', 'RESTRICTED_PERSONAL', 'ASSIGNED_JOB_TEAM'], ['site_security_information', 'RESTRICTED', 'JOB_SCOPE_ONLY'], ['commercial_records', 'CONFIDENTIAL', 'OWNER_AND_FINANCE_ROLES']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI coordinates jobs and records but does not perform trade work, certify installations, issue certificates of compliance or approve safety.', 'Only appropriately qualified and authorised people inspect, test, certify and sign off regulated work.', 'Quotes, materials and external commitments require the responsible owner’s approval.']
    },
    {
      id: 'tutoring_education_practice', profession: 'Tutor / Education provider', domain: 'education_services',
      practiceModels: ['INDEPENDENT_TUTOR', 'TUTORING_CENTRE', 'ONLINE_TUTORING_TEAM', 'LEARNING_PROGRAMME'],
      setupAreas: ['subjects_and_learning_offers', 'learner_and_guardian_onboarding', 'baseline_and_learning_goals', 'lesson_timetables', 'learning_materials', 'attendance_and_progress_records', 'fees_and_bursaries', 'safeguarding_and_communications'],
      workstreams: [
        ['learner_onboarding', 'Learner and guardian onboarding', ['learner_profile', 'guardian_contact', 'consent_record', 'learning_goal'], ['register_learner', 'record_guardian_consent', 'set_learning_goal']],
        ['lesson_delivery', 'Lessons and attendance', ['lesson_plan', 'timetable_event', 'attendance_record', 'learning_resource'], ['prepare_lesson', 'schedule_session', 'record_attendance']],
        ['progress_reporting', 'Progress and family communication', ['progress_observation', 'assessment_record', 'guardian_update'], ['record_observation', 'prepare_progress_update', 'request_tutor_review']]
      ],
      dataClasses: [['learner_identity', 'RESTRICTED_CHILD_PERSONAL', 'ASSIGNED_EDUCATOR_ONLY'], ['learning_records', 'CONFIDENTIAL_EDUCATION', 'LEARNER_TEAM_BY_ROLE'], ['guardian_records', 'RESTRICTED_PERSONAL', 'AUTHORISED_GUARDIAN_WORKFLOW']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI supports learning administration; it does not replace teacher judgement, diagnose learning conditions or guarantee educational outcomes.', 'Child data and guardian communications require appropriate consent, safeguarding controls and restricted access.', 'Educators approve learner assessments, progress conclusions and communications about sensitive concerns.']
    },
    {
      id: 'recruitment_agency_operations', profession: 'Recruiter / Recruitment practice', domain: 'employment_services',
      practiceModels: ['INDEPENDENT_RECRUITER', 'SPECIALIST_AGENCY', 'IN_HOUSE_TALENT_TEAM', 'EXECUTIVE_SEARCH'],
      setupAreas: ['client_vacancy_intake', 'candidate_consent_and_profiles', 'role_requirements_and_shortlists', 'interview_coordination', 'reference_check_workflows', 'client_updates', 'placement_milestones', 'fee_and_pipeline_tracking'],
      workstreams: [
        ['vacancy_delivery', 'Vacancies and role delivery', ['client_account', 'vacancy', 'role_criteria', 'shortlist'], ['capture_vacancy', 'structure_criteria', 'prepare_shortlist_for_human_review']],
        ['candidate_pipeline', 'Candidate pipeline', ['candidate_profile', 'consent_record', 'application', 'communication_log'], ['capture_candidate', 'record_consent', 'coordinate_application']],
        ['interviews_placement', 'Interviews and placement', ['interview_event', 'reference_request', 'offer_milestone', 'placement_record'], ['coordinate_interview', 'track_reference', 'record_client_decision']]
      ],
      dataClasses: [['candidate_personal_data', 'RESTRICTED_PERSONAL', 'CONSENTED_RECRUITMENT_TEAM_ONLY'], ['client_vacancy_data', 'CONFIDENTIAL_COMMERCIAL', 'ASSIGNED_CLIENT_TEAM'], ['reference_material', 'RESTRICTED_CONFIDENTIAL', 'EXPLICIT_CASE_AUTHORITY']],
      integrations: ['calendar', 'document_storage', 'email'],
      boundaries: ['mrAI coordinates recruitment administration; it does not make hiring decisions, infer protected traits or guarantee candidate suitability.', 'Candidate data use, sharing and retention require a clear lawful purpose and appropriate consent or other valid basis.', 'Shortlists and reference summaries require human review; clients retain hiring authority.']
    },
    {
      id: 'architecture_practice', profession: 'Architect', domain: 'regulated_design_services',
      practiceModels: ['SOLE_PRACTITIONER', 'SMALL_STUDIO', 'ARCHITECTURE_FIRM', 'MULTI_DISCIPLINARY_CONSULTANCY'],
      setupAreas: ['client_brief_and_appointment', 'site_and_survey_records', 'design_stage_deliverables', 'drawing_register_and_revisions', 'consultant_coordination', 'authority_submission_tracking', 'site_queries_and_instructions', 'fees_and_project_closeout'],
      workstreams: [
        ['brief_design', 'Client brief and design stages', ['client_brief', 'project_stage', 'design_decision', 'deliverable'], ['capture_brief', 'plan_stage', 'track_client_decision']],
        ['drawing_control', 'Drawing and revision control', ['drawing_register', 'revision', 'transmittal', 'review_comment'], ['register_drawing', 'prepare_transmittal', 'track_review']],
        ['consultants_site', 'Consultants and site coordination', ['consultant_package', 'site_query', 'instruction', 'authority_receipt'], ['assign_consultant_action', 'track_site_query', 'record_submission_receipt']]
      ],
      dataClasses: [['client_project_files', 'CONFIDENTIAL', 'PROJECT_TEAM_BY_ROLE'], ['design_and_ip', 'RESTRICTED_COMMERCIAL', 'EXPLICIT_PROJECT_AUTHORITY']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI manages project coordination and document control; it does not produce certified architectural design, determine code compliance or approve construction safety.', 'Registered professionals retain responsibility for design, statutory submissions, inspections and professional sign-off.', 'Never treat an uploaded drawing or draft as an approved construction issue without recorded human approval.']
    },
    {
      id: 'beauty_wellness_business', profession: 'Beauty / Personal-care professional', domain: 'personal_care_services',
      practiceModels: ['SOLO_PRACTITIONER', 'SALON', 'MOBILE_SERVICE', 'MULTI_BRANCH_STUDIO'],
      setupAreas: ['service_menu_and_pricing', 'client_preferences_and_consent', 'booking_and_staff_rosters', 'stock_and_supplier_orders', 'treatment_room_readiness', 'aftercare_followups', 'loyalty_and_marketing', 'daily_sales_and_expenses'],
      workstreams: [
        ['client_bookings', 'Client bookings and service delivery', ['client_contact', 'booking', 'service_record', 'consent_record'], ['book_service', 'record_preference_with_consent', 'send_reminder']],
        ['stock_operations', 'Stock and supplier operations', ['stock_item', 'reorder_level', 'supplier_order', 'delivery_record'], ['check_stock', 'prepare_reorder', 'track_delivery']],
        ['client_retention', 'Aftercare and client retention', ['aftercare_template', 'followup_event', 'campaign'], ['prepare_aftercare_message', 'schedule_followup', 'prepare_campaign']]
      ],
      dataClasses: [['client_contact_and_preferences', 'RESTRICTED_PERSONAL', 'ASSIGNED_SERVICE_TEAM'], ['sensitive_service_notes', 'RESTRICTED_SENSITIVE', 'PRACTITIONER_ONLY']],
      integrations: ['calendar', 'email', 'accounting'],
      boundaries: ['mrAI manages bookings and business administration; it does not diagnose skin or health conditions or recommend medical treatment.', 'Services involving health risks, regulated procedures or contraindications require qualified practitioner assessment and sign-off.', 'Marketing and use of client images or testimonials require explicit, recorded permission.']
    },
    {
      id: 'automotive_service_operations', profession: 'Automotive service / Repair professional', domain: 'vehicle_service_operations',
      practiceModels: ['MOBILE_MECHANIC', 'WORKSHOP', 'DEALERSHIP_SERVICE_TEAM', 'FLEET_MAINTENANCE_OPERATOR'],
      setupAreas: ['vehicle_and_customer_intake', 'booking_and_bay_capacity', 'diagnostic_job_cards', 'parts_and_supplier_tracking', 'quote_authorisation', 'repair_progress_and_quality_checks', 'handover_and_warranty', 'fleet_service_schedules'],
      workstreams: [
        ['vehicle_intake', 'Vehicle and customer intake', ['vehicle_record', 'customer_record', 'booking', 'condition_evidence'], ['register_vehicle', 'schedule_inspection', 'capture_condition']],
        ['repair_jobs', 'Repair jobs and parts', ['job_card', 'diagnostic_record', 'parts_request', 'customer_authorisation'], ['open_job_card', 'request_parts', 'request_quote_approval']],
        ['quality_handover', 'Quality checks and handover', ['inspection_checklist', 'road_test_record', 'handover_record', 'warranty_record'], ['track_checklist', 'prepare_handover', 'schedule_followup']]
      ],
      dataClasses: [['customer_and_vehicle_identity', 'RESTRICTED_PERSONAL', 'ASSIGNED_WORKSHOP_TEAM'], ['vehicle_security_and_location', 'RESTRICTED', 'JOB_SCOPE_ONLY']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI coordinates workshop operations but does not diagnose faults, certify roadworthiness or approve safety-critical repairs.', 'Qualified technicians make and sign off technical findings, repairs and roadworthiness decisions.', 'Customer approval is required before chargeable work or parts commitments.']
    },
    {
      id: 'cleaning_facility_operations', profession: 'Cleaning / Facilities operator', domain: 'field_service_operations',
      practiceModels: ['SOLO_CLEANER', 'SMALL_TEAM', 'CONTRACT_CLEANING_COMPANY', 'MULTI_SITE_FACILITIES_OPERATOR'],
      setupAreas: ['client_sites_and_service_scopes', 'site_assessments_and_quotes', 'staff_rosters_and_access', 'checklists_and_quality_inspections', 'chemicals_and_equipment_registers', 'incident_and_damage_logs', 'supplier_and_stock_control', 'contract_reviews_and_invoicing'],
      workstreams: [
        ['contracts_sites', 'Contracts and site setup', ['client_site', 'service_scope', 'site_access_instruction', 'service_schedule'], ['onboard_site', 'prepare_scope', 'schedule_service']],
        ['staff_quality', 'Staff deployment and quality', ['staff_roster', 'cleaning_checklist', 'inspection', 'corrective_action'], ['assign_shift', 'record_checklist', 'escalate_quality_issue']],
        ['safety_stock', 'Equipment, stock and incident administration', ['chemical_register', 'equipment_record', 'stock_order', 'incident_report'], ['track_stock', 'schedule_equipment_check', 'route_incident']]
      ],
      dataClasses: [['site_access_credentials', 'HIGHLY_RESTRICTED_SECURITY', 'AUTHORISED_ASSIGNED_STAFF_ONLY'], ['staff_records', 'RESTRICTED_PERSONAL', 'MANAGERIAL_ROLE_ONLY'], ['client_contracts', 'CONFIDENTIAL_COMMERCIAL', 'CONTRACT_TEAM']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI coordinates schedules, checklists and evidence; it does not certify hygiene, occupational safety or hazardous-substance compliance.', 'Site access details and alarm/security instructions must be disclosed only to specifically authorised personnel.', 'Chemical handling and incident response follow approved employer procedures and qualified safety guidance.']
    },
    {
      id: 'brokerage_practice', profession: 'Broker / Intermediary', domain: 'regulated_intermediary_services',
      practiceModels: ['INDEPENDENT_BROKER', 'BROKERAGE_FIRM', 'CORPORATE_BROKER_TEAM', 'ADMIN_SUPPORT_TEAM'],
      setupAreas: ['client_enquiries_and_consent', 'product_or_service_provider_register', 'needs_fact_find_workflow', 'document_collection', 'quotation_and_application_tracking', 'renewals_and_service_events', 'commission_reconciliation', 'complaints_and_disclosures'],
      workstreams: [
        ['client_servicing', 'Client servicing and records', ['client_profile', 'consent_record', 'service_request', 'disclosure_record'], ['capture_enquiry', 'record_consent', 'route_service_request']],
        ['application_pipeline', 'Quotation and application administration', ['provider_request', 'quotation_reference', 'application', 'provider_response'], ['prepare_information_pack', 'submit_with_approval', 'track_provider_response']],
        ['renewals_commissions', 'Renewals and commission operations', ['renewal_event', 'commission_statement', 'complaint_record'], ['schedule_renewal', 'reconcile_commission', 'escalate_complaint']]
      ],
      dataClasses: [['client_identity_and_finances', 'HIGHLY_RESTRICTED_PERSONAL_FINANCIAL', 'ASSIGNED_AUTHORISED_BROKER_ONLY'], ['provider_and_application_records', 'CONFIDENTIAL', 'CLIENT_CASE_SCOPE_ONLY']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI performs administrative coordination only; it does not provide financial, investment, insurance or credit advice or recommend products.', 'Only appropriately licensed and authorised intermediaries make regulated recommendations, conduct suitability work and approve disclosures.', 'Client instructions and provider submissions require action-specific approval and a traceable provider receipt.']
    },
    {
      id: 'it_services_operations', profession: 'IT professional / Technology services', domain: 'technology_operations',
      practiceModels: ['INDEPENDENT_CONSULTANT', 'MANAGED_SERVICE_PROVIDER', 'SOFTWARE_TEAM', 'INTERNAL_IT_DEPARTMENT'],
      setupAreas: ['service_catalogue_and_slas', 'client_and_asset_register', 'ticket_intake_and_triage', 'change_and_release_management', 'incident_and_problem_management', 'project_and_sprint_delivery', 'access_and_asset_lifecycle', 'billing_and_service_reporting'],
      workstreams: [
        ['service_desk', 'Service desk and requests', ['service_request', 'incident', 'service_level_target', 'resolution_record'], ['log_ticket', 'assign_owner', 'track_sla', 'prepare_update']],
        ['change_delivery', 'Change and release management', ['change_request', 'risk_review', 'release_record', 'rollback_plan'], ['prepare_change', 'request_approval', 'track_release']],
        ['assets_access', 'Assets and access administration', ['asset_record', 'access_request', 'approval_record', 'offboarding_checklist'], ['record_asset', 'route_access_request', 'track_offboarding']]
      ],
      dataClasses: [['customer_system_metadata', 'CONFIDENTIAL', 'ASSIGNED_TECHNICAL_TEAM'], ['credentials_and_secrets', 'SECRET', 'NEVER_EXPOSE_TO_ASSISTANT_OR_CHAT'], ['security_incident_evidence', 'HIGHLY_RESTRICTED_SECURITY', 'INCIDENT_RESPONSE_AUTHORITY_ONLY']],
      integrations: ['calendar', 'document_storage', 'email'],
      boundaries: ['mrAI coordinates IT work; it does not silently access systems, change production, disable controls or execute security-sensitive actions.', 'Credentials, private keys and secrets must never be requested in chat or stored in profile records.', 'Production changes, account access, data export and security response require explicit scoped approval and auditable execution.']
    },
    {
      id: 'driving_school_operations', profession: 'Driving school / Instructor', domain: 'training_and_mobility_services',
      practiceModels: ['INDEPENDENT_INSTRUCTOR', 'SMALL_DRIVING_SCHOOL', 'MULTI_INSTRUCTOR_SCHOOL', 'FLEET_TRAINING_OPERATOR'],
      setupAreas: ['learner_and_guardian_onboarding', 'instructor_and_vehicle_register', 'lesson_packages_and_bookings', 'vehicle_readiness_and_licence_records', 'lesson_progress_tracking', 'test_booking_administration', 'payments_and_receipts', 'safety_and_incident_reporting'],
      workstreams: [
        ['learner_enrolment', 'Learner enrolment and packages', ['learner_profile', 'guardian_consent', 'training_package', 'booking'], ['register_learner', 'record_consent', 'schedule_lesson']],
        ['instructor_fleet', 'Instructor and vehicle operations', ['instructor_record', 'vehicle_record', 'maintenance_event', 'availability'], ['assign_instructor', 'check_vehicle_schedule', 'track_maintenance']],
        ['training_progress', 'Lesson progress and test administration', ['lesson_record', 'competency_observation', 'test_booking_reference', 'payment_record'], ['record_lesson', 'prepare_progress_summary', 'track_test_booking']]
      ],
      dataClasses: [['learner_identity', 'RESTRICTED_PERSONAL', 'ASSIGNED_INSTRUCTOR_AND_ADMIN'], ['guardian_information', 'RESTRICTED_PERSONAL', 'AUTHORISED_GUARDIAN_WORKFLOW'], ['vehicle_and_safety_records', 'CONFIDENTIAL_OPERATIONAL', 'SCHOOL_MANAGEMENT_AND_INSTRUCTORS']],
      integrations: ['calendar', 'document_storage', 'email', 'accounting'],
      boundaries: ['mrAI manages school administration; it does not certify driving competence, guarantee a licence outcome or replace instructor judgement.', 'Only authorised instructors assess learner readiness and provide driving instruction.', 'Learner and guardian data, vehicle safety records and test arrangements require appropriate access controls and verified official booking channels.']
    },
    {
      id: "geology_geoscience_practice", profession: "Geologist / Geoscientist", domain: "earth_sciences",
      practiceModels: ["INDEPENDENT_GEOLOGIST","EXPLORATION_TEAM","ENVIRONMENTAL_CONSULTANCY","MINING_OR_ENERGY_OPERATOR"],
      setupAreas: ["project_and_site_intake","fieldwork_and_sampling_plans","mapping_and_geospatial_records","borehole_and_sample_register","laboratory_submissions_and_results","technical_report_versions","permits_and_land_access_tracking","client_and_project_billing"],
      workstreams: [["fieldwork","Fieldwork and sampling",["field_campaign","sampling_plan","sample_register","chain_of_custody"],["plan_fieldwork","assign_field_team","track_sample_transfer"]],["technical_delivery","Technical data and reports",["map_reference","geological_log","lab_result_reference","technical_report"],["organise_project_data","track_lab_results","prepare_report_pack"], true],["project_controls","Project and client controls",["project","milestone","risk","deliverable"],["track_milestones","record_project_risk","prepare_client_update"]]],
      dataClasses: [["geological_data","RESTRICTED_TECHNICAL","ASSIGNED_GEOLOGY_TEAM"],["site_and_land_access","CONFIDENTIAL_COMMERCIAL","PROJECT_AUTHORITY_ONLY"]],
      integrations: ["document_storage","calendar","email","accounting"],
      boundaries: ["mrAI coordinates fieldwork and records; it does not certify reserves, resources, geotechnical safety or environmental compliance.","Qualified geoscientists approve interpretations, technical reports and professional sign-off.","Sampling provenance, chain of custody, land access and sensitive site data require controlled records."]
    },
    {
      id: "accounting_practice", profession: "Accountant / Accounting practice", domain: "professional_finance_services",
      practiceModels: ["BOOKKEEPER_OR_ACCOUNTANT","SMALL_ACCOUNTING_PRACTICE","OUTSOURCED_FINANCE_TEAM","IN_HOUSE_FINANCE_DEPARTMENT"],
      setupAreas: ["client_and_entity_onboarding","chart_of_accounts_and_periods","bookkeeping_work_queues","bank_and_control_account_reconciliations","management_accounts_and_reporting","tax_deadline_tracking","payroll_administration","billing_and_wip"],
      workstreams: [["bookkeeping","Bookkeeping and reconciliations",["client_entity","accounting_period","transaction_batch","reconciliation"],["capture_source_documents","assign_reconciliation","track_unmatched_items"]],["period_close","Month-end and year-end close",["close_checklist","journal_support_pack","review_note","close_status"],["prepare_close_pack","route_journal_for_review","track_close"], true],["client_service","Client service and compliance administration",["client_request","filing_deadline","submission_receipt","invoice"],["track_client_request","prepare_support_pack","record_verified_receipt"]]],
      dataClasses: [["client_financial_records","HIGHLY_RESTRICTED_FINANCIAL","ASSIGNED_CLIENT_TEAM_ONLY"],["payroll_and_identity","RESTRICTED_PERSONAL_FINANCIAL","AUTHORISED_PAYROLL_TEAM"]],
      integrations: ["accounting","document_storage","calendar","email"],
      boundaries: ["mrAI coordinates bookkeeping and finance administration; it does not provide accounting, tax, investment or financial advice.","Qualified accountants approve accounting treatments, tax positions, financial statements and statutory submissions.","Never mark a filing or payment complete without authoritative submission or settlement evidence."]
    },
    {
      id: "audit_assurance_practice", profession: "Auditor / Assurance practice", domain: "regulated_assurance_services",
      practiceModels: ["INDEPENDENT_AUDITOR","SMALL_AUDIT_FIRM","MULTI_PARTNER_AUDIT_FIRM","INTERNAL_AUDIT_DEPARTMENT"],
      setupAreas: ["engagement_acceptance_and_independence","audit_planning_and_materiality_records","risk_and_control_registers","evidence_requests_and_chain_of_custody","sampling_and_workpaper_index","review_notes_and_clearance","quality_management","report_release_and_retention"],
      workstreams: [["engagement_planning","Engagement planning and independence",["audit_engagement","independence_declaration","audit_plan","risk_assessment"],["open_engagement","track_independence_declaration","prepare_planning_pack"]],["evidence","Evidence and workpapers",["evidence_request","evidence_item","workpaper_reference","chain_of_custody"],["issue_evidence_request","track_evidence_receipt","index_workpaper"]],["review_reporting","Review and reporting",["review_note","clearance_record","audit_report_version","release_approval"],["route_review_note","track_clearance","request_partner_signoff"], true]],
      dataClasses: [["audit_evidence","HIGHLY_RESTRICTED_ASSURANCE","ENGAGEMENT_TEAM_ONLY"],["independence_and_quality","RESTRICTED_PROFESSIONAL","AUTHORISED_QUALITY_REVIEWERS"]],
      integrations: ["document_storage","calendar","email","accounting"],
      boundaries: ["mrAI coordinates audit administration and evidence; it does not perform an audit, determine assurance conclusions or issue an audit opinion.","Only an appropriately authorised auditor signs audit reports and assurance conclusions.","Independence, evidence integrity, reviewer access and retention must be engagement-scoped and auditable."]
    },
    {
      id: "mining_engineering_operations", profession: "Mining engineer / Mine operations", domain: "mining_and_resources",
      practiceModels: ["INDEPENDENT_CONSULTANT","MINE_OPERATOR","CONTRACT_MINING_TEAM","MULTI_SITE_MINING_GROUP"],
      setupAreas: ["mine_project_register","production_and_shift_reporting","equipment_and_maintenance_coordination","contractor_and_permit_tracking","risk_and_incident_registers","technical_change_control","environmental_obligation_tracking","cost_and_performance_reporting"],
      workstreams: [["operations","Mine operations coordination",["shift_report","production_record","equipment_event","handover"],["collect_shift_update","track_equipment_issue","prepare_operations_summary"]],["projects_contractors","Projects and contractors",["work_package","contractor","permit_reference","milestone"],["assign_work_package","track_contractor","escalate_blocker"]],["risk_compliance","Risk and compliance evidence",["risk_record","incident_record","inspection_evidence","action_register"],["record_incident","track_corrective_action","prepare_review_pack"], true]],
      dataClasses: [["operational_and_site_data","RESTRICTED_OPERATIONAL","AUTHORISED_SITE_ROLES"],["safety_and_incident_records","HIGHLY_RESTRICTED_SAFETY","SAFETY_AUTHORITY_ONLY"]],
      integrations: ["calendar","document_storage","accounting","email"],
      boundaries: ["mrAI coordinates operational administration only; it does not design mine plans, certify geotechnical conditions or make safety-critical decisions.","Competent authorised professionals retain responsibility for engineering, blasting, ventilation, ground control and statutory sign-off.","Safety incidents and imminent hazards must be escalated through the mine's approved emergency and safety procedures."]
    },
    {
      id: "metallurgy_process_practice", profession: "Metallurgist / Process engineer", domain: "materials_and_process_engineering",
      practiceModels: ["INDEPENDENT_METALLURGIST","PROCESS_PLANT_TEAM","ENGINEERING_CONSULTANCY","RESEARCH_AND_DEVELOPMENT_TEAM"],
      setupAreas: ["plant_and_process_register","testwork_and_sample_tracking","metallurgical_balance_versions","process_performance_reporting","equipment_and_maintenance_coordination","technical_change_control","quality_and_environmental_records","client_deliverables"],
      workstreams: [["testwork","Testwork and sample operations",["testwork_programme","sample_batch","lab_result","chain_of_custody"],["schedule_testwork","track_sample_batch","record_lab_receipt"]],["plant_performance","Plant performance and reporting",["process_dataset_reference","shift_performance","mass_balance_version","exception_record"],["collect_performance_data","track_variance","prepare_technical_review"], true],["engineering_delivery","Engineering projects and changes",["design_package","change_request","review_record","milestone"],["coordinate_design_review","track_change","prepare_handover"]]],
      dataClasses: [["process_and_test_data","RESTRICTED_TECHNICAL","ASSIGNED_PROCESS_TEAM"],["plant_operational_data","CONFIDENTIAL_OPERATIONAL","SITE_AUTHORISED_ROLES"]],
      integrations: ["document_storage","calendar","email","accounting"],
      boundaries: ["mrAI coordinates process data and work; it does not approve plant operating parameters or certify process safety or performance.","Qualified metallurgists and engineers approve technical interpretations, designs and operational changes.","Critical plant changes require formal site change control and authorised human approval."]
    },
    {
      id: "land_surveying_practice", profession: "Land surveyor / Geomatics practice", domain: "surveying_and_geospatial_services",
      practiceModels: ["INDEPENDENT_SURVEYOR","LAND_SURVEYING_FIRM","ENGINEERING_SURVEY_TEAM","GEOSPATIAL_CONSULTANCY"],
      setupAreas: ["client_and_site_intake","survey_instructions_and_scope","field_team_and_equipment_scheduling","control_points_and_measurement_records","plans_maps_and_data_versions","land_access_and_wayleave_tracking","quality_review_and_signoff","deliverable_and_fee_tracking"],
      workstreams: [["field_surveys","Field surveys and measurements",["survey_instruction","field_booking","control_point_reference","measurement_dataset"],["schedule_survey","assign_field_team","track_field_upload"]],["mapping_deliverables","Plans, maps and deliverables",["map_version","survey_plan","review_record","delivery_receipt"],["prepare_drawing_pack","route_technical_review","record_delivery"], true],["project_controls","Client projects and controls",["project","milestone","land_access_record","invoice"],["track_milestones","chase_access_permission","prepare_status_update"]]],
      dataClasses: [["survey_measurements","RESTRICTED_TECHNICAL","ASSIGNED_SURVEY_TEAM"],["landowner_and_property_data","RESTRICTED_PERSONAL_COMMERCIAL","PROJECT_SCOPE_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates survey operations; it does not certify cadastral boundaries, measurements or statutory survey plans.","Registered and authorised surveyors retain responsibility for professional work and sign-off.","Location, landowner and infrastructure data must be access-controlled and provenance-preserving."]
    },
    {
      id: "quantity_surveying_practice", profession: "Quantity surveyor / Cost consultant", domain: "construction_commercial_services",
      practiceModels: ["INDEPENDENT_QUANTITY_SURVEYOR","QS_CONSULTANCY","CONTRACTOR_COMMERCIAL_TEAM","CLIENT_COST_TEAM"],
      setupAreas: ["project_cost_plans_and_budgets","bill_of_quantities_versions","tender_and_quote_register","valuation_and_payment_certificate_tracking","variation_and_claim_register","procurement_and_commitments","forecast_and_cost_reporting","commercial_closeout"],
      workstreams: [["cost_planning","Cost planning and estimates",["cost_plan","estimate_version","assumption_register","review_record"],["prepare_cost_plan_pack","track_estimate_revision","request_review"], true],["procurement_valuations","Procurement and valuations",["tender_return","bill_of_quantities","valuation","payment_certificate_reference"],["track_tender_return","prepare_valuation_pack","route_certificate_review"]],["change_commercial","Variations and commercial control",["variation","claim_record","change_approval","final_account"],["log_variation","track_approval","prepare_final_account_pack"]]],
      dataClasses: [["commercial_project_data","RESTRICTED_COMMERCIAL","AUTHORISED_COMMERCIAL_TEAM"],["supplier_and_tender_data","CONFIDENTIAL_COMMERCIAL","TENDER_SCOPE_ONLY"]],
      integrations: ["accounting","document_storage","calendar","email"],
      boundaries: ["mrAI coordinates cost records and commercial workflows; it does not provide financial advice, certify quantities or approve valuations.","The appointed quantity surveyor and authorised contract parties retain responsibility for measurements, valuations and certificates.","Tender confidentiality and version-controlled cost evidence must be preserved."]
    },
    {
      id: "civil_engineering_practice", profession: "Civil engineer / Engineering consultancy", domain: "engineering_services",
      practiceModels: ["SOLE_PRACTITIONER","CIVIL_ENGINEERING_CONSULTANCY","MULTI_DISCIPLINARY_FIRM","INFRASTRUCTURE_DELIVERY_TEAM"],
      setupAreas: ["project_and_design_briefs","design_packages_and_revision_control","technical_calculation_register","permits_and_stakeholder_tracking","site_instructions_and_inspections","quality_and_nonconformance","procurement_and_contractors","handover_and_asset_records"],
      workstreams: [["design_delivery","Design and technical review",["design_package","calculation_reference","design_review","revision"],["coordinate_design_review","track_revision","request_engineer_signoff"], true],["site_delivery","Site delivery and quality",["site_instruction","inspection_record","nonconformance","photo_evidence"],["log_site_instruction","track_inspection","escalate_nonconformance"]],["project_controls","Project controls and handover",["project","milestone","risk","handover_pack"],["track_milestones","record_risk","prepare_handover_pack"]]],
      dataClasses: [["engineering_design_data","HIGHLY_RESTRICTED_TECHNICAL","AUTHORISED_DISCIPLINE_TEAM"],["infrastructure_site_data","CONFIDENTIAL_OPERATIONAL","PROJECT_AUTHORITY_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates engineering administration; it does not design, calculate, certify, approve safety or replace the engineer of record.","Qualified engineers approve designs, calculations, inspections and professional sign-off.","Design changes and site instructions require traceable revision and approval records."]
    },
    {
      id: "electrical_engineering_practice", profession: "Electrical engineer / Electrical contractor", domain: "electrical_engineering_services",
      practiceModels: ["INDEPENDENT_ENGINEER","ELECTRICAL_CONTRACTOR","ENGINEERING_CONSULTANCY","FACILITIES_ELECTRICAL_TEAM"],
      setupAreas: ["project_intake_and_scope","design_and_drawing_register","equipment_and_material_schedules","site_work_and_isolation_coordination","inspection_and_test_record_tracking","certificate_and_signoff_workflow","maintenance_and_fault_register","handover_and_warranty"],
      workstreams: [["design_installation","Design and installation coordination",["project","drawing_revision","equipment_schedule","work_package"],["coordinate_design_review","assign_installation_work","track_materials"]],["testing_compliance","Testing and certification records",["test_record","inspection","certificate_reference","signoff"],["schedule_test","collect_certificate_reference","route_authorised_signoff"]],["maintenance","Faults and maintenance",["fault_report","work_order","isolation_record","completion_evidence"],["log_fault","assign_work_order","track_completion"]]],
      dataClasses: [["electrical_design_and_test_data","RESTRICTED_TECHNICAL","AUTHORISED_ELECTRICAL_PERSONNEL"],["site_safety_records","HIGHLY_RESTRICTED_SAFETY","SAFETY_AUTHORITY_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates electrical work administration; it does not design circuits, issue certificates or authorise electrical isolation.","Only competent authorised persons perform and sign off regulated electrical work.","Safety-critical work requires the site's approved isolation, testing and permit procedures."]
    },
    {
      id: "mechanical_engineering_practice", profession: "Mechanical engineer / Mechanical services", domain: "mechanical_engineering_services",
      practiceModels: ["INDEPENDENT_ENGINEER","MECHANICAL_CONTRACTOR","ENGINEERING_CONSULTANCY","MAINTENANCE_DEPARTMENT"],
      setupAreas: ["asset_and_equipment_register","design_and_drawing_control","maintenance_and_reliability_plans","work_orders_and_shutdowns","spares_and_supplier_tracking","inspection_and_test_records","change_and_risk_control","handover_and_warranty"],
      workstreams: [["asset_maintenance","Assets and maintenance",["asset","maintenance_plan","work_order","downtime_event"],["schedule_maintenance","assign_work_order","track_downtime"]],["engineering_projects","Engineering projects and changes",["design_package","change_request","review_record","commissioning_record"],["coordinate_review","track_change","prepare_commissioning_pack"]],["spares_suppliers","Spares and suppliers",["spare_part","requisition","supplier_order","delivery"],["request_spares","track_delivery","record_receipt"]]],
      dataClasses: [["asset_and_design_data","RESTRICTED_TECHNICAL","AUTHORISED_ENGINEERING_TEAM"],["maintenance_and_safety_records","CONFIDENTIAL_OPERATIONAL","SITE_AUTHORISED_ROLES"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates mechanical engineering operations; it does not certify equipment, approve designs or make safety-critical engineering decisions.","Competent engineers and technicians retain responsibility for technical work, inspection and sign-off.","Critical maintenance and shutdown activities require formal site approvals and traceable records."]
    },
    {
      id: "environmental_science_practice", profession: "Environmental scientist / Environmental consultant", domain: "environmental_services",
      practiceModels: ["INDEPENDENT_CONSULTANT","ENVIRONMENTAL_CONSULTANCY","CORPORATE_ESG_TEAM","PUBLIC_OR_RESEARCH_PROGRAMME"],
      setupAreas: ["project_and_site_register","environmental_aspect_and_impact_register","sampling_and_monitoring_calendar","permit_and_condition_tracking","incident_and_corrective_action_register","stakeholder_and_community_engagement","report_and_evidence_versions","audit_and_submission_tracking"],
      workstreams: [["monitoring","Environmental monitoring and sampling",["monitoring_plan","sample_record","lab_result","chain_of_custody"],["schedule_monitoring","track_sample","record_lab_result"]],["obligations","Permits and obligations",["permit_reference","condition","due_date","evidence_item"],["track_condition","assign_action","prepare_compliance_pack"]],["reporting","Reporting and stakeholder coordination",["report_version","consultation_record","incident","review_approval"],["coordinate_consultation","prepare_report_pack","route_professional_review"]]],
      dataClasses: [["environmental_and_site_data","RESTRICTED_TECHNICAL","ASSIGNED_ENVIRONMENTAL_TEAM"],["community_and_personal_data","RESTRICTED_PERSONAL","PURPOSE_LIMITED_PROJECT_ACCESS"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates environmental records and monitoring; it does not certify environmental compliance or provide legal advice.","Qualified environmental professionals approve impact assessments, monitoring interpretations and reports.","Permit conditions, sampling provenance and community information require auditable handling."]
    },
    {
      id: "town_planning_practice", profession: "Town planner / Urban planning practice", domain: "planning_and_built_environment",
      practiceModels: ["INDEPENDENT_PLANNER","PLANNING_CONSULTANCY","MUNICIPAL_PLANNING_TEAM","DEVELOPMENT_PLANNING_TEAM"],
      setupAreas: ["client_and_property_intake","land_use_and_zoning_record","application_and_submission_checklists","public_participation_tracking","authority_and_stakeholder_register","planning_report_versions","conditions_and_appeal_deadline_tracking","project_and_fee_management"],
      workstreams: [["planning_mandates","Planning mandates and land-use records",["property_reference","planning_mandate","zoning_record","site_context"],["open_planning_matter","collect_source_documents","track_land_use_status"]],["applications","Applications and public participation",["application_pack","submission_receipt","public_notice","comment_register"],["prepare_application_pack","track_verified_submission","coordinate_public_notice"]],["conditions","Conditions and project delivery",["approval_condition","milestone","objection_record","report_version"],["track_condition","assign_followup","prepare_status_report"]]],
      dataClasses: [["property_and_planning_records","RESTRICTED_PERSONAL_COMMERCIAL","ASSIGNED_PLANNING_TEAM"],["public_participation_records","CONFIDENTIAL","PURPOSE_LIMITED_ACCESS"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates planning administration; it does not provide legal advice, determine land-use rights or guarantee approval.","Registered and authorised planners and decision-making authorities retain responsibility for professional opinions and statutory decisions.","Public participation and application records must be complete, versioned and traceable."]
    },
    {
      id: "agronomy_practice", profession: "Agronomist / Agricultural consultant", domain: "agriculture_and_primary_production",
      practiceModels: ["INDEPENDENT_AGRONOMIST","AGRICULTURAL_CONSULTANCY","FARM_OPERATION","AGRIBUSINESS_TEAM"],
      setupAreas: ["farm_and_client_register","crop_and_season_plans","field_and_trial_records","soil_and_sample_tracking","input_and_supplier_register","irrigation_and_resource_logs","harvest_and_yield_records","client_reporting"],
      workstreams: [["crop_programmes","Crop programmes and field operations",["farm","field","crop_plan","season_record"],["open_crop_programme","schedule_field_activity","track_crop_milestone"]],["soil_inputs","Soil, sampling and inputs",["soil_sample","lab_result","input_order","application_record"],["schedule_sampling","track_lab_result","record_input_delivery"]],["production_reporting","Production and client reporting",["yield_record","trial_result","field_observation","report"],["collect_field_update","track_trial","prepare_season_report"]]],
      dataClasses: [["farm_and_crop_data","CONFIDENTIAL_OPERATIONAL","FARM_TEAM_BY_ROLE"],["land_and_client_records","RESTRICTED_PERSONAL_COMMERCIAL","ASSIGNED_CLIENT_TEAM"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates farm administration; it does not prescribe chemicals, make agronomic recommendations or certify crop safety.","Qualified agronomists and authorised operators approve technical recommendations and regulated applications.","Chemical handling, environmental safeguards and worker safety remain subject to qualified human controls."]
    },
    {
      id: "veterinary_practice_operations", profession: "Veterinarian / Veterinary practice", domain: "regulated_animal_health_services",
      practiceModels: ["SOLE_PRACTITIONER","VETERINARY_CLINIC","MOBILE_VETERINARY_SERVICE","MULTI_SITE_PRACTICE"],
      setupAreas: ["client_and_animal_registration","consent_and_authority_records","appointments_and_rosters","vaccination_and_followup_reminders","laboratory_and_referral_tracking","medicine_inventory_administration","billing_and_claims","records_access_and_retention"],
      workstreams: [["client_animals","Client and animal administration",["client_record","animal_record","consent_record","appointment"],["register_client_animal","record_consent","schedule_visit"]],["care_coordination","Care coordination and referrals",["referral_record","lab_request_reference","followup_event","discharge_document"],["track_referral","record_lab_receipt","schedule_followup"]],["practice_operations","Practice and stock administration",["inventory_item","supplier_order","invoice","payment_reference"],["track_stock","prepare_order","prepare_invoice"]]],
      dataClasses: [["animal_and_client_records","RESTRICTED_PERSONAL","ASSIGNED_VETERINARY_TEAM"],["clinical_and_medicine_records","HIGHLY_RESTRICTED_PROFESSIONAL","AUTHORISED_VETERINARY_PROFESSIONAL_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI handles veterinary practice administration only; it does not diagnose, prescribe, recommend treatment or make animal-health decisions.","Only appropriately qualified veterinary professionals provide clinical care and approve clinical records and prescriptions.","Client, animal and medicine records require role-based access and auditable disclosure."]
    },
    {
      id: "dental_practice_operations", profession: "Dentist / Dental practice", domain: "regulated_healthcare_administration",
      practiceModels: ["SOLE_PRACTITIONER","DENTAL_PRACTICE","MULTI_DENTIST_CLINIC","SPECIALIST_DENTAL_ROOMS"],
      setupAreas: ["patient_registration_and_consent","appointments_and_chair_capacity","treatment_plan_administration","referrals_and_lab_tracking","billing_and_claims","equipment_and_stock_records","staff_and_roster_coordination","records_access_and_retention"],
      workstreams: [["patient_admin","Patient and appointment administration",["patient_reference","consent_record","appointment","attendance"],["register_patient","record_consent_status","schedule_appointment"]],["lab_referrals","Dental laboratory and referral coordination",["lab_case","referral_record","delivery_status","review_record"],["open_lab_case","track_lab_delivery","route_clinical_review"]],["practice_accounts","Billing and practice operations",["account_item","claim_pack","inventory_item","payment_reference"],["prepare_account_pack","track_claim","track_stock"]]],
      dataClasses: [["patient_health_data","SPECIAL_PERSONAL_HEALTH","AUTHORISED_DENTAL_CARE_TEAM"],["clinical_and_imaging_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_CLINICIAN_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates dental practice administration only; it does not diagnose, prescribe, recommend treatment or interpret imaging.","Qualified dental professionals retain responsibility for treatment plans, clinical decisions and sign-off.","Patient and imaging records require purpose-limited access and secure handling."]
    },
    {
      id: "pharmacy_operations", profession: "Pharmacist / Pharmacy", domain: "regulated_medicine_services",
      practiceModels: ["INDEPENDENT_PHARMACY","COMMUNITY_PHARMACY","HOSPITAL_PHARMACY","MULTI_BRANCH_PHARMACY"],
      setupAreas: ["supplier_and_stock_register","expiry_and_batch_tracking","prescription_work_queue_controls","dispensing_admin_and_collection_status","cold_chain_and_storage_logs","staff_and_roster_operations","claims_and_reconciliation","incident_and_recall_tracking"],
      workstreams: [["stock_control","Stock, batches and suppliers",["stock_item","batch","expiry_record","supplier_order"],["track_stock","flag_expiry","record_delivery"]],["prescription_admin","Prescription administration controls",["prescription_reference","dispensing_status","collection_record","authorisation_reference"],["route_prescription_to_pharmacist","track_collection","record_authorisation_status"]],["quality_incidents","Quality, recalls and incidents",["recall_notice","temperature_log","incident_record","corrective_action"],["track_recall","record_temperature_exception","escalate_incident"]]],
      dataClasses: [["patient_and_prescription_data","SPECIAL_PERSONAL_HEALTH","AUTHORISED_PHARMACY_TEAM"],["medicine_and_controlled_stock","HIGHLY_RESTRICTED_REGULATED","AUTHORISED_PHARMACIST_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI handles pharmacy administration only; it does not dispense, prescribe, recommend medicines or make clinical decisions.","Only authorised pharmacists and staff perform regulated medicine activities and approve dispensing.","Prescription and controlled-stock information requires strict access, traceability and lawful handling."]
    },
    {
      id: "nursing_practice_operations", profession: "Nurse / Nursing service", domain: "regulated_healthcare_administration",
      practiceModels: ["INDEPENDENT_NURSE_PRACTITIONER","NURSING_AGENCY","COMMUNITY_NURSING_TEAM","CARE_FACILITY_TEAM"],
      setupAreas: ["client_and_patient_onboarding","consent_and_care_authority","rosters_and_visit_scheduling","referral_and_handover_tracking","equipment_and_supply_records","billing_and_claims_admin","incident_and_quality_records","confidential_record_access"],
      workstreams: [["visits_rosters","Visits and roster coordination",["patient_reference","visit","roster","handover"],["schedule_visit","assign_roster","track_handover"]],["referrals","Referrals and follow-ups",["referral_reference","appointment","followup_event","receipt"],["track_referral","schedule_followup","record_receipt"]],["quality_operations","Quality and incident administration",["incident_record","equipment_check","corrective_action","review_record"],["record_incident","track_action","prepare_quality_pack"]]],
      dataClasses: [["patient_health_data","SPECIAL_PERSONAL_HEALTH","AUTHORISED_CARE_TEAM_ONLY"],["clinical_and_care_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_NURSE_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates nursing administration only; it does not triage, diagnose, prescribe or direct patient care.","Registered nurses retain responsibility for clinical judgement, care delivery and professional sign-off.","Patient records and handovers require strict role-based access and secure disclosure controls."]
    },
    {
      id: "psychology_counselling_practice", profession: "Psychologist / Counsellor", domain: "regulated_mental_health_services",
      practiceModels: ["SOLE_PRACTITIONER","COUNSELLING_PRACTICE","GROUP_PRACTICE","EMPLOYEE_ASSISTANCE_PROVIDER"],
      setupAreas: ["client_enquiry_and_intake","consent_and_confidentiality_records","appointments_and_capacity","referral_and_followup_tracking","document_and_report_workflows","billing_and_claims_admin","supervision_and_practice_management","record_access_and_retention"],
      workstreams: [["intake_appointments","Client intake and appointments",["enquiry","client_reference","consent_record","appointment"],["capture_enquiry","record_consent","schedule_intake"]],["practice_delivery","Practice delivery administration",["service_booking","attendance","referral_reference","followup"],["track_attendance","coordinate_referral","schedule_followup"]],["documents_supervision","Documents and supervision",["document_version","review_record","supervision_session","release_approval"],["prepare_document_pack","request_professional_review","record_release_approval"]]],
      dataClasses: [["client_identity_and_contact","RESTRICTED_CLIENT","ASSIGNED_PRACTITIONER_ONLY"],["therapy_and_assessment_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_QUALIFIED_PRACTITIONER_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates practice administration only; it does not provide counselling, diagnosis, psychological assessment or treatment advice.","Only qualified professionals provide services, interpret assessments and approve professional reports.","Confidential client information must not be exposed to administrative delegates by default."]
    },
    {
      id: "social_work_ngopractice", profession: "Social worker / NGO casework practice", domain: "social_services_and_nonprofit",
      practiceModels: ["INDEPENDENT_SOCIAL_WORKER","SOCIAL_WORK_PRACTICE","NGO_PROGRAMME_TEAM","COMMUNITY_SERVICE_ORGANISATION"],
      setupAreas: ["referral_and_intake_register","consent_and_safeguarding_records","case_and_service_workflows","beneficiary_and_household_support_tracking","programme_and_funder_deliverables","volunteer_and_partner_coordination","incident_and_escalation_tracking","outcome_and_impact_reporting"],
      workstreams: [["intake_referrals","Intake and referrals",["referral","beneficiary_reference","consent_record","eligibility_document_reference"],["log_referral","record_consent","route_to_authorised_worker"]],["case_programme","Casework and programme delivery",["case_record","service_plan","appointment","milestone"],["assign_case_admin","track_service_milestone","coordinate_partner"]],["safeguarding_reporting","Safeguarding and reporting",["safeguarding_alert","incident_record","funder_deliverable","outcome_report"],["route_safeguarding_alert","track_action","prepare_aggregate_report"]]],
      dataClasses: [["beneficiary_personal_data","HIGHLY_RESTRICTED_PERSONAL","ASSIGNED_CASEWORKER_ONLY"],["safeguarding_and_case_notes","HIGHLY_RESTRICTED_SAFEGUARDING","AUTHORISED_PROFESSIONAL_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates service administration; it does not make child-protection, social-work, eligibility or safeguarding decisions.","Qualified social workers and designated safeguarding leads retain professional judgement and statutory responsibilities.","Beneficiary identities and case notes require strict confidentiality; aggregate reporting should avoid unnecessary personal data."]
    },
    {
      id: "school_operations", profession: "Teacher / School operations", domain: "education_services",
      practiceModels: ["INDEPENDENT_EDUCATOR","TUTORING_CENTRE","SCHOOL_DEPARTMENT","SCHOOL_OR_CAMPUS"],
      setupAreas: ["learner_and_guardian_register","consent_and_permissions","class_and_timetable_planning","attendance_and_progress_records","assessment_calendar_administration","staff_and_substitute_rosters","parent_communication","school_events_and_reporting"],
      workstreams: [["learner_admin","Learner and guardian administration",["learner_reference","guardian_contact","consent_record","enrolment"],["register_learner","record_guardian_consent","route_admin_request"]],["teaching_delivery","Class, timetable and progress coordination",["class_group","timetable","attendance","progress_record"],["schedule_class","record_attendance","prepare_progress_summary"]],["school_communications","Parent communication and events",["message_draft","event","meeting","communication_receipt"],["prepare_parent_update","coordinate_event","request_approval_to_send"]]],
      dataClasses: [["learner_and_family_data","SPECIAL_PERSONAL_CHILD","AUTHORISED_EDUCATION_STAFF_ONLY"],["assessment_and_support_records","HIGHLY_RESTRICTED_EDUCATION","DESIGNATED_STAFF_ONLY"]],
      integrations: ["calendar","document_storage","email"],
      boundaries: ["mrAI coordinates school administration; it does not teach in place of educators, grade learners or make learner-support decisions.","Educators and school leaders approve curriculum, assessment, learner progress and safeguarding decisions.","Child data, guardian permissions and educational records require strict access and retention controls."]
    },
    {
      id: "hr_people_practice", profession: "HR consultant / Human resources team", domain: "people_and_workplace_services",
      practiceModels: ["INDEPENDENT_HR_CONSULTANT","HR_CONSULTANCY","IN_HOUSE_HR_DEPARTMENT","MULTI_SITE_PEOPLE_TEAM"],
      setupAreas: ["employee_and_candidate_admin","recruitment_and_onboarding_workflows","leave_and_roster_records","training_and_performance_cycle_tracking","policy_acknowledgement_records","employee_relations_case_admin","payroll_input_coordination","people_reporting"],
      workstreams: [["people_operations","People operations and lifecycle",["employee_reference","onboarding_checklist","leave_request","training_record"],["coordinate_onboarding","track_leave_request","schedule_training"]],["recruitment","Recruitment coordination",["vacancy","candidate_reference","interview","selection_approval"],["coordinate_interview","track_candidate_stage","route_hiring_decision"]],["employee_relations","Employee relations administration",["case_reference","meeting_record","document_version","action_log"],["schedule_meeting","track_action","route_to_authorised_hr_lead"]]],
      dataClasses: [["employee_personal_data","RESTRICTED_PERSONAL_EMPLOYMENT","AUTHORISED_HR_ONLY"],["employee_relations_cases","HIGHLY_RESTRICTED_EMPLOYMENT","ASSIGNED_HR_LEAD_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates HR administration; it does not give employment-law advice, make hiring or disciplinary decisions, or determine employee rights.","Authorised HR professionals and employers approve employment decisions, policies, outcomes and formal communications.","Employee records and sensitive case material require strict role-based access and audit trails."]
    },
    {
      id: "procurement_supply_chain_practice", profession: "Procurement / Supply-chain professional", domain: "procurement_and_supply_chain",
      practiceModels: ["INDEPENDENT_PROCUREMENT_CONSULTANT","PROCUREMENT_DEPARTMENT","CENTRAL_SUPPLY_CHAIN_TEAM","MULTI_SITE_BUYING_ORGANISATION"],
      setupAreas: ["demand_and_requisition_intake","supplier_onboarding_and_due_diligence_tracking","tender_and_rfq_workflows","bid_evaluation_recordkeeping","purchase_order_and_contract_register","delivery_and_inventory_tracking","supplier_performance","spend_and_audit_reporting"],
      workstreams: [["sourcing","Sourcing and RFQs",["requisition","rfq","supplier_invitation","bid_submission"],["open_sourcing_event","track_supplier_response","prepare_comparison_pack"]],["purchase_delivery","Purchase orders and delivery",["purchase_order","contract_reference","delivery","goods_receipt"],["prepare_purchase_order","track_delivery","record_goods_receipt"]],["supplier_governance","Supplier governance and reporting",["supplier_record","due_diligence_checklist","performance_review","audit_trail"],["track_supplier_documents","schedule_review","prepare_audit_pack"]]],
      dataClasses: [["supplier_and_bid_data","RESTRICTED_COMMERCIAL","PROCUREMENT_AUTHORITY_ONLY"],["conflicts_and_due_diligence","HIGHLY_RESTRICTED_GOVERNANCE","AUTHORISED_REVIEWERS_ONLY"]],
      integrations: ["document_storage","calendar","email","accounting"],
      boundaries: ["mrAI coordinates procurement administration; it does not select suppliers, manipulate bids or make award decisions.","Authorised procurement committees and accountable officials approve evaluations, awards and contract changes.","Conflicts, bid confidentiality, segregation of duties and audit trails must be preserved."]
    },
    {
      id: "logistics_fleet_operations", profession: "Logistics / Fleet operator", domain: "logistics_and_transport_operations",
      practiceModels: ["INDEPENDENT_OPERATOR","FLEET_BUSINESS","THIRD_PARTY_LOGISTICS_PROVIDER","DISTRIBUTION_CENTRE"],
      setupAreas: ["fleet_and_driver_register","route_and_dispatch_planning_records","vehicle_maintenance_and_licence_tracking","load_and_delivery_register","proof_of_delivery_and_exception_tracking","fuel_and_cost_records","customer_and_supplier_coordination","performance_reporting"],
      workstreams: [["dispatch","Dispatch and delivery operations",["load","route_plan","dispatch_record","proof_of_delivery"],["prepare_dispatch","assign_driver","track_delivery"]],["fleet_maintenance","Fleet and maintenance",["vehicle","maintenance_event","licence_expiry","inspection_record"],["schedule_maintenance","track_expiry","record_inspection"]],["customer_exceptions","Customer and delivery exceptions",["delivery_exception","customer_request","incident_record","resolution"],["log_exception","assign_followup","prepare_customer_update"]]],
      dataClasses: [["driver_and_customer_personal_data","RESTRICTED_PERSONAL","AUTHORISED_OPERATIONS_TEAM"],["fleet_and_route_security","CONFIDENTIAL_OPERATIONAL","DISPATCH_AUTHORITY_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates fleet and logistics administration; it does not certify vehicle roadworthiness or make safety-critical dispatch decisions.","Operators and authorised safety personnel retain responsibility for driver fitness, load safety and legal compliance.","Driver identity, route and customer information require purpose-limited access."]
    },
    {
      id: "marketing_agency_operations", profession: "Marketing / Communications professional", domain: "marketing_and_communications",
      practiceModels: ["INDEPENDENT_MARKETER","CREATIVE_AGENCY","IN_HOUSE_MARKETING_TEAM","MULTI_BRAND_MARKETING_GROUP"],
      setupAreas: ["client_and_brand_onboarding","campaign_briefs_and_objectives","content_calendar_and_approval","creative_asset_and_version_control","channel_and_budget_tracking","supplier_and_creator_coordination","campaign_performance_reporting","brand_and_permission_register"],
      workstreams: [["campaign_planning","Campaigns and briefs",["campaign","brief","audience_definition","milestone"],["open_campaign","assign_deliverable","track_approval"]],["content_production","Content and creative production",["content_item","asset_version","rights_permission","publication_approval"],["prepare_content_schedule","route_asset_review","record_approval"]],["performance","Performance and client reporting",["channel_metric","campaign_result","client_report","invoice"],["collect_performance_data","prepare_campaign_report","track_client_review"]]],
      dataClasses: [["client_and_campaign_data","CONFIDENTIAL_COMMERCIAL","ASSIGNED_ACCOUNT_TEAM"],["audience_and_contact_data","RESTRICTED_PERSONAL","PURPOSE_LIMITED_MARKETING_ACCESS"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates marketing work; it does not guarantee campaign outcomes or send public content without approval.","Clients and authorised brand owners approve claims, creative, audience use and publication.","Consent, intellectual-property rights and platform rules must be checked before distribution."]
    },
    {
      id: "media_journalism_operations", profession: "Journalist / Media organisation", domain: "media_and_publishing",
      practiceModels: ["FREELANCE_JOURNALIST","NEWSROOM_TEAM","PUBLISHING_HOUSE","BROADCAST_OR_DIGITAL_MEDIA"],
      setupAreas: ["story_pitch_and_assignment_register","source_and_contact_management","research_and_fact_check_tracking","editorial_calendar_and_deadlines","draft_and_revision_control","legal_and_editorial_review_tracking","publication_and_correction_log","freelancer_and_expense_admin"],
      workstreams: [["editorial_assignments","Editorial assignments and deadlines",["story_pitch","assignment","editorial_deadline","editor"],["assign_story","track_deadline","prepare_editor_update"]],["research_verification","Research and verification workflow",["source_reference","fact_check_item","evidence_link","verification_status"],["organise_source_material","track_verification","route_editorial_review"]],["publication","Publication and corrections",["draft_version","approval_record","publication_reference","correction_record"],["track_revision","request_editor_approval","record_correction"]]],
      dataClasses: [["source_identity_and_notes","HIGHLY_RESTRICTED_CONFIDENTIAL","JOURNALIST_AND_EDITOR_ONLY"],["unpublished_editorial_material","CONFIDENTIAL","ASSIGNED_NEWSROOM_ONLY"]],
      integrations: ["calendar","document_storage","email"],
      boundaries: ["mrAI coordinates editorial administration; it does not invent sources, fabricate quotes or decide what is true.","Journalists and editors retain responsibility for verification, fairness, editorial judgement and publication.","Confidential sources and unpublished material require strict access restrictions and secure handling."]
    },
    {
      id: "design_creative_practice", profession: "Designer / Creative studio", domain: "design_and_creative_services",
      practiceModels: ["INDEPENDENT_DESIGNER","SMALL_STUDIO","CREATIVE_AGENCY","IN_HOUSE_DESIGN_TEAM"],
      setupAreas: ["client_and_brand_briefs","scope_and_revision_limits","creative_work_and_review_boards","asset_library_and_versioning","rights_and_licence_tracking","supplier_and_freelancer_coordination","delivery_and_acceptance","billing_and_portfolio_permissions"],
      workstreams: [["creative_projects","Creative briefs and projects",["client_brief","project","deliverable","milestone"],["open_creative_project","assign_deliverable","track_feedback"]],["assets_approvals","Assets and approvals",["asset_version","rights_record","review_comment","approval"],["upload_asset_reference","route_review","record_approval"]],["delivery_accounts","Delivery and client administration",["delivery_pack","acceptance_record","invoice","portfolio_permission"],["prepare_delivery_pack","track_acceptance","request_portfolio_permission"]]],
      dataClasses: [["client_brand_assets","CONFIDENTIAL_COMMERCIAL","ASSIGNED_CLIENT_TEAM"],["licensed_and_third_party_assets","RESTRICTED_INTELLECTUAL_PROPERTY","EXPLICIT_LICENCE_SCOPE"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates creative production; it does not warrant ownership or licensing of third-party assets.","Clients and authorised creative leads approve final deliverables and public use.","Asset licences, releases and portfolio permissions must be recorded before reuse or publication."]
    },
    {
      id: "security_services_operations", profession: "Security services operator", domain: "security_and_guarding_services",
      practiceModels: ["INDEPENDENT_SECURITY_PROVIDER","GUARDING_COMPANY","CONTROL_ROOM_TEAM","MULTI_SITE_SECURITY_OPERATOR"],
      setupAreas: ["client_and_site_register","staff_and_guard_rosters","licence_and_training_expiry_tracking","post_orders_and_site_instructions","incident_and_escalation_register","equipment_and_patrol_records","contract_and_service_level_tracking","confidential_reporting"],
      workstreams: [["staff_sites","Staffing and site operations",["site","guard_roster","training_record","licence_reference"],["prepare_roster","track_expiry","assign_site_admin"]],["incidents","Incident and escalation administration",["incident_record","evidence_reference","escalation","corrective_action"],["log_incident","route_escalation","track_followup"]],["contracts_reporting","Contracts and reporting",["client_contract","service_level","inspection_record","report"],["track_service_level","prepare_client_report","record_review"]]],
      dataClasses: [["incident_and_personnel_data","HIGHLY_RESTRICTED_SECURITY","AUTHORISED_SECURITY_MANAGEMENT"],["site_layout_and_access_data","SECRET_OPERATIONAL","NEED_TO_KNOW_ONLY"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates security administration; it does not conduct surveillance, direct force, assess threats or make emergency response decisions.","Licensed and authorised security personnel retain responsibility for operational decisions and statutory compliance.","Site layouts, access credentials, incident evidence and personnel records require strict need-to-know controls."]
    },
    {
      id: "hospitality_tourism_operations", profession: "Hospitality / Tourism operator", domain: "hospitality_and_tourism",
      practiceModels: ["GUESTHOUSE_OR_BNB","HOTEL","TOUR_OPERATOR","RESTAURANT_OR_VENUE_GROUP"],
      setupAreas: ["guest_and_booking_register","availability_and_capacity","checkin_and_checkout_workflows","housekeeping_and_maintenance","supplier_and_inventory_tracking","guest_communication_and_requests","payments_and_reconciliation","service_quality_and_reporting"],
      workstreams: [["reservations","Reservations and guest coordination",["reservation","guest_reference","availability","booking_change"],["prepare_reservation","track_booking_status","coordinate_guest_request"]],["service_delivery","Housekeeping and service delivery",["room_or_service_unit","housekeeping_task","maintenance_request","completion_record"],["assign_service_task","track_maintenance","record_completion"]],["guest_accounts","Guest accounts and reporting",["invoice","payment_reference","refund_request","guest_feedback"],["prepare_invoice","track_payment_evidence","prepare_guest_update"]]],
      dataClasses: [["guest_personal_data","RESTRICTED_PERSONAL","ASSIGNED_HOSPITALITY_TEAM"],["payment_and_booking_records","RESTRICTED_FINANCIAL","AUTHORISED_ACCOUNTS_TEAM"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates hospitality operations; it does not guarantee third-party reservations or override provider terms.","Managers approve refunds, guest exceptions, safety responses and public communications.","Guest identity and payment records require purpose-limited access and verified payment evidence."]
    },
    {
      id: "life_sciences_practice", profession: "Life scientist / Biomedical scientist", domain: "life_and_biomedical_sciences",
      practiceModels: ["UNIVERSITY_LAB","RESEARCH_INSTITUTE","BIOTECH_COMPANY","PHARMA_R_AND_D","PUBLIC_HEALTH_LAB"],
      setupAreas: ["research_question_and_protocol","ethics_and_biosafety_approvals","sample_and_specimen_registry","laboratory_inventory_and_equipment","experiment_and_assay_tracking","data_and_analysis_provenance","quality_and_reproducibility","publication_and_translation"],
      workstreams: [["study_governance","Study governance and approvals",["protocol","ethics_record","biosafety_record","amendment"],["draft_protocol_pack","track_approval","record_amendment"]],["specimens","Specimen and sample operations",["specimen","consent_reference","custody_event","storage_location"],["register_specimen","track_custody","monitor_storage"]],["laboratory","Laboratory and experiment operations",["experiment","assay_run","reagent_lot","equipment_record"],["schedule_experiment","track_assay","record_quality_control"]],["data_outputs","Data, analysis and outputs",["dataset","analysis_version","result_record","manuscript"],["register_dataset","track_analysis_review","prepare_publication_pack"]]],
      dataClasses: [["research_protocols","CONFIDENTIAL_RESEARCH","APPROVED_RESEARCH_TEAM"],["human_or_animal_specimens","HIGHLY_RESTRICTED_BIOLOGICAL","PROTOCOL_AUTHORISED_PERSONNEL_ONLY"],["genetic_and_health_data","HIGHLY_RESTRICTED_SENSITIVE","EXPLICIT_APPROVED_ACCESS_ONLY"]],
      integrations: ["calendar","document_storage","email"],
      boundaries: ["No diagnosis, treatment recommendation, pathogen handling instruction or biological risk determination.","Human and animal research requires applicable ethics, consent, biosafety and institutional approvals; authorised scientists own protocol decisions.","No fabrication or silent transformation of scientific data; preserve raw data, provenance, methods, versions and review records."]
    },
    {
      id: "physical_chemical_sciences", profession: "Chemist / Physicist / Materials scientist", domain: "physical_and_chemical_sciences",
      practiceModels: ["UNIVERSITY_DEPARTMENT","RESEARCH_LABORATORY","INDUSTRIAL_R_AND_D","TESTING_AND_CALIBRATION_LAB","MATERIALS_MANUFACTURER"],
      setupAreas: ["research_and_test_scope","method_and_standard_register","instrument_and_calibration_register","sample_and_material_tracking","experiment_and_test_runs","quality_and_uncertainty_records","data_analysis_provenance","technical_review_and_release"],
      workstreams: [["methods","Methods and standards register",["method","standard_reference","method_version","approval"],["register_method","track_method_review","record_approval"]],["samples","Sample and material tracking",["sample","material_batch","custody_event","preparation_record"],["register_sample","track_preparation","record_custody"]],["instrumentation","Instrument and calibration operations",["instrument","calibration_record","maintenance_record","operator"],["schedule_calibration","track_maintenance","record_operator"]],["testing","Experiment and test operations",["test_plan","run_record","raw_data_reference","quality_control"],["schedule_run","register_raw_data","track_quality_review"]],["release","Analysis and technical release",["analysis_version","uncertainty_record","review_note","release_record"],["coordinate_analysis_review","prepare_release_pack","record_authorised_release"]]],
      dataClasses: [["research_and_method_data","CONFIDENTIAL_TECHNICAL","PROJECT_TEAM_BY_ROLE"],["client_test_results","RESTRICTED_CLIENT_TECHNICAL","AUTHORISED_REVIEWERS"],["proprietary_formulations","HIGHLY_RESTRICTED_IP","NEED_TO_KNOW_ONLY"]],
      integrations: ["calendar","document_storage","email"],
      boundaries: ["No autonomous safety-critical calculation, materials certification, calibration certification or technical conformity opinion.","Qualified scientists and authorised signatories approve methods, uncertainty, results and reports.","Hazardous substances, radiation and controlled equipment require approved institutional procedures and trained personnel."]
    },
    {
      id: "laboratory_science_operations", profession: "Laboratory scientist / Laboratory technologist", domain: "laboratory_testing_and_quality",
      practiceModels: ["DIAGNOSTIC_LABORATORY","RESEARCH_LABORATORY","INDUSTRIAL_TEST_LAB","ENVIRONMENTAL_TEST_LAB","ACCREDITED_CALIBRATION_LAB"],
      setupAreas: ["test_request_and_sample_intake","sample_acceptance_and_rejection","chain_of_custody","method_and_scope_control","equipment_calibration_and_maintenance","reagent_and_lot_tracking","quality_control_and_nonconformance","result_review_and_authorised_release"],
      workstreams: [["intake","Test requests and sample intake",["test_request","sample_id","acceptance_check","custody_record"],["register_request","track_sample","record_acceptance_decision"]],["bench_operations","Bench and instrument operations",["worklist","instrument_run","reagent_lot","operator_record"],["prepare_worklist","track_run","record_reagent_lot"]],["quality","Quality and accreditation administration",["qc_run","nonconformance","corrective_action","proficiency_test"],["track_qc","open_nonconformance","track_corrective_action"], true],["results","Result review and release",["result_record","technical_review","authorised_signoff","release_receipt"],["prepare_result_pack","route_technical_review","record_authorised_release"], true]],
      dataClasses: [["sample_and_client_records","RESTRICTED_CLIENT","ASSIGNED_LAB_TEAM"],["clinical_and_pathogen_data","HIGHLY_RESTRICTED_SENSITIVE","AUTHORISED_LAB_PERSONNEL_ONLY"],["quality_and_accreditation_records","CONFIDENTIAL_QUALITY","QUALITY_TEAM_AND_SIGNATORIES"]],
      integrations: ["calendar","document_storage","email"],
      boundaries: ["No diagnostic interpretation, patient advice or independent release of clinical/pathogen results.","Only authorised personnel accept/reject specimens, validate methods, interpret results and release reports.","Accreditation scope, method versions, equipment calibration and quality records must remain traceable."]
    },
    {
      id: "public_health_epidemiology", profession: "Epidemiologist / Public-health scientist", domain: "epidemiology_and_population_health",
      practiceModels: ["PUBLIC_HEALTH_INSTITUTE","UNIVERSITY_RESEARCH_GROUP","HEALTH_AUTHORITY_PROGRAMME","NGO_PUBLIC_HEALTH_PROGRAMME"],
      setupAreas: ["study_protocol_and_ethics","surveillance_definition_register","data_source_and_quality_register","field_and_site_coordination","analysis_work_package_tracking","privacy_and_deidentification","stakeholder_and_authority_reporting","publication_and_review"],
      workstreams: [["protocol","Protocol, ethics and governance",["study_protocol","ethics_approval","data_access_approval","amendment"],["prepare_submission_pack","track_approval","record_amendment"]],["surveillance","Surveillance and data-source administration",["case_definition_reference","data_feed","data_quality_issue","reporting_period"],["register_source","track_completeness","escalate_data_issue"]],["fieldwork","Fieldwork and site coordination",["site","field_team","collection_schedule","consent_record"],["assign_site_work","track_collection","record_consent_status"]],["analysis_reporting","Analysis and reporting workflow",["dataset_version","analysis_run","review_note","report_version"],["track_analysis","coordinate_peer_review","prepare_report_pack"], true]],
      dataClasses: [["individual_health_records","HIGHLY_RESTRICTED_HEALTH","APPROVED_PROTOCOL_ACCESS_ONLY"],["deidentified_population_data","RESTRICTED_RESEARCH","APPROVED_RESEARCH_TEAM"],["public_health_reports","PUBLIC_OR_APPROVED_RELEASE","AUTHORISED_COMMUNICATIONS_APPROVAL"]],
      integrations: ["calendar","document_storage","email"],
      boundaries: ["No diagnosis, individual risk prediction, public-health directive or outbreak declaration.","Only authorised public-health authorities issue official alerts and directives; qualified epidemiologists approve methods and interpretations.","Use approved ethics, lawful data access, minimisation and de-identification; no unauthorised re-identification."]
    },
    {
      id: "funeral_services_operations", profession: "Funeral services operator", domain: "funeral_and_memorial_services",
      practiceModels: ["INDEPENDENT_FUNERAL_DIRECTOR","FUNERAL_HOME","MULTI_BRANCH_FUNERAL_GROUP","MEMORIAL_SERVICE_PROVIDER"],
      setupAreas: ["family_and_authorised_contact_intake","consent_and_identity_document_checklists","service_and_venue_coordination","supplier_and_transport_scheduling","official_document_and_certificate_tracking","memorial_and_programme_preparation","billing_and_payment_tracking","sensitive_record_retention"],
      workstreams: [["family_intake","Family intake and authorised contacts",["case_reference","authorised_contact","consent_record","document_checklist"],["open_service_case","record_authorised_contact","track_document_checklist"]],["service_coordination","Service and supplier coordination",["service_booking","venue","supplier_order","transport_request"],["coordinate_service","track_supplier","prepare_schedule"]],["documents_accounts","Documents and accounts administration",["official_document_reference","programme_version","invoice","payment_evidence"],["track_official_document","prepare_programme","reconcile_payment_evidence"]]],
      dataClasses: [["deceased_and_family_personal_data","HIGHLY_RESTRICTED_PERSONAL","AUTHORISED_CASE_TEAM_ONLY"],["official_and_identity_documents","RESTRICTED_PERSONAL","PURPOSE_LIMITED_CASE_ACCESS"]],
      integrations: ["calendar","document_storage","email","accounting"],
      boundaries: ["mrAI coordinates funeral administration with care and sensitivity; it does not provide legal, medical or bereavement counselling advice.","Only authorised officials and professionals issue official certificates and make statutory determinations.","Family consent, identity documents and deceased-person records require exceptional care and restricted access."]
    },
    {"id":"psychiatry_practice_operations","profession":"Psychiatrist / Psychiatry practice","domain":"regulated_mental_health_services","practiceModels":["INDEPENDENT_PSYCHIATRIST","PSYCHIATRY_ROOMS","MULTIDISCIPLINARY_MENTAL_HEALTH_PRACTICE","HOSPITAL_PSYCHIATRY_UNIT"],"setupAreas":["patient_intake_and_consent","appointments_and_followup","referral_and_care_team_coordination","clinical_document_workflow","medication_record_administration","hospital_and_insurer_claims","supervision_and_rosters","confidential_record_access_and_retention"],"workstreams":[["patient_admin","Patient administration and consent",["patient_reference","consent_record","administrative_request"],["register_patient","record_consent_status","route_request"]],["appointments","Appointments and care-team coordination",["appointment","referral","care_team_handover","followup_event"],["schedule_appointment","track_referral","coordinate_handover","track_followup"]],["clinical_records","Clinical documentation administration",["clinical_document_reference","document_version","review_status","release_approval"],["prepare_document_shell","route_to_psychiatrist_review","track_authorised_release"], true],["practice_operations","Practice and claims operations",["roster","claim_pack","account_item","reconciliation_reference"],["coordinate_roster","prepare_claim_pack","track_claim_status"]]],"dataClasses":[["patient_identity","SPECIAL_PERSONAL_HEALTH","ASSIGNED_CARE_TEAM_ONLY"],["psychiatric_clinical_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_PSYCHIATRIST_AND_APPROVED_CARE_TEAM"],["prescription_and_medicine_records","HIGHLY_RESTRICTED_REGULATED","AUTHORISED_PRESCRIBER_AND_PHARMACY_ROLES"],["practice_administration","CONFIDENTIAL","ADMIN_ROLE_MINIMUM_NECESSARY"]],"integrations":["calendar","document_storage","email","accounting"],"boundaries":["mrAI coordinates psychiatry practice administration only; it does not assess mental state, diagnose, triage, prescribe, recommend medication or direct treatment.","Only appropriately qualified and authorised psychiatrists and care professionals make clinical decisions, prescribe, interpret records and approve clinical documents.","Clinical notes, patient identity and medicine records must be isolated from general assistant and administrative access by purpose-limited least-privilege controls.","Urgent risk or emergency disclosures must be routed to the practice's approved clinical and emergency procedures; mrAI does not perform crisis assessment."]},
    {"id":"manufacturing_operations","profession":"Manufacturing organisation / Plant operations","domain":"industrial_manufacturing_operations","practiceModels":["JOB_SHOP_MANUFACTURER","DISCRETE_MANUFACTURER","PROCESS_MANUFACTURER","FOOD_OR_PHARMA_MANUFACTURER","MULTI_SITE_MANUFACTURING_GROUP"],"setupAreas":["product_and_bom_register","production_planning_and_scheduling","work_orders_and_routing","materials_and_inventory_control","machine_and_maintenance_register","quality_and_nonconformance","supplier_and_incoming_materials","traceability_and_batch_records","dispatch_and_customer_orders","plant_performance_reporting"],"workstreams":[["production_control","Production planning and work orders",["production_plan","work_order","routing","shift_record"],["prepare_production_schedule","release_work_order_with_approval","track_operation_status"]],["materials","Materials, BOM and inventory",["item_master","bill_of_materials","material_lot","stock_movement"],["track_material_availability","prepare_replenishment_request","record_authorised_stock_movement"]],["quality","Quality inspection and nonconformance",["inspection_record","nonconformance","corrective_action","release_review"],["schedule_inspection","record_quality_event","route_disposition_to_quality_authority"]],["maintenance","Asset maintenance and downtime",["equipment_asset","maintenance_plan","work_request","downtime_event"],["schedule_maintenance","log_breakdown","track_work_order"]],["traceability_dispatch","Batch traceability and dispatch",["batch_record","genealogy_link","packaging_record","dispatch_note"],["track_batch_genealogy","prepare_dispatch_pack","record_delivery_status"]]],"dataClasses":[["production_and_customer_orders","CONFIDENTIAL_OPERATIONAL","PLANT_ROLES_BY_WORK_AREA"],["product_design_and_bom","RESTRICTED_INTELLECTUAL_PROPERTY","ENGINEERING_AND_PRODUCTION_AUTHORITY"],["quality_and_batch_records","RESTRICTED_QUALITY","AUTHORISED_QUALITY_AND_RELEASE_ROLES"],["worker_and_shift_records","RESTRICTED_PERSONAL","MANAGERIAL_ROLE_MINIMUM_NECESSARY"]],"integrations":["calendar","document_storage","email","accounting"],"boundaries":["mrAI coordinates manufacturing administration and traceability; it does not design or modify machine controls, production recipes, process parameters or safety systems.","Only authorised production, engineering, quality and safety personnel approve work orders, process changes, deviations, product release and safety-critical actions.","No autonomous machine operation, equipment interlock changes, hazardous process instructions or product conformity certification.","Production records must preserve lot/batch genealogy, source data, revision history and accountable human approvals."]},
    {"id":"midwifery_practice_operations","profession":"Midwifery practice and maternity service operations","domain":"regulated_maternity_care","practiceModels":["INDEPENDENT_MIDWIFE","MIDWIFERY_PRACTICE","MATERNITY_UNIT","COMMUNITY_MATERNITY_SERVICE"],"setupAreas":["maternity_intake_and_consent","midwife_roster_and_capacity","antenatal_and_postnatal_appointment_admin","referral_and_handover_tracking","birth_record_administration","equipment_and_supply_tracking","claims_and_service_reporting"],"workstreams":[["maternity_intake","Maternity intake and consent",["patient_reference","consent_record","maternity_admin_request"],["register_patient","record_consent_status","route_clinical_question"]],["care_schedule","Antenatal and postnatal administration",["appointment","approved_followup_reference","attendance"],["coordinate_booking","track_attendance","send_approved_reminder"]],["referrals_handover","Referral and handover coordination",["referral_record","handover_record","receipt_acknowledgement"],["track_referral","coordinate_authorised_handover","record_receipt"]],["practice_operations","Practice and service operations",["midwife_roster","equipment_log","supply_record","claim_pack"],["coordinate_roster","track_equipment_checks","prepare_claim_pack"]]],"dataClasses":[["maternity_identity","SPECIAL_PERSONAL_HEALTH","ASSIGNED_MATERNITY_CARE_TEAM_ONLY"],["maternity_clinical_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_MIDWIVES_AND_CARE_TEAM"],["practice_administration","CONFIDENTIAL","ADMIN_ROLE_MINIMUM_NECESSARY"]],"integrations":["calendar","document_storage","email","accounting"],"boundaries":["Administrative coordination only; no antenatal risk assessment, diagnosis, birth planning, clinical triage, treatment or emergency instruction.","Only appropriately registered and authorised midwives and clinicians make maternity-care decisions and approve clinical records.","Urgent or emergency disclosures follow the service's approved clinical emergency pathway; mrAI does not assess urgency.","Maternity records require purpose-limited access; administrative delegates do not receive clinical access by default."]},
    {"id":"occupational_therapy_practice","profession":"Occupational therapy practice operations","domain":"regulated_allied_health_services","practiceModels":["INDEPENDENT_OCCUPATIONAL_THERAPIST","OT_PRACTICE","REHABILITATION_SERVICE","MULTIDISCIPLINARY_ALLIED_HEALTH_TEAM"],"setupAreas":["referral_and_client_intake","consent_and_access_controls","therapist_roster_and_appointments","equipment_and_assistive_device_tracking","authorised_session_plan_admin","report_review_and_release","funding_and_claims_admin"],"workstreams":[["intake","Referral and client administration",["referral_record","client_reference","consent_record"],["track_referral","register_client_admin","record_consent_status"]],["appointments","Therapist and session coordination",["therapist_roster","appointment","attendance"],["coordinate_booking","track_attendance","manage_capacity"]],["equipment","Equipment and assistive-device administration",["equipment_register","device_issue_record","maintenance_request"],["track_device_allocation","log_maintenance_request","record_return"]],["reports_claims","Reports and claims workflow",["document_version","review_record","claim_pack"],["prepare_document_shell","route_to_therapist_review","prepare_claim_pack"], true]],"dataClasses":[["client_identity","SPECIAL_PERSONAL_HEALTH","ASSIGNED_THERAPIST_AND_APPROVED_TEAM"],["therapy_and_assessment_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_OCCUPATIONAL_THERAPIST_ONLY"],["practice_administration","CONFIDENTIAL","ADMIN_ROLE_MINIMUM_NECESSARY"]],"integrations":["calendar","document_storage","email","accounting"],"boundaries":["No functional assessment, diagnosis, assistive-device prescription, treatment plan or rehabilitation recommendation.","Only appropriately qualified occupational therapists make clinical and functional decisions and approve reports.","Client and assessment records require restricted, purpose-limited access; administrative delegation is not clinical authority."]},
    {"id":"speech_language_therapy_practice","profession":"Speech-language therapy practice operations","domain":"regulated_allied_health_services","practiceModels":["INDEPENDENT_SPEECH_THERAPIST","SPEECH_THERAPY_PRACTICE","SCHOOL_THERAPY_SERVICE","MULTIDISCIPLINARY_ALLIED_HEALTH_TEAM"],"setupAreas":["referral_and_consent_admin","therapist_and_session_scheduling","school_family_and_care_team_coordination","authorised_assessment_session_tracking","report_review_and_release","resource_and_material_register","claims_and_followup_admin"],"workstreams":[["referrals","Referral and consent administration",["referral_record","client_reference","consent_record"],["track_referral","record_consent_status","route_request"]],["sessions","Session and practitioner scheduling",["therapist_roster","appointment","attendance"],["coordinate_booking","track_attendance","manage_waitlist_admin"]],["stakeholders","Family, school and care-team coordination",["authorised_contact","communication_record","handover_record"],["verify_contact_authority","prepare_communication_draft","track_handover_receipt"]],["documentation","Assessment and report workflow",["assessment_session_admin","document_version","release_approval"],["track_session_completion","route_report_for_review","record_authorised_release"], true]],"dataClasses":[["client_identity","SPECIAL_PERSONAL_HEALTH","ASSIGNED_THERAPIST_AND_APPROVED_TEAM"],["communication_and_assessment_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_SPEECH_LANGUAGE_THERAPIST"],["child_and_school_records","RESTRICTED_PERSONAL","PURPOSE_LIMITED_AUTHORISED_ACCESS"]],"integrations":["calendar","document_storage","email"],"boundaries":["No speech/language diagnosis, assessment interpretation, therapy instruction or treatment recommendation.","Only qualified speech-language therapists approve clinical findings, intervention plans and reports.","Children's records and school/family communications require verified guardian or other lawful authority and strict purpose limitation."]},
    {"id":"audiology_practice_operations","profession":"Audiology practice operations","domain":"regulated_audiology_services","practiceModels":["INDEPENDENT_AUDIOLOGIST","AUDIOLOGY_PRACTICE","HEARING_CARE_CENTRE","HOSPITAL_AUDIOLOGY_SERVICE"],"setupAreas":["referral_and_patient_intake","audiologist_roster_and_booth_scheduling","equipment_calibration_and_service_tracking","hearing_device_inventory_admin","test_and_report_status_tracking","consent_and_privacy_controls","claims_and_followup_admin"],"workstreams":[["intake","Referral and patient administration",["referral_record","patient_reference","consent_record"],["track_referral","register_patient_admin","record_consent_status"]],["capacity","Audiologist and testing capacity",["audiologist_roster","booth_booking","appointment"],["coordinate_booking","manage_booth_capacity","track_attendance"]],["equipment","Audiology equipment and device administration",["audiometer_record","calibration_certificate","hearing_device_stock"],["track_calibration_due","log_service_request","track_device_stock"]],["reports","Test and report workflow",["test_session_reference","report_version","release_approval"],["track_test_completion","route_results_to_audiologist","record_authorised_release"], true]],"dataClasses":[["patient_identity","SPECIAL_PERSONAL_HEALTH","ASSIGNED_AUDIOLOGY_TEAM"],["audiology_test_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_AUDIOLOGIST_ONLY"],["hearing_device_and_claim_records","CONFIDENTIAL","ROLE_SCOPED_PRACTICE_ACCESS"]],"integrations":["calendar","document_storage","email","accounting"],"boundaries":["No hearing test interpretation, diagnosis, device prescription, fitting recommendation or clinical advice.","Only qualified audiologists approve test interpretation, hearing-care decisions and clinical reports.","Calibration and equipment status are administrative records; mrAI does not certify measurement validity."]},
    {"id":"optometry_practice_operations","profession":"Optometry practice operations","domain":"regulated_optometry_services","practiceModels":["INDEPENDENT_OPTOMETRIST","OPTOMETRY_PRACTICE","MULTI_BRANCH_OPTICAL_GROUP","HOSPITAL_EYE_SERVICE"],"setupAreas":["patient_intake_and_consent","optometrist_roster_and_exam_capacity","equipment_calibration_tracking","spectacle_and_contact_lens_order_admin","referral_and_report_tracking","stock_and_supplier_management","claims_and_recall_admin"],"workstreams":[["patient_admin","Patient intake and consent",["patient_reference","consent_record","administrative_request"],["register_patient_admin","record_consent_status","route_clinical_request"]],["appointments","Optometrist and examination capacity",["optometrist_roster","appointment","attendance"],["coordinate_booking","manage_exam_capacity","send_approved_reminder"]],["optical_orders","Optical product and supplier administration",["spectacle_order","contact_lens_order","supplier_delivery"],["track_order","chase_supplier","record_receipt"]],["equipment_referrals","Equipment and referral workflow",["equipment_record","calibration_reference","referral_record","report_release"],["track_service_due","track_referral_receipt","route_report_for_review"]]],"dataClasses":[["patient_identity","SPECIAL_PERSONAL_HEALTH","ASSIGNED_OPTOMETRY_TEAM"],["eye_examination_records","HIGHLY_RESTRICTED_HEALTH","AUTHORISED_OPTOMETRIST_ONLY"],["optical_orders_and_payment","CONFIDENTIAL","ROLE_SCOPED_PRACTICE_ACCESS"]],"integrations":["calendar","document_storage","email","accounting"],"boundaries":["No eye diagnosis, prescription, test interpretation, treatment recommendation or clinical advice.","Only qualified optometrists and other authorised eye-care professionals make clinical decisions and approve prescriptions/reports.","Patient examination records remain restricted; optical retail administration does not grant clinical-record access."]},
  ].map((config) => freezeProfile({
    ...config,
    professionalBoundaries: config.professionalBoundaries || config.boundaries || [],
    workstreams: config.workstreams.map(([id, name, records, actions, requiresReview]) => ({ id, name, records, actions, requiresReview: requiresReview === true })),
    dataClasses: config.dataClasses.map(([id, sensitivity, defaultAccess]) => ({ id, sensitivity, defaultAccess })),
    integrations: config.integrations.map((id) => ({
      id,
      optional: true,
      permissions: id === 'calendar'
        ? ['availability.read', 'events.create_with_approval']
        : id === 'document_storage'
          ? ['files.read_if_selected', 'files.create', 'files.share_with_approval']
          : id === 'email'
            ? ['messages.read_if_selected', 'drafts.create', 'messages.send_with_approval']
            : ['invoices.prepare', 'payments.read_if_selected']
    }))
  }))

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
      actions: [...workstream.actions],
      requiresReview: workstream.requiresReview === true,
      dependsOn: [...(workstream.dependsOn || [])]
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
