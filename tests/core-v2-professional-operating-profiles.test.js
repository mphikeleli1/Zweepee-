import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PROFESSIONAL_OPERATING_PROFILES,
  getProfessionalOperatingProfile,
  buildProfessionalOperatingBlueprint
} from '../src/core/planning/professionalOperatingProfiles.js';

test('professional operating profiles are unique and structurally complete', () => {
  assert.ok(PROFESSIONAL_OPERATING_PROFILES.length >= 4);
  assert.equal(new Set(PROFESSIONAL_OPERATING_PROFILES.map((profile) => profile.id)).size,
    PROFESSIONAL_OPERATING_PROFILES.length);
  for (const profile of PROFESSIONAL_OPERATING_PROFILES) {
    assert.ok(profile.setupAreas.length > 0, profile.id);
    assert.ok(profile.workstreams.length > 0, profile.id);
    assert.ok(profile.dataClasses.length > 0, profile.id);
    assert.ok(profile.integrations.length > 0, profile.id);
    assert.ok(profile.professionalBoundaries.length > 0, profile.id);
    for (const integration of profile.integrations) assert.equal(integration.optional, true);
  }
});

test('industrial psychology blueprint adapts to a multi-practitioner practice without executing external actions', () => {
  const blueprint = buildProfessionalOperatingBlueprint({
    profileId: 'industrial_psychology_practice',
    practiceModel: 'MULTI_PRACTITIONER',
    practiceName: 'Example Practice'
  });
  assert.equal(blueprint.ok, true);
  assert.equal(blueprint.mode, 'PROPOSAL_ONLY');
  assert.equal(blueprint.practiceModel, 'MULTI_PRACTITIONER');
  assert.ok(blueprint.workstreams.some((item) => item.id === 'assessment_operations'));
  assert.ok(blueprint.workstreams.some((item) => item.id === 'corporate_engagements'));
  assert.ok(blueprint.dataClasses.some((item) => item.id === 'assessment_material_and_results'));
  assert.ok(blueprint.professionalBoundaries.some((item) => /qualified and authorised professional/.test(item)));
  assert.equal(blueprint.externalActionsPerformed, false);
});

test('one universal profile engine supports distinct professional and operating models', () => {
  const construction = buildProfessionalOperatingBlueprint({
    profileId: 'construction_project_practice',
    practiceModel: 'CONTRACTOR'
  });
  const research = buildProfessionalOperatingBlueprint({
    profileId: 'academic_research_practice',
    practiceModel: 'RESEARCH_GROUP'
  });
  const rental = buildProfessionalOperatingBlueprint({
    profileId: 'rental_property_operations',
    practiceModel: 'PROPERTY_PORTFOLIO'
  });
  assert.equal(construction.ok, true);
  assert.equal(research.ok, true);
  assert.equal(rental.ok, true);
  assert.notDeepEqual(construction.workstreams, research.workstreams);
  assert.notDeepEqual(research.workstreams, rental.workstreams);
});

test('unknown profiles and unsupported practice models fail closed', () => {
  assert.deepEqual(buildProfessionalOperatingBlueprint({ profileId: 'unknown', practiceModel: 'SOLO' }),
    { ok: false, code: 'UNKNOWN_PROFESSIONAL_PROFILE' });
  assert.deepEqual(buildProfessionalOperatingBlueprint({
    profileId: 'industrial_psychology_practice',
    practiceModel: 'UNRECOGNISED'
  }), { ok: false, code: 'UNSUPPORTED_PRACTICE_MODEL' });
  assert.equal(getProfessionalOperatingProfile('not-a-profile'), null);
});

test('profile data and nested workflow definitions are immutable', () => {
  const profile = getProfessionalOperatingProfile('industrial_psychology_practice');
  assert.ok(Object.isFrozen(profile));
  assert.ok(Object.isFrozen(profile.practiceModels));
  assert.ok(Object.isFrozen(profile.workstreams));
  assert.ok(Object.isFrozen(profile.workstreams[0]));
  assert.ok(Object.isFrozen(profile.dataClasses));
  assert.ok(Object.isFrozen(profile.integrations));
});

test('all 14 Constitution professions have distinct tailored operating profiles', () => {
  const expected = [
    'law_practice', 'chartered_accountancy_practice', 'medical_practice_administration',
    'estate_agency_operations', 'trades_service_business', 'tutoring_education_practice',
    'recruitment_agency_operations', 'architecture_practice', 'beauty_wellness_business',
    'automotive_service_operations', 'cleaning_facility_operations', 'brokerage_practice',
    'it_services_operations', 'driving_school_operations'
  ];
  const profiles = expected.map((id) => getProfessionalOperatingProfile(id));
  assert.equal(profiles.filter(Boolean).length, 14);
  assert.equal(new Set(profiles.map((profile) => profile.id)).size, 14);
  for (const profile of profiles) {
    assert.ok(profile.profession);
    assert.ok(profile.practiceModels.length >= 2, profile.id);
    assert.ok(profile.setupAreas.length >= 6, profile.id);
    assert.ok(profile.workstreams.length >= 3, profile.id);
    assert.ok(profile.dataClasses.length >= 2, profile.id);
    assert.ok(profile.integrations.length >= 3, profile.id);
    assert.ok(profile.professionalBoundaries.length >= 2, profile.id);
    assert.ok(profile.workstreams.every((workstream) =>
      workstream.records.length > 0 && workstream.actions.length > 0), profile.id);
    assert.ok(profile.integrations.every((integration) => integration.optional === true), profile.id);
  }
});

test('all Constitution professions can produce a safe proposal blueprint', () => {
  const cases = [
    ['law_practice', 'SMALL_FIRM'],
    ['chartered_accountancy_practice', 'ACCOUNTING_PRACTICE'],
    ['medical_practice_administration', 'GROUP_PRACTICE'],
    ['estate_agency_operations', 'SMALL_AGENCY'],
    ['trades_service_business', 'SMALL_CREW'],
    ['tutoring_education_practice', 'TUTORING_CENTRE'],
    ['recruitment_agency_operations', 'SPECIALIST_AGENCY'],
    ['architecture_practice', 'SMALL_STUDIO'],
    ['beauty_wellness_business', 'SALON'],
    ['automotive_service_operations', 'WORKSHOP'],
    ['cleaning_facility_operations', 'CONTRACT_CLEANING_COMPANY'],
    ['brokerage_practice', 'BROKERAGE_FIRM'],
    ['it_services_operations', 'MANAGED_SERVICE_PROVIDER'],
    ['driving_school_operations', 'SMALL_DRIVING_SCHOOL']
  ];
  for (const [profileId, practiceModel] of cases) {
    const blueprint = buildProfessionalOperatingBlueprint({ profileId, practiceModel });
    assert.equal(blueprint.ok, true, profileId);
    assert.equal(blueprint.mode, 'PROPOSAL_ONLY', profileId);
    assert.equal(blueprint.externalActionsPerformed, false, profileId);
    assert.equal(blueprint.requiresOwnerReview, true, profileId);
  }
});

test('expanded technical, financial, scientific and public-service professions have tailored safe blueprints', () => {
  const expected = ["geology_geoscience_practice","accounting_practice","audit_assurance_practice","mining_engineering_operations","metallurgy_process_practice","land_surveying_practice","quantity_surveying_practice","civil_engineering_practice","electrical_engineering_practice","mechanical_engineering_practice","environmental_science_practice","town_planning_practice","agronomy_practice","veterinary_practice_operations","dental_practice_operations","pharmacy_operations","nursing_practice_operations","psychology_counselling_practice","social_work_ngopractice","school_operations","hr_people_practice","procurement_supply_chain_practice","logistics_fleet_operations","marketing_agency_operations","media_journalism_operations","design_creative_practice","security_services_operations","hospitality_tourism_operations","funeral_services_operations"];
  for (const profileId of expected) {
    const profile = getProfessionalOperatingProfile(profileId);
    assert.ok(profile, profileId);
    assert.ok(profile.setupAreas.length >= 6, profileId);
    assert.ok(profile.workstreams.length >= 3, profileId);
    assert.ok(profile.dataClasses.length >= 2, profileId);
    assert.ok(profile.integrations.length >= 3, profileId);
    assert.ok(profile.professionalBoundaries.length >= 2, profileId);
    const blueprint = buildProfessionalOperatingBlueprint({
      profileId,
      practiceModel: profile.practiceModels[0]
    });
    assert.equal(blueprint.ok, true, profileId);
    assert.equal(blueprint.mode, 'PROPOSAL_ONLY', profileId);
    assert.equal(blueprint.externalActionsPerformed, false, profileId);
    assert.equal(blueprint.requiresOwnerReview, true, profileId);
  }
});
