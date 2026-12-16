import test from 'node:test';
import assert from 'node:assert/strict';
import { INTENT_WHITELIST } from '../src/intentLayer.js';
import { CORE_INTENTS } from '../src/core/interpretation/schema.js';
import { ENTITY_SCHEMAS, CONFIDENCE_THRESHOLDS } from '../src/core/interpretation/entitySchemas.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';

test('Core 2.0 accepts every canonical intent emitted by the universal intent layer', () => {
  const missing = INTENT_WHITELIST.filter((intent) => !CORE_INTENTS.includes(intent));
  assert.deepEqual(missing, [], 'Core schema is missing universal intent-layer intents');
});

test('every Core intent has an entity schema, confidence threshold and capability mapping', () => {
  for (const intent of CORE_INTENTS) {
    assert.ok(Array.isArray(ENTITY_SCHEMAS[intent]), 'missing entity schema for ' + intent);
    assert.equal(typeof CONFIDENCE_THRESHOLDS[intent], 'number', 'missing confidence threshold for ' + intent);
    assert.ok(DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent), 'missing capability mapping for ' + intent);
  }
});

test('Google operations remain distinct typed Core capabilities', () => {
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_ACCOUNT_STATUS').capabilityId, 'google.account');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_ACCOUNT_CONNECT').capabilityId, 'google.account');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_DRIVE').capabilityId, 'google.drive_docs');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_DOCS_CREATE').capabilityId, 'google.drive_docs');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_GMAIL_READ').capabilityId, 'google.gmail');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_GMAIL_REPLY').capabilityId, 'google.gmail');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_GMAIL_ARCHIVE').capabilityId, 'google.gmail');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_GMAIL_TRASH').capabilityId, 'google.gmail');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('GOOGLE_CALENDAR').capabilityId, 'google.calendar');
});
