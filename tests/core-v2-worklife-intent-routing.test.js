import test from 'node:test';
import assert from 'node:assert/strict';
import { CORE_INTENTS } from '../src/core/interpretation/schema.js';
import { DEFAULT_CAPABILITY_REGISTRY } from '../src/core/planning/capabilityRegistry.js';
import { WORKLIFE_INTENT_STEPS } from '../src/core/workLife/workLifeOperations.js';

test('every WorkLife operation is a canonical Core intent and routes to one shared capability', () => {
  const intents = Object.keys(WORKLIFE_INTENT_STEPS);
  assert.ok(intents.length >= 10);
  for (const intent of intents) {
    assert.ok(CORE_INTENTS.includes(intent), intent + ' must be in the Core interpretation contract');
    const capability = DEFAULT_CAPABILITY_REGISTRY.getByIntent(intent);
    assert.ok(capability, intent + ' must resolve in the Core capability registry');
    assert.equal(capability.capabilityId, 'employment.worklife');
    assert.ok(capability.supportedIntents.includes(intent));
    assert.equal(capability.availability, 'PREPARATION_ONLY');
  }
});

test('WorkLife requests do not duplicate the existing job-seeker capability', () => {
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('JOB_SEEKING').capabilityId, 'employment.candidate');
  assert.equal(DEFAULT_CAPABILITY_REGISTRY.getByIntent('CV_REQUEST').capabilityId, 'employment.cv');
});
