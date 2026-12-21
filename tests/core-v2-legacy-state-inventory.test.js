import test from 'node:test';
import assert from 'node:assert/strict';
import { inventoryLegacySnapshot } from '../src/core/compatibility/legacyStateInventory.js';

test('mixed blocked operations are isolated for exact domain ownership review', async () => {
  const result = await inventoryLegacySnapshot({
    ok: true,
    source: 'mrai_journey_state',
    actorId: 'actor-123',
    sourceVersion: 10,
    sourcePayload: '{"blockedOperations":[{"kind":"PUBLIC_RESTAURANT_ORDER"},{"kind":"UNKNOWN"}]}',
    state: {
      pendingBusinessOperationClarification: { kind: 'clarification' },
      blockedOperations: [
        { kind: 'PUBLIC_RESTAURANT_ORDER' },
        { kind: 'EMPLOYMENT_APPLICATION' },
        { kind: 'UNKNOWN' }
      ]
    }
  });

  assert.equal(result.ok, true);
  assert.deepEqual(result.groups, [
    {
      owner: 'orchestration',
      fields: ['pendingBusinessOperationClarification'],
      fieldCount: 1,
      continuity: [{ field: 'pendingBusinessOperationClarification', action: 'discard_pending' }]
    },
    {
      owner: 'operations.recovery.review',
      fields: ['blockedOperations'],
      fieldCount: 1,
      continuity: [{ field: 'blockedOperations', action: 'manual_review' }]
    }
  ]);
  assert.equal(result.continuityPolicyVersion, 1);\n  assert.equal(result.migrationReady, false);
  assert.equal(Object.hasOwn(result, 'state'), false);
});

test('unknown future checkpoint fields remain visible and never become migration-ready', async () => {
  const result = await inventoryLegacySnapshot({
    ok: true,
    source: 'mrai_journey_state',
    actorId: 'actor-123',
    sourceVersion: 11,
    sourcePayload: '{"futureJourney":"do-not-drop"}',
    state: { futureJourney: { step: 'UNKNOWN' } }
  });

  assert.deepEqual(result.unknownFields, ['futureJourney']);
  assert.equal(result.requiresReview, true);
  assert.equal(result.migrationReady, false);
  assert.equal(Object.hasOwn(result, 'state'), false);
});
