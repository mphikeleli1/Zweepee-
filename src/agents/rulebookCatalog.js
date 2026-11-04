// Step 2 Part A: 38 Registered Rule Books Catalog

function createRuleBookDeclaration(code, name, options = {}) {
  return Object.freeze({
    code,
    name,
    render_shape: options.render_shape || 'FLOW_STEPPER',
    is_purchase_rule_book: options.is_purchase_rule_book || false,
    depth_layer_under: options.depth_layer_under || [],
    serves: options.serves || 'All users',
    problem: options.problem || '',
    core_functions: options.core_functions || [],
    price_fetchers: options.price_fetchers || [],
    boundary: options.boundary || 'mrAI prepares, routes, evidences. Registered professional certifies/advises.',
    monetisation: options.monetisation || 'free or flat preparation fee',
    line: options.line || '',
    evidence_chain: options.evidence_chain || [],
    escalation_ladder: options.escalation_ladder || [],
    regulators: options.regulators || [],
    binding_threshold: options.binding_threshold || 'user_approval',
    failure_mode: options.failure_mode || 'gap_declaration',
    memory_scope: options.memory_scope || [],
    metrics: options.metrics || [],
    handoff_triggers: options.handoff_triggers || [],
    consent_class: options.consent_class || 'per_purpose',
    retention: options.retention || '7_years',
    data_sources_freshness: options.data_sources_freshness || 'daily',
    kill_switch: options.kill_switch || 'per_user',
    audit_surface: options.audit_surface || [],
    currency: options.currency || 'ZAR',
    language_scope: options.language_scope || ['en', 'zu', 'xh', 'af'],
    accessibility_scope: options.accessibility_scope || ['voice', 'text'],
    dependencies: options.dependencies || [],
    version: '1.0.0',
    cost_ceiling: options.cost_ceiling !== undefined ? options.cost_ceiling : 500000,
    rate_limit: options.rate_limit || { per_hour: 100, per_day: 1000, per_week: 5000 },
    exclusion_list: options.exclusion_list || [],
    cross_vertical_restrictions: options.cross_vertical_restrictions || 'per_consent',
    test_suite: options.test_suite || 'required',
    observability_target: options.observability_target || 'founder_dashboard',
    effective_date: options.effective_date || new Date().toISOString().split('T')[0],
    // Cohort Engine Three Fields
    cohort_eligible: options.cohort_eligible !== undefined ? options.cohort_eligible : true,
    cohort_consent: options.cohort_consent || 'per_request',
    cohort_k_minimum: options.cohort_k_minimum || 50,
    sub_flows: options.sub_flows || {}
  });
}

export const TEN_PROFESSIONAL_FUNCTIONS = Object.freeze([
  'referral',
  'drafting',
  'chasing',
  'compliance',
  'cpd',
  'case_files',
  'billing',
  'reference',
  'client_history',
  'appointments'
]);

export function createProfessionSubFlows(professionTitle, councilName, tariffApiGap) {
  return Object.freeze({
    referral: `Routes vetted prospective clients to licensed ${professionTitle}.`,
    drafting: `Assembles pre-consultation dossiers, intake notes, and template drafts.`,
    chasing: `Follows up on outstanding client documents, evidence packs, and counterparty responses.`,
    compliance: `Tracks ${councilName} statutory rules, ethical codes, and audit surfaces.`,
    cpd: `Maintains verified CPD points register and annual renewal filing deadline.`,
    case_files: `Secure client matter file custody in encrypted WORM vault.`,
    billing: `Generates fee invoices, trust accounting logs, and fee agreement mandates.`,
    reference: `Indexes statutory citations, council fee tariffs, and precedents (${tariffApiGap}).`,
    client_history: `Consolidated chronologies, previous interactions, and cross-vertical notes.`,
    appointments: `Coordinates scheduling, calendar syncing, and pre-meeting reminder nudges.`
  });
}

export const CANONICAL_LEGAL_SERVICE = Object.freeze(createRuleBookDeclaration(
  'LEGAL_SERVICE',
  'Legal Rule Book',
  {
    render_shape: 'ACTION_PACK',
    serves: 'Individuals and businesses requiring dispute resolution, statutory legal packs, and legal routing',
    problem: 'Complex civil, CCMA, maintenance, municipal, police clearance, and court procedures',
    core_functions: [
      'ccma_dispute_prep',
      'police_clearance_dossier_assembly',
      'maintenance_filing_prep',
      'letter_of_demand_drafting',
      'legal_brief_assembly'
    ],
    price_fetchers: ['DECLARED_GAP: Department of Justice Court Portal API', 'DECLARED_GAP: CCMA Case Management API'],
    boundary: 'mrAI gathers evidence, prepares court dossiers, and routes to admitted attorneys or statutory forums. Never provides legal advice or representation.',
    monetisation: 'free for statutory forms; R150 flat fee once-off for custom dossiers',
    line: 'Legal dispute packaging, statutory tribunal filing packs, and attorney brief assembly.',
    evidence_chain: ['court_dossier_sha256', 'lpc_mandate_acceptance_hash', 'service_affidavit_log'],
    escalation_ladder: ['Admitted Attorney / Advocate', 'Legal Practice Council (LPC)', 'CCMA Senior Commissioner'],
    regulators: ['Legal Practice Council (LPC)', 'Department of Justice', 'CCMA'],
    dependencies: ['FINANCIAL_IDENTITY']
  }
));

export const CANONICAL_TAX_ENGINE = Object.freeze(createRuleBookDeclaration(
  'TAX_ENGINE',
  'Tax Rule Book',
  {
    render_shape: 'ACTION_PACK',
    serves: 'Taxpayers, SMEs, and provisional tax practitioners across South Africa',
    problem: 'SARS eFiling navigation, IT12/IT14 returns, VAT reconciliation, and penalty disputes',
    core_functions: [
      'sars_notice_of_objection_dossier',
      'vat_reconciliation_prep',
      'provisional_tax_irp6_calculation_prep',
      'tax_clearance_status_verifier',
      'supporting_documents_index'
    ],
    price_fetchers: ['DECLARED_GAP: SARS eFiling Registered Practitioner API', 'DECLARED_GAP: CIPC Tax Interface API'],
    boundary: 'mrAI indexes receipts, calculates schedule drafts, and formats dispute packs. Registered Tax Practitioner or taxpayer lodges on SARS eFiling.',
    monetisation: 'free for basic tax clearance check; R150 flat fee once-off per objection dossier or R299/mo SME Back Office',
    line: 'SARS compliance calculation, objection dossier preparation, and tax supporting document indexing.',
    evidence_chain: ['it14_support_manifest_hash', 'sars_efiling_dossier_sha256', 'practitioner_mandate_signature'],
    escalation_ladder: ['Registered Tax Practitioner', 'Office of the Tax Ombud', 'SARS Appeals Committee'],
    regulators: ['SARS', 'Office of the Tax Ombud'],
    dependencies: ['FINANCIAL_IDENTITY']
  }
));

export const THIRTY_EIGHT_RULE_BOOKS = Object.freeze({
  LEGAL_SERVICE: CANONICAL_LEGAL_SERVICE,
  TAX_ENGINE: CANONICAL_TAX_ENGINE,
  // Health (5)
  HEALTH_TRIAGE: createRuleBookDeclaration(
    'HEALTH_TRIAGE',
    'Health Triage Rule Book',
    {
      serves: 'Patients seeking initial intake preparation and health facility routing',
      problem: 'Unstructured symptoms requiring emergency vs clinic routing without clinical advice',
      core_functions: ['symptom_intake_categorisation', 'facility_routing', 'emergency_contact_dispatch'],
      price_fetchers: ['DECLARED_GAP: National Health Facility Registry API'],
      boundary: 'mrAI prepares patient summary, routes to facility/EMS, evidences dispatch. Never diagnoses or prescribes.',
      monetisation: 'free',
      line: 'Emergency routing and clinic intake dossier preparation.',
      evidence_chain: ['timestamped_symptom_log', 'routing_receipt_sha256'],
      escalation_ladder: ['EMS Call Center', 'Local Clinic Emergency Desk', '112 Emergency'],
      regulators: ['HPCSA', 'National Department of Health'],
      dependencies: ['LOCATION_SERVICE']
    }
  ),

  HEALTH_REFERENCE: createRuleBookDeclaration(
    'HEALTH_REFERENCE',
    'Health Reference Rule Book',
    {
      serves: 'Citizens seeking public health documentation and reference citations',
      problem: 'Public confusion around verified medical guidance and health statutes',
      core_functions: ['guideline_retrieval', 'statutory_citation', 'reference_pack_assembly'],
      price_fetchers: ['DECLARED_GAP: SA Health Guidelines Registry'],
      boundary: 'mrAI cites public statutory health guidance verbatim. Never interprets or advises.',
      monetisation: 'free',
      line: 'Statutory medical references and clinical guidelines.',
      evidence_chain: ['statute_citation_hash', 'guideline_publication_id'],
      escalation_ladder: ['DoH Information Officer'],
      regulators: ['National Department of Health'],
      dependencies: ['GOVERNMENT_REFERENCE']
    }
  ),

  HEALTH_ADMIN: createRuleBookDeclaration(
    'HEALTH_ADMIN',
    'Health Admin Rule Book',
    {
      serves: 'Patients navigating medical aid claims, pre-authorisations, and hospital paperwork',
      problem: 'Complex medical bureaucracy and pre-authorisation forms',
      core_functions: ['preauth_dossier_assembly', 'claim_form_autofill', 'hospital_booking_pack'],
      price_fetchers: ['DECLARED_GAP: Medical Scheme Intermediary API'],
      boundary: 'mrAI prepares paperwork and routes to medical scheme. Never evaluates clinical necessity.',
      monetisation: 'free or flat preparation fee (R150 once-off)',
      line: 'Medical aid pre-auth and hospital admin pack.',
      evidence_chain: ['preauth_submission_receipt', 'doctor_motivation_attachment_sha256'],
      escalation_ladder: ['Scheme Dispute Committee', 'Council for Medical Schemes (CMS)'],
      regulators: ['Council for Medical Schemes (CMS)'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  HEALTH_PATIENT_PREP: createRuleBookDeclaration(
    'HEALTH_PATIENT_PREP',
    'Health Patient Prep Rule Book',
    {
      serves: 'Patients preparing for consultations, operations, or check-ups',
      problem: 'Unprepared patients with fragmented medical records and questions',
      core_functions: ['patient_chronology_prep', 'question_checklist_generation', 'record_bundling'],
      price_fetchers: ['DECLARED_GAP: NHI Digital Health Exchange API'],
      boundary: 'mrAI organizes user-supplied history into a consultation pack. Doctor conducts examination.',
      monetisation: 'free',
      line: 'Consultation preparation pack and history dossier.',
      evidence_chain: ['consultation_pack_hash'],
      escalation_ladder: ['Consulting Practitioner Practice Manager'],
      regulators: ['HPCSA'],
      dependencies: ['USER_VAULT']
    }
  ),

  HEALTH_COMPLIANCE: createRuleBookDeclaration(
    'HEALTH_COMPLIANCE',
    'Health Compliance Rule Book',
    {
      serves: 'Healthcare facilities and private practitioners',
      problem: 'OHSC standards, hazardous waste compliance, and HPCSA practice regulations',
      core_functions: ['audit_checklist_prep', 'ohsc_compliance_tracking', 'inspection_dossier_prep'],
      price_fetchers: ['DECLARED_GAP: OHSC Inspectorate Portal API'],
      boundary: 'mrAI compiles compliance evidence. Inspector or certified auditor certifies.',
      monetisation: 'R299/month SME back-office subscription or R150 flat fee',
      line: 'OHSC and HPCSA practice compliance calendar and filings.',
      evidence_chain: ['audit_checklist_sha256', 'compliance_certificate_registry'],
      escalation_ladder: ['Office of Health Standards Compliance (OHSC)'],
      regulators: ['OHSC', 'HPCSA'],
      dependencies: ['COMPLIANCE_CALENDAR_STANDALONE']
    }
  ),

  // Professions (15) with explicit 10-function sub-flows
  PROFESSION_DOCTOR: createRuleBookDeclaration(
    'PROFESSION_DOCTOR',
    'Profession Doctor Rule Book',
    {
      serves: 'Medical doctors (GPs, specialists) and their patients',
      problem: 'Administrative overload, booking routing, and pre-consultation dossiers',
      core_functions: ['appointment_routing', 'intake_dossier_assembly', 'hpcsa_fee_schedule_reference'],
      price_fetchers: ['DECLARED_GAP: Discovery Health IDN & Medswitch API'],
      boundary: 'mrAI prepares and routes. Doctor diagnoses, treats, and prescribes.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Doctor practice back-office and patient intake routing.',
      evidence_chain: ['appointment_confirmation_hash', 'patient_consent_record'],
      escalation_ladder: ['Practice Manager', 'HPCSA'],
      regulators: ['HPCSA'],
      dependencies: ['HEALTH_ADMIN'],
      sub_flows: createProfessionSubFlows('Doctor', 'HPCSA', 'DECLARED_GAP: Discovery Health / Medswitch API')
    }
  ),

  PROFESSION_LAWYER: createRuleBookDeclaration(
    'PROFESSION_LAWYER',
    'Profession Lawyer Rule Book',
    {
      serves: 'Attorneys, advocates, and clients requiring legal consultation intake',
      problem: 'Unorganized client briefs, court deadline tracking, and fee agreement admin',
      core_functions: ['client_brief_dossier_prep', 'court_timeline_tracking', 'lpc_mandate_assembly'],
      price_fetchers: ['DECLARED_GAP: Legal Practice Council (LPC) Registry API'],
      boundary: 'mrAI prepares client brief and evidence. Admitted attorney advises and represents.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Attorney consultation intake and matter timeline tracking.',
      evidence_chain: ['mandate_acceptance_hash', 'dossier_sha256'],
      escalation_ladder: ['Senior Partner', 'Legal Practice Council (LPC)'],
      regulators: ['Legal Practice Council (LPC)'],
      dependencies: ['LEGAL_SERVICE'],
      sub_flows: createProfessionSubFlows('Attorney/Advocate', 'LPC', 'DECLARED_GAP: LPC Fee Guideline API')
    }
  ),

  PROFESSION_ACCOUNTANT: createRuleBookDeclaration(
    'PROFESSION_ACCOUNTANT',
    'Profession Accountant Rule Book',
    {
      serves: 'Professional accountants (SAIPA, SAICA) and SME business owners',
      problem: 'Disorganized receipts, bank statement parsing, and management account prep',
      core_functions: ['slip_ingestion_pack', 'ledger_reconciliation_prep', 'tax_pack_assembly'],
      price_fetchers: ['DECLARED_GAP: SAIPA / SAICA Member Portal API'],
      boundary: 'mrAI reconciles and prepares books. Certified accountant signs off financial statements.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Bookkeeping reconciliation and accounting sign-off dossier.',
      evidence_chain: ['ledger_reconciliation_hash', 'bank_statement_match_log'],
      escalation_ladder: ['Managing Accountant', 'SAICA/SAIPA Disciplinary Board'],
      regulators: ['SAICA', 'SAIPA', 'IRBA'],
      dependencies: ['TAX_ENGINE'],
      sub_flows: createProfessionSubFlows('Accountant', 'SAICA/SAIPA', 'DECLARED_GAP: SAICA Tariff Schedule')
    }
  ),

  PROFESSION_ENGINEER: createRuleBookDeclaration(
    'PROFESSION_ENGINEER',
    'Profession Engineer Rule Book',
    {
      serves: 'Professional engineers (Pr.Eng / ECSA) and construction/project clients',
      problem: 'Site inspection logging, compliance certificate dossiers, and SANS standards cross-checking',
      core_functions: ['site_inspection_evidence_pack', 'ecsa_logbook_formatting', 'sans_spec_assembly'],
      price_fetchers: ['DECLARED_GAP: ECSA Member Verification API'],
      boundary: 'mrAI tracks site logs and formats reports. Registered Pr.Eng signs and certifies.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Engineering inspection log and certification dossier.',
      evidence_chain: ['inspection_photo_gps_hash', 'ecsa_stamp_verification'],
      escalation_ladder: ['Principal Engineer', 'ECSA'],
      regulators: ['Engineering Council of South Africa (ECSA)'],
      dependencies: ['CONSTRUCTION_RULE_BOOK'],
      sub_flows: createProfessionSubFlows('Engineer', 'ECSA', 'DECLARED_GAP: ECSA Tariff Guidelines API')
    }
  ),

  PROFESSION_ARCHITECT: createRuleBookDeclaration(
    'PROFESSION_ARCHITECT',
    'Profession Architect Rule Book',
    {
      serves: 'Registered architects (SACAP) and property owners seeking council submission',
      problem: 'Municipal building plan submission bureaucracy and SACAP documentation',
      core_functions: ['council_submission_pack', 'zoning_extract_assembly', 'sacap_mandate_prep'],
      price_fetchers: ['DECLARED_GAP: Municipal Town Planning Portal API'],
      boundary: 'mrAI compiles submission forms and coordinates courier. SACAP architect signs plans.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Architectural council submission pack and SACAP mandate.',
      evidence_chain: ['plan_submission_receipt', 'sacap_declaration_hash'],
      escalation_ladder: ['Lead Architect', 'SACAP'],
      regulators: ['South African Council for the Architectural Profession (SACAP)'],
      dependencies: ['HOME_RENOVATION_CAD'],
      sub_flows: createProfessionSubFlows('Architect', 'SACAP', 'DECLARED_GAP: SACAP Fee Scales API')
    }
  ),

  PROFESSION_PHARMACIST: createRuleBookDeclaration(
    'PROFESSION_PHARMACIST',
    'Profession Pharmacist Rule Book',
    {
      serves: 'Community pharmacies, hospital pharmacists, and medication users',
      problem: 'Prescription routing, repeat script scheduling, and SAPC dispensing records',
      core_functions: ['prescription_routing_dossier', 'repeat_schedule_tracking', 'sapc_register_prep'],
      price_fetchers: ['DECLARED_GAP: SAPC Dispensing Verification API'],
      boundary: 'mrAI routes valid prescription and schedules pickup. Pharmacist validates and dispenses.',
      monetisation: 'R299/month solo professional platform or R150 flat preparation fee',
      line: 'Prescription routing and repeat collection coordination.',
      evidence_chain: ['doctor_script_hash', 'dispense_collection_pin'],
      escalation_ladder: ['Responsible Pharmacist', 'SAPC'],
      regulators: ['South African Pharmacy Council (SAPC)'],
      dependencies: ['HEALTH_ADMIN'],
      sub_flows: createProfessionSubFlows('Pharmacist', 'SAPC', 'DECLARED_GAP: Single Exit Price (SEP) API')
    }
  ),

  PROFESSION_INSURANCE_BROKER: createRuleBookDeclaration(
    'PROFESSION_INSURANCE_BROKER',
    'Profession Insurance Broker Rule Book',
    {
      serves: 'FAIS-accredited insurance brokers, FSPs, and insured policyholders',
      problem: 'Policy comparison collation, FAIS compliance disclosures, and claims logging',
      core_functions: ['policy_schedule_comparison', 'fais_disclosure_pack_prep', 'claim_intake_dossier'],
      price_fetchers: ['DECLARED_GAP: FSCA Regulated Intermediary API'],
      boundary: 'mrAI gathers quotes and policy schedules. Licensed FSP broker advises and binds cover.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Insurance schedule comparison and FAIS compliance pack.',
      evidence_chain: ['fais_disclosure_signoff', 'quote_schedule_comparison_sha256'],
      escalation_ladder: ['Key Individual (KI)', 'Ombud for Financial Services Providers (FAIS Ombud)'],
      regulators: ['Financial Sector Conduct Authority (FSCA)'],
      dependencies: ['ONE_TAP_INSURANCE'],
      sub_flows: createProfessionSubFlows('Insurance Broker', 'FSCA', 'DECLARED_GAP: FSCA Broker Registry')
    }
  ),

  PROFESSION_TAX_PRACTITIONER: createRuleBookDeclaration(
    'PROFESSION_TAX_PRACTITIONER',
    'Profession Tax Practitioner Rule Book',
    {
      serves: 'Registered SARS tax practitioners (RCB registered) and taxpayers',
      problem: 'SARS eFiling profile delegation, supporting document collation, and NOO preparation',
      core_functions: ['supporting_document_indexing', 'notice_of_objection_dossier', 'efiling_intake_pack'],
      price_fetchers: ['DECLARED_GAP: SARS eFiling Registered Practitioner API'],
      boundary: 'mrAI indexes receipts and structures objection draft. Tax practitioner lodges and signs.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'SARS supporting document index and dispute dossier.',
      evidence_chain: ['it14_support_manifest_hash', 'practitioner_mandate_signature'],
      escalation_ladder: ['Controlling Body (SAIT/SAIPA)', 'Tax Ombud South Africa'],
      regulators: ['SARS', 'Office of the Tax Ombud'],
      dependencies: ['TAX_ENGINE'],
      sub_flows: createProfessionSubFlows('Tax Practitioner', 'SARS/SAIT', 'DECLARED_GAP: SARS Practitioner Portal')
    }
  ),

  PROFESSION_PSYCHOLOGIST: createRuleBookDeclaration(
    'PROFESSION_PSYCHOLOGIST',
    'Profession Psychologist Rule Book',
    {
      serves: 'Clinical, counselling, and educational psychologists and clients',
      problem: 'Intake questionnaire management, session scheduling, and POPIA health record handling',
      core_functions: ['intake_questionnaire_collation', 'secure_session_schedule', 'consent_dossier_prep'],
      price_fetchers: ['DECLARED_GAP: HPCSA Board of Psychology Portal API'],
      boundary: 'mrAI coordinates scheduling and intake consents. Psychologist conducts therapy.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Psychology intake questionnaire and appointment management.',
      evidence_chain: ['popia_therapy_consent_hash', 'session_booking_timestamp'],
      escalation_ladder: ['Practice Manager', 'HPCSA Board of Psychology'],
      regulators: ['HPCSA'],
      dependencies: ['CONSCIOUSNESS_LAYER'],
      sub_flows: createProfessionSubFlows('Psychologist', 'HPCSA', 'DECLARED_GAP: PsySSA Tariff Guidelines')
    }
  ),

  PROFESSION_VETERINARIAN: createRuleBookDeclaration(
    'PROFESSION_VETERINARIAN',
    'Profession Veterinarian Rule Book',
    {
      serves: 'Veterinary surgeons, animal clinics, and pet/livestock owners',
      problem: 'Vaccination certificate records, livestock herd health logbooks, and booking admin',
      core_functions: ['vaccination_record_pack', 'livestock_health_logbook', 'savc_prescription_intake'],
      price_fetchers: ['DECLARED_GAP: SAVC Member Register API'],
      boundary: 'mrAI tracks pet/herd logs and schedules visits. SAVC veterinarian examines and treats.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Veterinary health logbook and vaccination certificate tracking.',
      evidence_chain: ['savc_treatment_entry_hash', 'vaccination_certificate_sha256'],
      escalation_ladder: ['Senior Vet', 'South African Veterinary Council (SAVC)'],
      regulators: ['South African Veterinary Council (SAVC)'],
      dependencies: ['AGRICULTURE_RULE_BOOK'],
      sub_flows: createProfessionSubFlows('Veterinarian', 'SAVC', 'DECLARED_GAP: SAVC Recommended Fees API')
    }
  ),

  PROFESSION_DENTIST: createRuleBookDeclaration(
    'PROFESSION_DENTIST',
    'Profession Dentist Rule Book',
    {
      serves: 'Dental practitioners, oral hygienists, and dental patients',
      problem: 'Dental medical aid tariff codes, appointment recall reminders, and lab work tracking',
      core_functions: ['dental_tariff_quote_prep', 'recall_schedule_tracking', 'preauth_lab_pack'],
      price_fetchers: ['DECLARED_GAP: Mediscor / SADA Tariff API'],
      boundary: 'mrAI checks tariff codes and books appointments. Dentist performs dental procedure.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Dental procedure tariff comparison and recall booking.',
      evidence_chain: ['sada_tariff_quote_hash', 'appointment_audit_timestamp'],
      escalation_ladder: ['Practice Manager', 'HPCSA Medical & Dental Board'],
      regulators: ['HPCSA', 'SADA'],
      dependencies: ['HEALTH_ADMIN'],
      sub_flows: createProfessionSubFlows('Dentist', 'HPCSA/SADA', 'DECLARED_GAP: SADA Tariff Schedule API')
    }
  ),

  PROFESSION_PHYSIOTHERAPIST: createRuleBookDeclaration(
    'PROFESSION_PHYSIOTHERAPIST',
    'Profession Physiotherapist Rule Book',
    {
      serves: 'Physiotherapists, biokineticists, and rehabilitation patients',
      problem: 'Post-op rehab timeline tracking, medical aid pre-auth for sessions, and exercise logbooks',
      core_functions: ['rehab_timeline_assembly', 'session_preauth_pack', 'exercise_compliance_log'],
      price_fetchers: ['DECLARED_GAP: SASP Member Portal API'],
      boundary: 'mrAI logs user exercise completion and tracks pre-auth. Physiotherapist conducts therapy.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Rehabilitation timeline and physiotherapy pre-authorisation pack.',
      evidence_chain: ['preauth_approval_hash', 'rehab_session_record'],
      escalation_ladder: ['Practice Lead', 'HPCSA'],
      regulators: ['HPCSA', 'SASP'],
      dependencies: ['HEALTH_ADMIN'],
      sub_flows: createProfessionSubFlows('Physiotherapist', 'HPCSA/SASP', 'DECLARED_GAP: SASP Tariff Guidelines')
    }
  ),

  PROFESSION_QUANTITY_SURVEYOR: createRuleBookDeclaration(
    'PROFESSION_QUANTITY_SURVEYOR',
    'Profession Quantity Surveyor Rule Book',
    {
      serves: 'Registered Quantity Surveyors (SACQSP) and construction developers',
      problem: 'Bill of Quantities (BOQ) compilation, tender pricing analysis, and interim payment certs',
      core_functions: ['boq_document_collation', 'tender_variance_analysis_prep', 'payment_cert_dossier'],
      price_fetchers: ['DECLARED_GAP: SACQSP Professional Register API'],
      boundary: 'mrAI collates material schedules and line costs. Registered PrQS issues binding certificates.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Bill of quantities compilation and interim payment certificate dossier.',
      evidence_chain: ['boq_verification_hash', 'jbcc_certificate_sha256'],
      escalation_ladder: ['Principal QS', 'SACQSP'],
      regulators: ['South African Council for the Quantity Surveying Profession (SACQSP)'],
      dependencies: ['CONSTRUCTION_RULE_BOOK'],
      sub_flows: createProfessionSubFlows('Quantity Surveyor', 'SACQSP', 'DECLARED_GAP: SACQSP Fee Scales API')
    }
  ),

  PROFESSION_LAND_SURVEYOR: createRuleBookDeclaration(
    'PROFESSION_LAND_SURVEYOR',
    'Profession Land Surveyor Rule Book',
    {
      serves: 'Professional Land Surveyors (SAGC) and property developers/owners',
      problem: 'Surveyor-General diagram requests, boundary beacon re-establishment packs, and subdivision admin',
      core_functions: ['sg_diagram_retrieval_pack', 'beacon_inspection_log', 'subdivision_filing_prep'],
      price_fetchers: ['DECLARED_GAP: Surveyor-General SG-Diagram Portal API'],
      boundary: 'mrAI pulls public SG diagrams and prepares council pack. Registered Land Surveyor conducts survey.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Surveyor-General diagram retrieval and subdivision dossier.',
      evidence_chain: ['sg_diagram_registry_number', 'sagc_survey_stamp_hash'],
      escalation_ladder: ['Senior Surveyor', 'SAGC'],
      regulators: ['South African Geomatics Council (SAGC)', 'Surveyor-General'],
      dependencies: ['HOUSING_PROPERTY'],
      sub_flows: createProfessionSubFlows('Land Surveyor', 'SAGC', 'DECLARED_GAP: SAGC Tariff Scale')
    }
  ),

  PROFESSION_AUDITOR: createRuleBookDeclaration(
    'PROFESSION_AUDITOR',
    'Profession Auditor Rule Book',
    {
      serves: 'Registered Auditors (IRBA) and commercial enterprise clients',
      problem: 'Audit working papers collation, statutory confirmation letters, and sampling tracking',
      core_functions: ['audit_evidence_indexer', 'bank_confirmation_routing', 'isa_compliance_pack'],
      price_fetchers: ['DECLARED_GAP: IRBA Registered Auditor Verification API'],
      boundary: 'mrAI indexes working papers and reconciles ledgers. Registered Auditor expresses audit opinion.',
      monetisation: 'R299/month solo professional platform or R599/month group practice',
      line: 'Audit working paper indexing and external confirmation pack.',
      evidence_chain: ['working_papers_manifest_hash', 'irba_audit_report_hash'],
      escalation_ladder: ['Audit Partner', 'IRBA Disciplinary Committee'],
      regulators: ['Independent Regulatory Board for Auditors (IRBA)'],
      dependencies: ['TAX_ENGINE'],
      sub_flows: createProfessionSubFlows('Registered Auditor', 'IRBA', 'DECLARED_GAP: IRBA Fee Regulations API')
    }
  ),

  // Business (5)
  SME_BACK_OFFICE: createRuleBookDeclaration(
    'SME_BACK_OFFICE',
    'SME Back Office Rule Book',
    {
      serves: 'Small and medium business owners across South Africa',
      problem: 'Administrative drag across quotes, invoices, compliance, and orders',
      core_functions: ['invoice_quote_generation', 'reconciliation_dashboard', 'compliance_status_check'],
      price_fetchers: ['DECLARED_GAP: CIPC BizPortal & SARS eFiling SME APIs'],
      boundary: 'mrAI prepares commercial documents. Business owner authorizes sends and payments.',
      monetisation: 'R299/month SME back-office subscription or R150 flat fee once-off',
      line: 'All-in-one SME back-office automation suite.',
      evidence_chain: ['invoice_issued_hash', 'reconciliation_audit_record'],
      escalation_ladder: ['Business Owner Escalation'],
      regulators: ['CIPC', 'SARS'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  PROFESSIONAL_BACK_OFFICE: createRuleBookDeclaration(
    'PROFESSIONAL_BACK_OFFICE',
    'Professional Back Office Rule Book',
    {
      serves: 'Solo practitioners and independent licensed consultants',
      problem: 'Billing friction, CPD tracking, trust accounting records, and client file custody',
      core_functions: ['fisp_billing_pack', 'cpd_points_ledger', 'client_matter_file_vault'],
      price_fetchers: ['DECLARED_GAP: Statutory Council CPD Registries'],
      boundary: 'mrAI formats billing and tracks CPD logs. Practitioner maintains statutory duty.',
      monetisation: 'R299/month solo professional platform',
      line: 'Professional practice management and statutory tracking.',
      evidence_chain: ['matter_file_stamp_sha256', 'billing_invoice_receipt'],
      escalation_ladder: ['Statutory Professional Body'],
      regulators: ['Relevant Statutory Council'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  TENDERS_FUNCTION: createRuleBookDeclaration(
    'TENDERS_FUNCTION',
    'Tenders Function Rule Book',
    {
      serves: 'Bidding enterprises and government contractors',
      problem: 'eTender portal navigation, CSD compliance gaps, SBD documents, and bid packaging',
      core_functions: ['etender_notification_parser', 'csd_status_verifier', 'sbd_document_pack_assembly'],
      price_fetchers: ['DECLARED_GAP: National Treasury eTenders & CSD Portal API'],
      boundary: 'mrAI compiles bid compliance dossier and verifies CSD. Bidder signs and submits tender.',
      monetisation: 'R150 flat fee per tender pack or R299/month subscription',
      line: 'Government eTender compliance packaging and CSD verification.',
      evidence_chain: ['csd_tax_clearance_sha256', 'tender_submission_manifest_hash'],
      escalation_ladder: ['National Treasury OCPO Helpdesk'],
      regulators: ['National Treasury', 'B-BBEE Commission'],
      dependencies: ['COMPLIANCE_CALENDAR_STANDALONE']
    }
  ),

  MARKETING_ENGINE: createRuleBookDeclaration(
    'MARKETING_ENGINE',
    'Marketing Engine Rule Book',
    {
      serves: 'SMEs, local shops, and independent brands',
      problem: 'Fragmented marketing channels, lack of copy assets, and ad campaign confusion',
      core_functions: ['whatsapp_broadcast_copy_prep', 'catalog_flyer_generation', 'meta_ad_drafting'],
      price_fetchers: ['DECLARED_GAP: Meta Marketing API'],
      boundary: 'mrAI drafts promotional copy and campaign flyers. Merchant approves budget and broadcast.',
      monetisation: 'R150 flat campaign fee or included in R299/month subscription',
      line: 'WhatsApp-native promotional campaign and catalog marketing suite.',
      evidence_chain: ['marketing_asset_hash', 'broadcast_approval_timestamp'],
      escalation_ladder: ['Brand Owner'],
      regulators: ['Advertising Regulatory Board (ARB)', 'CPA'],
      dependencies: ['SELL_ON_WHATSAPP']
    }
  ),

  FIND_MY_BUSINESS_ONLINE: createRuleBookDeclaration(
    'FIND_MY_BUSINESS_ONLINE',
    'Find My Business Online Rule Book',
    {
      serves: 'Township, suburban, and rural business owners without online presence',
      problem: 'Invisible businesses missing Google Business Profile, Apple Maps, and local search visibility',
      core_functions: ['gbp_profile_dossier_prep', 'local_citation_builder', 'map_pin_registration_pack'],
      price_fetchers: ['DECLARED_GAP: Google Business Profile API & Apple Maps Connect'],
      boundary: 'mrAI prepares verification documents and geo-pin photos. Business owner verifies phone/postcard.',
      monetisation: 'R150 flat once-off setup fee',
      line: 'Google Maps and search visibility registration pack for local businesses.',
      evidence_chain: ['storefront_geo_photo_hash', 'gbp_verification_submission_hash'],
      escalation_ladder: ['Google Business Support Desk'],
      regulators: ['Consumer Protection Commission'],
      dependencies: ['LOCATION_SERVICE']
    }
  ),

  // Life & Community (5)
  BIRTH_TO_DEATH_FRAME: createRuleBookDeclaration(
    'BIRTH_TO_DEATH_FRAME',
    'Birth to Death Frame Rule Book',
    {
      serves: 'South African citizens across major life stages',
      problem: 'Navigating life milestone bureaucracy (birth registration, schooling, matric, marriage, estate, death)',
      core_functions: ['life_stage_transition_detection', 'milestone_dossier_assembly', 'statutory_civic_routing'],
      price_fetchers: ['DECLARED_GAP: DHA Civic Services Portal API'],
      boundary: 'mrAI prepares milestone civic documents. Citizen/informant signs and submits at DHA.',
      monetisation: 'free for basic civic; R150 flat fee for complex estate/transition packs',
      line: 'Life milestone navigation from birth certificate to estate wrap-up.',
      evidence_chain: ['dha_milestone_receipt_hash'],
      escalation_ladder: ['Department of Home Affairs District Office', 'Master of the High Court'],
      regulators: ['Department of Home Affairs (DHA)', 'Master of the High Court'],
      dependencies: ['LEGAL_SERVICE']
    }
  ),

  TRADITIONAL_LEADERSHIP: createRuleBookDeclaration(
    'TRADITIONAL_LEADERSHIP',
    'Traditional Leadership Rule Book',
    {
      serves: 'Traditional council areas, communal land residents, and traditional leaders (Amakhosi/Izinduna)',
      problem: 'Communal land allocation letters (PTOs), traditional court record keeping, and council resolutions',
      core_functions: ['pto_permission_to_occupy_dossier', 'traditional_court_record_indexing', 'council_levy_receipting'],
      price_fetchers: ['DECLARED_GAP: National House of Traditional & Khoisan Leaders Registry'],
      boundary: 'mrAI formats customary agreements and archives records. Inkosi/Induna signs and presides.',
      monetisation: 'free for residents; customary council support R150 flat',
      line: 'Traditional council administrative support and PTO documentation.',
      evidence_chain: ['traditional_council_resolution_hash', 'pto_letter_sha256'],
      escalation_ladder: ['Traditional Council Executive', 'Provincial House of Traditional Leaders'],
      regulators: ['Department of Cooperative Governance and Traditional Affairs (COGTA)'],
      dependencies: ['HOUSING_PROPERTY']
    }
  ),

  MEN_SERVICES: createRuleBookDeclaration(
    'MEN_SERVICES',
    'Men Services Rule Book',
    {
      serves: 'Men navigating mental health, Fatherhood, CCMA maintenance, prostate health, and wellbeing',
      problem: 'Unaddressed mental distress, maintenance dispute paperwork, and preventative health reluctance',
      core_functions: ['maintenance_court_dossier_prep', 'mental_health_helpline_routing', 'health_screening_schedule'],
      price_fetchers: ['DECLARED_GAP: Department of Justice Maintenance Portal API'],
      boundary: 'mrAI prepares maintenance calculation worksheets and emergency helplines. User acts.',
      monetisation: 'free',
      line: 'Men wellness, maintenance calculation dossier, and support routing.',
      evidence_chain: ['maintenance_worksheet_hash'],
      escalation_ladder: ['SADAG Men Line', 'Family Court Maintenance Clerk'],
      regulators: ['Department of Justice', 'Department of Health'],
      dependencies: ['CONSCIOUSNESS_LAYER']
    }
  ),

  WOMEN_SERVICES: createRuleBookDeclaration(
    'WOMEN_SERVICES',
    'Women Services Rule Book',
    {
      serves: 'Women navigating reproductive health, GBV crisis routing, maintenance enforcement, and maternal support',
      problem: 'Urgent GBV crisis assistance, maintenance recovery backlogs, and maternal grant registration',
      core_functions: ['gbv_crisis_immediate_routing', 'maintenance_enforcement_pack', 'maternal_clinic_booking'],
      price_fetchers: ['DECLARED_GAP: GBV Command Centre Dispatch API'],
      boundary: 'mrAI immediately dispatches emergency crisis routes and prepares court paperwork. Never delays.',
      monetisation: 'free (100% free by law and ethics)',
      line: 'Confidential GBV crisis routing and maternal welfare support.',
      evidence_chain: ['gbv_dispatch_log_hash', 'maintenance_filing_sha256'],
      escalation_ladder: ['GBV Command Centre (0800 150 150)', 'SAPS FCS Unit'],
      regulators: ['Department of Social Development', 'Department of Justice', 'SAPS'],
      dependencies: ['CONSCIOUSNESS_LAYER']
    }
  ),

  KASI_VERTICAL: createRuleBookDeclaration(
    'KASI_VERTICAL',
    'Kasi Vertical Rule Book',
    {
      serves: 'Township spaza shops, taverns, shisanyamas, car washes, and street vendors',
      problem: 'Informal trade compliance, bulk township procurement, and local municipal street trading permits',
      core_functions: ['street_trading_permit_dossier', 'bulk_spaza_order_aggregation', 'gauteng_township_act_compliance'],
      price_fetchers: ['DECLARED_GAP: Township Economic Development Portal API'],
      boundary: 'mrAI bundles group orders and prepares permit filings. Trader pays wholesaler.',
      monetisation: 'free for micro-traders or 1.5% capped group order fee',
      line: 'Township economy informal enterprise formalization and bulk procurement.',
      evidence_chain: ['permit_application_receipt', 'spaza_procurement_split_sha256'],
      escalation_ladder: ['Local Municipality LED Office'],
      regulators: ['Municipal Local Economic Development (LED)', 'GDED'],
      dependencies: ['TOWNSHIP_ECONOMY']
    }
  ),

  // Content & Media (4)
  CONTENT_ENGINE: createRuleBookDeclaration(
    'CONTENT_ENGINE',
    'Content Engine Rule Book',
    {
      serves: 'Creators, SMEs, and digital agencies',
      problem: 'Consistent content generation across social media, WhatsApp Status, and newsletters',
      core_functions: ['content_calendar_planning', 'multilingual_caption_drafting', 'post_scheduling_manifest'],
      price_fetchers: ['DECLARED_GAP: Meta Content Publishing API'],
      boundary: 'mrAI drafts copy and structures schedule. User reviews and publishes.',
      monetisation: 'R150 flat once-off content pack or part of R299/mo subscription',
      line: 'Social and messaging content generation and publishing schedule.',
      evidence_chain: ['content_plan_hash'],
      escalation_ladder: ['Creator Lead'],
      regulators: ['ARB', 'POPIA'],
      dependencies: ['MARKETING_ENGINE']
    }
  ),

  CREATOR_BACK_OFFICE: createRuleBookDeclaration(
    'CREATOR_BACK_OFFICE',
    'Creator Back Office Rule Book',
    {
      serves: 'Digital content creators, podcasters, musicians, and influencers',
      problem: 'Brand deal contracts, SAMRO/CAPASSO royalty tracking, invoice chasing, and tax deduction collation',
      core_functions: ['brand_deal_agreement_dossier', 'royalty_audit_preparation', 'creator_expense_indexer'],
      price_fetchers: ['DECLARED_GAP: SAMRO / CAPASSO Portal API'],
      boundary: 'mrAI compiles contract deliverables and calculates royalties. Creator signs contract.',
      monetisation: 'R299/month solo professional platform or R150 flat contract review',
      line: 'Creator contract drafting, royalty tracking, and tax indexing.',
      evidence_chain: ['brand_agreement_sha256', 'royalty_claim_manifest'],
      escalation_ladder: ['Creator Management Agent'],
      regulators: ['SAMRO', 'CAPASSO', 'SARS'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  CHANNEL_FOR_LOYALTY: createRuleBookDeclaration(
    'CHANNEL_FOR_LOYALTY',
    'Channel for Loyalty Rule Book',
    {
      serves: 'Retail brands, coffee shops, salons, and recurring local businesses',
      problem: 'Lost stamp cards, disconnected customer loyalty, and poor customer retention',
      core_functions: ['whatsapp_loyalty_card_manager', 'rewards_balance_tracking', 'redemption_otp_validation'],
      price_fetchers: ['DECLARED_GAP: Loyalty Ledger Cloudflare KV Store'],
      boundary: 'mrAI tracks points balance and issues 1-time redemption codes. Merchant honors reward.',
      monetisation: 'R299/month SME back-office subscription or 1.5% store commission',
      line: 'WhatsApp-native digital loyalty punch cards and instant rewards.',
      evidence_chain: ['loyalty_stamp_sha256', 'redemption_audit_log'],
      escalation_ladder: ['Store Owner'],
      regulators: ['Consumer Goods and Services Ombud (CGSO)'],
      dependencies: ['SELL_ON_WHATSAPP']
    }
  ),

  GENERATE_AI_MEDIA: createRuleBookDeclaration(
    'GENERATE_AI_MEDIA',
    'Generate AI Media Rule Book',
    {
      serves: 'Businesses requiring professional product mockups, audio announcements, and social visuals',
      problem: 'High agency fees for basic product imaging, voiceovers, and promotional graphics',
      core_functions: ['product_mockup_generation', 'workers_ai_image_prompt_prep', 'tts_voiceover_generation'],
      price_fetchers: ['DECLARED_GAP: Cloudflare Workers AI Media API'],
      boundary: 'mrAI coordinates Workers AI generation prompts. User approves output.',
      monetisation: 'R150 flat media pack or included in R299/mo subscription',
      line: 'AI product image and voiceover generation suite.',
      evidence_chain: ['ai_generation_request_hash', 'asset_r2_storage_url'],
      escalation_ladder: ['Platform Creative Lead'],
      regulators: ['Advertising Regulatory Board (ARB)'],
      dependencies: ['MARKETING_ENGINE']
    }
  ),

  // System (4)
  CONVENIENCE_LAYER: createRuleBookDeclaration(
    'CONVENIENCE_LAYER',
    'Convenience Layer Rule Book',
    {
      serves: 'Everyday consumers wanting fast-path recurring orders and friction-free reminders',
      problem: 'Repetitive daily friction (re-ordering weekly essentials, remembering meter reloads)',
      core_functions: ['one_tap_reorder_trigger', 'predictive_reminder_prompt', 'session_preference_memory'],
      price_fetchers: ['DECLARED_GAP: Fast-Path KV Preference Cache'],
      boundary: 'mrAI prompts timed 1-tap suggestions. User taps to confirm any binding purchase.',
      monetisation: 'free',
      line: 'Predictive convenience routines and 1-tap repeat actions.',
      evidence_chain: ['convenience_prompt_audit_log'],
      escalation_ladder: ['User Passport Settings'],
      regulators: ['POPIA'],
      dependencies: ['USER_PASSPORT_DO']
    }
  ),

  STICKINESS_LAYER: createRuleBookDeclaration(
    'STICKINESS_LAYER',
    'Stickiness Layer Rule Book',
    {
      serves: 'Active mrAI users across multiple service categories',
      problem: 'Fragmented task progress across different life domains without unified tracking',
      core_functions: ['cross_vertical_task_unification', 'status_digest_assembly', 'proactive_nudge_dispatch'],
      price_fetchers: ['DECLARED_GAP: Platform Pulse Line Aggregator'],
      boundary: 'mrAI unifies ongoing task statuses into daily digests. Never acts without consent.',
      monetisation: 'free',
      line: 'Unified multi-task tracker and proactive status digests.',
      evidence_chain: ['digest_dispatch_hash'],
      escalation_ladder: ['Sentinel Health Monitor'],
      regulators: ['POPIA'],
      dependencies: ['CONVENIENCE_LAYER']
    }
  ),

  COMPLIANCE_CALENDAR_STANDALONE: createRuleBookDeclaration(
    'COMPLIANCE_CALENDAR_STANDALONE',
    'Compliance Calendar Standalone Rule Book',
    {
      serves: 'All South African registered businesses (Pty Ltd, CC, Non-Profit)',
      problem: 'Missed statutory deadlines resulting in CIPC deregistration, SARS penalties, and COIDA lapse',
      core_functions: ['statutory_deadline_tracking', 'advance_sms_whatsapp_nudges', 'submission_filing_pack'],
      price_fetchers: ['DECLARED_GAP: CIPC Annual Return & SARS Filing Schedule APIs'],
      boundary: 'mrAI tracks statutory dates and pre-fills annual forms. Director signs and submits.',
      monetisation: 'free for tracking; R150 flat per compliance pack or R299/mo SME Back Office',
      line: 'Automated CIPC, SARS, and COIDA compliance deadline guardian.',
      evidence_chain: ['deadline_notification_sha256', 'filing_proof_receipt'],
      escalation_ladder: ['CIPC Company Registrar', 'SARS Commissioner'],
      regulators: ['CIPC', 'SARS', 'Department of Employment and Labour'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  GRANT_APPLICATIONS: createRuleBookDeclaration(
    'GRANT_APPLICATIONS',
    'Grant Applications Rule Book',
    {
      serves: 'Entrepreneurs, cooperatives, youth enterprises, and community initiatives',
      problem: 'Intimidating DFFE, IDC, NYDA, and SEFA grant application requirements',
      core_functions: ['nyda_grant_dossier_assembly', 'sefa_compliance_checklist', 'business_plan_annexure_pack'],
      price_fetchers: ['DECLARED_GAP: NYDA ERP Portal & SEFA SME Portal APIs'],
      boundary: 'mrAI structures user data into official grant templates. Applicant submits to funder.',
      monetisation: 'free (strictly R0.00 for youth/social grants by policy)',
      line: 'NYDA, SEFA, and IDC enterprise grant preparation pack.',
      evidence_chain: ['grant_dossier_sha256', 'submission_tracking_number'],
      escalation_ladder: ['NYDA Regional Branch Manager', 'SEFA Lending Officer'],
      regulators: ['Department of Small Business Development (DSBD)', 'NYDA'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  // New Rule Books — 20 (Founder Batch)
  CLAIMS: createRuleBookDeclaration(
    'CLAIMS',
    'Unified Claims Rule Book',
    {
      serves: 'Consumers and businesses with unresolved claims across 18 claim categories',
      problem: 'Insurance, medical aid, UIF, COIDA, RAF, SASSA, municipal, warranty, and short-payment friction',
      core_functions: ['claim_intake_triage', 'evidence_dossier_compilation', 'ombud_referral_routing', 'statutory_escalation'],
      price_fetchers: ['DECLARED_GAP: National Claims & Ombud Portal APIs'],
      boundary: 'mrAI prepares claim dossier, calculates discrepancies, and routes to ombud/attorney. Never provides legal advice.',
      monetisation: 'free to investigate; R150 flat to file; recovery percentage capped',
      line: 'Unified claims investigation, evidence assembly, and statutory tribunal filing.',
      evidence_chain: ['claim_dossier_hash', 'statutory_lodgement_receipt_sha256'],
      escalation_ladder: ['Relevant Statutory Ombud', 'Small Claims Court', 'Admitted Attorney'],
      regulators: ['FSCA', 'CMS', 'CGSO', 'Department of Employment and Labour'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  JOB_TASK_SUPPORT: createRuleBookDeclaration(
    'JOB_TASK_SUPPORT',
    'Job Task Support Rule Book',
    {
      serves: 'Employed and independent professionals in their day-to-day work',
      problem: 'Cognitive burden of routine research, drafting, reviewing, and coordinating tasks',
      core_functions: ['task_drafting', 'statutory_research', 'document_review', 'meeting_synthesis'],
      price_fetchers: ['DECLARED_GAP: Professional Research Lexis/Sabinet API'],
      boundary: 'mrAI researches, drafts, and templates. The professional reads, concludes, and signs.',
      monetisation: 'free (excludes back office)',
      line: 'Professional task execution, analysis, and drafting assistance.',
      evidence_chain: ['task_draft_audit_log'],
      escalation_ladder: ['Professional Supervisor'],
      regulators: ['Statutory Professional Councils'],
      dependencies: ['USER_VAULT']
    }
  ),

  PROFESSIONAL_PLATFORM: createRuleBookDeclaration(
    'PROFESSIONAL_PLATFORM',
    'Solo Professional Platform Rule Book',
    {
      serves: 'Solo doctors, lawyers, accountants, engineers, architects, and independent practitioners',
      problem: 'High software overhead, fragmented client intake, billing, and CPD tracking',
      core_functions: ['whatsapp_number_front_door', 'client_matter_vault', 'fisp_billing_engine', 'cpd_logbook'],
      price_fetchers: ['DECLARED_GAP: Statutory Council Practitioner Registries'],
      boundary: 'mrAI runs back-office invisibly under the professional own number. Professional certifies.',
      monetisation: 'R299/month solo professional platform',
      line: 'Invisible operating system for solo licensed practitioners.',
      evidence_chain: ['matter_file_sha256', 'billing_invoice_receipt'],
      escalation_ladder: ['Practitioner Practice Manager'],
      regulators: ['HPCSA', 'LPC', 'ECSA', 'SACAP', 'SAICA'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  GROUP_PRACTICE_PLATFORM: createRuleBookDeclaration(
    'GROUP_PRACTICE_PLATFORM',
    'Group Practice Platform Rule Book',
    {
      serves: 'Medical partnerships, law chambers, engineering consultancies, and multi-practitioner firms',
      problem: 'Multi-practitioner scheduling, role-based case file access, and consolidated trust accounting',
      core_functions: ['role_permission_management', 'shared_matter_vault', 'multi_practitioner_billing', 'consolidated_compliance'],
      price_fetchers: ['DECLARED_GAP: Statutory Group Practice Accreditation APIs'],
      boundary: 'mrAI routes and enforces permissions. Each practitioner remains individually responsible for professional acts.',
      monetisation: 'R599/month group practice platform or per-seat',
      line: 'Collaborative practice management for multi-professional firms.',
      evidence_chain: ['audit_access_ledger_sha256', 'trust_account_reconciliation_hash'],
      escalation_ladder: ['Managing Partner'],
      regulators: ['Relevant Statutory Councils'],
      dependencies: ['PROFESSIONAL_PLATFORM']
    }
  ),

  EMPLOYED_PROFESSIONAL_SUPPORT: createRuleBookDeclaration(
    'EMPLOYED_PROFESSIONAL_SUPPORT',
    'Employed Professional Support Rule Book',
    {
      serves: 'Salaried employees, corporate professionals, and gig workers',
      problem: 'Workplace grievances, promotion roadblocks, contract reviews, and whistleblowing risks',
      core_functions: [
        'internal_grievance_pack', 'promotion_dossier_assembly', 'salary_benchmark_retrieval',
        'whistleblowing_vault_evidence', 'remote_work_contract_review', 'job_offer_terms_analysis'
      ],
      price_fetchers: ['DECLARED_GAP: National Remuneration & CCMA Precedent Repositories'],
      boundary: 'mrAI compiles evidence dossiers and benchmarks offers. Employee acts; labor attorney advises.',
      monetisation: 'free',
      line: '12 workplace support functions from salary benchmarking to grievance packaging.',
      evidence_chain: ['grievance_timeline_sha256', 'whistleblower_hash_stamp'],
      escalation_ladder: ['Internal HR / Ethics Officer', 'CCMA', 'Labour Court'],
      regulators: ['Department of Employment and Labour', 'CCMA'],
      dependencies: ['JOB_SEEKER_WORK_OS']
    }
  ),

  MUSIC_ENGINE: createRuleBookDeclaration(
    'MUSIC_ENGINE',
    'Music Engine Rule Book',
    {
      serves: 'Musicians, composers, content creators, and indie artists',
      problem: 'Music production costs, rights registration hurdles, and streaming distributor friction',
      core_functions: ['minimax_music_generation_workflow', 'samro_capasso_registration_pack', 'streaming_distribution_manifest'],
      price_fetchers: ['DECLARED_GAP: SAMRO & CAPASSO Portal APIs', 'DECLARED_GAP: Workers AI MiniMax Music Gateway'],
      boundary: 'mrAI coordinates prompt workflows and registers metadata. Artist owns masters and royalties.',
      monetisation: 'R150 flat per track workflow or included in R299/mo creator subscription',
      line: 'AI music composition, statutory copyright registration, and streaming distribution pack.',
      evidence_chain: ['audio_render_sha256', 'samro_notification_receipt'],
      escalation_ladder: ['SAMRO / CAPASSO Ombudsman'],
      regulators: ['SAMRO', 'CAPASSO', 'DALRO'],
      dependencies: ['CREATOR_BACK_OFFICE']
    }
  ),

  VOICE_ENGINE: createRuleBookDeclaration(
    'VOICE_ENGINE',
    'Voice Engine Rule Book',
    {
      serves: 'Businesses, voiceover artists, podcasters, and multilingual communicators',
      problem: 'Voiceover latency, high studio costs, and unauthorized voice cloning risks',
      core_functions: ['deepgram_stt_pipeline', 'eleven_turbo_tts_expressiveness', 'consented_voice_cloning_vault'],
      price_fetchers: ['DECLARED_GAP: Deepgram Nova-3 & ElevenLabs API Gateways'],
      boundary: 'mrAI synthesizes speech with explicit disclosure. Voice cloning strictly requires verified user consent.',
      monetisation: 'included in service subscriptions or R150 flat pack',
      line: 'Low-latency conversational voice engine with strict consent-gated voice cloning.',
      evidence_chain: ['voice_consent_biometric_hash', 'tts_render_audit_log'],
      escalation_ladder: ['Platform Trust Officer'],
      regulators: ['Information Regulator (POPIA)', 'ARB'],
      dependencies: ['CONSCIOUSNESS_LAYER']
    }
  ),

  VIDEO_ENGINE: createRuleBookDeclaration(
    'VIDEO_ENGINE',
    'Video Engine Rule Book',
    {
      serves: 'Content creators, educators, SMEs, and digital storytellers',
      problem: 'Expensive video production, editing bottlenecks, and retention analytics',
      core_functions: ['single_prompt_video_generation', 'retention_analyser', 'faceless_channel_workflow', 'gallery_to_vlog_pack'],
      price_fetchers: ['DECLARED_GAP: Cloudflare Workers AI Video & External Diffusion Gateways'],
      boundary: 'mrAI produces video assets with AI disclosure tag. User owns audience, content, and revenue.',
      monetisation: 'R150 flat render pack or included in R299/mo creator subscription',
      line: 'Automated video creation, viral format editing, and retention analysis.',
      evidence_chain: ['video_render_hash_stamp', 'user_license_grant'],
      escalation_ladder: ['Creative Lead'],
      regulators: ['ARB', 'FPB'],
      dependencies: ['CREATOR_BACK_OFFICE']
    }
  ),

  IMAGE_ENGINE: createRuleBookDeclaration(
    'IMAGE_ENGINE',
    'Image Engine Rule Book',
    {
      serves: 'Merchants, digital designers, and social marketing teams',
      problem: 'Product photoshoot expenses, background removal, and branded asset generation',
      core_functions: ['product_image_generation', 'brand_asset_scripting', 'catalog_image_enhancement'],
      price_fetchers: ['DECLARED_GAP: Cloudflare Workers AI Image Generation Gateway'],
      boundary: 'mrAI scripts and produces visual assets. Merchant reviews and approves.',
      monetisation: 'included in SME back-office subscription or R150 flat pack',
      line: 'Scripted, consented, and evidenced image generation and asset creation.',
      evidence_chain: ['image_generation_prompt_sha256', 'r2_asset_vault_url'],
      escalation_ladder: ['Brand Owner'],
      regulators: ['ARB', 'CPA'],
      dependencies: ['GENERATE_AI_MEDIA']
    }
  ),

  RURAL_DEPTH_LAYER: createRuleBookDeclaration(
    'RURAL_DEPTH_LAYER',
    'Rural Depth Layer Rule Book',
    {
      serves: 'Deep rural, communal, and low-connectivity communities across South Africa',
      problem: 'Network dead zones, distance penalties, cash-dependency, and lack of transport infrastructure',
      core_functions: [
        'signal_state_awareness', 'offline_queue_evidence_chain', 'distance_aware_routing',
        'sassa_card_rail_support', 'multi_tenant_device_vault', 'community_trust_anchor_routing'
      ],
      price_fetchers: ['DECLARED_GAP: Postbank SASSA Gateway API', 'DECLARED_GAP: Rural Cooperative Mesh'],
      boundary: 'mrAI adapts workflows for offline sync and cash rails. Community anchor verifies physical acts.',
      monetisation: 'free (data cost declared per rule book, zero platform margin)',
      line: 'Offline-first, distance-aware, SASSA/cash-friendly economic execution layer.',
      evidence_chain: ['offline_sync_receipt_sha256', 'trust_anchor_acknowledgement'],
      escalation_ladder: ['Traditional Council', 'Local SASSA Paypoint Manager'],
      regulators: ['DFFE', 'COGTA', 'SASSA'],
      dependencies: ['TRADITIONAL_LEADERSHIP']
    }
  ),

  QR_DOOR: createRuleBookDeclaration(
    'QR_DOOR',
    'Universal QR Door Rule Book',
    {
      serves: 'All registered businesses, artisans, and solo professional storefronts',
      problem: 'App download drop-off and friction between physical storefronts and digital orders',
      core_functions: ['business_qr_code_generator', 'browser_to_whatsapp_bridge', 'instant_passport_creation'],
      price_fetchers: ['DECLARED_GAP: Cloudflare Edge Turnstile & QR Engine'],
      boundary: 'mrAI bridges scan to WhatsApp thread. Customer transacts with merchant directly.',
      monetisation: 'free with SME or Solo Professional subscription',
      line: 'Instant QR code business front door requiring zero apps or downloads.',
      evidence_chain: ['qr_scan_handshake_sha256'],
      escalation_ladder: ['Store Owner'],
      regulators: ['CPA'],
      dependencies: ['WHATSAPP_NUMBER_FRONT_DOOR']
    }
  ),

  WHATSAPP_NUMBER_FRONT_DOOR: createRuleBookDeclaration(
    'WHATSAPP_NUMBER_FRONT_DOOR',
    'WhatsApp Number Front Door Rule Book',
    {
      serves: 'Small businesses, salons, spaza shops, artisans, and township retailers',
      problem: 'Managing high-volume customer chats, manual orders, and repetitive queries',
      core_functions: ['incoming_number_intent_router', 'catalog_presentation', 'order_booking_settlement_flow'],
      price_fetchers: ['DECLARED_GAP: WhatsApp Business Cloud API Partner Gateway'],
      boundary: 'mrAI responds as the business agent on merchant number. Merchant fulfills orders.',
      monetisation: 'included in R299/month SME back-office subscription or 1.5% store commission',
      line: 'Primary SME wedge: Conversational storefront on the business existing WhatsApp number.',
      evidence_chain: ['customer_order_sha256', 'payment_settlement_receipt'],
      escalation_ladder: ['Merchant Owner'],
      regulators: ['CGSO', 'CPA'],
      dependencies: ['SELL_ON_WHATSAPP']
    }
  ),

  SHARE_EXTENSION: createRuleBookDeclaration(
    'SHARE_EXTENSION',
    'Share Extension Rule Book',
    {
      serves: 'All mobile smartphone users (iOS Share Extension & Android Share Intent)',
      problem: 'Friction of copying, pasting, and switching apps to analyze documents, notices, or bills',
      core_functions: ['os_share_intent_ingestion', 'document_classification_triage', 'untrusted_content_sentinel_gate'],
      price_fetchers: ['DECLARED_GAP: Mobile OS Native Bridge API'],
      boundary: 'mrAI ingests shared content, gates untrusted payload via Sentinel, and prepares actions.',
      monetisation: 'free',
      line: 'Native OS share bridge directing files, bills, and images straight into mrAI WhatsApp thread.',
      evidence_chain: ['shared_content_hash', 'sentinel_scan_log'],
      escalation_ladder: ['User Passport Settings'],
      regulators: ['POPIA'],
      dependencies: ['USER_PASSPORT_DO']
    }
  ),

  CREATOR_PROTECTION: createRuleBookDeclaration(
    'CREATOR_PROTECTION',
    'Creator Protection & Anti-Impersonation Rule Book',
    {
      serves: 'Public creators, influencers, photographers, models, and artists',
      problem: 'Image theft, identity impersonation, uncredited reposts, and AI deepfakes',
      core_functions: [
        'gallery_fingerprinting', 'faceprint_one_time_verification', 'invisible_micro_watermarking',
        'vault_certificate_minting', 'forward_to_verify', 'takedown_dossier_compilation'
      ],
      price_fetchers: ['DECLARED_GAP: CIPC Copyright & Social Platform Takedown APIs'],
      boundary: 'mrAI fingerprints assets and compiles DMCA/SAPS takedown packs. Platform/SAPS removes content.',
      monetisation: 'free to verify; paid to file; included in creator subscription',
      line: 'Anti-impersonation, cryptographic asset fingerprinting, and automated copyright protection.',
      evidence_chain: ['asset_fingerprint_sha256', 'vault_protection_certificate'],
      escalation_ladder: ['Social Platform Legal Counsel', 'SAPS Cybercrime Unit', 'IP Attorney'],
      regulators: ['CIPC Copyright Office', 'Information Regulator'],
      dependencies: ['CREATOR_BACK_OFFICE']
    }
  ),

  EDUCATION_JOURNEY: createRuleBookDeclaration(
    'EDUCATION_JOURNEY',
    'Education Journey Rule Book',
    {
      serves: 'High school students (Grade 8) through university/TVET graduation to first job',
      problem: 'Disorganized admissions, school fee exemption friction, bursary deadlines, and SAQA verification',
      core_functions: [
        'school_placement_tracker', 'fee_exemption_dossier', 'bursary_scout',
        'university_tvet_application_pack', 'saqa_qualification_verification', 'first_job_handoff',
        'subject_choice_guidance', 'matric_exam_prep', 'nsfas_renewal_tracker', 'internship_placement',
        'stage_transition_pulse_dispatch'
      ],
      price_fetchers: ['DECLARED_GAP: DBE & DHET Central Applications Portal API', 'DECLARED_GAP: SAQA Qualifications Database API'],
      boundary: 'Free to the student. The Data Moat funds the free tier. mrAI compiles applications and tracks admissions. Student/Parent signs submissions.',
      monetisation: 'strictly R0.00 free to the student (funded by platform data moat)',
      line: 'Grade 8 to graduation and first job lifecycle coordination with continuous stage transition Pulse lines.',
      evidence_chain: ['application_submission_hash', 'saqa_verification_receipt', 'fee_exemption_grant_hash'],
      escalation_ladder: ['Provincial Education Department', 'DHET Helpdesk', 'SAQA Appeals Board'],
      regulators: ['Department of Basic Education', 'Department of Higher Education and Training', 'SAQA'],
      dependencies: ['EDUCATION_RULE_BOOK'],
      handoff_triggers: [
        'grade_8_9_to_10_11_pulse',
        'grade_10_11_to_12_pulse',
        'matric_to_tertiary_pulse',
        'tertiary_to_graduation_pulse',
        'graduation_to_jobs_handoff'
      ],
      sub_flows: {
        grade_8_9: 'School placement, school fee exemption, transport, first Passport creation.',
        grade_10_11: 'Subject choice guidance, bursary/scholarship scouting, university application windows.',
        grade_12: 'Matric exam prep, NSFAS application submission, university and TVET applications, accommodation.',
        tertiary_1_4: 'NSFAS funding confirmation, annual renewal, A-Z appeal if defunded, internship placement.',
        graduation: 'SAQA qualification verification, CPD registration, handoff to the Jobs rule book for first employment.',
        pulse_cadence: 'Every stage transition fires a proactive Pulse line.'
      }
    }
  ),

  NSFAS_A_Z: createRuleBookDeclaration(
    'NSFAS_A_Z',
    'NSFAS A to Z Sub-Rule Book',
    {
      serves: 'Tertiary students facing NSFAS defunding, rejection, or allowance delays',
      problem: 'Cryptic NSFAS rejection codes, lack of appeal evidence, and unresponsive helpdesks',
      core_functions: [
        'defunding_status_decode', 'evidence_pack_assembly', 'appeal_motivation_drafting',
        'mynsfas_portal_filing_proxy', 'thirty_day_statutory_tracking', 'deputy_minister_helpdesk_escalation',
        'vault_document_archival'
      ],
      price_fetchers: ['DECLARED_GAP: myNSFAS Portal API', 'DECLARED_GAP: SARS Student Indigence Verification API'],
      boundary: 'Free to the student. Never charge a percentage of the grant. The Data Moat funds it. mrAI prepares the appeal; student reviews, signs, and approves the final submission.',
      monetisation: 'strictly R0.00 free by law and policy (Data Moat funded)',
      line: 'NSFAS defunding reversal, 6-step appeal dossier packaging, and ministerial escalation.',
      evidence_chain: [
        'defunding_notice_hash',
        'ita34_sars_hash',
        'death_certificate_hash',
        'court_order_hash',
        'propensity_letter_hash',
        'nsfas_appeal_dossier_sha256',
        'mynsfas_submission_timestamp'
      ],
      escalation_ladder: ['NSFAS Appeals Tribunal', 'DHET Deputy Minister Helpdesk'],
      regulators: ['National Student Financial Aid Scheme (NSFAS)', 'DHET'],
      dependencies: ['EDUCATION_JOURNEY'],
      sub_flows: {
        step_1_decode: 'Read the defunding SMS, rejection letter, or portal status change.',
        step_2_gather: 'Assemble evidence pack: ITA34, death certificate, court order, propensity letter, household income proof.',
        step_3_draft: 'Prepare the exact appeal motivation.',
        step_4_file: 'Submit on the myNSFAS portal (via browser automation as proxy).',
        step_5_track: 'Track the 30-day window. If ignored, escalate to the Deputy Minister helpdesk.',
        step_6_evidence: 'Every document goes to the user Vault.'
      }
    }
  ),

  BOOKMYTABLE_ABSORPTION: createRuleBookDeclaration(
    'BOOKMYTABLE_ABSORPTION',
    'BookMyTable Restaurant Reservation Rule Book',
    {
      serves: 'Restaurants, cafes, shisanyamas, and diners',
      problem: 'Third-party per-cover booking fees, disconnected telephone reservations, and diner no-shows',
      core_functions: ['restaurant_discovery_intake', 'direct_whatsapp_reservation_booking', 'no_show_deposit_escrow'],
      price_fetchers: ['DECLARED_GAP: Restaurant POS & Reservation API'],
      boundary: 'mrAI routes booking enquiry and confirms table with patron. Restaurant hosts diner.',
      monetisation: 'free for diners; included in SME back office (0% per-cover fees)',
      line: 'Zero-commission restaurant table reservation inside SME back office.',
      evidence_chain: ['table_reservation_pin', 'booking_confirmation_hash'],
      escalation_ladder: ['Restaurant Floor Manager'],
      regulators: ['CGSO', 'CPA'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  // Global Instantiability Rule Books
  BOTSWANA_RULE_BOOK: createRuleBookDeclaration(
    'BOTSWANA_RULE_BOOK',
    'Botswana Global Instantiability Rule Book',
    {
      serves: 'Citizens and businesses in Botswana',
      problem: 'Statutory compliance, BURS tax filings, CIPA business registrations, and local services in Gaborone/Francistown',
      core_functions: ['burs_tax_dossier_prep', 'cipa_business_registration_pack', 'local_service_routing'],
      price_fetchers: ['DECLARED_GAP: BURS & CIPA Botswana Portal APIs'],
      boundary: 'mrAI prepares dossiers and routes to licensed Botswana professionals. Never advises.',
      monetisation: 'free or flat preparation fee (BWP 100 equivalent)',
      line: 'Botswana national execution rule book running on Cloudflare edge.',
      evidence_chain: ['burs_filing_sha256'],
      escalation_ladder: ['BURS Commissioner', 'CIPA Registrar'],
      regulators: ['BURS', 'CIPA', 'Bank of Botswana'],
      currency: 'BWP',
      language_scope: ['en', 'tn'],
      dependencies: ['GLOBAL_FRAME']
    }
  ),

  NAMIBIA_RULE_BOOK: createRuleBookDeclaration(
    'NAMIBIA_RULE_BOOK',
    'Namibia Global Instantiability Rule Book',
    {
      serves: 'Citizens and businesses in Namibia',
      problem: 'NamRA tax submissions, BIPA company filings, and municipal services in Windhoek/Walvis Bay',
      core_functions: ['namra_tax_filing_prep', 'bipa_company_registration_pack', 'cross_border_sadc_routing'],
      price_fetchers: ['DECLARED_GAP: NamRA & BIPA Namibia Portal APIs'],
      boundary: 'mrAI prepares dossiers and routes to licensed Namibian professionals. Never advises.',
      monetisation: 'free or flat preparation fee (NAD 150 equivalent)',
      line: 'Namibia national execution rule book running on Cloudflare edge.',
      evidence_chain: ['namra_filing_sha256'],
      escalation_ladder: ['NamRA Commissioner', 'BIPA Registrar'],
      regulators: ['NamRA', 'BIPA', 'Bank of Namibia'],
      currency: 'NAD',
      language_scope: ['en', 'af'],
      dependencies: ['GLOBAL_FRAME']
    }
  ),

  // Remaining 28 Core Platform Rule Books (Completing 87 Canonical Rule Books)
  BUSINESS_FORMATION: createRuleBookDeclaration(
    'BUSINESS_FORMATION',
    'Business Formation Rule Book',
    {
      render_shape: 'FLOW_STEPPER',
      serves: 'Entrepreneurs forming new South African legal entities',
      problem: 'CIPC BizPortal registration, share certificates, and director onboarding',
      core_functions: ['cipa_registration_prep', 'memorandum_of_incorporation_draft', 'share_register_minting'],
      price_fetchers: ['DECLARED_GAP: CIPC BizPortal API'],
      boundary: 'mrAI formats company incorporation dossiers. Incorporator submits to CIPC.',
      monetisation: 'R150 flat fee once-off',
      line: 'CIPC business registration and founding company documentation.',
      evidence_chain: ['cipc_cor14_3_receipt_hash'],
      escalation_ladder: ['CIPC Company Registrar'],
      regulators: ['CIPC'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  IMPORT_EXPORT: createRuleBookDeclaration(
    'IMPORT_EXPORT',
    'Import Export Rule Book',
    {
      render_shape: 'LANDED_COST_BREAKDOWN',
      serves: 'Importers, exporters, and cross-border traders',
      problem: 'Customs duties calculation, tariff headings, NRCS letters of authority, and shipping waybills',
      core_functions: ['landed_cost_calculation', 'tariff_code_lookup', 'customs_declaration_prep'],
      price_fetchers: ['DECLARED_GAP: SARS Customs Electronic Data Interchange API', 'DECLARED_GAP: NRCS LOA Portal API'],
      boundary: 'mrAI calculates landed cost and prepares DA500 customs documents. Licensed clearing agent clears.',
      monetisation: 'R150 flat fee per import/export dossier',
      line: 'Customs landed cost calculation and trade compliance pack.',
      evidence_chain: ['tariff_quote_hash', 'customs_manifest_sha256'],
      escalation_ladder: ['Licensed Customs Clearing Agent', 'SARS Customs Ombud'],
      regulators: ['SARS Customs', 'ITAC', 'NRCS'],
      dependencies: ['TRADE_BACK_OFFICE']
    }
  ),

  JOB_SEEKER_WORK_OS: createRuleBookDeclaration(
    'JOB_SEEKER_WORK_OS',
    'Jobs Rule Book',
    {
      render_shape: 'FLOW_STEPPER',
      serves: 'South African job seekers seeking employment and interviews',
      problem: 'High commute costs, poor CV formatting, and predatory recruitment fees',
      core_functions: ['proximity_job_matching', 'ats_cv_assembly', 'z83_autofill', 'interview_scheduling'],
      price_fetchers: ['DECLARED_GAP: Aggregated SA Job Board Vacancy Feeds'],
      boundary: 'mrAI matches vacancies and auto-fills applications. Employer hires candidate.',
      monetisation: 'strictly R0.00 free by law for job seekers; tiered placement fee for employers',
      line: 'Proximity job matching and free ATS/Z83 employment readiness pack.',
      evidence_chain: ['cv_stamp_hash', 'application_dispatch_log'],
      escalation_ladder: ['Department of Employment and Labour'],
      regulators: ['Department of Employment and Labour', 'CCMA'],
      dependencies: ['USER_PASSPORT_DO']
    }
  ),

  MULTISTORE: createRuleBookDeclaration(
    'MULTISTORE',
    'Multistore Rule Book',
    {
      render_shape: 'CART',
      is_purchase_rule_book: true,
      serves: 'Consumers shopping across multiple physical retail stores in a single order',
      problem: 'Paying separate courier fees across multiple stores for daily essentials',
      core_functions: ['multi_store_cart_bundling', 'multi_stop_route_optimization', 'courier_fleet_aggregation'],
      price_fetchers: ['DECLARED_GAP: Retail Merchant Product Catalogs', 'DECLARED_GAP: 7 Courier Provider APIs'],
      boundary: 'mrAI aggregates orders and quotes courier fleets at strict 0% goods markup. Merchant supplies.',
      monetisation: '0% goods markup; 20% transport margin (10% when cart < R100); 0% for food/groceries',
      line: 'Universal multi-store shopping basket with consolidated courier dispatch.',
      evidence_chain: ['cart_settlement_ledger_hash', 'waybill_tracking_sha256'],
      escalation_ladder: ['Consumer Goods and Services Ombud (CGSO)'],
      regulators: ['National Consumer Commission (NCC)'],
      dependencies: ['LOCATION_SERVICE']
    }
  ),

  P2P_COMMERCE: createRuleBookDeclaration(
    'P2P_COMMERCE',
    'P2P Rule Book',
    {
      render_shape: 'ACTION_PACK',
      is_purchase_rule_book: true,
      serves: 'Peer-to-peer buyers, sellers, and freelance artisan clients',
      problem: 'Marketplace scams, unverified sellers, non-delivery, and deposit theft',
      core_functions: ['escrow_hold_creation', 'inspection_window_enforcement', 'six_digit_self_collect_pin_verification'],
      price_fetchers: ['LIVE: Paystack Sandbox Payment Gateway & Escrow Engine'],
      boundary: 'mrAI locks escrow deposit and verifies pickup PIN. Buyer and seller approve release.',
      monetisation: '5% goods commission + 20% transport margin (R0 to browse or post)',
      line: 'Trust-guaranteed peer-to-peer commerce and artisan booking with escrow hold.',
      evidence_chain: ['escrow_hold_hash', 'face_to_face_pin_release_receipt'],
      escalation_ladder: ['mrAI Trust & Dispute Arbiter'],
      regulators: ['National Consumer Commission (NCC)'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  RELENTLESS_MONEY_ENGINE: createRuleBookDeclaration(
    'RELENTLESS_MONEY_ENGINE',
    'Relentless Money Engine Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Users with overdue invoices, unpaid claims, unrefunded deposits, and lost refunds',
      problem: 'Ignored emails, delayed customer refunds, and unpaid freelancer invoices',
      core_functions: ['chasing_schedule_automation', 'letter_of_demand_generator', 'ombud_escalation_pack'],
      price_fetchers: ['DECLARED_GAP: Automated Statutory Letter Dispatch Gateway'],
      boundary: 'mrAI generates demand notices and schedules follow-up pulses. User sends and collects.',
      monetisation: 'free to investigate; R150 flat to file formal demand',
      line: 'Automated debt collection and persistent claims recovery guardian.',
      evidence_chain: ['demand_letter_sha256', 'dispatch_log_hash'],
      escalation_ladder: ['Small Claims Court', 'Admitted Debt Collection Attorney'],
      regulators: ['Council for Debt Collectors', 'Department of Justice'],
      dependencies: ['LEGAL_SERVICE']
    }
  ),

  SASSA_BRIDGE: createRuleBookDeclaration(
    'SASSA_BRIDGE',
    'SASSA Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Social grant recipients (SRD R370, Child Support, Old Age, Disability)',
      problem: 'SASSA status check failures, means test appeals, and payment date confusion',
      core_functions: ['sassa_status_check_decoder', 'srd_appeal_dossier_prep', 'payment_schedule_tracker'],
      price_fetchers: ['DECLARED_GAP: SASSA SRD Portal API'],
      boundary: 'mrAI compiles indigence and appeal documentation. Beneficiary lodges appeal with SASSA.',
      monetisation: 'strictly R0.00 free by law for all grant beneficiaries',
      line: 'Official SASSA social grant status lookup, banking details update, and appeal assistance.',
      evidence_chain: ['sassa_appeal_submission_sha256'],
      escalation_ladder: ['Independent Tribunal for Social Assistance Appeals (ITSAA)'],
      regulators: ['South African Social Security Agency (SASSA)', 'DSD'],
      dependencies: ['USER_PASSPORT_DO']
    }
  ),

  SENTINEL_SECURITY: createRuleBookDeclaration(
    'SENTINEL_SECURITY',
    'Security Layer Rule Book',
    {
      render_shape: 'SENTINEL_HALT',
      serves: 'Entire mrAI network infrastructure and all authenticated user sessions',
      problem: 'Prompt injection, cross-passport memory extraction, egress leaks, and rogue agents',
      core_functions: ['lethal_trifecta_evaluation', 'surrogate_token_minting', 'egress_allowlist_enforcement', 'kill_switch_execution'],
      price_fetchers: ['DECLARED_GAP: Cloudflare WAF & Security Analytics API'],
      boundary: 'mrAI halts any unverified or high-risk execution immediately. Requires user one-tap tap.',
      monetisation: 'free platform security layer',
      line: 'Edge security sentinel enforcing zero-trust, WORM audit trails, and lethal trifecta gates.',
      evidence_chain: ['sentinel_halt_log_sha256'],
      escalation_ladder: ['Founder Security Dashboard'],
      regulators: ['Information Regulator (POPIA)'],
      dependencies: ['USER_PASSPORT_DO']
    }
  ),

  TOOL_CONNECTIONS: createRuleBookDeclaration(
    'TOOL_CONNECTIONS',
    'Tool Connections Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Businesses and power users linking external systems (Xero, Google Drive, WhatsApp)',
      problem: 'API key sprawl, credential theft, and unmonitored horizontal integrations',
      core_functions: ['surrogate_connection_broker', 'oauth_token_vaulting', 'data_minimization_filter'],
      price_fetchers: ['DECLARED_GAP: Third-Party OAuth Provider Endpoints'],
      boundary: 'mrAI routes payload through sanitized surrogate tokens. User owns API accounts.',
      monetisation: 'free with SME or Solo Professional subscription',
      line: 'Zero-trust external software integrations with surrogate credential protection.',
      evidence_chain: ['connection_handshake_hash'],
      escalation_ladder: ['Platform Architect'],
      regulators: ['POPIA'],
      dependencies: ['SENTINEL_SECURITY']
    }
  ),

  EDUCATION_RULE_BOOK: createRuleBookDeclaration(
    'EDUCATION_RULE_BOOK',
    'Education Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Students, parents, and educators',
      problem: 'School fee payment logistics, exam schedules, and curriculum reference materials',
      core_functions: ['school_fee_instant_eft_prep', 'curriculum_reference_lookup', 'tutor_network_routing'],
      price_fetchers: ['DECLARED_GAP: DBE Curriculum Repository API'],
      boundary: 'mrAI prepares payment references and study outlines. Parent pays school.',
      monetisation: 'free for basic study resources; standard payment pass-through for school fees',
      line: 'School administration, curriculum reference guides, and fee payment assistance.',
      evidence_chain: ['school_payment_receipt_hash'],
      escalation_ladder: ['School Governing Body (SGB)'],
      regulators: ['Department of Basic Education'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  FINANCIAL_IDENTITY: createRuleBookDeclaration(
    'FINANCIAL_IDENTITY',
    'Financial Identity Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Individuals and businesses managing accounts, credit profiles, and tax numbers',
      problem: 'FICA document friction, bank confirmation letter delays, and credit record inaccuracies',
      core_functions: ['fica_dossier_assembly', 'bank_statement_organizer', 'credit_profile_triage'],
      price_fetchers: ['DECLARED_GAP: TransUnion & Experian Credit Bureau APIs'],
      boundary: 'mrAI packages FICA proofs into encrypted Vault. User shares via 1-tap consent.',
      monetisation: 'free basic identity vault; R150 flat for complex bureau dispute dossier',
      line: 'Self-sovereign financial identity dossier, credit report triage, and FICA pack.',
      evidence_chain: ['fica_bundle_sha256', 'consent_audit_receipt'],
      escalation_ladder: ['Credit Ombud', 'Ombud for Banking Services'],
      regulators: ['National Credit Regulator (NCR)', 'FIC'],
      dependencies: ['USER_VAULT']
    }
  ),

  HOME_RENOVATION_CAD: createRuleBookDeclaration(
    'HOME_RENOVATION_CAD',
    'Renovation Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Homeowners, landlords, and building contractors',
      problem: 'Unverified contractors, building plan violations, and geyser/electrical CoC compliance',
      core_functions: ['artisan_registry_lookup', 'scope_of_work_schedule_prep', 'coc_certificate_verification'],
      price_fetchers: ['DECLARED_GAP: PIRB & ECA Professional Registers'],
      boundary: 'mrAI verifies artisan credentials and locks escrow deposit. Certified artisan signs CoC.',
      monetisation: '5% escrow fee on top of artisan contract or R150 flat specification pack',
      line: 'Certified artisan booking (PIRB/ECA), renovation scope drafting, and CoC tracking.',
      evidence_chain: ['artisan_license_verification_hash', 'coc_certificate_sha256'],
      escalation_ladder: ['PIRB Disciplinary Desk', 'ECA Ombud'],
      regulators: ['NHBRC', 'PIRB', 'ECA'],
      dependencies: ['P2P_COMMERCE']
    }
  ),

  MUNICIPAL_OBJECTIONS: createRuleBookDeclaration(
    'MUNICIPAL_OBJECTIONS',
    'Municipal Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Ratepayers and tenants experiencing billing inaccuracies or service delivery issues',
      problem: 'Incorrect municipal meter estimates, illegal disconnections, and valuation roll objections',
      core_functions: ['meter_reading_evidence_pack', 'valuation_roll_objection_dossier', 'section_102_dispute_prep'],
      price_fetchers: ['DECLARED_GAP: Municipal Billing Portals (Joburg, Cape Town, eThekwini)'],
      boundary: 'mrAI compiles photographic water/electricity meter proof and drafts formal objection. Ratepayer files.',
      monetisation: 'free for bill payments (+ R10 non-affiliate fee); R150 flat fee for formal objection pack',
      line: 'Municipal rates objection packaging, water meter dispute evidence, and statement reconciliation.',
      evidence_chain: ['meter_photo_gps_timestamp_hash', 'municipal_ticket_receipt'],
      escalation_ladder: ['Municipal Revenue Manager', 'Public Protector South Africa'],
      regulators: ['Department of Cooperative Governance and Traditional Affairs (COGTA)', 'Public Protector'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  SUBSCRIPTION_MANAGER: createRuleBookDeclaration(
    'SUBSCRIPTION_MANAGER',
    'Subscription Manager Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Consumers and businesses with recurring debit orders and digital subscriptions',
      problem: 'Rogue debit orders, forgotten auto-renewals, and difficult cancellation flows',
      core_functions: ['debit_order_audit_scan', 'pasaf_cancellation_letter_generator', 'renewal_date_radar'],
      price_fetchers: ['DECLARED_GAP: PASA DebiCheck Bank Gateway API'],
      boundary: 'mrAI indexes active subscriptions and pre-fills cancellation notices. Account holder instructs bank.',
      monetisation: 'free',
      line: 'Automated subscription audit, renewal radar, and unauthorized debit order reversal pack.',
      evidence_chain: ['cancellation_notice_sha256'],
      escalation_ladder: ['Bank DebiCheck Dispute Desk', 'PASA Ombud'],
      regulators: ['Payments Association of South Africa (PASA)', 'SARB'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  LEARNERSHIP_COORDINATION: createRuleBookDeclaration(
    'LEARNERSHIP_COORDINATION',
    'Learnership Rule Book',
    {
      serves: 'Youth job seekers, SETAs, and accredited training providers',
      problem: 'Opaque SETA learnership intakes, stipend disputes, and unverified training certificates',
      core_functions: ['seta_intake_aggregator', 'stipend_payment_tracker', 'qualification_evidence_portfolio'],
      price_fetchers: ['DECLARED_GAP: National SETA Portal API'],
      boundary: 'mrAI matches eligible youth with accredited learnerships. SETA provider enrolls.',
      monetisation: 'strictly R0.00 free for learnership candidates',
      line: 'SETA learnership matching, stipend tracking, and training certification dossier.',
      evidence_chain: ['seta_contract_registration_hash'],
      escalation_ladder: ['Relevant SETA CEO Office', 'QCTO'],
      regulators: ['Quality Council for Trades and Occupations (QCTO)', 'DHET'],
      dependencies: ['JOB_SEEKER_WORK_OS']
    }
  ),

  MOTORING_NATURE: createRuleBookDeclaration(
    'MOTORING_NATURE',
    'Motoring Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Vehicle owners, drivers, and fleet operators',
      problem: 'Expired vehicle license discs, traffic fine overcharges, and roadworthy inspection delays',
      core_functions: ['license_disc_renewal_pack', 'aarto_fine_objection_dossier', 'roadworthy_booking_coordination'],
      price_fetchers: ['DECLARED_GAP: NaTIS Online Portal API', 'DECLARED_GAP: RTIA AARTO API'],
      boundary: 'mrAI pre-fills renewal paperwork and schedules disc courier. Vehicle owner signs.',
      monetisation: 'R150 flat renewal fee + statutory disc cost; 0% markup',
      line: 'Vehicle license disc renewal, AARTO fine representation, and roadworthy routing.',
      evidence_chain: ['natis_renewal_receipt_hash'],
      escalation_ladder: ['Road Traffic Infringement Agency (RTIA) Appeals Tribunal'],
      regulators: ['RTIA', 'Department of Transport'],
      dependencies: ['VEHICLE_PURCHASE_FINANCE']
    }
  ),

  ONE_TAP_INSURANCE: createRuleBookDeclaration(
    'ONE_TAP_INSURANCE',
    'Insurance Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Consumers and SMEs comparing short-term, life, or funeral cover',
      problem: 'Hidden policy exclusions, unfair claim rejections, and confusing comparison matrices',
      core_functions: ['policy_quote_comparison', 'claim_rejection_audit', 'ombud_appeal_dossier'],
      price_fetchers: ['DECLARED_GAP: Comparisure & Root Insurance Aggregator APIs'],
      boundary: 'mrAI compares comparative quotes transparently. Licensed FSP broker advises and binds.',
      monetisation: 'free quote comparison; 5% affiliate referral commission from insurer',
      line: 'Instant insurance quote comparison and policy claim appeal assistance.',
      evidence_chain: ['quote_comparison_manifest_sha256'],
      escalation_ladder: ['Ombudsman for Long-Term/Short-Term Insurance (NFiSO)'],
      regulators: ['Financial Sector Conduct Authority (FSCA)'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  TOWNSHIP_ECONOMY: createRuleBookDeclaration(
    'TOWNSHIP_ECONOMY',
    'Township Economy Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Township entrepreneurs, spazas, local manufacturers, and hawkers',
      problem: 'Barriers to formal finance, lack of credit history, and exclusion from wholesale pricing',
      core_functions: ['informal_credit_profile_builder', 'bulk_group_buying_dossier', 'township_act_registration'],
      price_fetchers: ['DECLARED_GAP: Wholesale Spaza Feed API'],
      boundary: 'mrAI formats trading logs into financial credibility proof. Micro-lender underwrites.',
      monetisation: 'free for micro-traders',
      line: 'Township economic empowerment, bulk buying coordination, and trading identity.',
      evidence_chain: ['trading_history_ledger_hash'],
      escalation_ladder: ['Provincial Economic Development Desk'],
      regulators: ['Gauteng Department of Economic Development (GDED)', 'CPA'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  TRADE_BACK_OFFICE: createRuleBookDeclaration(
    'TRADE_BACK_OFFICE',
    'Trade Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Contractors, independent traders, logistics providers, and merchants',
      problem: 'Waybill management, proof-of-delivery disputes, and commercial quotes',
      core_functions: ['commercial_quote_generator', 'pod_photo_hash_indexer', 'waybill_compliance_pack'],
      price_fetchers: ['DECLARED_GAP: Transport Courier Rates Aggregator'],
      boundary: 'mrAI drafts quotes and hashes delivery receipts. Trader contracts with client.',
      monetisation: 'R150 flat trade pack or R299/mo SME subscription',
      line: 'Trade operations, quote generation, and cryptographic proof-of-delivery logging.',
      evidence_chain: ['pod_timestamp_geo_hash'],
      escalation_ladder: ['Commercial Trade Association'],
      regulators: ['CPA'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  TRAVEL: createRuleBookDeclaration(
    'TRAVEL',
    'Travel Rule Book',
    {
      render_shape: 'FLOW_STEPPER',
      is_purchase_rule_book: true,
      serves: 'Domestic and international travelers',
      problem: 'Scattered bookings, airport check-in deadlines, and car rental insurance traps',
      core_functions: ['flight_search_and_split_booking', 'twenty_four_hour_auto_checkin', 'car_hire_comparison'],
      price_fetchers: ['DECLARED_GAP: Aeronology SA Host IATA API', 'DECLARED_GAP: 1Checkin Adapter API'],
      boundary: 'mrAI acts as booking conduit under host IATA. Airlines and hotels fulfill.',
      monetisation: 'R350 flat concierge fee or 5% affiliate commission; 0% goods markup',
      line: 'Turnkey flight search, single-payment split checkout, and T-24h automated check-in.',
      evidence_chain: ['pnr_booking_hash', 'e_ticket_issuance_receipt'],
      escalation_ladder: ['Airline Customer Relations Manager', 'Host IATA Agent'],
      regulators: ['IATA', 'South African Civil Aviation Authority (SACAA)'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  VEHICLE_PURCHASE_FINANCE: createRuleBookDeclaration(
    'VEHICLE_PURCHASE_FINANCE',
    'Vehicle Purchase Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Buyers purchasing new or pre-owned vehicles from private sellers or dealerships',
      problem: 'Stolen vehicle risks, undisclosed finance encumbrances, and predatory interest rates',
      core_functions: ['transunion_vin_stolen_check', 'interest_rate_ncr_comparison', 'deed_of_sale_contract_prep'],
      price_fetchers: ['DECLARED_GAP: TransUnion CarValue & SAPS Stolen Vehicle Registry APIs'],
      boundary: 'mrAI checks VIN registry and drafts sale agreement. Registered bank approves vehicle loan.',
      monetisation: 'R250 once-off comprehensive vehicle check and finance validation fee',
      line: 'Vehicle history check (stolen/write-off/finance), finance rate audit, and sale agreement.',
      evidence_chain: ['vin_police_clearance_sha256', 'contract_signature_hash'],
      escalation_ladder: ['Motor Industry Ombudsman of South Africa (MIOSA)'],
      regulators: ['National Credit Regulator (NCR)', 'MIOSA'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  ACCOMMODATION: createRuleBookDeclaration(
    'ACCOMMODATION',
    'Accommodation Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Tenants, students, and short-term renters',
      problem: 'Rental deposit theft, illegal lockouts, and substandard accommodation',
      core_functions: ['rental_inspection_photo_vault', 'deposit_refund_demand_pack', 'rpb_tribunal_filing_prep'],
      price_fetchers: ['DECLARED_GAP: Rental Housing Tribunal Portal API'],
      boundary: 'mrAI archives move-in photos and pre-fills tribunal complaints. Rental Housing Tribunal hears matter.',
      monetisation: 'free to document; R150 flat to file formal tribunal dispute',
      line: 'Rental deposit protection, move-in photo inspection evidence, and tribunal dispute filings.',
      evidence_chain: ['move_in_photo_hash_stamp', 'rpb_complaint_sha256'],
      escalation_ladder: ['Rental Housing Tribunal (RHT)'],
      regulators: ['Rental Housing Tribunal', 'Department of Human Settlements'],
      dependencies: ['LEGAL_SERVICE']
    }
  ),

  HOUSING_PROPERTY: createRuleBookDeclaration(
    'HOUSING_PROPERTY',
    'Housing Property Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Property buyers, sellers, landlords, and body corporates',
      problem: 'Deeds office delays, title deed verification, sectional title disputes, and transfer costs',
      core_functions: ['deeds_office_search_dossier', 'csos_dispute_pack_assembly', 'property_transfer_cost_calculator'],
      price_fetchers: ['DECLARED_GAP: Deeds Office Lexis WinDeed API', 'DECLARED_GAP: CSOS Portal API'],
      boundary: 'mrAI performs public deeds lookup and calculates transfer duties. Conveyancing attorney registers deed.',
      monetisation: 'R150 flat deeds search and transfer pack',
      line: 'Title deed search, sectional title CSOS dispute filing, and conveyancing cost calculator.',
      evidence_chain: ['title_deed_registry_hash'],
      escalation_ladder: ['Community Schemes Ombud Service (CSOS)', 'Conveyancer'],
      regulators: ['CSOS', 'Deeds Registries Office'],
      dependencies: ['FINANCIAL_IDENTITY']
    }
  ),

  CONSTRUCTION_RULE_BOOK: createRuleBookDeclaration(
    'CONSTRUCTION_RULE_BOOK',
    'Construction Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Builders, subcontractors, and property developers',
      problem: 'NHBRC enrollment delays, CIDB grading disputes, and JBCC contract admin',
      core_functions: ['nhbrc_enrollment_pack_prep', 'cidb_grading_dossier', 'jbcc_payment_claim_schedule'],
      price_fetchers: ['DECLARED_GAP: NHBRC & CIDB National Registers'],
      boundary: 'mrAI compiles building contractor compliance evidence. Registered engineer/architect certifies.',
      monetisation: 'R150 flat compliance pack or R299/mo SME Back Office',
      line: 'NHBRC home enrollment, CIDB grade verification, and JBCC subcontract schedule.',
      evidence_chain: ['nhbrc_receipt_sha256'],
      escalation_ladder: ['CIDB Ombudsman', 'NHBRC Council'],
      regulators: ['CIDB', 'NHBRC'],
      dependencies: ['HOME_RENOVATION_CAD']
    }
  ),

  AGRICULTURE_RULE_BOOK: createRuleBookDeclaration(
    'AGRICULTURE_RULE_BOOK',
    'Agriculture Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Smallholder farmers, commercial growers, and livestock owners',
      problem: 'Land care grant compliance, livestock brand registration, and agricultural chemical permits',
      core_functions: ['animal_identification_brand_pack', 'casp_grant_dossier', 'water_rights_verification'],
      price_fetchers: ['DECLARED_GAP: Department of Agriculture Brand Registry API'],
      boundary: 'mrAI pre-fills livestock brand applications and grant schedules. Farmer lodges at DALRRD.',
      monetisation: 'free for smallholders; R150 flat for enterprise dossiers',
      line: 'Livestock brand registration, CASP grant packaging, and water rights compliance.',
      evidence_chain: ['brand_registration_sha256'],
      escalation_ladder: ['DALRRD Extension Officer'],
      regulators: ['Department of Agriculture, Land Reform and Rural Development (DALRRD)'],
      dependencies: ['RURAL_DEPTH_LAYER']
    }
  ),

  FOREIGN_BUSINESS_FORMATION: createRuleBookDeclaration(
    'FOREIGN_BUSINESS_FORMATION',
    'Foreign Business Formation Rule Book',
    {
      render_shape: 'FLOW_STEPPER',
      serves: 'Foreign nationals and multinational founders setting up in South Africa',
      problem: 'CIPC non-resident director FICA, SARB capital introduction clearance, and business visas',
      core_functions: ['non_resident_cipc_pack', 'sarb_fin_surv_clearance_prep', 'business_visa_dossier'],
      price_fetchers: ['DECLARED_GAP: SARB FinSurv & DHA Foreign Business Portal APIs'],
      boundary: 'mrAI compiles cross-border documentation. Authorized forex dealer/lawyer submits.',
      monetisation: 'R250 once-off foreign company setup dossier',
      line: 'Foreign business incorporation, SARB capital introduction, and non-resident director onboarding.',
      evidence_chain: ['sarb_clearance_application_hash'],
      escalation_ladder: ['Authorized Dealer Bank Forex Specialist', 'Immigration Attorney'],
      regulators: ['SARB', 'CIPC', 'DHA'],
      dependencies: ['BUSINESS_FORMATION']
    }
  ),

  SELL_ON_WHATSAPP: createRuleBookDeclaration(
    'SELL_ON_WHATSAPP',
    'Sell on WhatsApp Rule Book',
    {
      render_shape: 'CART',
      is_purchase_rule_book: true,
      serves: 'Everyday sellers, makers, bakers, and local stores turning WhatsApp into a shop',
      problem: 'Manual inventory bookkeeping, messy bank transfer proof screenshots, and lost orders',
      core_functions: ['instant_whatsapp_catalog_builder', 'payment_link_generation', 'integrated_courier_booking'],
      price_fetchers: ['DECLARED_GAP: WhatsApp Business Catalog Sync Gateway'],
      boundary: 'mrAI hosts shop catalog and generates payment links. Merchant fulfills goods.',
      monetisation: '1.5% store commission or R299/mo SME subscription; zero goods markup',
      line: 'Conversational WhatsApp storefront with instant Paystack/PayShap checkout and courier pickup.',
      evidence_chain: ['whatsapp_order_ledger_hash'],
      escalation_ladder: ['Merchant Support Desk'],
      regulators: ['CGSO', 'CPA'],
      dependencies: ['SME_BACK_OFFICE']
    }
  ),

  LOCATION_SERVICE: createRuleBookDeclaration(
    'LOCATION_SERVICE',
    'Location Service Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'All geolocation, navigation, and delivery route matching across all verticals',
      problem: 'Unverified street addresses, missing township landmarks, and inaccurate delivery pins',
      core_functions: ['whatsapp_gps_pin_normalization', 'nearby_hub_resolution', 'suburb_town_indexing'],
      price_fetchers: ['DECLARED_GAP: OpenStreetMap & Municipal GIS Geocoders'],
      boundary: 'mrAI converts GPS pin to verified street coordinate. Courier delivers to coordinate.',
      monetisation: 'free foundational infrastructure service',
      line: 'Geographic coordinate normalization, landmark mapping, and delivery radius calculation.',
      evidence_chain: ['gps_coordinate_hash'],
      escalation_ladder: ['Platform Navigation Core'],
      regulators: ['POPIA'],
      dependencies: ['USER_PASSPORT_DO']
    }
  ),

  PERSONAL_MONEY_ENGINE: createRuleBookDeclaration(
    'PERSONAL_MONEY_ENGINE',
    'Personal Money Engine Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'Individuals, job seekers, and households seeking immediate income, recoveries, and savings',
      problem: 'Unclaimed statutory payouts, high living costs, untapped micro-gigs, and lost deposits',
      core_functions: [
        'unclaimed_govt_funds_scan', 'micro_gig_matching', 'clearance_arbitrage_sourcing',
        'household_savings_finder', 'data_survey_monetization', 'dormant_account_deposit_recovery'
      ],
      price_fetchers: ['DECLARED_GAP: Guardian Fund & Unclaimed Benefit Registries'],
      boundary: 'mrAI scans opportunities and prepares claim documents. Citizen approves and collects 100% of yield.',
      monetisation: 'free to scan; R150 flat to file complex recovery; zero commission on student earnings',
      line: '100 personalized income, claim, and savings pathways filtered by user passport.',
      evidence_chain: ['claim_filing_sha256', 'savings_audit_receipt'],
      escalation_ladder: ['Statutory Fund Ombudsman', 'Financial Sector Conduct Authority (FSCA)'],
      regulators: ['FSCA', 'National Treasury', 'Master of the High Court'],
      dependencies: ['RELENTLESS_MONEY_ENGINE']
    }
  ),

  BUSINESS_MONEY_ENGINE: createRuleBookDeclaration(
    'BUSINESS_MONEY_ENGINE',
    'Business Money Engine Rule Book',
    {
      render_shape: 'ACTION_PACK',
      serves: 'SMEs, commercial founders, contractors, and corporate enterprises',
      problem: 'Unclaimed corporate tax incentives, procurement barriers, merchant overcharges, and idle assets',
      core_functions: [
        'sars_tax_incentive_recovery', 'tender_subcontract_matching', 'commercial_billing_audit',
        'idle_asset_monetization', 'dead_inventory_clearance', 'b2b_arbitrage_procurement'
      ],
      price_fetchers: ['DECLARED_GAP: National Treasury eTender & CSD Portals', 'DECLARED_GAP: SARS Corporate Tax Gateway'],
      boundary: 'mrAI identifies statutory rebates and prepares tender bids. Business owner executes contracts.',
      monetisation: 'R299/month SME Back Office subscription or 1.5% capped fee on matched revenue',
      line: '100 high-yield corporate tax, procurement, audit, and asset monetization pathways.',
      evidence_chain: ['tax_rebate_filing_hash', 'tender_joint_venture_sha256'],
      escalation_ladder: ['National Treasury OCPO', 'Tax Ombud South Africa'],
      regulators: ['SARS', 'National Treasury', 'CIPC'],
      dependencies: ['SME_BACK_OFFICE']
    }
  )
});
