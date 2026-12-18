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
].map((pack) => freeze(pack)));

const PACK_BY_ID = new Map(packs.map((pack) => [pack.id, pack]));
const PACKS_BY_PROFILE = new Map();
for (const pack of packs) {
  const current = PACKS_BY_PROFILE.get(pack.profileId) || [];
  current.push(pack);
  PACKS_BY_PROFILE.set(pack.profileId, current);
}
for (const [key, value] of PACKS_BY_PROFILE) PACKS_BY_PROFILE.set(key, Object.freeze([...value]));

export const PROFESSIONAL_DEPTH_PACKS = Object.freeze(packs);

export const PROFESSIONAL_EXPERIENCE_LEVELS = Object.freeze([
  'LEARNER', 'JUNIOR', 'PRACTITIONER', 'SENIOR', 'LEAD', 'EXECUTIVE'
]);
export const PROJECT_COMPLEXITY_LEVELS = Object.freeze(['SMALL', 'MODERATE', 'COMPLEX', 'PROGRAMME']);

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
  complexity = 'MODERATE', practiceModel = null, projectContext = null
} = {}) {
  const profile = getProfessionalOperatingProfile(profileId);
  if (!profile) return { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' };
  if (!PROFESSIONAL_EXPERIENCE_LEVELS.includes(experienceLevel)) return { ok: false, code: 'INVALID_EXPERIENCE_LEVEL' };
  if (!PROJECT_COMPLEXITY_LEVELS.includes(complexity)) return { ok: false, code: 'INVALID_PROJECT_COMPLEXITY' };
  if (practiceModel !== null && !profile.practiceModels.includes(practiceModel)) return { ok: false, code: 'UNSUPPORTED_PRACTICE_MODEL' };
  if (projectContext !== null && (typeof projectContext !== 'string' || !projectContext.trim() || projectContext.length > 500)) {
    return { ok: false, code: 'INVALID_PROJECT_CONTEXT' };
  }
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
