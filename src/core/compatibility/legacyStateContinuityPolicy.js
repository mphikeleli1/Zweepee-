/**
 * Versioned policy for deciding what legacy checkpoint data may cross a
 * future Core ownership boundary. This module classifies; it never transfers.
 *
 * "preserve_reference" means retain only an opaque, actor-owned reference.
 * "revalidate" means fetch current authoritative data before use.
 * "discard_pending" means do not carry a pending selection/approval forward.
 * "manual_review" means retain ownership in the source domain until reconciled.
 */
export const LEGACY_CONTINUITY_POLICY_VERSION = 2;

const POLICIES = Object.freeze({
  'government.guidance': Object.freeze({
    defaultAction: 'manual_review',
    reason: 'Government journeys require current source validation and jurisdiction checks.',
    fields: Object.freeze({
      heavyweightJourney: 'manual_review',
      pendingDestinationClarification: 'discard_pending'
    })
  }),
  orchestration: Object.freeze({
    defaultAction: 'manual_review',
    reason: 'Orchestration references do not prove that the referenced task remains active.',
    fields: Object.freeze({
      pendingOrchestration: 'manual_review',
      activeOrchestrationTaskId: 'revalidate',
      lastCompletedHeavyweightJourney: 'preserve_reference',
      pendingBusinessOperationClarification: 'discard_pending'
    })
  }),
  'operations.recovery.review': Object.freeze({
    defaultAction: 'manual_review',
    reason: 'Blocked operations may belong to different domains and may have external side effects.',
    fields: Object.freeze({ blockedOperations: 'manual_review' })
  }),
  'journey.continuity': Object.freeze({
    defaultAction: 'manual_review',
    reason: 'Parked or active flow state must be reconciled against the owning domain store.',
    fields: Object.freeze({
      flow: 'manual_review',
      parkedFlow: 'manual_review',
      parkedSessionJourneys: 'manual_review'
    })
  }),
  'employment.candidate': Object.freeze({
    defaultAction: 'manual_review',
    reason: 'Candidate onboarding checkpoints require exact KV conversion, actor ownership, pending-work exclusion and sender-fenced transfer.',
    fields: Object.freeze({
      jobOnboardingActive: 'revalidate',
      parkedJobOnboarding: 'revalidate',
      pendingLeverQuestions: 'revalidate',
      pendingApplicationPack: 'revalidate',
      cvAwaiting: 'revalidate'
    })
  }),
  'employment.employer.review': Object.freeze({
    defaultAction: 'manual_review',
    reason: 'Employer registration is a separate legal/business identity and cannot become candidate state.',
    fields: Object.freeze({ employerRegistrationDraft: 'manual_review' })
  }),
  'google.workspace': Object.freeze({
    defaultAction: 'discard_pending',
    reason: 'Selections, drafts and pending actions require a fresh connected-account and permission check.',
    fields: Object.freeze({
      universalEmailDraft: 'manual_review',
      gmailInboxResults: 'discard_pending',
      selectedGmailMessage: 'discard_pending',
      workspaceDraft: 'manual_review',
      pendingUniversalExecution: 'discard_pending',
      pendingAgentExecution: 'discard_pending',
      driveBrowseDraft: 'discard_pending',
      driveManagementDraft: 'manual_review',
      driveFileResults: 'discard_pending',
      googleDocDraft: 'manual_review'
    })
  }),
  'commerce.restaurant': Object.freeze({
    defaultAction: 'revalidate',
    reason: 'Menus, availability and branch/catalogue references are time-sensitive.',
    fields: Object.freeze({
      restaurantMenuStep: 'discard_pending',
      restaurantMenuDraft: 'revalidate'
    })
  }),
  'commerce.food': Object.freeze({
    defaultAction: 'manual_review',
    reason: 'Cart, pricing, delivery, address and order state require authoritative reconciliation.',
    fields: Object.freeze({
      pendingPublicRestaurantBrand: 'discard_pending',
      pendingPublicBranchSelection: 'discard_pending',
      foodRecommendationPending: 'discard_pending',
      foodRecommendationAwaitingFoodType: 'discard_pending',
      foodRecommendationBudgetCents: 'preserve_reference',
      cart: 'revalidate',
      deliveryQuote: 'revalidate',
      pricing: 'revalidate',
      transactionId: 'manual_review',
      restaurantOrderId: 'manual_review',
      activeAddress: 'revalidate',
      step: 'manual_review'
    })
  })
});

export function classifyLegacyContinuityField(owner, field) {
  const policy = POLICIES[owner];
  if (!policy || !Object.prototype.hasOwnProperty.call(policy.fields, field)) {
    return { ok: false, code: 'LEGACY_CONTINUITY_FIELD_UNCLASSIFIED' };
  }
  return {
    ok: true,
    policyVersion: LEGACY_CONTINUITY_POLICY_VERSION,
    owner,
    field,
    action: policy.fields[field],
    reason: policy.reason
  };
}

export function getLegacyContinuityPolicy(owner) {
  const policy = POLICIES[owner];
  if (!policy) return null;
  return Object.freeze({
    policyVersion: LEGACY_CONTINUITY_POLICY_VERSION,
    owner,
    defaultAction: policy.defaultAction,
    reason: policy.reason,
    fields: Object.freeze({ ...policy.fields })
  });
}
