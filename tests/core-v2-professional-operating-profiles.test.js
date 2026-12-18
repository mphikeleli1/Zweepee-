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
