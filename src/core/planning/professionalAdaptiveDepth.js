/**
 * Data-driven professional depth packs layered over the universal work engine.
 *
 * Inputs are canonical IDs produced by the interpretation/validation layer.
 * This module performs no phrase matching, advice, external access or execution.
 * A pack is a workflow proposal; professional sign-off remains with the accountable
 * qualified person wherever a regulated or safety-critical judgement is involved.
 */
import { getProfessionalOperatingProfile } from './professionalOperatingProfiles.js';

const freeze = (value) => {
  if (Array.isArray(value)) return Object.freeze(value.map(freeze));
  if (value && typeof value === 'object') {
    return Object.freeze(Object.fromEntries(Object.entries(value).map(([key, item]) => [key, freeze(item)])));
  }
  return value;
};

const packs = [
  {
    id: 'mineral_exploration', profileId: 'geology_geoscience_practice',
    name: 'Mineral exploration geology',
    aliases: ['exploration_geologist'],
    focus: ['target_generation','desktop_study','field_mapping','sampling_design','sample_chain_of_custody','laboratory_submissions','assay_results_register','geological_interpretation_review','target_ranking','exploration_reporting'],
    workflow: [
      ['programme_setup','Define commodities, licence areas, objectives, budget, access and decision gates.'],
      ['desktop_review','Register maps, historical reports, geophysics, geochemistry and data provenance.'],
      ['field_plan','Prepare mapping traverses, sampling plan, HSE briefing and field logistics for human approval.'],
      ['field_capture','Record observations, coordinates, sample IDs, photographs and chain-of-custody evidence.'],
      ['laboratory_tracking','Track dispatches, laboratory receipt, methods, QA/QC batches and result status.'],
      ['technical_review','Route geological interpretation, QA/QC exceptions and target decisions to the responsible geologist.'],
      ['target_decision','Record authorised target ranking, rationale, unresolved uncertainty and next-stage approval.'],
      ['reporting','Prepare evidence-linked progress and technical report drafts for qualified review.']
    ],
    artifacts: [
      ['target_register','Exploration target, rationale, evidence references, confidence owner and review status.'],
      ['sample_register','Unique sample ID, location reference, sample type, collector, date and custody events.'],
      ['laboratory_submission','Batch, laboratory, requested method, dispatch evidence and receipt status.'],
      ['assay_result_record','Source certificate, analyte, unit, result, QA/QC flag and reviewer; never silently infer missing units.'],
      ['field_observation','Location, observation, lithology/mineralisation tags, media references and author.']
    ],
    capabilities: ['project.scope','project.work','project.dependencies','project.resources','project.evidence','project.decisions','project.reports'],
    tools: ['arcgis','qgis'],
    boundaries: ['No autonomous geological conclusion, resource/reserve estimate, economic assessment or public technical sign-off.','Sampling methods, QA/QC acceptance, interpretations and exploration decisions require the responsible competent professional.','Preserve raw observations and laboratory certificates; derived interpretations must retain provenance and reviewer identity.']
  },
  {
    id: 'engineering_geology', profileId: 'geology_geoscience_practice',
    name: 'Engineering geology and geotechnical site investigation',
    focus: ['site_model_register','ground_investigation_plan','borehole_and_test_tracking','geological_hazards_register','laboratory_test_tracking','ground_model_review','design_interface_register','construction_observation_log'],
    workflow: [
      ['brief_and_constraints','Capture site, proposed works, investigation objectives, constraints and responsible professionals.'],
      ['investigation_planning','Track approved investigation scope, locations, methods, permits and contractor responsibilities.'],
      ['fieldwork_control','Record boreholes, trial pits, samples, in-situ tests and factual logs with source attribution.'],
      ['testing_and_quality','Track laboratory tests, calibration evidence, anomalies and outstanding results.'],
      ['ground_model_review','Assemble factual evidence and route interpretive ground model review to the appointed professional.'],
      ['design_interface','Track design questions, assumptions, changes and responses without making design decisions.'],
      ['construction_observation','Coordinate observations, hold points, evidence and professional review.']
    ],
    artifacts: [
      ['borehole_record','Borehole ID, coordinates, depth intervals, factual description, sampler and source file.'],
      ['geotechnical_test_record','Test type, method reference, sample/location, laboratory, result and reviewer.'],
      ['ground_risk_register','Hazard, location, evidence, exposure, owner, mitigation proposal and professional disposition.'],
      ['design_query','Question, drawing/version, originator, responsible designer, response due and approved response reference.']
    ],
    capabilities: ['project.work','project.dependencies','project.evidence','project.issues','project.decisions'],
    tools: ['arcgis','qgis','autocad'],
    boundaries: ['No geotechnical design, stability calculation, foundation recommendation or safety certification.','Factual logs must remain distinct from interpreted ground models.','A suitably qualified professional approves investigation scope, interpretation and design interfaces.']
  },
  {
    id: 'hydrogeology', profileId: 'geology_geoscience_practice',
    name: 'Hydrogeology and groundwater programmes',
    focus: ['borehole_register','aquifer_monitoring','water_level_timeseries','water_quality_sampling','pump_test_tracking','water_balance_inputs','permit_obligation_tracking','monitoring_report_review'],
    workflow: [
      ['monitoring_network','Register boreholes, monitoring points, construction records and access constraints.'],
      ['measurement_schedule','Plan water-level, flow and water-quality monitoring events with responsible field staff.'],
      ['sampling_chain','Track sampling bottles, preservation, custody, laboratory methods and certificates.'],
      ['test_programme','Coordinate pumping or aquifer tests, equipment logs and raw data capture.'],
      ['data_quality','Flag missing units, gaps, outliers and calibration issues for human review.'],
      ['professional_assessment','Assemble time series and evidence for hydrogeologist review; do not infer sustainable yield.'],
      ['reporting_and_obligations','Prepare monitoring packs and track authority/client reporting deadlines.']
    ],
    artifacts: [
      ['monitoring_point','Unique point ID, coordinates, datum, construction reference and status.'],
      ['water_level_observation','Point, timestamp, measured value, unit, method, instrument and observer.'],
      ['water_quality_sample','Sample ID, location, timestamp, analytes requested, preservation and custody.'],
      ['pump_test_dataset','Test ID, configuration, raw time series, calibration and reviewed interpretation reference.']
    ],
    capabilities: ['project.work','project.resources','project.evidence','project.reports'],
    tools: ['arcgis','qgis'],
    boundaries: ['No water-use entitlement, sustainable-yield, contamination or health conclusion.','Units, datum, instrument calibration and sampling provenance must be explicit.','Qualified hydrogeologists and relevant laboratories review interpretations and compliance conclusions.']
  },
  {
    id: 'geophysics_exploration', profileId: 'geology_geoscience_practice',
    name: 'Applied geophysics and exploration surveys',
    focus: ['survey_design_register','instrument_and_calibration_log','line_and_station_register','acquisition_progress','processing_version_register','inversion_run_register','anomaly_review','integration_with_geology'],
    workflow: [
      ['survey_brief','Capture target question, survey method proposal, coverage and constraints.'],
      ['survey_design','Track lines, stations, spacing, coordinate system and approved survey design.'],
      ['acquisition','Record crews, instruments, calibration, weather, daily progress and raw data references.'],
      ['processing','Version processing workflows, parameters, software and outputs.'],
      ['interpretation_review','Route anomalies and inversion outputs to the responsible geophysicist.'],
      ['integration','Link reviewed geophysical observations to geological and geochemical evidence.']
    ],
    artifacts: [
      ['survey_station','Survey ID, line, station, coordinates, coordinate reference system and acquisition status.'],
      ['instrument_calibration','Instrument ID, calibration date, method, certificate and validity review.'],
      ['processing_run','Input dataset hashes, software/version, parameters, operator and output references.'],
      ['anomaly_record','Location/geometry, observed response, processing provenance and reviewer disposition.']
    ],
    capabilities: ['project.work','project.dependencies','project.evidence','project.decisions'],
    tools: ['arcgis','qgis','matlab'],
    boundaries: ['No autonomous inversion interpretation, resource targeting decision or technical certification.','Raw data and processing versions must remain reproducible and immutable.','A qualified geophysicist reviews methods, processing and interpretation.']
  },
  {
    id: 'mine_operations_engineering', profileId: 'mining_engineering_operations',
    name: 'Mining engineering and mine operations coordination',
    focus: ['mine_plan_milestones','production_shift_records','equipment_availability','drill_and_blast_approval_tracking','ventilation_inspection_tracking','grade_control_evidence','contractor_coordination','safety_action_register'],
    workflow: [
      ['operating_context','Capture mine type, operating areas, planning horizon, accountable statutory roles and constraints.'],
      ['plan_coordination','Track approved plans, milestones, dependencies and revision history.'],
      ['shift_reporting','Collect production, equipment, downtime and operational exception records.'],
      ['inspection_actions','Track inspections, corrective actions, evidence and overdue escalations.'],
      ['technical_hold_points','Coordinate reviews and approvals for safety-critical or regulated work.'],
      ['performance_reporting','Prepare source-linked operational summaries for management review.']
    ],
    artifacts: [
      ['shift_record','Shift, area, responsible supervisor, source measurements and exceptions.'],
      ['equipment_status','Asset, availability state, downtime reason, work order and verification.'],
      ['safety_action','Finding, source inspection, accountable owner, due date, evidence and closure approval.'],
      ['plan_revision','Plan identifier, revision, approver, effective date and superseded version.']
    ],
    capabilities: ['project.work','project.resources','project.dependencies','project.issues','project.evidence','project.reports'],
    tools: ['autodesk_construction_cloud','autocad','matlab'],
    boundaries: ['No mine design, blast design, ventilation design, statutory appointment or safety-critical instruction.','Only authorised competent persons approve operating plans and statutory or safety-critical decisions.','Do not infer production or safety performance from incomplete or unverified records.']
  },
  {
    id: 'metallurgy_process', profileId: 'metallurgy_process_practice',
    name: 'Metallurgy and mineral processing operations',
    focus: ['process_area_register','testwork_programme','sample_and_batch_traceability','metallurgical_balance_inputs','plant_trial_tracking','reagent_and_consumable_register','process_variance_log','technical_review_and_signoff'],
    workflow: [
      ['process_scope','Register plant areas, process objectives, operating boundaries and responsible metallurgists.'],
      ['testwork_planning','Coordinate sample preparation, testwork scope, laboratories and acceptance of protocols.'],
      ['batch_traceability','Track samples, batches, mass, moisture, assay references and custody.'],
      ['trial_coordination','Schedule plant trials, approved operating windows, teams and data capture.'],
      ['variance_review','Record process deviations and route interpretation to responsible specialists.'],
      ['technical_reporting','Assemble reconciled source data and draft reports for professional approval.']
    ],
    artifacts: [
      ['metallurgical_sample','Sample ID, source stream, batch, mass, preparation and custody.'],
      ['testwork_record','Test objective, protocol reference, operator, conditions, raw data and reviewer.'],
      ['plant_trial','Trial scope, approved plan reference, shift, operating data and sign-off.'],
      ['process_variance','Metric, unit, period, source, variance description and reviewer disposition.']
    ],
    capabilities: ['project.work','project.resources','project.evidence','project.decisions','project.reports'],
    tools: ['matlab','solidworks'],
    boundaries: ['No process design, plant-control instruction, metallurgical guarantee or safety certification.','Mass-balance assumptions, units and reconciliation methods require specialist review.','Only authorised plant personnel approve operating changes and trial execution.']
  },
  {
    id: 'civil_structural_engineering', profileId: 'civil_engineering_practice',
    name: 'Civil and structural engineering project coordination',
    focus: ['design_basis_register','calculation_and_drawing_register','design_review_comments','interface_management','technical_query_tracking','revision_and_transmittal_control','inspection_and_test_plans','professional_signoff_register'],
    workflow: [
      ['design_basis','Capture project brief, design criteria supplied by the responsible engineer, constraints and interfaces.'],
      ['design_package','Register drawings, calculations, specifications and revision owners.'],
      ['review_cycle','Coordinate interdisciplinary reviews, comments, responses and closure evidence.'],
      ['technical_queries','Track RFIs, design clarifications, assumptions and approved responses.'],
      ['site_interface','Coordinate inspections, hold points, non-conformance and evidence.'],
      ['issue_and_signoff','Prepare transmittals and route final technical packages to the registered responsible professional.']
    ],
    artifacts: [
      ['design_document','Discipline, document number, revision, status, originator, checker and approver.'],
      ['review_comment','Document revision, location/reference, comment owner, response and closure evidence.'],
      ['technical_query','Question, affected package, priority, responsible engineer and approved response.'],
      ['inspection_record','Inspection point, approved ITP reference, evidence and authorised disposition.']
    ],
    capabilities: ['project.work','project.dependencies','project.evidence','project.decisions','project.change_control'],
    tools: ['autodesk_construction_cloud','autocad','autodesk_revit'],
    boundaries: ['No structural/civil design, engineering calculation, compliance opinion or certification.','Design criteria and technical decisions must be supplied and approved by the responsible professional engineer.','Never mark a drawing or calculation approved without a recorded authorised sign-off.']
  },
  {
    id: 'environmental_assessment', profileId: 'environmental_science_practice',
    name: 'Environmental science and assessment programmes',
    focus: ['aspect_impact_register','baseline_study_tracking','permit_and_condition_register','stakeholder_engagement_log','mitigation_action_register','monitoring_data_register','nonconformance_tracking','environmental_reporting'],
    workflow: [
      ['scope_and_authority','Register project scope, applicable approvals supplied by the client and accountable environmental practitioners.'],
      ['baseline_programme','Coordinate specialist studies, field surveys, datasets and evidence provenance.'],
      ['stakeholder_process','Track notices, comments, meetings, responses and consultation evidence.'],
      ['conditions_tracking','Convert approved conditions into owners, due dates, evidence and escalation rules.'],
      ['monitoring_and_incidents','Record monitoring events, incidents, corrective actions and verified closure.'],
      ['report_review','Assemble evidence-linked reports for competent environmental review.']
    ],
    artifacts: [
      ['permit_condition','Source approval, condition text, responsible owner, due date and evidence requirement.'],
      ['baseline_dataset','Study, survey date, method, spatial reference, author and source.'],
      ['stakeholder_comment','Submitter, date, topic, response owner and response evidence.'],
      ['environmental_incident','Event, location, observed facts, notifications, corrective actions and reviewer.']
    ],
    capabilities: ['project.work','project.evidence','project.issues','project.reports'],
    tools: ['arcgis','qgis'],
    boundaries: ['No environmental authorisation, legal interpretation, impact determination or compliance certification.','Specialist findings and statutory submissions require responsible professional review and approval.','Preserve original monitoring observations and clearly distinguish measured facts from assessment.']
  },
  {
    id: 'accounting_bookkeeping', profileId: 'accounting_practice',
    name: 'Accounting and bookkeeping administration',
    focus: ['client_onboarding','chart_of_accounts_reference','source_document_capture','transaction_coding_review','bank_reconciliation_work_queue','period_close','tax_deadline_tracking','review_and_approval'],
    workflow: [
      ['client_setup','Register entity, accounting period, agreed services and authorised contacts.'],
      ['document_intake','Collect source documents, classify them and flag missing or duplicate records.'],
      ['processing_queue','Prepare coding proposals and route uncertain or material items to the responsible bookkeeper/accountant.'],
      ['reconciliation','Track statement lines, matched records, exceptions and reviewer decisions.'],
      ['period_close','Coordinate close checklist, reconciliations, journals prepared by authorised staff and review evidence.'],
      ['client_reporting','Prepare draft management packs with source dates and explicit unreviewed status.']
    ],
    artifacts: [
      ['source_document','Entity, period, supplier/customer, document type, amount, currency and source reference.'],
      ['reconciliation_item','Statement line, candidate match, difference, evidence and reviewer disposition.'],
      ['close_checklist_item','Period, task, owner, dependency, completion evidence and reviewer.'],
      ['journal_review','Prepared journal reference, rationale, supporting evidence and approver.']
    ],
    capabilities: ['project.work','project.evidence','business.records','business.reporting'],
    tools: ['sage_accounting','xero','quickbooks'],
    boundaries: ['No tax, audit, accounting, investment or financial advice and no autonomous filing or posting.','A qualified accountant approves accounting treatments, journals, tax positions and financial statements.','Never represent draft, prepared or submitted records as accepted or paid without authoritative confirmation.']
  },
  {
    id: 'academic_research', profileId: 'academic_research_practice',
    name: 'Academic and scientific research management',
    focus: ['research_question_register','literature_screening_log','protocol_versioning','ethics_approval_tracking','data_management_plan','dataset_provenance','analysis_run_reproducibility','manuscript_and_publication_tracking'],
    workflow: [
      ['research_setup','Capture research question, objectives, team, funder requirements and governance.'],
      ['literature_workflow','Track search strategies, sources, screening decisions and citation metadata.'],
      ['protocol_and_ethics','Version protocols and track ethics submissions, approvals and amendments.'],
      ['data_collection','Coordinate instruments, participant/data permissions and dataset provenance.'],
      ['analysis_reproducibility','Register analysis plans, code/data versions, runs and reviewer checks.'],
      ['outputs','Coordinate manuscript drafts, peer review, submission and publication records.']
    ],
    artifacts: [
      ['source_record','Citation, DOI/URL, access date, source type and verification status.'],
      ['protocol_version','Version, author, change summary, reviewer and ethics status.'],
      ['dataset_record','Owner, collection method, consent/legal basis reference, schema, location and access class.'],
      ['analysis_run','Code version, input dataset IDs, parameters, environment and output references.']
    ],
    capabilities: ['project.work','project.dependencies','project.evidence','project.decisions','project.reports'],
    tools: ['jira','matlab','arcgis'],
    boundaries: ['No fabricated sources, data, findings, ethics approvals or publication claims.','Researchers retain responsibility for methodology, analysis, interpretation, ethics and authorship.','Participant or restricted datasets remain access-controlled and purpose-limited.']
  },
  {
    id: 'software_product_delivery', profileId: 'it_services_operations',
    name: 'Software engineering and product delivery',
    focus: ['product_discovery','requirements_traceability','architecture_decisions','backlog_and_dependencies','source_control_release_tracking','test_evidence','security_and_privacy_review','deployment_and_incident_tracking'],
    workflow: [
      ['discovery','Capture user needs, outcomes, constraints and acceptance criteria.'],
      ['requirements','Link requirements to design decisions, implementation work and tests.'],
      ['delivery_planning','Coordinate backlog, dependencies, owners, reviewers and release scope.'],
      ['implementation_review','Track pull requests, code review, build evidence and unresolved defects.'],
      ['release_readiness','Coordinate security, privacy, operational and rollback reviews.'],
      ['operations','Track deployment evidence, incidents, service levels and follow-up actions.']
    ],
    artifacts: [
      ['requirement','ID, user outcome, priority, acceptance criteria, owner and linked tests.'],
      ['architecture_decision','Context, options, decision, consequences, author and review date.'],
      ['release_record','Version, included changes, build/test evidence, approver and deployment reference.'],
      ['incident_record','Impact, timeline, mitigation, owner, evidence and post-incident actions.']
    ],
    capabilities: ['project.work','project.dependencies','project.evidence','project.change_control','project.reports'],
    tools: ['jira','slack','microsoft_teams'],
    boundaries: ['No claim that code is secure, compliant or production-ready without the required independent checks.','Production changes, data migrations and external communications require explicit authorised approval.','Preserve traceability from requirement through review, test and release.']
  }
,
  {
    id: 'quantity_surveying', profileId: 'quantity_surveying_practice', name: 'Quantity surveying and commercial cost control',
    focus: ['cost_plan_versions','measurement_and_boq_register','tender_comparison','contractual_change_register','payment_certificate_tracking','forecast_final_account','commercial_risk_register'],
    workflow: [['cost_planning','Track cost plans, estimate bases, exclusions, contingencies and revision approvals.'],['measurement','Register measured quantities, BOQ items, source drawings and measurement revisions.'],['procurement','Coordinate tender invitations, bidder clarifications and comparison packs.'],['contract_admin','Track instructions, variations, claims, notices and response deadlines.'],['valuations','Prepare valuation evidence packs and route certification to the authorised professional.'],['forecasting','Track commitments, approved changes and forecast movements for review.']],
    artifacts: [['cost_plan','Versioned cost plan, basis, rates source, assumptions and reviewer.'],['boq_item','Item code, description, unit, quantity, source drawing and revision.'],['variation_record','Instruction reference, scope, valuation status, time impact and approval.'],['payment_certificate','Application, supporting evidence, review and authorised certification status.']],
    capabilities: ['project.work','project.change_control','project.budgets','project.procurement','project.evidence'], tools: ['autodesk_construction_cloud','sage_accounting'],
    boundaries: ['No independent valuation, contract interpretation, tax or financial advice.','Only the appointed quantity surveyor or authorised certifier approves measurements, valuations and certificates.']
  },
  {
    id: 'land_surveying', profileId: 'land_surveying_practice', name: 'Land surveying and geospatial field operations',
    focus: ['control_network_register','survey_job_register','field_crew_and_equipment','observation_and_raw_data','coordinate_reference_management','processing_versioning','plan_and_diagram_review','client_transmittals'],
    workflow: [['job_setup','Capture survey brief, site access, deliverables, control requirements and appointed surveyor.'],['field_preparation','Coordinate crew, equipment, calibration, permits and field safety checks.'],['data_capture','Register observations, raw files, field notes and coordinate reference metadata.'],['processing_review','Track processing versions, checks and exceptions for surveyor review.'],['deliverable_review','Coordinate plans, diagrams, reports and professional review.']],
    artifacts: [['control_point','Point ID, coordinates, datum, source, accuracy metadata and verification.'],['field_observation','Instrument, operator, timestamp, raw record and calibration reference.'],['survey_deliverable','Plan/diagram ID, revision, purpose, reviewer and release approval.']],
    capabilities: ['project.work','project.resources','project.evidence','project.reports'], tools: ['arcgis','qgis','autocad'],
    boundaries: ['No cadastral determination, boundary opinion or land-survey certification.','Coordinate systems, datum, accuracy and instrument calibration must be explicit and professionally checked.']
  },
  {
    id: 'architecture_practice', profileId: 'architecture_practice', name: 'Architecture and building design studio',
    focus: ['client_brief_and_requirements','concept_and_design_stages','drawing_and_model_register','consultant_interface_matrix','authority_submission_tracking','design_review_comments','construction_stage_services','handover_and_defects'],
    workflow: [['brief','Capture client brief, site constraints, accommodation schedule and approved scope.'],['design_stages','Coordinate concept, developed design, technical documentation and stage approvals.'],['consultant_coordination','Track structural, civil, services and specialist interfaces.'],['submission','Prepare authority submission checklist and track official responses.'],['construction_support','Coordinate RFIs, site observations, instructions and defects for architect review.']],
    artifacts: [['design_stage_record','Stage, deliverables, issue date, review status and client approval.'],['drawing_register','Drawing number, discipline, revision, status and issue recipients.'],['consultant_interface','Interface, lead consultant, required input, due date and resolution evidence.']],
    capabilities: ['project.work','project.dependencies','project.evidence','project.change_control'], tools: ['autodesk_revit','autocad','autodesk_construction_cloud'],
    boundaries: ['No architectural design opinion, statutory compliance certification or professional sign-off.','Only the appointed architect and relevant registered consultants approve design and submissions.']
  },
  {
    id: 'electrical_engineering', profileId: 'electrical_engineering_practice', name: 'Electrical engineering design and project coordination',
    focus: ['design_basis_register','load_schedule_register','single_line_diagram_register','equipment_and_cable_schedules','protection_study_review_tracking','interface_and_rfi_register','test_and_commissioning_records','technical_signoff'],
    workflow: [['design_inputs','Register client criteria, supply constraints, standards references and responsible engineer.'],['design_packages','Track load schedules, diagrams, cable/equipment schedules and revisions.'],['coordination','Manage interfaces, design reviews, RFIs and comment resolution.'],['procurement','Track technical submittals, equipment data and approved deviations.'],['testing','Coordinate inspection, test and commissioning evidence for authorised review.']],
    artifacts: [['electrical_document','Document type, revision, author, checker, approver and status.'],['equipment_submittal','Equipment, datasheet, compliance evidence, deviations and reviewer.'],['test_record','Test procedure reference, instrument, calibration, result and authorised witness.']],
    capabilities: ['project.work','project.dependencies','project.evidence','project.change_control'], tools: ['autocad','autodesk_revit','matlab'],
    boundaries: ['No electrical design calculations, protection settings, energisation instruction or safety certification.','Qualified authorised electrical professionals approve design, testing and commissioning.']
  },
  {
    id: 'mechanical_engineering', profileId: 'mechanical_engineering_practice', name: 'Mechanical engineering and equipment projects',
    focus: ['equipment_register','design_requirements','mechanical_drawing_and_model_control','vendor_data_review','fabrication_inspection_tracking','maintenance_and_reliability_records','commissioning_checklists','engineering_change_control'],
    workflow: [['requirements','Capture duty, operating envelope, interfaces and owner-approved design inputs.'],['design_control','Register models, drawings, calculations supplied by engineers and revisions.'],['vendor_review','Track vendor data, deviations, technical queries and approvals.'],['fabrication','Coordinate inspection points, material traceability and non-conformance records.'],['commissioning','Track approved procedures, test evidence, punch lists and handover.']],
    artifacts: [['equipment_record','Tag, service, manufacturer, model, serial and asset owner.'],['vendor_document','Submittal, revision, review comments and disposition.'],['inspection_record','Inspection point, procedure, evidence, finding and authorised closure.']],
    capabilities: ['project.work','project.resources','project.evidence','project.change_control'], tools: ['solidworks','autocad','autodesk_construction_cloud'],
    boundaries: ['No mechanical design, pressure-system certification, safety decision or engineering sign-off.','Responsible professional engineers approve calculations, specifications and commissioning outcomes.']
  },
  {
    id: 'agronomy_crop_programme', profileId: 'agronomy_practice', name: 'Agronomy and crop production programmes',
    focus: ['farm_and_field_register','crop_rotation_and_planting_calendar','soil_sampling_register','input_and_application_records','irrigation_event_tracking','scouting_and_observation_log','yield_and_quality_records','season_review'],
    workflow: [['farm_setup','Register farms, fields, crops, season, responsible agronomists and constraints.'],['season_planning','Coordinate approved crop plans, input schedules and field operations.'],['soil_and_crop_monitoring','Track samples, scouting observations, weather and field conditions.'],['operations','Record planting, irrigation, input applications and equipment activities.'],['harvest_review','Capture yield and quality source data and route agronomic interpretation to specialists.']],
    artifacts: [['field_record','Farm, field, area, crop, season and geospatial reference.'],['soil_sample','Sample ID, depth, location, date, lab and certificate.'],['field_operation','Operation, input, rate as supplied by authorised agronomist, operator and evidence.']],
    capabilities: ['project.work','project.resources','project.evidence','project.reports'], tools: ['arcgis','qgis'],
    boundaries: ['No pesticide prescription, crop treatment recommendation or regulated agricultural advice.','Application rates and agronomic decisions require qualified practitioner approval and label/regulatory compliance checks.']
  },
  {
    id: 'veterinary_practice_admin', profileId: 'veterinary_practice_operations', name: 'Veterinary practice operations',
    focus: ['client_and_animal_admin','appointment_and_roster','consent_and_authorisation','laboratory_and_referral_tracking','medicine_inventory_admin','billing_and_claims','clinical_document_routing','followup_and_retention'],
    workflow: [['practice_intake','Coordinate owner details, animal identifiers, consent and administrative requests.'],['appointments','Manage availability, bookings, reminders and attendance records.'],['referrals_and_labs','Track referral dispatch, lab receipt and result routing to veterinarian.'],['inventory_admin','Track stock batches, expiry and authorised inventory records.'],['billing_and_followup','Prepare administrative packs and route clinical follow-up to veterinary staff.']],
    artifacts: [['animal_admin_record','Animal identifier, owner link, species as declared and administrative status.'],['lab_tracking_record','Sample reference, laboratory, dispatch, receipt and veterinarian review status.'],['consent_record','Authorised person, purpose, scope, timestamp and source.']],
    capabilities: ['project.work','business.records','business.reporting'], tools: ['sage_accounting'],
    boundaries: ['No diagnosis, treatment, prescribing, triage or veterinary advice.','Clinical records and medicine decisions remain restricted to authorised veterinary professionals.']
  },
  {
    id: 'dental_practice_admin', profileId: 'dental_practice_operations', name: 'Dental practice operations',
    focus: ['patient_admin_and_consent','chair_and_room_scheduling','treatment_plan_admin_status','lab_case_tracking','sterilisation_log_tracking','claims_and_billing','recall_and_followup','clinical_record_access'],
    workflow: [['patient_admin','Coordinate registration, consent status and administrative requests.'],['chair_scheduling','Manage rooms, chair availability, appointments and reminders.'],['lab_cases','Track dental laboratory cases, dispatches, due dates and receipt.'],['practice_controls','Track sterilisation records and maintenance evidence for staff review.'],['billing_and_recall','Prepare claims administration and approved recall reminders.']],
    artifacts: [['lab_case','Case reference, practitioner, lab, dispatch, due date and receipt status.'],['equipment_log','Equipment, cycle/maintenance event, operator and evidence.'],['recall_record','Patient reference, authorised recall basis, due date and contact outcome.']],
    capabilities: ['project.work','business.records','business.reporting'], tools: ['sage_accounting'],
    boundaries: ['No diagnosis, treatment planning, clinical recommendation or dental advice.','Clinical records and treatment decisions remain under the responsible dental practitioner.']
  },
  {
    id: 'pharmacy_operations', profileId: 'pharmacy_operations', name: 'Pharmacy operations administration',
    focus: ['supplier_and_stock_register','batch_and_expiry_tracking','cold_chain_log','dispensing_queue_admin','prescription_document_routing','controlled_stock_reconciliation_support','recall_and_quarantine_workflow','audit_evidence'],
    workflow: [['stock_intake','Track supplier delivery, product, batch, expiry and receiving evidence.'],['storage_monitoring','Coordinate temperature and storage logs with exception escalation.'],['dispensing_admin','Support queue and document routing without making dispensing decisions.'],['stock_controls','Track quarantines, recalls, discrepancies and pharmacist review.'],['audit_pack','Assemble traceable records for authorised pharmacist review.']],
    artifacts: [['stock_batch','Product reference, batch, expiry, supplier and storage location.'],['temperature_log','Device, location, timestamp, reading, unit and exception review.'],['recall_case','Source notice, affected batch, quarantine action and pharmacist disposition.']],
    capabilities: ['project.work','project.evidence','business.records'], tools: ['sage_accounting'],
    boundaries: ['No dispensing, substitution, medication advice or clinical decision.','Only authorised pharmacists handle prescriptions, controlled medicines and professional determinations.']
  },
  {
    id: 'nursing_operations', profileId: 'nursing_practice_operations', name: 'Nursing service and roster coordination',
    focus: ['staff_roster_and_capacity','care_episode_admin','handover_checklist_tracking','equipment_and_supply_register','training_and_competency_records','incident_escalation_tracking','service_quality_audit','restricted_record_access'],
    workflow: [['service_setup','Register unit, service model, roles and authorised clinical governance.'],['rosters','Coordinate staff availability, shifts, leave and approved coverage.'],['handover_admin','Track required handover completion without generating clinical decisions.'],['equipment_and_training','Track equipment checks, training expiry and competency evidence.'],['quality_actions','Coordinate incident follow-up and route clinical review to nursing leadership.']],
    artifacts: [['roster_record','Role, shift, assigned unit, availability and approval.'],['handover_completion','Shift, responsible staff, checklist version and completion acknowledgement.'],['competency_record','Training item, evidence, expiry and authorised reviewer.']],
    capabilities: ['project.work','project.resources','project.evidence','project.issues'], tools: ['microsoft_teams'],
    boundaries: ['No triage, diagnosis, care-plan decisions or clinical advice.','Clinical records and decisions remain restricted to authorised care professionals.']
  },
  {
    id: 'psychology_practice_admin', profileId: 'psychology_counselling_practice', name: 'Psychology and counselling practice administration',
    focus: ['enquiry_and_consent','appointment_and_capacity','referral_tracking','session_admin_status','document_review_and_release','billing_admin','supervision_tracking','confidential_record_controls'],
    workflow: [['intake_admin','Capture enquiry, contact preferences, consent status and practitioner assignment.'],['appointments','Coordinate availability, bookings and reminders.'],['referrals','Track referral receipt, response and practitioner follow-up.'],['documents','Prepare document workflow and route all clinical content to practitioner review.'],['practice_admin','Coordinate billing, supervision schedules and retention controls.']],
    artifacts: [['consent_status','Purpose, scope, authorised person, date and source.'],['referral_record','Referrer, destination, date, receipt and practitioner owner.'],['document_release','Document version, author, reviewer, approval and recipient scope.']],
    capabilities: ['project.work','business.records','business.reporting'], tools: ['sage_accounting'],
    boundaries: ['No diagnosis, therapy, assessment interpretation or mental-health advice.','Only qualified practitioners create, interpret and approve clinical content.']
  },
  {
    id: 'human_resources', profileId: 'hr_people_practice', name: 'Human resources and people operations',
    focus: ['workforce_plan','employee_lifecycle_checklists','recruitment_pipeline_admin','onboarding_and_offboarding','leave_and_attendance_admin','training_and_competency','employee_relations_case_controls','restricted_personnel_records'],
    workflow: [['workforce_planning','Track approved role plans, vacancies, headcount and ownership.'],['recruitment_admin','Coordinate applications, interviews, feedback and decision records.'],['employee_lifecycle','Manage onboarding, changes, leave administration and offboarding checklists.'],['people_development','Track training, development plans and competency evidence.'],['case_governance','Restrict employee-relations records and route decisions to authorised HR/legal professionals.']],
    artifacts: [['position_record','Role, approved headcount, business owner and requisition status.'],['onboarding_checklist','Employee reference, task, owner, due date and completion evidence.'],['employee_case_metadata','Restricted case ID, authorised handler, stage and retention class.']],
    capabilities: ['project.work','project.resources','business.records','business.reporting'], tools: ['microsoft_365','sage_accounting'],
    boundaries: ['No employment-law advice, disciplinary finding, hiring decision or employee suitability determination.','Personnel and employee-relations records require strict role and case-scoped access.']
  },
  {
    id: 'procurement_supply_chain', profileId: 'procurement_supply_chain_practice', name: 'Procurement and supply-chain management',
    focus: ['demand_and_requisition_register','supplier_prequalification','rfq_and_tender_events','bid_evaluation_governance','purchase_order_tracking','contract_and_sla_register','delivery_and_inventory_exceptions','supplier_performance'],
    workflow: [['demand','Capture approved demand, specification owner, budget reference and required date.'],['sourcing','Coordinate RFQs, supplier questions, submission receipt and audit trail.'],['evaluation','Prepare comparison packs and route scoring/award decisions to authorised evaluators.'],['order_and_delivery','Track approved orders, acknowledgements, shipment and receipt evidence.'],['supplier_review','Track SLA performance, non-conformance and corrective actions.']],
    artifacts: [['requisition','Need, specification, requester, budget reference and approval status.'],['supplier_submission','Supplier, timestamp, version, pricing file and completeness check.'],['purchase_order_status','Order reference, authorised issue evidence, delivery milestones and receipt.']],
    capabilities: ['project.work','project.procurement','project.budgets','project.evidence'], tools: ['sage_accounting','microsoft_365'],
    boundaries: ['No procurement award, bid evaluation judgement or financial approval without authorised human decision.','Conflicts of interest, fair process and procurement rules must be defined by the accountable organisation.']
  },
  {
    id: 'logistics_fleet', profileId: 'logistics_fleet_operations', name: 'Logistics, transport and fleet operations',
    focus: ['fleet_and_asset_register','route_and_load_plan_tracking','dispatch_and_pod','driver_and_vehicle_compliance_checklists','maintenance_and_downtime','fuel_and_cost_records','delivery_exception_management','service_level_reporting'],
    workflow: [['fleet_setup','Register vehicles, trailers, drivers, capacity and document expiry.'],['dispatch_planning','Coordinate approved loads, routes, delivery windows and resource assignments.'],['execution_tracking','Capture dispatch, status updates, proof of delivery and exceptions.'],['maintenance','Track inspections, maintenance bookings, downtime and return-to-service approval.'],['performance','Prepare on-time, utilisation and exception reports from verified records.']],
    artifacts: [['vehicle_record','Asset ID, registration reference, capacity, status and document expiry.'],['dispatch_record','Load, route, driver, vehicle, customer and dispatch status.'],['proof_of_delivery','Delivery reference, recipient acknowledgement, timestamp and evidence.']],
    capabilities: ['project.work','project.resources','project.evidence','project.reports'], tools: ['microsoft_365'],
    boundaries: ['No unsafe routing, driver fitness determination or statutory vehicle compliance certification.','Dispatch and safety-critical operating decisions remain with authorised fleet personnel.']
  },
  {
    id: 'marketing_campaigns', profileId: 'marketing_agency_operations', name: 'Marketing strategy and campaign delivery',
    focus: ['client_brief_and_objectives','audience_and_channel_plan','creative_asset_register','campaign_calendar','budget_and_media_commitments','approval_and_brand_review','performance_data_provenance','campaign_learning'],
    workflow: [['brief','Capture objectives, audience supplied by client, constraints and success measures.'],['planning','Coordinate channel plan, calendar, dependencies and approved budget.'],['production','Track copy, design assets, versions, reviews and approvals.'],['launch_controls','Prepare launch checklist and require client approval before publishing.'],['measurement','Import source performance data and prepare attributed reports.']],
    artifacts: [['campaign_brief','Objective, audience, proposition, constraints, owner and approval.'],['creative_asset','Asset ID, channel, version, rights/source and approval status.'],['performance_snapshot','Platform/source, period, metric definition, extraction date and caveats.']],
    capabilities: ['project.work','project.dependencies','project.budgets','project.evidence','project.reports'], tools: ['salesforce','slack'],
    boundaries: ['No deceptive claims, unauthorised publishing or fabricated performance metrics.','Client approval, advertising standards and rights/permissions must be checked by accountable humans.']
  },
  {
    id: 'media_journalism', profileId: 'media_journalism_operations', name: 'Media, journalism and editorial production',
    focus: ['story_pitch_register','assignment_and_deadline_desk','source_and_verification_log','interview_and_consent_tracking','fact_check_and_editorial_review','rights_and_asset_register','publication_calendar','correction_and_update_log'],
    workflow: [['pitch_and_assignment','Track story proposals, assignment editor, scope and deadlines.'],['research','Register sources, documents, claims and verification status.'],['production','Coordinate interviews, drafts, media assets and consent/rights records.'],['editorial_review','Route fact checks, legal/editorial review and final approval.'],['publication_and_corrections','Track publication, updates, corrections and archive records.']],
    artifacts: [['source_record','Source identity/classification, claim supported, contact date and verification notes.'],['claim_check','Claim, evidence sources, status, reviewer and unresolved caveats.'],['media_asset','Asset, creator, rights/consent, licence and permitted use.']],
    capabilities: ['project.work','project.evidence','project.reports'], tools: ['microsoft_teams','slack'],
    boundaries: ['No fabricated sources, quotes, evidence or claims.','Editors and journalists retain responsibility for verification, fairness, privacy and publication decisions.']
  },
  {
    id: 'design_creative', profileId: 'design_creative_practice', name: 'Design and creative production studio',
    focus: ['creative_brief','concept_and_revision_register','asset_and_rights_management','client_review_cycles','production_specifications','supplier_and_fabrication_tracking','delivery_and_acceptance','portfolio_permissions'],
    workflow: [['brief','Capture audience, objective, brand constraints, formats and acceptance criteria.'],['concepts','Coordinate concepts, review rounds and client feedback.'],['production','Track source files, asset versions, rights and production specifications.'],['delivery','Coordinate final exports, handover and acceptance.'],['portfolio','Track separate permission before using client work publicly.']],
    artifacts: [['creative_brief','Objective, audience, deliverables, constraints and approver.'],['asset_version','Asset ID, source file, revision, author, rights and approval.'],['client_feedback','Reviewer, version, comment, disposition and closure.']],
    capabilities: ['project.work','project.dependencies','project.evidence','project.change_control'], tools: ['slack','microsoft_teams'],
    boundaries: ['No unlicensed asset use or publication without rights and client approval.','Creative authors and authorised client representatives approve final deliverables.']
  },
  {
    id: 'security_services', profileId: 'security_services_operations', name: 'Security services operations administration',
    focus: ['site_and_contract_register','guard_roster_and_posting','training_and_licence_expiry','patrol_and_occurrence_logs','equipment_and_vehicle_checks','incident_escalation','client_service_reporting','restricted_personnel_records'],
    workflow: [['contract_setup','Register site, service scope, authorised client contacts and escalation paths.'],['rosters','Coordinate posts, shifts, relief cover and attendance records.'],['readiness','Track training, licences, equipment and vehicle checklists.'],['occurrence_management','Capture factual occurrence reports and route urgent issues through approved escalation.'],['client_reporting','Prepare access-controlled service reports from recorded evidence.']],
    artifacts: [['post_record','Site, post, shift, assigned officer and handover.'],['occurrence_record','Time, location, factual account, reporter, evidence and escalation status.'],['readiness_check','Officer/equipment, requirement, evidence, expiry and reviewer.']],
    capabilities: ['project.work','project.resources','project.evidence','project.issues'], tools: ['microsoft_teams'],
    boundaries: ['No force, surveillance, investigation or emergency-response instructions.','Urgent threats must follow the organisation’s approved emergency procedures and relevant authorities.','Personnel, incident and client security records require strict access controls.']
  },
  {
    id: 'hospitality_tourism', profileId: 'hospitality_tourism_operations', name: 'Hospitality and tourism operations',
    focus: ['property_and_service_inventory','reservation_status_tracking','guest_enquiry_and_consent','housekeeping_and_maintenance','supplier_and_activity_coordination','guest_issue_resolution','revenue_and_settlement_reconciliation','service_quality_reporting'],
    workflow: [['service_setup','Register rooms/services, capacity, availability source and operating rules.'],['guest_journey','Coordinate enquiries, reservation status, arrival and departure tasks.'],['operations','Manage housekeeping, maintenance, suppliers and activity schedules.'],['guest_support','Track requests and complaints with accountable staff owners.'],['settlement','Reconcile provider statements and payment evidence before marking settled.']],
    artifacts: [['reservation_record','Provider reference, guest, dates, status source and last verification.'],['room_status','Unit, readiness state, inspection evidence and responsible staff.'],['guest_case','Request, owner, action, due time and resolution acknowledgement.']],
    capabilities: ['project.work','project.resources','project.evidence','business.reporting'], tools: ['sage_accounting','salesforce'],
    boundaries: ['No guarantee of third-party booking or availability without provider confirmation.','Guest personal and payment data require purpose-limited access and verified settlement evidence.']
  },
  {
    id: 'funeral_service_operations', profileId: 'funeral_services_operations', name: 'Funeral services and memorial coordination',
    focus: ['case_and_authorised_contact','official_document_checklists','venue_and_service_schedule','supplier_and_transport_coordination','programme_version_control','family_communication_log','billing_and_payment_evidence','sensitive_record_retention'],
    workflow: [['case_intake','Record authorised family contact, consent scope and case ownership.'],['documents','Track official document requirements and status without issuing certificates.'],['service_coordination','Coordinate venue, transport, suppliers, programme and schedule.'],['family_updates','Track approved communications and outstanding family requests.'],['closure','Reconcile supplier evidence, handover and retention checklist.']],
    artifacts: [['service_case','Case reference, authorised contact, consent and assigned coordinator.'],['document_checklist','Official document type, issuing authority, request status and evidence.'],['service_schedule','Event, venue, supplier, owner, time and confirmation source.']],
    capabilities: ['project.work','project.resources','project.evidence','business.records'], tools: ['sage_accounting'],
    boundaries: ['No legal, medical or bereavement counselling advice.','Only authorised officials issue official certificates and make statutory determinations.','Treat family and deceased-person records as highly sensitive and restrict access accordingly.']
  }
,
  {
    id: 'industrial_organisational_psychology', profileId: 'industrial_psychology_practice', name: 'Industrial and organisational psychology practice',
    focus: ['organisational_client_intake','job_analysis_and_role_profiles','assessment_administration_tracking','talent_and_development_projects','organisational_diagnostics_admin','feedback_and_report_review','consent_and_confidentiality','supervision_and_quality'],
    workflow: [['engagement_setup','Register client mandate, objectives, scope, stakeholders and consent requirements.'],['role_and_work_analysis','Coordinate job-analysis evidence, role profiles and stakeholder review.'],['assessment_operations','Track authorised instruments, bookings, administration status and secure materials.'],['development_projects','Coordinate coaching, leadership and organisational development deliverables.'],['report_review','Prepare administrative report packs and route all interpretation to qualified practitioner.'],['closure','Track feedback, approvals, retention and follow-up commitments.']],
    artifacts: [['role_profile','Role purpose, responsibilities, source evidence, reviewer and version.'],['assessment_admin_record','Authorised instrument reference, practitioner, consent, session and completion status.'],['engagement_deliverable','Client outcome, owner, due date, evidence and practitioner approval.']],
    capabilities: ['project.work','project.evidence','project.decisions','business.records'], tools: ['sage_accounting','microsoft_365'],
    boundaries: ['No psychometric interpretation, diagnosis, suitability recommendation or professional opinion.','Only qualified practitioners select, administer, score, interpret and sign off assessments and reports.']
  },
  {
    id: 'construction_delivery', profileId: 'construction_project_practice', name: 'Construction project delivery and site controls',
    focus: ['contract_and_scope_register','work_packages_and_programme','site_diaries_and_progress','subcontractor_coordination','materials_and_procurement','inspection_and_test_plans','nonconformance_and_snagging','payment_and_change_records'],
    workflow: [['mobilisation','Coordinate site establishment, permits, roles, logistics and approved baseline.'],['programme_control','Track work packages, dependencies, lookaheads, constraints and progress evidence.'],['site_reporting','Capture daily diaries, labour, plant, weather, instructions and photos.'],['quality_control','Track inspections, hold points, defects, NCRs and approved closure.'],['commercial_control','Track variations, claims, procurement commitments and certified payment status.'],['handover','Coordinate completion evidence, manuals, training, defects and acceptance.']],
    artifacts: [['site_diary','Date, location, work performed, crew, plant, weather, instructions and evidence.'],['inspection_request','Work package, inspection point, criteria reference, requested time and authorised outcome.'],['variation_record','Instruction, scope impact, time/cost assessment owner and approval state.']],
    capabilities: ['project.work','project.dependencies','project.resources','project.procurement','project.change_control','project.evidence'], tools: ['autodesk_construction_cloud','autocad'],
    boundaries: ['No engineering design, safety certification, quality certification or statutory professional sign-off.','Only authorised construction and built-environment professionals approve technical work, inspections and payment certification.']
  },
  {
    id: 'rental_property_management', profileId: 'rental_property_operations', name: 'Rental property and portfolio management',
    focus: ['property_and_unit_register','tenant_enquiry_and_viewings','application_and_lease_admin','rent_schedule_and_reconciliation','maintenance_and_supplier_jobs','inspection_and_condition_reports','owner_statements','renewal_and_exit_checklists'],
    workflow: [['portfolio_setup','Register properties, units, owners, mandates and responsible managers.'],['leasing','Coordinate enquiries, viewings, application status and lease document workflow.'],['rent_operations','Track rent schedules, invoices, claimed payments and verified settlement evidence.'],['maintenance','Log faults, triage administratively, assign approved suppliers and capture completion evidence.'],['inspections','Schedule inspections and retain condition reports and photos.'],['renewal_and_exit','Coordinate renewal dates, notices supplied by authorised parties, handover and deposit reconciliation evidence.']],
    artifacts: [['property_unit','Property, unit, owner, occupancy state and access restrictions.'],['maintenance_job','Issue, location, urgency supplied by reporter, supplier, approval and completion evidence.'],['rent_ledger_item','Period, amount, invoice reference, claimed status and verified payment evidence.']],
    capabilities: ['project.work','project.resources','project.evidence','business.records','business.reporting'], tools: ['sage_accounting','xero'],
    boundaries: ['No legal, tax, investment or financial advice and no legal determination of tenant rights.','Payment is not marked settled without trusted evidence; access to tenant data is purpose-limited.']
  },
  {
    id: 'legal_matter_operations', profileId: 'law_practice', name: 'Legal practice and matter administration',
    focus: ['matter_intake_and_conflicts','client_mandate_and_scope','court_deadline_register','matter_workplan','document_version_and_privilege','filing_and_service_receipts','billing_and_trust_admin','matter_closure_and_retention'],
    workflow: [['intake','Capture prospective matter metadata and route conflict checks to authorised lawyer.'],['mandate','Track signed engagement scope, responsible practitioner and client instructions.'],['matter_plan','Coordinate tasks, deadlines, hearings, documents and responsible team.'],['filing_admin','Prepare filing packs and track official receipt/acceptance evidence.'],['review_and_billing','Route all legal content for lawyer review and coordinate approved billing records.'],['closure','Track final deliverables, client handover, outstanding funds and retention.']],
    artifacts: [['matter_record','Matter ID, client, scope, responsible lawyer, status and access class.'],['deadline_record','Source document, date, event type, responsible lawyer and verification.'],['filing_receipt','Court/authority, filing reference, timestamp and authoritative receipt.']],
    capabilities: ['project.work','project.dependencies','project.evidence','business.records'], tools: ['microsoft_365'],
    boundaries: ['No legal advice, legal interpretation, strategy, representation or filing approval.','Only authorised legal practitioners approve advice, pleadings, settlements and filings; privilege must be preserved.']
  },
  {
    id: 'chartered_accountancy', profileId: 'chartered_accountancy_practice', name: 'Chartered accountancy and assurance practice',
    focus: ['engagement_acceptance','independence_and_conflict_checks','audit_planning_admin','evidence_request_and_tracking','working_paper_review','financial_statement_versioning','tax_obligation_tracking','partner_signoff_and_quality'],
    workflow: [['engagement','Track acceptance, scope, independence declarations and engagement leadership.'],['planning','Coordinate audit/tax/accounting work programmes and materiality decisions supplied by practitioners.'],['evidence','Issue requests, register source documents, track completeness and provenance.'],['review','Coordinate working-paper review notes and resolution evidence.'],['reporting','Prepare draft report packs and route conclusions to responsible CA/RA.'],['signoff','Record authorised sign-off, filing receipt and retention evidence.']],
    artifacts: [['engagement_record','Client, period, scope, team, independence and approval status.'],['audit_evidence_item','Assertion/area, source, received date, preparer and reviewer status.'],['review_note','Working paper, finding, owner, response and closure approval.']],
    capabilities: ['project.work','project.evidence','project.decisions','business.records'], tools: ['sage_accounting','xero','quickbooks'],
    boundaries: ['No audit opinion, tax position, accounting treatment or assurance conclusion.','Only appropriately authorised practitioners approve technical conclusions, statutory filings and signed reports.']
  },
  {
    id: 'audit_assurance', profileId: 'audit_assurance_practice', name: 'Audit and assurance engagement delivery',
    focus: ['engagement_scope_and_independence','risk_assessment_workpaper_tracking','sampling_and_evidence_register','control_test_schedule','exceptions_and_findings','review_notes','report_draft_and_approval','quality_and_retention'],
    workflow: [['engagement_setup','Register scope, criteria, period, team and independence approvals.'],['planning','Track risk assessment inputs, audit programme and approved sampling plan.'],['fieldwork','Coordinate requests, evidence, walkthroughs and test execution records.'],['exceptions','Register factual exceptions and route evaluation to engagement leaders.'],['review','Track reviewer notes, responses and evidence of resolution.'],['reporting','Prepare draft outputs and record authorised report release.']],
    artifacts: [['test_record','Control/assertion, procedure, sample reference, evidence and reviewer.'],['finding_record','Criteria source, observed fact, evidence, owner response and disposition.'],['report_release','Report version, engagement partner approval and recipient.']],
    capabilities: ['project.work','project.evidence','project.decisions'], tools: ['sage_accounting','xero'],
    boundaries: ['No audit opinion, assurance conclusion or independence determination.','Engagement leaders and authorised practitioners retain responsibility for procedures, findings and reports.']
  },
  {
    id: 'medical_practice_operations', profileId: 'medical_practice_administration', name: 'Medical practice administration and operations',
    focus: ['practice_and_provider_roster','patient_registration_and_consent','appointment_and_room_capacity','referral_and_authorisation_tracking','claims_and_remittance_admin','equipment_and_stock_records','complaint_and_followup_tracking','clinical_access_governance'],
    workflow: [['practice_setup','Register providers, services, rooms, hours and administrative roles.'],['patient_admin','Coordinate registration, consent status and patient contact preferences.'],['appointments','Manage bookings, capacity, reminders and attendance.'],['referrals','Track incoming/outgoing referral documents and clinician review status.'],['claims','Prepare administrative claim packs and reconcile remittance evidence.'],['governance','Track complaints, equipment checks and restricted record access.']],
    artifacts: [['provider_roster','Provider, role, availability, service and credential verification reference.'],['referral_tracking','Referrer, destination, date, receipt and clinician owner.'],['claim_record','Payer, service reference, submission status and remittance evidence.']],
    capabilities: ['project.work','project.resources','project.evidence','business.records'], tools: ['sage_accounting','microsoft_365'],
    boundaries: ['No diagnosis, triage, treatment, prescribing or medical advice.','Clinical decisions and clinical records remain under authorised healthcare professionals.']
  },
  {
    id: 'estate_agency_sales', profileId: 'estate_agency_operations', name: 'Estate agency sales and lettings operations',
    focus: ['mandate_and_compliance_register','property_listing_and_media','lead_and_buyer_requirements','viewing_and_feedback','offer_and_condition_tracking','transfer_milestone_tracking','commission_pipeline','aftercare_and_renewals'],
    workflow: [['mandates','Track mandate, seller authority, compliance checklist and listing owner.'],['listing','Coordinate media, descriptions, approvals and listing publication status.'],['leads','Match declared buyer/tenant requirements to listings and route enquiries.'],['viewings','Schedule viewings, capture feedback and manage follow-up.'],['transactions','Track offers, conditions, transfer milestones and conveyancer updates.'],['commission','Prepare commission records and reconcile against transaction evidence.']],
    artifacts: [['mandate_record','Property, client authority, term, scope and compliance status.'],['viewing_record','Property, prospect, agent, date, feedback and next action.'],['transaction_milestone','Offer/condition/transfer event, responsible party and source evidence.']],
    capabilities: ['project.work','project.evidence','business.records','business.reporting'], tools: ['salesforce','sage_accounting'],
    boundaries: ['No legal, valuation, credit or investment advice.','Offers, mandates, disclosures and transaction decisions require authorised human approval.']
  },
  {
    id: 'trade_contractor_operations', profileId: 'trades_service_business', name: 'Trade contractor job and service operations',
    focus: ['service_catalogue_and_coverage','job_intake_and_site_assessment','quote_and_customer_approval','crew_and_calendar_dispatch','materials_and_supplier_tracking','job_card_and_quality_check','certificate_and_handover_tracking','warranty_and_rework'],
    workflow: [['job_intake','Capture customer request, site, service type and urgency as reported.'],['site_assessment','Schedule site visit and collect photos/measurements for tradesperson review.'],['quote','Prepare quote draft and require customer approval before work commitment.'],['dispatch','Assign qualified crew, approved materials and schedule.'],['delivery','Track job card, progress, inspection and completion evidence.'],['handover','Route certificates and compliance sign-off to authorised tradesperson.']],
    artifacts: [['job_card','Job ID, scope, site, crew, materials, status and evidence.'],['quote_version','Line items, assumptions, exclusions, expiry and customer approval.'],['completion_pack','Work completed, tests/evidence, certificate reference and handover.']],
    capabilities: ['project.work','project.resources','project.procurement','project.evidence','business.records'], tools: ['sage_accounting'],
    boundaries: ['No electrical, gas, plumbing, structural or other regulated technical advice or certification.','Only appropriately qualified tradespeople approve technical work, testing and certificates.']
  },
  {
    id: 'education_tutoring', profileId: 'tutoring_education_practice', name: 'Tutoring and education provider operations',
    focus: ['learner_and_guardian_admin','subject_and_level_catalogue','diagnostic_and_learning_goals_admin','lesson_and_tutor_scheduling','attendance_and_progress_records','learning_material_versioning','assessment_and_feedback_admin','fees_and_renewals'],
    workflow: [['learner_intake','Register learner, guardian authority, grade/subject and learning goals.'],['learning_plan','Coordinate tutor-approved goals, sessions and resources.'],['delivery','Schedule lessons, capture attendance and assign follow-up work.'],['progress','Track learner work and tutor-entered progress observations.'],['feedback','Prepare progress summaries for tutor review and guardian release.']],
    artifacts: [['learner_profile','Learner reference, guardian authority, subjects and access restrictions.'],['lesson_record','Tutor, topic, resources, attendance and next actions.'],['progress_observation','Tutor-entered observation, date, evidence and review status.']],
    capabilities: ['project.work','project.resources','business.records'], tools: ['microsoft_365'],
    boundaries: ['No psychological diagnosis, high-stakes assessment or unsupported claims about learner ability.','Educators retain responsibility for teaching, assessment and safeguarding decisions.']
  },
  {
    id: 'recruitment_agency_operations', profileId: 'recruitment_agency_operations', name: 'Recruitment agency candidate and vacancy operations',
    focus: ['client_vacancy_intake','candidate_consent_and_profile','skills_and_evidence_register','shortlist_workflow','interview_and_feedback','placement_milestones','client_communication_controls','retention_and_deletion'],
    workflow: [['vacancy_intake','Capture employer-provided role requirements, terms and selection criteria.'],['candidate_intake','Collect candidate-declared profile and consent for specific sharing.'],['matching','Prepare evidence-linked shortlist suggestions for recruiter review.'],['interviews','Coordinate interview schedules and record authorised feedback.'],['placement','Track offer and onboarding milestones without representing employment as final until confirmed.'],['retention','Apply consent, access, retention and deletion workflows.']],
    artifacts: [['vacancy_record','Role, requirements source, employer contact and status.'],['candidate_share_record','Candidate, recipient, exact fields, consent scope and timestamp.'],['interview_feedback','Interviewer, criteria, feedback source and review status.']],
    capabilities: ['project.work','project.evidence','business.records'], tools: ['salesforce','microsoft_365'],
    boundaries: ['No discriminatory ranking or automated hiring decision.','Candidate data is shared only with specific consent and lawful authority; employers make hiring decisions.']
  },
  {
    id: 'beauty_wellness_operations', profileId: 'beauty_wellness_business', name: 'Beauty, salon and wellness practice operations',
    focus: ['service_menu_and_duration','practitioner_roster_and_capacity','booking_and_reminder','client_preferences_and_consent','stock_and_product_batch_tracking','treatment_room_readiness','membership_and_package_admin','rebooking_and_feedback'],
    workflow: [['service_setup','Register services, durations, practitioners, rooms and booking constraints.'],['client_booking','Coordinate availability, bookings, deposits and reminders.'],['service_readiness','Track room, equipment and product stock readiness.'],['client_followup','Record consented preferences, feedback and rebooking requests.'],['business_admin','Track package balances, invoices and verified payment evidence.']],
    artifacts: [['service_record','Service, duration, resource needs and approved description.'],['booking_record','Client, service, practitioner, room, date and confirmation source.'],['product_batch','Product, supplier, batch, expiry and stock status.']],
    capabilities: ['project.work','project.resources','business.records','business.reporting'], tools: ['sage_accounting'],
    boundaries: ['No medical, dermatological or therapeutic advice and no claims beyond approved service scope.','Client health-related disclosures require restricted access and appropriate professional handling.']
  },
  {
    id: 'automotive_workshop', profileId: 'automotive_service_operations', name: 'Automotive workshop and service-centre operations',
    focus: ['vehicle_and_customer_intake','job_card_and_diagnosis_routing','parts_and_supplier_tracking','technician_bay_scheduling','repair_authorisation','quality_control_and_road_test_records','warranty_and_comeback','invoice_and_handover'],
    workflow: [['vehicle_intake','Capture vehicle identifiers, customer concern and condition evidence.'],['job_planning','Open job card, allocate bay/technician and track parts availability.'],['authorisation','Present estimate and obtain customer approval before chargeable work.'],['repair_tracking','Record work status and route technical diagnosis to technician.'],['quality_check','Track approved inspections, road-test records and unresolved defects.'],['handover','Prepare invoice, warranty documents and customer acknowledgement.']],
    artifacts: [['vehicle_job','Vehicle reference, odometer as recorded, customer concern and job status.'],['repair_authorisation','Estimate version, scope, customer approval and timestamp.'],['parts_record','Part, supplier, batch/serial, order and receipt evidence.']],
    capabilities: ['project.work','project.resources','project.procurement','project.evidence','business.records'], tools: ['sage_accounting'],
    boundaries: ['No remote diagnosis, roadworthiness certification or safety-critical repair instruction.','Qualified technicians approve diagnosis, repair quality and roadworthiness outcomes.']
  },
  {
    id: 'cleaning_facility_operations', profileId: 'cleaning_facility_operations', name: 'Cleaning and facilities management operations',
    focus: ['site_and_service_scope','cleaning_schedule_and_rosters','task_and_area_checklists','consumable_and_equipment_stock','inspection_and_quality_scores','incident_and_corrective_actions','client_sla_reporting','contract_renewal'],
    workflow: [['site_setup','Register sites, service scope, zones, access rules and client contacts.'],['rosters','Coordinate shifts, teams, leave and cover.'],['service_execution','Track area checklists, completion evidence and exceptions.'],['quality','Schedule inspections and corrective actions.'],['supplies','Track consumables, equipment, maintenance and replenishment.'],['client_reporting','Prepare SLA and service reports from verified checks.']],
    artifacts: [['site_zone','Site, zone, service frequency, access and responsible team.'],['cleaning_check','Checklist version, area, operator, timestamp and evidence.'],['quality_finding','Inspection criteria, observed issue, owner and closure evidence.']],
    capabilities: ['project.work','project.resources','project.evidence','business.reporting'], tools: ['microsoft_365','sage_accounting'],
    boundaries: ['No hazardous-material handling or occupational-safety advice.','Specialist chemical use, regulated waste and safety procedures require approved organisational policies and trained personnel.']
  },
  {
    id: 'brokerage_operations', profileId: 'brokerage_practice', name: 'Brokerage and intermediary practice operations',
    focus: ['client_and_mandate_intake','provider_product_register','needs_factfind_admin','quote_and_comparison_tracking','disclosure_and_consent','application_and_policy_status','renewal_and_claims_tracking','commission_reconciliation'],
    workflow: [['client_intake','Capture client mandate, consent and administrative fact-find status.'],['provider_market','Register provider products and source/version of product information.'],['comparison_pack','Prepare factual comparison documents from verified provider data for adviser review.'],['application_tracking','Track submission and authoritative provider status.'],['renewals_and_claims','Coordinate renewal reminders and claims document routing.'],['commission','Reconcile provider statements and commission evidence.']],
    artifacts: [['mandate_record','Client, scope, provider access and consent.'],['product_source_record','Provider, product version, date, source and limitations.'],['application_status','Provider reference, submission receipt, current status and last verification.']],
    capabilities: ['project.work','project.evidence','business.records','business.reporting'], tools: ['salesforce','sage_accounting'],
    boundaries: ['No insurance, credit, investment or financial advice and no product recommendation.','Only appropriately authorised intermediaries provide regulated advice and approve disclosures or submissions.']
  },
  {
    id: 'driving_school_operations', profileId: 'driving_school_operations', name: 'Driving school and instructor operations',
    focus: ['learner_and_guardian_admin','instructor_and_vehicle_roster','lesson_booking_and_attendance','curriculum_progress_tracking','vehicle_maintenance_and_licence_expiry','test_booking_status','lesson_payment_admin','learner_feedback'],
    workflow: [['learner_intake','Register learner, contact authority and declared licence stage.'],['instructor_allocation','Coordinate instructor, vehicle, location and availability.'],['lesson_delivery','Track lessons, attendance and instructor-entered progress.'],['readiness_admin','Track document checklists and learner-requested test booking status.'],['fleet','Monitor vehicle maintenance and document expiry.']],
    artifacts: [['lesson_record','Learner, instructor, vehicle, duration, attendance and instructor notes.'],['vehicle_readiness','Vehicle, inspection evidence, maintenance status and expiry.'],['test_booking','Authority/provider, learner, date, reference and confirmation source.']],
    capabilities: ['project.work','project.resources','project.evidence','business.records'], tools: ['microsoft_365'],
    boundaries: ['No guarantee of test outcomes or official licence status.','Only authorised instructors assess driving competence; official licensing decisions belong to the relevant authority.']
  },
  {
    id: 'town_planning', profileId: 'town_planning_practice', name: 'Town and urban planning project coordination',
    focus: ['spatial_policy_and_site_register','land_use_application_tracker','zoning_and_scheme_reference','specialist_study_coordination','public_participation_register','authority_comment_and_condition_tracking','appeal_and_decision_status','implementation_monitoring'],
    workflow: [['site_and_policy','Register site, spatial context, policy sources and project scope.'],['application','Track application documents, submission completeness and authority reference.'],['specialist_inputs','Coordinate transport, environmental, heritage and infrastructure studies.'],['participation','Track notices, submissions, objections and response records.'],['decision_tracking','Record authority decisions, conditions, dates and appeal status from source documents.'],['implementation','Track conditions and milestones without interpreting legal effect.']],
    artifacts: [['planning_application','Site, applicant, application type, authority reference and status source.'],['public_submission','Submitter, date, issue, response owner and evidence.'],['approval_condition','Exact source reference, condition owner, due date and completion evidence.']],
    capabilities: ['project.work','project.dependencies','project.evidence','project.reports'], tools: ['arcgis','qgis'],
    boundaries: ['No land-use rights opinion, statutory interpretation or planning approval.','Registered planners and competent authorities make planning judgements and statutory decisions.']
  },
  {
    id: 'social_work_case_coordination', profileId: 'social_work_ngopractice', name: 'Social work and NGO casework coordination',
    focus: ['referral_and_consent_intake','case_assignment_and_supervision','service_plan_milestones','beneficiary_support_and_referrals','safeguarding_escalation_tracking','grant_and_funder_deliverables','outcome_and_impact_records','confidential_case_retention'],
    workflow: [['referral_intake','Record referral source, consent status, urgency as reported and case owner.'],['case_assignment','Assign authorised caseworker and supervisor with confidentiality controls.'],['service_coordination','Track agreed service actions, referrals and appointments.'],['safeguarding','Route safeguarding concerns through approved professional and statutory escalation paths.'],['programme_reporting','Aggregate de-identified programme outputs and funder deliverables.'],['case_closure','Record closure decision by authorised social worker and retention controls.']],
    artifacts: [['case_record','Restricted case ID, authorised handler, consent scope and status.'],['referral_record','Provider, service, referral date, consent and receipt.'],['programme_outcome','Defined indicator, collection method, period and de-identification status.']],
    capabilities: ['project.work','project.resources','project.evidence','project.reports'], tools: ['microsoft_365'],
    boundaries: ['No counselling, risk assessment, child-protection determination or social-work advice.','Sensitive case records require strict role/case access; qualified social workers own professional and safeguarding decisions.']
  },
  {
    id: 'school_operations', profileId: 'school_operations', name: 'School and education institution operations',
    focus: ['academic_calendar_and_terms','staff_and_class_timetables','learner_enrolment_admin','curriculum_and_assessment_schedule','parent_communication_controls','attendance_and_support_referrals','facilities_and_resource_register','school_governance_reporting'],
    workflow: [['term_setup','Coordinate term dates, calendar, timetable and approved school priorities.'],['learner_admin','Track enrolment documents, class allocation and authorised contacts.'],['teaching_operations','Coordinate curriculum plans, assessment dates and resource requirements.'],['attendance','Track attendance records and route support concerns to authorised staff.'],['parent_communications','Prepare approved notices and maintain recipient/privacy controls.'],['governance','Coordinate policy review, meetings, actions and school reporting.']],
    artifacts: [['term_plan','Term, dates, timetable version, owner and approval.'],['assessment_schedule','Subject, grade, date, assessment owner and approved version.'],['learner_admin_record','Learner reference, guardian authority, class and access class.']],
    capabilities: ['project.work','project.resources','project.evidence','project.reports'], tools: ['microsoft_365'],
    boundaries: ['No learner diagnosis, disciplinary determination or high-stakes academic decision.','Learner records require strict privacy controls; educators and school leadership retain professional decisions.']
  }
  ,{"id":"virology","profileId":"life_sciences_practice","name":"Virology research and laboratory programme","focus":["virus_taxonomy_reference","approved_specimen_registry","assay_and_method_tracking","biosafety_and_ethics_approvals","sequencing_and_dataset_provenance","quality_control_and_peer_review","publication_and_data_release"],"workflow":[["governance","Register approved study protocol, biosafety/ethics approvals and responsible institutional leads."],["specimens","Track consented/authorised specimen IDs, custody events, storage metadata and access controls."],["assays","Coordinate approved assay worklists, method versions, instrument runs and QC records."],["data","Register raw sequencing/assay datasets, metadata, analysis versions and peer-review status."],["reporting","Prepare evidence-linked research and laboratory report packs for authorised scientist review."]],"artifacts":[["specimen_record","Coded specimen ID, authority/consent reference, collection metadata, custody and storage."],["assay_run","Method version, operator, instrument, run ID, QC reference and raw data pointer."],["sequence_dataset","Dataset ID, platform, pipeline/version, provenance, access class and review status."]],"capabilities":["project.work","project.evidence","project.decisions","project.reports"],"boundaries":["No pathogen handling, culturing, propagation, genetic modification or biosafety instructions. Only institutionally authorised personnel conduct laboratory work and approve biosafety decisions.","No clinical interpretation, diagnosis or treatment recommendations."]},
  {"id":"microbiology","profileId":"life_sciences_practice","name":"Microbiology research and testing operations","focus":["microbial_sample_register","approved_method_tracking","culture_or_assay_worklist_admin","environmental_and_quality_monitoring_records","equipment_and_reagent_lots","result_provenance","nonconformance_and_review"],"workflow":[["intake","Register samples, source, authorisation, custody and acceptance status."],["worklist","Coordinate approved method assignments, operators, equipment and due dates."],["quality","Track controls, calibration, deviations and nonconformances for human review."],["results","Retain raw result references, method version, units and reviewer status."],["release","Prepare factual result packs for authorised microbiologist review and release."]],"artifacts":[["microbiology_sample","Sample ID, source, collection metadata, custody and access class."],["method_run","Approved method reference, version, operator, equipment and QC reference."],["result_record","Observed result, units, raw source, method, limitations and reviewer."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No pathogen culture, handling or procedural instructions. Authorised laboratory personnel control biological work.","No diagnostic interpretation or independent clinical result release."]},
  {"id":"molecular_biology_genetics","profileId":"life_sciences_practice","name":"Molecular biology and genetics research","focus":["study_protocol_and_consent","nucleic_acid_sample_registry","sequencing_or_assay_run_tracking","genotype_dataset_provenance","analysis_pipeline_versioning","reproducibility_and_peer_review"],"workflow":[["study_setup","Track approved protocol, ethics, consent and data access conditions."],["sample_tracking","Register coded samples, custody, processing status and retention rules."],["assay_tracking","Coordinate approved assay requests, instrument records and QC evidence."],["analysis_provenance","Track pipeline versions, parameters supplied by researchers, raw data and outputs."],["review","Coordinate scientific review, publication and controlled data release."]],"artifacts":[["genetic_sample","Coded sample, consent reference, custody, processing and access class."],["analysis_run","Dataset, pipeline/version, parameter record, operator and reproducibility links."],["data_release","Dataset version, de-identification review, approval and recipient scope."]],"capabilities":["project.work","project.evidence","project.decisions"],"boundaries":["No genetic diagnosis, clinical interpretation or genetic counselling.","Genetic and human-subject data require approved consent, privacy and access controls; qualified scientists own interpretation."]},
  {"id":"immunology","profileId":"life_sciences_practice","name":"Immunology research programme","focus":["study_and_ethics_register","immune_assay_method_tracking","specimen_and_reagent_lot_records","instrument_run_and_qc","dataset_and_analysis_provenance","peer_review_and_publication"],"workflow":[["protocol","Track approved research questions, protocol versions and ethics status."],["specimens","Coordinate authorised sample intake, coded identifiers and custody records."],["assays","Track approved assay worklists, reagent lots, instrument runs and QC."],["analysis","Register raw data, analysis versions, limitations and review comments."],["outputs","Prepare evidence-linked figures, tables and manuscript review packs."]],"artifacts":[["assay_record","Assay name/version, specimen reference, reagent lot, operator and QC."],["immune_dataset","Dataset, variables, provenance, processing version and access class."],["review_record","Reviewer, scientific question, response and closure status."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No immune diagnosis, treatment selection or clinical advice.","Clinical interpretation and human/animal research approvals remain with qualified professionals and institutions."]},
  {"id":"cell_biology","profileId":"life_sciences_practice","name":"Cell biology research operations","focus":["cell_line_or_model_register","ethics_and_biosafety_status","experiment_and_imaging_run_tracking","reagent_and_equipment_provenance","raw_image_and_dataset_management","reproducibility_review"],"workflow":[["model_registry","Register approved cell models, provenance, authorisations and restrictions."],["experiment_planning","Coordinate approved experiment plans, responsible personnel and resources."],["run_tracking","Track instrument sessions, reagent lots, raw images and data references."],["quality_review","Record deviations, QC checks, repeat requests and reviewer status."],["outputs","Prepare versioned research outputs and publication evidence packs."]],"artifacts":[["model_record","Model identifier, provenance, authorisation and access restrictions."],["experiment_record","Protocol version, operator, equipment, reagent lot and raw data reference."],["image_dataset","Image set, acquisition metadata, processing history and reviewer."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No biological manipulation or biosafety procedures. Qualified laboratory staff follow institutional protocols.","No clinical conclusions or unsupported scientific claims."]},
  {"id":"biochemistry","profileId":"life_sciences_practice","name":"Biochemistry and molecular analysis research","focus":["biochemical_sample_registry","assay_and_method_versions","reagent_and_standard_lots","instrument_calibration_records","raw_measurement_provenance","uncertainty_and_qc_review"],"workflow":[["study_setup","Register research scope, method references and required approvals."],["sample_and_reagent","Track sample custody, reagent/standard lots and expiry records."],["instrument_runs","Coordinate approved instrument schedules, calibration status and raw files."],["quality_review","Track controls, deviations, uncertainty records and reviewer notes."],["reporting","Prepare data tables and traceable research report drafts for scientist approval."]],"artifacts":[["measurement_record","Sample, method/version, instrument, calibration, raw value and unit."],["reagent_lot","Supplier, lot, certificate, expiry and storage reference."],["quality_record","Control, acceptance criteria source, observed result and authorised disposition."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No clinical interpretation or treatment advice. No unvalidated analytical conclusions.","Only authorised scientists approve methods, uncertainty, result validity and reports."]},
  {"id":"bioinformatics","profileId":"life_sciences_practice","name":"Bioinformatics and computational biology","focus":["data_ingestion_and_access","dataset_metadata_and_provenance","pipeline_and_code_versioning","compute_job_tracking","reproducibility_and_validation","peer_review_and_release"],"workflow":[["data_governance","Register data source, permissions, consent conditions and permitted use."],["pipeline_registry","Track workflow code, versions, dependencies, parameters and maintainers."],["compute_runs","Coordinate job requests, resource use, logs and failure/retry status."],["reproducibility","Link raw data, pipeline version, environment and output checksums."],["release","Coordinate peer review, controlled dataset sharing and publication."]],"artifacts":[["dataset_manifest","Source, schema, consent/access conditions, checksum and provenance."],["pipeline_release","Repository/version, dependencies, parameters, validation and owner."],["compute_run","Run ID, environment, input/output references, logs and status."]],"capabilities":["project.work","project.evidence","project.decisions"],"boundaries":["No clinical variant interpretation or medical diagnosis.","Data access, genetic privacy, reproducibility and human review remain mandatory."]},
  {"id":"chemistry_analytical","profileId":"physical_chemical_sciences","name":"Analytical chemistry and laboratory measurement","focus":["method_validation_record","sample_chain_of_custody","reference_material_and_reagent_lots","instrument_calibration","chromatography_or_spectrometry_run_tracking","measurement_uncertainty","quality_control_and_report_review"],"workflow":[["method_control","Register approved method version, scope, validation and limitations."],["sample_intake","Track sample identity, custody, preparation and acceptance decision."],["instrumentation","Coordinate instrument availability, calibration and maintenance status."],["measurement","Register raw chromatograms/spectra, standards, controls and units."],["technical_review","Track QC, uncertainty, deviations and authorised report release."]],"artifacts":[["analytical_run","Method, instrument, sample, standards, raw file and operator."],["calibration_record","Instrument, standard, date, result and authorised status."],["analytical_result","Analyte, value, unit, method, uncertainty and reviewer."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No hazardous chemical handling instructions or autonomous conformity decisions.","Qualified chemists approve methods, uncertainty, interpretation and certificates."]},
  {"id":"physics_research","profileId":"physical_chemical_sciences","name":"Physics research and experimental programmes","focus":["apparatus_and_instrument_register","experiment_protocol_and_run_log","calibration_and_uncertainty","raw_measurement_data","simulation_and_code_versioning","reproducibility_and_publication"],"workflow":[["experiment_design_admin","Track approved experimental objectives, apparatus, resources and safety reviews."],["instrumentation","Register instrument configuration, calibration, maintenance and operator."],["run_management","Coordinate run schedules, raw data capture and environmental metadata."],["analysis_provenance","Track calculations supplied by researchers, simulation versions and outputs."],["review","Coordinate uncertainty review, reproducibility checks and publication."]],"artifacts":[["apparatus_record","Instrument, configuration, calibration status and responsible custodian."],["experiment_run","Protocol version, conditions, operator and raw data reference."],["simulation_record","Code/model version, parameters, environment and output provenance."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No autonomous safety-critical calculations, radiation advice or engineering certification.","Qualified physicists and safety officers approve methods, interpretation and radiation/equipment controls."]},
  {"id":"materials_science","profileId":"physical_chemical_sciences","name":"Materials science and materials engineering research","focus":["material_and_specimen_registry","composition_and_processing_provenance","mechanical_or_thermal_test_tracking","microscopy_and_characterisation","batch_and_lot_traceability","failure_analysis_review","technical_release"],"workflow":[["materials_intake","Register material, batch, supplier, provenance and specimen preparation."],["characterisation","Track approved microscopy, spectroscopy and characterisation runs."],["testing","Coordinate test plans, equipment calibration, raw measurements and units."],["analysis","Retain processing history, analysis versions and uncertainty notes."],["release","Prepare evidence packs for qualified technical review and sign-off."]],"artifacts":[["material_record","Composition source, batch, preparation, provenance and access class."],["test_record","Method/version, equipment, calibration, specimen and raw result."],["characterisation_dataset","Instrument, settings, raw file, processing history and reviewer."]],"capabilities":["project.work","project.evidence","project.decisions"],"boundaries":["No autonomous structural/material suitability opinion or safety certification.","Qualified materials scientists and engineers approve test interpretation and fitness-for-purpose conclusions."]},
  {"id":"food_science","profileId":"life_sciences_practice","name":"Food science and food technology research","focus":["product_and_formula_versioning","ingredient_and_supplier_traceability","shelf_life_study_tracking","sensory_panel_consent_and_records","microbiological_and_chemical_test_tracking","quality_and_regulatory_evidence","product_trial_and_release"],"workflow":[["product_scope","Register product, formulation version, study objectives and approvals."],["ingredients","Track ingredient lots, supplier certificates and traceability."],["trials","Coordinate authorised pilot trials, sample IDs and observations."],["testing","Track shelf-life, sensory and laboratory test records with method provenance."],["release_review","Prepare factual quality and research packs for authorised technical review."]],"artifacts":[["formula_version","Ingredient references, version, change owner and approval."],["trial_record","Batch, conditions, sample IDs, observations and evidence."],["shelf_life_record","Study design reference, timepoint, method, result and reviewer."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No food safety certification, regulatory determination or unsafe processing instruction.","Qualified food scientists and competent authorities approve safety, labelling and release decisions."]},
  {"id":"clinical_research_operations","profileId":"public_health_epidemiology","name":"Clinical research coordination and trial administration","focus":["protocol_and_ethics_versioning","site_and_investigator_register","participant_consent_status","trial_visit_and_deviation_tracking","investigational_product_accountability_admin","source_data_and_query_tracking","monitoring_and_audit_readiness"],"workflow":[["trial_setup","Track approved protocol, ethics approvals, sites and investigator delegation."],["participant_admin","Coordinate coded participant records, consent status and visit schedules."],["trial_delivery","Track visit completion, protocol deviations and query status."],["data_management","Coordinate source-data queries, dataset versions and access logs."],["closeout","Prepare monitoring, audit and closeout evidence packs for authorised review."]],"artifacts":[["site_record","Site, investigator, approvals, delegation and activation status."],["participant_visit","Coded ID, visit window, completion and deviation reference."],["protocol_deviation","Protocol version, event, impact assessment owner and authorised disposition."]],"capabilities":["project.work","project.evidence","project.decisions"],"boundaries":["No participant eligibility decisions, medical advice or clinical trial safety determinations.","Principal investigators, ethics committees and authorised monitors retain clinical and regulatory responsibilities."]},
  {"id":"ecology_conservation_biology","profileId":"environmental_science_practice","name":"Ecology and conservation biology programmes","focus":["habitat_and_site_register","species_observation_provenance","survey_effort_and_protocol","permit_and_ethics_tracking","biodiversity_dataset_management","impact_mitigation_action_tracking","technical_report_review"],"workflow":[["study_scope","Register study area, objectives, survey protocol and permits."],["field_surveys","Coordinate approved survey schedules, observers, effort and evidence capture."],["observations","Register species observations with date, location precision and source."],["data_review","Track taxonomic review, data quality, sensitivity and restrictions."],["reporting","Prepare evidence-linked biodiversity outputs for qualified ecologist review."]],"artifacts":[["species_observation","Taxon as recorded, observer, date, location precision and evidence."],["survey_event","Protocol, site, effort, conditions and team."],["biodiversity_dataset","Source, validation status, sensitive-location controls and version."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No species identification certainty, ecological impact opinion or statutory permit decision without qualified review.","Sensitive species locations and indigenous knowledge require access controls; qualified ecologists approve conclusions."]},
  {"id":"laboratory_quality_operations","profileId":"laboratory_science_operations","name":"Laboratory testing, quality and accreditation operations","focus":["laboratory_scope_and_method_register","sample_intake_and_chain_of_custody","equipment_calibration_and_maintenance","reagent_and_reference_material_traceability","quality_control_and_nonconformance","proficiency_testing_and_audit_readiness","result_review_and_release_tracking"],"workflow":[["laboratory_scope","Register test scope, approved methods, competence records and applicable accreditation scope references."],["sample_intake","Track sample identity, condition, acceptance checks, custody and client instructions."],["work_allocation","Coordinate authorised analysts, methods, equipment, turnaround targets and workload."],["equipment_and_materials","Track calibration, maintenance, reagent lots, reference materials and expiry evidence."],["quality_system","Record QC exceptions, nonconformances, corrective actions, proficiency testing and audit findings."],["result_review","Prepare traceable result packs and track authorised technical review and release."],["improvement","Coordinate document control, training records, internal audits and management review actions."]],"artifacts":[["sample_submission","Client, sample ID, matrix, condition, custody events, requested tests and acceptance status."],["equipment_record","Asset ID, calibration certificate, maintenance history, status and next due date."],["quality_event","QC/nonconformance type, evidence, owner, corrective action and closure approval."],["result_release_record","Result reference, method/version, reviewer, authoriser, release date and recipient."]],"capabilities":["project.work","project.evidence","project.resources","project.reports","business.records"],"boundaries":["No autonomous technical result validation, accreditation claim or certificate release.","Only competent, authorised laboratory personnel approve methods, results, deviations and technical sign-off.","Accreditation and regulatory requirements must be checked against current authoritative sources by the laboratory quality manager; references are not automatically applied."]},
  {"id":"agricultural_biotechnology","profileId":"life_sciences_practice","name":"Agricultural biotechnology and plant science","focus":["trial_protocol_and_permits","germplasm_and_seed_lot_register","field_plot_and_growth_data","molecular_and_trait_assay_tracking","environmental_and_biosafety_approvals","statistical_analysis_provenance","trial_reporting"],"workflow":[["trial_setup","Register approved trial objectives, material, sites and required permissions."],["material_tracking","Track seed/germplasm source, lot, custody and restrictions."],["field_trials","Coordinate plots, observations, sampling events and environmental metadata."],["assays","Track approved laboratory assay requests, methods and raw data."],["review","Coordinate statistical review, biosafety/permit evidence and technical reporting."]],"artifacts":[["germplasm_record","Material source, accession, lot, permission and custody."],["plot_record","Site, plot, treatment reference, observation and evidence."],["trait_dataset","Assay/method, raw data, analysis version and reviewer."]],"capabilities":["project.work","project.evidence","project.decisions"],"boundaries":["No genetic engineering instructions or biosafety advice.","Institutional biosafety and regulatory authorities approve controlled trials; qualified scientists own interpretation."]},
  {"id":"climate_science","profileId":"environmental_science_practice","name":"Climate science and climate-risk research coordination","focus":["climate_dataset_registry","observation_station_and_sensor_metadata","model_and_scenario_versioning","uncertainty_and_bias_documentation","impact_study_workstreams","peer_review_and_reproducibility"],"workflow":[["study_scope","Register research question, spatial and temporal scope, data permissions and responsible investigators."],["observations","Track station metadata, sensor calibration references, observation periods and data provenance."],["datasets","Register gridded, remote-sensing and in-situ datasets with versions, units and quality flags."],["models","Track model names, versions, scenarios, parameter sources, compute runs and limitations supplied by researchers."],["review","Coordinate uncertainty review, reproducibility checks and publication evidence."],["reporting","Prepare source-linked research outputs for climate scientist and stakeholder review."]],"artifacts":[["climate_dataset","Source, spatial/temporal resolution, units, version, quality flags and access."],["model_run","Model/version, scenario, inputs, parameters, environment and output references."],["uncertainty_record","Uncertainty source, method reference, limitation, reviewer and disposition."]],"capabilities":["project.work","project.evidence","project.decisions","project.reports"],"boundaries":["No autonomous climate attribution, impact prediction, adaptation advice or engineering design conclusion.","Qualified climate scientists and relevant professionals review model suitability, uncertainty and interpretations."]},
  {"id":"oceanography_marine_science","profileId":"environmental_science_practice","name":"Oceanography and marine science programme coordination","focus":["marine_site_and_station_register","oceanographic_sensor_metadata","cruise_and_field_survey_tracking","water_and_sediment_sample_custody","marine_dataset_provenance","permit_and_protected_area_tracking","technical_review"],"workflow":[["programme_setup","Register research objectives, study areas, vessels/platforms, permits and institutional responsibilities."],["field_operations","Coordinate approved cruise plans, station schedules, teams, equipment and field logs."],["sample_tracking","Track water, sediment and biological sample identifiers, custody and laboratory submission status."],["observations","Register sensor time series, calibration references, environmental metadata and data quality flags."],["data_management","Preserve dataset provenance, processing versions, spatial metadata and access restrictions."],["reporting","Prepare evidence-linked research outputs for qualified marine scientist review."]],"artifacts":[["marine_station","Station coordinates, date/time, platform, sampling event and metadata."],["marine_sample","Sample ID, matrix, collection event, custody, preservation reference and destination."],["ocean_dataset","Sensor/platform, calibration reference, units, time range, processing version and QC status."]],"capabilities":["project.work","project.resources","project.evidence","project.reports"],"boundaries":["No vessel navigation, diving, hazardous fieldwork or marine safety instructions.","Permits, protected species handling and field methods remain with authorised institutions and qualified personnel."]},
  {"id":"neuroscience_research","profileId":"life_sciences_practice","name":"Neuroscience research programme coordination","focus":["study_protocol_and_ethics","participant_or_model_registry","neuroimaging_and_signal_dataset_tracking","instrument_and_acquisition_metadata","analysis_pipeline_provenance","reproducibility_and_peer_review"],"workflow":[["governance","Track approved protocols, ethics, consent, data access and responsible investigators."],["study_registry","Coordinate coded participant or model records, visit schedules and authorisation status."],["acquisition","Track imaging/electrophysiology acquisition sessions, instrument metadata and raw data references."],["analysis","Register pipeline versions, processing steps, statistical analysis provenance and limitations."],["quality_review","Coordinate data quality checks, reproducibility, peer review and issue resolution."],["outputs","Prepare evidence-linked research outputs for qualified scientific review."]],"artifacts":[["study_subject_record","Coded ID, consent/authority reference, study arm or model metadata and access class."],["acquisition_record","Instrument, protocol version, operator, acquisition metadata and raw data pointer."],["analysis_manifest","Dataset, pipeline/version, parameters, environment, outputs and reviewer."]],"capabilities":["project.work","project.evidence","project.decisions","project.reports"],"boundaries":["No neurological diagnosis, treatment recommendation or clinical interpretation.","Human-subject and sensitive neural data require approved consent, privacy and access controls."]},
  {"id":"pharmacology_research","profileId":"life_sciences_practice","name":"Pharmacology and drug-discovery research coordination","focus":["study_and_compound_registry","approved_protocol_and_ethics_tracking","assay_and_screening_run_tracking","compound_batch_and_reference_traceability","pharmacokinetic_dataset_provenance","quality_and_peer_review"],"workflow":[["study_governance","Register approved study scope, protocols, ethics and institutional approvals."],["compound_records","Track compound identifiers, source, batch, reference materials and custody metadata."],["assay_tracking","Coordinate approved assay requests, instrument runs, method versions and QC evidence."],["data_provenance","Register raw screening and pharmacology datasets, analysis versions and limitations."],["review","Track scientific review, deviations, reproducibility and publication readiness."],["reporting","Prepare factual evidence-linked research packs for qualified scientist review."]],"artifacts":[["compound_record","Compound ID, source, batch, certificate/reference and access restrictions."],["assay_run","Approved method/version, operator, instrument, run ID, QC and raw data reference."],["study_dataset","Dataset, provenance, units, processing version, limitations and reviewer."]],"capabilities":["project.work","project.evidence","project.decisions","project.reports"],"boundaries":["No drug synthesis, formulation, dosing, prescribing or therapeutic recommendations.","No clinical efficacy or safety conclusions; qualified scientists, investigators and regulators retain those decisions."]},
  {"id":"toxicology_research","profileId":"life_sciences_practice","name":"Toxicology and exposure research coordination","focus":["study_and_ethics_register","exposure_dataset_provenance","approved_test_method_tracking","sample_and_material_traceability","dose_response_data_versioning","uncertainty_and_review_records"],"workflow":[["study_setup","Track approved study objectives, protocols, ethics and institutional responsibilities."],["material_and_sample_registry","Register coded materials and samples, provenance, custody and access restrictions."],["method_tracking","Coordinate authorised test worklists, method versions, equipment and QC evidence."],["data_management","Preserve raw observations, units, exposure metadata, analysis versions and limitations."],["review","Coordinate uncertainty review, deviations, peer review and reporting approvals."],["reporting","Prepare traceable evidence packs for qualified toxicologist review."]],"artifacts":[["exposure_record","Study ID, exposure metadata source, units, time period and reviewer."],["test_run","Method/version, operator, equipment, sample reference, QC and raw data."],["toxicity_dataset","Dataset provenance, endpoints as supplied, analysis version, limitations and access class."]],"capabilities":["project.work","project.evidence","project.decisions","project.reports"],"boundaries":["No hazardous substance handling instructions, exposure-limit advice or independent risk determination.","No human or animal diagnosis, treatment or regulatory classification; qualified toxicologists and authorities retain professional decisions."]},
  {"id":"astronomy_astrophysics","profileId":"physical_chemical_sciences","name":"Astronomy and astrophysics research coordination","focus":["observatory_and_instrument_register","observation_proposal_and_time_allocation","telescope_or_mission_dataset_provenance","calibration_and_pipeline_versioning","simulation_and_compute_run_tracking","publication_and_data_release"],"workflow":[["programme_setup","Register research objectives, observatory/mission resources, proposal approvals and collaborators."],["observation_planning","Coordinate approved observation windows, instrument configurations and data access."],["data_ingestion","Track raw observation identifiers, calibration references, metadata and provenance."],["analysis_and_simulation","Register analysis pipelines, simulation versions, compute environments and output checksums."],["review","Coordinate reproducibility, peer review, collaboration and publication milestones."],["release","Prepare versioned data and research output packs for authorised release review."]],"artifacts":[["observation_record","Facility, instrument, observation ID, timestamp, configuration and raw data reference."],["analysis_pipeline","Repository/version, dependencies, parameters, environment and validation status."],["simulation_run","Model/version, input datasets, parameters, compute environment and output reference."]],"capabilities":["project.work","project.resources","project.evidence","project.reports"],"boundaries":["No autonomous scientific discovery claims or unsupported interpretation of astronomical observations.","Qualified researchers review calibration, uncertainty, model assumptions and publication conclusions."]},
  {"id":"geophysics","profileId":"geology_geoscience_practice","name":"Applied and exploration geophysics programmes","focus":["survey_design_and_permit_register","instrument_and_sensor_configuration","field_station_and_line_register","raw_geophysical_data_provenance","processing_version_and_qc","inversion_model_review","geological_interface_and_reporting"],"workflow":[["survey_scope","Register survey objectives, area, method references, constraints and approvals."],["field_plan","Coordinate approved survey lines/stations, crews, access and equipment allocation."],["acquisition","Track instrument IDs, configuration, calibration references, field logs and raw files."],["processing","Record software/version, processing sequence, parameters supplied by geophysicists and outputs."],["interpretation_review","Route inversion/model outputs, uncertainty and geological integration to qualified geophysicists."],["reporting","Prepare evidence-linked survey and interpretation packs for professional review."]],"artifacts":[["survey_station","Station/line ID, coordinates, instrument, configuration, operator and timestamp."],["geophysical_dataset","Method, raw data reference, metadata, processing version and QC status."],["interpretation_model","Model/version, inputs, assumptions, uncertainty, reviewer and disposition."]],"capabilities":["project.work","project.resources","project.evidence","project.decisions","project.reports"],"boundaries":["No autonomous geophysical interpretation, resource estimate or engineering/safety conclusion.","Qualified geophysicists approve acquisition methods, processing, inversion assumptions and interpretations."]},
  {"id":"soil_science","profileId":"agronomy_practice","name":"Soil science and soil-resource research","focus":["soil_profile_and_site_register","sampling_plan_and_custody","soil_classification_source_records","physical_chemical_biological_test_tracking","land_and_soil_dataset_provenance","erosion_and_degradation_observation","technical_review_and_reporting"],"workflow":[["study_scope","Register research objectives, study areas, land-use context and approvals."],["field_sampling","Coordinate approved sampling locations, depth intervals, field observations and custody."],["laboratory_tracking","Track laboratory submissions, methods, units, certificates and QA/QC."],["spatial_data","Register soil maps, remote-sensing layers, metadata and versioned GIS outputs."],["assessment_review","Assemble observations and test results for qualified soil scientist/agronomist review."],["reporting","Prepare traceable soil survey, monitoring and research report drafts."]],"artifacts":[["soil_sample","Sample ID, coordinates, depth, horizon, collector, date and custody."],["soil_test_result","Analyte/property, value, unit, method, lab certificate and reviewer."],["soil_spatial_layer","Source, scale/resolution, coordinate system, version and limitations."]],"capabilities":["project.work","project.evidence","project.reports"],"boundaries":["No autonomous land capability, contamination, fertiliser or remediation recommendation.","Qualified soil scientists and relevant specialists review sampling design, interpretation and land-management conclusions."]},
  {"id":"forestry_science","profileId":"environmental_science_practice","name":"Forestry science and forest-resource programme coordination","focus":["forest_compartment_and_plot_register","inventory_and_growth_measurement_records","remote_sensing_and_gis_provenance","biodiversity_and_habitat_monitoring","fire_and_disturbance_event_records","certification_and_permit_evidence","management_review_and_reporting"],"workflow":[["programme_scope","Register forest estate, compartments, objectives, tenure/permit references and stakeholders."],["inventory","Coordinate approved plot surveys, measurement schedules, crews and source records."],["monitoring","Track growth, health, biodiversity, disturbance and restoration observations."],["spatial_data","Maintain map layers, imagery sources, coordinate systems and processing versions."],["compliance_evidence","Track permits, certification evidence, corrective actions and review dates without interpreting legal effect."],["reporting","Prepare evidence-linked inventory and monitoring reports for qualified forester review."]],"artifacts":[["forest_plot","Plot ID, location, survey date, protocol reference, observer and measurements."],["disturbance_record","Event type, area, date, source evidence, response owner and review status."],["forest_dataset","Source, spatial/temporal coverage, method, processing version and limitations."]],"capabilities":["project.work","project.resources","project.evidence","project.reports"],"boundaries":["No autonomous harvesting, wildfire response, ecological impact or statutory compliance decision.","Qualified foresters, ecologists and competent authorities retain professional and regulatory decisions."]},
  {"id":"general_practice_operations","profileId":"medical_practice_administration","name":"General practice and primary-care administration","focus":["patient_registration_and_consent","appointment_and_roster_coordination","referral_and_results_tracking","preventive_care_recall_administration","claims_and_practice_finance","records_access_and_retention"],"workflow":[["intake","Track registration, identity checks, consent status and administrative requests."],["appointments","Coordinate appointment types, clinician availability, rooms and approved reminders."],["referrals","Track referral dispatch, receipt, appointment status and return correspondence."],["recalls","Maintain clinician-approved recall lists and patient communication approvals."],["claims","Prepare administrative claim packs and reconcile against trusted payment evidence."],["records","Track document versions, authorised clinical review and retention actions."]],"artifacts":[["patient_admin_record","Patient reference, identity-check status, consent status and access class."],["referral_tracker","Referrer, destination, dispatch evidence, receipt and follow-up status."],["recall_record","Clinician-approved recall reason reference, due date, communication approval and outcome status."]],"capabilities":["project.work","project.evidence","project.resources","business.records"],"boundaries":["No triage, diagnosis, treatment, prevention or clinical prioritisation recommendations.","Only clinicians determine recall criteria, urgency, clinical content and patient-care decisions.","Administrative staff access only the minimum patient information needed for their assigned task."]},
  {"id":"specialist_medical_practice_operations","profileId":"medical_practice_administration","name":"Specialist medical practice operations","focus":["specialist_referral_intake","multidisciplinary_appointment_coordination","procedure_and_investigation_booking_admin","clinical_document_review","insurer_authorisation_tracking","practice_capacity_and_reporting"],"workflow":[["referral_intake","Track referral source, receipt, completeness and specialist review status."],["booking","Coordinate approved consultations, investigations and procedure bookings."],["authorisations","Track insurer or funder authorisation requests, decisions and expiry evidence."],["documents","Prepare administrative document shells and route clinical content for specialist review."],["followup","Track clinician-instructed follow-up tasks and correspondence receipt."],["operations","Report capacity, waiting-list administration and outstanding non-clinical blockers."]],"artifacts":[["specialist_referral","Referrer, reason as supplied, received date, completeness and clinician review status."],["authorisation_record","Payer, requested service reference, decision evidence, validity and outstanding actions."],["clinical_document_release","Document version, author, qualified reviewer, approval and release evidence."]],"capabilities":["project.work","project.evidence","project.resources","project.reports"],"boundaries":["No clinical prioritisation, diagnosis, treatment recommendation or interpretation of investigations.","Only the responsible specialist determines urgency, suitability, clinical content and sign-off.","Sensitive clinical records remain restricted to authorised care professionals."]},
  {"id":"surgical_practice_administration","profileId":"medical_practice_administration","name":"Surgical practice and theatre administration","focus":["procedure_booking_coordination","preoperative_checklist_status_tracking","theatre_and_team_rosters","consent_document_status","postoperative_followup_admin","equipment_and_supplier_coordination"],"workflow":[["case_admin","Track surgeon-approved procedure requests and administrative completeness."],["theatre_schedule","Coordinate theatre slots, staff availability, rooms and equipment booking."],["preprocedure","Track completion status of institution-approved administrative checklists without clinical interpretation."],["consent_documents","Track consent document presence and route questions or gaps to responsible clinicians."],["followup","Coordinate clinician-directed follow-up appointments and document requests."],["audit","Maintain procedure schedule changes, approvals and traceable administrative records."]],"artifacts":[["procedure_booking","Procedure reference, booking request, theatre slot, responsible clinician and status."],["checklist_status","Checklist version, completed item status, responsible role and escalation record."],["theatre_change_record","Original schedule, change reason, approver and affected resources."]],"capabilities":["project.work","project.resources","project.evidence","project.decisions"],"boundaries":["No surgical advice, patient suitability assessment, anaesthesia decision, perioperative instruction or clinical checklist interpretation.","Clinical consent, readiness, procedure decisions and patient care remain with the responsible clinical team.","Never treat an administrative checklist as proof of clinical clearance."]},
  {"id":"radiology_imaging_operations","profileId":"medical_practice_administration","name":"Radiology and medical imaging operations","focus":["imaging_request_and_authorisation_tracking","modality_and_room_scheduling","patient_preparation_instruction_approval","image_study_and_report_status","referrer_communication","equipment_quality_and_service_records"],"workflow":[["request_intake","Track imaging request receipt, required administrative fields and clinician review status."],["authorisation","Coordinate payer authorisation and referral documentation."],["scheduling","Coordinate modality, room, staff and appointment capacity."],["study_tracking","Track study identifiers, acquisition completion status and image archive references."],["report_workflow","Route reports to authorised radiologists for interpretation, approval and release."],["equipment","Track equipment service events, quality-control evidence and vendor follow-ups."]],"artifacts":[["imaging_request","Request reference, modality as ordered, referrer, authorisation and scheduling status."],["study_record","Study ID, modality, acquisition status, archive reference and access class."],["report_release_record","Report version, radiologist reviewer, approval and recipient delivery evidence."]],"capabilities":["project.work","project.resources","project.evidence","project.reports"],"boundaries":["No image interpretation, diagnosis, clinical urgency determination or imaging protocol recommendation.","Only authorised radiologists and clinicians interpret images, approve reports and determine clinical pathways.","Patient images and reports are highly restricted health information; administrative access must be minimal."]},
  {"id":"psychiatry_clinical_practice","profileId":"psychiatry_practice_operations","name":"Psychiatry practice administration and care coordination","focus":["confidential_intake_and_consent","psychiatrist_appointment_coordination","referral_and_care_team_handoffs","clinical_document_review_and_release","authorised_followup_tracking","practice_claims_and_reporting"],"workflow":[["intake","Track patient registration, consent status and administrative intake completeness."],["appointments","Coordinate psychiatrist appointments, approved reminders and rescheduling."],["referrals","Track referrals, care-team correspondence and receipt acknowledgements."],["documentation","Route clinician-authored notes and reports for review and authorised release."],["followup","Track only clinician-directed follow-up tasks and approved patient communications."],["practice_admin","Coordinate rosters, claims, invoices and non-clinical service reporting."]],"artifacts":[["psychiatry_intake","Patient reference, consent status, referral source and access restrictions."],["care_handoff","Sending/receiving authorised roles, document reference, consent basis and receipt."],["clinical_release","Document version, author, psychiatrist approval and release evidence."]],"capabilities":["project.work","project.evidence","project.resources","business.records"],"boundaries":["No mental-health triage, suicide-risk assessment, diagnosis, psychotherapy, prescribing, medication advice or crisis counselling.","Any urgent clinical concern must be escalated to the practice's approved clinical emergency pathway; mrAI does not assess risk.","Clinical records and psychiatric information are not available to administrative delegates by default."]},
  {"id":"clinical_psychology_practice","profileId":"psychology_counselling_practice","name":"Clinical psychology practice administration","focus":["confidential_client_intake","consent_and_confidentiality_tracking","appointment_and_session_coordination","assessment_session_admin","clinical_report_review","referral_and_supervision_tracking"],"workflow":[["intake","Track enquiry, client identity reference, consent status and practitioner assignment."],["appointments","Coordinate sessions, room availability and approved reminders."],["assessment_admin","Track practitioner-selected assessment session logistics and completion status only."],["reports","Route practitioner-authored reports for review and approved release."],["referrals","Track referral correspondence, receipt and client-authorised information sharing."],["supervision","Coordinate supervision sessions and restricted record access."]],"artifacts":[["client_intake","Client reference, consent record, practitioner assignment and access class."],["assessment_admin_record","Practitioner-selected instrument reference, session logistics and completion status; no scores or interpretation."],["report_approval","Report version, author, qualified reviewer, release approval and recipient."]],"capabilities":["project.work","project.evidence","project.resources","business.records"],"boundaries":["No psychological assessment, diagnosis, counselling, treatment recommendation, scoring or interpretation.","Only appropriately qualified psychologists select and administer instruments, interpret results and approve reports.","Therapy notes, assessment materials and client identity remain highly restricted; administrative delegates do not receive default access."]},
  {"id":"physiotherapy_practice_operations","profileId":"medical_practice_administration","name":"Physiotherapy and rehabilitation practice administration","focus":["referral_and_patient_intake","therapist_roster_and_appointment_coordination","authorised_plan_session_tracking","equipment_and_room_scheduling","progress_document_review","claims_and_discharge_admin"],"workflow":[["intake","Track referral, registration, consent and administrative intake status."],["scheduling","Coordinate therapist availability, treatment-room capacity and appointments."],["session_admin","Track attendance and clinician-directed session plans without generating treatment content."],["equipment","Coordinate room and equipment availability, maintenance requests and stock."],["documentation","Route clinician-authored progress and discharge documents for review."],["claims","Prepare administrative claim packs and track payer responses."]],"artifacts":[["rehab_referral","Referrer, patient reference, received date and clinician review status."],["session_attendance","Appointment, assigned therapist, attendance and administrative status."],["discharge_document","Clinician-authored document version, reviewer, approval and release status."]],"capabilities":["project.work","project.resources","project.evidence","business.records"],"boundaries":["No diagnosis, exercise prescription, rehabilitation plan, treatment advice or assessment of patient progress.","Only registered and appropriately qualified clinicians make care decisions and approve clinical documentation.","Patient health information is restricted to the assigned care team."]},
  {"id":"discrete_manufacturing","profileId":"manufacturing_operations","name":"Discrete manufacturing and assembly operations","focus":["engineering_change_and_bom_revision","production_routing_and_work_orders","component_lot_traceability","workstation_and_shift_capacity","in_process_quality_check_tracking","finished_goods_release_and_dispatch"],"workflow":[["product_control","Track product revisions, approved BOMs, routings and engineering change approvals."],["planning","Coordinate demand, capacity, materials availability and work-order scheduling."],["execution_tracking","Track work-centre progress, labour/shift records, holds and exceptions."],["quality","Record in-process inspection outcomes and route nonconformances to quality authority."],["genealogy","Maintain component lot, serial number, rework and finished-product traceability."],["dispatch","Prepare packing, shipping and customer documentation after authorised release."]],"artifacts":[["bom_revision","Product ID, revision, component list reference, effective date and approver."],["work_order","Order ID, product revision, quantity, routing, schedule and status."],["serial_genealogy","Finished serial, component lots, process steps, rework history and release reference."]],"capabilities":["project.work","project.dependencies","project.resources","project.evidence","project.reports"],"boundaries":["No autonomous machine control, process parameter changes, engineering design approval or product release.","Engineering, production and quality authorities approve revisions, deviations, rework and conformity decisions.","Traceability records must preserve immutable revision and lot/serial relationships."]},
  {"id":"process_manufacturing","profileId":"manufacturing_operations","name":"Process manufacturing and continuous production","focus":["formula_and_recipe_revision_control","batch_and_campaign_scheduling","tank_line_and_asset_availability","raw_material_lot_traceability","process_deviation_and_hold_tracking","batch_review_and_release_workflow"],"workflow":[["master_data","Track approved formulas, recipes, specifications and controlled revisions."],["campaign_planning","Coordinate batch sequence, line capacity, changeovers and material availability."],["batch_records","Track batch identifiers, ingredient lots, equipment references and operator records."],["deviations","Record process deviations and route investigation and disposition to authorised personnel."],["quality_review","Assemble batch evidence, QC results and review status for quality authority."],["release","Track authorised batch disposition and dispatch readiness."]],"artifacts":[["recipe_revision","Controlled document reference, revision, effective date and approval record."],["batch_record","Batch ID, material lots, equipment, operator, event log and linked evidence."],["deviation_record","Deviation, affected batch, containment status, investigation owner and approved disposition."]],"capabilities":["project.work","project.resources","project.evidence","project.decisions"],"boundaries":["No formulation, recipe, operating parameter, chemical process or process-safety instructions.","Only authorised process engineers, production and quality personnel approve process changes, deviations and batch release.","Do not infer batch acceptability or release from incomplete quality records."]},
  {"id":"food_manufacturing","profileId":"manufacturing_operations","name":"Food and beverage manufacturing operations","focus":["ingredient_supplier_and_lot_register","production_and_allergen_changeover_records","hygiene_and_environmental_monitoring_logs","batch_and_expiry_traceability","quality_hold_and_recall_coordination","packaging_and_label_revision_control"],"workflow":[["supplier_intake","Track approved supplier references, ingredient lots, certificates and incoming inspection status."],["production_plan","Coordinate production orders, line capacity and approved changeover schedules."],["batch_traceability","Record ingredient lots, packaging lots, production run and finished batch genealogy."],["quality_events","Track inspection records, holds, deviations and corrective actions for authorised review."],["label_control","Track approved label artwork/specification versions and change approvals."],["recall_readiness","Prepare traceability evidence packs and coordinate authorised recall communications."]],"artifacts":[["ingredient_lot","Supplier, ingredient, lot, certificate reference, receipt and status."],["production_batch","Batch ID, recipe revision reference, ingredient lots, packaging lots and shift."],["quality_hold","Affected batch, reason as recorded, hold authority, investigation and disposition evidence."]],"capabilities":["project.work","project.resources","project.evidence","project.reports"],"boundaries":["No food safety certification, hazard analysis conclusions, allergen risk decisions or release approval.","Qualified food safety and quality personnel approve controls, deviations, product disposition and recall decisions.","Allergen and traceability information must be versioned and available only to authorised roles."]},
  {"id":"pharmaceutical_manufacturing","profileId":"manufacturing_operations","name":"Pharmaceutical manufacturing operations administration","focus":["controlled_document_and_batch_record_versions","material_and_supplier_qualification_tracking","equipment_calibration_and_maintenance_evidence","deviation_and_change_control_register","environmental_monitoring_record_tracking","quality_review_and_authorised_batch_release"],"workflow":[["document_control","Track approved procedures, master batch records, revisions and training acknowledgements."],["materials","Track supplier, material lot, certificate and authorised status references."],["production_admin","Coordinate approved batch schedules, equipment availability and operator assignment."],["quality_events","Record deviations, investigations, CAPA and change-control review status."],["environmental_records","Track monitoring records, excursions and escalation to quality authority."],["batch_review","Assemble traceability and review packs for authorised quality release personnel."]],"artifacts":[["master_batch_record","Product, version, effective date, approval and training reference."],["material_status_record","Material lot, supplier, certificate, quality status and release authority reference."],["batch_review_pack","Batch record, deviations, test evidence, reviewers and authorised release decision."]],"capabilities":["project.work","project.resources","project.evidence","project.decisions"],"boundaries":["No medicine formulation, synthesis, aseptic processing instructions, process parameter advice or GMP compliance certification.","Only authorised quality and regulatory professionals approve deviations, investigations, product disposition and batch release.","No clinical, dosing, prescribing or therapeutic advice; protect confidential product and patient-linked data."]},
  {"id":"manufacturing_quality_management","profileId":"manufacturing_operations","name":"Manufacturing quality management systems","focus":["inspection_plan_and_sampling_register","nonconformance_and_capa_lifecycle","supplier_quality_and_incoming_inspection","calibration_and_measurement_traceability","audit_and_document_control","product_release_authority_workflow"],"workflow":[["quality_planning","Track approved quality plans, inspection points, acceptance references and accountable owners."],["inspection","Coordinate inspection worklists and capture results exactly as supplied by authorised inspectors."],["nonconformance","Register nonconformances, containment actions, investigation owners and approved dispositions."],["capa","Track corrective/preventive actions, evidence, effectiveness review and closure approval."],["audit","Coordinate internal/supplier audits, findings, document versions and due actions."],["release_review","Assemble quality records for authorised product release decisions."]],"artifacts":[["inspection_record","Part/batch, inspection reference, recorded result, instrument and inspector."],["nonconformance_record","Issue, affected lot, containment, owner, investigation and disposition."],["capa_record","Root-cause work item, corrective action, evidence, effectiveness review and approver."]],"capabilities":["project.work","project.evidence","project.decisions","project.reports"],"boundaries":["No independent interpretation of acceptance criteria, certification, audit opinion or product release.","Qualified quality personnel approve sampling plans, nonconformance disposition, CAPA effectiveness and release.","Preserve original inspection values, units, methods, equipment identity and reviewer provenance."]},
  {"id":"manufacturing_maintenance_reliability","profileId":"manufacturing_operations","name":"Manufacturing maintenance and reliability coordination","focus":["asset_criticality_register","preventive_maintenance_schedule","breakdown_and_downtime_records","spare_parts_and_supplier_tracking","maintenance_work_order_control","reliability_review_and_action_tracking"],"workflow":[["asset_register","Maintain equipment identity, location, manuals, service history and owner."],["maintenance_plan","Coordinate approved preventive maintenance schedules and resource availability."],["work_orders","Track breakdown reports, work requests, permits as supplied and assigned technicians."],["spares","Track critical spares, stock levels, supplier lead times and purchase approvals."],["downtime","Record downtime events, production impact as supplied and restoration status."],["review","Coordinate reliability meetings, recurring issue records and approved improvement actions."]],"artifacts":[["asset_record","Asset ID, manufacturer, model, location, criticality as assigned and maintenance history."],["maintenance_work_order","Asset, reported issue, assigned technician, approved scope and completion evidence."],["downtime_event","Start/end as recorded, affected asset, production impact source and review status."]],"capabilities":["project.work","project.resources","project.evidence","project.reports"],"boundaries":["No machine repair instructions, electrical isolation instructions, safety permit approval or safety-critical operating decisions.","Only competent authorised maintenance and safety personnel approve work scope, isolation, return-to-service and statutory inspections.","Equipment condition and production readiness must not be inferred from administrative completion alone."]},
].map((pack) => freeze(pack));

const normalizedPacks = packs.map((pack) => freeze({ ...pack, tools: pack.tools || [] }));
const PACK_BY_ID = new Map(normalizedPacks.map((pack) => [pack.id, pack]));
const PACKS_BY_PROFILE = new Map();
for (const pack of normalizedPacks) {
  const current = PACKS_BY_PROFILE.get(pack.profileId) || [];
  current.push(pack);
  PACKS_BY_PROFILE.set(pack.profileId, current);
}
for (const [key, value] of PACKS_BY_PROFILE) PACKS_BY_PROFILE.set(key, Object.freeze([...value]));

export const PROFESSIONAL_DEPTH_PACKS = Object.freeze(normalizedPacks);

export const PROFESSIONAL_EXPERIENCE_LEVELS = Object.freeze([
  'LEARNER', 'JUNIOR', 'PRACTITIONER', 'SENIOR', 'LEAD', 'EXECUTIVE'
]);
export const PROJECT_COMPLEXITY_LEVELS = Object.freeze(['SMALL', 'MODERATE', 'COMPLEX', 'PROGRAMME']);
export const PROFESSIONAL_TEAM_MODELS = Object.freeze([
  'SOLO', 'SMALL_TEAM', 'MULTIDISCIPLINARY_TEAM', 'DEPARTMENT', 'MULTI_ORGANISATION'
]);
export const PROFESSIONAL_PROJECT_PHASES = Object.freeze([
  'DISCOVERY', 'PLANNING', 'EXECUTION', 'REVIEW', 'CLOSING'
]);

const boundedStringArray = (value, maximumItems, maximumLength) =>
  Array.isArray(value) && value.length <= maximumItems &&
  value.every((item) => typeof item === 'string' && item.trim().length > 0 && item.length <= maximumLength);

function validateProjectContext(context) {
  if (context === null || context === undefined) context = {};
  if (!context || typeof context !== 'object' || Array.isArray(context)) return null;
  const allowed = new Set(['objectives','deliverables','standards','constraints','phase','teamModel','jurisdiction','disciplines']);
  if (Object.keys(context).some((key) => !allowed.has(key))) return null;
  if (context.objectives !== undefined && !boundedStringArray(context.objectives, 10, 300)) return null;
  if (context.standards !== undefined && !boundedStringArray(context.standards, 20, 160)) return null;
  if (context.constraints !== undefined && !boundedStringArray(context.constraints, 20, 300)) return null;
  if (context.disciplines !== undefined && !boundedStringArray(context.disciplines, 20, 120)) return null;
  if (context.phase !== undefined && !PROFESSIONAL_PROJECT_PHASES.includes(context.phase)) return null;
  if (context.teamModel !== undefined && !PROFESSIONAL_TEAM_MODELS.includes(context.teamModel)) return null;
  if (context.jurisdiction !== undefined &&
      (typeof context.jurisdiction !== 'string' || !context.jurisdiction.trim() || context.jurisdiction.length > 100)) return null;
  let deliverables = [];
  if (context.deliverables !== undefined) {
    if (!Array.isArray(context.deliverables) || context.deliverables.length > 30) return null;
    for (const item of context.deliverables) {
      if (!item || typeof item !== 'object' || Array.isArray(item) ||
          Object.keys(item).some((key) => !['id','description','acceptanceCriteria','ownerRole'].includes(key)) ||
          typeof item.id !== 'string' || !item.id.trim() || item.id.length > 100 ||
          typeof item.description !== 'string' || !item.description.trim() || item.description.length > 300 ||
          (item.ownerRole !== undefined && (typeof item.ownerRole !== 'string' || !item.ownerRole.trim() || item.ownerRole.length > 100)) ||
          (item.acceptanceCriteria !== undefined && !boundedStringArray(item.acceptanceCriteria, 20, 300))) return null;
      deliverables.push({
        id: item.id.trim(),
        description: item.description.trim(),
        acceptanceCriteria: (item.acceptanceCriteria || []).map((value) => value.trim()),
        ownerRole: item.ownerRole?.trim() || null
      });
    }
  }
  return {
    objectives: (context.objectives || []).map((value) => value.trim()),
    deliverables,
    standards: (context.standards || []).map((value) => value.trim()),
    constraints: (context.constraints || []).map((value) => value.trim()),
    phase: context.phase || null,
    teamModel: context.teamModel || null,
    jurisdiction: context.jurisdiction?.trim() || null,
    disciplines: (context.disciplines || []).map((value) => value.trim())
  };
}

export function listProfessionalDepthPacks(profileId) {
  const profile = getProfessionalOperatingProfile(profileId);
  if (!profile) return { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' };
  return {
    ok: true,
    profileId,
    packs: (PACKS_BY_PROFILE.get(profileId) || []).map((pack) => ({
      id: pack.id, name: pack.name, focus: [...pack.focus]
    }))
  };
}

/**
 * Create a context-sensitive, non-executing work blueprint from canonical IDs.
 * Specialisation is optional; absent or unsupported depth is explicitly reported.
 */
export function buildAdaptiveProfessionalBlueprint({
  profileId, specialisationId = null, experienceLevel = 'PRACTITIONER',
  complexity = 'MODERATE', practiceModel = null, projectContext = null, context = {}
} = {}) {
  const profile = getProfessionalOperatingProfile(profileId);
  if (!profile) return { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' };
  if (!PROFESSIONAL_EXPERIENCE_LEVELS.includes(experienceLevel)) return { ok: false, code: 'INVALID_EXPERIENCE_LEVEL' };
  if (!PROJECT_COMPLEXITY_LEVELS.includes(complexity)) return { ok: false, code: 'INVALID_PROJECT_COMPLEXITY' };
  if (practiceModel !== null && !profile.practiceModels.includes(practiceModel)) return { ok: false, code: 'UNSUPPORTED_PRACTICE_MODEL' };
  if (projectContext !== null && (typeof projectContext !== 'string' || !projectContext.trim() || projectContext.length > 500)) {
    return { ok: false, code: 'INVALID_PROJECT_CONTEXT' };
  }
  const validatedContext = validateProjectContext(context);
  if (!validatedContext) return { ok: false, code: 'INVALID_STRUCTURED_PROJECT_CONTEXT' };
  let pack = null;
  if (specialisationId !== null) {
    if (typeof specialisationId !== 'string' || !PACK_BY_ID.has(specialisationId)) {
      return { ok: false, code: 'UNKNOWN_SPECIALISATION' };
    }
    pack = PACK_BY_ID.get(specialisationId);
    if (pack.profileId !== profileId) return { ok: false, code: 'SPECIALISATION_PROFILE_MISMATCH' };
  }
  const base = {
    ok: true, mode: 'PROPOSAL_ONLY', profileId, profession: profile.profession,
    practiceModel, specialisationId: pack?.id || null, specialisation: pack?.name || null,
    experienceLevel, complexity, projectContext: projectContext?.trim() || null,
    context: validatedContext,
    setupAreas: [...profile.setupAreas],
    workstreams: profile.workstreams.map((item) => ({ id: item.id, name: item.name, records: [...item.records], actions: [...item.actions] })),
    dataClasses: profile.dataClasses.map((item) => ({ ...item })),
    professionalBoundaries: [...profile.professionalBoundaries],
    specialistDepthAvailable: Boolean(pack),
    specialistFocus: pack ? [...pack.focus] : [],
    specialistWorkflow: pack ? pack.workflow.map(([id, purpose]) => ({ id, purpose })) : [],
    specialistArtifacts: pack ? pack.artifacts.map(([id, purpose]) => ({ id, purpose })) : [],
    requiredCapabilityDomains: pack ? [...pack.capabilities] : [],
    optionalToolRecommendations: pack ? [...pack.tools] : [],
    contextAdaptation: {
      controls: [
        ...(validatedContext.objectives.length ? ['outcome_and_success_criteria_traceability'] : []),
        ...(validatedContext.deliverables.length ? ['deliverable_owners_and_acceptance_criteria'] : []),
        ...(validatedContext.standards.length ? ['standards_reference_and_evidence_register'] : []),
        ...(validatedContext.constraints.length ? ['constraints_and_assumptions_review'] : []),
        ...(validatedContext.teamModel === 'MULTIDISCIPLINARY_TEAM' || validatedContext.teamModel === 'MULTI_ORGANISATION'
          ? ['discipline_interface_register','responsibility_and_handoff_matrix','cross_team_decision_log'] : []),
        ...(validatedContext.teamModel === 'DEPARTMENT' || validatedContext.teamModel === 'MULTI_ORGANISATION'
          ? ['delegated_authority_matrix','departmental_reporting_and_escalation'] : []),
        ...(validatedContext.phase === 'DISCOVERY' ? ['stakeholder_and_requirement_discovery'] : []),
        ...(validatedContext.phase === 'PLANNING' ? ['baseline_preparation_and_plan_approval'] : []),
        ...(validatedContext.phase === 'EXECUTION' ? ['progress_and_change_control','issue_escalation'] : []),
        ...(validatedContext.phase === 'REVIEW' ? ['review_evidence_and_decision_register'] : []),
        ...(validatedContext.phase === 'CLOSING' ? ['acceptance_handover_and_retention'] : [])
      ],
      standardsAreUserSuppliedReferencesOnly: true,
      jurisdictionalRulesAutomaticallyApplied: false
    },
    adaptation: {
      learnerOrJuniorReview: ['LEARNER','JUNIOR'].includes(experienceLevel),
      seniorDelegationAndOversight: ['SENIOR','LEAD','EXECUTIVE'].includes(experienceLevel),
      complexityControls: complexity === 'COMPLEX' || complexity === 'PROGRAMME'
        ? ['formal_work_breakdown','dependency_and_interface_register','baseline_and_change_control','risk_and_assumption_reviews','stage_gate_approvals','integrated_reporting']
        : complexity === 'MODERATE'
          ? ['work_breakdown','dependencies','risk_and_assumption_reviews','milestone_reporting']
          : ['essential_tasks','owners_and_due_dates','key_evidence','simple_status_reporting']
    },
    requiresOwnerReview: true,
    externalActionsPerformed: false,
    status: pack ? 'SPECIALIST_DEPTH_CONFIGURED' : 'GENERAL_PROFILE_ONLY',
    limitations: pack ? [] : ['No configured specialist pack was selected; use the profession profile only and do not invent specialist methods.']
  };
  if (pack) base.professionalBoundaries.push(...pack.boundaries);
  return base;
}
