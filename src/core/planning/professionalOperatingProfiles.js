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
    }
  ].map((config) => freezeProfile({
    ...config,
    workstreams: config.workstreams.map(([id, name, records, actions]) => ({ id, name, records, actions })),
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
\n].map(Object.freeze));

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
