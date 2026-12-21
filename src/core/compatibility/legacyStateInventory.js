import { classifyLegacyContinuityField, LEGACY_CONTINUITY_POLICY_VERSION } from './legacyStateContinuityPolicy.js';

/**
 * Read-only inventory of legacy conversational checkpoints.
 *
 * This module identifies ownership without copying legacy values into Core
 * task/journey payloads. Existing D1/KV/domain stores remain authoritative.
 */
const FIELD_OWNERS = Object.freeze({
  'government.guidance': ['heavyweightJourney', 'pendingDestinationClarification'],
  'orchestration': ['pendingOrchestration', 'activeOrchestrationTaskId', 'lastCompletedHeavyweightJourney', 'pendingBusinessOperationClarification'],
  'operations.recovery.review': ['blockedOperations'],
  'journey.continuity': ['flow', 'parkedFlow', 'parkedSessionJourneys'],
  'employment.candidate': ['jobOnboardingActive', 'parkedJobOnboarding', 'pendingLeverQuestions', 'pendingApplicationPack', 'cvAwaiting'],
  'employment.employer.review': ['employerRegistrationDraft'],
  'google.workspace': ['universalEmailDraft', 'gmailInboxResults', 'selectedGmailMessage', 'workspaceDraft', 'pendingUniversalExecution', 'pendingAgentExecution', 'driveBrowseDraft', 'driveManagementDraft', 'driveFileResults', 'googleDocDraft'],
  'commerce.restaurant': ['restaurantMenuStep', 'restaurantMenuDraft'],
  'commerce.food': ['pendingPublicRestaurantBrand', 'pendingPublicBranchSelection', 'foodRecommendationPending', 'foodRecommendationAwaitingFoodType', 'foodRecommendationBudgetCents', 'cart', 'deliveryQuote', 'pricing', 'transactionId', 'restaurantOrderId', 'activeAddress', 'step']
});

const OWNER_BY_FIELD = new Map(
  Object.entries(FIELD_OWNERS).flatMap(([owner, fields]) => fields.map((field) => [field, owner]))
);

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Returns metadata only: never returns field values or the raw checkpoint.
 * Unknown fields are surfaced rather than silently dropped.
 */
export async function inventoryLegacySnapshot(snapshot) {
  if (!snapshot?.ok || !snapshot.state || typeof snapshot.state !== 'object' || Array.isArray(snapshot.state)) {
    return { ok: false, code: 'LEGACY_SNAPSHOT_REQUIRED' };
  }
  const keys = Object.keys(snapshot.state).sort();
  const groups = [];
  for (const [owner, fields] of Object.entries(FIELD_OWNERS)) {
    const present = fields.filter((field) => Object.prototype.hasOwnProperty.call(snapshot.state, field));
    if (!present.length) continue;
    const continuity = present.map((field) => classifyLegacyContinuityField(owner, field));
    if (continuity.some((item) => !item.ok)) {
      return { ok: false, code: 'LEGACY_CONTINUITY_POLICY_INCOMPLETE', owner };
    }
    groups.push({
      owner,
      fields: present,
      fieldCount: present.length,
      continuity: continuity.map((item) => ({ field: item.field, action: item.action }))
    });
  }
  const unknownFields = keys.filter((field) => !OWNER_BY_FIELD.has(field));
  return {
    ok: true,
    source: snapshot.source,
    actorId: snapshot.actorId,
    sourceVersion: snapshot.sourceVersion,
    sourceHash: typeof snapshot.sourcePayload === 'string' ? await sha256(snapshot.sourcePayload) : null,\n    continuityPolicyVersion: LEGACY_CONTINUITY_POLICY_VERSION,
    totalFields: keys.length,
    groups,
    unknownFields,
    requiresReview: keys.length > 0,
    migrationReady: false
  };
}
