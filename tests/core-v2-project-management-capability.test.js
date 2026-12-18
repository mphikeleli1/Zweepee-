import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE_INTENTS } from '../src/core/interpretation/schema.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { CORE_V2_FEATURE_CATALOG } from '../src/core/planning/featureCatalog.js';
import {
  PROFESSIONAL_OPERATING_PROFILES,
  buildProfessionalOperatingBlueprint
} from '../src/core/planning/professionalOperatingProfiles.js';

test('PROJECT_MANAGEMENT is a canonical natural-language intent mapped to one universal capability', () => {
  assert.ok(CORE_INTENTS.includes('PROJECT_MANAGEMENT'));
  const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent('PROJECT_MANAGEMENT');
  assert.equal(capability.capabilityId, 'work.project-management');
  assert.ok(capability.supportedIntents.includes('PROJECT_MANAGEMENT'));
  assert.equal(capability.availability, 'PREPARATION_ONLY');
  assert.equal(capability.requiresApproval, true);
  assert.ok(capability.featureIds.includes('work.project_management'));
});

test('project management remains explicitly unverified until a deterministic adapter is implemented', () => {
  const feature = CORE_V2_FEATURE_CATALOG.find((item) => item.id === 'work.project_management');
  assert.ok(feature);
  assert.equal(feature.availability, 'NOT_YET_VERIFIED');
  assert.equal(feature.migrationStatus, 'NOT_STARTED');
});

test('all professional profiles load and can produce proposal-only operating blueprints', () => {
  assert.ok(PROFESSIONAL_OPERATING_PROFILES.length >= 40);
  for (const profile of PROFESSIONAL_OPERATING_PROFILES) {
    const blueprint = buildProfessionalOperatingBlueprint({
      profileId: profile.id,
      practiceModel: profile.practiceModels[0]
    });
    assert.equal(blueprint.ok, true, profile.id);
    assert.equal(blueprint.mode, 'PROPOSAL_ONLY', profile.id);
    assert.equal(blueprint.externalActionsPerformed, false, profile.id);
    assert.ok(blueprint.workstreams.length > 0, profile.id);
  }
});
