/**
 * Readiness contract for transferring a legacy journey to Core 2.0.
 *
 * This module does not reserve ownership, write D1, import state, or execute
 * actions. It accepts only evidence that a future atomic handover coordinator
 * must obtain from the shared inbound ownership authority.
 */
const ACTOR_ID = /^[A-Za-z0-9:_-]{1,128}$/;
const HASH = /^[a-f0-9]{64}$/;
const TOKEN = /^[A-Za-z0-9:_-]{16,256}$/;
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

export function assessLegacyJourneyHandoverReadiness({
  actorId,
  inventory,
  identity,
  sourceSnapshot,
  coreJourney,
  ownershipFence,
  inboundClaim
} = {}) {
  if (!ACTOR_ID.test(actorId || '')) return fail('HANDOVER_ACTOR_INVALID');
  if (!inventory?.ok || inventory.actorId !== actorId ||
      inventory.source !== 'mrai_journey_state' ||
      !HASH.test(inventory.sourceHash || '') ||
      !Number.isSafeInteger(inventory.sourceVersion) || inventory.sourceVersion < 0 ||
      inventory.migrationReady !== false) {
    return fail('HANDOVER_INVENTORY_INVALID');
  }
  if (!identity?.verified || identity.actorId !== actorId ||
      !['GREEN_API', 'META_WEBHOOK'].includes(identity.provider) || identity.channel !== 'WHATSAPP' ||
      typeof identity.identityVersion !== 'string' ||
      !/^\d{1,16}$/.test(identity.identityVersion)) {
    return fail('HANDOVER_IDENTITY_NOT_VERIFIED');
  }
  if (!sourceSnapshot?.ok || sourceSnapshot.actorId !== actorId ||
      sourceSnapshot.source !== inventory.source ||
      sourceSnapshot.sourceVersion !== inventory.sourceVersion ||
      sourceSnapshot.sourceHash !== inventory.sourceHash) {
    return fail('HANDOVER_SOURCE_SNAPSHOT_CHANGED');
  }
  if (inventory.unknownFields?.length) {
    return fail('HANDOVER_UNKNOWN_LEGACY_FIELDS', { fields: inventory.unknownFields });
  }
  const groups = Array.isArray(inventory.groups) ? inventory.groups : [];
  if (groups.some((group) => !group?.owner || !Array.isArray(group.continuity) ||
      group.continuity.length !== group.fieldCount ||
      group.continuity.some((item) => !item?.field ||
        !['preserve_reference', 'revalidate', 'discard_pending', 'manual_review'].includes(item.action)))) {
    return fail('HANDOVER_CONTINUITY_POLICY_INCOMPLETE');
  }
  if (!coreJourney || coreJourney.actorId !== actorId ||
      typeof coreJourney.journeyId !== 'string' || !coreJourney.journeyId.trim() ||
      coreJourney.status !== 'ACTIVE') {
    return fail('HANDOVER_CORE_JOURNEY_NOT_READY');
  }

  // A local lock or a separate Core event claim is insufficient. Both proofs
  // must identify the same actor, event, and fencing token under one authority.
  if (!ownershipFence?.ok ||
      ownershipFence.authority !== 'SHARED_INBOUND_EVENT_STORE' ||
      ownershipFence.actorId !== actorId ||
      ownershipFence.sourceVersion !== inventory.sourceVersion ||
      ownershipFence.sourceHash !== inventory.sourceHash ||
      !TOKEN.test(ownershipFence.fencingToken || '') ||
      !inboundClaim?.ok || inboundClaim.authority !== ownershipFence.authority ||
      inboundClaim.actorId !== actorId ||
      inboundClaim.eventId !== ownershipFence.eventId ||
      inboundClaim.fencingToken !== ownershipFence.fencingToken ||
      inboundClaim.status !== 'PROCESSING') {
    return fail('HANDOVER_ATOMIC_OWNERSHIP_FENCE_REQUIRED');
  }

  return {
    ok: true,
    outcome: 'HANDOVER_READY_FOR_ATOMIC_COMMIT',
    actorId,
    journeyId: coreJourney.journeyId,
    source: inventory.source,
    sourceVersion: inventory.sourceVersion,
    sourceHash: inventory.sourceHash,
    continuityPolicyVersion: inventory.continuityPolicyVersion,
    fencingToken: ownershipFence.fencingToken,
    commitRequired: true,
    sideEffectsPerformed: false
  };
}
