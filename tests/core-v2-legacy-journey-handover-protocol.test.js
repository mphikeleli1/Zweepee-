import test from 'node:test';
import assert from 'node:assert/strict';
import { assessLegacyJourneyHandoverReadiness } from '../src/core/compatibility/legacyJourneyHandoverProtocol.js';

const actorId = 'actor:123';
const hash = 'a'.repeat(64);
const token = 'fence_token_123456789';
const base = () => ({
  actorId,
  inventory: {
    ok: true, actorId, source: 'mrai_journey_state', sourceVersion: 1700000000000,
    sourceHash: hash, migrationReady: false, continuityPolicyVersion: 1,
    unknownFields: [],
    groups: [{ owner: 'employment.candidate', fieldCount: 1,
      continuity: [{ field: 'jobOnboardingActive', action: 'manual_review' }] }]
  },
  identity: { verified: true, actorId, provider: 'GREEN_API', channel: 'WHATSAPP', identityVersion: '1700000000000' },
  sourceSnapshot: { ok: true, actorId, source: 'mrai_journey_state', sourceVersion: 1700000000000, sourceHash: hash },
  coreJourney: { actorId, journeyId: 'core-journey-1', status: 'ACTIVE' },
  ownershipFence: {
    ok: true, authority: 'SHARED_INBOUND_EVENT_STORE', actorId,
    sourceVersion: 1700000000000, sourceHash: hash, eventId: 'GREEN_API:message-1',
    fencingToken: token
  },
  inboundClaim: {
    ok: true, authority: 'SHARED_INBOUND_EVENT_STORE', actorId,
    eventId: 'GREEN_API:message-1', fencingToken: token, status: 'PROCESSING'
  }
});

test('handover readiness requires matching identity, snapshot, Core journey and shared fence', () => {
  const result = assessLegacyJourneyHandoverReadiness(base());
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'HANDOVER_READY_FOR_ATOMIC_COMMIT');
  assert.equal(result.sideEffectsPerformed, false);
  assert.equal(result.commitRequired, true);
});


test('a provider-authenticated Meta WhatsApp identity can satisfy the identity proof gate', () => {
  const input = base();
  input.identity.provider = 'META_WEBHOOK';
  const result = assessLegacyJourneyHandoverReadiness(input);
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'HANDOVER_READY_FOR_ATOMIC_COMMIT');
  assert.equal(result.sideEffectsPerformed, false);
});

test('changed legacy snapshot blocks handover', () => {
  const input = base();
  input.sourceSnapshot.sourceHash = 'b'.repeat(64);
  assert.equal(assessLegacyJourneyHandoverReadiness(input).code, 'HANDOVER_SOURCE_SNAPSHOT_CHANGED');
});

test('unknown legacy fields and incomplete continuity policy block handover', () => {
  const unknown = base();
  unknown.inventory.unknownFields = ['newUnclassifiedField'];
  assert.equal(assessLegacyJourneyHandoverReadiness(unknown).code, 'HANDOVER_UNKNOWN_LEGACY_FIELDS');

  const incomplete = base();
  incomplete.inventory.groups[0].continuity = [];
  assert.equal(assessLegacyJourneyHandoverReadiness(incomplete).code, 'HANDOVER_CONTINUITY_POLICY_INCOMPLETE');
});

test('a Core-only or mismatched legacy lock cannot authorize ownership transfer', () => {
  const separateLocks = base();
  separateLocks.ownershipFence.authority = 'CORE_EVENT_STORE';
  assert.equal(assessLegacyJourneyHandoverReadiness(separateLocks).code, 'HANDOVER_ATOMIC_OWNERSHIP_FENCE_REQUIRED');

  const tokenMismatch = base();
  tokenMismatch.inboundClaim.fencingToken = 'different_fence_token_123';
  assert.equal(assessLegacyJourneyHandoverReadiness(tokenMismatch).code, 'HANDOVER_ATOMIC_OWNERSHIP_FENCE_REQUIRED');
});

test('unverified identity and non-active Core journey fail closed', () => {
  const identity = base();
  identity.identity.verified = false;
  assert.equal(assessLegacyJourneyHandoverReadiness(identity).code, 'HANDOVER_IDENTITY_NOT_VERIFIED');

  const journey = base();
  journey.coreJourney.status = 'PARKED';
  assert.equal(assessLegacyJourneyHandoverReadiness(journey).code, 'HANDOVER_CORE_JOURNEY_NOT_READY');
});

test('invalid actors and incomplete inventory are rejected', () => {
  const actor = base();
  actor.actorId = '';
  assert.equal(assessLegacyJourneyHandoverReadiness(actor).code, 'HANDOVER_ACTOR_INVALID');

  const inventory = base();
  inventory.inventory.sourceHash = null;
  assert.equal(assessLegacyJourneyHandoverReadiness(inventory).code, 'HANDOVER_INVENTORY_INVALID');
});
