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
