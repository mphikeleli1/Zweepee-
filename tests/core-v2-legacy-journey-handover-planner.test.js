import test from 'node:test';
import assert from 'node:assert/strict';
import { planLegacyJourneyHandover } from '../src/core/compatibility/legacyJourneyHandoverPlanner.js';

const base = () => ({
  ok: true,
  actorId: 'actor:123',
  source: 'mrai_journey_state',
  sourceVersion: 1234,
  sourceHash: 'a'.repeat(64),
  continuityPolicyVersion: 2,
  migrationReady: false,
  unknownFields: [],
  groups: [{
    owner: 'google.workspace',
    fields: ['gmailInboxResults'],
    fieldCount: 1,
    continuity: [
      { field: 'gmailInboxResults', action: 'discard_pending' }
    ]
  }]
});

test('handover planner permits only fully classified automatic continuity actions', () => {
  const result = planLegacyJourneyHandover(base());
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'LEGACY_HANDOVER_PLAN_READY');
  assert.equal(result.automaticTransferAllowed, true);
  assert.equal(result.writesPerformed, false);
  assert.equal(result.actions.length, 1);
});

test('employment state is transferable only after its dedicated onboarding converter revalidates it', () => {
  const input = base();
  input.groups[0] = {
    owner: 'employment.candidate',
    fields: ['jobOnboardingActive','pendingApplicationPack'],
    fieldCount: 2,
    continuity: [
      { field: 'jobOnboardingActive', action: 'revalidate' },
      { field: 'pendingApplicationPack', action: 'revalidate' }
    ]
  };
  const result = planLegacyJourneyHandover(input);
  assert.equal(result.ok,true);
  assert.equal(result.automaticTransferAllowed,true);
  assert.equal(result.actions.length,2);
});

test('manual-review state in another domain still blocks employment transfer', () => {
  const input = base();
  input.groups.push({
    owner:'journey.continuity',
    fields:['parkedFlow'],
    fieldCount:1,
    continuity:[{field:'parkedFlow',action:'manual_review'}]
  });
  const result=planLegacyJourneyHandover(input);
  assert.equal(result.ok,false);
  assert.equal(result.code,'LEGACY_HANDOVER_REQUIRES_DOMAIN_REVIEW');
});

test('unknown fields and duplicate field classifications block handover', () => {
  const unknown = base();
  unknown.unknownFields = ['newField'];
  assert.equal(planLegacyJourneyHandover(unknown).code, 'LEGACY_HANDOVER_UNKNOWN_FIELDS');

  const duplicate = base();
  duplicate.groups.push({
    owner: 'google.workspace',
    fields: ['gmailInboxResults'],
    fieldCount: 1,
    continuity: [{ field: 'gmailInboxResults', action: 'discard_pending' }]
  });
  assert.equal(planLegacyJourneyHandover(duplicate).code, 'LEGACY_HANDOVER_POLICY_INCOMPLETE');
});

test('malformed inventory cannot produce a transfer plan', () => {
  const input = base();
  input.sourceHash = 'not-a-hash';
  assert.equal(planLegacyJourneyHandover(input).code, 'LEGACY_HANDOVER_INVENTORY_INVALID');
});


test('opaque references are not carried until an explicit Core reference mapping exists', () => {
  const input = base();
  input.groups[0] = {
    owner: 'orchestration',
    fields: ['lastCompletedHeavyweightJourney'],
    fieldCount: 1,
    continuity: [{ field: 'lastCompletedHeavyweightJourney', action: 'preserve_reference' }]
  };
  const result = planLegacyJourneyHandover(input);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_HANDOVER_REQUIRES_DOMAIN_REVIEW');
  assert.deepEqual(result.fields, ['lastCompletedHeavyweightJourney']);
});


test('empty checkpoints are not treated as transferable journeys', () => {
  const input = base();
  input.groups = [];
  const result = planLegacyJourneyHandover(input);
  assert.equal(result.ok, false);
  assert.equal(result.code, 'LEGACY_HANDOVER_NO_TRANSFERABLE_STATE');
});
