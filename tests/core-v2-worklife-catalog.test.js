import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKLIFE_PARTICIPATION_TYPES,
  WORKLIFE_LIFECYCLE_STAGES,
  WORKLIFE_CAPABILITY_GROUPS,
  WORKLIFE_SEGMENTS,
  resolveWorkLifeContext
} from '../src/core/workLife/workLifeCatalog.js';

test('WorkLife registry covers the full working-life population without duplicate IDs', () => {
  for (const collection of [
    WORKLIFE_PARTICIPATION_TYPES,
    WORKLIFE_LIFECYCLE_STAGES,
    WORKLIFE_CAPABILITY_GROUPS,
    WORKLIFE_SEGMENTS
  ]) {
    const ids = collection.map((item) => item.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.ok(ids.length > 0);
  }
  for (const required of [
    'PUBLIC_EMPLOYEE', 'PRIVATE_EMPLOYEE', 'DOMESTIC_WORKER',
    'CASUAL_OR_SEASONAL_WORKER', 'GIG_OR_PLATFORM_WORKER',
    'INDEPENDENT_CONTRACTOR', 'SELF_EMPLOYED', 'JOB_SEEKER',
    'FORMER_WORKER', 'PENSIONER_OR_BENEFICIARY'
  ]) assert.ok(WORKLIFE_PARTICIPATION_TYPES.some((item) => item.id === required));
});

test('WorkLife context fails closed when participation, lifecycle or segment is unknown', () => {
  assert.deepEqual(resolveWorkLifeContext({}), {
    ok: false,
    code: 'WORKLIFE_CONTEXT_INCOMPLETE',
    missing: ['participationType', 'lifecycleStage', 'segment']
  });
  assert.equal(resolveWorkLifeContext({
    participationType: 'PRIVATE_EMPLOYEE',
    lifecycleStage: 'ACTIVE',
    segment: 'PRIVATE_SECTOR'
  }).ok, true);
});

test('WorkLife never infers employment classification, employer, framework or integration readiness', () => {
  const result = resolveWorkLifeContext({
    participationType: 'GIG_PLATFORM_WORKER',
    lifecycleStage: 'ACTIVE',
    segment: 'GIG_PLATFORM'
  });
  assert.equal(result.ok, true);
  assert.equal(result.context.employmentRelationship, 'CLASSIFICATION_REQUIRES_FACTS');
  assert.equal(result.context.relationshipClassification, 'UNVERIFIED');
  assert.equal(result.context.employerId, null);
  assert.equal(result.context.frameworkId, null);
  assert.equal(result.context.authorityResolutionRequired, true);
  assert.equal(result.context.integrationState, 'NOT_ASSESSED');
});

test('public service is represented as a segment configuration, not a second WorkLife engine', () => {
  const segment = WORKLIFE_SEGMENTS.find((item) => item.id === 'PUBLIC_SERVICE');
  assert.equal(segment.configurationModule, 'src/core/publicService/civilServantServiceCatalog.js');
  assert.equal(WORKLIFE_SEGMENTS.filter((item) => item.id === 'PUBLIC_SERVICE').length, 1);
});
