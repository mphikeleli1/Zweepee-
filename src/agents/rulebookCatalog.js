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
    effective_date: options.effective_date || new Date().toISOString().split('T')[0]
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

  // Professions (15)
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
      dependencies: ['HEALTH_ADMIN']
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
      dependencies: ['LEGAL_SERVICE']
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
      dependencies: ['TAX_ENGINE']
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
      dependencies: ['CONSTRUCTION_RULE_BOOK']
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
      dependencies: ['HOME_RENOVATION_CAD']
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
      dependencies: ['HEALTH_ADMIN']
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
      dependencies: ['ONE_TAP_INSURANCE']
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
      dependencies: ['TAX_ENGINE']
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
      dependencies: ['CONSCIOUSNESS_LAYER']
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
      dependencies: ['AGRICULTURE_RULE_BOOK']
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
      dependencies: ['HEALTH_ADMIN']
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
      dependencies: ['HEALTH_ADMIN']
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
      dependencies: ['CONSTRUCTION_RULE_BOOK']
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
      dependencies: ['HOUSING_PROPERTY']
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
      dependencies: ['TAX_ENGINE']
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
  )
});
