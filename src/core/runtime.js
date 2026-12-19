/**
 * Core 2.0 runtime composition root.
 *
 * This creates isolated D1 stores and registers the first candidate-facing
 * employment task/journey adapter. It is not imported by the production Worker;
 * deployment and webhook cutover remain separate, owner-approved steps.
 */
import { createD1JourneyStore } from './journeys/d1JourneyStore.js';
import { createD1TaskStore } from './tasks/d1TaskStore.js';
import { createD1InboundEventStore } from './orchestration/d1InboundEventStore.js';
import { D1PaystackProviderEventStore } from './payments/d1PaystackProviderEventStore.js';
import { createCapabilityRegistry, DEFAULT_CAPABILITY_REGISTRY } from './planning/capabilityRegistry.js';
import { coordinateInboundMessage, dispatchPlannedTasks } from './orchestration/inboundCoordinator.js';
import { cancelCoreTask } from './orchestration/cancellationCoordinator.js';
import { interpretInboundMessage } from './interpretation/interpreter.js';
import { interruptJourney, getJourney } from './journeys/journeyManager.js';
import { getTask } from './tasks/taskManager.js';
import { createEmploymentTaskAdapter } from './adapters/employmentTaskAdapter.js';
import { createD1ApprovalStore } from './policy/d1ApprovalStore.js';
import { createD1BusinessStateStore } from './business/d1BusinessStateStore.js';
import { createD1BusinessLedgerStateStore } from './business/d1BusinessLedgerStateStore.js';
import { createD1OrganizationAuthorityStore } from './organizations/d1OrganizationAuthorityStore.js';
import { prepareCoreAction, executeCoreAction } from './execution/executionGateway.js';
import { createPublicClickCollectTaskAdapter, resolvePublicClickCollectAnswerSchema } from './adapters/publicClickCollectTaskAdapter.js';
import { createBusinessBackOfficeReadAdapter } from './adapters/businessBackOfficeReadAdapter.js';
import { createBusinessTradesQuoteJourneyAdapter } from './adapters/businessTradesQuoteJourney.js';
import { resolveBusinessTradesQuoteAnswerSchema } from './adapters/businessTradesQuoteJourney.js';
import { createPersonalProfileReadAdapter } from './adapters/personalProfileReadAdapter.js';
import { createPersonalMemoryTaskAdapter } from './adapters/personalMemoryTaskAdapter.js';
import { createConversationAdapter } from './adapters/conversationAdapter.js';
import { createClarificationAdapter } from './adapters/clarificationAdapter.js';
import { createProjectManagementReadAdapter } from './adapters/projectManagementReadAdapter.js';
import { createD1ProjectApplicationService } from './projects/d1ProjectApplicationService.js';
import { ProjectCommandExecutionAdapter } from './projects/projectCommandExecutionAdapter.js';

import { createGuidedPublicServiceTaskAdapter, resolveGuidedPublicServiceAnswerSchema, resolveGuidedFinancialReferralAnswerSchema, resolveGuidedEducationApplicationAnswerSchema } from './adapters/guidedPublicServiceTaskAdapter.js';
import { createGuidedDisputeTaskAdapter } from './adapters/guidedDisputeTaskAdapter.js';
import { resolveEmploymentOnboardingAnswerSchema } from './adapters/employmentOnboardingJourney.js';
import { resolveApplicationPackAnswerSchema } from './adapters/applicationPackJourney.js';
import { createLegacyStateReader } from './compatibility/legacyStateReader.js';
import { createLegacyFoodStateStore } from './compatibility/legacyFoodStateStore.js';
import { inventoryLegacySnapshot } from './compatibility/legacyStateInventory.js';
import { coordinateTypedInboundEvent } from './transport/typedInboundCoordinator.js';
import { createOwnershipGuardedD1 } from './transport/ownershipGuardedDatabase.js';
import { createUniversalExecutionRuntime } from '../execution/runtime.js';
import { MRAI_CONSTITUTION_MANIFEST } from './planning/constitutionManifest.js';

export function createCoreV2Runtime({ env, deliverApplicationPack, executionService = null, capabilityAdapters = {}, modalityAdapters = {}, interpretInbound = null, assertWriteOwnership = null, inboundEventStore = null, projectService = null, resolveWorkspaceAuthorityContext = null, projectWorkspaceAuthority = null } = {}) {
  // Compose the shared encrypted execution service at the Core boundary by default.
  // Tests and controlled integrations may still inject an explicit service.
  const universalExecutionRuntime = executionService ? null : createUniversalExecutionRuntime(env);
  const resolvedExecutionService = executionService || universalExecutionRuntime?.service || null;
  const rawDb = env?.DB;
  if (!rawDb || typeof rawDb.prepare !== 'function' || typeof rawDb.batch !== 'function') {
    throw new TypeError('Core 2.0 requires the isolated D1 database binding');
  }
  if (!env?.AI || typeof env.AI.run !== 'function') {
    throw new TypeError('Core 2.0 requires the configured Workers AI binding');
  }
  if (interpretInbound !== null && typeof interpretInbound !== 'function') {
    throw new TypeError('Core 2.0 interpretInbound must be a validated interpreter function');
  }
  if (assertWriteOwnership !== null && typeof assertWriteOwnership !== 'function') {
    throw new TypeError('Core 2.0 assertWriteOwnership must be a function');
  }
  // Fence each D1 operation, not only the bridge entrypoint. A sender lease
  // can be lost while Core is awaiting interpretation or adapter work.
  const db = assertWriteOwnership
    ? createOwnershipGuardedD1(rawDb, assertWriteOwnership)
    : rawDb;

  const coreRecordEncryptionSecret = env?.EXECUTION_DATA_ENCRYPTION_KEY;
  if (typeof coreRecordEncryptionSecret !== 'string' || coreRecordEncryptionSecret.length < 32) {
    throw new TypeError('Core 2.0 requires EXECUTION_DATA_ENCRYPTION_KEY for encrypted task and journey persistence');
  }
  const journeyStore = createD1JourneyStore(db, { encryptionSecret: coreRecordEncryptionSecret });
  const taskStore = createD1TaskStore(db, { encryptionSecret: coreRecordEncryptionSecret });
  const eventStore = inboundEventStore || createD1InboundEventStore(db);
  // Payment-provider callbacks have a separate identity and retry lifecycle;
  // never pass them through the WhatsApp GREEN_API / META_WEBHOOK store.
  const paymentProviderEventStore = new D1PaystackProviderEventStore(db);
  if (!eventStore || typeof eventStore.claim !== 'function' ||
      typeof eventStore.complete !== 'function' ||
      typeof eventStore.markRecoveryRequired !== 'function' ||
      typeof eventStore.recordPreparedResult !== 'function' ||
      typeof eventStore.reclaimRecovery !== 'function') {
    throw new TypeError('Core 2.0 inboundEventStore must implement the durable inbound-event lifecycle contract');
  }
  const approvalStore = createD1ApprovalStore(db);
  const businessStateStore = createD1BusinessStateStore(db, { encryptionSecret: coreRecordEncryptionSecret });
  const businessLedgerStateStore = createD1BusinessLedgerStateStore(db, { encryptionSecret: coreRecordEncryptionSecret });
  const organizationAuthorityStore = createD1OrganizationAuthorityStore(db);
  const legacyStateReader = createLegacyStateReader(db);
  // Core owns a fenced, compare-and-swap continuity port for the existing food checkpoint.
  // This preserves legacy checkout state without taking over order/payment execution.
  const legacyFoodStateStore = createLegacyFoodStateStore(db);
  const employment = createEmploymentTaskAdapter({ db, journeyStore, taskStore, env, deliverApplicationPack });
  const publicFoodDiscovery = createPublicClickCollectTaskAdapter({
    taskStore, journeyStore, env, capabilityId: 'commerce.food', supportedIntents: ['FOOD_GROCERY_ORDER']
  });
  const publicRetailDiscovery = createPublicClickCollectTaskAdapter({
    taskStore, journeyStore, env, capabilityId: 'commerce.retail', supportedIntents: ['RETAIL_SHOPPING']
  });
  const businessBackOfficeRead = createBusinessBackOfficeReadAdapter({ taskStore, env });
  const businessBackOffice = createBusinessTradesQuoteJourneyAdapter({ taskStore, journeyStore, readAdapter: businessBackOfficeRead });
  const personalProfileRead = createPersonalProfileReadAdapter({ taskStore, env });
  const personalMemory = createPersonalMemoryTaskAdapter({ taskStore, env });
  const conversation = createConversationAdapter({ taskStore, journeyStore });
  const clarification = createClarificationAdapter({ taskStore });
  // Compose the existing encrypted D1 project application service only when
  // the host supplies a trusted workspace authority source: either the D1
  // binding service or an explicit resolver. Messages never define authority.
  const suppliedWorkspaceAuthorityResolver = projectWorkspaceAuthority
    ? projectWorkspaceAuthority.resolveWorkspaceAuthorityContext
    : resolveWorkspaceAuthorityContext;
  if (projectService && (resolveWorkspaceAuthorityContext || projectWorkspaceAuthority)) {
    throw new TypeError('Supply projectService or one trusted workspace authority source, not both');
  }
  if (resolveWorkspaceAuthorityContext !== null && typeof resolveWorkspaceAuthorityContext !== 'function') {
    throw new TypeError('Core 2.0 workspace authority resolver must be a trusted function');
  }
  if (projectWorkspaceAuthority !== null &&
      (!projectWorkspaceAuthority || typeof projectWorkspaceAuthority.resolveWorkspaceAuthorityContext !== 'function' ||
       typeof projectWorkspaceAuthority.bindWorkspace !== 'function')) {
    throw new TypeError('Core 2.0 projectWorkspaceAuthority must expose trusted resolve and bind methods');
  }
  const resolvedProjectService = projectService || (suppliedWorkspaceAuthorityResolver
    ? createD1ProjectApplicationService({
        db,
        encryptionSecret: coreRecordEncryptionSecret,
        resolveWorkspaceAuthorityContext: suppliedWorkspaceAuthorityResolver.bind(projectWorkspaceAuthority || null)
      })
    : null);
  const projectManagementRead = resolvedProjectService
    ? createProjectManagementReadAdapter({ taskStore, projectService: resolvedProjectService })
    : null;
  // Project mutations are available only through the universal execution
  // service, whose Core gateway requires an action/task/payload-bound approval.
  // The project service independently enforces current organisation grants.
  const projectCommandExecution = resolvedProjectService &&
    typeof resolvedProjectService.previewCommand === 'function' &&
    typeof resolvedProjectService.applyCommand === 'function' &&
    typeof resolvedProjectService.issueApproval === 'function' &&
    typeof resolvedProjectService.readCommandStatus === 'function' &&
    resolvedExecutionService?.registry &&
    typeof resolvedExecutionService.registry.register === 'function'
      ? new ProjectCommandExecutionAdapter({ projectService: resolvedProjectService })
      : null;
  if (projectCommandExecution) {
    resolvedExecutionService.registry.register({
      provider: 'core-projects', domains: ['other'], adapter: projectCommandExecution
    });
  }


  // Source-backed public-service preparation only. These adapters collect
  // bounded information and route users to official destinations; they do
  // not file forms, transact, or provide professional advice.
  const publicProcurement = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'public.procurement',
    intentGuideMap: { PUBLIC_TENDERS: 'TENDERS' }
  });
  const publicAdministration = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'services.sa_administration',
    intentGuideMap: {
      SASSA: 'SASSA',
      NSFAS: 'NSFAS',
      TAX_SARS: 'SARS',
      PROPERTY_MUNICIPAL: 'MUNICIPAL',
      IMMIGRATION_DIASPORA: 'HOME_AFFAIRS',
      FAMILY_LIFE_EVENTS: 'HOME_AFFAIRS',
      GOV_APPLICATION: 'GOVERNMENT_NAVIGATION',
      PUBLIC_SERVICE_GOVERNMENT: 'GOVERNMENT_NAVIGATION'
    }
  });
  const publicLegalNavigation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'services.legal_navigation',
    intentGuideMap: { LEGAL_HELP: 'LEGAL' }
  });
  const publicHealthNavigation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'services.health_navigation',
    intentGuideMap: { HEALTH_REFERRAL: 'HEALTH' }
  });
  const businessRegistration = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'business.registration',
    intentGuideMap: { BUSINESS_REGISTRATION: 'CIPC' }
  });
  const accommodationPreparation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'travel.booking',
    intentGuideMap: { ACCOMMODATION: 'ACCOMMODATION_BOOKING' }
  });
  const financialReferralPreparation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'services.insurance_navigation',
    intentGuideMap: { INSURANCE: 'FINANCIAL_REFERRALS' },
    adapterId: 'core.guided-financial-referral.v1',
    preparationKind: 'GUIDED_FINANCIAL_REFERRAL_PREPARATION'
  });
  const educationApplicationPreparation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'education.applications',
    intentGuideMap: { EDUCATION_APPLICATION: 'EDUCATION_APPLICATIONS' },
    adapterId: 'core.guided-education-application.v1',
    preparationKind: 'GUIDED_EDUCATION_APPLICATION_PREPARATION'
  });
  const disputePreparation = createGuidedDisputeTaskAdapter({ taskStore, journeyStore });
  // Payment capability is connected for safe preparation only. Existing Paystack
  // food checkout remains in its dedicated verified order flow; no generic
  // transfer, bill payment, refund or settlement is executed by this adapter.
  const paymentPreparation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'payments',
    intentGuideMap: {
      MONEY_PAYMENTS: 'PAYMENTS',
      GROUPS_STOKVELS: 'STOKVEL'
    },
    adapterId: 'core.guided-payment-preparation.v1',
    preparationKind: 'GUIDED_PAYMENT_PREPARATION'
  });
  // Core-owned work intake; external writes still require connected services,
  // explicit permissions and action-specific approvals.
  const workAssistantPreparation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'productivity.work_assistant',
    intentGuideMap: { WORK_ASSISTANT: 'WORK_ASSISTANT' },
    adapterId: 'core.guided-work-assistant.v1',
    preparationKind: 'GUIDED_WORK_ASSISTANT_PREPARATION'
  });
  // Marketplace seller and buyer requests are prepared in encrypted Core journeys.
  // Live publication, listing search, seller contact and transactions await a real marketplace service.
  const marketplacePreparation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'commerce.marketplace',
    intentGuideMap: {
      SELL_ITEM: 'MARKETPLACE_SELL',
      BUY_USED_ITEM: 'MARKETPLACE_BUY'
    },
    adapterId: 'core.guided-marketplace.v1',
    preparationKind: 'MARKETPLACE_REQUEST_PREPARATION'
  });
  // Delivery requests are enabled for safe, encrypted preparation now. Live
  // quotes, payment, courier booking and tracking remain unavailable until a
  // real provider is connected and its end-to-end contract is verified.
  const courierDeliveryPreparation = createGuidedPublicServiceTaskAdapter({
    taskStore, journeyStore, capabilityId: 'commerce.delivery',
    intentGuideMap: { GIFT_OR_DELIVERY_TO_OTHER: 'COURIER_DELIVERY' },
    adapterId: 'core.guided-courier-delivery.v1',
    preparationKind: 'COURIER_DELIVERY_PREPARATION'
  });

  if (!modalityAdapters || typeof modalityAdapters !== 'object' || Array.isArray(modalityAdapters)) {
    throw new TypeError('Core 2.0 modalityAdapters must be a content-type map');
  }
  for (const [contentType, adapter] of Object.entries(modalityAdapters)) {
    if (!['BUTTON', 'LOCATION', 'AUDIO', 'DOCUMENT', 'IMAGE', 'VIDEO', 'STICKER'].includes(contentType) ||
        !adapter || typeof adapter.interpret !== 'function' || typeof adapter.handle !== 'function' || typeof adapter.reconcile !== 'function') {
      throw new TypeError('Core 2.0 modality adapter requires a supported content type plus deterministic interpret(), handle() and reconcile()');
    }
  }
  if (!capabilityAdapters || typeof capabilityAdapters !== 'object' || Array.isArray(capabilityAdapters)) {
    throw new TypeError('Core 2.0 capabilityAdapters must be a capability-ID map');
  }
  if (projectManagementRead && capabilityAdapters['work.project-management']) {
    throw new TypeError('Supply projectService or a project capability adapter, not both');
  }
  const taskAdapterMap = {
    'employment.candidate': employment,
    'employment.cv': employment,
    'commerce.food': publicFoodDiscovery,
    'commerce.retail': publicRetailDiscovery,
    'commerce.marketplace': marketplacePreparation,
    'commerce.delivery': courierDeliveryPreparation,
    'commerce.marketplace': marketplacePreparation,
    'commerce.delivery': courierDeliveryPreparation,
    'business.administration': businessBackOffice,
    'profile.personal_details': personalProfileRead,
    'memory.personal_vault': personalMemory,
    'conversation': conversation,
    'clarification': clarification,
    'public.procurement': publicProcurement,
    'services.sa_administration': publicAdministration,
    'services.legal_navigation': publicLegalNavigation,
    'services.health_navigation': publicHealthNavigation,
    'business.registration': businessRegistration,
    'travel.booking': accommodationPreparation,
    'services.insurance_navigation': financialReferralPreparation,
    'education.applications': educationApplicationPreparation,
    'trust.disputes': disputePreparation,
    'payments': paymentPreparation,
    'productivity.work_assistant': workAssistantPreparation,
    ...(projectManagementRead ? { 'work.project-management': projectManagementRead } : {})
  };
  const journeyAdapterMap = {
    [employment.capabilityId]: employment,
    'commerce.food': publicFoodDiscovery,
    'commerce.retail': publicRetailDiscovery,
    'business.administration': businessBackOffice,
    'profile.personal_details': personalProfileRead,
    'clarification': clarification,
    'public.procurement': publicProcurement,
    'services.sa_administration': publicAdministration,
    'services.legal_navigation': publicLegalNavigation,
    'services.health_navigation': publicHealthNavigation,
    'business.registration': businessRegistration,
    'travel.booking': accommodationPreparation,
    'services.insurance_navigation': financialReferralPreparation,
    'education.applications': educationApplicationPreparation,
    'trust.disputes': disputePreparation,
    'payments': paymentPreparation,
    'productivity.work_assistant': workAssistantPreparation,
    ...(projectManagementRead ? { 'work.project-management': projectManagementRead } : {})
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
    actorId, provider, eventId, messageHash, eventClaimToken = null,
    previousResult, now = Date.now()
  } = {}) {
    const recoveryIdentity = eventClaimToken
      ? { provider, eventId, actorId, messageHash, token: eventClaimToken }
      : null;
    const markRecoveryPhase = async (phase) => {
      if (!recoveryIdentity) return { ok: true, skipped: true };
      if (typeof eventStore?.markPhase !== 'function') {
        return { ok: false, code: 'RECOVERY_PHASE_STORE_UNAVAILABLE' };
      }
      try { return await eventStore.markPhase({ ...recoveryIdentity, phase, now }); }
      catch (_) { return { ok: false, code: 'RECOVERY_PHASE_WRITE_FAILED' }; }
    };
    const dispatchRecoveryTasks = async () => {
      const phase = await markRecoveryPhase('SESSION_MUTATION');
      if (!phase.ok) return { ok: false, code: 'RECOVERY_TASK_DISPATCH_PHASE_NOT_RECORDED', retrySafe: true };
      return dispatchPlannedTasks({
        actorId, taskStore, taskAdapters, journeyStore,
        eventStore: recoveryIdentity ? eventStore : null,
        eventIdentity: recoveryIdentity,
        now: () => now
      });
    };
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
              const phase = await markRecoveryPhase('SESSION_MUTATION');
              if (!phase.ok) return { ok: false, code: 'RECOVERY_INTERRUPTION_PHASE_NOT_RECORDED', retrySafe: true };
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
          const dispatch = await dispatchRecoveryTasks();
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
        const applied = answered.confirmedAnswers.find((answer) =>
          answer?.inboundEventId === inboundEventKey
        );
        const adapter = journeyAdapters[answered.capability];
        if (!adapter) return {
          ok: false, code: 'INBOUND_EVENT_ANSWER_ADAPTER_UNAVAILABLE', retrySafe: true
        };
        let reconciled;
        if (answered.status === 'COMPLETED' &&
            answered.data?.candidateProfileSaved !== true &&
            typeof adapter.reconcile === 'function') {
          const phase = await markRecoveryPhase('SIDE_EFFECT');
          if (!phase.ok) return { ok: false, code: 'RECOVERY_RECONCILE_PHASE_NOT_RECORDED', retrySafe: true };
          reconciled = await adapter.reconcile({
            actorId, journeyId: answered.journeyId, now
          });
        } else if (typeof adapter.advance === 'function') {
          const phase = await markRecoveryPhase('SESSION_MUTATION');
          if (!phase.ok) return { ok: false, code: 'RECOVERY_ANSWER_PHASE_NOT_RECORDED', retrySafe: true };
          reconciled = await adapter.advance({
            actorId,
            journey: answered,
            answer: applied?.value,
            evidence: applied?.evidence || null,
            inboundEventId: inboundEventKey,
            now
          });
        } else {
          return { ok: false, code: 'INBOUND_EVENT_ANSWER_ADAPTER_UNAVAILABLE', retrySafe: true };
        }
        if (!reconciled?.ok) return {
          ok: false,
          code: 'INBOUND_EVENT_ANSWER_RECONCILIATION_PENDING',
          reason: reconciled?.code || 'ADAPTER_FAILED',
          retrySafe: reconciled?.retrySafe === true
        };
        let followOnDispatch = null;
        if (reconciled.outcome === 'CANDIDATE_PROFILE_SAVED' || answered.status === 'COMPLETED') {
          followOnDispatch = await dispatchRecoveryTasks();
          if (!followOnDispatch.ok) return {
            ok: false, code: 'INBOUND_EVENT_FOLLOW_ON_DISPATCH_PENDING',
            reason: followOnDispatch.code, retrySafe: true
          };
        }
        return {
          ok: true, outcome: 'INBOUND_EVENT_ANSWER_RECONCILED',
          journeyId: answered.journeyId, result: reconciled, followOnDispatch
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
      const dispatch = await dispatchRecoveryTasks();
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
        const phase = await markRecoveryPhase('SESSION_MUTATION');
        if (!phase.ok) return { ok: false, code: 'RECOVERY_INTERRUPTION_PHASE_NOT_RECORDED', retrySafe: true };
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
      const adapter = journeyAdapters[journey.capability];
      if (!adapter) return { ok: false, code: 'INBOUND_EVENT_ANSWER_ADAPTER_UNAVAILABLE' };
      let advanced;
      if (journey.status === 'COMPLETED' && journey.data?.candidateProfileSaved !== true &&
          typeof adapter.reconcile === 'function') {
        const phase = await markRecoveryPhase('SIDE_EFFECT');
        if (!phase.ok) return { ok: false, code: 'RECOVERY_RECONCILE_PHASE_NOT_RECORDED', retrySafe: true };
        advanced = await adapter.reconcile({ actorId, journeyId: journey.journeyId, now });
      } else if (typeof adapter.advance === 'function') {
        const phase = await markRecoveryPhase('SESSION_MUTATION');
        if (!phase.ok) return { ok: false, code: 'RECOVERY_ANSWER_PHASE_NOT_RECORDED', retrySafe: true };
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
        followOnDispatch = await dispatchRecoveryTasks();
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
    const dispatch = await dispatchRecoveryTasks();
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

  return Object.freeze({
    journeyStore,
    taskStore,
    eventStore,
    paymentProviderEventStore,
    approvalStore,
    businessStateStore,
    businessLedgerStateStore,
    organizationAuthorityStore,
    executionService: resolvedExecutionService,
    executionRegistry: resolvedExecutionService?.registry || universalExecutionRuntime?.registry || null,
    googleOAuth: universalExecutionRuntime?.googleOAuth || null,
    prepareAction(input = {}) {
      return prepareCoreAction({ ...input, executionService: resolvedExecutionService, approvalStore, assertWriteOwnership });
    },
    executeAction(input = {}) {
      return executeCoreAction({ ...input, executionService: resolvedExecutionService, approvalStore, assertWriteOwnership });
    },
    legacyStateReader,
    legacyFoodStateStore,
    inspectLegacyFoodState(actorId) {
      return legacyFoodStateStore.read(actorId);
    },
    inspectLegacyState(actorId) {
      return legacyStateReader.readSnapshot(actorId).then(inventoryLegacySnapshot);
    },
    capabilityRegistry,
    constitutionManifest: MRAI_CONSTITUTION_MANIFEST,

    cancelTask({ actorId, taskId, now = Date.now() } = {}) {
      return cancelCoreTask({ actorId, taskId, taskStore, journeyStore, now });
    },

    coordinateInbound({
      message,
      payload = null,
      actorId,
      provider,
      eventId,
      eventTimestamp,
      validatedEnvelope = null,
      legacyJourneyContextPresent = false,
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
        validatedEnvelope,
        legacyJourneyContextPresent,
        now,
        interpretInbound: interpretInbound || undefined,
        eventStore,
        recoverInboundEvent,
        journeyStore,
        taskStore,
        capabilityRegistry,
        taskAdapters,
        journeyAdapters,
        resolveAnswerSchema: (journey) => resolveApplicationPackAnswerSchema(journey) || resolveEmploymentOnboardingAnswerSchema(journey) || resolvePublicClickCollectAnswerSchema(journey) || resolveBusinessTradesQuoteAnswerSchema(journey) || resolveGuidedPublicServiceAnswerSchema(journey, 'core.guided-payment-preparation.v1') || resolveGuidedPublicServiceAnswerSchema(journey, 'core.guided-work-assistant.v1') || resolveGuidedPublicServiceAnswerSchema(journey, 'core.guided-courier-delivery.v1') || resolveGuidedPublicServiceAnswerSchema(journey, 'core.guided-marketplace.v1') || resolveGuidedPublicServiceAnswerSchema(journey) || resolveGuidedFinancialReferralAnswerSchema(journey) || resolveGuidedEducationApplicationAnswerSchema(journey)
      });
    },
    coordinateInboundEnvelope({ envelope, now } = {}) {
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
          now
        });
      }
      return coordinateTypedInboundEvent({
        envelope, eventStore, modalityAdapters, env,
        interpretInbound: interpretInbound || interpretInboundMessage,
        adapterContext: {
          env, journeyStore, taskStore, capabilityRegistry,
          resolveAnswerSchema: (journey) =>
            resolveApplicationPackAnswerSchema(journey) ||
            resolveEmploymentOnboardingAnswerSchema(journey) ||
            resolvePublicClickCollectAnswerSchema(journey) ||
            resolveGuidedPublicServiceAnswerSchema(journey, 'core.guided-payment-preparation.v1') || resolveGuidedPublicServiceAnswerSchema(journey, 'core.guided-work-assistant.v1') || resolveGuidedPublicServiceAnswerSchema(journey, 'core.guided-marketplace.v1') || resolveGuidedPublicServiceAnswerSchema(journey) || resolveGuidedFinancialReferralAnswerSchema(journey) || resolveGuidedEducationApplicationAnswerSchema(journey)
        },
        now
      });
    }
  });
}
