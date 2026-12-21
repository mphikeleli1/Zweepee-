import { classifyLegacyContinuityField } from './legacyStateContinuityPolicy.js';

/**
 * Produces a fail-closed, value-preserving handover plan from a legacy
 * checkpoint inventory. This is a planner only: it never writes either store.
 *
 * Manual-review fields keep the legacy journey authoritative. The planner
 * never guesses how domain-owned state should be reconstructed.
 */
const ALLOWED = new Set(['preserve_reference', 'revalidate', 'discard_pending', 'manual_review']);
const AUTOMATIC = new Set(['revalidate', 'discard_pending']);

export function planLegacyJourneyHandover(inventory) {
  if (!inventory || inventory.ok !== true ||
      inventory.source !== 'mrai_journey_state' ||
      typeof inventory.actorId !== 'string' || !inventory.actorId.trim() ||
      !Number.isSafeInteger(inventory.sourceVersion) || inventory.sourceVersion < 0 ||
      !/^[a-f0-9]{64}$/.test(inventory.sourceHash || '') ||
      !Number.isSafeInteger(inventory.continuityPolicyVersion) ||
      inventory.migrationReady !== false ||
      !Array.isArray(inventory.groups) ||
      !Array.isArray(inventory.unknownFields)) {
    return { ok: false, code: 'LEGACY_HANDOVER_INVENTORY_INVALID' };
  }
  if (inventory.unknownFields.length) {
    return { ok: false, code: 'LEGACY_HANDOVER_UNKNOWN_FIELDS', fields: inventory.unknownFields };
  }

  const seen = new Set();
  const actions = [];
  for (const group of inventory.groups) {
    if (!group || typeof group.owner !== 'string' ||
        !Array.isArray(group.fields) || !Array.isArray(group.continuity) ||
        group.continuity.length !== group.fieldCount ||
        group.fields.length !== group.fieldCount) {
      return { ok: false, code: 'LEGACY_HANDOVER_POLICY_INCOMPLETE' };
    }
    for (const item of group.continuity) {
      const expected = item && classifyLegacyContinuityField(group.owner, item.field);
      if (!item || typeof item.field !== 'string' || !item.field ||
          !ALLOWED.has(item.action) || !expected?.ok ||
          expected.action !== item.action || !group.fields.includes(item.field) ||
          seen.has(item.field)) {
        return { ok: false, code: 'LEGACY_HANDOVER_POLICY_INCOMPLETE' };
      }
      seen.add(item.field);
      actions.push(Object.freeze({
        owner: group.owner,
        field: item.field,
        action: item.action
      }));
    }
  }

  if (actions.length === 0) {
    return { ok: false, code: 'LEGACY_HANDOVER_NO_TRANSFERABLE_STATE' };
  }

  const review = actions.filter((item) => !AUTOMATIC.has(item.action));
  if (review.length) {
    return {
      ok: false,
      code: 'LEGACY_HANDOVER_REQUIRES_DOMAIN_REVIEW',
      fields: review.map((item) => item.field)
    };
  }

  return Object.freeze({
    ok: true,
    outcome: 'LEGACY_HANDOVER_PLAN_READY',
    actorId: inventory.actorId,
    source: inventory.source,
    sourceVersion: inventory.sourceVersion,
    sourceHash: inventory.sourceHash,
    continuityPolicyVersion: inventory.continuityPolicyVersion,
    actions: Object.freeze(actions),
    automaticTransferAllowed: true,
    writesPerformed: false
  });
}
