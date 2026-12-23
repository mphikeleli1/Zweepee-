/**
 * Core 2.0 runtime composition root.
 *
 * This composes the shared Core 2.0 service adapters over the isolated Core
 * D1 store. The Worker reaches this runtime through guarded/special bridge
 * routes today; universal WhatsApp ingress cutover remains a separate,
 * owner-approved step.
 */
import { createD1JourneyStore } from './journeys/d1JourneyStore.js';
import { createD1TaskStore } from './tasks/d1TaskStore.js';
import { createCoreRecordKeyRing } from './persistence/recordEncryption.js';
import { createD1InboundEventStore } from './orchestration/d1InboundEventStore.js';
import { createCapabilityRegistry, DEFAULT_CAPABILITY_REGISTRY } from './planning/capabilityRegistry.js';
import { coordinateInboundMessage, dispatchPlannedTasks } from './orchestration/inboundCoordinator.js';
import { buildAssistantOperatingDashboard } from './orchestration/assistantOperatingDashboard.js';
import { interruptJourney, getJourney } from './journeys/journeyManager.js';
import { getTask, transitionTask, transitionTaskWithResponse } from './tasks/taskManager.js';
import { createEmploymentTaskAdapter } from './adapters/employmentTaskAdapter.js';
import { createWorkLifeTaskAdapter, resolveWorkLifeAnswerSchema } from './adapters/workLifeTaskAdapter.js';
import { createTenderTaskAdapter, resolveTenderAnswerSchema } from './adapters/tenderTaskAdapter.js';
import { createEtendersOcdsClient } from './procurement/etendersOcdsClient.js';
import { attachTenderDocument as attachTenderDocumentToVault, buildTenderDocumentPayloadHash, TENDER_DOCUMENT_ATTACHMENT_ACTION, TENDER_DOCUMENT_ATTACHMENT_PURPOSE } from './procurement/tenderDocumentAttachment.js';
import { createEmploymentApplicationSubmissionCoordinator } from './adapters/employmentApplicationSubmissionCoordinator.js';
import { EmploymentCandidateJourneyCoordinator } from './adapters/employmentCandidateJourneyCoordinator.js';
import { CoreJobSeekerOnboardingCoordinator } from './adapters/jobSeekerOnboardingCoordinator.js';
import { createD1ApprovalStore } from './policy/d1ApprovalStore.js';
import { createD1ConsentEvidenceStore } from './policy/d1ConsentEvidenceStore.js';
import { recordConsent, verifyConsent, revokeConsent } from './policy/consentEvidence.js';
import { createApproval, getApproval, consumeApproval, revokeApproval } from './policy/approvalManager.js';
import { prepareCoreAction, executeCoreAction } from './execution/executionGateway.js';
import { issueVerifiedCompletionEvidence } from './execution/completionEvidence.js';
import { validateTaskExecutionRequest } from './execution/taskExecutionRequest.js';
import { createPublicClickCollectTaskAdapter, resolvePublicClickCollectAnswerSchema } from './adapters/publicClickCollectTaskAdapter.js';
import { createGroundTransportQuoteTaskAdapter, resolveGroundTransportAnswerSchema } from './adapters/groundTransportQuoteTaskAdapter.js';
import { createTradesTaskAdapter, resolveTradesIntakeAnswerSchema } from './adapters/tradesTaskAdapter.js';
import { createD1TradesProviderStore } from './commerce/d1TradesProviderStore.js';
import { createD1TradesJobStore } from './commerce/d1TradesJobStore.js';
import { createD1TradesJobLifecycleStore } from './commerce/d1TradesJobLifecycleStore.js';
import { createTradesProviderVerificationService } from './commerce/tradesProviderVerificationService.js';
import { createTradesAuthorityVerificationProvider } from './commerce/tradesAuthorityVerificationProvider.js';

import { createSaServicePreparationTaskAdapter, resolveSaServicePreparationAnswerSchema } from './adapters/saServicePreparationTaskAdapter.js';
import { createLegalNavigationTaskAdapter, resolveLegalNavigationAnswerSchema } from './adapters/legalNavigationTaskAdapter.js';
import { createTravelPreparationTaskAdapter, resolveTravelPreparationAnswerSchema } from './adapters/travelPreparationTaskAdapter.js';
import { createHealthNavigationTaskAdapter, resolveHealthNavigationAnswerSchema } from './adapters/healthNavigationTaskAdapter.js';
import { createInsuranceNavigationTaskAdapter, resolveInsuranceNavigationAnswerSchema } from './adapters/insuranceNavigationTaskAdapter.js';
import { createMarketplacePreparationTaskAdapter, resolveMarketplacePreparationAnswerSchema } from './adapters/marketplacePreparationTaskAdapter.js';
import { resolveEmploymentOnboardingAnswerSchema } from './adapters/employmentOnboardingJourney.js';
import { resolveApplicationPackAnswerSchema } from './adapters/applicationPackJourney.js';
import { createLegacyStateReader } from './compatibility/legacyStateReader.js';
import { createLegacyFoodStateStore } from './compatibility/legacyFoodStateStore.js';
import { createLegacyFoodOrderStore } from './compatibility/legacyFoodOrderStore.js';
import { inventoryLegacySnapshot } from './compatibility/legacyStateInventory.js';
import { coordinateTypedInboundEvent } from './transport/typedInboundCoordinator.js';
import { createOwnershipGuardedD1, createOwnershipGuardedKV } from './transport/ownershipGuardedDatabase.js';
import { createTaskApprovalButtonAdapter } from './transport/taskApprovalButtonAdapter.js';
import { createCandidateCvReviewButtonAdapter } from './transport/candidateCvReviewButtonAdapter.js';
import { createMarketplacePublicationButtonAdapter } from './transport/marketplacePublicationButtonAdapter.js';
import { createMarketplaceEnquiryButtonAdapter } from './transport/marketplaceEnquiryButtonAdapter.js';
import { createMarketplaceEnquiryReplyButtonAdapter } from './transport/marketplaceEnquiryReplyButtonAdapter.js';
import { createMarketplaceListingStatusButtonAdapter } from './transport/marketplaceListingStatusButtonAdapter.js';
import { createD1ResponseOutbox } from './transport/d1ResponseOutbox.js';
import { createD1WhatsAppActorLinkStore } from './identity/d1WhatsAppActorLinkStore.js';
import { createTradesNotificationQueue } from './commerce/tradesNotificationQueue.js';
import { createUniversalMerchantOrderStore } from './commerce/universalMerchantOrderStore.js';
import { createD1MarketplaceStore } from './commerce/d1MarketplaceStore.js';
import { createUniversalMerchantOrderApprovalAdapter } from './transport/universalMerchantOrderApprovalAdapter.js';
import { createUniversalMerchantCollectionConfirmationAdapter } from './transport/universalMerchantCollectionConfirmationAdapter.js';
import { createUniversalMerchantPaymentCoordinator } from './commerce/universalMerchantPaymentCoordinator.js';
import { createUniversalMerchantRefundCoordinator } from './commerce/universalMerchantRefundCoordinator.js';
import { createUniversalMerchantCheckoutCoordinator } from './commerce/universalMerchantCheckoutCoordinator.js';
import { createUniversalMerchantCourierCoordinator } from './commerce/universalMerchantCourierCoordinator.js';
import { settleVerifiedFoodOrder } from './commerce/foodPaymentSettlement.js';
import { createD1EducationStore } from '../education/d1EducationStore.js';
import { validateProfessionalProfile, resolveProfessionalContext, buildProfessionalTaskContext, proposeProfessionalAdaptation } from './profession/professionalContext.js';
import { createSchoolAdmissionsTaskAdapter, resolveSchoolAdmissionsAnswerSchema } from './adapters/schoolAdmissionsTaskAdapter.js';
import { createProfessionalWorkTaskAdapter } from './adapters/professionalWorkTaskAdapter.js';
import { createProfessionalProfileService } from './profession/professionalProfileService.js';
import { createD1ProfessionalProfileStore } from './profession/d1ProfessionalProfileStore.js';
import { createProfessionalAuthorityService } from './profession/professionalAuthorityService.js';
import { createProfessionalNativeTools } from './profession/professionalNativeTools.js';
import { createProfessionalExternalToolGateway } from './profession/professionalExternalToolGateway.js';
import { createProfessionalToolRegistry } from './profession/professionalToolRegistry.js';
import { createProfessionalVaultAccessAuthorizer } from './profession/professionalVaultAccess.js';
import { createVaultPinGuard } from '../vault/vaultPinGuard.js';
import { createEncryptedVaultStore } from '../vault/encryptedVaultStore.js';
import { createProfessionalClientIntakeTokenStore } from './profession/professionalClientIntakeTokenStore.js';

export function createCoreV2Runtime({ env, deliverApplicationPack, deliverCandidateCv, deliverCandidateCvReviewButton, verifiedWhatsAppPhone = null, executionService = null, capabilityAdapters = {}, modalityAdapters = {}, modalityAdapterContext = {}, interpretInbound = null, assertWriteOwnership = null, inboundEventStore = null, previewOnly = false, merchantPaymentAdapter = null, merchantOrderAdapter = null, merchantCourierAdapter = null, authorizeMerchantRefundReview = null, resolveProfessionalWorkContext = null, professionalProfileStore = null, professionalAuthorityProvider = null, tradesProviderVerificationProvider = null, tradesAuthorityVerificationDependencies = null, professionalExternalToolProviders = {}, authorizeProfessionalExternalToolAction = null, professionalVaultStore = null, authorizeProfessionalVaultAccess = null, professionalVaultPinGuard = null, verifyProfessionalVaultConsent = null, verifyProfessionalVaultActionApproval = null, resolveProfessionalVaultOwner = null, professionalClientIntakeTokenStore = null, professionalClientWhatsAppIdentityStore = null, queueTradesNotification = null, employmentApplicationProvider = null } = {}) {
  // Core-owned journey/task/approval state must use a separately provisioned
  // D1 binding. Never fall back to the Worker's production DB binding.
  const rawDb = env?.CORE_DB;
  if (!rawDb || typeof rawDb.prepare !== 'function' || typeof rawDb.batch !== 'function') {
    throw new TypeError('Core 2.0 requires a separately provisioned CORE_DB D1 binding; env.DB is not an acceptable fallback');
  }
  // D1 binding presence alone does not prove physical database separation.
  // This explicit operator attestation must remain unset until Cloudflare's
  // Worker DB and Core DB IDs have been checked and confirmed different.
  if (env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') {
    throw new TypeError('Core 2.0 is disabled until CORE_DB_ISOLATION_CONFIRMED=true after verifying distinct Worker and Core D1 database IDs');
  }
  if (!env?.AI || typeof env.AI.run !== 'function') {
    throw new TypeError('Core 2.0 requires the configured Workers AI binding');
  }
  if (typeof previewOnly !== 'boolean') throw new TypeError('Core 2.0 previewOnly must be a boolean');
  if (queueTradesNotification !== null && typeof queueTradesNotification !== 'function') {
    throw new TypeError('Core 2.0 queueTradesNotification must be a trusted queue function');
  }
  if (interpretInbound !== null && typeof interpretInbound !== 'function') {
    throw new TypeError('Core 2.0 interpretInbound must be a validated interpreter function');
  }
  if (resolveProfessionalWorkContext !== null && typeof resolveProfessionalWorkContext !== 'function') {
    throw new TypeError('Core 2.0 resolveProfessionalWorkContext must be a trusted actor-scoped resolver');
  }
  if (assertWriteOwnership !== null && typeof assertWriteOwnership !== 'function') {
    throw new TypeError('Core 2.0 assertWriteOwnership must be a function');
  }
  // Fence each D1 operation, not only the bridge entrypoint. A sender lease
  // can be lost while Core is awaiting interpretation or adapter work.
  const db = assertWriteOwnership
    ? createOwnershipGuardedD1(rawDb, assertWriteOwnership)
    : rawDb;
  const educationDbBinding = env?.EDUCATION_DB || null;
  const educationEncryptionKey = env?.EDUCATION_DATA_ENCRYPTION_KEY || null;
  if (Boolean(educationDbBinding) !== Boolean(educationEncryptionKey)) {
    throw new TypeError('Core 2.0 education requires both EDUCATION_DB and EDUCATION_DATA_ENCRYPTION_KEY; education remains unavailable until both are configured');
  }
  const educationDb = educationDbBinding && assertWriteOwnership
    ? createOwnershipGuardedD1(educationDbBinding, assertWriteOwnership)
    : educationDbBinding;
  const educationStore = educationDb
    ? createD1EducationStore(educationDb, educationEncryptionKey)
    : null;

  // Core task/journey records are encrypted whenever the server-side key ring
  // is configured. WorkLife writes are rejected by the stores without it.
  const activeRecordKey = env?.CORE_RECORD_ENCRYPTION_KEY || null;
  if (activeRecordKey !== null && (typeof activeRecordKey !== 'string' || activeRecordKey.length < 32)) {
    throw new TypeError('CORE_RECORD_ENCRYPTION_KEY must contain at least 32 characters');
  }
  const activeRecordKeyVersion = env?.CORE_RECORD_ENCRYPTION_KEY_VERSION || 'v1';
  let priorRecordKeys = {};
  try {
    priorRecordKeys = env?.CORE_RECORD_ENCRYPTION_PREVIOUS_KEYS_JSON
      ? JSON.parse(env.CORE_RECORD_ENCRYPTION_PREVIOUS_KEYS_JSON) : {};
  } catch (_) {
    throw new TypeError('CORE_RECORD_ENCRYPTION_PREVIOUS_KEYS_JSON must be a valid JSON object');
  }
  if (!priorRecordKeys || typeof priorRecordKeys !== 'object' || Array.isArray(priorRecordKeys)) {
    throw new TypeError('CORE_RECORD_ENCRYPTION_PREVIOUS_KEYS_JSON must be a JSON object');
  }
  if (!activeRecordKey && Object.keys(priorRecordKeys).length) {
    throw new TypeError('A current CORE_RECORD_ENCRYPTION_KEY is required when prior keys are configured');
  }
  const coreRecordKeyRing = activeRecordKey ? createCoreRecordKeyRing({
    activeKeyVersion: activeRecordKeyVersion,
    keys: { ...priorRecordKeys, [activeRecordKeyVersion]: activeRecordKey }
  }) : null;
  const journeyStore = createD1JourneyStore(db, { keyRing: coreRecordKeyRing });
  const taskStore = createD1TaskStore(db, { keyRing: coreRecordKeyRing });
  const resolvedProfessionalProfileStore = professionalProfileStore || createD1ProfessionalProfileStore(db);
  const professionalProfiles = createProfessionalProfileService({ store: resolvedProfessionalProfileStore });
  const vaultPinGuard = professionalVaultPinGuard || (
    env?.DB?.prepare && env?.VAULT_DATA_ENCRYPTION_KEY
      ? createVaultPinGuard({ db: env.DB, encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY })
      : null
  );
  const vaultStore = professionalVaultStore || (
    env?.DB?.prepare && env?.MRAI_VAULT_BUCKET && env?.VAULT_DATA_ENCRYPTION_KEY
      ? createEncryptedVaultStore({
          db: env.DB, bucket: env.MRAI_VAULT_BUCKET,
          encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY
        })
      : null
  );
  const vaultAccessAuthorizer = authorizeProfessionalVaultAccess || createProfessionalVaultAccessAuthorizer({
    pinGuard: vaultPinGuard,
    verifyConsent: verifyProfessionalVaultConsent,
    verifyActionApproval: verifyProfessionalVaultActionApproval,
    resolveVaultOwner: resolveProfessionalVaultOwner
  });
  const professionalAuthority = professionalAuthorityProvider
    ? createProfessionalAuthorityService({ provider: professionalAuthorityProvider })
    : null;
  const resolveProfessionalContextForActor = resolveProfessionalWorkContext || (professionalProfiles
    ? async ({ actorId, message }) => {
        const resolved = await professionalProfiles.resolve({ actorId, task: { purpose: message } });
        // A user who has not created a professional profile must still be able
        // to use every other mrAI capability. Profile absence is not a system error.
        if (!resolved.ok && resolved.code === 'PROFESSIONAL_PROFILE_NOT_CONFIGURED') return null;
        return resolved;
      }
    : null);
  if (inboundEventStore !== null && (!inboundEventStore ||
      typeof inboundEventStore.claim !== 'function' ||
      typeof inboundEventStore.recordPreparedResult !== 'function' ||
      typeof inboundEventStore.complete !== 'function' ||
      typeof inboundEventStore.markRecoveryRequired !== 'function')) {
    throw new TypeError('Core 2.0 inboundEventStore must implement claim(), complete() and markRecoveryRequired()');
  }
  const eventStore = inboundEventStore || createD1InboundEventStore(db);
  const approvalStore = createD1ApprovalStore(db);
  const consentStore = createD1ConsentEvidenceStore(db);
  const responseOutbox = createD1ResponseOutbox(db, { encryptionSecret: env?.CORE_RESPONSE_OUTBOX_ENCRYPTION_KEY || null });
  // Cross-party Trades notices use the existing verified WhatsApp actor-link
  // store and the Core durable response outbox. Unlinked recipients fail closed.
  const tradesActorLinkStore = env?.DB?.prepare
    ? createD1WhatsAppActorLinkStore(env.DB) : null;
  const durableTradesNotificationQueue = tradesActorLinkStore
    ? createTradesNotificationQueue({ actorLinkStore: tradesActorLinkStore, responseOutbox })
    : null;
  const tradesNotificationHandler = queueTradesNotification ||
    (durableTradesNotificationQueue
      ? (input) => durableTradesNotificationQueue.queueForTaskResult(input)
      : null);
  const universalMerchantOrders = createUniversalMerchantOrderStore(db);
  const universalMerchantPayments = createUniversalMerchantPaymentCoordinator({
    orderStore: universalMerchantOrders, paymentAdapter: merchantPaymentAdapter, assertWriteOwnership
  });
  const refundReviewAuthority = authorizeMerchantRefundReview || (async ({ actorId, refundId, reviewerId, role, now = Date.now() } = {}) => {
    if (typeof actorId !== 'string' || !actorId.trim() ||
        typeof refundId !== 'string' || !refundId.trim() ||
        typeof reviewerId !== 'string' || !reviewerId.trim() ||
        !['MERCHANT_REFUND_APPROVER','INDEPENDENT_REFUND_REVIEWER'].includes(role)) return false;
    const grant = await db.prepare(`SELECT 1 AS allowed
      FROM core_v2_merchant_refunds r
      JOIN core_v2_merchant_orders o ON o.order_id=r.order_id
      JOIN core_v2_merchant_refund_reviewers v
        ON v.merchant_id=o.merchant_id AND v.actor_id=? AND v.role=?
      WHERE r.refund_id=? AND r.actor_id=? AND v.status='ACTIVE'
        AND (v.expires_at IS NULL OR v.expires_at>?)
      LIMIT 1`).bind(reviewerId,role,refundId,actorId,now).first();
    return !!grant?.allowed;
  });
  const universalMerchantRefunds = createUniversalMerchantRefundCoordinator({
    orderStore: universalMerchantOrders, paymentAdapter: merchantPaymentAdapter,
    authorizeRefundReview: refundReviewAuthority, assertWriteOwnership
  });
  const universalMerchantCheckout = createUniversalMerchantCheckoutCoordinator({
    orderStore: universalMerchantOrders, merchantAdapter: merchantOrderAdapter, assertWriteOwnership
  });
  const universalMerchantCourier = createUniversalMerchantCourierCoordinator({
    orderStore: universalMerchantOrders, courierAdapter: merchantCourierAdapter, assertWriteOwnership
  });
  const merchantOrderApprovalAdapter = createUniversalMerchantOrderApprovalAdapter({
    approvalStore, orderStore: universalMerchantOrders, assertWriteOwnership
  });
  const merchantCollectionConfirmationAdapter = createUniversalMerchantCollectionConfirmationAdapter({
    orderStore: universalMerchantOrders, assertWriteOwnership
  });
  async function completeTaskAndQueueResponse({ actorId, task, patch, source, deliveryContext, now }) {
    if (!deliveryContext || !['GREEN_API', 'META_WEBHOOK'].includes(deliveryContext.provider) ||
        typeof deliveryContext.inboundEventId !== 'string' ||
        !/^\d{7,15}$/.test(deliveryContext.recipient || '')) {
      return { ok: false, code: 'AUTHENTICATED_RESPONSE_DELIVERY_CONTEXT_REQUIRED' };
    }
    const prepared = await responseOutbox.prepare({
      actorId, provider: deliveryContext.provider,
      inboundEventId: deliveryContext.inboundEventId,
      taskId: task.taskId, executionId: task.executionId,
      recipient: deliveryContext.recipient,
      responseText: 'Your request has been completed successfully.'
    }, now);
    if (!prepared.ok) return prepared;
    return transitionTaskWithResponse(taskStore, {
      actorId, taskId: task.taskId, expectedVersion: task.version,
      nextStatus: 'COMPLETED', patch, source, response: prepared.record
    }, now);
  }

  // Legacy journey checkpoints remain Worker-DB-owned until an explicit
  // cross-database handover completes. Never read or write them through CORE_DB.
  const legacyStateDb = env?.DB?.prepare ? env.DB : null;
  const fencedLegacyStateDb = legacyStateDb && assertWriteOwnership
    ? createOwnershipGuardedD1(legacyStateDb, assertWriteOwnership)
    : null;
  // Candidate profiles, CV/application records and their existing consent
  // evidence remain in the Worker employment domain database during cutover.
  // Core owns the task/journey lifecycle; every employment-domain D1 operation
  // is still fenced by the same sender lease.
  const employmentDomainDb = fencedLegacyStateDb;
  // The inventory reader is read-only. The food CAS writer is available only
  // when the Worker's live sender fence can guard every read and write.
  const legacyStateReader = legacyStateDb ? createLegacyStateReader(legacyStateDb) : null;
  const legacyFoodStateStore = fencedLegacyStateDb
    ? createLegacyFoodStateStore(fencedLegacyStateDb)
    : null;
  const legacyFoodOrderStore = fencedLegacyStateDb
    ? createLegacyFoodOrderStore(fencedLegacyStateDb)
    : null;
  const employmentCandidateJourney = fencedLegacyStateDb
    ? new EmploymentCandidateJourneyCoordinator(fencedLegacyStateDb, { aiEnv:env })
    : null;
  const guardedEmploymentUsersKv = env?.USERS_KV && assertWriteOwnership
    ? createOwnershipGuardedKV(env.USERS_KV, assertWriteOwnership)
    : null;
  const jobSeekerOnboarding = guardedEmploymentUsersKv
    ? new CoreJobSeekerOnboardingCoordinator(guardedEmploymentUsersKv)
    : null;
  const employment = createEmploymentTaskAdapter({
    db:employmentDomainDb, journeyStore, taskStore, env, approvalStore, assertWriteOwnership, verifiedWhatsAppPhone, deliverApplicationPack, deliverCandidateCv, deliverCandidateCvReviewButton
  });
  // Core owns application submission/recovery; the existing Lever adapter is
  // injected only as the external provider connection. The coordinator writes
  // the preserved Worker employment records through the same sender fence.
  if (employmentApplicationProvider && (!fencedLegacyStateDb || !assertWriteOwnership)) {
    throw new TypeError('Core employment submission requires the existing Worker employment D1 behind an active ownership fence');
  }
  const employmentApplicationSubmission = employmentApplicationProvider
    ? createEmploymentApplicationSubmissionCoordinator({
        db:fencedLegacyStateDb, provider:employmentApplicationProvider, assertWriteOwnership
      })
    : null;
  // Food menu access is an explicit read-only compatibility dependency on the existing commerce DB.
  // Core task/journey/approval state remains exclusively in CORE_DB.
  const publicMerchantDelivery = createPublicClickCollectTaskAdapter({
    taskStore, journeyStore, env, commerceDb: env?.DB, universalMerchantOrders,
    capabilityId: 'commerce.retail',
    capabilityIds: ['commerce.food', 'commerce.retail'],
    supportedIntents: ['FOOD_GROCERY_ORDER', 'RETAIL_SHOPPING']
  });
  const groundTransportQuotes = createGroundTransportQuoteTaskAdapter({ taskStore, journeyStore, env });
  const tradesProviderStore = createD1TradesProviderStore(db);
  const tradesJobStore = createD1TradesJobStore(db);
  const tradesJobLifecycleStore = createD1TradesJobLifecycleStore(db);
  const tradesTrustProvider = tradesProviderVerificationProvider || (tradesAuthorityVerificationDependencies
    ? createTradesAuthorityVerificationProvider(tradesAuthorityVerificationDependencies)
    : null);
  const tradesProviderVerification = createTradesProviderVerificationService({ db, provider: tradesTrustProvider });
  const saServicePreparation = createSaServicePreparationTaskAdapter({ taskStore, journeyStore });
  const workLife = createWorkLifeTaskAdapter({ taskStore, journeyStore });
  const tenderSearchClient = createEtendersOcdsClient();
  const publicTenders = createTenderTaskAdapter({ taskStore, journeyStore, tenderSearchClient });
  const marketplaceStore = createD1MarketplaceStore(db, approvalStore);
  const marketplacePreparation = createMarketplacePreparationTaskAdapter({ taskStore, journeyStore, marketplaceStore });
  const legalNavigation = createLegalNavigationTaskAdapter({ taskStore, journeyStore });
  const travelPreparation = createTravelPreparationTaskAdapter({ taskStore, journeyStore });
  const healthNavigation = createHealthNavigationTaskAdapter({ taskStore, journeyStore });
  const insuranceNavigation = createInsuranceNavigationTaskAdapter({ taskStore, journeyStore });
  const schoolAdmissions = createSchoolAdmissionsTaskAdapter({ taskStore, journeyStore, educationStore });
  const professionalNativeTools = createProfessionalNativeTools();
  const professionalExternalTools = createProfessionalExternalToolGateway({
    providers: professionalExternalToolProviders,
    authorizeAction: authorizeProfessionalExternalToolAction
  });
  const professionalToolRegistry = createProfessionalToolRegistry({
    nativeTools: professionalNativeTools,
    externalTools: professionalExternalTools
  });
  const searchProfessionalResearch = async ({ actorId, query, jurisdiction = null, topic = null,
    providerId = null, toolId = null, limit = 10 } = {}) => {
    const discovery = await professionalToolRegistry.list({ actorId });
    if (!discovery.ok) return discovery;
    let candidates = discovery.tools.filter((item) =>
      item.kind === 'CONNECTED_EXTERNAL' && item.category === 'RESEARCH' &&
      item.readOnly === true && item.requiresApproval === false);
    if (providerId) candidates = candidates.filter((item) => item.providerId === providerId);
    if (toolId) candidates = candidates.filter((item) => item.toolId === toolId);
    if (!candidates.length) {
      return { ok: false, code: 'PROFESSIONAL_RESEARCH_PROVIDER_NOT_CONNECTED',
        sourceStatuses: discovery.connections || [] };
    }

    // Research is federated across every eligible connected read-only source.
    // A failed source must not erase successful results from other sources.
    const outcomes = await Promise.allSettled(candidates.map(async (selected) => {
      const invoked = await professionalToolRegistry.run({
        actorId, providerId: selected.providerId, toolId: selected.toolId,
        input: { query, jurisdiction, topic, limit }
      });
      if (!invoked.ok) return { ok: false, providerId: selected.providerId,
        toolId: selected.toolId, code: invoked.code || 'PROVIDER_SEARCH_FAILED' };
      if (!invoked.result || !Array.isArray(invoked.result.results)) {
        return { ok: false, providerId: selected.providerId,
          toolId: selected.toolId, code: 'PROFESSIONAL_RESEARCH_PROVIDER_RESULT_INVALID' };
      }
      return { ok: true, providerId: selected.providerId, toolId: selected.toolId,
        providerReceipt: invoked.providerReceipt || null, results: invoked.result.results };
    }));

    const sourceStatuses = [];
    const collected = [];
    for (let index = 0; index < outcomes.length; index += 1) {
      const outcome = outcomes[index];
      const selected = candidates[index];
      const value = outcome.status === 'fulfilled' ? outcome.value : {
        ok: false, providerId: selected.providerId, toolId: selected.toolId,
        code: 'PROFESSIONAL_RESEARCH_PROVIDER_EXECUTION_FAILED'
      };
      if (!value.ok) {
        sourceStatuses.push({ providerId: selected.providerId, toolId: selected.toolId,
          status: 'SEARCH_FAILED', code: value.code || 'PROVIDER_SEARCH_FAILED',
          resultCount: 0, invalidResultCount: 0 });
        continue;
      }
      let invalidResultCount = 0;
      let acceptedResultCount = 0;
      for (const item of value.results) {
        const publishedAtValid = item?.publishedAt == null ||
          Number.isFinite(item.publishedAt) ||
          (typeof item.publishedAt === 'string' && Number.isFinite(Date.parse(item.publishedAt)));
        if (!item || typeof item !== 'object' || Array.isArray(item) ||
            typeof item.title !== 'string' || !item.title.trim() || item.title.length > 300 ||
            (item.url != null && (typeof item.url !== 'string' || item.url.length > 2000 ||
              !/^https?:\/\//i.test(item.url))) ||
            (item.publisher != null && (typeof item.publisher !== 'string' || item.publisher.length > 180)) ||
            (item.snippet != null && (typeof item.snippet !== 'string' || item.snippet.length > 4000)) ||
            (item.abstract != null && (typeof item.abstract !== 'string' || item.abstract.length > 8000)) ||
            (item.contentText != null && (typeof item.contentText !== 'string' || item.contentText.length > 12000)) ||
            (item.claims != null && (!Array.isArray(item.claims) || item.claims.length > 20 ||
              item.claims.some((claim) => !claim || typeof claim !== 'object' || Array.isArray(claim) ||
                typeof claim.claimKey !== 'string' || !claim.claimKey.trim() || claim.claimKey.length > 180 ||
                !['AFFIRMS', 'DENIES'].includes(claim.position) ||
                (claim.statement != null && (typeof claim.statement !== 'string' || claim.statement.length > 500))))) ||
            !publishedAtValid) {
          invalidResultCount += 1;
          continue;
        }
        acceptedResultCount += 1;
        collected.push({ ...item, sourceProviderId: selected.providerId,
          sourceToolId: selected.toolId });
      }
      sourceStatuses.push({ providerId: selected.providerId, toolId: selected.toolId,
        status: 'SEARCH_COMPLETED', resultCount: acceptedResultCount, invalidResultCount });
    }

    // Deduplicate repeated URLs while retaining every source that returned them.
    const unique = [];
    const byIdentity = new Map();
    for (const item of collected) {
      const identity = typeof item.url === 'string' && item.url.trim()
        ? item.url.trim().toLowerCase().replace(/#.*$/, '')
        : [String(item.title || '').trim().toLowerCase(),
          String(item.publisher || '').trim().toLowerCase()].join('|');
      if (!identity || identity === '|') continue;
      const existing = byIdentity.get(identity);
      if (existing) {
        if (!existing.sourceProviderIds.includes(item.sourceProviderId)) {
          existing.sourceProviderIds.push(item.sourceProviderId);
        }
        if (!existing.sourceToolIds.includes(item.sourceToolId)) {
          existing.sourceToolIds.push(item.sourceToolId);
        }
        if ((!existing.contentText || existing.contentText.length < (item.contentText || '').length) &&
            typeof item.contentText === 'string') existing.contentText = item.contentText;
        if (!Array.isArray(existing.claims)) existing.claims = [];
        for (const claim of Array.isArray(item.claims) ? item.claims : []) {
          if (!existing.claims.some((prior) => prior.claimKey === claim.claimKey &&
              prior.position === claim.position && prior.statement === claim.statement)) {
            existing.claims.push(claim);
          }
        }
        continue;
      }
      const merged = { ...item, sourceProviderIds: [item.sourceProviderId],
        sourceToolIds: [item.sourceToolId] };
      byIdentity.set(identity, merged);
      unique.push(merged);
    }
    return {
      ok: true, results: unique.slice(0, limit),
      sourceStatuses, searchedSourceCount: sourceStatuses.filter((item) =>
        item.status === 'SEARCH_COMPLETED').length,
      failedSourceCount: sourceStatuses.filter((item) =>
        item.status === 'SEARCH_FAILED').length,
      externalSearchPerformed: sourceStatuses.some((item) => item.status === 'SEARCH_COMPLETED')
    };
  };
  const searchTradesSuppliers = async ({ actorId, query, location, currency = 'ZAR', limit = 12,
    providerId = null, toolId = null } = {}) => {
    const discovery = await professionalToolRegistry.list({ actorId });
    if (!discovery.ok) return discovery;
    let candidates = discovery.tools.filter((item) =>
      item.kind === 'CONNECTED_EXTERNAL' && item.category === 'SUPPLIER' &&
      item.readOnly === true && item.requiresApproval === false);
    if (providerId) candidates = candidates.filter((item) => item.providerId === providerId);
    if (toolId) candidates = candidates.filter((item) => item.toolId === toolId);
    if (!candidates.length) return {
      ok: false, code: 'TRADES_SUPPLIER_DISCOVERY_NOT_CONNECTED',
      sourceStatuses: discovery.connections || [], sideEffects: false
    };

    // Federate every connected, read-only supplier source. A source failure or
    // malformed offer must not erase valid offers returned by other sources.
    const outcomes = await Promise.allSettled(candidates.map(async (selected) => {
      const invoked = await professionalToolRegistry.run({
        actorId, providerId: selected.providerId, toolId: selected.toolId,
        input: { query, location, currency, limit }
      });
      if (!invoked.ok) return { ok: false, providerId: selected.providerId,
        toolId: selected.toolId, code: invoked.code || 'SUPPLIER_SEARCH_FAILED' };
      if (!invoked.result || !Array.isArray(invoked.result.results)) {
        return { ok: false, providerId: selected.providerId,
          toolId: selected.toolId, code: 'TRADES_SUPPLIER_SOURCE_RESULT_INVALID' };
      }
      return { ok: true, providerId: selected.providerId, toolId: selected.toolId,
        providerReceipt: invoked.providerReceipt || null, results: invoked.result.results };
    }));

    const sourceStatuses = [];
    const collected = [];
    for (let index = 0; index < outcomes.length; index += 1) {
      const settled = outcomes[index];
      const selected = candidates[index];
      const source = settled.status === 'fulfilled' ? settled.value : {
        ok: false, providerId: selected.providerId, toolId: selected.toolId,
        code: 'TRADES_SUPPLIER_SOURCE_EXECUTION_FAILED'
      };
      if (!source.ok) {
        sourceStatuses.push({ providerId: selected.providerId, toolId: selected.toolId,
          status: 'SEARCH_FAILED', code: source.code || 'SUPPLIER_SEARCH_FAILED',
          resultCount: 0, invalidResultCount: 0 });
        continue;
      }
      let acceptedResultCount = 0;
      let invalidResultCount = 0;
      for (const item of source.results) {
        if (!item || typeof item !== 'object' || Array.isArray(item) ||
            typeof item.supplierName !== 'string' || !item.supplierName.trim() || item.supplierName.length > 180 ||
            typeof item.itemName !== 'string' || !item.itemName.trim() || item.itemName.length > 240 ||
            typeof item.price !== 'number' || !Number.isFinite(item.price) || item.price < 0 ||
            typeof item.currency !== 'string' || !/^[A-Z]{3}$/.test(item.currency) ||
            typeof item.unit !== 'string' || !item.unit.trim() || item.unit.length > 60 ||
            !['IN_STOCK', 'LIMITED', 'OUT_OF_STOCK', 'UNKNOWN'].includes(item.availabilityStatus) ||
            typeof item.sourceUrl !== 'string' || !/^https:\/\//i.test(item.sourceUrl) || item.sourceUrl.length > 2000 ||
            (item.specification != null && (typeof item.specification !== 'string' || item.specification.length > 1000)) ||
            (item.location != null && (typeof item.location !== 'string' || item.location.length > 180)) ||
            (item.deliveryEstimateDays != null && (!Number.isInteger(item.deliveryEstimateDays) || item.deliveryEstimateDays < 0 || item.deliveryEstimateDays > 365))) {
          invalidResultCount += 1;
          continue;
        }
        acceptedResultCount += 1;
        collected.push({ ...item, sourceProviderId: selected.providerId,
          sourceToolId: selected.toolId });
      }
      sourceStatuses.push({ providerId: selected.providerId, toolId: selected.toolId,
        status: 'SEARCH_COMPLETED', resultCount: acceptedResultCount, invalidResultCount });
    }

    // Collapse only exact duplicate offers. Keep every source attribution so
    // deduplication never hides which connected providers returned an offer.
    const results = [];
    const byIdentity = new Map();
    for (const item of collected) {
      const identity = [
        item.sourceUrl.trim().toLowerCase().replace(/#.*$/, ''),
        item.supplierName.trim().toLowerCase(), item.itemName.trim().toLowerCase(),
        String(item.specification || '').trim().toLowerCase(),
        item.currency, item.unit.trim().toLowerCase(), String(item.price)
      ].join('|');
      const existing = byIdentity.get(identity);
      if (existing) {
        if (!existing.sourceProviderIds.includes(item.sourceProviderId)) existing.sourceProviderIds.push(item.sourceProviderId);
        if (!existing.sourceToolIds.includes(item.sourceToolId)) existing.sourceToolIds.push(item.sourceToolId);
        continue;
      }
      const offer = { ...item, sourceProviderIds: [item.sourceProviderId],
        sourceToolIds: [item.sourceToolId] };
      byIdentity.set(identity, offer);
      results.push(offer);
    }
    const successfulSources = sourceStatuses.filter((item) => item.status === 'SEARCH_COMPLETED');
    if (!successfulSources.length) return {
      ok: false, code: 'TRADES_SUPPLIER_ALL_SOURCES_FAILED',
      sourceStatuses, searchedSourceCount: 0,
      failedSourceCount: sourceStatuses.length, externalSearchPerformed: false,
      sideEffects: false
    };
    return {
      ok: true, results: results.slice(0, limit), sourceStatuses,
      providerIds: [...new Set(successfulSources.map((item) => item.providerId))],
      toolIds: [...new Set(successfulSources.map((item) => item.toolId))],
      searchedSourceCount: successfulSources.length,
      failedSourceCount: sourceStatuses.filter((item) => item.status === 'SEARCH_FAILED').length,
      invalidResultCount: sourceStatuses.reduce((sum, item) => sum + item.invalidResultCount, 0),
      externalSearchPerformed: successfulSources.length > 0,
      sideEffects: false
    };
  };
  const professionalWork = createProfessionalWorkTaskAdapter({
    taskStore, nativeTools: professionalNativeTools, professionalToolRegistry, searchProfessionalResearch,
    professionalVaultStore: vaultStore, authorizeProfessionalVaultAccess: vaultAccessAuthorizer,
    professionalClientIntakeTokenStore, professionalClientWhatsAppIdentityStore, professionalProfiles
  });
  const trades = createTradesTaskAdapter({ taskStore, journeyStore, providerStore: tradesProviderStore,
    jobStore: tradesJobStore, jobLifecycleStore: tradesJobLifecycleStore, professionalWork, supplierDiscovery: { search: searchTradesSuppliers } });

  if (!modalityAdapters || typeof modalityAdapters !== 'object' || Array.isArray(modalityAdapters)) {
    throw new TypeError('Core 2.0 modalityAdapters must be a content-type map');
  }
  for (const [contentType, adapter] of Object.entries(modalityAdapters)) {
    if (!['BUTTON', 'LOCATION', 'AUDIO', 'DOCUMENT', 'IMAGE'].includes(contentType) ||
        !adapter || typeof adapter.handle !== 'function' || typeof adapter.reconcile !== 'function') {
      throw new TypeError('Core 2.0 modality adapter requires a supported content type plus deterministic handle() and reconcile()');
    }
  }
  if (!capabilityAdapters || typeof capabilityAdapters !== 'object' || Array.isArray(capabilityAdapters)) {
    throw new TypeError('Core 2.0 capabilityAdapters must be a capability-ID map');
  }
  const taskAdapterMap = {
    'employment.candidate': employment,
    'employment.cv': employment,
    'employment.worklife': workLife,
    'procurement.public_tenders': publicTenders,
    'commerce.food': publicMerchantDelivery,
    'commerce.retail': publicMerchantDelivery,
    'transport.ground': groundTransportQuotes,
    'commerce.trades': trades,
    'commerce.marketplace': marketplacePreparation,
    'services.sa_administration': saServicePreparation,
    'services.legal_navigation': legalNavigation,
    'travel.booking': travelPreparation,
    'services.health_navigation': healthNavigation,
    'services.insurance_navigation': insuranceNavigation,
    'education.applications': schoolAdmissions,
    'productivity.work_assistant': professionalWork
  };
  const journeyAdapterMap = {
    [employment.capabilityId]: employment,
    'employment.worklife': workLife,
    'procurement.public_tenders': publicTenders,
    'commerce.food': publicMerchantDelivery,
    'commerce.retail': publicMerchantDelivery,
    'transport.ground': groundTransportQuotes,
    'commerce.trades': trades,
    'commerce.marketplace': marketplacePreparation,
    'services.sa_administration': saServicePreparation,
    'services.legal_navigation': legalNavigation,
    'travel.booking': travelPreparation,
    'services.health_navigation': healthNavigation,
    'services.insurance_navigation': insuranceNavigation,
    'education.applications': schoolAdmissions
  };
  for (const [capabilityId, adapter] of Object.entries(capabilityAdapters)) {
    if (!DEFAULT_CAPABILITY_REGISTRY.list().some((item) => item.capabilityId === capabilityId)) {
      throw new TypeError('Unknown Core 2.0 capability adapter: ' + capabilityId);
    }
    const descriptor = DEFAULT_CAPABILITY_REGISTRY.list().find((item) => item.capabilityId === capabilityId);
    if (!adapter || adapter.capabilityId !== capabilityId ||
        typeof adapter.start !== 'function' || typeof adapter.advance !== 'function' ||
        typeof adapter.reconcile !== 'function' ||
        !Array.isArray(adapter.supportedIntents) || adapter.supportedIntents.length === 0 ||
        adapter.supportedIntents.some((intent) => !descriptor.intents.includes(intent)) ||
        new Set(adapter.supportedIntents).size !== adapter.supportedIntents.length) {
      throw new TypeError('Core 2.0 capability adapter requires matching capabilityId, an exact supportedIntents allowlist, and deterministic start(), advance() and reconcile()');
    }
    journeyAdapterMap[capabilityId] = adapter;
    taskAdapterMap[capabilityId] = adapter;
  }
  const taskAdapters = Object.freeze(taskAdapterMap);
  const journeyAdapters = Object.freeze(journeyAdapterMap);
  // Preview mode may plan and persist tasks, but it must never invoke a domain adapter.
  const activeTaskAdapters = previewOnly ? null : taskAdapters;
  const activeJourneyAdapters = previewOnly ? null : journeyAdapters;
  // A catalogue entry is not an executable capability. Disable every domain
  // without a registered deterministic adapter before the planner can persist it.
  const capabilityRegistry = createCapabilityRegistry(Object.fromEntries(
    DEFAULT_CAPABILITY_REGISTRY.list().map((item) => [
      item.capabilityId,
      (() => {
        const adapter = taskAdapters[item.capabilityId];
        const supportedIntents = Array.isArray(adapter?.supportedIntents)
          ? adapter.supportedIntents.filter((intent) => item.intents.includes(intent))
          : [];
        return {
          availability: supportedIntents.length > 0 ? 'PREPARATION_ONLY' : 'DISABLED',
          supportedIntents
        };
      })()
    ])
  ));

  async function recoverInboundEvent({
    actorId, provider, eventId, messageHash, previousResult, now = Date.now()
  } = {}) {
    if (previewOnly) {
      return { ok: false, code: 'CORE_PREVIEW_RECOVERY_DISABLED', retrySafe: true };
    }
    if (previousResult == null) {
      const inboundEventKey = provider + ':' + eventId;
      if (typeof taskStore.listByInboundEvent === 'function') {
        const tasks = await taskStore.listByInboundEvent(actorId, inboundEventKey);
        if (tasks.length > 0) {
          const firstTask = tasks[0];
          if (firstTask.inboundMessageHash !== messageHash) {
            return { ok: false, code: 'INBOUND_EVENT_TASK_CONTENT_CONFLICT' };
          }
          if (firstTask.interruptedJourneyId) {
            const interrupted = await getJourney(journeyStore, actorId, firstTask.interruptedJourneyId);
            if (!interrupted.ok) return { ok: false, code: 'INBOUND_EVENT_INTERRUPTION_RECOVERY_PENDING', retrySafe: true };
            const target = interrupted.journey;
            if (target.status === 'ACTIVE' && target.version === firstTask.interruptedJourneyVersion) {
              const parked = await interruptJourney(journeyStore, {
                actorId,
                journeyId: target.journeyId,
                interruptingTaskId: firstTask.taskId,
                expectedVersion: firstTask.interruptedJourneyVersion
              }, now);
              if (!parked.ok) return { ok: false, code: 'INBOUND_EVENT_INTERRUPTION_RECOVERY_PENDING', retrySafe: true };
            } else if (target.status !== 'PARKED' || target.interruptedByTaskId !== firstTask.taskId) {
              return { ok: false, code: 'INBOUND_EVENT_INTERRUPTION_RECOVERY_CONFLICT' };
            }
          }
          const actorJourneys = await journeyStore.listByActor(actorId);
          const activeJourney = actorJourneys.find((journey) => journey.status === 'ACTIVE');
          if (activeJourney) {
            return {
              ok: true,
              outcome: 'INBOUND_EVENT_TASK_QUEUED',
              taskIds: tasks.map((task) => task.taskId),
              activeJourneyId: activeJourney.journeyId
            };
          }
          const dispatch = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters: activeTaskAdapters, journeyStore,
            adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {}, now: () => now });
          if (!dispatch.ok) return {
            ok: false, code: 'INBOUND_EVENT_TASK_ADAPTER_RECOVERY_PENDING',
            reason: dispatch.code, retrySafe: dispatch.retrySafe === true
          };
          return {
            ok: true, outcome: 'INBOUND_EVENT_RECOVERED_FROM_DURABLE_TASKS',
            taskIds: tasks.map((task) => task.taskId), startedTasks: dispatch.startedTasks,
            queuedTaskIds: dispatch.queuedTaskIds
          };
        }
      }

      const actorJourneys = await journeyStore.listByActor(actorId);
      const answered = actorJourneys.find((journey) =>
        Array.isArray(journey.confirmedAnswers) &&
        journey.confirmedAnswers.some((answer) => answer?.inboundEventId === inboundEventKey)
      );
      if (answered) {
        // confirmedAnswers is durable proof that this exact inbound event
        // already mutated the journey. Recovery must never call advance()
        // again merely because the Worker result write was lost.
        const adapter = activeJourneyAdapters?.[answered.capability];
        if (answered.status === 'ACTIVE') {
          if (!adapter || typeof adapter.reconcile !== 'function') {
            return { ok: false, code: 'INBOUND_EVENT_ACTIVE_ANSWER_RECONCILIATION_UNAVAILABLE', retrySafe: true };
          }
          let reconciled;
          try {
            reconciled = await adapter.reconcile({
              actorId, journeyId: answered.journeyId, now
            });
          } catch (_) {
            return { ok: false, code: 'INBOUND_EVENT_ACTIVE_ANSWER_RECONCILIATION_PENDING', retrySafe: true };
          }
          if (!reconciled?.ok) return {
            ok: false, code: 'INBOUND_EVENT_ACTIVE_ANSWER_RECONCILIATION_PENDING',
            reason: reconciled?.code || 'ADAPTER_FAILED', retrySafe: reconciled?.retrySafe === true
          };
          return {
            ok: true, outcome: 'INBOUND_EVENT_ACTIVE_ANSWER_RECONCILED',
            journeyId: answered.journeyId, result: reconciled
          };
        }
        if (answered.status === 'COMPLETED' &&
            answered.data?.candidateProfileSaved !== true) {
          if (!adapter || typeof adapter.reconcile !== 'function') {
            return { ok: false, code: 'INBOUND_EVENT_ANSWER_RECONCILIATION_UNAVAILABLE', retrySafe: true };
          }
          let reconciled;
          try {
            reconciled = await adapter.reconcile({
              actorId, journeyId: answered.journeyId, now
            });
          } catch (_) {
            return { ok: false, code: 'INBOUND_EVENT_ANSWER_RECONCILIATION_PENDING', retrySafe: true };
          }
          if (!reconciled?.ok) return {
            ok: false,
            code: 'INBOUND_EVENT_ANSWER_RECONCILIATION_PENDING',
            reason: reconciled?.code || 'ADAPTER_FAILED',
            retrySafe: reconciled?.retrySafe === true
          };
          const followOnDispatch = await dispatchPlannedTasks({
            actorId, taskStore, taskAdapters: activeTaskAdapters, journeyStore, adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {}, now: () => now
          });
          if (!followOnDispatch.ok) return {
            ok: false, code: 'INBOUND_EVENT_FOLLOW_ON_DISPATCH_PENDING',
            reason: followOnDispatch.code, retrySafe: true
          };
          return {
            ok: true, outcome: 'INBOUND_EVENT_ANSWER_RECONCILED',
            journeyId: answered.journeyId, result: reconciled, followOnDispatch
          };
        }
        let followOnDispatch = null;
        if (answered.status === 'COMPLETED' &&
            answered.data?.candidateProfileSaved === true) {
          followOnDispatch = await dispatchPlannedTasks({
            actorId, taskStore, taskAdapters: activeTaskAdapters, journeyStore, adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {}, now: () => now
          });
          if (!followOnDispatch.ok) return {
            ok: false, code: 'INBOUND_EVENT_FOLLOW_ON_DISPATCH_PENDING',
            reason: followOnDispatch.code, retrySafe: true
          };
        }
        return {
          ok: true, outcome: 'INBOUND_EVENT_ANSWER_ALREADY_APPLIED',
          journeyId: answered.journeyId, followOnDispatch
        };
      }
      return { ok: true, outcome: 'INBOUND_EVENT_NO_DURABLE_EFFECT' };
    }
    if (typeof previousResult !== 'object') {
      return { ok: false, code: 'INBOUND_EVENT_RECOVERY_RESULT_INVALID', retrySafe: true };
    }
    if (previousResult.code === 'INBOUND_EVENT_ANSWER_INTENT_NOT_RECORDED') {
      return { ok: true, outcome: 'INBOUND_EVENT_NO_DURABLE_EFFECT' };
    }

    if (previousResult.code === 'FOLLOW_ON_TASK_DISPATCH_PENDING') {
      const dispatch = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters: activeTaskAdapters, journeyStore, adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {}, now: () => now });
      if (!dispatch.ok) return {
        ok: false, code: 'INBOUND_EVENT_FOLLOW_ON_DISPATCH_PENDING',
        reason: dispatch.code, retrySafe: true
      };
      return {
        ok: true, outcome: 'INBOUND_EVENT_FOLLOW_ON_TASKS_DISPATCHED',
        startedTasks: dispatch.startedTasks, queuedTaskIds: dispatch.queuedTaskIds
      };
    }

    let taskId = previousResult.taskId ||
      (Array.isArray(previousResult.taskIds) ? previousResult.taskIds[0] : null);

    if (previousResult.code === 'TASKS_PERSISTED_JOURNEY_PARK_PENDING') {
      if (!taskId || !previousResult.journeyId ||
          !Number.isSafeInteger(previousResult.expectedJourneyVersion)) {
        return { ok: false, code: 'INBOUND_EVENT_PARK_RECOVERY_DATA_MISSING' };
      }
      const found = await getJourney(journeyStore, actorId, previousResult.journeyId);
      if (!found.ok) return { ok: false, code: 'INBOUND_EVENT_JOURNEY_RECOVERY_FAILED', retrySafe: true };
      const journey = found.journey;
      if (journey.status === 'ACTIVE') {
        if (journey.version !== previousResult.expectedJourneyVersion) {
          return { ok: false, code: 'INBOUND_EVENT_JOURNEY_VERSION_CONFLICT' };
        }
        const parked = await interruptJourney(journeyStore, {
          actorId,
          journeyId: journey.journeyId,
          interruptingTaskId: taskId,
          expectedVersion: previousResult.expectedJourneyVersion
        }, now);
        if (!parked.ok) return { ok: false, code: 'INBOUND_EVENT_JOURNEY_PARK_RECOVERY_PENDING', retrySafe: true };
      } else if (journey.status !== 'PARKED' || journey.interruptedByTaskId !== taskId) {
        return { ok: false, code: 'INBOUND_EVENT_JOURNEY_RECOVERY_CONFLICT' };
      }
    } else if (['JOURNEY_ANSWER_APPLY_PENDING', 'VALIDATED_JOURNEY_ANSWER'].includes(previousResult.code)) {
      if (!previousResult.journeyId || !previousResult.questionId ||
          !Number.isSafeInteger(previousResult.expectedJourneyVersion) ||
          typeof previousResult.inboundEventId !== 'string') {
        return { ok: false, code: 'INBOUND_EVENT_ANSWER_RECOVERY_DATA_MISSING' };
      }
      const foundJourney = await getJourney(journeyStore, actorId, previousResult.journeyId);
      if (!foundJourney.ok) return { ok: false, code: 'INBOUND_EVENT_ANSWER_RECOVERY_PENDING', retrySafe: true };
      const journey = foundJourney.journey;
      const alreadyApplied = Array.isArray(journey.confirmedAnswers) &&
        journey.confirmedAnswers.some((item) => item?.inboundEventId === previousResult.inboundEventId);
      if (!alreadyApplied &&
          (journey.version !== previousResult.expectedJourneyVersion ||
           journey.currentQuestion?.questionId !== previousResult.questionId ||
           journey.status !== 'ACTIVE')) {
        return {
          ok: true,
          outcome: 'ANSWER_ARRIVED_AFTER_QUESTION_CHANGED',
          journeyId: journey.journeyId,
          currentQuestion: journey.currentQuestion || null,
          message: journey.currentQuestion?.text
            ? 'I received that answer, but the question has moved on. Please answer this current question: ' + journey.currentQuestion.text
            : 'I received that answer, but this journey has already moved on. Please tell me what you would like to do next.'
        };
      }
      const adapter = activeJourneyAdapters?.[journey.capability];
      if (!adapter) return { ok: false, code: 'INBOUND_EVENT_ANSWER_ADAPTER_UNAVAILABLE' };

      // The event ID in confirmedAnswers is the durable proof that this exact
      // answer already changed journey state. Never call advance() again for
      // that event. Only a separately idempotent reconciliation may finish a
      // known post-completion profile save.
      if (alreadyApplied &&
          !(journey.status === 'COMPLETED' &&
            journey.data?.candidateProfileSaved !== true &&
            typeof adapter.reconcile === 'function')) {
        let followOnDispatch = null;
        if (journey.status === 'COMPLETED' && journey.data?.candidateProfileSaved === true) {
          followOnDispatch = await dispatchPlannedTasks({
            actorId, taskStore, taskAdapters: activeTaskAdapters, journeyStore, adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {}, now: () => now
          });
          if (!followOnDispatch.ok) return {
            ok: false, code: 'INBOUND_EVENT_FOLLOW_ON_DISPATCH_PENDING',
            reason: followOnDispatch.code, retrySafe: true
          };
        }
        return {
          ok: true, outcome: 'INBOUND_EVENT_ANSWER_ALREADY_APPLIED',
          journeyId: journey.journeyId, followOnDispatch
        };
      }

      let advanced;
      if (journey.status === 'COMPLETED' && journey.data?.candidateProfileSaved !== true &&
          typeof adapter.reconcile === 'function') {
        advanced = await adapter.reconcile({ actorId, journeyId: journey.journeyId, now });
      } else if (typeof adapter.advance === 'function') {
        advanced = await adapter.advance({
          actorId,
          journey,
          answer: previousResult.answer,
          evidence: previousResult.evidence,
          inboundEventId: previousResult.inboundEventId,
          now
        });
      } else {
        return { ok: false, code: 'INBOUND_EVENT_ANSWER_ADAPTER_UNAVAILABLE' };
      }
      if (!advanced?.ok) return {
        ok: false,
        code: 'INBOUND_EVENT_ANSWER_RECOVERY_PENDING',
        reason: advanced?.code || 'ADAPTER_FAILED',
        retrySafe: advanced?.retrySafe === true
      };
      let followOnDispatch = null;
      if (advanced.outcome === 'CANDIDATE_PROFILE_SAVED') {
        followOnDispatch = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters: activeTaskAdapters, journeyStore, adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {}, now: () => now });
        if (!followOnDispatch.ok) return {
          ok: false, code: 'INBOUND_EVENT_FOLLOW_ON_DISPATCH_PENDING',
          reason: followOnDispatch.code, retrySafe: true
        };
      }
      return { ok: true, outcome: 'INBOUND_EVENT_ANSWER_RECOVERED', result: advanced, followOnDispatch };
    } else if (previousResult.code !== 'TASK_ADAPTER_START_PENDING') {
      return { ok: false, code: 'INBOUND_EVENT_RECOVERY_NOT_SUPPORTED', retrySafe: true };
    }

    if (!taskId) return { ok: false, code: 'INBOUND_EVENT_TASK_ID_MISSING' };
    const foundTask = await getTask(taskStore, actorId, taskId);
    if (!foundTask.ok) return { ok: false, code: 'INBOUND_EVENT_TASK_RECOVERY_PENDING', retrySafe: true };
    const actorJourneys = await journeyStore.listByActor(actorId);
    const activeJourney = actorJourneys.find((journey) => journey.status === 'ACTIVE');
    if (activeJourney) return {
      ok: true, outcome: 'INBOUND_EVENT_TASK_QUEUED', taskId,
      activeJourneyId: activeJourney.journeyId
    };
    const dispatch = await dispatchPlannedTasks({ actorId, taskStore, taskAdapters: activeTaskAdapters, journeyStore, adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {}, now: () => now });
    if (!dispatch.ok) return {
      ok: false, code: 'INBOUND_EVENT_TASK_ADAPTER_RECOVERY_PENDING',
      reason: dispatch.code, retrySafe: dispatch.retrySafe === true
    };
    return {
      ok: true, outcome: 'INBOUND_EVENT_RECOVERED', taskId,
      startedTasks: dispatch.startedTasks, queuedTaskIds: dispatch.queuedTaskIds,
      interruptedJourneyId: previousResult.journeyId || previousResult.interruptedJourneyId || null
    };
  }

  const runtime = {
    executionMode: previewOnly ? 'PLAN_ONLY' : 'ADAPTERS_ENABLED',
    journeyStore,
    employmentCandidateJourney,
    jobSeekerOnboarding,
    async dispatchEmploymentApplications(input = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      if (!employmentApplicationSubmission) return { ok: false, code: 'CORE_EMPLOYMENT_APPLICATION_PROVIDER_NOT_CONFIGURED' };
      try { return await employmentApplicationSubmission.dispatch(input); }
      catch (_) { return { ok: false, code: 'CORE_EMPLOYMENT_APPLICATION_DISPATCH_FAILED', retrySafe: true }; }
    },
    async reconcileStaleEmploymentApplications(input = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      if (!employmentApplicationSubmission) return { ok: false, code: 'CORE_EMPLOYMENT_APPLICATION_PROVIDER_NOT_CONFIGURED' };
      try { return await employmentApplicationSubmission.reconcileStaleSubmissions(input); }
      catch (_) { return { ok: false, code: 'CORE_EMPLOYMENT_APPLICATION_RECOVERY_FAILED', retrySafe: true }; }
    },
    async getPendingEmploymentApplicationQuestions(phone) {
      if (previewOnly || !employmentCandidateJourney) return { success:false,status:'CORE_EMPLOYMENT_CANDIDATE_JOURNEY_UNAVAILABLE',pending:null };
      try { return await employmentCandidateJourney.getPendingLeverQuestions(phone); }
      catch (_) { return { success:false,status:'CORE_EMPLOYMENT_APPLICATION_READ_FAILED',pending:null }; }
    },
    async savePendingEmploymentApplicationQuestions(phone,pending) {
      if (previewOnly || !employmentCandidateJourney) return { success:false,status:'CORE_EMPLOYMENT_CANDIDATE_JOURNEY_UNAVAILABLE' };
      try { return await employmentCandidateJourney.savePendingLeverQuestions(phone,pending); }
      catch (_) { return { success:false,status:'CORE_EMPLOYMENT_APPLICATION_WRITE_FAILED' }; }
    },
    async saveEmploymentApplicationAnswer(phone,question,answer) {
      if (previewOnly || !employmentCandidateJourney) return { success:false,status:'CORE_EMPLOYMENT_CANDIDATE_JOURNEY_UNAVAILABLE' };
      try { return await employmentCandidateJourney.saveCandidateApplicationAnswer(phone,question,answer); }
      catch (_) { return { success:false,status:'CORE_EMPLOYMENT_APPLICATION_WRITE_FAILED' }; }
    },
    async recordCandidateExternalApplication(phone,applicationRef) {
      if (previewOnly || !employmentCandidateJourney) return { success:false,status:'CORE_EMPLOYMENT_CANDIDATE_JOURNEY_UNAVAILABLE' };
      try { return await employmentCandidateJourney.recordCandidateReportedApplication(phone,applicationRef); }
      catch (_) { return { success:false,status:'CORE_EMPLOYMENT_APPLICATION_WRITE_FAILED' }; }
    },
    async recordCandidateEmploymentOutcome(phone,applicationRef,outcome) {
      if (previewOnly || !employmentCandidateJourney) return { success:false,status:'CORE_EMPLOYMENT_CANDIDATE_JOURNEY_UNAVAILABLE' };
      try { return await employmentCandidateJourney.recordCandidateReportedOutcome(phone,applicationRef,outcome); }
      catch (_) { return { success:false,status:'CORE_EMPLOYMENT_APPLICATION_WRITE_FAILED' }; }
    },
    listPendingTradesProviderReviews(input) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesProviderVerification.listPending(input);
    },
    reviewTradesProvider(input) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesProviderVerification.review(input);
    },
    getTradesJob({ actorId, jobId } = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobStore.getAccessible(actorId, jobId);
    },
    listTradesJobs({ actorId, limit } = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobStore.listOwned(actorId, { limit });
    },
    selectTradesJobProvider(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.selectProvider(input);
    },
    listIncomingTradesJobRequests(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.listIncoming(input);
    },
    listAssignedTradesJobs({ providerActorId, limit } = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.listAcceptedForProvider({ providerActorId, limit });
    },
    cancelTradesJob(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.cancelJob(input);
    },
    getTradesJobCancellation(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.getCancellation(input);
    },
    respondToTradesJobRequest(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.respondToRequest(input);
    },
    getTradesJobWorkHistory(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.getWorkHistory(input);
    },
    recordTradesJobProgress(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.recordWorkProgress(input);
    },
    attachTradesJobEvidence(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.attachWorkEvidence(input);
    },
    submitTradesJobCompletion(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.submitWorkCompletion(input);
    },
    proposeTradesJobVariation(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.proposeVariation(input);
    },
    getTradesJobVariations(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.getVariations(input);
    },
    reviewTradesJobVariation(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.reviewVariation(input);
    },
    reviewTradesJobCompletion(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesJobLifecycleStore.reviewWorkCompletion(input);
    },
    withdrawTradesProviderListingConsent(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return tradesProviderStore.withdrawPublicListingConsent(input.actorId);
    },
    taskStore,
    /**
     * Explicit operator-only, bounded legacy encryption maintenance.
     * Never runs during normal WhatsApp traffic. Requires a dedicated
     * deployment flag, the active key ring, and the Core ownership fence.
     */
    async migrateSensitivePersistenceBatch({ limit = 25 } = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      if (env?.CORE_RECORD_MIGRATION_ENABLED !== 'true') {
        return { ok: false, code: 'CORE_RECORD_MIGRATION_NOT_ENABLED' };
      }
      if (!coreRecordKeyRing) return { ok: false, code: 'CORE_RECORD_ENCRYPTION_KEY_REQUIRED' };
      if (typeof assertWriteOwnership !== 'function') {
        return { ok: false, code: 'CORE_RECORD_MIGRATION_OWNERSHIP_FENCE_REQUIRED' };
      }
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return { ok: false, code: 'CORE_RECORD_MIGRATION_BATCH_LIMIT_INVALID' };
      }
      try {
        await assertWriteOwnership();
        const tasks = await taskStore.migrateLegacyBatch(limit);
        if (!tasks.ok) return { ok: false, code: 'CORE_TASK_RECORD_MIGRATION_FAILED', tasks };
        const journeys = await journeyStore.migrateLegacyBatch(limit);
        if (!journeys.ok) return { ok: false, code: 'CORE_JOURNEY_RECORD_MIGRATION_FAILED', tasks, journeys };
        return {
          ok: tasks.failed === 0 && journeys.failed === 0,
          outcome: 'CORE_SENSITIVE_RECORD_MIGRATION_BATCH_COMPLETED',
          tasks, journeys
        };
      } catch (_) {
        return { ok: false, code: 'CORE_SENSITIVE_RECORD_MIGRATION_FAILED', retrySafe: true };
      }
    },
    eventStore,
    approvalStore,
    consentStore,
    // These APIs are for trusted structured interaction handlers only. A
    // free-form message must never be translated into consent evidence.
    async recordConsentEvidence(input = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      try { if (assertWriteOwnership) await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      return recordConsent(consentStore, input, Number.isSafeInteger(input.now) ? input.now : Date.now());
    },
    async verifyConsentEvidence(input = {}) {
      return verifyConsent(consentStore, input, Number.isSafeInteger(input.now) ? input.now : Date.now());
    },
    async revokeConsentEvidence(input = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      try { if (assertWriteOwnership) await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      return revokeConsent(consentStore, input, Number.isSafeInteger(input.now) ? input.now : Date.now());
    },
    responseOutbox,
    universalMerchantOrders,
    async prepareUniversalMerchantOrder(input = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      if (assertWriteOwnership) {
        try { await assertWriteOwnership(); }
        catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      }
      const prepared = await publicMerchantDelivery.prepareOrder(input);
      if (!prepared.ok) return prepared;
      const order = prepared.order;
      if (order.lifecycle_status === 'AWAITING_APPROVAL' && order.approval_id) {
        const existing = await approvalStore.get(input.actorId, order.approval_id);
        if (!existing || existing.status !== 'PENDING' || existing.payloadHash !== order.payload_hash) {
          return { ok: false, code: 'MERCHANT_ORDER_APPROVAL_RECOVERY_REQUIRED', retrySafe: true };
        }
        return {
          ...prepared, approvalRequired: true, approvalId: existing.approvalId,
          buttonId: 'core:v1:merchant-approve:' + existing.approvalId,
          approvalExpiresAt: existing.expiresAt
        };
      }
      if (order.lifecycle_status !== 'PREPARED' || !Number.isSafeInteger(order.version) ||
          !/^[a-f0-9]{64}$/i.test(order.payload_hash || '')) {
        return { ok: false, code: 'MERCHANT_ORDER_NOT_PREPARED_FOR_APPROVAL' };
      }
      const approvalId = 'merchant-' + crypto.randomUUID();
      const now = Number.isSafeInteger(input.now) ? input.now : Date.now();
      const expiresAt = now + 15 * 60 * 1000;
      const created = await createApproval(approvalStore, {
        approvalId, actorId: input.actorId, taskId: input.taskId,
        actionId: 'merchant.order.approve', targetRef: order.order_id,
        payloadHash: order.payload_hash, previewHash: order.payload_hash,
        stateVersion: 1, expiresAt
      }, now);
      if (!created.ok) return created;
      const bound = await universalMerchantOrders.bindApproval({
        actorId: input.actorId, orderId: order.order_id,
        expectedVersion: order.version, approvalId,
        payloadHash: order.payload_hash
      }, now);
      if (!bound.ok) {
        await revokeApproval(approvalStore, { actorId: input.actorId, approvalId }, now);
        return { ...bound, code: 'MERCHANT_ORDER_APPROVAL_BINDING_FAILED', retrySafe: true };
      }
      return {
        ...prepared, order: bound.order, approvalRequired: true,
        approvalId, buttonId: 'core:v1:merchant-approve:' + approvalId,
        approvalExpiresAt: expiresAt, paymentStatus: 'NOT_STARTED',
        merchantSubmissionStatus: 'NOT_STARTED', courierBookingStatus: order.fulfilment_method === 'CLICK_AND_COLLECT' ? 'NOT_REQUIRED' : 'NOT_BOOKED'
      };
    },
    async prepareUniversalMerchantOrderFromBasket(input = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      if (!input.actorId || !input.taskId || !input.journeyId) {
        return { ok: false, code: 'MERCHANT_BASKET_PREPARATION_IDENTITY_REQUIRED' };
      }
      const found = await getJourney(journeyStore, input.actorId, input.journeyId);
      if (!found.ok) return found;
      const journey = found.journey;
      if (journey.actorId !== input.actorId || journey.taskId !== input.taskId ||
          !['commerce.food', 'commerce.retail'].includes(journey.capability) ||
          journey.data?.adapter !== 'core.public-click-collect.v1' ||
          journey.data?.awaiting !== null || !Array.isArray(journey.data?.selectedBasket) ||
          !journey.data.selectedBasket.length || !journey.data.discoveryTaskId ||
          journey.data.discoveryTaskId !== input.taskId) {
        return { ok: false, code: 'MERCHANT_BASKET_JOURNEY_BINDING_INVALID' };
      }
      return this.prepareUniversalMerchantOrder({
        actorId: input.actorId, taskId: input.taskId,
        basket: journey.data.selectedBasket, customerEmail: journey.data.customerEmail,
        orderId: input.orderId, idempotencyKey: input.idempotencyKey,
        now: input.now
      });
    },
    getUniversalMerchantCourierPerformance(input = {}) {
      return universalMerchantOrders.getCourierProviderPerformance(input);
    },
    reconcileUniversalMerchantDelivery(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantCourier.reconcileDeliveryStatus(input);
    },
    bookUniversalMerchantCourier(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantCourier.bookOrRecover(input);
    },
    recordFoodPaymentSplitEvidence(input = {}) {
      if (previewOnly) return Promise.resolve({ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'});
      return universalMerchantOrders.recordFoodPaymentSplitEvidence(input,input.now);
    },
    async importLegacyPaidFoodOrder(input = {}) {
      if (previewOnly) return { ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      const imported = await universalMerchantOrders.importLegacyPaidFoodOrder(input,input.now);
      if (!imported?.ok) return imported;
      const mayBookOrRecover = imported.order.lifecycle_status === 'READY_FOR_COURIER' ||
        (imported.order.lifecycle_status === 'IN_DELIVERY' &&
         imported.order.delivery_status === 'BOOKING_PENDING' && !imported.order.courier_booking_id);
      if (!mayBookOrRecover) {
        return { ...imported, courier:{ok:true,outcome:'LEGACY_FOOD_ORDER_IMPORTED_WITHOUT_NEW_BOOKING'} };
      }
      const courier = await universalMerchantCourier.bookOrRecover({
        actorId:input.actorId,orderId:imported.order.order_id,now:input.now
      });
      return { ...imported, courier };
    },
    async submitUniversalMerchantOrder(input = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      const submitted = await universalMerchantCheckout.submitOrRecover(input);
      if (!submitted?.ok || !['MERCHANT_ORDER_ACCEPTED','MERCHANT_ORDER_ALREADY_ACCEPTED'].includes(submitted.outcome)) {
        return submitted;
      }
      const found = await universalMerchantOrders.getOwnedOrder(input.actorId,input.orderId);
      if (!found?.ok || found.order.fulfilment_method !== 'DELIVERY') return submitted;
      const courier = await universalMerchantCourier.bookOrRecover(input);
      return {
        ...submitted,
        courier: courier?.ok
          ? { ok:true, outcome:courier.outcome, bookingId:courier.bookingId || null, trackingUrl:courier.trackingUrl || null }
          : { ok:false, code:courier?.code || 'MERCHANT_COURIER_BOOKING_PENDING', retrySafe:courier?.retrySafe === true }
      };
    },
    settleLegacyFoodPayment(input = {}) {
      if (previewOnly) return Promise.resolve({ ok:false,reason:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED',fulfillmentStarted:false });
      if (!legacyFoodOrderStore) return Promise.resolve({ok:false,reason:'LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED',fulfillmentStarted:false});
      return settleVerifiedFoodOrder({...input,legacyFoodOrderStore});
    },
    recordLegacyFoodPaymentReconciliation(input = {}) {
      if (previewOnly) return Promise.resolve({ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'});
      if (!legacyFoodOrderStore) return Promise.resolve({ok:false,code:'LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED'});
      return legacyFoodOrderStore.recordPaymentReconciliationEvent(input);
    },
    quarantineLegacyFoodNoticeClaims(input = {}) {
      if (previewOnly) return Promise.resolve({ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'});
      if (!legacyFoodOrderStore) return Promise.resolve({ok:false,code:'LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED'});
      return legacyFoodOrderStore.quarantineStaleNoticeClaims(input);
    },
    recordLegacyFoodSettlementReconciliation(input = {}) {
      if (previewOnly) return Promise.resolve({ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'});
      if (!legacyFoodOrderStore) return Promise.resolve({ok:false,code:'LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED'});
      return legacyFoodOrderStore.recordFoodSettlementReconciliation(input);
    },
    resolveLegacyFoodRestaurantNotification(input = {}) {
      if (previewOnly) return Promise.resolve({ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'});
      if (!legacyFoodOrderStore) return Promise.resolve({ok:false,code:'LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED'});
      return legacyFoodOrderStore.resolveRestaurantNotification(input);
    },
    recordLegacyFoodNotificationQueued(input = {}) {
      if (previewOnly) return Promise.resolve({ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'});
      if (!legacyFoodOrderStore) return Promise.resolve({ok:false,code:'LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED'});
      return legacyFoodOrderStore.recordCoreNotificationQueued(input);
    },
    recordLegacyFoodCourierProjection(input = {}) {
      if (previewOnly) return Promise.resolve({ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'});
      if (!legacyFoodOrderStore) return Promise.resolve({ok:false,code:'LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED'});
      return legacyFoodOrderStore.updateCourierProjection(input);
    },
    settleUniversalMerchantPayment(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantPayments.settleVerifiedPayment(input);
    },
    startUniversalMerchantPayment(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantPayments.startOrRecover(input);
    },
    requestUniversalMerchantRefund(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantRefunds.requestRefund(input);
    },
    getUniversalMerchantRefundReviewers(orderId, now = Date.now()) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantOrders.listRefundReviewersForOrder(orderId, now);
    },
    getUniversalMerchantRefund(refundId) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantOrders.getRefundById(refundId);
    },
    approveAndSubmitUniversalMerchantRefund(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantRefunds.approveAndSubmitRefund(input);
    },
    reconcileUniversalMerchantRefund(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantRefunds.reconcileRefund(input);
    },
    settleUniversalMerchantRefund(input = {}) {
      if (previewOnly) return Promise.resolve({ ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' });
      return universalMerchantRefunds.settleVerifiedRefund(input);
    },
    async getUniversalMerchantCollectionConfirmationPrompt({ actorId, orderId } = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      const found = await universalMerchantOrders.getOwnedOrder(actorId, orderId);
      if (!found.ok) return found;
      const order = found.order;
      if (order.fulfilment_method !== 'CLICK_AND_COLLECT' ||
          order.lifecycle_status !== 'READY_FOR_COLLECTION' ||
          order.payment_status !== 'PAID' || order.merchant_status !== 'ACCEPTED' ||
          order.collection_handover_status !== 'NOT_COLLECTED') {
        return { ok: false, code: 'MERCHANT_COLLECTION_NOT_READY_FOR_CUSTOMER_CONFIRMATION' };
      }
      return {
        ok: true, orderId, merchantName: order.merchant_name,
        branchName: order.branch_name || null, collectionAddress: order.collection_address,
        merchantOrderReference: order.merchant_order_reference,
        basket: JSON.parse(order.basket_json), customerTotalCents: order.customer_total_cents,
        currency: order.currency, buttonId: 'core:v1:merchant-collected:' + order.order_id,
        handoverStatus: order.collection_handover_status
      };
    },
    async getUniversalMerchantOrderApprovalPrompt({ actorId, orderId } = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      const found = await universalMerchantOrders.getOwnedOrder(actorId, orderId);
      if (!found.ok) return found;
      const order = found.order;
      if (order.lifecycle_status !== 'AWAITING_APPROVAL' || !order.approval_id) {
        return { ok: false, code: 'MERCHANT_ORDER_NOT_AWAITING_APPROVAL' };
      }
      const approval = await approvalStore.get(actorId, order.approval_id);
      if (!approval || approval.status !== 'PENDING' ||
          approval.payloadHash !== order.payload_hash || approval.targetRef !== order.order_id) {
        return { ok: false, code: 'MERCHANT_ORDER_APPROVAL_RECORD_MISMATCH' };
      }
      return {
        ok: true, orderId: order.order_id, merchantName: order.merchant_name,
        fulfilmentMethod: order.fulfilment_method,
        collectionAddress: order.collection_address,
        deliveryAddress: order.delivery_address || null,
        branchName: order.branch_name || null,
        basket: JSON.parse(order.basket_json), goodsSubtotalCents: order.goods_subtotal_cents,
        courierAmountCents: order.courier_amount_cents || 0,
        customerTotalCents: order.customer_total_cents,
        currency: order.currency, approvalExpiresAt: approval.expiresAt,
        approvalId: approval.approvalId,
        buttonId: 'core:v1:merchant-approve:' + approval.approvalId,
        paymentStatus: order.payment_status, merchantSubmissionStatus: order.merchant_status,
        courierBookingStatus: order.delivery_status
      };
    },
    prepareAction(input = {}) {
      return prepareCoreAction({ ...input, executionService, approvalStore, assertWriteOwnership });
    },
    executeAction(input = {}) {
      return executeCoreAction({ ...input, executionService, approvalStore, assertWriteOwnership });
    },
    async findActiveTenderDocumentTask({ actorId } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim()) {
        return { ok: false, code: 'TENDER_DOCUMENT_ACTOR_INVALID' };
      }
      try {
        const records = await taskStore.listByActor(actorId);
        const matches = records.filter((task) =>
          task?.actorId === actorId &&
          task.status === 'PREPARED' &&
          task.capabilityId === 'procurement.public_tenders' &&
          task.intent === 'PUBLIC_TENDER_BID_PREPARATION' &&
          task.preparedActionRef?.kind === 'PUBLIC_TENDER_INTAKE' &&
          task.preparedActionRef?.sourceTaskId === task.taskId &&
          task.preparedActionRef?.submissionStatus === 'NOT_SUBMITTED'
        );
        if (matches.length > 1) return { ok: false, code: 'TENDER_DOCUMENT_TASK_AMBIGUOUS' };
        return matches.length === 1
          ? { ok: true, task: matches[0] }
          : { ok: false, code: 'TENDER_DOCUMENT_TASK_NOT_FOUND' };
      } catch (_) {
        return { ok: false, code: 'TENDER_DOCUMENT_TASK_LOOKUP_FAILED', retrySafe: true };
      }
    },
    async approveAndAttachTenderDocument({ actorId, taskId, provider, eventId, mediaRef, mimeType, fileName, now = Date.now() } = {}) {
      if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      if (typeof actorId !== 'string' || !actorId.trim() ||
          typeof taskId !== 'string' || !taskId.trim() ||
          provider !== 'GREEN_API' || typeof eventId !== 'string' || !eventId.trim() ||
          typeof mediaRef !== 'string' || !mediaRef.startsWith('tender-media:') ||
          !Number.isSafeInteger(now) || !vaultStore || !approvalStore || !consentStore ||
          typeof modalityAdapterContext.resolveDocumentMedia !== 'function' ||
          typeof resolveProfessionalVaultOwner !== 'function') {
        return { ok: false, code: 'TENDER_DOCUMENT_ATTACHMENT_NOT_CONFIGURED', retrySafe: true };
      }
      try { if (assertWriteOwnership) await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok || found.task.status !== 'PREPARED' ||
          found.task.capabilityId !== 'procurement.public_tenders' ||
          found.task.intent !== 'PUBLIC_TENDER_BID_PREPARATION' ||
          found.task.preparedActionRef?.kind !== 'PUBLIC_TENDER_INTAKE' ||
          found.task.preparedActionRef?.sourceTaskId !== taskId ||
          found.task.preparedActionRef?.submissionStatus !== 'NOT_SUBMITTED') {
        return { ok: false, code: 'TENDER_DOCUMENT_TASK_NOT_ATTACHABLE' };
      }
      const sourceEventDigest = await crypto.subtle.digest(
        'SHA-256', new TextEncoder().encode('mrai-tender-document-v1|' + provider + '|' + eventId)
      );
      const sourceEventKey = Array.from(new Uint8Array(sourceEventDigest))
        .map((byte) => byte.toString(16).padStart(2, '0')).join('');
      const savedVaultDocuments = found.task.preparedActionRef.bidPack?.vaultDocuments;
      const alreadyAttached = Array.isArray(savedVaultDocuments)
        ? savedVaultDocuments.find((entry) => entry?.sourceEventKey === sourceEventKey)
        : null;
      if (alreadyAttached?.vaultItemId) {
        return {
          ok: true, outcome: 'TENDER_DOCUMENT_ALREADY_ATTACHED',
          taskId, vaultItemId: alreadyAttached.vaultItemId, replayed: true
        };
      }
      const payloadHash = await buildTenderDocumentPayloadHash({
        actorId, taskId, provider, eventId, mediaRef, mimeType, fileName
      });
      // Stable evidence IDs make webhook retries idempotent. The button token
      // binds the same immutable provider event and file reference each time.
      const evidenceSuffix = payloadHash.slice(0, 32);
      const consentId = 'tender-consent-' + evidenceSuffix;
      const approvalId = 'tender-approval-' + evidenceSuffix;
      const expiresAt = now + 10 * 60 * 1000;
      const consent = await recordConsent(consentStore, {
        consentId, actorId, taskId,
        actionId: TENDER_DOCUMENT_ATTACHMENT_ACTION,
        targetRef: taskId, payloadHash,
        purpose: TENDER_DOCUMENT_ATTACHMENT_PURPOSE,
        confirmationSource: 'EXACT_INTERACTIVE_CONSENT', expiresAt
      }, now);
      if (!consent.ok) {
        const existingConsent = await verifyConsent(consentStore, {
          consentId, actorId, taskId,
          actionId: TENDER_DOCUMENT_ATTACHMENT_ACTION,
          targetRef: taskId, payloadHash,
          purpose: TENDER_DOCUMENT_ATTACHMENT_PURPOSE
        }, now);
        if (!existingConsent.ok) return { ok: false, code: 'TENDER_DOCUMENT_CONSENT_RECORD_FAILED', reason: consent.code, retrySafe: true };
      }
      const approval = await createApproval(approvalStore, {
        approvalId, actorId, taskId,
        actionId: TENDER_DOCUMENT_ATTACHMENT_ACTION,
        targetRef: taskId, payloadHash, previewHash: payloadHash,
        stateVersion: found.task.version, expiresAt
      }, now);
      if (!approval.ok) {
        const existingApproval = await getApproval(approvalStore, actorId, approvalId);
        const record = existingApproval?.approval;
        if (!existingApproval.ok || record.taskId !== taskId ||
            record.actionId !== TENDER_DOCUMENT_ATTACHMENT_ACTION ||
            record.targetRef !== taskId || record.payloadHash !== payloadHash ||
            record.previewHash !== payloadHash || record.stateVersion !== found.task.version ||
            !['PENDING', 'CONSUMED'].includes(record.status) ||
            (record.status === 'CONSUMED' && !Number.isSafeInteger(record.consumedAt)) ||
            now >= record.expiresAt) {
          return { ok: false, code: 'TENDER_DOCUMENT_APPROVAL_RECORD_FAILED', reason: approval.code, retrySafe: true };
        }
      }
      let owner;
      try { owner = await resolveProfessionalVaultOwner({ actorId }); }
      catch (_) { return { ok: false, code: 'TENDER_VAULT_OWNER_UNAVAILABLE', retrySafe: true }; }
      const vaultOwnerId = typeof owner === 'string' ? owner : owner?.vaultOwnerId;
      if (typeof vaultOwnerId !== 'string' || !vaultOwnerId.trim()) {
        return { ok: false, code: 'TENDER_VAULT_OWNER_UNAVAILABLE', retrySafe: true };
      }
      return attachTenderDocumentToVault({
        taskStore, approvalStore, consentStore, vaultStore,
        resolveDocumentMedia: modalityAdapterContext.resolveDocumentMedia,
        vaultOwnerId, actorId, taskId, provider, eventId, mediaRef,
        mimeType, fileName, consentId, approvalId, now
      });
    },
    async getTaskApprovalPrompt({ actorId, taskId } = {}) {
      if (previewOnly || !executionService) return { ok: false, code: 'TASK_EXECUTION_UNAVAILABLE' };
      if (typeof actorId !== 'string' || !actorId.trim() ||
          typeof taskId !== 'string' || !taskId.trim()) return { ok: false, code: 'INVALID_TASK_OWNERSHIP' };
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const task = found.task;
      if (task.status !== 'AWAITING_APPROVAL' ||
          typeof task.approvalId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(task.approvalId) ||
          typeof task.executionId !== 'string' || !task.executionId) {
        return { ok: false, code: 'TASK_NOT_AWAITING_APPROVAL' };
      }
      // The D1 approval store returns the decoded approval record directly,
      // unlike manager functions that wrap records in { ok, approval }.
      const approval = await approvalStore.get(actorId, task.approvalId);
      if (!approval || approval.status !== 'PENDING' ||
          approval.actorId !== actorId || approval.taskId !== taskId ||
          approval.approvalId !== task.approvalId) {
        return { ok: false, code: 'TASK_APPROVAL_RECORD_MISMATCH' };
      }
      return {
        ok: true,
        taskId,
        approvalId: task.approvalId,
        buttonId: 'core:v1:approve:' + task.approvalId,
        executionId: task.executionId
      };
    },
    async prepareTaskExecutionRequest({ request, approvalId, expiresAt, now = Date.now() } = {}) {
      if (previewOnly || !executionService) return { ok: false, code: 'TASK_EXECUTION_UNAVAILABLE' };
      if (!request || typeof request !== 'object') return { ok: false, code: 'TASK_EXECUTION_REQUEST_INVALID' };
      const found = await getTask(taskStore, request.actorId, request.taskId);
      if (!found.ok) return found;
      const checked = validateTaskExecutionRequest(request, {
        actorId: found.task.actorId,
        taskId: found.task.taskId,
        capabilityId: found.task.capabilityId
      });
      if (!checked.ok) return checked;
      if (found.task.status !== 'PREPARED' || found.task.executionId || found.task.approvalId) {
        return { ok: false, code: 'TASK_NOT_READY_FOR_ACTION_PREPARATION' };
      }
      return runtime.prepareTaskAction({
        actorId: checked.request.actorId,
        taskId: checked.request.taskId,
        approvalId,
        expiresAt,
        provider: checked.request.provider,
        domain: checked.request.domain,
        action: checked.request.action,
        actionInput: checked.request.actionInput,
        accountId: checked.request.accountId,
        now
      });
    },
    async prepareTaskAction(input = {}) {
      const { actorId, taskId, approvalId, expiresAt, provider, domain, action, actionInput, accountId, now = Date.now() } = input;
      if (previewOnly || !executionService) return { ok: false, code: 'TASK_EXECUTION_UNAVAILABLE' };
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      if (found.task.status !== 'PREPARED' || found.task.executionId || found.task.approvalId) {
        return { ok: false, code: 'TASK_NOT_READY_FOR_ACTION_PREPARATION' };
      }
      const prepared = await prepareCoreAction({
        executionService, approvalStore, actorId, taskId, approvalId, expiresAt,
        provider, domain, action, input: actionInput, accountId, assertWriteOwnership, now
      });
      if (!prepared.ok) return prepared;
      const saved = await transitionTask(taskStore, {
        actorId, taskId, expectedVersion: found.task.version, nextStatus: 'AWAITING_APPROVAL',
        patch: {
          preparedActionRef: [provider, domain, action].join(':'),
          approvalId,
          executionId: prepared.execution.id
        }
      }, now);
      if (!saved.ok) return { ok: false, code: 'TASK_ACTION_PREPARED_BUT_TASK_LINK_PENDING', retrySafe: true, executionId: prepared.execution.id };
      return { ...prepared, task: saved.task };
    },
    async executeTaskAction(input = {}) {
      const { actorId, taskId, approvalId, now = Date.now(), deliveryContext = null } = input;
      if (previewOnly || !executionService) return { ok: false, code: 'TASK_EXECUTION_UNAVAILABLE' };
      if (!deliveryContext || !['GREEN_API', 'META_WEBHOOK'].includes(deliveryContext.provider) ||
          typeof deliveryContext.inboundEventId !== 'string' ||
          !/^\d{7,15}$/.test(deliveryContext.recipient || '')) return { ok: false, code: 'AUTHENTICATED_RESPONSE_DELIVERY_CONTEXT_REQUIRED' };

      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const task = found.task;
      if (!['AWAITING_APPROVAL', 'EXECUTING'].includes(task.status) || task.approvalId !== approvalId ||
          typeof task.executionId !== 'string' || !task.executionId) {
        return { ok: false, code: 'TASK_APPROVAL_BINDING_MISMATCH' };
      }
      const result = await executeCoreAction({
        executionService, approvalStore, actorId, taskId,
        executionId: task.executionId, approvalId, assertWriteOwnership, now,
        onExecutionClaim: async () => {
          const latest = await getTask(taskStore, actorId, taskId);
          if (!latest.ok || !['AWAITING_APPROVAL', 'EXECUTING'].includes(latest.task.status) ||
              latest.task.approvalId !== approvalId || latest.task.executionId !== task.executionId) {
            return { ok: false, code: 'TASK_EXECUTION_CLAIM_CONFLICT' };
          }
          if (latest.task.status === 'EXECUTING') return { ok: true, task: latest.task };
          return transitionTask(taskStore, {
            actorId, taskId, expectedVersion: latest.task.version, nextStatus: 'EXECUTING',
            patch: { executionId: task.executionId, approvalId }
          }, now);
        }
      });
      const latest = await getTask(taskStore, actorId, taskId);
      if (!latest.ok || latest.task.status !== 'EXECUTING') return { ...result, taskPersistence: 'PENDING' };
      const execution = result.execution || null;
      if (result.outcome === 'VERIFIED_SUCCESS' && result.completionEvidence) {
        const saved = await completeTaskAndQueueResponse({
          actorId, task: latest.task,
          patch: {
            providerReceipt: execution?.evidence || null,
            completionEvidence: result.completionEvidence
          },
          deliveryContext, now
        });
        return { ...result, task: saved.ok ? saved.task : null, taskPersistence: saved.ok ? 'CONFIRMED' : 'PENDING' };
      }
      if (execution?.state === 'PREPARED') {
        // No provider submission has been claimed yet. Keep the task EXECUTING
        // so recoverTaskAction can resume with the already-consumed approval.
        return { ...result, task: latest.task, taskPersistence: 'CONFIRMED', retrySafe: true };
      }
      if (execution?.state === 'FAILED' || result.outcome === 'FAILED') {
        const saved = await transitionTask(taskStore, {
          actorId, taskId, expectedVersion: latest.task.version, nextStatus: 'FAILED',
          patch: { failureCode: execution?.errorCode || result.code || 'PROVIDER_EXECUTION_FAILED' }
        }, now);
        return { ...result, task: saved.ok ? saved.task : null, taskPersistence: saved.ok ? 'CONFIRMED' : 'PENDING' };
      }
      const saved = await transitionTask(taskStore, {
        actorId, taskId, expectedVersion: latest.task.version, nextStatus: 'UNCERTAIN',
        patch: {
          providerReceipt: execution?.evidence || null,
          failureCode: result.code || 'PROVIDER_OUTCOME_REQUIRES_RECONCILIATION'
        }
      }, now);
      return { ...result, task: saved.ok ? saved.task : null, taskPersistence: saved.ok ? 'CONFIRMED' : 'PENDING' };
    },
    async recoverTaskAction(input = {}) {
      const { actorId, taskId, now = Date.now(), deliveryContext = null } = input;
      if (previewOnly || !executionService || typeof executionService.recoverUnknown !== 'function') {
        
        return { ok: false, code: 'TASK_EXECUTION_RECOVERY_UNAVAILABLE' };
      }
      if (!deliveryContext || !['GREEN_API', 'META_WEBHOOK'].includes(deliveryContext.provider) ||
          typeof deliveryContext.inboundEventId !== 'string' ||
          !/^\d{7,15}$/.test(deliveryContext.recipient || '')) return { ok: false, code: 'AUTHENTICATED_RESPONSE_DELIVERY_CONTEXT_REQUIRED' };
      const found = await getTask(taskStore, actorId, taskId);
      if (!found.ok) return found;
      const task = found.task;
      if (!['EXECUTING', 'UNCERTAIN'].includes(task.status) ||
          typeof task.executionId !== 'string' || !task.executionId) {
        return { ok: false, code: 'TASK_NOT_RECOVERABLE' };
      }
      const executionRecord = await executionService.store?.get?.(task.executionId);
      if (executionRecord?.userId !== actorId) return { ok: false, code: 'EXECUTION_NOT_FOUND' };
      if (executionRecord.state === 'PREPARED') {
        // The task was fenced as EXECUTING, but the process stopped before
        // ExecutionService claimed PREPARED -> APPROVED. Resume only through
        // the same consumed, task-bound approval; the service CAS is the gate.
        return this.executeTaskAction({ actorId, taskId, approvalId: task.approvalId, now, deliveryContext });
      }
      let recovered;
      try { recovered = await executionService.recoverUnknown({ executionId: task.executionId, userId: actorId }); }
      catch (_) { return { ok: false, code: 'TASK_EXECUTION_RECOVERY_PENDING', retrySafe: true }; }
      if (!recovered || !['SUCCEEDED', 'FAILED', 'UNKNOWN'].includes(recovered.state)) {
        return { ok: false, code: 'EXECUTION_RECOVERY_RESULT_INVALID', retrySafe: true };
      }
      const latest = await getTask(taskStore, actorId, taskId);
      if (!latest.ok) return latest;
      const source = latest.task.status === 'UNCERTAIN' ? 'RECONCILIATION' : 'USER_OR_SYSTEM';
      if (recovered.state === 'SUCCEEDED') {
        const reference = recovered.evidence?.reference || recovered.evidence?.receiptId;
        if (typeof reference !== 'string' || !reference) {
          if (latest.task.status === 'EXECUTING') {
            await transitionTask(taskStore, {
              actorId, taskId, expectedVersion: latest.task.version, nextStatus: 'UNCERTAIN',
              patch: { failureCode: 'VERIFIED_PROVIDER_RECEIPT_REQUIRED' }
            }, now);
          }
          return { ok: false, code: 'VERIFIED_PROVIDER_RECEIPT_REQUIRED', retrySafe: true };
        }
        const completionEvidence = issueVerifiedCompletionEvidence({
          kind: 'provider_receipt', reference, taskId, executionId: task.executionId
        });
        const saved = await completeTaskAndQueueResponse({
          actorId, task: latest.task,
          patch: { providerReceipt: recovered.evidence, completionEvidence },
          source, deliveryContext, now
        });
        return saved.ok ? { ok: true, outcome: 'TASK_EXECUTION_RECOVERED', task: saved.task } : saved;
      }
      if (recovered.state === 'FAILED') {
        const saved = await transitionTask(taskStore, {
          actorId, taskId, expectedVersion: latest.task.version, nextStatus: 'FAILED',
          patch: { failureCode: recovered.errorCode || 'PROVIDER_EXECUTION_FAILED' },
          source
        }, now);
        return saved.ok ? { ok: true, outcome: 'TASK_EXECUTION_CONFIRMED_FAILED', task: saved.task } : saved;
      }
      if (latest.task.status === 'EXECUTING') {
        const saved = await transitionTask(taskStore, {
          actorId, taskId, expectedVersion: latest.task.version, nextStatus: 'UNCERTAIN',
          patch: { failureCode: recovered.errorCode || 'PROVIDER_OUTCOME_STILL_UNKNOWN' }
        }, now);
        if (!saved.ok) return saved;
      }
      return { ok: false, code: 'TASK_EXECUTION_STILL_UNCERTAIN', retrySafe: true, execution: recovered };
    },
    legacyStateReader,
    legacyFoodStateStore,
    educationStore,
    inspectLegacyFoodState(actorId) {
      if (!legacyFoodStateStore) {
        return Promise.resolve({ ok:false, code:'LEGACY_FOOD_WORKER_DB_OR_SENDER_FENCE_NOT_CONFIGURED' });
      }
      return legacyFoodStateStore.read(actorId);
    },
    inspectLegacyState(actorId) {
      if (!legacyStateReader) {
        return Promise.resolve({ ok:false, code:'LEGACY_WORKER_DB_NOT_CONFIGURED' });
      }
      return legacyStateReader.readSnapshot(actorId).then(inventoryLegacySnapshot);
    },
    capabilityRegistry,
    getAssistantCapabilityReadiness() {
      return capabilityRegistry.list().map(item => ({
        capabilityId:item.capabilityId,
        intents:[...item.intents],
        supportedIntents:[...item.supportedIntents],
        availability:item.availability,
        requiresApproval:item.requiresApproval
      }));
    },
    async getAssistantOperatingDashboard({ actorId, now = Date.now() } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim()) {
        return { ok:false,code:'ASSISTANT_DASHBOARD_ACTOR_REQUIRED' };
      }
      try {
        const [tasks,journeys]=await Promise.all([
          taskStore.listByActor(actorId),
          journeyStore.listByActor(actorId)
        ]);
        if (!Array.isArray(tasks) || !Array.isArray(journeys)) {
          return { ok:false,code:'ASSISTANT_DASHBOARD_STATE_INVALID',retrySafe:true };
        }
        return buildAssistantOperatingDashboard({
          tasks:tasks.filter(item=>item.actorId===actorId),
          journeys:journeys.filter(item=>item.actorId===actorId),
          now
        });
      } catch (_) {
        return { ok:false,code:'ASSISTANT_DASHBOARD_LOOKUP_FAILED',retrySafe:true };
      }
    },

    professionalProfiles,
    verifyProfessionalReviewerAuthority(input) {
      if (!professionalAuthority) return Promise.resolve({ ok: false, code: 'PROFESSIONAL_AUTHORITY_VERIFICATION_NOT_CONFIGURED' });
      return professionalAuthority.verifyReviewer(input);
    },
    submitProfessionalReviewDecision(input) {
      if (!professionalAuthority) return Promise.resolve({ ok: false, code: 'PROFESSIONAL_AUTHORITY_VERIFICATION_NOT_CONFIGURED' });
      return professionalAuthority.submitReviewDecision(input);
    },
    listProfessionalNativeTools() {
      return professionalNativeTools.list();
    },
    runProfessionalNativeTool(input) {
      return professionalNativeTools.run(input);
    },
    listConnectedProfessionalTools(input) {
      return professionalExternalTools.listAvailableTools(input);
    },
    listProfessionalTools(input) {
      return professionalToolRegistry.list(input);
    },
    runProfessionalTool(input) {
      return professionalToolRegistry.run(input);
    },
    invokeConnectedProfessionalTool(input) {
      return professionalExternalTools.invoke(input);
    },
    saveProfessionalProfile(input) {
      if (!professionalProfiles) return { ok: false, code: 'PROFESSIONAL_PROFILE_STORE_NOT_CONFIGURED' };
      return professionalProfiles.save(input);
    },
    listProfessionalProfiles(input) {
      if (!professionalProfiles) return Promise.resolve({ ok: false, code: 'PROFESSIONAL_PROFILE_STORE_NOT_CONFIGURED' });
      return professionalProfiles.list(input);
    },
    activateProfessionalProfile(input) {
      if (!professionalProfiles) return Promise.resolve({ ok: false, code: 'PROFESSIONAL_PROFILE_STORE_NOT_CONFIGURED' });
      return professionalProfiles.activate(input);
    },
    linkProfessionalVaultDocument(input) {
      return professionalWork.linkProfessionalVaultDocument(input);
    },
    uploadProfessionalVaultDocument(input) {
      return professionalWork.uploadProfessionalVaultDocument(input);
    },
    listProfessionalVaultDocuments(input) {
      return professionalWork.listProfessionalVaultDocuments(input);
    },
    getProfessionalVaultDocument(input) {
      return professionalWork.getProfessionalVaultDocument(input);
    },
    saveProfessionalWorkProduct(input) {
      return professionalWork.saveWorkProduct(input);
    },
    listProfessionalWork(input) {
      return professionalWork.list(input);
    },
    resumeProfessionalWork(input) {
      return professionalWork.resume(input);
    },
    recordProfessionalWorkProgress(input) {
      return professionalWork.advance(input);
    },
    recordProfessionalLifecycleStage(input) {
      return professionalWork.recordLifecycleStage(input);
    },
    getProfessionalOperatingDashboard(input) {
      return professionalWork.getOperatingDashboard(input);
    },
    getProfessionalDailyBriefing(input) {
      return professionalWork.getDailyBriefing(input);
    },
    getProfessionalGrowthOpportunities(input) {
      return professionalWork.getGrowthOpportunities(input);
    },
    setProfessionalReminderPreference(input) {
      return professionalWork.setReminderPreference(input);
    },
    getProfessionalReminderPlan(input) {
      return professionalWork.getReminderPlan(input);
    },
    getProfessionalResearchKnowledgeBrief(input) {
      return professionalWork.getResearchKnowledgeBrief(input);
    },
    async searchAndSaveProfessionalResearch({ actorId, taskId, expectedVersion, providerId, toolId,
      query, jurisdiction = null, topic = null, limit = 10, now = Date.now() } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim() ||
          typeof taskId !== 'string' || !taskId.trim() ||
          typeof providerId !== 'string' || !providerId.trim() ||
          typeof toolId !== 'string' || !toolId.trim() ||
          typeof query !== 'string' || !query.trim() || query.length > 300 ||
          (jurisdiction != null && (typeof jurisdiction !== 'string' || jurisdiction.length > 120)) ||
          (topic != null && (typeof topic !== 'string' || topic.length > 240)) ||
          !Number.isInteger(limit) || limit < 1 || limit > 30 || !Number.isFinite(now)) {
        return { ok: false, code: 'PROFESSIONAL_RESEARCH_SEARCH_INPUT_INVALID' };
      }
      const discovery = await professionalToolRegistry.list({ actorId });
      if (!discovery.ok) return discovery;
      const descriptor = discovery.tools.find((item) =>
        item.providerId === providerId && item.toolId === toolId);
      if (!descriptor || descriptor.kind !== 'CONNECTED_EXTERNAL' ||
          descriptor.category !== 'RESEARCH' || descriptor.readOnly !== true ||
          descriptor.requiresApproval !== false) {
        return { ok: false, code: 'PROFESSIONAL_RESEARCH_PROVIDER_TOOL_NOT_AVAILABLE' };
      }
      const invoked = await professionalToolRegistry.run({
        actorId, providerId, toolId,
        input: { query: query.trim(), jurisdiction, topic, limit }
      });
      if (!invoked.ok) return invoked;
      const data = invoked.result;
      if (!data || !Array.isArray(data.results)) {
        return { ok: false, code: 'PROFESSIONAL_RESEARCH_PROVIDER_RESULT_INVALID' };
      }
      const imported = await professionalWork.importProfessionalResearchResults({
        actorId, taskId, expectedVersion, query: query.trim(), results: data.results.slice(0, limit), now
      });
      if (!imported.ok) return imported;
      return {
        ...imported,
        providerId, toolId,
        providerReceipt: invoked.providerReceipt || null,
        externalSearchPerformed: true,
        sourceVerification: 'NOT_INDEPENDENTLY_VERIFIED'
      };
    },
    recordProfessionalProject(input) {
      return professionalWork.recordProject(input);
    },
    recordProfessionalAction(input) {
      return professionalWork.recordAction(input);
    },
    recordProfessionalDecision(input) {
      return professionalWork.recordDecision(input);
    },
    recordProfessionalMeeting(input) {
      return professionalWork.recordMeeting(input);
    },
    addProfessionalKnowledge(input) {
      return professionalWork.addKnowledge(input);
    },
    addProfessionalResearchSource(input) {
      return professionalWork.addResearchSource(input);
    },
    createProfessionalHandover(input) {
      return professionalWork.createHandover(input);
    },
    reviewProfessionalWorkProduct(input) {
      return professionalWork.runWorkProductQualityReview(input);
    },
    recordProfessionalPracticeOperation(input) {
      return professionalWork.recordPracticeOperation(input);
    },
    updateProfessionalAction(input) {
      return professionalWork.updateProfessionalAction(input);
    },
    requestProfessionalChange(input) {
      return professionalWork.recordChangeRequest(input);
    },
    confirmProfessionalClientWhatsAppConsent(input) {
      return professionalWork.confirmClientWhatsAppConsent(input);
    },
    getProfessionalClientEngagementStatus(input) {\n      return professionalWork.getClientEngagementStatus(input);\n    },\n    recordProfessionalClientReply(input) {\n      return professionalWork.recordProfessionalClientReply(input);\n    },\n    recordProfessionalClientDecisionAcknowledgement(input) {\n      return professionalWork.recordClientDecisionAcknowledgement(input);\n    },\n    recordProfessionalClientDocumentSubmission(input) {\n      return professionalWork.recordClientDocumentSubmission(input);\n    },\n    recordProfessionalClientMemberMessage(input) {\n      return professionalWork.recordClientMessageFromMember(input);\n    },\n    shareProfessionalClientDocument(input) {\n      return professionalWork.shareClientDocument(input);\n    },\n    shareProfessionalClientItem(input) {
      return professionalWork.shareClientItem(input);
    },
    getProfessionalClientWorkspace(input) {
      return professionalWork.getClientWorkspace(input);
    },
    issueProfessionalClientWhatsAppInvitation(input) {
      return professionalWork.issueClientWhatsAppInvitation(input);
    },
    listProfessionalClientTeamMembers(input) {
      return professionalWork.listClientTeamMembers(input);
    },
    revokeProfessionalClientTeamMember(input) {
      return professionalWork.revokeClientTeamMember(input);
    },
    issueProfessionalClientIntakeToken(input) {
      return professionalWork.issueClientIntakeToken(input);
    },
    revokeProfessionalClientIntakeTokens(input) {
      return professionalWork.revokeClientIntakeTokens(input);
    },
    recordProfessionalClientContext(input) {
      return professionalWork.recordClientContext(input);
    },
    validateProfessionalProfile(profile, expected = {}) {
      return validateProfessionalProfile(profile, expected);
    },
    resolveProfessionalContext(profiles, selection = {}) {
      return resolveProfessionalContext(profiles, selection);
    },
    buildProfessionalTaskContext(profile, task = {}) {
      return buildProfessionalTaskContext(profile, task);
    },
    proposeProfessionalAdaptation(profile, proposal = {}) {
      return proposeProfessionalAdaptation(profile, proposal);
    },

    async prepareMarketplacePublicationApproval({ actorId, listingId, now = Date.now() } = {}) {
      if (previewOnly) return { ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      if (assertWriteOwnership) {
        try { await assertWriteOwnership(); }
        catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
      }
      const found = await marketplaceStore.getOwnedListing(actorId,listingId);
      if (!found?.ok) return found;
      const listing = found.listing;
      if (listing.status !== 'DRAFT' || !Number.isSafeInteger(listing.version) ||
          !Number.isSafeInteger(listing.asking_price_cents) || listing.asking_price_cents <= 0) {
        return {ok:false,code:'MARKETPLACE_LISTING_NOT_READY_FOR_PUBLICATION'};
      }
      const targetRef = JSON.stringify({provider:'MARKETPLACE',domain:'LISTING',accountId:listingId});
      const actionId = 'MARKETPLACE:LISTING:PUBLISH';
      const payload = {
        actorId,taskId:listing.source_task_id,listingId,version:listing.version,
        item:listing.item_name,description:listing.description,condition:listing.condition_label,
        askingPriceCents:listing.asking_price_cents,currency:listing.currency,
        locality:listing.locality,category:listing.category,sellerContactConsent:false
      };
      const digest = async (value) => {
        const bytes = new TextEncoder().encode(JSON.stringify(value));
        const hash = await crypto.subtle.digest('SHA-256',bytes);
        return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
      };
      const payloadHash = await digest(payload);
      const previewHash = await digest({title:'Publish Marketplace listing',payload});
      const previousApprovalId = listing.publication_approval_id || null;
      let approval = previousApprovalId ? await approvalStore.get(actorId,previousApprovalId) : null;
      const reusable = approval && ['PENDING','CONSUMED'].includes(approval.status) &&
        approval.actorId === actorId && approval.taskId === listing.source_task_id &&
        approval.actionId === actionId && approval.targetRef === targetRef &&
        approval.payloadHash === payloadHash && approval.previewHash === previewHash &&
        approval.stateVersion === listing.version &&
        (approval.status === 'CONSUMED' || approval.expiresAt > now);
      if (!reusable) {
        const approvalId = 'mplpub-' + listingId + '-' + listing.version + '-' + crypto.randomUUID().replaceAll('-','');
        const expiresAt = now + 15*60*1000;
        const created = await createApproval(approvalStore,{
          approvalId,actorId,taskId:listing.source_task_id,actionId,targetRef,
          payloadHash,previewHash,stateVersion:listing.version,expiresAt
        },now);
        if (!created.ok) return created;
        const bound = await marketplaceStore.bindPublicationApproval({
          actorId,listingId,expectedVersion:listing.version,
          previousApprovalId,approvalId,actionId
        });
        if (!bound?.ok) {
          await revokeApproval(approvalStore,{actorId,approvalId},now);
          return bound;
        }
        approval = created.approval;
      }
      if (!approval) return {ok:false,code:'MARKETPLACE_PUBLICATION_APPROVAL_CONFLICT'};
      return {
        ok:true,approvalId,buttonId:'core:v1:marketplace-publish:'+approvalId,
        expiresAt:approval.expiresAt,
        preview:{
          item:listing.item_name,description:listing.description,condition:listing.condition_label,
          askingPriceCents:listing.asking_price_cents,currency:listing.currency,
          locality:listing.locality,category:listing.category,
          sellerContactShared:false,publicationStatus:'NOT_YET_PUBLISHED'
        }
      };
    },
    async approveMarketplacePublication({ actorId, approvalId, now = Date.now() } = {}) {
      if (previewOnly) return {ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'};
      if (assertWriteOwnership) {
        try { await assertWriteOwnership(); }
        catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
      }
      if (typeof actorId !== 'string' || !actorId || typeof approvalId !== 'string' ||
          !/^mplpub-[A-Za-z0-9._:-]{3,180}$/.test(approvalId)) {
        return {ok:false,code:'MARKETPLACE_PUBLICATION_APPROVAL_REFERENCE_INVALID'};
      }
      const approval = await approvalStore.get(actorId,approvalId);
      if (!approval || approval.actorId !== actorId ||
          approval.actionId !== 'MARKETPLACE:LISTING:PUBLISH' ||
          approval.status === 'REVOKED' || approval.status === 'EXPIRED') {
        return {ok:false,code:'MARKETPLACE_PUBLICATION_APPROVAL_NOT_ACTIONABLE'};
      }
      let target;
      try { target = JSON.parse(approval.targetRef); } catch (_) { return {ok:false,code:'MARKETPLACE_PUBLICATION_TARGET_INVALID'}; }
      if (target?.provider !== 'MARKETPLACE' || target?.domain !== 'LISTING' ||
          typeof target.accountId !== 'string') return {ok:false,code:'MARKETPLACE_PUBLICATION_TARGET_INVALID'};
      if (approval.status === 'PENDING') {
        const consumed = await consumeApproval(approvalStore,{
          actorId,approvalId,taskId:approval.taskId,actionId:approval.actionId,
          targetRef:approval.targetRef,payloadHash:approval.payloadHash,
          previewHash:approval.previewHash,stateVersion:approval.stateVersion
        },now);
        if (!consumed.ok) return consumed;
      } else if (approval.status !== 'CONSUMED') {
        return {ok:false,code:'MARKETPLACE_PUBLICATION_APPROVAL_NOT_ACTIONABLE'};
      }
      const published = await marketplaceStore.publishListing({
        actorId,listingId:target.accountId,expectedVersion:approval.stateVersion,
        approvalId,sellerContactConsent:false
      },now);
      if (!published?.ok) return published;
      return {ok:true,outcome:'MARKETPLACE_LISTING_PUBLISHED',listing:published.listing,
        approvalId,replay:approval.status==='CONSUMED'};
    },

    marketplaceSearch(input = {}) {
      return marketplaceStore.searchPublished(input, input.now ?? Date.now());
    },
    publishMarketplaceListing(input = {}) {
      return marketplaceStore.publishListing(input, input.now ?? Date.now());
    },
    withdrawMarketplaceListing(input = {}) {
      return marketplaceStore.withdrawListing(input, input.now ?? Date.now());
    },
    async setMarketplaceListingStatus(input = {}) {
      if (previewOnly) return {ok:false,code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED'};
      if (assertWriteOwnership) {
        try { await assertWriteOwnership(); }
        catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
      }
      return marketplaceStore.setPublishedListingStatus(input, input.now ?? Date.now());
    },
    createMarketplaceEnquiry(input = {}) {
      return marketplaceStore.createEnquiry(input, input.now ?? Date.now());
    },
    sendMarketplaceEnquiryMessage(input = {}) {
      return marketplaceStore.sendEnquiryMessage(input, input.now ?? Date.now());
    },
    setMarketplaceEnquiryStatus(input = {}) {
      return marketplaceStore.setEnquiryStatus(input, input.now ?? Date.now());
    },
    listMarketplaceEnquiries(actorId, limit = 50) {
      return marketplaceStore.listEnquiries(actorId, limit);
    },
    getMarketplaceEnquiryConversation(actorId, enquiryId, limit = 100) {
      return marketplaceStore.getEnquiryConversation(actorId, enquiryId, limit);
    },

    coordinateInbound({
      message,
      payload = null,
      actorId,
      provider,
      eventId,
      eventTimestamp,
      validatedInterpretation = null,
      workerClaimToken = null,
      now
    } = {}) {
      return coordinateInboundMessage({
        env,
        message,
        payload,
        actorId,
        provider,
        eventId,
        eventTimestamp,
        now,
        validatedInterpretation,
        workerClaimToken,
        interpretInbound: interpretInbound || undefined,
        eventStore,
        recoverInboundEvent,
        journeyStore,
        taskStore,
        capabilityRegistry,
        taskAdapters: activeTaskAdapters,
        journeyAdapters: activeJourneyAdapters,
        adapterContext: tradesNotificationHandler ? { queueTradesNotification: tradesNotificationHandler } : {},
        resolveProfessionalWorkContext: resolveProfessionalContextForActor,
        resolveProfessionalToolContext: ({ actorId }) => professionalToolRegistry.list({ actorId }),
        resolveAnswerSchema: (journey) => resolveWorkLifeAnswerSchema(journey) || resolveTenderAnswerSchema(journey) || resolveApplicationPackAnswerSchema(journey) || resolveEmploymentOnboardingAnswerSchema(journey) || resolvePublicClickCollectAnswerSchema(journey) || resolveGroundTransportAnswerSchema(journey) || resolveTradesIntakeAnswerSchema(journey) || resolveSaServicePreparationAnswerSchema(journey) || resolveLegalNavigationAnswerSchema(journey) || resolveTravelPreparationAnswerSchema(journey) || resolveHealthNavigationAnswerSchema(journey) || resolveInsuranceNavigationAnswerSchema(journey) || resolveMarketplacePreparationAnswerSchema(journey) || resolveSchoolAdmissionsAnswerSchema(journey)
      });
    },
    coordinateInboundEnvelope({ envelope, validatedInterpretation = null, workerClaimToken = null, now } = {}) {
      if (!envelope || envelope.schemaVersion !== '2.0' ||
          typeof envelope.provider !== 'string' || typeof envelope.eventId !== 'string' ||
          typeof envelope.actorId !== 'string' || !Number.isSafeInteger(envelope.receivedAt) ||
          !envelope.content || typeof envelope.content.type !== 'string') {
        return Promise.resolve({ ok: false, code: 'INVALID_TYPED_INBOUND_ENVELOPE' });
      }
      if (envelope.content.type === 'TEXT') {
        if (typeof envelope.content.text !== 'string') {
          return Promise.resolve({ ok: false, code: 'INBOUND_TEXT_INVALID' });
        }
        return coordinateInbound({
          message: envelope.content.text,
          payload: { schemaVersion: envelope.schemaVersion, content: envelope.content, correlationId: envelope.correlationId || null },
          actorId: envelope.actorId,
          provider: envelope.provider,
          eventId: envelope.eventId,
          eventTimestamp: envelope.receivedAt,
          validatedInterpretation,
          workerClaimToken,
          now
        });
      }
      return coordinateTypedInboundEvent({
        envelope, eventStore, modalityAdapters,
        adapterContext: {
          ...modalityAdapterContext,
          core: {
            taskStore, approvalStore, consentStore, vaultStore,
            recordConsentEvidence: (input = {}) => recordConsent(
              consentStore, input, Number.isSafeInteger(input.now) ? input.now : Date.now()
            ),
            verifyConsentEvidence: (input = {}) => verifyConsent(
              consentStore, input, Number.isSafeInteger(input.now) ? input.now : Date.now()
            ),
            async attachTenderDocument(input = {}) {
              if (previewOnly) return { ok: false, code: 'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
              try { if (assertWriteOwnership) await assertWriteOwnership(); }
              catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
              let vaultOwnerId = null;
              try {
                vaultOwnerId = typeof resolveProfessionalVaultOwner === 'function'
                  ? await resolveProfessionalVaultOwner({ actorId: input.actorId }) : null;
              } catch (_) { return { ok: false, code: 'TENDER_VAULT_OWNER_UNAVAILABLE' }; }
              return attachTenderDocumentToVault({
                ...input, taskStore, approvalStore, consentStore, vaultStore,
                vaultOwnerId,
                resolveDocumentMedia: modalityAdapterContext.resolveDocumentMedia
              });
            }
          }
        },
        workerClaimToken, now
      });
    }
  };
  if (!previewOnly) {
    const taskButtonAdapter = executionService ? createTaskApprovalButtonAdapter({
      approvalStore, taskStore,
      executeTaskAction: (input) => runtime.executeTaskAction(input),
      recoverTaskAction: (input) => runtime.recoverTaskAction(input),
      assertWriteOwnership
    }) : null;
    const candidateCvReviewButtonAdapter = createCandidateCvReviewButtonAdapter({
      db:employmentDomainDb, approvalStore, taskStore, assertWriteOwnership
    });
    const marketplacePublicationButtonAdapter = createMarketplacePublicationButtonAdapter({
      approveMarketplacePublication: (input) => runtime.approveMarketplacePublication(input)
    });
    const marketplaceEnquiryButtonAdapter = createMarketplaceEnquiryButtonAdapter({
      createMarketplaceEnquiry: (input) => runtime.createMarketplaceEnquiry(input)
    });
    const marketplaceEnquiryReplyButtonAdapter = createMarketplaceEnquiryReplyButtonAdapter({
      sendMarketplaceEnquiryMessage: (input) => runtime.sendMarketplaceEnquiryMessage(input)
    });
    const marketplaceListingStatusButtonAdapter = createMarketplaceListingStatusButtonAdapter({
      setMarketplaceListingStatus: (input) => runtime.setMarketplaceListingStatus(input)
    });
    const existingButtonAdapter = modalityAdapters.BUTTON || null;
    const routeButton = async (input, method) => {
      const buttonId = input?.envelope?.content?.buttonId;
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:marketplace-publish:')) {
        return marketplacePublicationButtonAdapter[method](input);
      }
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:marketplace-enquire:')) {
        return marketplaceEnquiryButtonAdapter[method](input);
      }
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:marketplace-listing:')) {
        return marketplaceListingStatusButtonAdapter[method](input);
      }
      if (typeof buttonId === 'string' &&
          (buttonId.startsWith('core:v1:marketplace-reply:') ||
           buttonId.startsWith('core:v1:marketplace-buyer-reply:'))) {
        return marketplaceEnquiryReplyButtonAdapter[method](input);
      }
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:merchant-refund-review:')) {
        if (method !== 'handle') return { ok: false, code: 'MERCHANT_REFUND_REVIEW_RECONCILIATION_UNSUPPORTED' };
        const parts = buttonId.split(':');
        const refundId = parts[3];
        const role = parts[4];
        if (parts.length !== 5 || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(refundId || '') ||
            !['MERCHANT_REFUND_APPROVER','INDEPENDENT_REFUND_REVIEWER'].includes(role)) {
          return { ok: false, code: 'MERCHANT_REFUND_REVIEW_BUTTON_INVALID' };
        }
        const reviewed = await runtime.approveAndSubmitUniversalMerchantRefund({
          refundId, reviewerId: input.actorId, role
        });
        if (reviewed?.ok) {
          const refundRecord = await universalMerchantOrders.getRefundById(refundId);
          const recipient = input?.envelope?.authenticatedRecipientPhone;
          const provider = input?.envelope?.provider;
          const inboundEventId = input?.envelope?.eventId;
          if (refundRecord?.ok && typeof recipient === 'string' && /^\d{7,15}$/.test(recipient) &&
              typeof provider === 'string' && typeof inboundEventId === 'string') {
            const responseText = reviewed.outcome === 'MERCHANT_REFUND_REVIEW_RECORDED'
              ? 'Your refund review has been recorded. A separate authorised reviewer must approve it before mrAI submits anything to Paystack.'
              : reviewed.outcome === 'MERCHANT_REFUND_PROCESSED'
                ? 'Paystack reports that this refund has been processed. Your bank may still take up to 10 business days to credit the account.'
                : 'The refund request has been submitted to Paystack. It is not complete yet; mrAI will update the status only from verified provider evidence.';
            const notice = await responseOutbox.enqueue({
              actorId: input.actorId, provider, inboundEventId,
              taskId: refundId, executionId: 'merchant-refund-review:' + refundId + ':' + role,
              recipient, responseText
            });
            let customerNoticeQueued = false;
            if (['MERCHANT_REFUND_SUBMITTED','MERCHANT_REFUND_PROCESSED'].includes(reviewed.outcome) &&
                refundRecord.refund.actor_id && refundRecord.refund.order_id && tradesActorLinkStore) {
              try {
                const customer = await tradesActorLinkStore.resolveRecipient({
                  actorId: refundRecord.refund.actor_id
                });
                const customerOrder = await universalMerchantOrders.getOwnedOrder(
                  refundRecord.refund.actor_id, refundRecord.refund.order_id
                );
                if (customer?.ok && customer.provider === 'GREEN_API' &&
                    typeof customer.address === 'string' && customerOrder?.ok) {
                  const customerPhone = customer.address.replace(/@c\.us$/,'');
                  if (/^\d{7,15}$/.test(customerPhone)) {
                    const customerNotice = await responseOutbox.enqueue({
                      actorId: refundRecord.refund.actor_id, provider: 'GREEN_API',
                      inboundEventId: 'core-refund-submitted:' + refundRecord.refund.refund_reference,
                      taskId: customerOrder.order.task_id,
                      executionId: 'merchant-refund-submitted:' + refundId,
                      recipient: customerPhone,
                      responseText: reviewed.outcome === 'MERCHANT_REFUND_PROCESSED'
                        ? 'Paystack reports that your refund has been processed. Your bank may take up to 10 business days to credit the account.'
                        : 'Your refund has been submitted to Paystack. It is not complete yet; mrAI will update you when the provider confirms its status.'
                    });
                    customerNoticeQueued = customerNotice?.ok === true;
                  }
                }
              } catch {}
            }
            return { ...reviewed, reviewNoticeQueued: notice?.ok === true, customerNoticeQueued };
          }
        }
        return reviewed;
      }
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:merchant-approve:')) {
        const approved = await merchantOrderApprovalAdapter[method](input);
        if (!approved?.ok || method !== 'handle' ||
            !['MERCHANT_ORDER_APPROVED','MERCHANT_ORDER_ALREADY_APPROVED','MERCHANT_ORDER_APPROVAL_RECOVERED'].includes(approved.outcome)) {
          return approved;
        }
        const payment = await runtime.startUniversalMerchantPayment({
          actorId: input.actorId, orderId: approved.orderId
        });
        const foundOrder = await universalMerchantOrders.getOwnedOrder(input.actorId, approved.orderId);
        const order = foundOrder?.ok ? foundOrder.order : null;
        const recipient = input?.envelope?.authenticatedRecipientPhone;
        const provider = input?.envelope?.provider;
        const inboundEventId = input?.envelope?.eventId;
        let paymentNotice = null;
        if (order && typeof recipient === 'string' && /^\d{7,15}$/.test(recipient) &&
            typeof provider === 'string' && typeof inboundEventId === 'string') {
          const money = Number.isSafeInteger(order.customer_total_cents)
            ? 'R' + (order.customer_total_cents / 100).toFixed(2) : 'the approved amount';
          const responseText = payment?.ok && payment.outcome === 'MERCHANT_PAYMENT_SESSION_READY'
            ? 'Your order is approved. Amount: ' + money + '. Complete payment securely here: ' +
              payment.checkoutUrl + '. This link expires at ' + new Date(payment.expiresAt).toISOString() +
              '. Your order is not paid until mrAI verifies payment directly with Paystack.'
            : 'Your order approval is recorded. Secure checkout is not available yet (' +
              String(payment?.code || 'PAYMENT_SETUP_UNAVAILABLE') +
              '). No payment has been taken. mrAI will not submit the order until payment is verified.';
          paymentNotice = await responseOutbox.enqueue({
            actorId: input.actorId, provider, inboundEventId,
            taskId: order.task_id,
            executionId: 'merchant-payment:' + approved.orderId,
            recipient, responseText
          });
        }
        return { ...approved, payment: payment?.ok ? {
          outcome: payment.outcome, provider: payment.provider,
          amountCents: payment.amountCents, currency: payment.currency,
          expiresAt: payment.expiresAt
        } : { ok: false, code: payment?.code || 'PAYMENT_SETUP_UNAVAILABLE' },
        paymentNotice: paymentNotice?.ok ? { queued: true, created: paymentNotice.created === true } :
          { queued: false, code: paymentNotice?.code || 'PAYMENT_NOTICE_CONTEXT_UNAVAILABLE' } };
      }
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:merchant-collected:')) {
        return merchantCollectionConfirmationAdapter[method](input);
      }
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:candidate-cv-approve:')) {
        if (method !== 'handle') return {ok:false,code:'CANDIDATE_CV_APPROVAL_RECONCILIATION_UNSUPPORTED'};
        return candidateCvReviewButtonAdapter.handle(input);
      }
      if (typeof buttonId === 'string' && buttonId.startsWith('core:v1:approve:') && taskButtonAdapter) {
        return taskButtonAdapter[method](input);
      }
      if (existingButtonAdapter) return existingButtonAdapter[method](input);
      return { ok: false, code: 'INBOUND_BUTTON_ACTION_UNSUPPORTED' };
    };
    modalityAdapters = {
      ...modalityAdapters,
      BUTTON: {
        handle: (input) => routeButton(input, 'handle'),
        reconcile: (input) => routeButton(input, 'reconcile')
      }
    };
  }
  return Object.freeze(runtime);
}
