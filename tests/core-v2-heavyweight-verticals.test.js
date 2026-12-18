import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { CORE_V2_FEATURE_CATALOG, getFeaturesForIntent } from '../src/core/planning/featureCatalog.js';
import { CORE_INTENTS } from '../src/core/interpretation/schema.js';
import { ENTITY_SCHEMAS, CONFIDENCE_THRESHOLDS } from '../src/core/interpretation/entitySchemas.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { HEAVYWEIGHT_VERTICALS, PARKED_HEAVYWEIGHT_WORKFLOWS, getHeavyweightVertical } from '../src/core/planning/heavyweightVerticals.js';

test('all 18 named heavyweight verticals are represented exactly once', () => {
  assert.equal(HEAVYWEIGHT_VERTICALS.length, 18);
  assert.equal(new Set(HEAVYWEIGHT_VERTICALS.map((vertical) => vertical.id)).size, 18);
  for (const id of [
    'accommodation', 'education', 'immigration_diaspora', 'family_life_events',
    'home_affairs', 'sassa', 'health', 'jobs_careers', 'business_enterprise',
    'tenders', 'legal', 'property_municipal', 'transport_non_e_hailing',
    'finance_tax', 'groups_stokvels', 'insurance', 'public_service_government',
    'safety_security'
  ]) assert.ok(getHeavyweightVertical(id), id);
});

test('every heavyweight vertical is attached to existing Core capabilities and preserved feature entries', () => {
  const featureIds = new Set(CORE_V2_FEATURE_CATALOG.map((feature) => feature.id));
  for (const vertical of HEAVYWEIGHT_VERTICALS) {
    assert.ok(vertical.intentIds.length > 0, vertical.id + ': canonical intent mapping required');
    assert.ok(vertical.capabilityIds.length > 0, vertical.id + ': capability mapping required');
    assert.ok(vertical.featureIds.length > 0, vertical.id + ': preserved feature mapping required');
    for (const featureId of vertical.featureIds) {
      assert.ok(featureIds.has(featureId), vertical.id + ': unknown feature ' + featureId);
    }
    for (const sourceModule of vertical.sourceModules) {
      assert.ok(existsSync(new URL('../' + sourceModule, import.meta.url)), vertical.id + ': missing preserved source ' + sourceModule);
    }
    for (const capabilityId of vertical.capabilityIds) {
      const capability = DEFAULT_CAPABILITY_REGISTRY.list().find((item) => item.capabilityId === capabilityId);
      assert.ok(capability, vertical.id + ': unknown Core capability ' + capabilityId);
      assert.ok(capability.verticalIds.includes(vertical.id), vertical.id + ': capability crosswalk missing');
    }
  }
});


test('every heavyweight has explicit canonical intents, Core capability routing and preserved feature coverage', () => {
  const intentSet = new Set(CORE_INTENTS);
  for (const vertical of HEAVYWEIGHT_VERTICALS) {
    for (const intent of vertical.intentIds) {
      assert.ok(intentSet.has(intent), vertical.id + ': intent missing from Core schema: ' + intent);
      assert.ok(Array.isArray(ENTITY_SCHEMAS[intent]), vertical.id + ': intent entity schema missing: ' + intent);
      assert.equal(typeof CONFIDENCE_THRESHOLDS[intent], 'number', vertical.id + ': intent confidence threshold missing: ' + intent);
      const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent);
      assert.ok(capability, vertical.id + ': intent has no Core capability: ' + intent);
      assert.ok(vertical.capabilityIds.includes(capability.capabilityId),
        vertical.id + ': intent routes outside its declared capability crosswalk: ' + intent);
      const mappedFeatures = getFeaturesForIntent(intent).map((feature) => feature.id);
      assert.ok(vertical.featureIds.some((featureId) => mappedFeatures.includes(featureId)),
        vertical.id + ': intent has no matching preserved feature mapping: ' + intent);
    }
  }
});

test('e-hailing is the only explicitly parked heavyweight workflow and does not park transport licensing', () => {
  assert.deepEqual(PARKED_HEAVYWEIGHT_WORKFLOWS.map((item) => item.id), ['transport.e_hailing']);
  const transport = getHeavyweightVertical('transport_non_e_hailing');
  assert.ok(transport.scope.includes('vehicle/driver/operator licensing'));
  assert.ok(transport.scope.includes('fines'));
  assert.ok(transport.excludedWorkflows.some((item) => /E-hailing ride booking/.test(item)));
});

test('capability crosswalk does not silently enable unimplemented heavyweight adapters', () => {
  for (const vertical of HEAVYWEIGHT_VERTICALS) {
    for (const capabilityId of vertical.capabilityIds) {
      const capability = DEFAULT_CAPABILITY_REGISTRY.list().find((item) => item.capabilityId === capabilityId);
      assert.equal(capability.availability, 'PREPARATION_ONLY', vertical.id + ': inventory must not claim live execution');
    }
  }
});
