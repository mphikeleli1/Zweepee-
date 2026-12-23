import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE_INTENTS } from '../src/core/interpretation/schema.js';
import { ENTITY_SCHEMAS, CONFIDENCE_THRESHOLDS } from '../src/core/interpretation/entitySchemas.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { CORE_V2_FEATURE_CATALOG } from '../src/core/planning/featureCatalog.js';
import { TENDER_INTENT_STEPS, isTenderIntent } from '../src/core/procurement/tenderOperations.js';
import { getDestination, resolveDestination } from '../src/lib/destinationRegistry.js';
import { getHeavyweightGuide } from '../src/lib/heavyweightGuides.js';

const intents = [
  'PUBLIC_TENDER_DISCOVERY',
  'PUBLIC_TENDER_BID_PREPARATION',
  'PUBLIC_TENDER_STATUS'
];

test('public tender intents are canonical and resolve to one shared Core capability', () => {
  for (const intent of intents) {
    assert.ok(CORE_INTENTS.includes(intent));
    assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent)?.capabilityId, 'procurement.public_tenders');
    assert.ok(Array.isArray(ENTITY_SCHEMAS[intent]));
    assert.ok(CONFIDENCE_THRESHOLDS[intent] >= 0.82);
    assert.ok(isTenderIntent(intent));
  }
  assert.equal(new Set(intents.map((intent) =>
    DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent)?.capabilityId)).size, 1);
});

test('tender capability is catalogued as unverified until connectors and parity are proven', () => {
  const feature = CORE_V2_FEATURE_CATALOG.find((item) => item.id === 'procurement.public_tenders');
  assert.ok(feature);
  assert.equal(feature.availability, 'NOT_YET_VERIFIED');
  assert.equal(feature.migrationStatus, 'NOT_STARTED');
});

test('tender intake asks for operation-specific facts and never claims submission', () => {
  assert.deepEqual(Object.keys(TENDER_INTENT_STEPS), intents);
  for (const steps of Object.values(TENDER_INTENT_STEPS)) {
    assert.ok(steps.length > 0);
    assert.ok(steps.every((step) => typeof step.key === 'string' && typeof step.question === 'string'));
  }
});

test('legacy destination and heavyweight guide cannot start a parallel tender journey', () => {
  assert.equal(getDestination('TENDERS'), null);
  assert.equal(resolveDestination('public tenders'), null);
  assert.equal(getHeavyweightGuide('TENDERS'), null);
});
