import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFESSIONAL_OPERATING_PROFILES } from '../src/core/planning/professionalOperatingProfiles.js';
import { PROFESSIONAL_DEPTH_PACKS } from '../src/core/planning/professionalAdaptiveDepth.js';
import {
  assessProfessionalCoverage,
  buildProfessionalCoverageReport
} from '../src/core/planning/professionalCoverageAssessment.js';

test('six-layer coverage report accounts for every registered profession and specialist pack', () => {
  const report = buildProfessionalCoverageReport();
  assert.equal(report.ok, true);
  assert.equal(report.scope, 'ALL_REGISTERED_PROFILES');
  assert.equal(report.profileCount, PROFESSIONAL_OPERATING_PROFILES.length);
  assert.equal(report.specialistPackCount, PROFESSIONAL_DEPTH_PACKS.length);
  assert.equal(report.profiles.length, PROFESSIONAL_OPERATING_PROFILES.length);
  assert.equal(report.profilesWithSpecialistDepth, PROFESSIONAL_OPERATING_PROFILES.length);
  assert.equal(report.productionReadinessClaimed, false);
  for (const profile of report.profiles) {
    assert.equal(Object.keys(profile.layers).length, 6, profile.profileId);
    assert.equal(profile.assessmentOnly, true, profile.profileId);
    assert.equal(profile.externalActionsPerformed, false, profile.profileId);
    assert.equal(profile.productionReadinessClaimed, false, profile.profileId);
    assert.ok(profile.layers.profession_coverage.status === 'REGISTERED', profile.profileId);
    assert.ok(profile.layers.specialisation_depth.status === 'SPECIALIST_DEPTH_CONFIGURED', profile.profileId);
  }
});

test('coverage report explicitly distinguishes tool recommendations from live connections', () => {
  const report = buildProfessionalCoverageReport();
  for (const profile of report.profiles) {
    const tools = profile.layers.working_tools;
    assert.ok([
      'RECOMMENDATIONS_ONLY_NOT_CONNECTED',
      'GAP_NO_TOOL_METADATA'
    ].includes(tools.status), profile.profileId);
    assert.equal(tools.evidence.connectionVerified, false, profile.profileId);
    assert.equal(tools.evidence.executionAdapterVerified, false, profile.profileId);
    const team = profile.layers.team_and_organisation;
    if (team.status === 'PROFILE_MODELS_DEFINED_AUTHORITY_INTEGRATION_UNVERIFIED') {
      assert.equal(team.evidence.organisationMembershipAndResourcePermissionsVerified, false);
    }
  }
});

test('single-profile coverage lookup is bounded and unknown profiles fail closed', () => {
  const profile = PROFESSIONAL_OPERATING_PROFILES[0];
  const result = assessProfessionalCoverage(profile.id);
  assert.equal(result.ok, true);
  assert.equal(result.profileId, profile.id);
  assert.equal(result.layers.continuous_adaptation.status, 'PLANNING_ADAPTATION_AVAILABLE');
  assert.deepEqual(assessProfessionalCoverage('not_a_real_profession'), {
    ok: false,
    code: 'UNKNOWN_PROFESSIONAL_PROFILE'
  });
  assert.deepEqual(buildProfessionalCoverageReport({ profileId: 'not_a_real_profession' }), {
    ok: false,
    code: 'UNKNOWN_PROFESSIONAL_PROFILE'
  });
});
