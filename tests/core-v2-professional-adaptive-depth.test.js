import test from 'node:test';
import { getProfessionalOperatingProfile } from '../src/core/planning/professionalOperatingProfiles.js';
import assert from 'node:assert/strict';
import {
  PROFESSIONAL_DEPTH_PACKS,
  PROFESSIONAL_EXPERIENCE_LEVELS,
  listProfessionalDepthPacks,
  buildAdaptiveProfessionalBlueprint
} from '../src/core/planning/professionalAdaptiveDepth.js';

test('specialist depth packs are unique, immutable and attached to known profession profiles', async () => {
  assert.ok(PROFESSIONAL_DEPTH_PACKS.length >= 30);
  assert.equal(new Set(PROFESSIONAL_DEPTH_PACKS.map((pack) => pack.id)).size, PROFESSIONAL_DEPTH_PACKS.length);
  for (const pack of PROFESSIONAL_DEPTH_PACKS) {
    assert.ok(getProfessionalOperatingProfile(pack.profileId), pack.id);
    assert.ok(pack.focus.length >= 5, pack.id);
    assert.ok(pack.workflow.length >= 4, pack.id);
    assert.ok(pack.artifacts.length >= 3, pack.id);
    assert.ok(pack.capabilities.length > 0, pack.id);
    assert.ok(pack.boundaries.length > 0, pack.id);
    assert.ok(Object.isFrozen(pack.workflow), pack.id);
  }
});

test('geologist can select mineral exploration depth with real specialist workflows and records', () => {
  const result = buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice',
    specialisationId: 'mineral_exploration',
    experienceLevel: 'SENIOR',
    complexity: 'PROGRAMME',
    projectContext: 'Greenfields copper exploration across multiple licence areas'
  });
  assert.equal(result.ok, true);
  assert.equal(result.status, 'SPECIALIST_DEPTH_CONFIGURED');
  assert.ok(result.specialistWorkflow.some((item) => item.id === 'laboratory_tracking'));
  assert.ok(result.specialistArtifacts.some((item) => item.id === 'sample_register'));
  assert.ok(result.requiredCapabilityDomains.includes('project.evidence'));
  assert.ok(result.optionalToolRecommendations.includes('qgis'));
  assert.equal(result.adaptation.seniorDelegationAndOversight, true);
  assert.ok(result.adaptation.complexityControls.includes('baseline_and_change_control'));
  assert.equal(result.externalActionsPerformed, false);
});

test('geology supports multiple distinct specialisations, not one generic geologist template', () => {
  const exploration = buildAdaptiveProfessionalBlueprint({ profileId: 'geology_geoscience_practice', specialisationId: 'mineral_exploration' });
  const hydro = buildAdaptiveProfessionalBlueprint({ profileId: 'geology_geoscience_practice', specialisationId: 'hydrogeology' });
  const engineering = buildAdaptiveProfessionalBlueprint({ profileId: 'geology_geoscience_practice', specialisationId: 'engineering_geology' });
  assert.notDeepEqual(exploration.specialistWorkflow, hydro.specialistWorkflow);
  assert.notDeepEqual(hydro.specialistArtifacts, engineering.specialistArtifacts);
});

test('specialist adaptation changes review scaffolding by experience and project complexity', () => {
  const junior = buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice', specialisationId: 'mineral_exploration',
    experienceLevel: 'JUNIOR', complexity: 'SMALL'
  });
  const lead = buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice', specialisationId: 'mineral_exploration',
    experienceLevel: 'LEAD', complexity: 'COMPLEX'
  });
  assert.equal(junior.adaptation.learnerOrJuniorReview, true);
  assert.equal(lead.adaptation.seniorDelegationAndOversight, true);
  assert.ok(lead.adaptation.complexityControls.length > junior.adaptation.complexityControls.length);
});

test('research, accounting, engineering and software profiles receive distinct specialist depth', () => {
  const cases = [
    ['academic_research_practice', 'academic_research', 'RESEARCH_GROUP'],
    ['accounting_practice', 'accounting_bookkeeping', 'BOOKKEEPER_OR_ACCOUNTANT'],
    ['civil_engineering_practice', 'civil_structural_engineering', null],
    ['it_services_operations', 'software_product_delivery', 'MANAGED_SERVICE_PROVIDER']
  ];
  for (const [profileId, specialisationId, practiceModel] of cases) {
    const result = buildAdaptiveProfessionalBlueprint({ profileId, specialisationId, practiceModel });
    assert.equal(result.ok, true, specialisationId);
    assert.equal(result.status, 'SPECIALIST_DEPTH_CONFIGURED', specialisationId);
    assert.ok(result.specialistWorkflow.length >= 4, specialisationId);
    assert.equal(result.externalActionsPerformed, false);
  }
});

test('specialisation selection fails closed on unknown IDs and profile mismatch', () => {
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice', specialisationId: 'made_up'
  }), { ok: false, code: 'UNKNOWN_SPECIALISATION' });
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'accounting_practice', specialisationId: 'mineral_exploration'
  }), { ok: false, code: 'SPECIALISATION_PROFILE_MISMATCH' });
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice', experienceLevel: 'EXPERT'
  }), { ok: false, code: 'INVALID_EXPERIENCE_LEVEL' });
});

test('unsupported specialisation is never silently fabricated from the general profile', () => {
  const result = buildAdaptiveProfessionalBlueprint({ profileId: 'geology_geoscience_practice' });
  assert.equal(result.ok, true);
  assert.equal(result.status, 'GENERAL_PROFILE_ONLY');
  assert.equal(result.specialistDepthAvailable, false);
  assert.equal(result.specialistWorkflow.length, 0);
  assert.ok(result.limitations.length > 0);
});

test('specialisation catalogue can be browsed by profession profile', () => {
  const result = listProfessionalDepthPacks('geology_geoscience_practice');
  assert.equal(result.ok, true);
  assert.ok(result.packs.some((pack) => pack.id === 'mineral_exploration'));
  assert.ok(result.packs.some((pack) => pack.id === 'hydrogeology'));
  assert.deepEqual(listProfessionalDepthPacks('unknown'), { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' });
});

test('invalid project context and complexity fail closed', () => {
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice', complexity: 'UNBOUNDED'
  }), { ok: false, code: 'INVALID_PROJECT_COMPLEXITY' });
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice', projectContext: 'x'.repeat(501)
  }), { ok: false, code: 'INVALID_PROJECT_CONTEXT' });
  assert.ok(PROFESSIONAL_EXPERIENCE_LEVELS.includes('PRACTITIONER'));
});


test('every configured specialist pack is profile-linked and produces a non-executing tailored blueprint', async () => {
  for (const pack of PROFESSIONAL_DEPTH_PACKS) {
    const profile = getProfessionalOperatingProfile(pack.profileId);
    assert.ok(profile, pack.id);
    const result = buildAdaptiveProfessionalBlueprint({
      profileId: pack.profileId,
      specialisationId: pack.id,
      experienceLevel: 'PRACTITIONER',
      complexity: 'COMPLEX'
    });
    assert.equal(result.ok, true, pack.id);
    assert.equal(result.status, 'SPECIALIST_DEPTH_CONFIGURED', pack.id);
    assert.ok(result.specialistWorkflow.length >= 4, pack.id);
    assert.ok(result.specialistArtifacts.length >= 3, pack.id);
    assert.equal(result.externalActionsPerformed, false, pack.id);
    assert.equal(result.requiresOwnerReview, true, pack.id);
  }
});


test('all current profession operating profiles have at least one specialist depth pack', async () => {
  const { PROFESSIONAL_OPERATING_PROFILES } = await import('../src/core/planning/professionalOperatingProfiles.js');
  const covered = new Set(PROFESSIONAL_DEPTH_PACKS.map((pack) => pack.profileId));
  const missing = PROFESSIONAL_OPERATING_PROFILES.map((profile) => profile.id).filter((id) => !covered.has(id));
  assert.deepEqual(missing, []);
});


test('professional blueprint adapts to objectives, deliverables, standards, constraints, phase and team shape', () => {
  const result = buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice',
    specialisationId: 'mineral_exploration',
    complexity: 'PROGRAMME',
    experienceLevel: 'LEAD',
    context: {
      objectives: ['Evaluate priority copper targets'],
      deliverables: [{
        id: 'field-programme',
        description: 'Approved field mapping and sampling programme',
        acceptanceCriteria: ['Sample IDs reconciled', 'Laboratory custody evidence retained'],
        ownerRole: 'Chief Geologist'
      }],
      standards: ['Client exploration reporting standard v2'],
      constraints: ['Seasonal access window', 'Approved field budget'],
      phase: 'PLANNING',
      teamModel: 'MULTIDISCIPLINARY_TEAM',
      jurisdiction: 'South Africa',
      disciplines: ['Geology', 'Geophysics', 'Environmental']
    }
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.context.objectives, ['Evaluate priority copper targets']);
  assert.equal(result.context.deliverables[0].ownerRole, 'Chief Geologist');
  assert.ok(result.contextAdaptation.controls.includes('outcome_and_success_criteria_traceability'));
  assert.ok(result.contextAdaptation.controls.includes('deliverable_owners_and_acceptance_criteria'));
  assert.ok(result.contextAdaptation.controls.includes('standards_reference_and_evidence_register'));
  assert.ok(result.contextAdaptation.controls.includes('constraints_and_assumptions_review'));
  assert.ok(result.contextAdaptation.controls.includes('discipline_interface_register'));
  assert.ok(result.contextAdaptation.controls.includes('baseline_preparation_and_plan_approval'));
  assert.equal(result.contextAdaptation.standardsAreUserSuppliedReferencesOnly, true);
  assert.equal(result.contextAdaptation.jurisdictionalRulesAutomaticallyApplied, false);
});

test('structured project context is bounded and rejects unknown fields or malformed deliverables', () => {
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice',
    context: { objectives: [''] }
  }), { ok: false, code: 'INVALID_STRUCTURED_PROJECT_CONTEXT' });
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice',
    context: { unapprovedField: 'must not be ignored' }
  }), { ok: false, code: 'INVALID_STRUCTURED_PROJECT_CONTEXT' });
  assert.deepEqual(buildAdaptiveProfessionalBlueprint({
    profileId: 'geology_geoscience_practice',
    context: { deliverables: [{ id: 'D1', description: 'Report', acceptanceCriteria: [''] }] }
  }), { ok: false, code: 'INVALID_STRUCTURED_PROJECT_CONTEXT' });
});


test('science disciplines and specialist branches have explicit depth packs', () => {
  const required = [
    'virology','microbiology','molecular_biology_genetics','immunology','cell_biology',
    'biochemistry','bioinformatics','chemistry_analytical','physics_research','materials_science',
    'food_science','clinical_research_operations','ecology_conservation_biology',
    'agricultural_biotechnology','laboratory_quality_operations','climate_science','oceanography_marine_science','neuroscience_research','pharmacology_research','toxicology_research','astronomy_astrophysics','geophysics','soil_science','forestry_science'
  ];
  const ids = new Set(PROFESSIONAL_DEPTH_PACKS.map((pack) => pack.id));
  for (const id of required) assert.ok(ids.has(id), id);
  assert.ok(getProfessionalOperatingProfile('life_sciences_practice'));
  assert.ok(getProfessionalOperatingProfile('physical_chemical_sciences'));
  assert.ok(getProfessionalOperatingProfile('laboratory_science_operations'));
  assert.ok(getProfessionalOperatingProfile('public_health_epidemiology'));
  const virology = PROFESSIONAL_DEPTH_PACKS.find((pack) => pack.id === 'virology');
  assert.ok(virology.workflow.some((step) => step[0] === 'specimens'));
  assert.ok(virology.artifacts.some((artifact) => artifact[0] === 'sequence_dataset'));
  assert.ok(virology.boundaries.some((boundary) => boundary.includes('No pathogen handling')));
  const additional = ['general_practice_operations','specialist_medical_practice_operations','surgical_practice_administration','radiology_imaging_operations','psychiatry_clinical_practice','clinical_psychology_practice','physiotherapy_practice_operations','discrete_manufacturing','process_manufacturing','food_manufacturing','pharmaceutical_manufacturing','manufacturing_quality_management','manufacturing_maintenance_reliability'];
  for (const id of additional) assert.ok(ids.has(id), id);
  assert.ok(getProfessionalOperatingProfile('psychiatry_practice_operations'));
  assert.ok(getProfessionalOperatingProfile('manufacturing_operations'));
});

test('allied health specialisations have distinct workflows, records and explicit clinical boundaries', () => {
  const cases = [
    ['midwifery_practice_operations','midwifery_practice_admin','maternity_admin_record'],
    ['occupational_therapy_practice','occupational_therapy_practice','assistive_device_record'],
    ['speech_language_therapy_practice','speech_language_therapy','communication_authority'],
    ['audiology_practice_operations','audiology_practice','audiology_equipment'],
    ['optometry_practice_operations','optometry_practice','optical_order']
  ];
  for (const [profileId, packId, artifactId] of cases) {
    assert.ok(getProfessionalOperatingProfile(profileId), profileId);
    const result = buildAdaptiveProfessionalBlueprint({
      profileId,
      specialisationId: packId,
      experienceLevel: 'PRACTITIONER',
      complexity: 'MODERATE'
    });
    assert.equal(result.ok, true, packId);
    assert.ok(result.specialistArtifacts.some((artifact) => artifact.id === artifactId), packId);
    assert.ok(result.professionalBoundaries.length >= 3, packId);
    assert.equal(result.externalActionsPerformed, false, packId);
  }
});

test('manufacturing specialisations cover distinct industrial sectors with traceable artefacts and safety boundaries', () => {
  const cases = [
    ['semiconductor_manufacturing','wafer_lot_genealogy'],
    ['automotive_manufacturing','vehicle_build_record'],
    ['aerospace_manufacturing','aerospace_configuration_record'],
    ['steel_metallurgy_manufacturing','heat_record'],
    ['plastics_polymer_manufacturing','polymer_material_lot'],
    ['textile_apparel_manufacturing','garment_style_record'],
    ['additive_manufacturing_operations','build_job_record'],
    ['chemical_process_manufacturing','process_batch_genealogy']
  ];
  for (const [specialisationId, artifactId] of cases) {
    const result = buildAdaptiveProfessionalBlueprint({
      profileId: 'manufacturing_operations',
      specialisationId,
      experienceLevel: 'PRACTITIONER',
      complexity: 'COMPLEX',
      context: { objectives: ['Traceable and controlled production operations'], phase: 'EXECUTION' }
    });
    assert.equal(result.ok, true, specialisationId);
    assert.ok(result.specialistArtifacts.some((artifact) => artifact.id === artifactId), specialisationId);
    assert.ok(result.professionalBoundaries.length >= 3, specialisationId);
    assert.equal(result.externalActionsPerformed, false, specialisationId);
  }
});

test('specialist accounting workflows preserve review, evidence and professional authority boundaries', () => {
  const cases = [
    ['accounting_practice','tax_compliance_administration','tax_submission_record'],
    ['accounting_practice','payroll_operations_administration','payroll_approval_record'],
    ['chartered_accountancy_practice','management_accounting_operations','budget_baseline'],
    ['chartered_accountancy_practice','forensic_accounting_case_operations','chain_of_custody_event'],
    ['chartered_accountancy_practice','insolvency_restructuring_case_operations','creditor_claim_record']
  ];
  for (const [profileId, specialisationId, artifactId] of cases) {
    const result = buildAdaptiveProfessionalBlueprint({
      profileId, specialisationId, experienceLevel: 'PRACTITIONER', complexity: 'COMPLEX'
    });
    assert.equal(result.ok, true, specialisationId);
    assert.ok(result.specialistArtifacts.some((artifact) => artifact.id === artifactId), specialisationId);
    assert.ok(result.professionalBoundaries.length >= 3, specialisationId);
    assert.equal(result.externalActionsPerformed, false, specialisationId);
  }
});
