/**
 * Actor-scoped, metadata-only legacy checkpoint inspection.
 *
 * This composes verified identity resolution with the existing read-only
 * inventory. It never returns checkpoint values or writes either store.
 */
import { inventoryLegacySnapshot } from './legacyStateInventory.js';

export function createActorScopedLegacyStateInventory({ actorScopedReader } = {}) {
  if (typeof actorScopedReader?.readSnapshotForActor !== 'function') {
    throw new TypeError('An actor-scoped legacy state reader is required');
  }

  return Object.freeze({
    async inspectActor({ actorId, now } = {}) {
      let snapshot;
      try {
        snapshot = await actorScopedReader.readSnapshotForActor({ actorId, now });
      } catch (_) {
        return {
          ok: false,
          code: 'LEGACY_ACTOR_INVENTORY_READ_UNAVAILABLE',
          retrySafe: true
        };
      }
      if (!snapshot?.ok) return snapshot;

      let inventory;
      try {
        inventory = await inventoryLegacySnapshot(snapshot);
      } catch (_) {
        return {
          ok: false,
          code: 'LEGACY_ACTOR_INVENTORY_HASH_UNAVAILABLE',
          retrySafe: true
        };
      }
      if (!inventory?.ok || inventory.actorId !== actorId ||
          inventory.source !== 'mrai_journey_state' ||
          inventory.migrationReady !== false) {
        return { ok: false, code: 'LEGACY_ACTOR_INVENTORY_CONTRACT_INVALID' };
      }

      return Object.freeze({
        ...inventory,
        sourceIdentity: snapshot.sourceIdentity
      });
    }
  });
}
