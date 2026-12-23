import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PUBLIC_SERVICE_LIFECYCLE_STAGES,
  PUBLIC_SERVICE_EMPLOYER_FAMILIES,
  PUBLIC_SERVICE_CAPABILITY_GROUPS,
  PUBLIC_SERVICE_AUTHORITIES,
  PUBLIC_SERVICE_INTEGRATION_STATES,
  resolvePublicServiceContext,
  getPublicServiceCapabilityGroup,
  listPublicServiceCapabilityGroupsForStage
} from '../src/core/publicService/civilServantServiceCatalog.js';

test('civil servant lifecycle catalogue has unique stable identifiers', () => {
  for (const collection of [
    PUBLIC_SERVICE_LIFECYCLE_STAGES,
    PUBLIC_SERVICE_EMPLOYER_FAMILIES,
    PUBLIC_SERVICE_CAPABILITY_GROUPS,
    PUBLIC_SERVICE_AUTHORITIES
  ]) {
    const ids = collection.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length);
  }
});

test('public-service context fails closed until lifecycle and employer family are known', () => {
  assert.deepEqual(resolvePublicServiceContext({}), {
    ok: false,
    code: 'PUBLIC_SERVICE_CONTEXT_INCOMPLETE',
    missing: ['lifecycleStage', 'employerFamily']
  });
  assert.equal(resolvePublicServiceContext({ lifecycleStage: 'ACTIVE_EMPLOYEE' }).ok, false);
  assert.equal(resolvePublicServiceContext({ lifecycleStage: 'ACTIVE_EMPLOYEE', employerFamily: 'UNKNOWN' }).ok, false);
});

test('public-service context requires employer and occupation framework resolution', () => {
  const result = resolvePublicServiceContext({
    lifecycleStage: 'ACTIVE_EMPLOYEE',
    employerFamily: 'MUNICIPALITY'
  });
  assert.equal(result.ok, true);
  assert.equal(result.context.frameworkProfile, 'MUNICIPAL_EMPLOYMENT_FRAMEWORK');
  assert.equal(result.context.requiresEmployerAndOccupationResolution, true);
  assert.equal(result.context.authorityResolutionRequired, true);
  assert.equal(result.context.integrationState, 'NOT_ASSESSED');
});

test('lifecycle service groups expose all relevant stages without duplicating handlers', () => {
  assert.ok(getPublicServiceCapabilityGroup('PENSION_AND_BENEFITS'));
  assert.ok(listPublicServiceCapabilityGroupsForStage('APPLICANT').some((item) => item.id === 'RECRUITMENT_AND_APPOINTMENT'));
  assert.ok(listPublicServiceCapabilityGroupsForStage('PENSIONER').some((item) => item.id === 'PENSION_AND_BENEFITS'));
  assert.deepEqual(listPublicServiceCapabilityGroupsForStage('NOT_A_STAGE'), []);
});

test('integration states cannot imply a live connection by default', () => {
  assert.ok(PUBLIC_SERVICE_INTEGRATION_STATES.includes('NOT_ASSESSED'));
  assert.ok(!PUBLIC_SERVICE_INTEGRATION_STATES.includes('CONNECTED'));
  assert.ok(PUBLIC_SERVICE_EMPLOYER_FAMILIES.some((item) => item.id === 'UNIFORMED_SERVICE'));
});
