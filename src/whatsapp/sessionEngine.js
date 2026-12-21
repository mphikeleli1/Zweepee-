import { INTENT_MODES, CompilerEngine } from '../lib/router.js';
import { RuleBookDataLoader } from '../agents/factory.js';
import { AgentSelfAwareness } from '../agents/selfAwareness.js';
import { calculatePricing, getPricingConfig } from '../lib/pricing.js';
import { CommerceAggregator } from '../commerce/aggregator.js';
import { CLICK_COLLECT_BRANDS } from '../commerce/publicClickCollect.js';
import { parsePublicRestaurantRequest } from '../commerce/publicRestaurantIntent.js';
import { calculateFoodDeliveryPrice } from '../commerce/foodPricing.js';
import { getCustomerFoodOrderStatus, assessFoodPaymentReadiness } from '../commerce/foodOrderOperations.js';
import { TransportAggregator } from '../transport/aggregator.js';
import { WhatsAppUIBuilder } from './uiBuilder.js';
import { appendParkedSessionJourney } from './journeyCheckpoint.js';
import { ScamPreventionEngine } from '../trust/scamPrevention.js';
import { UserOnboardingEngine } from './onboarding.js';
import { erasePersonalAccount } from '../privacy/accountErasure.js';
import { DisputeResolutionEngine } from '../trust/disputes.js';
import { AntiAbuseGuardEngine } from '../trust/antiAbuse.js';
import { AICostCurtailmentEngine } from '../lib/aiOptimizer.js';
import { A2ACommerceEngine } from '../trust/a2aCommerce.js';
import { P2PCommerceEngine } from '../trust/p2pFeatures.js';
import { AgentFactory } from '../agents/factory.js';
import { AgentMatchingEngine } from '../network/matching.js';
import { NetworkDiscovery } from '../network/discovery.js';
import { SAApiStackManager } from '../commerce/saApiStack.js';
import { AgentExecutionEngine } from '../lib/executionEngine.js';
import { createUniversalExecutionRuntime } from '../execution/runtime.js';
import { getSubmissionChannel } from '../commerce/saSubmissionChannels.js';
import { createSubmissionPartnerAdapters } from '../commerce/submissionPartnerAdapter.js';
import { getDestination } from '../lib/destinationRegistry.js';
import { detectLanguage, translate } from '../lib/i18n.js';
import { EmploymentReadinessEngine } from '../employment/readinessPack.js';
import { SAJobAggregator } from '../employment/jobAggregator.js';
import { JobSeekerOnboardingEngine, getWorkHistoryQuestions, getWorkHistoryInterviewQuestion } from '../employment/jobOnboarding.js';
import { EmploymentJourneyEngine } from '../employment/journeyEngine.js';
import { submitEmployerRegistration } from '../employment/leverCredentials.js';
import { LeverApplicationAdapter } from '../employment/leverApplicationAdapter.js';
import { looksLikeGreeting, looksLikeNonAnswer, cleanName } from './onboarding.js';
import { renderRuleBook } from './ruleBookRender.js';
import { composeReply } from './aiReply.js';
import { buildOrchestrationPlan, buildOrchestrationTasks, formatOrchestrationPlan, formatOrchestrationStatus, INTENT_DESTINATIONS, parseTaskSelectionCommand } from '../intentLayer.js';
import { extractFoodPreferences } from '../commerce/foodPreferences.js';
import { startFlow, stepFlow, flowExpired, reask } from '../lib/ruleBookEngine.js';
import { RULEBOOK_FLOW_REGISTRY } from '../lib/ruleBookRegistry.js';
import { getHeavyweightGuide } from '../lib/heavyweightGuides.js';
import { NSFAS } from '../lib/nsfasRuleBook.js';
import { QUOTE, summarise as summariseDoc } from '../lib/quoteRuleBook.js';
import { TRADES } from '../lib/tradesRuleBook.js';
import { extractTradesQuotePrefill } from '../lib/tradesIntent.js';
import { loadLedger, saveLedger, nextNumber, addDoc, owedText, listText, customersText, markPaid, LEDGER_COMMANDS, parseSend, customerMessage } from '../lib/bizLedger.js';
import { requestApproval, decide, normaliseZaNumber, audit } from '../lib/sentinelGate.js';
import { fastLane, fixQuoteWords, titleName as prettyName } from '../lib/quoteRuleBook.js';
import { loadBizProfile, saveBizProfile, clearBizProfile, CLEAR_PROFILE_COMMAND } from '../lib/bizProfile.js';
// Flights stay OFF until a real airline feed is connected. The old search returned one invented offer for every request.
const FLIGHTS_NOT_LIVE_TEXT = `✈️ *Flights are not switched on yet.*\nI cannot search or book flights because no live airline connection is set up, and I will not show you a made-up flight or price.\n\nWhen it is switched on I will need: where from, where to, and the date.\n\nNothing has been searched, booked or paid.`;
const RULEBOOK_FLOWS = RULEBOOK_FLOW_REGISTRY;

export function isPendingBusinessOperationClarificationFresh(pending, now = Date.now()) {
  const createdAt = Number(pending?.createdAt || 0);
  return Number.isFinite(createdAt) && createdAt > 0 && now >= createdAt &&
    now - createdAt <= 10 * 60 * 1000;
}

export const INTERRUPTIBLE_SESSION_JOURNEY_FIELDS = Object.freeze([
  'driveBrowseDraft', 'driveManagementDraft', 'driveFileResults', 'gmailInboxResults', 'selectedGmailMessage',
  'googleDocDraft', 'workspaceDraft', 'universalEmailDraft',
  'pendingUniversalExecution', 'pendingAgentExecution', 'pendingCvDeletion', 'employerRegistrationDraft',
  'pendingOrchestration', 'pendingDestinationClarification', 'pendingBusinessOperationClarification', 'cvAwaiting',
  'restaurantMenuStep', 'restaurantMenuDraft',
  'pendingPublicRestaurantBrand', 'pendingPublicBranchSelection', 'pendingLeverQuestions', 'pendingApplicationPack',
  'flow', 'heavyweightJourney', 'foodRecommendationPending',
  'foodRecommendationAwaitingFoodType', 'foodRecommendationBudgetCents',
  // Commerce checkout is a journey too: preserve the basket, quote and
  // transaction identity when another request temporarily takes priority.
  'cart', 'deliveryQuote', 'pricing', 'transactionId',
  'restaurantOrderId', 'activeAddress', 'step'
]);

function hasInterruptibleSessionJourney(session) {
  return INTERRUPTIBLE_SESSION_JOURNEY_FIELDS.some((field) => {
    if (!Object.prototype.hasOwnProperty.call(session || {}, field)) return false;
    const value = session[field];
    if (value === null || value === false || value === undefined) return false;
    if (field === 'cart') return Array.isArray(value) && value.length > 0;
    if (field === 'step') return /^STATE_(?:CART|AWAITING|CHECKOUT)/i.test(String(value || ''));
    if (field === 'deliveryQuote' || field === 'pricing') return !!value && typeof value === 'object';
    if (field === 'transactionId' || field === 'restaurantOrderId' || field === 'activeAddress') return !!String(value || '').trim();
    return true;
  });
}

function hasActiveJourneyField(session, field) {
  if (!Object.prototype.hasOwnProperty.call(session || {}, field)) return false;
  const value = session[field];
  if (value === null || value === undefined || value === false) return false;
  if (field === 'cart') return Array.isArray(value) && value.length > 0;
  if (field === 'step') return /^STATE_(?:CART|AWAITING|CHECKOUT)/i.test(String(value || ''));
  if (field === 'deliveryQuote' || field === 'pricing') return !!value && typeof value === 'object';
  if (field === 'transactionId' || field === 'restaurantOrderId' || field === 'activeAddress') return !!String(value || '').trim();
  return true;
}

import { buildCv, hasJobProfile } from '../employment/cvBuilder.js';
import { buildProfessionalProfile, generateProfessionalCv, generateCoverLetter, buildInterviewPrep, buildApplicationPack, recordApplicationPackAnswer } from '../employment/professionalCareer.js';
import { extractCandidateProfileDraft } from '../employment/cvProfileExtraction.js';
import { RecruitmentContractEngine } from '../employment/msaContract.js';
import { AeronologyAdapter } from '../commerce/aeronologyAdapter.js';
import { CheckinAdapter } from '../commerce/checkinAdapter.js';
import { FlightIssuer } from '../commerce/flightIssue.js';
import { CheckinWorker } from '../commerce/checkinWorker.js';
import { FlightChangeHandler } from '../commerce/changeHandler.js';
import { FlightDisruptionMonitor } from '../commerce/disruptionMonitor.js';
import { PaystackPaymentGateway } from '../payments/paystack.js';
import { PayFastPaymentGateway } from '../payments/payfast.js';
import { PayShapPaymentGateway } from '../payments/payshap.js';
import { TripManagementEngine } from '../commerce/tripManagement.js';
import { RestaurantMenuService, parseRestaurantMenu, renderMenuReview } from '../commerce/restaurantMenus.js';

export class WhatsAppSessionEngine {
  constructor(kvSessions, kvUsers, kvCatalog, db, env = {}) {
    this.kvSessions = kvSessions;
    this.kvUsers = kvUsers;
    this.flightsLive = false; // stays off until a real airline feed is connected
    // Product audit: mrAI does not operate an e-hailing or passenger transport fleet.
    this.kvCatalog = kvCatalog;
    this.db = db;
    this.env = env;
    this.aiGateEnabled = true;
    this.universalExecution = createUniversalExecutionRuntime(env);
    this.selfAwareness = new AgentSelfAwareness(db);
    this.commerce = new CommerceAggregator(db, { env });
    this.transport = new TransportAggregator({ env });
    this.uiBuilder = new WhatsAppUIBuilder();
    this.scamEngine = new ScamPreventionEngine();
    this.onboardingEngine = new UserOnboardingEngine(kvUsers);
    this.disputeEngine = new DisputeResolutionEngine(db);
    this.antiAbuse = new AntiAbuseGuardEngine(db);
    this.aiOptimizer = new AICostCurtailmentEngine(kvCatalog);
    this.a2aEngine = new A2ACommerceEngine();
    this.p2pEngine = new P2PCommerceEngine(db);
    this.agentFactory = new AgentFactory(db);
    this.discovery = new NetworkDiscovery();
    this.matchingEngine = new AgentMatchingEngine(this.discovery);
    this.saStack = new SAApiStackManager();
    // Only explicitly configured destinations receive the authorised partner adapter.
    this.executionEngine = new AgentExecutionEngine(db, {
      adapters: createSubmissionPartnerAdapters(env),
      selfAwareness: this.selfAwareness
    });
    this.employmentEngine = new EmploymentReadinessEngine();
    this.jobAggregator = new SAJobAggregator();
    this.jobOnboardingEngine = new JobSeekerOnboardingEngine(kvUsers);
    this.employmentJourney = new EmploymentJourneyEngine(db, { application: new LeverApplicationAdapter(env) });
    this.contractEngine = new RecruitmentContractEngine(db, kvSessions);
    this.aeronologyAdapter = new AeronologyAdapter();
    this.checkinAdapter = new CheckinAdapter();
    this.flightIssuer = new FlightIssuer(this.aeronologyAdapter, this.checkinAdapter);
    this.checkinWorker = new CheckinWorker(this.flightIssuer, this.checkinAdapter);
    this.changeHandler = new FlightChangeHandler(this.flightIssuer, this.aeronologyAdapter);
    this.disruptionMonitor = new FlightDisruptionMonitor(this.flightIssuer, this.aeronologyAdapter);
    this.tripManager = new TripManagementEngine(this.aeronologyAdapter, this.saStack);
    this.paystack = new PaystackPaymentGateway(env?.PAYSTACK_SECRET_KEY);
    this.payfast = new PayFastPaymentGateway();
    this.payshap = new PayShapPaymentGateway();
    this.inMemorySessions = new Map();
  }

  async getSession(waId) {
    const requestSnapshot = this._requestSessionSnapshot;
    if (requestSnapshot?.waId === waId && requestSnapshot.session) return requestSnapshot.session;
    const key = `session:${waId}`;
    let session = null;
    if (this.kvSessions) {
      const kvStartedAt = Date.now();
      const data = await this.kvSessions.get(key);
      console.log('[whatsapp-timing] stage=session_kv_read duration_ms=' + (Date.now() - kvStartedAt));
      if (data) session = JSON.parse(data);
    }
    if (!session && this.inMemorySessions.has(key)) session = this.inMemorySessions.get(key);
    if (!session) session = {
      waId,
      step: 'STATE_IDLE',
      cart: [],
      selectedStore: null,
      deliveryQuote: null,
      transaction: null
    };

    // D1 is authoritative for resumable destination work; KV remains a fast,
    // short-lived cache for ordinary conversational/UI state.
    const d1StartedAt = Date.now();
    const durable = await this.employmentJourney.getUniversalJourneyState(waId);
    console.log('[whatsapp-timing] stage=session_d1_read duration_ms=' + (Date.now() - d1StartedAt) +
      ' result=' + (durable.success ? 'ok' : 'unavailable'));
    if (durable.success && durable.state) {
      for (const field of [
        'heavyweightJourney',
        'pendingOrchestration',
        'pendingDestinationClarification', 'pendingBusinessOperationClarification', 'blockedOperations',
        'activeOrchestrationTaskId',
        'lastCompletedHeavyweightJourney',
      'parkedJobOnboarding',
      'jobOnboardingActive',
      'universalEmailDraft',
        'gmailInboxResults', 'selectedGmailMessage',
      'workspaceDraft',
      'pendingUniversalExecution',
      'pendingAgentExecution', 'employerRegistrationDraft',
      'parkedSessionJourneys',
      'driveBrowseDraft', 'driveManagementDraft', 'driveFileResults', 'googleDocDraft',
      'restaurantMenuStep', 'restaurantMenuDraft', 'pendingPublicRestaurantBrand', 'pendingPublicBranchSelection',
      'pendingLeverQuestions', 'pendingApplicationPack', 'cvAwaiting', 'foodRecommendationPending', 'foodRecommendationAwaitingFoodType', 'foodRecommendationBudgetCents',
      'parkedFlow',
      'flow',
      'parkedSessionJourneys',
      'cart', 'deliveryQuote', 'pricing', 'transactionId',
      'restaurantOrderId', 'activeAddress', 'step'
      ]) {
        if (Object.prototype.hasOwnProperty.call(durable.state, field)) {
          if (field === 'step' && durable.state[field] == null) continue;
          session[field] = durable.state[field];
        }
      }
    }
    return session;
  }

  async inspectSelf(waId) {
    const session = await this.getSession(waId);
    const snapshot = this.selfAwareness.describeSelf(session);
    const durable = await this.selfAwareness.load(waId);
    return { ...snapshot, persistence: durable.status, reflections: durable.model?.reflections || [] };
  }

  async saveSession(waId, session) {
    const key = `session:${waId}`;
    const durableFields = [
      'heavyweightJourney',
      'pendingOrchestration',
      'pendingDestinationClarification', 'pendingBusinessOperationClarification', 'blockedOperations',
      'activeOrchestrationTaskId',
      'lastCompletedHeavyweightJourney',
      'flow',
      'parkedFlow',
      'jobOnboardingActive',
      'parkedJobOnboarding',
      'universalEmailDraft',
        'gmailInboxResults', 'selectedGmailMessage',
      'workspaceDraft',
      'pendingUniversalExecution',
      'pendingAgentExecution', 'employerRegistrationDraft',
      'parkedSessionJourneys', 'driveBrowseDraft', 'driveManagementDraft', 'driveFileResults',
      'googleDocDraft', 'restaurantMenuStep', 'restaurantMenuDraft', 'pendingPublicRestaurantBrand', 'pendingPublicBranchSelection',
      'pendingLeverQuestions', 'pendingApplicationPack', 'cvAwaiting', 'foodRecommendationPending', 'foodRecommendationAwaitingFoodType', 'foodRecommendationBudgetCents',
      'parkedSessionJourneys', 'cart', 'deliveryQuote', 'pricing', 'transactionId',
      'restaurantOrderId', 'activeAddress'
    ];
    const hasDurableCheckpoint = durableFields.some((field) => {
      const value = session?.[field];
      // An explicit null clears the durable application pack; do not leave a
      // stale copy in D1 that could be restored after a restart.
      if (field === 'pendingApplicationPack' || field === 'cvAwaiting') {
        return Object.prototype.hasOwnProperty.call(session || {}, field);
      }
      if (value === null || value === undefined || value === false) return false;
      if (field === 'cart') return Array.isArray(value) && value.length > 0;
      if (field === 'parkedSessionJourneys' || field === 'blockedOperations') return Array.isArray(value) && value.length > 0;
      if (field === 'deliveryQuote' || field === 'pricing') return !!value && typeof value === 'object';
      return Object.prototype.hasOwnProperty.call(session || {}, field) && !!value;
    });
    if (hasDurableCheckpoint && this.db) {
      // Verify the current sender-lease owner immediately before durable session writes.
      if (typeof this.assertWriteOwnership === 'function') await this.assertWriteOwnership();
      // Commit the durable checkpoint first. If D1 is unavailable, do not
      // advance the short-lived session cache beyond the last safe checkpoint.
      const persisted = await this.employmentJourney.saveUniversalJourneyState(waId, session);
      if (!persisted.success) {
        throw new Error('Could not persist resumable journey state. The task has not been safely checkpointed.');
      }
    }
    if (this.db) {
      try {
        if (typeof this.assertWriteOwnership === 'function') await this.assertWriteOwnership();
        const selfCheckpoint = await this.selfAwareness.checkpoint(waId, session);
        session.selfAwarenessCheckpointStatus = selfCheckpoint.success ? 'SAVED' : 'DEGRADED';
      } catch (_) {
        // Self-model telemetry must never block a user's actual journey.
        // Core journey persistence above remains fail-closed.
        session.selfAwarenessCheckpointStatus = 'DEGRADED';
      }
    }
    if (this.kvSessions) {
      if (typeof this.assertWriteOwnership === 'function') await this.assertWriteOwnership();
      await this.kvSessions.put(key, JSON.stringify(session), { expirationTtl: 86400 });
    } else {
      this.inMemorySessions.set(key, session);
    }
  }

  async resumeBlockedOperation(waId, session, operationId) {
    const operations = Array.isArray(session.blockedOperations) ? session.blockedOperations : [];
    const operation = operations.find(item => item?.id === operationId);
    if (!operation) {
      return { text: 'I could not find that saved operation in a retryable state. Your other saved work has been left untouched.' };
    }
    if (operation.status === 'UNCERTAIN') {
      return { text: 'The outcome of that operation is uncertain. I will not replay it because it could duplicate an external action. It must be reconciled with the service before any further attempt.' };
    }
    const now = Date.now();
    if (operation.status === 'CLAIMED' && Number(operation.leaseUntil) > now) {
      return { text: 'That request is already being retried. I will not start a duplicate attempt.' };
    }
    if (operation.status !== 'BLOCKED' &&
        !(operation.status === 'CLAIMED' && Number(operation.leaseUntil) <= now)) {
      return { text: 'I could not find that saved operation in a retryable state. Your other saved work has been left untouched.' };
    }
    if (Number(operation.expiresAt || 0) <= now) {
      operation.status = 'BLOCKED';
      operation.leaseUntil = null;
      delete operation.claimToken;
      operation.requiresConfirmation = true;
      await this.saveSession(waId, session);
      return { text: 'That saved ' + (operation.label || 'request') + ' is older than 30 minutes. I have kept its details. Do you still want me to retry this exact request?' };
    }
    if (operation.stage === 'SELECT_BRANCH') {
      const candidates = Array.isArray(operation.candidates) ? operation.candidates : [];
      if (!candidates.length) {
        return { text: 'Your saved ' + (operation.label || 'restaurant request') + ' needs branch details restored before I can continue. The request is safe and no order has been placed. Send Retry again shortly.' };
      }
      // The operation record is the durable recovery source. Rebuild the
      // transient selector pointer if a partial/older checkpoint lost it;
      // otherwise the customer can see branch choices but their number reply
      // cannot be associated with the saved KFC/Sandton request.
      const pending = session.pendingPublicBranchSelection;
      if (pending?.operationId !== operation.id ||
          pending?.brandId !== operation.brandId ||
          pending?.area !== operation.area ||
          !Array.isArray(pending?.candidates)) {
        session.pendingPublicBranchSelection = {
          operationId: operation.id,
          brandId: operation.brandId,
          area: operation.area,
          candidates,
          createdAt: operation.createdAt
        };
        await this.saveSession(waId, session);
      }
      return { text: 'Your ' + operation.label + ' request is waiting for branch selection. Reply with the number of the branch you want:\n\n' +
        candidates.map((item, index) => (index + 1) + '. ' + (item.title || operation.brandName + ' ordering page') + '\n' + item.url).join('\n\n') };
    }
    const claimToken = globalThis.crypto?.randomUUID?.() ||
      ('claim_' + now + '_' + Math.random().toString(36).slice(2, 10));
    const claim = await this.employmentJourney.claimBlockedOperation(waId, operationId, claimToken, now);
    if (!claim.success) {
      if (claim.status === 'RATE_LIMITED') {
        const seconds = Math.max(1, Math.ceil(Number(claim.retryAfterMs || 0) / 1000));
        return { text: 'I just checked that request. Please wait ' + seconds + ' seconds before retrying so I do not start unnecessary browser sessions.' };
      }
      if (claim.status === 'BUSY' || claim.status === 'CLAIM_CONFLICT') {
        return { text: 'That request is already being retried. I will not start a duplicate attempt.' };
      }
      if (claim.status === 'EXPIRED') {
        operation.status = 'BLOCKED';
        operation.leaseUntil = null;
        delete operation.claimToken;
        operation.requiresConfirmation = true;
        await this.saveSession(waId, session);
        return { text: 'That saved request has expired. I kept its details. Do you still want me to retry this exact request?' };
      }
      return { text: 'I could not safely claim that saved request for retry. Nothing has been repeated. Please try again shortly.' };
    }
    Object.assign(operation, claim.operation);
    await this.saveSession(waId, session);
    try {
      if (operation.kind !== 'PUBLIC_RESTAURANT_ORDER') {
        operation.status = 'BLOCKED';
        operation.reason = 'NO_DETERMINISTIC_HANDLER';
        operation.leaseUntil = null;
        await this.saveSession(waId, session);
        return { text: 'I have kept that request, but its service handler is not available to retry yet. Nothing has been actioned.' };
      }
      const adapter = this.commerce.publicClickCollect.get(operation.brandId);
      if (!adapter) {
        operation.status = 'BLOCKED';
        operation.reason = 'ADAPTER_UNAVAILABLE';
        operation.leaseUntil = null;
        await this.saveSession(waId, session);
        return { text: 'The ' + operation.brandName + ' connection is still unavailable. I have kept your request; nothing has been ordered.' };
      }
      if (operation.stage === 'DISCOVER') {
        const branch = await adapter.discover({ area: operation.area });
        if (!branch.available) {
          if (branch.code === 'HUMAN_SELECTION_REQUIRED' && branch.candidates?.length) {
            operation.stage = 'SELECT_BRANCH';
            operation.candidates = branch.candidates.slice(0, 5);
            operation.status = 'BLOCKED';
            operation.reason = null;
            operation.leaseUntil = null;
            session.pendingPublicBranchSelection = {
              operationId: operation.id, brandId: operation.brandId, area: operation.area,
              candidates: operation.candidates, createdAt: operation.createdAt
            };
            await this.saveSession(waId, session);
            return { text: 'I found public ' + operation.brandName + ' ordering-page candidates near ' + operation.area + '. Reply with the number for the correct branch:\n\n' +
              operation.candidates.map((item, index) => (index + 1) + '. ' + (item.title || operation.brandName + ' ordering page') + '\n' + item.url).join('\n\n') };
          }
          operation.status = 'BLOCKED';
          operation.reason = branch.code || 'DISCOVERY_UNAVAILABLE';
          operation.leaseUntil = null;
          await this.saveSession(waId, session);
          return { text: 'I retried your ' + operation.label + ', but the branch connection is still unavailable. I have kept the request. Nothing has been ordered.' };
        }
        operation.stage = 'CATALOG';
        operation.channelUrl = branch.channelUrl;
        operation.branchId = branch.branchId || '';
        operation.branchName = branch.branch || operation.area;
        // Renew ownership before the second browser session. A slow discovery
        // must not let another inbound retry race the catalogue read.
        const renewed = await this.employmentJourney.renewBlockedOperationClaim(
          waId, operation.id, operation.claimToken, Date.now()
        );
        if (!renewed.success) {
          return { text: 'I could not retain exclusive control of that retry. I have not started another catalogue read; please try again shortly.' };
        }
        Object.assign(operation, renewed.operation);
        await this.saveSession(waId, session);
      }
      if (operation.stage === 'CATALOG') {
        const items = await adapter.fetchCatalog({
          area: operation.area, channelUrl: operation.channelUrl,
          branchId: operation.branchId || ''
        });
        if (!items.length) {
          operation.status = 'BLOCKED';
          operation.reason = 'CATALOGUE_UNAVAILABLE';
          operation.leaseUntil = null;
          await this.saveSession(waId, session);
          return { text: 'I retried your ' + operation.label + ', but could not verify a live priced menu yet. Your request and selected branch are saved. Nothing has been ordered.' };
        }
        operation.status = 'DONE';
        operation.completedAt = Date.now();
        operation.leaseUntil = null;
        delete session.pendingPublicBranchSelection;
        await this.saveSession(waId, session);
        return { text: '🍽️ *' + operation.brandName + ' — ' + (operation.branchName || operation.area) + '*\nLive menu checked: ' + new Date().toISOString() + '\n\n' +
          items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\n') +
          '\n\nTell me what you want. I will show you the basket and ask for approval before any order.' };
      }
      operation.status = 'BLOCKED';
      operation.reason = 'UNKNOWN_RECOVERY_STAGE';
      operation.leaseUntil = null;
      await this.saveSession(waId, session);
      return { text: 'I kept your request, but its saved step needs attention before I can safely continue.' };
    } catch (error) {
      operation.status = 'BLOCKED';
      operation.reason = 'READ_ONLY_RETRY_FAILED';
      operation.leaseUntil = null;
      await this.saveSession(waId, session);
      console.warn('[blocked-operation-recovery] read retry failed:', error?.message || 'unknown');
      return { text: 'The retry did not complete. I have kept your request and will not claim anything was ordered.' };
    }
  }

  // Every legacy scenario is passed through this fail-closed boundary. Older
  // scenario packs often contain demo prices, named recipients, fleet claims or
  // invented confirmations. A declared provider gap must override that payload.
  processHeavyweightRuleBookRequest(waId, rawText, session, userProfile, validatedDispatch = null) {
    const hasMatchingClassification = this._lastAiInterpretation?.text === String(rawText);
    const cached = this._lastAiInterpretation?.result || null;
    const plannedTask = validatedDispatch &&
      session?.pendingOrchestration?.activeTaskId === validatedDispatch.taskId
      ? session.pendingOrchestration.tasks?.find(task =>
          task.id === validatedDispatch.taskId && task.status === 'ACTIVE' &&
          task.intent === validatedDispatch.intent &&
          task.evidence === validatedDispatch.evidence &&
          task.route?.dispatch === 'HEAVYWEIGHT_GUIDE' &&
          task.route?.destinationId === validatedDispatch.destinationId
        )
      : null;
    const classifiedTask = validatedDispatch && cached?.ok
      ? buildOrchestrationTasks(cached.interpretation).find(task =>
          task.intent === validatedDispatch.intent &&
          task.evidence === validatedDispatch.evidence &&
          task.route?.dispatch === 'HEAVYWEIGHT_GUIDE' &&
          task.route?.destinationId === validatedDispatch.destinationId
        )
      : null;
    const validatedTask = plannedTask || classifiedTask;
    const journeyResponse = cached?.interpretation?.active_journey_response || {};
    const ownsJourneyAnswer = journeyResponse.is_answer === true &&
      journeyResponse.journey_type === 'rulebook-preparation' &&
      String(journeyResponse.answer_value || '').trim().toLowerCase() === String(rawText || '').trim().toLowerCase();
    const ownsJourneyHelp = journeyResponse.is_help_request === true &&
      journeyResponse.journey_type === 'rulebook-preparation';
    const explicitJourneyControl = ownsJourneyAnswer &&
      /^(?:cancel|stop|continue|resume)(?: my (?:task|journey))?[.! ]*$/i.test(String(rawText || '').trim());
    // Natural-language heavyweight scenarios are never available without the
    // exact cached front-door classification for this same message. Only explicit
    // controls may operate a previously saved guide without a new task.
    if ((!hasMatchingClassification || !cached?.ok) && !validatedTask &&
        (!explicitJourneyControl || (!session?.heavyweightJourney && !session?.parkedHeavyweightJourney))) return null;
    // When the universal gate has classified this message, only its grounded
    // HEAVYWEIGHT_GUIDE dispatch may enter a new destination guide. Use the
    // dispatch's destination ID, never a destination guessed from raw wording.
    let authorisedDestinationId = validatedTask?.route?.destinationId || null;
    if (!session?.heavyweightJourney && !explicitJourneyControl && !authorisedDestinationId) {
      if (!cached?.ok || !hasMatchingClassification) return null;
      const authorisedTask = buildOrchestrationTasks(cached.interpretation).find(task =>
        task.route?.dispatch === 'HEAVYWEIGHT_GUIDE' &&
        task.route?.destinationId &&
        typeof task.evidence === 'string' && task.evidence.trim()
      );
      if (!authorisedTask) return null;
      authorisedDestinationId = authorisedTask.route.destinationId;
    }
    if (authorisedDestinationId) {
      const authorisedDestination = getDestination(authorisedDestinationId);
      if (!authorisedDestination) return null;
      rawText = authorisedDestination.label;
    }
    const result = this.processLegacyHeavyweightRuleBookRequest(waId, rawText, session, userProfile, authorisedDestinationId);
    if (!result || typeof result !== 'object' || result.type === 'HEAVYWEIGHT_GUIDE') return result;
    // These legacy scenario objects are demo render-shapes, not provider
    // executions. Only a complete, independently verified receipt may bypass
    // this boundary; a provider name or "active" string is not evidence.
    const isLegacyScenario = result.matchesDeclaredShape === true;
    const hasVerifiedReceipt = result.verified === true && result.completed === true &&
      typeof result.providerReference === 'string' && result.providerReference.trim() &&
      typeof result.completedAt === 'string' && Number.isFinite(Date.parse(result.completedAt)) &&
      typeof result.evidenceUrl === 'string' && /^https:\/\//i.test(result.evidenceUrl);
    if (!isLegacyScenario || hasVerifiedReceipt) return result;
    const truthfulMessage = 'I can prepare the information for this request, but the required external provider is not connected and is not live yet. This is preparation only. No supplier order, payment, remittance, booking, ride, courier dispatch, application or filing has been completed. No price, availability, recipient or provider confirmation is being represented as live. I will report completion only when the responsible provider returns verifiable evidence.';
    return {
      ...result,
      status: 'PREPARATION_ONLY',
      executed: false,
      sentinelPause: 'Y',
      finalRenderText: truthfulMessage,
      text: truthfulMessage
    };
  }

  processLegacyHeavyweightRuleBookRequest(waId, rawText, session, userProfile, authorisedDestinationId = null) {
    const incoming = String(rawText || '').trim();
    let activeJourney = session?.heavyweightJourney;
    const cachedJourneyIntent = this._lastAiInterpretation?.text === incoming && this._lastAiInterpretation.result?.ok
      ? this._lastAiInterpretation.result.interpretation
      : null;
    const classifiedNewTasks = (cachedJourneyIntent?.tasks || []).filter(task =>
      !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent) && Number(task.confidence) >= 0.6 &&
      typeof task.evidence === 'string' && task.evidence.trim()
    );
    const hasMatchingClassification = this._lastAiInterpretation?.text === incoming;
    const journeyResponse = cachedJourneyIntent?.active_journey_response || {};
    const ownsJourneyAnswer = journeyResponse.is_answer === true &&
      journeyResponse.journey_type === 'rulebook-preparation' &&
      String(journeyResponse.answer_value || '').trim().toLowerCase() === incoming.toLowerCase();
    const ownsJourneyHelp = journeyResponse.is_help_request === true &&
      journeyResponse.journey_type === 'rulebook-preparation';
    const ambiguousJourneyMessage = !!cachedJourneyIntent &&
      !cachedJourneyIntent.active_journey_response?.is_answer &&
      !cachedJourneyIntent.active_journey_response?.is_help_request &&
      classifiedNewTasks.length === 0;
    // Resume a parked preparation journey only when the AI gate assigns this
    // exact reply to the parked journey's current control question.
    if (!activeJourney?.destinationId && session?.parkedHeavyweightJourney?.destinationId &&
        ownsJourneyAnswer &&
        /^(?:continue|resume|continue my task|resume my task)[.! ]*$/i.test(incoming)) {
      session.heavyweightJourney = session.parkedHeavyweightJourney;
      delete session.parkedHeavyweightJourney;
      activeJourney = session.heavyweightJourney;
      const guide = getHeavyweightGuide(activeJourney.destinationId);
      const currentStep = guide?.steps?.[activeJourney.stepIndex || 0];
      if (currentStep) {
        return {
          type: 'HEAVYWEIGHT_GUIDE',
          text: `Welcome back. Your ${activeJourney.destinationLabel || activeJourney.destinationId} preparation is restored.\n\n${currentStep.question}\n\nYour previous answers are saved and unchanged. Reply *CANCEL* to pause this task.`
        };
      }
    }
    if (activeJourney?.destinationId && (!hasMatchingClassification || !cachedJourneyIntent)) {
      return { type: 'HEAVYWEIGHT_GUIDE', text: 'I could not reliably interpret that message. Your saved preparation is unchanged. Please try again shortly.' };
    }
    if (activeJourney?.destinationId) {
      if (ownsJourneyAnswer && /^(?:cancel|stop|exit|start over|restart)[.! ]*$/i.test(incoming)) {
        const taskId = activeJourney.orchestrationTaskId;
        const plan = session.pendingOrchestration;
        const task = plan?.tasks?.find((item) => item.id === taskId);
        if (task) {
          task.status = 'PAUSED';
          task.updatedAt = Date.now();
          if (plan.activeTaskId === taskId) plan.activeTaskId = null;
          plan.status = 'AWAITING_TASK_SELECTION';
        }
        session.heavyweightJourney = null;
        return { type: 'HEAVYWEIGHT_GUIDE', text: 'No problem. I have stopped this preparation journey. Your task is paused and can be resumed from your task list. Nothing was submitted or changed with the official provider.' };
      }
      if (ownsJourneyHelp) {
        const guide = getHeavyweightGuide(activeJourney.destinationId);
        const currentStep = guide?.steps?.[activeJourney.stepIndex || 0];
        return { type: 'HEAVYWEIGHT_GUIDE', text: currentStep
          ? `No problem. I will keep your preparation on this question.\n\n${currentStep.question}`
          : 'Your preparation remains saved. Tell me what part you would like explained.' };
      }
      if (ambiguousJourneyMessage) {
        return { type: 'HEAVYWEIGHT_GUIDE', text: cachedJourneyIntent.clarifying_question ||
          'I have kept your preparation unchanged. Are you answering the current question, or asking me to start something different?' };
      }
      if (classifiedNewTasks.length && activeJourney.orchestrationTaskId) {
        return {
          type: 'HEAVYWEIGHT_GUIDE',
          text: `You are currently working on Task ${activeJourney.orchestrationTaskId}. To protect your saved progress, reply *CANCEL* to pause this task, then choose another task number from *my tasks*. I won't switch destinations mid-task.`
        };
      }
      if (classifiedNewTasks.length) {
        // A standalone Rule Book journey has no orchestration task ID to own
        // its checkpoint. Park the complete state before routing the new request.
        // Never discard answers or silently reinterpret the new request as an answer.
        session.parkedHeavyweightJourney = {
          ...activeJourney,
          answers: { ...(activeJourney.answers || {}) },
          pausedAt: new Date().toISOString()
        };
        session.heavyweightJourney = null;
        if (hasMatchingClassification) return null;
      } else {
        if (!ownsJourneyAnswer) {
          return { type: 'HEAVYWEIGHT_GUIDE', text: 'I could not verify that this message answers the current preparation question. Your saved answers are unchanged. Please answer the question shown or tell me if you want to start a different request.' };
        }
        const guide = getHeavyweightGuide(activeJourney.destinationId);
        const steps = guide?.steps || [];
        if (guide && steps.length) {
          if (/\b(?:otp|one[- ]time password|password|bank account|account number|13[- ]digit id|identity number)\b/i.test(incoming) || /\b\d{13}\b/.test(incoming)) {
            return { type: 'HEAVYWEIGHT_GUIDE', text: 'Please do not send ID numbers, OTPs, passwords, bank details or account numbers here. Send a general description only; I have not stored that message.' };
          }
          if (!incoming || incoming.length > 600) {
            return { type: 'HEAVYWEIGHT_GUIDE', text: 'Please send a short answer (up to 600 characters), without private numbers or login details.' };
          }
          activeJourney.answers = activeJourney.answers || {};
          const currentStep = steps[activeJourney.stepIndex || 0];
          if (currentStep) activeJourney.answers[currentStep.key] = incoming;
          activeJourney.stepIndex = (activeJourney.stepIndex || 0) + 1;
          if (activeJourney.stepIndex < steps.length) {
            const next = steps[activeJourney.stepIndex];
            return {
              type: 'HEAVYWEIGHT_GUIDE',
              text: `Thanks, I've kept that answer in this preparation session.\n\n${next.question}\n\nReply *CANCEL* to stop. Please don't send ID numbers, passwords, OTPs or bank details.`
            };
          }
          const summary = steps.map((step) => `• *${step.key.replace(/[A-Z]/g, (letter) => ' ' + letter).replace(/^./, (letter) => letter.toUpperCase())}:* ${activeJourney.answers[step.key] || 'Not provided'}`).join('\n');
          const taskId = activeJourney.orchestrationTaskId;
          const plan = session.pendingOrchestration;
          const task = plan?.tasks?.find((item) => item.id === taskId);
          if (task) {
            task.status = 'PREPARATION_READY';
            task.preparedAt = Date.now();
            task.preparedAnswers = { ...activeJourney.answers };
            task.preparedSummary = summary;
            task.updatedAt = Date.now();
            if (plan.activeTaskId === taskId) plan.activeTaskId = null;
            plan.status = plan.tasks.some((item) => ['PENDING', 'PAUSED', 'ACTIVE'].includes(item.status)) ? 'IN_PROGRESS' : 'PREPARATION_READY';
          }
          session.lastCompletedHeavyweightJourney = { ...activeJourney, answers: { ...(activeJourney.answers || {}) } };
          session.heavyweightJourney = null;
          return {
            type: 'HEAVYWEIGHT_GUIDE',
            text: `*Your ${activeJourney.destinationLabel || activeJourney.destinationId} preparation summary*\n\n${summary}\n\n*Preparation checklist*\n• ${guide.checklist.join('\n• ')}\n\n*Official starting point:* ${guide.officialUrl}\n${guide.nextStep}\n\nThis is a preparation summary only. No application, payment, booking or submission has been made. Verify current requirements on the official channel.`
          };
        }
      }
    }
    // New destination discovery is never performed here. The only permitted
    // entry is a destination ID already selected by the validated Core 2.0 task
    // and carried through the one-shot orchestration dispatch. Active journey
    // answers and controls have already been handled above.
    if (!authorisedDestinationId) return null;
    const destination = getDestination(authorisedDestinationId);
    if (!destination) return null;
    rawText = destination.label;
    // Central destination gate: recognised services without a verified execution
    // adapter receive an honest preparation-only response, never legacy mock success.
    const executableLegacyFlows = new Set(['NSFAS', 'QUOTE', 'TRADES', 'EMPLOYMENT']);
    const legacyEmploymentMock = destination.id === 'EMPLOYMENT';
    if (destination && (!executableLegacyFlows.has(destination.id) || legacyEmploymentMock)) {
      // Let the universal multi-intent conductor and safety intercepts handle compound requests;
      // never fall through to legacy single-scenario mock responses.
      if (/[,;]/.test(String(rawText || ''))) return null;
      const complaint = String(rawText || '').trim();
      const card = {
        COMPLAINT: complaint,
        TRIGGER: 'guided_destination_match',
        MEMORY: [],
        TOOLS: ['destination_intake', 'evidence_checklist'],
        UNTIL: 'user_cancels_or_destination_changes'
      };
      const guide = getHeavyweightGuide(destination.id);
      if (guide?.steps?.length) {
        session.heavyweightJourney = {
          destinationId: destination.id,
          destinationLabel: destination.label,
          stepIndex: 0,
          answers: {},
          orchestrationTaskId: session.activeOrchestrationTaskId || null,
          startedAt: new Date().toISOString()
        };
        delete session.activeOrchestrationTaskId;
        return {
          type: 'HEAVYWEIGHT_GUIDE',
          ruleBooksLoaded: [destination.id],
          destination: { id: destination.id, label: destination.label, capability: destination.capability, providerStatus: destination.providerStatus },
          compilerCard: card,
          sentinelPause: 'Y',
          fourVerbs: {
            understand: `${destination.label} request identified from the user message`,
            locate: `Official channel identified: ${guide.officialUrl}`,
            prepare: 'Gather answers and prepare a checklist from user-provided information',
            track: 'Track only a genuine reference or status supplied by the official provider'
          },
          fetcherOutputOrGap: `Preparation guide sourced from official channel: ${guide.officialUrl}. Provider is not connected and is not live; no provider account was accessed.`,
          finalRenderText: `I can guide you through *${destination.label}*, one step at a time.\n\n${guide.steps[0].question}\n\n*Preparation checklist*\n• ${guide.checklist.join('\n• ')}\n\n*Official starting point:* ${guide.officialUrl}\n\nPlease do not send ID numbers, passwords, OTPs, bank details or account numbers. Reply *CANCEL* to stop.\n\nThe official provider connection is not live yet. No external action has been taken. No application or payment has been sent from this chat.`,
          text: `I can guide you through *${destination.label}*, one step at a time.\n\n${guide.steps[0].question}\n\n*Preparation checklist*\n• ${guide.checklist.join('\n• ')}\n\n*Official starting point:* ${guide.officialUrl}\n\nPlease do not send ID numbers, passwords, OTPs, bank details or account numbers. Reply *CANCEL* to stop.\n\nThe official provider connection is not live. Nothing will be submitted or paid from this chat.`,
          matchesDeclaredShape: true,
          defaultCartFallback: 'N'
        };
      }
      const destinationPrompt = guide?.prompt || (destination.id === 'HOME_AFFAIRS'
        ? (/visa|immigration|permit/i.test(complaint)
          ? 'Which visa or permit do you need, what is your current country of residence, and when does your current status expire (if applicable)? Please do not send passport numbers or copies yet.'
          : /birth|paternity|amendment/i.test(complaint)
            ? 'Is this a correction to a birth record, late registration, or a parent-detail change? Which province are you in, and what documents do you already have? Do not send ID or certificate numbers here.'
            : /death|deceased|estate/i.test(complaint)
              ? 'Has the death already been registered, and do you have a death-notification document? Which province will handle the matter? Do not send identity or account numbers.'
              : 'Is this for a passport, smart ID, birth certificate, death registration, or another DHA service? Which town or province are you in?')
        : destination.id === 'ACCOMMODATION'
          ? (/landlord|tenant|deposit|geyser|eviction|rental housing|repair/i.test(complaint)
            ? 'For a housing dispute: which province and municipality is the property in, what happened, when did it happen, and what outcome do you want? Keep copies of the lease, messages, payment proof and dated photos. Please do not send bank or ID numbers.'
            : 'Are you looking for a place to stay, or do you need help with a rental/landlord dispute? If you need a place, tell me the area, dates, number of guests and your budget. I cannot check live availability yet.')
          : destination.id === 'ACCOMMODATION_BOOKING'
            ? 'Tell me the destination, check-in and check-out dates, number of guests and budget per night. Live property availability and booking are not connected yet, so I will not invent prices or confirm a room.'
            : 'Tell me which service you need and the town or province involved. I’ll identify the correct preparation steps and clearly flag anything that needs an official provider.');
      return {
        ruleBooksLoaded: [destination.id],
        destination: { id: destination.id, label: destination.label, capability: destination.capability, providerStatus: destination.providerStatus },
        compilerCard: card,
        fourVerbs: {
          understand: destination.label + ' request identified from the user message',
          locate: 'Official channel identified as the next verified destination; no account access claimed',
          prepare: 'Collect user-provided facts and supporting documents before preparing a checklist or draft',
          track: 'Track only a real reference or status supplied by the official provider'
        },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging any application or document with the official authority',
        fetcherOutputOrGap: guide ? `Preparation guide sourced from official channel: ${guide.officialUrl}. Provider is not connected and is not live; no provider account was accessed.` : 'External provider integration is not connected. No external lookup or action was performed.',
        finalRenderText: `I can help you with *${destination.label}*.\n\n${destinationPrompt}\n\n${guide ? `Official starting point: ${guide.officialUrl}\n\nPreparation checklist:\n• ${guide.checklist.join('\n• ')}\n\n${guide.nextStep}` : ''}\n\nThe official provider connection is not live yet. I cannot access your account or submit, pay, book, lodge or confirm an outcome from this chat. No external action has been taken.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }



    // The old phrase-triggered scenario catalogue below is retired. All
    // destinations must be selected by the universal AI gate and receive either
    // the generic verified preparation guide above or a dedicated owned flow.
    // Unknown/unsupported destinations stop here with no scenario side effects.
    return null;

  }

  async handleIncomingMessage(waId, incomingText, buttonPayload = null, locationObj = null) {
    const rawInboundText = String(incomingText || '').trim();
    // Mandatory AI gate: free-form text cannot enter the legacy Rule Book below
    // unless the Worker supplied a validated Core envelope for this exact text.
    const aiEnvelope = this._lastAiInterpretation?.text === rawInboundText
      ? this._lastAiInterpretation?.result
      : null;
    const validAiEnvelope = aiEnvelope?.ok === true &&
      aiEnvelope.interpretation && typeof aiEnvelope.interpretation === 'object' &&
      Array.isArray(aiEnvelope.interpretation.tasks);
    if (this.aiGateEnabled && rawInboundText && !buttonPayload && !locationObj && !validAiEnvelope) {
      return {
        text: "I’m sorry, I couldn’t safely understand that request just now. Please rephrase it or try again shortly. Your saved progress has not been changed."
      };
    }
    const hasExactGateIntent = (...intents) => {
      const normalized = rawInboundText.toLowerCase().replace(/\s+/g, ' ').trim();
      return (validAiEnvelope?.interpretation?.tasks || []).some(task =>
        intents.includes(task.intent) &&
        typeof task.evidence === 'string' &&
        normalized.includes(task.evidence.toLowerCase().replace(/\s+/g, ' ').trim())
      );
    };
    // Account erasure is intentionally not exposed through legacy phrase commands.
    // It must be reintroduced only as a Core-owned, state-bound privacy journey.

    // Shared interruption checkpoint for stateful WhatsApp journeys. The worker's
    // single front-door interpretation is authoritative; this layer only parks
    // state and never executes the newly classified task itself.
    const gateSession = await this.getSession(waId);
    const gateText = String(incomingText || buttonPayload || '').trim();
    const gateInterpretation = this._lastAiInterpretation?.text === String(incomingText || '').trim()
      ? this._lastAiInterpretation.result : null;
    const gateTasks = gateInterpretation?.ok
      ? (gateInterpretation.interpretation.tasks || []).filter(task => task.confidence >= 0.6 && typeof task.evidence === 'string' && task.evidence.trim())
      : [];
    const gateActiveJourneyResponse = gateInterpretation?.interpretation?.active_journey_response || {};
    const verifiedStateBoundAnswer = gateInterpretation?.ok === true &&
      gateActiveJourneyResponse.is_answer === true &&
      gateTasks.length === 0 &&
      String(gateActiveJourneyResponse.answer_value || '').trim().toLowerCase() === gateText.toLowerCase();
    const verifiedSelectionOwner = verifiedStateBoundAnswer
      ? gateActiveJourneyResponse.journey_type
      : null;
    const gateAllowsNewGoogleTask = gateInterpretation?.ok &&
      gateInterpretation.interpretation.active_journey_response?.is_answer !== true &&
      gateInterpretation.interpretation.active_journey_response?.is_help_request !== true;
    const googleTask = (intent) => gateAllowsNewGoogleTask
      ? gateTasks.find(task => task.intent === intent && task.confidence >= 0.6 &&
          task.evidence && gateText.toLowerCase().includes(task.evidence.toLowerCase()))
      : null;
    const googleDriveTask = googleTask('GOOGLE_DRIVE');
    const googleDriveOperation = googleDriveTask?.entities?.operation || '';
    const googleDocsCreateTask = googleTask('GOOGLE_DOCS_CREATE');
    const googleGmailReadTask = googleTask('GOOGLE_GMAIL_READ');
    const googleCalendarTask = googleTask('GOOGLE_CALENDAR');
    const hasGroundedJobSeekingTask = gateTasks.some(task =>
      task.intent === 'JOB_SEEKING' &&
      typeof task.evidence === 'string' && task.evidence.trim()
    );
    const isCoreAuthorizedSavedTaskResume = gateTasks.some(task =>
      task.intent === 'RESUME_SAVED_TASK' && task.evidence === gateText
    ) && gateInterpretation?.interpretation?.active_journey_response?.is_answer !== true &&
      gateInterpretation?.interpretation?.active_journey_response?.is_help_request !== true;
    if (!buttonPayload && isCoreAuthorizedSavedTaskResume &&
        Array.isArray(gateSession.parkedSessionJourneys) && gateSession.parkedSessionJourneys.length) {
      const parked = gateSession.parkedSessionJourneys.pop();
      // If another journey is currently active, checkpoint it before restoring
      // the older one. Resume is a switch, never a destructive overwrite.
      if (hasInterruptibleSessionJourney(gateSession)) {
        const currentFields = {};
        for (const field of INTERRUPTIBLE_SESSION_JOURNEY_FIELDS) {
          if (hasActiveJourneyField(gateSession, field)) {
            currentFields[field] = gateSession[field];
            delete gateSession[field];
          }
        }
        gateSession.parkedSessionJourneys = appendParkedSessionJourney(gateSession, {
          fields: currentFields, pausedAt: Date.now(), taskSummary: 'Current journey paused for resume switch'
        });
      }
      for (const field of INTERRUPTIBLE_SESSION_JOURNEY_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(parked.fields || {}, field)) gateSession[field] = parked.fields[field];
        else delete gateSession[field];
      }
      await this.saveSession(waId, gateSession);
      return { text: gateSession.cvAwaiting === true
        ? 'Your CV work-history question is restored: tell me your work history and practical skills in your own words, or say *skip*. Your saved information is unchanged.'
        : 'Your previous task has been restored. Your saved answers and approvals are unchanged. Please continue with the question or step shown before.' };
    }
    const isApprovalControl = /^(?:yes|y|approve|send it|no|n|decline|cancel|stop|cancel task|resume task \d{1,2})[.! ]*$/i.test(gateText);
    const isGroundedNewTask = gateTasks.some(task => !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent));
    const isSelectedGmailAction = !!gateSession.selectedGmailMessage && gateTasks.some(task => ['GOOGLE_GMAIL_REPLY', 'GOOGLE_GMAIL_ARCHIVE', 'GOOGLE_GMAIL_TRASH'].includes(task.intent));
    if (!buttonPayload && !isApprovalControl && isGroundedNewTask && !isSelectedGmailAction && hasInterruptibleSessionJourney(gateSession) &&
        gateInterpretation?.interpretation?.active_journey_response?.is_answer !== true) {
      const fields = {};
      for (const field of INTERRUPTIBLE_SESSION_JOURNEY_FIELDS) {
        if (hasActiveJourneyField(gateSession, field)) {
          fields[field] = gateSession[field];
          delete gateSession[field];
        }
      }
      gateSession.parkedSessionJourneys = appendParkedSessionJourney(gateSession, {
        fields, pausedAt: Date.now(), taskSummary: gateTasks.map(task => task.summary).join('; ').slice(0, 300)
      });
      // Preserve every checkpoint; silently dropping an older journey is data loss.
      await this.saveSession(waId, gateSession);
    }
    const hasAnyActiveJourney = hasInterruptibleSessionJourney(gateSession);
    const activeJourneyResponse = gateInterpretation?.interpretation?.active_journey_response || {};
    const hasHelpRequest = activeJourneyResponse.is_help_request === true;
    const isAnswerToCurrentStep = activeJourneyResponse.is_answer === true &&
      (gateInterpretation?.interpretation?.tasks || []).length === 0;
    const isReadOnlyGreeting = gateTasks.some(task => task.intent === 'SMALL_TALK_GREETING');
    if (!buttonPayload && !isApprovalControl && isReadOnlyGreeting && gateInterpretation?.ok && !isGroundedNewTask) {
      return { text:
        'Hi! I’m mrAI. I can help you get started with food and shopping, jobs and CVs, accommodation and travel, trades and home services, government-service guidance, legal and health referrals, and Google Workspace tasks. Tell me what you need.' +
        (hasAnyActiveJourney ? ' Your saved task is still here; nothing has been changed.' : '')
      };
    }
    if (!buttonPayload && !isApprovalControl && hasAnyActiveJourney && gateInterpretation?.ok &&
        !isGroundedNewTask && !isAnswerToCurrentStep) {
      const clarification = String(gateInterpretation.interpretation.clarifying_question || '').trim();
      return { text: hasHelpRequest
        ? 'Your current task is still open and your saved information is unchanged. Please tell me which part you want explained, or answer the current question.'
        : (clarification || 'I could not tell whether that was an answer to the current step or a new request. Nothing has been changed. Please clarify, or answer the current question.') };
    }

    // Route explicit Drive commands before any conversational/AI intent handling.
    // This is deterministic and must never fall through to the generic assistant.
    const earlyDriveSession = await this.getSession(waId);
    if (earlyDriveSession.driveBrowseDraft?.step === 'folderSelect' &&
        /^\d{1,2}$/.test(String(incomingText || '').trim()) &&
        verifiedSelectionOwner === 'google-drive-browse-folder-selection') {
      const draft = earlyDriveSession.driveBrowseDraft;
      const folder = draft.folders?.[Number(String(incomingText).trim()) - 1];
      if (!folder) return { text: 'That folder number is not in the latest folder results. Search Drive folders again.' };
      try {
        const result = await this.universalExecution.googleOAuth.listDriveFiles({
          userId: waId, email: draft.accountEmail, folderId: folder.id, maxResults: 10
        });
        earlyDriveSession.driveFileResults = { email: draft.accountEmail, files: result.files || [] };
        delete earlyDriveSession.driveBrowseDraft;
        await this.saveSession(waId, earlyDriveSession);
        if (!result.files?.length) return { text: `The folder *${folder.name}* is empty, or contains no files visible to this account.` };
        return { text: `📁 *Files in ${folder.name}*\\nAccount: ${draft.accountEmail}\\n\\n${result.files.map((file,index)=>`${index+1}. *${file.name}*\\n   ${file.mimeType}\\n   Modified: ${file.modifiedTime || 'Not available'}`).join('\\n\\n')}\\n\\nReply with a number to open a file. Reading is read-only.` };
      } catch (_) {
        delete earlyDriveSession.driveBrowseDraft;
        await this.saveSession(waId, earlyDriveSession);
        return { text: 'I could not list that folder. No Drive files were changed.' };
      }
    }
    if (earlyDriveSession.driveManagementDraft?.step === 'folderSelect' &&
        /^\d{1,2}$/.test(String(incomingText || '').trim()) &&
        verifiedSelectionOwner === 'google-drive-management-folder-selection') {
      const draft = earlyDriveSession.driveManagementDraft;
      const folder = draft.folders?.[Number(String(incomingText).trim()) - 1];
      if (!folder) return { text: 'That folder number is not in the latest folder results. Search for the destination folder again.' };
      try {
        const prepared = await this.universalExecution.service.prepare({
          userId: waId, provider: 'google-workspace', domain: 'documents',
          action: 'drive.move', accountId: draft.accountEmail,
          input: { email: draft.accountEmail, fileId: draft.file.id, folderId: folder.id }
        });
        earlyDriveSession.pendingUniversalExecution = {
          id: prepared.id, previewVersion: prepared.previewVersion,
          service: 'Google Drive', action: 'move file'
        };
        delete earlyDriveSession.driveManagementDraft;
        await this.saveSession(waId, earlyDriveSession);
        return { text: `📁 *Google Drive move preview — not moved*\\n\\nFile: ${draft.file.name}\\nDestination folder: ${folder.name}\\nAccount: ${draft.accountEmail}\\n\\nReply YES to move this file, or NO to cancel.` };
      } catch (_) {
        return { text: 'I could not prepare the move. The file has not been moved.' };
      }
    }
    if (earlyDriveSession.driveFileResults &&
        /^\d{1,2}$/.test(String(incomingText || '').trim()) &&
        verifiedSelectionOwner === 'google-drive-file-selection') {
      const selected = earlyDriveSession.driveFileResults.files?.[Number(String(incomingText).trim()) - 1];
      if (!selected) return { text: 'That file number is not in the latest Drive results. Search Drive again.' };
      if (earlyDriveSession.driveManagementDraft?.step === 'select') {
        const draft = earlyDriveSession.driveManagementDraft;
        draft.file = selected;
        if (draft.mode === 'edit') {
          try {
            const file = await this.universalExecution.googleOAuth.getDriveFile({
              userId: waId, email: draft.accountEmail, fileId: selected.id
            });
            if (!file.content || !String(file.mimeType || '').startsWith('text/')) {
              return { text: `I can only replace content safely in readable text files at the moment. *${selected.name}* is ${file.mimeType || 'not a supported text type'}. Nothing was changed.` };
            }
            draft.file = { ...selected, mimeType: file.mimeType, content: file.content };
            draft.step = 'replacement';
            await this.saveSession(waId, earlyDriveSession);
            return { text: `Opened *${file.name}*. Current content is ${String(file.content).length} characters. Send the complete replacement text. This replaces the whole file; I will show a preview and wait for YES before saving.` };
          } catch (_) {
            return { text: 'I could not read that file, so I cannot safely edit it. Nothing was changed.' };
          }
        }
        if (draft.mode === 'move') {
          draft.step = 'folderQuery';
          await this.saveSession(waId, earlyDriveSession);
          return { text: `Selected *${selected.name}*. Which destination folder should receive it? Send the folder name or part of its name.` };
        }
        if (draft.mode === 'share') {
          draft.step = 'recipient';
          await this.saveSession(waId, earlyDriveSession);
          return { text: `Selected *${selected.name}*. What email address should receive access?` };
        }
        if (draft.mode === 'delete') {
          try {
            const prepared = await this.universalExecution.service.prepare({
              userId: waId, provider: 'google-workspace', domain: 'documents',
              action: 'drive.delete', accountId: draft.accountEmail,
              input: { email: draft.accountEmail, fileId: selected.id, name: selected.name }
            });
            earlyDriveSession.pendingUniversalExecution = {
              id: prepared.id, previewVersion: prepared.previewVersion,
              service: 'Google Drive', action: 'move file to Trash'
            };
            delete earlyDriveSession.driveManagementDraft;
            await this.saveSession(waId, earlyDriveSession);
            return { text: `🗑️ *Google Drive deletion preview — not performed*\\n\\nFile: ${selected.name}\\nAccount: ${draft.accountEmail}\\nThis moves the file to Google Drive Trash; it is not permanent deletion. Reply YES to confirm or NO to cancel.` };
          } catch (_) {
            return { text: 'I could not prepare the Trash action. The file has not been changed.' };
          }
        }
        draft.step = 'newName';
        await this.saveSession(waId, earlyDriveSession);
        return { text: `Selected *${selected.name}*. What should the new file name be?` };
      }
      try {
        const file = await this.universalExecution.googleOAuth.getDriveFile({
          userId: waId, email: earlyDriveSession.driveFileResults.email, fileId: selected.id
        });
        const detail = file.content
          ? `\n\nContent preview:\n${String(file.content).slice(0, 5000)}`
          : (file.contentNote ? `\n\n${file.contentNote}` : '');
        return { text: `📄 *${file.name}*\nType: ${file.mimeType}\nModified: ${file.modifiedTime || 'Not available'}${file.webViewLink ? `\nOpen: ${file.webViewLink}` : ''}${detail}\n\nRead-only: the file was not changed.` };
      } catch (_) {
        return { text: 'I could not retrieve that Drive file. Nothing in Drive was changed.' };
      }
    }
    if (googleDriveTask && ['LIST', 'SEARCH'].includes(googleDriveOperation)) {
      const session = await this.getSession(waId);
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to search Drive.' };
      const query = googleDriveOperation === 'SEARCH' ? String(googleDriveTask.entities?.query || '').trim() : '';
      if (googleDriveOperation === 'SEARCH' && !query) return { text: 'What should I search for in Google Drive?' };
      try {
        const result = await oauth.listDriveFiles({ userId: waId, email: accounts[0].email, query, maxResults: 10 });
        session.driveFileResults = { email: accounts[0].email, files: result.files || [] };
        await this.saveSession(waId, session);
        if (!result.files?.length) return { text: query ? `No Drive files matched "${query}".` : 'Your Google Drive has no files to show.' };
        const lines = result.files.map((file, index) =>
          `${index + 1}. *${file.name}*\n   ${file.mimeType}\n   Modified: ${file.modifiedTime || 'Not available'}`
        );
        return { text: `📁 *Google Drive — ${accounts[0].email}*\n${lines.join('\n\n')}\n\nReply with a number to retrieve file details and, where supported, a text preview. Nothing will be edited or deleted.` };
      } catch (_) {
        return { text: 'I could not search Google Drive. Your files have not been changed. If Google reports missing access, we can upgrade permissions without deleting the existing connection.' };
      }
    }
    if (googleDriveTask && googleDriveOperation === 'READ') {
      return { text: 'To read a Drive file safely, first list or search your Drive, then reply with the number of the file you want to open. I will use only the saved results.' };
    }

    const text = (incomingText || buttonPayload || '').trim();
    const intakeSession = await this.getSession(waId);
    const normalisedMessage = String(text || '').trim();

    // Google Docs creation: deterministic title collection, immutable preview,
    // and the shared explicit-approval execution path.
    if (intakeSession.googleDocDraft && verifiedSelectionOwner === 'google-doc-draft') {
      const draft = intakeSession.googleDocDraft;
      if (/^(CANCEL|STOP|NO)$/i.test(normalisedMessage)) {
        delete intakeSession.googleDocDraft;
        await this.saveSession(waId, intakeSession);
        return { text: 'Google Docs creation cancelled. Nothing was created.' };
      }
      if (draft.step === 'title') {
        const title = normalisedMessage.trim();
        if (!title || title.length > 180) return { text: 'Send a document title between 1 and 180 characters, or CANCEL.' };
        draft.title = title;
        draft.step = 'body';
        await this.saveSession(waId, intakeSession);
        return { text: 'What should the document contain? Send its text, or reply SKIP for a blank document.' };
      }
      if (draft.step === 'body') {
        const content = /^SKIP$/i.test(normalisedMessage) ? '' : normalisedMessage;
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents',
            action: 'docs.create', accountId: draft.accountEmail,
            input: { email: draft.accountEmail, title: draft.title, text: content }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Google Docs', action: 'create document'
          };
          delete intakeSession.googleDocDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `📄 *Document preview — not created*\\n\\nDocument: ${draft.title}\\nContent: ${content ? 'Text included' : 'Blank document'}\\nAccount: ${draft.accountEmail}\\n\\nReply YES to create this document, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare the Google Doc. Nothing has been created.' };
        }
      }
    }

    if (googleDocsCreateTask) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Docs is not configured. Nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      const inlineTitle = String(googleDocsCreateTask.entities?.title || '').trim();
      if (inlineTitle) {
        try {
          const prepared = await service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents',
            action: 'docs.create', accountId: accounts[0].email,
            input: { email: accounts[0].email, title: inlineTitle }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Google Docs', action: 'create document'
          };
          await this.saveSession(waId, intakeSession);
          return { text: `📄 *Google Docs creation preview — not created*\\n\\nDocument: ${inlineTitle}\\nAccount: ${accounts[0].email}\\n\\nReply YES to create this document, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare the Google Doc. Nothing has been created.' };
        }
      }
      intakeSession.googleDocDraft = { step: 'title', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `What should the Google Doc be called? It will be created under ${accounts[0].email}. Reply CANCEL to stop.` };
    }

    if (intakeSession.driveBrowseDraft?.step === 'query' && verifiedSelectionOwner === 'google-drive-browse') {
      if (/^(CANCEL|STOP|NO)$/i.test(normalisedMessage)) {
        delete intakeSession.driveBrowseDraft;
        await this.saveSession(waId, intakeSession);
        return { text: 'Drive folder browsing cancelled. Nothing was changed.' };
      }
      try {
        const result = await this.universalExecution.googleOAuth.listDriveFolders({
          userId: waId, email: intakeSession.driveBrowseDraft.accountEmail, query: normalisedMessage, maxResults: 10
        });
        intakeSession.driveBrowseDraft.folders = result.folders || [];
        if (!result.folders?.length) return { text: 'No matching Drive folders found. Send another folder name or CANCEL.' };
        intakeSession.driveBrowseDraft.step = 'folderSelect';
        await this.saveSession(waId, intakeSession);
        return { text: `Choose the folder to open:\\n\\n${result.folders.map((folder,index)=>`${index+1}. *${folder.name}*`).join('\\n')}\\n\\nReply with its number, or CANCEL.` };
      } catch (_) {
        return { text: 'I could not search Drive folders. Nothing was changed.' };
      }
    }

    if (intakeSession.driveFolderDraft && verifiedSelectionOwner === 'google-drive-folder-create') {
      const draft = intakeSession.driveFolderDraft;
      if (/^(CANCEL|STOP|NO)$/i.test(normalisedMessage)) {
        delete intakeSession.driveFolderDraft;
        await this.saveSession(waId, intakeSession);
        return { text: 'Google Drive folder creation cancelled. Nothing was created.' };
      }
      if (draft.step === 'name') {
        const name = normalisedMessage.trim();
        if (!name || name.length > 180) return { text: 'Send a folder name between 1 and 180 characters, or CANCEL.' };
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents',
            action: 'drive.createFolder', accountId: draft.accountEmail,
            input: { email: draft.accountEmail, name }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Google Drive', action: 'create folder'
          };
          delete intakeSession.driveFolderDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `📁 *Google Drive folder preview — not created*\\n\\nFolder: ${name}\\nLocation: My Drive (root)\\nAccount: ${draft.accountEmail}\\n\\nReply YES to create this folder, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare that folder. Nothing has been created.' };
        }
      }
    }

    // Drive rename wizard. File selection and the final rename both require
    // deterministic steps; the shared execution service still gates the write on YES.
    if (intakeSession.driveManagementDraft && verifiedSelectionOwner === 'google-drive-management') {
      const draft = intakeSession.driveManagementDraft;
      if (/^(CANCEL|STOP|NO)$/i.test(normalisedMessage)) {
        delete intakeSession.driveManagementDraft;
        await this.saveSession(waId, intakeSession);
        return { text: 'Google Drive rename cancelled. Nothing was changed.' };
      }
      if (draft.step === 'query') {
        try {
          const result = await this.universalExecution.googleOAuth.listDriveFiles({
            userId: waId, email: draft.accountEmail, query: normalisedMessage, maxResults: 10
          });
          intakeSession.driveFileResults = { email: draft.accountEmail, files: result.files || [] };
          if (!result.files?.length) {
            await this.saveSession(waId, intakeSession);
            return { text: 'No Drive files matched that search. Send another filename or reply CANCEL.' };
          }
          draft.step = 'select';
          await this.saveSession(waId, intakeSession);
          const selectionPrompt = draft.mode === 'edit' ? 'Which file should I edit?' : 'Which file should I rename?';
          return { text: `${selectionPrompt}\\n\\n${result.files.map((file,index)=>`${index+1}. *${file.name}*`).join('\\n')}\\n\\nReply with its number, or CANCEL.` };
        } catch (_) {
          return { text: 'I could not search Drive. Nothing was changed; try another search.' };
        }
      }
      if (draft.step === 'recipient') {
        draft.recipient = normalisedMessage.trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.recipient)) return { text: 'That email address does not look valid. Send the recipient email address, or CANCEL.' };
        draft.step = 'role';
        await this.saveSession(waId, intakeSession);
        return { text: 'Choose access: reply VIEW for reader, COMMENT for commenter, or EDIT for writer.' };
      }
      if (draft.step === 'role') {
        const roleMap = { VIEW: 'reader', COMMENT: 'commenter', EDIT: 'writer' };
        const role = roleMap[normalisedMessage.trim().toUpperCase()];
        if (!role) return { text: 'Reply VIEW, COMMENT, or EDIT. No access has been granted yet.' };
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents',
            action: 'drive.share', accountId: draft.accountEmail,
            input: { email: draft.accountEmail, fileId: draft.file.id, emailAddress: draft.recipient, role }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Google Drive', action: 'share file'
          };
          delete intakeSession.driveManagementDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `🔐 *Google Drive sharing preview — not shared*\\n\\nFile: ${draft.file.name}\\nRecipient: ${draft.recipient}\\nPermission: ${role}\\nAccount: ${draft.accountEmail}\\n\\nReply YES to grant this access, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare sharing. No access has been granted.' };
        }
      }
      if (draft.step === 'folderQuery') {
        try {
          const result = await this.universalExecution.googleOAuth.listDriveFolders({
            userId: waId, email: draft.accountEmail, query: normalisedMessage, maxResults: 10
          });
          draft.folders = result.folders || [];
          if (!draft.folders.length) {
            await this.saveSession(waId, intakeSession);
            return { text: 'No matching Drive folders found. Send another folder name or CANCEL.' };
          }
          draft.step = 'folderSelect';
          await this.saveSession(waId, intakeSession);
          return { text: `Choose the destination folder:\\n\\n${draft.folders.map((folder,index)=>`${index+1}. *${folder.name}*`).join('\\n')}\\n\\nReply with its number, or CANCEL.` };
        } catch (_) {
          return { text: 'I could not search Drive folders. Nothing has been moved.' };
        }
      }
      if (draft.step === 'replacement') {
        const selected = draft.file;
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents',
            action: 'drive.update', accountId: draft.accountEmail,
            input: {
              email: draft.accountEmail, fileId: selected.id, name: selected.name,
              mimeType: selected.mimeType, content: normalisedMessage
            }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Google Drive', action: 'replace file contents'
          };
          delete intakeSession.driveManagementDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `📁 *Google Drive edit preview — not saved*\\n\\nFile: ${selected.name}\\nCurrent characters: ${String(selected.content).length}\\nReplacement characters: ${normalisedMessage.length}\\n\\nNew content:\\n${normalisedMessage.slice(0,3000)}${normalisedMessage.length > 3000 ? '…' : ''}\\n\\nThis replaces the entire existing file. Reply *YES* to save, or *NO* to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare that edit. The original Drive file has not been changed.' };
        }
      }
      if (draft.step === 'newName') {
        const selected = draft.file;
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents',
            action: 'drive.rename', accountId: draft.accountEmail,
            input: { email: draft.accountEmail, fileId: selected.id, name: normalisedMessage }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Google Drive', action: 'rename file'
          };
          delete intakeSession.driveManagementDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `📁 *Google Drive rename preview — not changed*\\n\\nAccount: ${draft.accountEmail}\\nCurrent name: ${selected.name}\\nNew name: ${normalisedMessage}\\n\\nReply *YES* to rename this exact file, or *NO* to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare that rename. The Drive file has not been changed.' };
        }
      }
    }

    // Google Drive file creation: gather content first, then prepare an immutable
    // execution preview. The only write path is the shared explicit YES approval.
    if (intakeSession.driveWriteDraft && verifiedSelectionOwner === 'google-drive-file-create') {
      const draft = intakeSession.driveWriteDraft;
      if (/^(CANCEL|STOP|NO)$/i.test(normalisedMessage)) {
        delete intakeSession.driveWriteDraft;
        await this.saveSession(waId, intakeSession);
        return { text: 'Google Drive file creation cancelled. Nothing was created.' };
      }
      if (draft.step === 'name') {
        draft.name = normalisedMessage.trim();
        draft.step = 'content';
        await this.saveSession(waId, intakeSession);
        return { text: 'Send the exact text you want saved in that file. I will show you the complete preview before creating it.' };
      }
      if (draft.step === 'content') {
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents',
            action: 'drive.create', accountId: draft.accountEmail,
            input: { email: draft.accountEmail, name: draft.name, mimeType: 'text/plain', content: normalisedMessage }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Google Drive', action: 'create file'
          };
          delete intakeSession.driveWriteDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `📁 *Google Drive file preview — not created*\n\nAccount: ${draft.accountEmail}\nFile: ${draft.name}\nType: Plain text\n\n${normalisedMessage.slice(0,3000)}${normalisedMessage.length > 3000 ? '…' : ''}\n\nReply *YES* to create this exact file, or *NO* to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare that Drive file. Nothing was created. You can try again.' };
        }
      }
    }

    if (googleDriveTask && googleDriveOperation === 'CREATE_FILE') {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Connect your Google account first; nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to create a Drive file.' };
      intakeSession.driveWriteDraft = { step: 'name', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `I will create the file in ${accounts[0].email}. What should the file be called?` };
    }

    if (googleDriveTask && googleDriveOperation === 'EDIT_FILE') {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been changed.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in.' };
      intakeSession.driveManagementDraft = { step: 'query', mode: 'edit', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive text file should I edit? Send its current filename or a search phrase. I will replace the complete contents only after your approval.\\nAccount: ${accounts[0].email}\\nReply CANCEL to stop.` };
    }

    if (googleDriveTask && googleDriveOperation === 'RENAME_FILE') {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been changed.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in.' };
      intakeSession.driveManagementDraft = { step: 'query', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive file should I rename? Send its current filename or a search phrase.\\nAccount: ${accounts[0].email}\\nReply CANCEL to stop.` };
    }

    if (googleDriveTask && googleDriveOperation === 'BROWSE_FOLDER') {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      intakeSession.driveBrowseDraft = { step: 'query', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive folder should I open? Send its name or part of its name.\\nAccount: ${accounts[0].email}\\nReply CANCEL to stop.` };
    }

    if (googleDriveTask && googleDriveOperation === 'CREATE_FOLDER') {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      intakeSession.driveFolderDraft = { step: 'name', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `What should the new folder be called? It will be created in My Drive (root) under ${accounts[0].email}. Reply CANCEL to stop.` };
    }

    if (googleDriveTask && ['SHARE_FILE', 'MOVE_FILE', 'DELETE_FILE'].includes(googleDriveOperation)) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been changed.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      const mode = googleDriveOperation === 'SHARE_FILE' ? 'share' :
        googleDriveOperation === 'MOVE_FILE' ? 'move' : 'delete';
      intakeSession.driveManagementDraft = { step: 'query', mode, accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive file should I ${mode === 'share' ? 'share' : 'move to Trash'}? Send its filename or a search phrase.\\nAccount: ${accounts[0].email}\\nReply CANCEL to stop.` };
    }

    // Gmail inbox reading is read-only; selecting/opening a message never changes
    // mailbox state and never enters the send/approval execution queue.
    const gmailInboxSelection = intakeSession.gmailInboxResults;
    if (gmailInboxSelection && /^\d{1,2}$/.test(normalisedMessage) &&
        verifiedSelectionOwner === 'google-gmail-message-selection') {
      const selectedIndex = Number(normalisedMessage) - 1;
      const selected = gmailInboxSelection.messages?.[selectedIndex];
      if (!selected) return { text: 'That message number is not in the latest inbox list. Ask me to check your inbox again.' };
      try {
        const message = await this.universalExecution.googleOAuth.getGmailMessage({
          userId: waId, email: gmailInboxSelection.email, messageId: selected.id
        });
        intakeSession.selectedGmailMessage = {
          id: message.id || selected.id,
          email: gmailInboxSelection.email,
          subject: message.subject || selected.subject || '',
          from: message.from || selected.from || '',
          senderAddress: message.senderAddress || '',
          threadId: message.threadId || selected.threadId || '',
          rfc822MessageId: message.rfc822MessageId || '',
          references: message.references || ''
        };
        await this.saveSession(waId, intakeSession);
        const attachmentText = message.attachments?.length
          ? '\n\nAttachments: ' + message.attachments.map(item => item.filename).join(', ')
          : '';
        return { text: '✉️ *' + message.subject + '*\nFrom: ' + message.from + '\nTo: ' + message.to + '\nDate: ' + message.date + '\n\n' +
          String(message.body || message.snippet || '').slice(0, 5000) + attachmentText +
          '\n\nSend *REPLY* to prepare a reply, or ask me to archive this message or move it to Trash. I will show the exact action and ask for your approval before changing Gmail.' };
      } catch (_) {
        return { text: 'I could not open that Gmail message. Your mailbox has not been changed.' };
      }
    }

    const gmailActionResult = this._lastAiInterpretation?.text === String(incomingText || '').trim()
      ? this._lastAiInterpretation.result : null;
    const gmailActionTask = gmailActionResult?.ok &&
      gmailActionResult.interpretation.active_journey_response?.is_answer !== true &&
      gmailActionResult.interpretation.active_journey_response?.is_help_request !== true
      ? (gmailActionResult.interpretation.tasks || []).find(task =>
          ['GOOGLE_GMAIL_REPLY', 'GOOGLE_GMAIL_ARCHIVE', 'GOOGLE_GMAIL_TRASH'].includes(task.intent) &&
          Number(task.confidence) >= 0.6 &&
          String(task.evidence || '').trim() === normalisedMessage &&
          (!Array.isArray(task.missing) || task.missing.length === 0)
        )
      : null;
    if (gmailActionTask) {
      const selectedMessage = intakeSession.selectedGmailMessage;
      if (!selectedMessage) {
        return { text: 'First ask me to check your Gmail inbox and open the message you want to act on. I will not guess which email you mean.' };
      }
      if (gmailActionTask.intent === 'GOOGLE_GMAIL_REPLY') {
        if (!selectedMessage.senderAddress || !selectedMessage.rfc822MessageId || !selectedMessage.threadId) {
          return { text: 'I cannot safely reply because Gmail did not provide the original sender or message/thread reference. Nothing was sent.' };
        }
        intakeSession.universalEmailDraft = {
          mode: 'reply', step: 'body', to: selectedMessage.senderAddress,
          subject: /^re:/i.test(selectedMessage.subject) ? selectedMessage.subject : 'Re: ' + selectedMessage.subject,
          accountEmail: selectedMessage.email, messageId: selectedMessage.id, threadId: selectedMessage.threadId,
          rfc822MessageId: selectedMessage.rfc822MessageId, references: selectedMessage.references || ''
        };
        await this.saveSession(waId, intakeSession);
        return { text: 'Replying to *' + selectedMessage.from + '* about *' + selectedMessage.subject + '*. Send the reply text. I will show you the exact message before sending.' };
      }
      if (!this.universalExecution?.service) {
        return { text: 'Gmail changes are not configured. Nothing has been archived or deleted.' };
      }
      const action = gmailActionTask.intent === 'GOOGLE_GMAIL_TRASH' ? 'gmail.trash' : 'gmail.archive';
      try {
        const prepared = await this.universalExecution.service.prepare({
          userId: waId, provider: 'google-workspace', domain: 'email', action,
          accountId: selectedMessage.email,
          input: { email: selectedMessage.email, message: {
            messageId: selectedMessage.id, subject: selectedMessage.subject, from: selectedMessage.from
          }}
        });
        intakeSession.pendingUniversalExecution = {
          id: prepared.id, previewVersion: prepared.previewVersion, service: 'Gmail',
          action: action === 'gmail.trash' ? 'move email to Trash' : 'archive email'
        };
        delete intakeSession.selectedGmailMessage;
        await this.saveSession(waId, intakeSession);
        return { text: action === 'gmail.trash'
          ? '🗑️ *Move email to Trash — not done yet*\n\nFrom: ' + selectedMessage.from + '\nSubject: ' + selectedMessage.subject + '\n\nReply *YES* to move this exact email to Trash, or *NO* to cancel.'
          : '📥 *Archive email — not done yet*\n\nFrom: ' + selectedMessage.from + '\nSubject: ' + selectedMessage.subject + '\n\nReply *YES* to archive this exact email, or *NO* to cancel.' };
      } catch (_) {
        return { text: 'I could not prepare that Gmail action. Your mailbox has not been changed.' };
      }
    }

    if (intakeSession.driveFileResults && /^\d{1,2}$/.test(normalisedMessage) &&
        verifiedSelectionOwner === 'google-drive-file-selection') {
      const selectedIndex = Number(normalisedMessage) - 1;
      const selected = intakeSession.driveFileResults.files?.[selectedIndex];
      if (!selected) return { text: 'That file number is not in the latest Drive results. Search Drive again.' };
      try {
        const file = await this.universalExecution.googleOAuth.getDriveFile({
          userId:waId,email:intakeSession.driveFileResults.email,fileId:selected.id
        });
        const detail = file.content
          ? `\\n\\nContent preview:\\n${String(file.content).slice(0,5000)}`
          : (file.contentNote ? `\\n\\n${file.contentNote}` : '');
        return { text: `📄 *${file.name}*\\nType: ${file.mimeType}\\nModified: ${file.modifiedTime || 'Not available'}${file.webViewLink ? `\\nOpen: ${file.webViewLink}` : ''}${detail}\\n\\nRead-only: the file was not changed.` };
      } catch (_) {
        return { text: 'I could not retrieve that Drive file. Nothing in Drive was changed.' };
      }
    }

    const isDriveSearch = !!googleDriveTask && ['LIST', 'SEARCH'].includes(googleDriveOperation);
    if (isDriveSearch) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to search Drive.' };
      const query = googleDriveOperation === 'SEARCH' ? String(googleDriveTask.entities?.query || '').trim() : '';
      if (googleDriveOperation === 'SEARCH' && !query) return { text: 'What should I search for in Google Drive?' };
      try {
        const result = await oauth.listDriveFiles({userId:waId,email:accounts[0].email,query,maxResults:10});
        intakeSession.driveFileResults = {email:accounts[0].email,files:result.files || []};
        await this.saveSession(waId,intakeSession);
        if (!result.files?.length) return { text: query ? `No Drive files matched "${query}".` : 'Your Google Drive has no files to show.' };
        const lines = result.files.map((file,index) =>
          `${index+1}. *${file.name}*\\n   ${file.mimeType}\\n   Modified: ${file.modifiedTime || 'Not available'}`
        );
        return { text: `📁 *Google Drive — ${accounts[0].email}*\\n${lines.join('\\n\\n')}\\n\\nReply with a number to retrieve file details and, where supported, a text preview. Nothing will be edited or deleted.` };
      } catch (_) {
        return { text: 'I could not search Google Drive. Your files have not been changed. If Google reports missing access, we can upgrade permissions without deleting the existing connection.' };
      }
    }

    if (googleCalendarTask && googleCalendarTask.entities?.operation === 'LIST') {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Calendar is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to check your calendar.' };
      try {
        const result = await oauth.listCalendarEvents({userId:waId,email:accounts[0].email,maxResults:10});
        if (!result.events?.length) return { text: '📅 Your Google Calendar has no upcoming events to show.' };
        const lines = result.events.map((event,index) =>
          `${index+1}. *${event.summary}*\\n   ${event.start}${event.end ? ' – '+event.end : ''}${event.location ? '\\n   '+event.location : ''}`
        );
        return { text: `📅 *Upcoming Google Calendar events*\\n${lines.join('\\n\\n')}\\n\\nRead-only: no events were changed.` };
      } catch (_) {
        return { text: 'I could not retrieve Google Calendar. No events were changed.' };
      }
    }

    if (googleGmailReadTask && ['LIST', 'SEARCH'].includes(googleGmailReadTask.entities?.operation)) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth || !this.universalExecution?.service) return { text: 'Google Gmail is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to check your inbox.' };
      const query = googleGmailReadTask.entities?.operation === 'SEARCH' ? String(googleGmailReadTask.entities?.query || '').trim() : '';
      if (googleGmailReadTask.entities?.operation === 'SEARCH' && !query) return { text: 'What should I search for in Gmail?' };
      try {
        const result = await oauth.listGmailMessages({userId:waId,email:accounts[0].email,query,maxResults:10});
        intakeSession.gmailInboxResults = {email:accounts[0].email,messages:result.messages || []};
        await this.saveSession(waId,intakeSession);
        if (!result.messages?.length) return { text: query ? 'No Gmail messages matched that search.' : 'Your inbox has no messages to show.' };
        const lines = result.messages.map((item,index) =>
          `${index+1}. ${item.unread ? '🔵 ' : ''}${item.subject}\\n   From: ${item.from}\\n   ${item.date}\\n   ${item.snippet}`
        );
        return { text: `📥 *Gmail — ${accounts[0].email}*\\n${lines.join('\\n\\n')}\\n\\nReply with a message number to open it. Reading is read-only; nothing will be marked read, moved or deleted.` };
      } catch (_) {
        return { text: 'I could not retrieve Gmail. Your mailbox has not been changed. If Google says access is missing, we will upgrade permissions without deleting the existing account connection.' };
      }
    }


    if (googleGmailReadTask && googleGmailReadTask.entities?.operation === 'READ') {
      return { text: 'To open an email safely, first list or search your inbox, then reply with the message number from the saved results.' };
    }

    // Universal email action: consume approval only when the universal AI gate
    // assigns this exact reply to this exact pending preview.
    if (intakeSession.pendingUniversalExecution &&
        verifiedSelectionOwner === 'google-workspace-approval') {
      const pending = intakeSession.pendingUniversalExecution;
      if (/^RETRY$/i.test(normalisedMessage) && pending.recovery === true) {
        try {
          const result = await this.universalExecution.service.recoverUnknown({
            executionId: pending.id, userId: waId
          });
          if (result.state === 'SUCCEEDED') {
            delete intakeSession.pendingUniversalExecution;
            await this.saveSession(waId, intakeSession);
            const reference = result.evidence?.messageId || result.evidence?.eventId ||
              result.evidence?.documentId || result.evidence?.fileId || 'verified by provider';
            return { text: '✅ The provider has now verified the original action. It was not submitted a second time. Reference: ' + reference + '.' };
          }
          pending.recovery = true;
          await this.saveSession(waId, intakeSession);
          return { text: 'The provider still cannot confirm whether the original action happened. I have kept it pending and have NOT repeated it. Please check the provider directly; do not approve or submit it again.' };
        } catch (_) {
          await this.saveSession(waId, intakeSession);
          return { text: 'I could not reconcile the original action. It remains pending and will not be repeated automatically.' };
        }
      }
      if (/^(YES|APPROVE|SEND IT)$/i.test(normalisedMessage)) {
        try {
          const result = await this.universalExecution.service.approveAndExecute({
            executionId: pending.id,
            userId: waId,
            approval: true,
            previewVersion: pending.previewVersion
          });
          if (result.state === 'UNKNOWN') {
            pending.recovery = true;
            await this.saveSession(waId, intakeSession);
          } else {
            delete intakeSession.pendingUniversalExecution;
            await this.saveSession(waId, intakeSession);
          }
          if (result.state === 'SUCCEEDED') {
            const evidence = result.evidence || {};
            const service = pending.service || 'Gmail';
            const reference = evidence.messageId || evidence.eventId || evidence.documentId || evidence.fileId || result.submission?.messageId || result.submission?.eventId || result.submission?.documentId || result.submission?.fileId;
            const action = pending.action || 'send email';
            const gmailConfirmation = service === 'Gmail' && action === 'archive email'
              ? 'Gmail confirms the email was archived.'
              : service === 'Gmail' && action === 'move email to Trash'
                ? 'Gmail confirms the email was moved to Trash.'
                : service === 'Gmail' && action === 'send reply'
                  ? 'Gmail confirms your reply was sent.'
                  : service === 'Gmail' ? 'Gmail confirms your email was sent.' : null;
            return { text: gmailConfirmation
              ? '✅ ' + gmailConfirmation + '\nMessage reference: ' + (reference || 'confirmed by Google') + '.'
              : '✅ ' + service + ' confirms: ' + action + ' completed.\nReference: ' + (reference || 'confirmed by Google') + '.' };
          }
          return { text: '⚠️ Google has not provided enough evidence to confirm the result. I will not resend automatically because that could create a duplicate. Your request is saved. Send *RETRY* to check the original outcome again; this will not submit it a second time.' };
        } catch (error) {
          return { text: 'I could not complete that approved action safely. No success has been claimed. Please check the execution again before attempting another send.' };
        }
      }
      if (/^(NO|CANCEL|STOP)$/i.test(normalisedMessage)) {
        delete intakeSession.pendingUniversalExecution;
        await this.saveSession(waId, intakeSession);
        return { text: `Cancelled. ${pending.service || 'Google Workspace'} action was not performed; nothing was changed.` };
      }
      return { text: `Your ${pending.service || 'email'} action is awaiting approval. Reply *YES* to perform exactly the preview shown, or *NO* to cancel.` };
    }

    if (intakeSession.universalEmailDraft && verifiedSelectionOwner === 'google-email-draft') {
      const draft = intakeSession.universalEmailDraft;
      if (/^(CANCEL|STOP|NO)$/i.test(normalisedMessage)) {
        delete intakeSession.universalEmailDraft;
        await this.saveSession(waId, intakeSession);
        return { text: 'Email preparation cancelled. Nothing was sent.' };
      }
      if (draft.step === 'to') {
        draft.to = normalisedMessage;
        draft.step = 'subject';
        await this.saveSession(waId, intakeSession);
        return { text: 'What should the email subject be?' };
      }
      if (draft.step === 'subject') {
        draft.subject = normalisedMessage;
        draft.step = 'body';
        await this.saveSession(waId, intakeSession);
        return { text: 'What should the email say? Send the complete message.' };
      }
      if (draft.step === 'body') {
        try {
          const isReply = draft.mode === 'reply';
          const prepared = await this.universalExecution.service.prepare({
            userId: waId,
            provider: 'google-workspace',
            domain: 'email',
            action: isReply ? 'gmail.reply' : 'gmail.send',
            accountId: draft.accountEmail,
            input: {
              email: draft.accountEmail,
              message: isReply
                ? { to: draft.to, subject: draft.subject, text: normalisedMessage,
                    threadId: draft.threadId, inReplyTo: draft.rfc822MessageId, references: draft.references }
                : { to: draft.to, subject: draft.subject, text: normalisedMessage }
            }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id, previewVersion: prepared.previewVersion,
            service: 'Gmail', action: isReply ? 'send reply' : 'send email'
          };
          delete intakeSession.universalEmailDraft;
          await this.saveSession(waId, intakeSession);
          return {
            text: (isReply ? '↩️ *Reply preview — not sent*' : '✉️ *Email preview — not sent*') +
              '\n\nFrom: ' + draft.accountEmail + '\nTo: ' + draft.to + '\nSubject: ' + draft.subject +
              '\n\n' + normalisedMessage + '\n\nReply *YES* to send this exact ' + (isReply ? 'reply' : 'email') + ', or *NO* to cancel.'
          };
        } catch (error) {
          return { text: 'I could not prepare that email. Please check the recipient address and try again. Nothing was sent.' };
        }
      }
    }

    if (/^(send|write|compose) (an? )?email[.! ]*$/i.test(normalisedMessage) ||
        /^send an email to\s+/i.test(normalisedMessage)) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth || !this.universalExecution?.service) {
        return { text: 'Google email is not configured yet. Connect your Google account first; no email has been sent.' };
      }
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) {
        return { text: 'First connect your Gmail account. Send *CONNECT GOOGLE*, complete Google sign-in, then ask me to send the email.' };
      }
      const inlineRecipient = normalisedMessage.match(/^send an email to\s+([^ ]+@[^ ]+)[.! ]*$/i)?.[1] || null;
      intakeSession.universalEmailDraft = {
        step: inlineRecipient ? 'subject' : 'to',
        to: inlineRecipient,
        accountEmail: accounts[0].email
      };
      await this.saveSession(waId, intakeSession);
      return { text: inlineRecipient
        ? `I will send from ${accounts[0].email}. What should the subject be?`
        : `I will send from ${accounts[0].email}. Who should receive the email? Please give me their email address.` };
    }

    // Shared Google Workspace action flow: Calendar and Docs use the same
    // prepare -> preview -> explicit approval -> provider verification lifecycle.
    if (intakeSession.workspaceDraft && verifiedSelectionOwner === 'google-workspace-draft') {
      const draft = intakeSession.workspaceDraft;
      if (/^(CANCEL|STOP|NO)$/i.test(normalisedMessage)) {
        delete intakeSession.workspaceDraft;
        await this.saveSession(waId, intakeSession);
        return { text: 'Cancelled. Nothing was created.' };
      }
      if (draft.kind === 'calendar' && draft.step === 'title') {
        draft.title = normalisedMessage;
        draft.step = 'start';
        await this.saveSession(waId, intakeSession);
        return { text: 'When does it start? Give the date and time with timezone, for example 2026-12-15T09:00:00+02:00.' };
      }
      if (draft.kind === 'calendar' && draft.step === 'start') {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(normalisedMessage) || Number.isNaN(Date.parse(normalisedMessage))) {
          return { text: 'Please send a full date and time with timezone, e.g. 2026-12-15T09:00:00+02:00. I need an exact time to avoid booking the wrong slot.' };
        }
        draft.start = normalisedMessage;
        draft.step = 'end';
        await this.saveSession(waId, intakeSession);
        return { text: 'When does it end? Use the same date/time format.' };
      }
      if (draft.kind === 'calendar' && draft.step === 'end') {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/.test(normalisedMessage) || Number.isNaN(Date.parse(normalisedMessage)) || Date.parse(normalisedMessage) <= Date.parse(draft.start)) {
          return { text: 'Please give an end time later than the start, including timezone, e.g. 2026-12-15T10:00:00+02:00.' };
        }
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'calendar', action: 'calendar.create',
            accountId: draft.accountEmail,
            input: { email: draft.accountEmail, event: {
              summary: draft.title,
              start: { dateTime: draft.start },
              end: { dateTime: normalisedMessage }
            }}
          });
          intakeSession.pendingUniversalExecution = { id: prepared.id, previewVersion: prepared.previewVersion, service: 'Google Calendar', action: 'create event' };
          delete intakeSession.workspaceDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `📅 *Calendar preview — not created*\\n\\nTitle: ${draft.title}\\nStart: ${draft.start}\\nEnd: ${normalisedMessage}\\nAccount: ${draft.accountEmail}\\n\\nReply *YES* to create this exact event, or *NO* to cancel.` };
        } catch (error) {
          return { text: 'I could not prepare the calendar event. Nothing was created. Please check your connected Google account and try again.' };
        }
      }
      if (draft.kind === 'docs' && draft.step === 'title') {
        draft.title = normalisedMessage;
        draft.step = 'content';
        await this.saveSession(waId, intakeSession);
        return { text: 'Send the document content. I will prepare it and show you a preview before creating it.' };
      }
      if (draft.kind === 'docs' && draft.step === 'content') {
        try {
          const prepared = await this.universalExecution.service.prepare({
            userId: waId, provider: 'google-workspace', domain: 'documents', action: 'docs.create',
            accountId: draft.accountEmail,
            input: { email: draft.accountEmail, title: draft.title, text: normalisedMessage }
          });
          intakeSession.pendingUniversalExecution = { id: prepared.id, previewVersion: prepared.previewVersion, service: 'Google Docs', action: 'create document' };
          delete intakeSession.workspaceDraft;
          await this.saveSession(waId, intakeSession);
          return { text: `📄 *Document preview — not created*\\n\\nTitle: ${draft.title}\\nAccount: ${draft.accountEmail}\\nCharacters: ${normalisedMessage.length}\\n\\n${normalisedMessage.slice(0,1800)}${normalisedMessage.length > 1800 ? '…' : ''}\\n\\nReply *YES* to create this exact document, or *NO* to cancel.` };
        } catch (error) {
          return { text: 'I could not prepare that document. Nothing was created.' };
        }
      }
    }

    if ((googleCalendarTask && googleCalendarTask.entities?.operation === 'CREATE') ||
        (googleDocsCreateTask && !String(googleDocsCreateTask.entities?.title || '').trim())) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Workspace is not configured yet. Connect your Google account first. Nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to create the event or document.' };
      const isDocs = !!googleDocsCreateTask;
      const initialTitle = String((isDocs ? googleDocsCreateTask : googleCalendarTask)?.entities?.title || '').trim();
      intakeSession.workspaceDraft = {
        kind: isDocs ? 'docs' : 'calendar',
        step: initialTitle ? (isDocs ? 'content' : 'start') : 'title',
        accountEmail: accounts[0].email,
        title: initialTitle
      };
      await this.saveSession(waId, intakeSession);
      return { text: initialTitle
        ? (isDocs
          ? 'Send the document content. I will prepare it and show you a preview before creating it.'
          : 'When does it start? Give the date and time with timezone, for example 2026-12-15T09:00:00+02:00.')
        : (isDocs ? 'What should the document be called?' : 'What is the event or appointment title?') };
    }

    const documentReply = String(text || '').trim().toUpperCase();
    const documentProfile = await this.onboardingEngine.getUserProfile(waId) || {};
    const savedDocuments = Array.isArray(documentProfile.pendingDocuments) ? documentProfile.pendingDocuments : [];
    // The profile is the durable source of truth. Recover an interrupted document
    // classification after a WhatsApp session expires or is recreated.
    if (!intakeSession.pendingDocumentIntake && intakeSession.onboardingStep === 'ONBOARDING_COMPLETED' &&
        !buttonPayload && verifiedSelectionOwner === 'document-intake-classification' &&
        /^(CV|RESUME|QUALIFICATION|CERTIFICATE|REFERENCE|OTHER|CONFIRM CV DETAILS|CONFIRM PROFILE|YES, ADD DETAILS|CV ONLY|KEEP CV ONLY|DO NOT ADD DETAILS)$/i.test(documentReply)) {
      const resumable = [...savedDocuments].reverse().find((doc) =>
        doc.objectKey && !doc.classification && !doc.classificationConfirmed
      );
      if (resumable) intakeSession.pendingDocumentIntake = {
        objectKey: resumable.objectKey, fileName: resumable.fileName, contentType: resumable.contentType
      };
    }
    if (intakeSession.pendingDocumentIntake && intakeSession.onboardingStep === 'ONBOARDING_COMPLETED' && !buttonPayload &&
        verifiedSelectionOwner === 'document-intake-classification') {
      const classification = documentReply;
      const profile = documentProfile;
      const pendingDocuments = savedDocuments;
      const document = pendingDocuments.find((doc) => doc.objectKey === intakeSession.pendingDocumentIntake.objectKey);
      if (intakeSession.pendingCvProfileDraft && /^(CONFIRM CV DETAILS|CONFIRM PROFILE|YES, ADD DETAILS)$/i.test(classification)) {
        const extracted = intakeSession.pendingCvProfileDraft.fields || {};
        const jobProfile = {
          ...(profile.jobProfile || {}),
          ...(extracted.email ? { email: extracted.email } : {}),
          ...(extracted.experience || extracted.skills ? { experienceAndSkills: [extracted.experience, extracted.skills && 'Skills: ' + extracted.skills].filter(Boolean).join('\n') } : {}),
          ...(extracted.education ? { highestEducation: extracted.education } : {}),
          ...(extracted.summary ? { story: extracted.summary } : {}),
          resumeObjectKey: intakeSession.pendingDocumentIntake.objectKey,
          resumeFileName: intakeSession.pendingDocumentIntake.fileName,
          resumeContentType: intakeSession.pendingDocumentIntake.contentType,
          resumeUploadedAt: Date.now(),
          cvExtractionConfirmedAt: Date.now()
        };
        const linked = await this.employmentJourney.upsertCandidate({ phone: waId, name: profile.name, profile: jobProfile });
        if (!linked?.success) return { text: 'Your CV remains safely stored. I could not update your career profile yet; nothing was shared. Please try again.' };
        await this.onboardingEngine.saveUserProfile(waId, { jobProfile, pendingDocuments });
        delete intakeSession.pendingCvProfileDraft;
        delete intakeSession.pendingDocumentIntake;
        await this.saveSession(waId, intakeSession);
        return { text: '✅ I have added the CV details you confirmed to your private career profile and attached the original document. No employer has received it. Say *MY CAREER PROFILE* to review your profile.' };
      }
      if (intakeSession.pendingCvProfileDraft && /^(CV ONLY|KEEP CV ONLY|DO NOT ADD DETAILS)$/i.test(classification)) {
        const jobProfile = { ...(profile.jobProfile || {}), resumeObjectKey: intakeSession.pendingDocumentIntake.objectKey,
          resumeFileName: intakeSession.pendingDocumentIntake.fileName, resumeContentType: intakeSession.pendingDocumentIntake.contentType, resumeUploadedAt: Date.now() };
        const linked = await this.employmentJourney.upsertCandidate({ phone: waId, name: profile.name, profile: jobProfile });
        if (!linked?.success) return { text: 'Your CV is safely stored, but I could not attach it to your career profile yet. Nothing was shared.' };
        await this.onboardingEngine.saveUserProfile(waId, { jobProfile, pendingDocuments });
        delete intakeSession.pendingCvProfileDraft;
        delete intakeSession.pendingDocumentIntake;
        await this.saveSession(waId, intakeSession);
        return { text: 'Your original CV is attached privately without importing any details. No employer has received it.' };
      }
      const labels = { CV: 'CV', RESUME: 'CV', QUALIFICATION: 'QUALIFICATION', CERTIFICATE: 'QUALIFICATION', REFERENCE: 'REFERENCE', OTHER: 'OTHER' };
      const kind = labels[classification];
      if (!kind) return { text: intakeSession.pendingCvProfileDraft
        ? 'Please reply *CONFIRM CV DETAILS* to add the extracted information to your profile, or *CV ONLY* to attach the original document without importing details.'
        : 'Please identify the document: reply *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.' };
      const index = pendingDocuments.findIndex((doc) => doc.objectKey === intakeSession.pendingDocumentIntake.objectKey);
      if (index >= 0) pendingDocuments[index] = { ...pendingDocuments[index], classification: kind, classificationConfirmed: true, classifiedAt: Date.now() };
      if (kind === 'CV') {
        const draft = extractCandidateProfileDraft(document?.extractedText || '');
        if (Object.keys(draft.fields).length) {
          intakeSession.pendingCvProfileDraft = draft;
          await this.onboardingEngine.saveUserProfile(waId, { pendingDocuments });
          await this.saveSession(waId, intakeSession);
          const fields = draft.fields;
          const preview = [
            fields.email ? 'Email: ' + fields.email : null, fields.phone ? 'Phone: ' + fields.phone : null,
            fields.summary ? 'Summary: ' + fields.summary.slice(0, 180) : null,
            fields.experience ? 'Experience section: found' : null, fields.education ? 'Education section: found' : null,
            fields.skills ? 'Skills section: found' : null, fields.certifications ? 'Certifications section: found' : null,
            fields.languages ? 'Languages section: found' : null
          ].filter(Boolean);
          return { text: '📄 *I read your CV and prepared a profile draft.*\n\n' + preview.join('\n') +
            (draft.warnings.length ? '\n\nNot detected: ' + draft.warnings.join(' ') : '') +
            '\n\nPlease check the original CV. Reply *CONFIRM CV DETAILS* to add these extracted details to your private profile, or *CV ONLY* to attach the document without importing details. Nothing has been shared.' };
        }
        const jobProfile = { ...(profile.jobProfile || {}), resumeObjectKey: intakeSession.pendingDocumentIntake.objectKey,
          resumeFileName: intakeSession.pendingDocumentIntake.fileName, resumeContentType: intakeSession.pendingDocumentIntake.contentType, resumeUploadedAt: Date.now() };
        const linked = await this.employmentJourney.upsertCandidate({ phone: waId, name: profile.name, profile: jobProfile });
        if (!linked?.success) return { text: 'Your document is safely stored, but I could not link it to your job profile yet. Nothing was shared. Please try again shortly.' };
        await this.onboardingEngine.saveUserProfile(waId, { jobProfile, pendingDocuments });
        delete intakeSession.pendingDocumentIntake;
        await this.saveSession(waId, intakeSession);
        return { text: 'Your CV is attached privately. I could not reliably extract structured details, so I have not guessed or added any. No employer has received it.' };
      }
      await this.onboardingEngine.saveUserProfile(waId, { pendingDocuments });
      delete intakeSession.pendingDocumentIntake;
      await this.saveSession(waId, intakeSession);
      return { text: 'I have safely stored your ' + kind.toLowerCase() + ' document. It remains private and has not been sent anywhere.' };
    }


    const employerRegistrationSession = await this.getSession(waId);
    if (!buttonPayload && hasExactGateIntent('BUSINESS_REGISTRATION') &&
        /^(?:register as an employer|register my company|employer registration)$/i.test(text)) {
      employerRegistrationSession.employerRegistrationDraft = { step: 'companyName', data: {} };
      await this.saveSession(waId, employerRegistrationSession);
      return { text: '🏢 *Register your company with mrAI*\n\nI will collect your company details for review. Registration does not automatically verify your company or give access to jobseekers.\n\n*1/7 — What is your company’s registered name?*\n\nReply CANCEL at any time to stop.' };
    }
    if (buttonPayload === 'register_employer' || buttonPayload === 'connect_job_agent') {
      employerRegistrationSession.employerRegistrationDraft = { step: 'companyName', data: {} };
      await this.saveSession(waId, employerRegistrationSession);
      return { text: '🏢 *Register your company with mrAI*\n\nFirst, what is your company’s registered name? Registration is subject to verification. Reply CANCEL to stop.' };
    }
    if (employerRegistrationSession.employerRegistrationDraft && verifiedSelectionOwner === 'employer-registration') {
      const draft = employerRegistrationSession.employerRegistrationDraft;
      if (/^cancel$/i.test(text)) {
        delete employerRegistrationSession.employerRegistrationDraft;
        await this.saveSession(waId, employerRegistrationSession);
        return { text: 'Employer registration cancelled. No company details were submitted.' };
      }
      const steps = [
        { key: 'companyName', label: 'registered company name', prompt: '*1/7 — What is your company’s registered name?*', optional: false },
        { key: 'registrationNumber', label: 'CIPC registration number', prompt: '*2/7 — What is your CIPC registration number? Reply SKIP if unavailable.*', optional: true },
        { key: 'contactName', label: 'your full name', prompt: '*3/7 — What is your full name and position at the company?*', optional: false },
        { key: 'contactEmail', label: 'business email', prompt: '*4/7 — What is your business email address?*', optional: false },
        { key: 'contactPhone', label: 'business contact number', prompt: '*5/7 — What is your business contact number, including country code?*', optional: false },
        { key: 'websiteUrl', label: 'company website', prompt: '*6/7 — What is your company website? Reply SKIP if you do not have one.*', optional: true },
        { key: 'companyDescription', label: 'company description', prompt: '*7/7 — Briefly describe what your company does.*', optional: true }
      ];
      const index = steps.findIndex((step) => step.key === draft.step);
      const current = steps[index];
      if (!current) {
        delete employerRegistrationSession.employerRegistrationDraft;
        await this.saveSession(waId, employerRegistrationSession);
        return { text: 'Your employer registration session expired. Please send REGISTER AS AN EMPLOYER to start again.' };
      }
      const answer = text.trim();
      const skipped = current.optional && /^skip$/i.test(answer);
      let invalid = !answer || answer.length > (current.key === 'companyDescription' ? 1000 : 254);
      if (!skipped && current.key === 'contactEmail') invalid = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer);
      if (!skipped && current.key === 'contactPhone') invalid = !/^\+?[0-9 ()-]{8,20}$/.test(answer);
      if (!skipped && current.key === 'websiteUrl') {
        try { const website = new URL(answer); invalid = website.protocol !== 'https:' || Boolean(website.username || website.password); }
        catch { invalid = true; }
      }
      if (invalid) return { text: `Please provide a valid ${current.label}.${current.key === 'websiteUrl' ? ' Use a full HTTPS address, or reply SKIP.' : ''}\n\n${current.prompt}` };
      draft.data[current.key] = skipped ? '' : answer;
      const next = steps[index + 1];
      if (next) {
        draft.step = next.key;
        await this.saveSession(waId, employerRegistrationSession);
        return { text: next.prompt + '\n\nReply CANCEL to stop.' };
      }
      const request = new Request('https://mrai.internal/api/v25/employer/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(draft.data)
      });
      const submitted = await submitEmployerRegistration({ request, env: this.env });
      delete employerRegistrationSession.employerRegistrationDraft;
      await this.saveSession(waId, employerRegistrationSession);
      if (submitted.status === 202) {
        return { text: `✅ Your company registration has been received.\n\n*Reference:* ${submitted.body.requestId}\n*Status:* Pending review\n\nOur team must independently verify the company and your authority to represent it. Registration does not publish vacancies or provide access to jobseeker information. We will update you when the review is complete.` };
      }
      if (submitted.status === 409) return { text: 'A registration using this business email is already pending or approved. If you need help, contact the mrAI team.' };
      if (submitted.status === 429) return { text: 'A registration was recently submitted using this email. Please wait before trying again.' };
      return { text: 'I could not accept those details. Please check the company name, business email, phone number and use an HTTPS website address, then send REGISTER AS AN EMPLOYER to try again.' };
    }

    if (!buttonPayload && session.pendingCvDeletion &&
        verifiedSelectionOwner === 'cv-deletion-approval') {
      const decision = String(gateActiveJourneyResponse.answer_value || '').trim().toUpperCase();
      if (decision === 'CANCEL') {
        delete session.pendingCvDeletion;
        await this.saveSession(waId, session);
        return { text: 'CV deletion cancelled. Your saved CV remains unchanged.' };
      }
      if (decision !== 'DELETE CV') {
        return { text: 'Please reply DELETE CV to remove the exact saved file shown, or CANCEL to keep it. Nothing has been deleted.' };
      }
      const saved = await this.onboardingEngine.getUserProfile(waId);
      const jobProfile = saved?.jobProfile || {};
      if (!saved || jobProfile.resumeObjectKey !== session.pendingCvDeletion.objectKey) {
        delete session.pendingCvDeletion;
        await this.saveSession(waId, session);
        return { text: 'Your saved CV changed after the preview, so I cancelled this deletion. No file was deleted. Please request a fresh review if you still want to remove it.' };
      }
      const key = jobProfile.resumeObjectKey;
      const resumeStores = [this.env?.RESUMES_KV, this.env?.USERS_KV].filter((store) => store?.get && store?.delete);
      if (!resumeStores.length) return { text: 'Private CV storage is temporarily unavailable. Your saved CV has not been changed.' };
      try {
        let foundStoredResume = false;
        for (const store of resumeStores) {
          const storedResume = await store.get(key);
          if (storedResume !== null && storedResume !== undefined) {
            await store.delete(key);
            foundStoredResume = true;
          }
        }
        if (!foundStoredResume) {
          return { text: 'I could not find the exact saved CV file in private storage. Your profile record has not been changed; please contact support before retrying.' };
        }
        const nextJobProfile = { ...jobProfile };
        delete nextJobProfile.resumeObjectKey;
        delete nextJobProfile.resumeFileName;
        delete nextJobProfile.resumeContentType;
        delete nextJobProfile.resumeUploadedAt;
        await this.employmentJourney.upsertCandidate({ phone: waId, name: saved.name, profile: nextJobProfile });
        await this.onboardingEngine.saveUserProfile(waId, { jobProfile: nextJobProfile });
        delete session.pendingCvDeletion;
        await this.saveSession(waId, session);
        return { text: '🗑️ Your saved CV has been deleted from private storage. No employer was contacted.' };
      } catch {
        return { text: 'I could not delete your CV right now. It remains saved privately; please try again.' };
      }
    }

    if (!buttonPayload && hasExactGateIntent('CV_REQUEST') &&
        /^(?:delete|remove|forget)\s+(?:my\s+)?(?:cv|resume)[.! ]*$/i.test(text)) {
      const saved = await this.onboardingEngine.getUserProfile(waId);
      const key = saved?.jobProfile?.resumeObjectKey;
      if (!key) return { text: 'There is no saved CV on your job profile.' };
      session.pendingCvDeletion = {
        objectKey: key,
        fileName: String(saved.jobProfile.resumeFileName || 'saved CV'),
        requestedAt: Date.now()
      };
      await this.saveSession(waId, session);
      return {
        text: '⚠️ *Review CV deletion*\n\nI found your saved CV: *' + session.pendingCvDeletion.fileName +
          '*. It will be permanently removed from private storage. No employer will be contacted.\n\nReply *DELETE CV* to delete this exact file, or *CANCEL* to keep it. Nothing has been deleted yet.'
      };
    }

    // Submission approval, official portal hand-off and reference capture.
    // Submit/cancel/status controls are accepted only for the exact pending pack
    // selected by the universal AI gate, never by a generic command match.
    if (this.db && verifiedSelectionOwner === 'submission-approval' &&
        /^(?:\s*(?:submit|cancel|status)\s*[.!]?\s*|\s*(?:i\s+)?submitted\s*:\s*.+)$/i.test(text)) {
      const pendingSession = await this.getSession(waId);
      const pending = pendingSession.pendingAgentExecution;
      if (pending && /^\s*status\s*[.!]?\s*$/i.test(text)) {
        const status = await this.executionEngine.get(pending.executionId, waId);
        if (status.success) {
          const execution = status.execution;
          const reference = execution.user_reported_reference || execution.provider_reference || 'not yet supplied';
          const verified = execution.status === 'COMPLETED' ? 'authority/provider confirmed' : 'not independently verified';
          await this.saveSession(waId, pendingSession);
          return { text: `Your ${execution.destination} journey is *${execution.status}*. Reference: *${reference}*. Verification: *${verified}*.`, execution };
        }
        return { text: 'I could not retrieve that execution record. Please try again.' };
      }
      if (pending && /^\s*cancel\s*[.!]?\s*$/i.test(text)) {
        delete pendingSession.pendingAgentExecution;
        await this.saveSession(waId, pendingSession);
        return { text: 'Submission approval cancelled. Your prepared pack remains saved. Nothing was sent or lodged.' };
      }
      if (pending && /^\s*submit\s*[.!]?\s*$/i.test(text)) {
        const result = await this.executionEngine.executeApproved(pending.executionId, {
          approved: true, actorId: waId, payloadHash: pending.payloadHash,
          approvedAt: new Date().toISOString()
        });
        if (result.status === 'COMPLETED') {
          delete pendingSession.pendingAgentExecution;
          await this.saveSession(waId, pendingSession);
          return { text: `✅ Provider confirmed submission. Reference: *${result.providerReference}*. I will track this reference.`, execution: result };
        }
        if (result.status === 'PROVIDER_NOT_CONNECTED') {
          const channel = getSubmissionChannel(pending.destinationId);
          const portalUrl = channel?.portalUrls?.[0];
          if (portalUrl) {
            const handoff = await this.executionEngine.beginPortalHandoff(pending.executionId, waId, portalUrl);
            if (handoff.success) {
              pendingSession.pendingAgentExecution.status = 'AWAITING_USER_PORTAL';
              pendingSession.pendingAgentExecution.portalUrl = portalUrl;
              await this.saveSession(waId, pendingSession);
              return {
                text: `Your submission pack is ready and approved. No verified submission connection yet. Nothing has been submitted or lodged. I cannot log into the authority's account for you. Open the official portal below, sign in directly with the authority, complete the submission and return here with *SUBMITTED: your reference number*. Do not send mrAI your password, PIN or OTP.\n\n*Official ${channel.provider} portal:* ${portalUrl}\n\n${channel.note || ''}\n\nI will record your reference as user-reported first; it becomes confirmed only when the authority's receipt or status is verified.`,
                execution: { ...result, handoff }
              };
            }
          }
          await this.saveSession(waId, pendingSession);
          return { text: 'I have your instruction, but no verified provider submission connection is available. Nothing has been submitted or lodged.', execution: result };
        }
        await this.saveSession(waId, pendingSession);
        return { text: `I could not complete the submission: ${result.status}. Nothing has been confirmed as submitted.`, execution: result };
      }
      const reportMatch = text.match(/^\s*(?:i\s+)?submitted\s*:\s*(.+)$/i);
      if (pending && pending.status === 'AWAITING_USER_PORTAL' && reportMatch) {
        const report = await this.executionEngine.recordUserReportedSubmission(
          pending.executionId, waId, reportMatch[1]
        );
        if (report.success) {
          pending.status = 'USER_REPORTED_SUBMISSION';
          pending.userReportedReference = report.providerReference;
          await this.saveSession(waId, pendingSession);
          return {
            text: `I've recorded reference *${report.providerReference}* against your ${pending.destinationId} journey. It is currently *user-reported, not authority-verified*. Send the official acknowledgement/receipt through the supported document channel when available, or check the authority portal for an updated status. I will not mark it lodged as confirmed until evidence verifies it.`,
            execution: report
          };
        }
        await this.saveSession(waId, pendingSession);
        return { text: `I couldn't record that reference: ${report.status}. Please check the reference and try again.`, execution: report };
      }
    }

    // 0. Anti-Abuse Check
    const abuseCheck = await this.antiAbuse.screenInboundMessage(waId, text);
    if (abuseCheck.isBlocked) {
      return { text: abuseCheck.message };
    }

    let session = await this.getSession(waId);
    let restoredLeverQuestions = false;
    if (!session.pendingLeverQuestions?.applicationId) {
      const durablePending = await this.employmentJourney.getPendingLeverQuestions(waId);
      if (durablePending.success && durablePending.pending) {
        session.pendingLeverQuestions = durablePending.pending;
        restoredLeverQuestions = true;
        await this.saveSession(waId, session);
      }
    }

    // A separately classified request must never be written into a durable
    // employer screening answer, even when the pending question was restored
    // from D1 after its short-lived WhatsApp session disappeared.
    const cachedFrontDoorIntent = this._lastAiInterpretation?.text === text && this._lastAiInterpretation.result?.ok
      ? this._lastAiInterpretation.result.interpretation
      : null;
    const pendingQuestionHasSeparateTask = (cachedFrontDoorIntent?.tasks || []).some(task =>
      !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent) && Number(task.confidence) >= 0.6
    );
    // Collect only actual required fields after approval of this exact vacancy.
    if (!buttonPayload && session.pendingLeverQuestions?.applicationId && !pendingQuestionHasSeparateTask &&
        verifiedSelectionOwner === 'employer-screening-questions') {
      const pending = session.pendingLeverQuestions;
      const reply = String(text || '').trim();
      if (restoredLeverQuestions && /^(?:hi|hello|hey|menu|help|resume application|continue application)[!. ]*$/i.test(reply)) {
        const current = pending.questions?.[pending.index || 0];
        const choices = current?.options?.length ? '\\nOptions: ' + current.options.join(' | ') : '';
        return { text: current
          ? `You have an unfinished application for *${pending.title}* at *${pending.companyName}*. Your previous answers are safe. Reply *RESUME APPLICATION* to continue.\\n\\nCurrent question: *${current.label}*${choices}`
          : 'Your saved application questions are being restored. Please reply RESUME APPLICATION.' };
      }
      if (/^(?:cancel|stop)[.! ]*$/i.test(reply)) {
        delete session.pendingLeverQuestions;
        await this.saveSession(waId, session);
        return { text: 'I paused the employer questions. Your answers and place in the form are saved. Reply RESUME APPLICATION whenever you want to continue. Nothing has been submitted.' };
      }
      if (!reply || reply.length > 1000) return { text: 'Please send one answer of up to 1,000 characters, or reply CANCEL to pause.' };
      const question = pending.questions?.[pending.index || 0];
      if (!question) {
        delete session.pendingLeverQuestions;
        await this.saveSession(waId, session);
        return { text: 'The employer question session expired. Nothing was submitted; please approve the vacancy again to restart.' };
      }
      if (/\b(?:password|passcode|otp|one[- ]time|bank account|account number|identity number|national id|passport number|race|ethnicity|religion|sexual orientation|disability|date of birth|gender|marital status|veteran status|national origin|sex)\b/i.test(question.label || '')) {
        delete session.pendingLeverQuestions;
        await this.employmentJourney.clearPendingLeverQuestions(waId, pending.applicationId);
        await this.saveSession(waId, session);
        return { text: `For your privacy, please complete this sensitive field directly on the employer’s secure application page. ${pending.applicationUrl ? 'Open: ' + pending.applicationUrl + '. ' : ''}I have not submitted anything.` };
      }
      const savedAnswer = await this.employmentJourney.saveCandidateApplicationAnswer(waId, question, reply);
      if (!savedAnswer.success) return { text: 'I could not safely save that answer. Please try again, or reply CANCEL to pause.' };
      pending.index = (pending.index || 0) + 1;
      const durableProgress = await this.employmentJourney.savePendingLeverQuestions(waId, pending);
      if (!durableProgress.success) return { text: 'Your answer was saved, but I could not safely save your place in the employer form. I have paused submission; please try again shortly.' };
      if (pending.index < pending.questions.length) {
        const next = pending.questions[pending.index];
        const choices = next.options?.length ? '\nOptions: ' + next.options.map((item, i) => `${i + 1}. ${item}`).join(' | ') : '';
        await this.saveSession(waId, session);
        return { text: `*Employer application question ${pending.index + 1} of ${pending.questions.length}*\n\n${next.label}${choices}\n\nReply with your answer. Reply CANCEL to pause.` };
      }
      delete session.pendingLeverQuestions;
      await this.saveSession(waId, session);
      const dispatch = await this.employmentJourney.dispatchQueuedWork({ limit: 1, applicationId: pending.applicationId });
      if (dispatch?.applicationsSubmitted > 0) {
        await this.employmentJourney.clearPendingLeverQuestions(waId, pending.applicationId);
        const journey = await this.employmentJourney.getCandidateJourney(waId);
        const submitted = (journey.applications || []).find((item) => item.application_ref === pending.applicationRef);
        return { text: `✅ *Application submitted.*\n\n${pending.title} at ${pending.companyName} was accepted by the recruitment system. Reference: *${submitted?.provider_reference || pending.applicationRef}*.\n\nI will track its status. This confirms receipt by the recruitment system, not a job offer.` };
      }
      if (dispatch?.submissionUncertain > 0) return { text: '⚠️ The recruitment system response was inconclusive. I stopped automatic retries to prevent a duplicate application. Please check with the employer before trying again.' };
      if (dispatch?.missingQuestions?.length) {
        session.pendingLeverQuestions = { ...pending, questions: dispatch.missingQuestions, index: 0 };
        await this.employmentJourney.savePendingLeverQuestions(waId, session.pendingLeverQuestions);
        await this.saveSession(waId, session);
        const first = dispatch.missingQuestions[0];
        const choices = first.options?.length ? '\nOptions: ' + first.options.map((item, i) => `${i + 1}. ${item}`).join(' | ') : '';
        return { text: `The employer has another required field: *${first.label}*.${choices}\n\nReply with your answer. Nothing has been submitted yet. Reply CANCEL to pause.` };
      }
      return { text: 'Your answers were saved, but the recruitment system did not confirm submission. Nothing is marked as submitted.' };
    }


    // New destination selection is created by the universal intent/orchestration
    // gate. This handler only consumes an already-authorised pending selection.
    if (session.pendingDestinationClarification && verifiedSelectionOwner === 'destination-clarification') {
      const pending = session.pendingDestinationClarification;
      const plan = session.pendingOrchestration;
      const task = plan?.tasks?.find((item) => item.id === pending.taskId);
      const answer = String(text || '').trim().toLowerCase();
      if (/^(?:cancel|stop|nevermind|never mind)[.! ]*$/i.test(answer)) {
        delete session.pendingDestinationClarification;
        await this.saveSession(waId, session);
        return { text: 'Destination clarification cancelled. Your task is still saved and has not started.' };
      }
      const choice = pending.candidates?.find((candidate, index) =>
        answer === String(index + 1) ||
        answer === candidate.label.toLowerCase() ||
        answer.includes(candidate.label.toLowerCase())
      );
      if (!choice) {
        const options = (pending.candidates || []).map((candidate, index) => `${index + 1}. ${candidate.label}`).join('\n');
        return { text: `I need you to choose the correct destination before I start this task:\n\n${options}\n\nReply with the number or exact service name. Send *cancel* to leave the task unchanged.` };
      }
      if (!task) {
        delete session.pendingDestinationClarification;
        await this.saveSession(waId, session);
        return { text: 'That task is no longer on your list. Send *my tasks* to review it.' };
      }
      const guide = getHeavyweightGuide(choice.id);
      const hasRuleBook = Boolean(RULEBOOK_FLOWS[choice.id]);
      task.destinationId = choice.id;
      task.destination = choice.label;
      task.destinationOptions = [];
      task.route = guide?.steps?.length
        ? { handler: 'HEAVYWEIGHT_GUIDE', dispatch: 'HEAVYWEIGHT_GUIDE', destinationId: choice.id, capability: 'guided-preparation-only', availability: 'PREPARATION_ONLY' }
        : hasRuleBook
          ? { handler: 'RULEBOOK_FLOW', dispatch: `${choice.id}_FLOW`, ruleBookId: choice.id, destinationId: choice.id, capability: 'guided-preparation-rulebook', availability: 'CONNECTED' }
          : { handler: 'GUIDED_PREPARATION', dispatch: 'GUIDED_PREPARATION', destinationId: choice.id, capability: 'guided-preparation-only', availability: 'PREPARATION_ONLY' };
      task.capability = task.route.capability;
      task.providerStatus = task.route.availability === 'CONNECTED' ? 'RULEBOOK_EXECUTABLE_EXTERNAL_ACTION_NOT_CONFIRMED' : 'GUIDED_PREPARATION_ONLY';
      delete session.pendingDestinationClarification;
      await this.saveSession(waId, session);
      return { text: `Thanks. I've assigned *Task ${task.id}* to *${choice.label}*. Nothing has been started. Reply *${task.id}* when you're ready.` };
    }
    // A selected orchestration task carries a one-shot dispatch instruction.
    // Consume it immediately so it cannot leak into later replies or sessions.
    const orchestrationDispatch = session.orchestrationDispatch || null;
    if (orchestrationDispatch) {
      delete session.orchestrationDispatch;
      await this.saveSession(waId, session);
    }
    if (orchestrationDispatch?.dispatch === 'TRAVEL_UNAVAILABLE') {
      return { text: FLIGHTS_NOT_LIVE_TEXT, type: 'FLIGHTS_NOT_LIVE' };
    }
    if (orchestrationDispatch?.dispatch === 'TRADES_PROVIDER_SEARCH_UNAVAILABLE') {
      return {
        type: 'TRADES_PROVIDER_SEARCH_UNAVAILABLE',
        text: '🔧 I understand you want to hire a plumber or tradesperson — not prepare a quote. I do not currently have a connected, verified tradesperson directory to search, so I cannot give you names or claim I found someone. The quote-preparation flow is not being started. Nothing has been booked or sent.'
      };
    }
    if (orchestrationDispatch?.dispatch === 'HEAVYWEIGHT_GUIDE') {
      session.activeOrchestrationTaskId = orchestrationDispatch.taskId;
      const authorisedDestination = orchestrationDispatch.destinationId ? getDestination(orchestrationDispatch.destinationId) : null;
      const guided = authorisedDestination
        ? this.processHeavyweightRuleBookRequest(waId, authorisedDestination.label, session, null, orchestrationDispatch)
        : null;
      if (guided?.text) {
        await this.saveSession(waId, session);
        return { ...guided, text: `🎼 *Task ${orchestrationDispatch.taskId}: ${orchestrationDispatch.summary || 'Guided destination'}*\n\n${guided.text}` };
      }
      delete session.activeOrchestrationTaskId;
    }
    if (orchestrationDispatch?.dispatch === 'GUIDED_PREPARATION') {
      const destination = INTENT_DESTINATIONS[orchestrationDispatch.intent] || 'Guided mrAI service';
      return {
        type: 'GUIDED_PREPARATION',
        text: `🧭 *Task ${orchestrationDispatch.taskId}: ${destination}*\n\nI can guide you through this, gather the facts and documents, and prepare a checklist or draft using only information you provide.\n\nThe dedicated Rule Book or external provider connection is not registered yet, so I cannot submit, cancel, pay, book, lodge or confirm an outcome. Nothing has been actioned.\n\nTell me what outcome you need and share the relevant details. I’ll prepare the next safe step.`
      };
    }

    // Restaurant owners can onboard and maintain their own menu entirely in WhatsApp.
    const menuService = new RestaurantMenuService(this.db);
    const menuText = String(text || '').trim();

    // A pending restaurant-area question may only consume a reply when the
    // current message has not independently classified as another service request.
    // Reuse the worker's single front-door interpretation; do not run a second model.
    if (!buttonPayload && session.pendingPublicRestaurantBrand) {
      const currentAi = this._lastAiInterpretation?.text === String(text)
        ? this._lastAiInterpretation.result
        : null;
      const currentTasks = currentAi?.ok
        ? buildOrchestrationTasks(currentAi.interpretation)
        : [];
      const unrelatedTask = currentTasks.some(task =>
        task.intent !== 'FOOD_GROCERY_ORDER'
      );
      if (unrelatedTask) {
        delete session.pendingPublicRestaurantBrand;
        await this.saveSession(waId, session);
      }
    }

    // Public restaurant click-and-collect is executable only after a grounded
    // FOOD_GROCERY_ORDER classification from the universal intent gate.
    const frontDoorInterpretation = this._lastAiInterpretation?.text === String(text)
      ? this._lastAiInterpretation.result?.interpretation : null;
    const groundedIntents = Array.isArray(frontDoorInterpretation?.tasks)
      ? frontDoorInterpretation.tasks.filter(task => Number(task.confidence || 0) >= 0.6 &&
          typeof task.evidence === 'string' && task.evidence.trim())
      : [];
    const frontDoorTasks = buildOrchestrationTasks(frontDoorInterpretation);
    const singleFrontDoorTask = frontDoorTasks.length === 1 ? frontDoorTasks[0] : null;
    const blockedRecoveryResponse = frontDoorInterpretation?.active_journey_response;
    if (!buttonPayload && blockedRecoveryResponse?.is_answer === true &&
        String(blockedRecoveryResponse.evidence || '').trim() === menuText &&
        blockedRecoveryResponse?.journey_type === 'blocked-operation-expiry-confirmation') {
      const expired = (Array.isArray(session.blockedOperations) ? session.blockedOperations : [])
        .filter(operation =>
          (operation?.status === 'BLOCKED' ||
            (operation?.status === 'CLAIMED' && Number(operation.leaseUntil || 0) <= Date.now())) &&
          Number(operation.expiresAt || 0) <= Date.now());
      const normalizedMessage = String(menuText || '').toLowerCase()
        .replace(/[^a-z0-9 ]/g, ' ').replace(/\\s+/g, ' ').trim();
      const expiredMatches = expired.filter(operation => {
        const identifiers = [operation.brandName, operation.label, operation.area, operation.branchName]
          .filter(Boolean).map(value => String(value).toLowerCase()
            .replace(/[^a-z0-9 ]/g, ' ').replace(/\\s+/g, ' ').trim())
          .filter(value => value.length >= 3);
        return identifiers.some(identifier => normalizedMessage.includes(identifier));
      });
      const selectedExpired = expired.length === 1 ? expired[0]
        : expiredMatches.length === 1 ? expiredMatches[0] : null;
      const answer = String(blockedRecoveryResponse.answer_value || '').trim().toLowerCase();
      if (expired.length > 1 && !selectedExpired) {
        return { text: 'You have more than one expired saved request. Which service or business do you want me to retry? ' +
          expired.map(operation => operation.label || operation.brandName || operation.kind).join('; ') };
      }
      if (selectedExpired && ['yes', 'confirm', 'continue', 'retry'].includes(answer)) {
        selectedExpired.expiresAt = Date.now() + 30 * 60 * 1000;
        selectedExpired.requiresConfirmation = false;
        await this.saveSession(waId, session);
        return await this.resumeBlockedOperation(waId, session, selectedExpired.id);
      }
      if (selectedExpired && ['no', 'cancel', 'stop'].includes(answer)) {
        selectedExpired.requiresConfirmation = true;
        await this.saveSession(waId, session);
        return { text: 'No retry started. I have kept the saved request and its details.' };
      }
    }
    if (!buttonPayload && blockedRecoveryResponse?.is_answer === true &&
        blockedRecoveryResponse?.journey_type === 'blocked-operation-recovery' &&
        String(blockedRecoveryResponse.evidence || '').trim() === menuText) {
      const retryable = (Array.isArray(session.blockedOperations) ? session.blockedOperations : [])
        .filter(operation => (operation?.status === 'BLOCKED' ||
          (operation?.status === 'CLAIMED' && Number(operation.leaseUntil || 0) <= Date.now())) &&
          Number(operation.expiresAt || 0) > Date.now());
      if (retryable.length === 1) return await this.resumeBlockedOperation(waId, session, retryable[0].id);
      if (retryable.length > 1) {
        const message = menuText.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
        const matches = retryable.filter(operation => {
          const brand = String(operation.brandName || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
          const label = String(operation.label || '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').trim();
          return (brand && message.includes(brand)) || (label && message.includes(label));
        });
        if (matches.length === 1) return await this.resumeBlockedOperation(waId, session, matches[0].id);
        return { text: 'I have more than one saved request. Which one should I retry? ' +
          retryable.map(operation => operation.label || operation.brandName || operation.kind).join('; ') };
      }
    }
    if (!buttonPayload && blockedRecoveryResponse?.is_answer === true &&
        blockedRecoveryResponse?.journey_type === 'multiple-blocked-operations') {
      return { text: 'You have more than one saved request. Please tell me which one you want to retry by naming the service or business.' };
    }

    // The saved clarification owns only a validated answer from its explicit
    // choice contract. Separate requests are left for the normal interruption
    // path, which parks this pending state instead of consuming it.
    const pendingBusinessChoice = session.pendingBusinessOperationClarification;
    const activeResponse = frontDoorInterpretation?.active_journey_response;
    const ownsBusinessChoice = pendingBusinessChoice &&
      activeResponse?.is_answer === true &&
      activeResponse?.journey_type === 'business-operation-clarification' &&
      activeResponse?.evidence &&
      String(activeResponse.evidence).trim() === String(text || '').trim();
    if (!buttonPayload && ownsBusinessChoice) {
      const choice = String(activeResponse.answer_value || '').toLowerCase();
      delete session.pendingBusinessOperationClarification;
      if (choice === 'cancel') {
        await this.saveSession(waId, session);
        return { text: 'Business document preparation cancelled. Nothing was created or sent.' };
      }
      if (choice === 'quote' || choice === 'trades_quote') {
        const tradesQuote = choice === 'trades_quote';
        session.orchestrationDispatch = {
          taskId: pendingBusinessChoice.taskId,
          intent: 'BUSINESS_HELP',
          evidence: pendingBusinessChoice.evidence,
          entities: { business_operation: tradesQuote ? 'CREATE_TRADES_QUOTE' : 'CREATE_QUOTE' },
          dispatch: tradesQuote ? 'TRADES_QUOTE_FLOW' : 'QUOTE_FLOW',
          destinationId: tradesQuote ? 'TRADES' : 'QUOTE'
        };
        await this.saveSession(waId, session);
        return await this.handleIncomingMessage(waId, text, null, null);
      }
      await this.saveSession(waId, session);
      if (choice === 'invoice') {
        return { text: 'Invoice preparation is not connected to this guided business flow yet. Your request has been cleared safely; nothing has been created or sent. Tell me what you need for the invoice and I can clarify the next available step.' };
      }
      if (choice === 'other') {
        return { text: 'No problem. What would you like to prepare or do for your business?' };
      }
      return { text: 'I could not validate that choice, so I have cleared the old question. What would you like help with?' };
    }

    if (!buttonPayload && !orchestrationDispatch && singleFrontDoorTask?.route?.dispatch === 'DESTINATION_CLARIFICATION' && !session.pendingOrchestration?.tasks?.some(item => ['PENDING','ACTIVE','PAUSED'].includes(item.status))) {
      const candidates = singleFrontDoorTask.route.candidates || [];
      session.pendingOrchestration = { version: 1, tasks: [singleFrontDoorTask], status: 'AWAITING_TASK_SELECTION', createdAt: Date.now() };
      session.pendingDestinationClarification = { taskId: singleFrontDoorTask.id, candidates };
      await this.saveSession(waId, session);
      const options = candidates.map((candidate, index) => `${index + 1}. ${candidate.label}`).join('\n');
      return { text: `I can help identify the right legal pathway, but first I need to know what kind of help you need:\n\n${options}\n\nReply with a number or service name. Nothing has started.` };
    }
    if (!buttonPayload && !orchestrationDispatch && singleFrontDoorTask?.intent === 'BUSINESS_HELP' &&
        !['QUOTE_FLOW', 'TRADES_QUOTE_FLOW'].includes(singleFrontDoorTask.route?.dispatch)) {
      session.pendingBusinessOperationClarification = {
        taskId: singleFrontDoorTask.id,
        evidence: singleFrontDoorTask.evidence,
        createdAt: Date.now()
      };
      await this.saveSession(waId, session);
      return { text: 'What would you like to prepare: a general quote, a trades quote, an invoice, or something else?' };
    }
    if (session.pendingBusinessOperationClarification &&
        ['QUOTE_FLOW', 'TRADES_QUOTE_FLOW'].includes(singleFrontDoorTask?.route?.dispatch) &&
        singleFrontDoorTask?.intent === 'BUSINESS_HELP' &&
        (singleFrontDoorTask.entities?.business_operation === 'CREATE_QUOTE' ||
         singleFrontDoorTask.entities?.business_operation === 'CREATE_TRADES_QUOTE')) {
      delete session.pendingBusinessOperationClarification;
      await this.saveSession(waId, session);
    }
    if (!buttonPayload && !orchestrationDispatch && singleFrontDoorTask?.route?.dispatch &&
        ['QUOTE_FLOW', 'TRADES_QUOTE_FLOW'].includes(singleFrontDoorTask.route.dispatch)) {
      session.orchestrationDispatch = {
        taskId: singleFrontDoorTask.id, intent: singleFrontDoorTask.intent,
        evidence: singleFrontDoorTask.evidence, entities: singleFrontDoorTask.entities || {},
        dispatch: singleFrontDoorTask.route.dispatch, destinationId: singleFrontDoorTask.route.destinationId || null
      };
      await this.saveSession(waId, session);
      return await this.handleIncomingMessage(waId, text, buttonPayload, locationObj);
    }
    if (!buttonPayload && session.pendingPublicBranchSelection &&
        verifiedSelectionOwner === 'public-restaurant-branch-selection') {
      const pending = session.pendingPublicBranchSelection;
      const unrelatedTask = frontDoorTasks.some(task =>
        !['FOOD_GROCERY_ORDER', 'RETAIL_SHOPPING'].includes(task.intent)
      );
      if (unrelatedTask) {
        delete session.pendingPublicBranchSelection;
        await this.saveSession(waId, session);
      } else {
        const choice = menuText.match(/^([1-5])$/);
        if (choice) {
          const candidate = pending.candidates?.[Number(choice[1]) - 1];
          const adapter = this.commerce.publicClickCollect.get(pending.brandId);
          const selectedUrl = candidate?.url;
          if (!adapter || !selectedUrl) return { text: 'That store-page choice is no longer available. Your saved request has been kept; please choose another listed result.' };
          const savedOperation = (session.blockedOperations || []).find(item => item.id === pending.operationId);
          if (savedOperation) {
            savedOperation.stage = 'CATALOG';
            savedOperation.channelUrl = selectedUrl;
            savedOperation.branchId = '';
            savedOperation.branchName = candidate.title || pending.area;
            savedOperation.status = 'BLOCKED';
            savedOperation.reason = null;
            savedOperation.candidates = pending.candidates;
            await this.saveSession(waId, session);
          }
          const items = await adapter.fetchCatalog({ channelUrl: selectedUrl, branchId: '', area: pending.area });
          if (!items.length) {
            if (savedOperation) {
              savedOperation.status = 'BLOCKED';
              savedOperation.reason = 'CATALOGUE_UNAVAILABLE';
              await this.saveSession(waId, session);
            }
            return { text: 'I checked the selected public page but could not verify the business, collection service and live priced menu. Your selected branch is saved. Send *Retry* when you want me to check it again. No order has been placed.' };
          }
          if (savedOperation) {
            savedOperation.status = 'DONE';
            savedOperation.completedAt = Date.now();
            delete session.pendingPublicBranchSelection;
            await this.saveSession(waId, session);
          } else {
            delete session.pendingPublicBranchSelection;
            await this.saveSession(waId, session);
          }
          const brand = CLICK_COLLECT_BRANDS[pending.brandId];
          return { text: '🍽️ *' + brand.name + ' — ' + pending.area + '*\\nLive menu checked: ' + new Date().toISOString() + '\\n\\n' + items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\\n') + '\\n\\nTell me what you want. I will show the basket and ask for approval before any order.' };
        }
        if (/^\\d+$/.test(menuText)) {
          return { text: 'Please reply with one of the listed result numbers (1–5), or send a different request.' };
        }
      }
    }

    const restaurantIntentAuthorized = groundedIntents.some(task => task.intent === 'FOOD_GROCERY_ORDER') ||
      (!!session.pendingPublicRestaurantBrand &&
        frontDoorInterpretation?.active_journey_response?.is_answer === true &&
        frontDoorInterpretation?.active_journey_response?.journey_type === 'restaurant-area-selection');
    if (!buttonPayload && restaurantIntentAuthorized) {
      const restaurantRequest = parsePublicRestaurantRequest(menuText, {
        pendingBrandId: session.pendingPublicRestaurantBrand || null,
        savedArea: session.activeAddress || '',
        store: singleFrontDoorTask?.intent === 'FOOD_GROCERY_ORDER' ? singleFrontDoorTask.entities?.store || '' : ''
      });
      if (restaurantRequest) {
        const brand = CLICK_COLLECT_BRANDS[restaurantRequest.brandId];
        if (restaurantRequest.needsArea) {
          session.pendingPublicRestaurantBrand = restaurantRequest.brandId;
          await this.saveSession(waId, session);
          return { text: 'Absolutely. Which suburb and city should I check for the nearest ' + brand.name + ' branch?' };
        }
        const blockedOperations = Array.isArray(session.blockedOperations) ? [...session.blockedOperations] : [];
        while (blockedOperations.length >= 5) {
          const completedIndex = blockedOperations.findIndex(item => item?.status === 'DONE');
          if (completedIndex < 0) break;
          blockedOperations.splice(completedIndex, 1);
        }
        if (blockedOperations.length >= 5) {
          return { text: 'You already have five saved requests waiting for recovery. I have not replaced or deleted any of them. Please finish or cancel one before starting another.' };
        }
        const operationId = globalThis.crypto?.randomUUID?.() ||
          ('op_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10));
        const operation = {
          id: operationId, kind: 'PUBLIC_RESTAURANT_ORDER',
          label: brand.name + ' in ' + restaurantRequest.area,
          brandId: restaurantRequest.brandId, brandName: brand.name,
          area: restaurantRequest.area, stage: 'DISCOVER', status: 'BLOCKED',
          createdAt: Date.now(), expiresAt: Date.now() + 30 * 60 * 1000, attempts: 0
        };
        session.blockedOperations = [...blockedOperations, operation];
        delete session.pendingPublicRestaurantBrand;
        await this.saveSession(waId, session);
        const adapter = this.commerce.publicClickCollect.get(restaurantRequest.brandId);
        if (!adapter) {
          operation.reason = 'ADAPTER_UNAVAILABLE';
          await this.saveSession(waId, session);
          return { text: 'I recognise ' + brand.name + ', but its ordering route is not available yet. I have saved your request. Nothing has been ordered.' };
        }
        const branch = await adapter.discover({ area: restaurantRequest.area });
        if (!branch.available) {
          if (branch.code === 'HUMAN_SELECTION_REQUIRED' && branch.candidates?.length) {
            const candidates = branch.candidates.slice(0, 5);
            operation.stage = 'SELECT_BRANCH';
            operation.candidates = candidates;
            session.pendingPublicBranchSelection = {
              operationId, brandId: restaurantRequest.brandId,
              area: restaurantRequest.area, candidates, createdAt: operation.createdAt
            };
            await this.saveSession(waId, session);
            const choices = candidates.map((item, index) => (index + 1) + '. ' + (item.title || brand.name + ' ordering page') + '\\n' + item.url).join('\\n\\n');
            return { text: 'I found these public ' + brand.name + ' ordering-page candidates near ' + restaurantRequest.area + '. Reply with the number for the correct branch. I will verify its collection service and live menu before showing products.\\n\\n' + choices };
          }
          operation.reason = branch.code || 'DISCOVERY_UNAVAILABLE';
          await this.saveSession(waId, session);
          if (branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED' && brand.orderUrl) {
            return { text: 'I have your ' + brand.name + ' request and your area, but mrAI’s live menu connection for this store is not configured yet. I will not pretend to place the order. You can continue through the store’s official customer ordering page: ' + brand.orderUrl + '\\n\\nYour original request is saved. Send *Retry* after the connection is configured. Any order you place there is made directly with ' + brand.name + ', not through mrAI.' };
          }
          const reason = branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'
            ? 'The verified public ordering connection for ' + brand.name + ' is not configured yet. I cannot retrieve a live branch or menu.'
            : 'I could not verify a usable customer ordering channel for ' + brand.name + ' in ' + restaurantRequest.area + '.';
          return { text: reason + ' I will not invent availability, menu items or prices, and nothing has been ordered. Your request is saved; send *Retry* when the connection is available.' };
        }
        operation.stage = 'CATALOG';
        operation.channelUrl = branch.channelUrl;
        operation.branchId = branch.branchId || '';
        operation.branchName = branch.branch || restaurantRequest.area;
        await this.saveSession(waId, session);
        const items = await adapter.fetchCatalog({
          area: restaurantRequest.area,
          channelUrl: branch.channelUrl,
          branchId: branch.branchId || ''
        });
        if (!items.length) {
          operation.reason = 'CATALOGUE_UNAVAILABLE';
          await this.saveSession(waId, session);
          return { text: 'I verified a public collection channel for ' + branch.brandName + ' in ' + restaurantRequest.area + ', but could not retrieve a verified live menu. Your request and branch are saved. Send *Retry* when you want me to check again. Nothing has been ordered.\\n' + branch.channelUrl };
        }
        operation.status = 'DONE';
        operation.completedAt = Date.now();
        await this.saveSession(waId, session);
        return { text: '🍽️ *' + branch.brandName + ' — ' + (branch.branch || restaurantRequest.area) + '*\\nLive menu checked: ' + new Date().toISOString() + '\\n\\n' + items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\\n') + '\\n\\nTell me what you want. I will show you the full basket and ask for your approval before placing anything.' };
      }
    }

    // Universal open-world business discovery: national chains, independents and specialist retailers.
    if (!buttonPayload && groundedIntents.some(task => task.intent === 'RETAIL_SHOPPING' || task.intent === 'FOOD_GROCERY_ORDER')) {
      const anyBusinessMatch = menuText.match(/^(?:find|search|order from|click and collect from|click & collect from)\s+(.+?)\s+(?:in|near)\s+(.+)$/i);
      if (anyBusinessMatch && !/^(?:jobs?|work)$/i.test(anyBusinessMatch[1].trim())) {
        const query = anyBusinessMatch[1].trim();
        const area = anyBusinessMatch[2].trim();
        const discovery = await this.commerce.publicClickCollect.discoverAnyBusiness({ query, area, fulfilment: 'CLICK_AND_COLLECT' });
        if (!discovery.available) {
          if (discovery.code === 'HUMAN_SELECTION_REQUIRED' && discovery.candidates?.length) {
            const choices = discovery.candidates.map((item, index) => (index + 1) + '. ' + (item.title || 'Possible store page') + '\\n' + item.url).join('\\n\\n');
            return { text: 'I found possible public store pages, but could not prove the exact branch and collection service automatically. Please check these links and tell me which is the correct branch. I will not treat them as verified stock or checkout options yet.\\n\\n' + choices };
          }
          const reason = discovery.code === 'CLOUDFLARE_BROWSER_RUN_NOT_CONFIGURED'
            ? 'Cloudflare Browser Run is not enabled for this Worker yet.'
            : discovery.code === 'BROWSER_RUN_LIMIT_REACHED'
              ? 'The Cloudflare browser usage limit has been reached for now.'
              : 'I could not verify a real business, its branch address, and a public click-and-collect channel for that search.';
          return { text: reason + ' I will not invent businesses, products, stock, prices or ordering links.' };
        }
        const items = await this.commerce.publicClickCollect.anyPublicBusiness.fetchCatalog(discovery);
        if (!items.length) {
          return { text: 'I verified ' + discovery.businessName + ' in ' + area + ', but could not retrieve a live, priced product catalogue. No order has been placed.' };
        }
        return { text: '🛍️ *' + discovery.businessName + ' — ' + (discovery.branch || area) + '*\nLive product catalogue checked: ' + new Date().toISOString() + '\n\n' +
          items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\n') +
          '\n\nTell me what you want. I will confirm the complete basket with you before submitting anything.' };
      }
    }

    // Restaurant payout routing is configured by the registered owner; no bank details are collected in chat.
    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER')) {
      const payoutMatch = menuText.match(/^set paystack subaccount\s+(ACCT_[A-Za-z0-9]{6,})[.! ]*$/i);
      if (payoutMatch) {
        const saved = await menuService.setPaystackSubaccount(waId, payoutMatch[1]);
        return { text: saved
          ? '✅ Restaurant Paystack payout account saved. Future food orders can route the restaurant share directly to this subaccount.'
          : 'I could not save that payout account. Check the subaccount code and make sure you are messaging from the registered restaurant owner number.' };
      }

      const statusMatch = menuText.match(/^order status\s+([A-Za-z0-9_-]{6,100})[.! ]*$/i);
      if (statusMatch) {
        const order = await menuService.getCustomerOrder(statusMatch[1], waId);
        if (!order) return { text: 'I could not find an order with that number belonging to your WhatsApp account.' };
        const status = getCustomerFoodOrderStatus(order, Date.now());
        return { text: `📦 *Order status: ${statusMatch[1]}*\n\n${status.message}${status.courierEtaMinutes ? `\nCourier ETA: ${status.courierEtaMinutes} minutes.` : ''}${status.courierTrackingUrl ? `\nTrack delivery: ${status.courierTrackingUrl}` : ''}` };
      }

      const paymentMatch = menuText.match(/^pay order\s+([A-Za-z0-9_-]{6,100})\s+([^\s@]+@[^\s@]+\.[^\s@]+)[.! ]*$/i);
      if (paymentMatch) {
        const orderId = paymentMatch[1];
        const email = paymentMatch[2].toLowerCase();
        const order = await menuService.getCustomerOrder(orderId, waId);
        if (!order) return { text: 'I could not find an order with that number belonging to your WhatsApp account.' };
        const courierSubaccount = this.env?.COURIER_PAYSTACK_SUBACCOUNT;
        const readiness = assessFoodPaymentReadiness(order, { now: Date.now(), courierSubaccount });
        if (readiness.code === 'ALREADY_PAID') {
          return { text: `✅ Paystack has already confirmed payment for order *${orderId}*. Do not pay again. Ask me for the order status to see the courier or support update.` };
        }
        if (readiness.code === 'EXPIRED_EXISTING_PAYMENT') {
          return { text: `⚠️ The delivery quote for order *${orderId}* has expired. Do not use the old Paystack link. The link may still be active because mrAI cannot cancel a checkout already created at Paystack. If you already paid, do not pay again; wait for Paystack confirmation and contact support.` };
        }
        if (readiness.code === 'EXISTING_LINK_READY' && readiness.quoteExpired) {
          return { text: 'The courier quote expired after the payment link was created. Do not use the old link; it may still be active at Paystack. If you already paid, do not pay again and contact support.' };
        }
        if (readiness.code === 'EXISTING_LINK_READY') {
          return { text: `💳 *Your payment link is ready*\n\nOrder: *${orderId}*\nTotal: *R${(Number(order.customer_total_cents) / 100).toFixed(2)}*\nCourier quote valid until: *${new Date(Number(order.quote_expires_at)).toLocaleString('en-ZA')}*\n\nPay securely using this existing Paystack link:\n${readiness.authorizationUrl}\n\nDo not create another payment. Do not pay after the courier quote expiry. Your order is not paid until Paystack confirms it.` };
        }
        if (readiness.code === 'INITIALIZATION_UNCERTAIN') {
          return { text: 'Payment setup is already in progress or needs reconciliation. I will not create another payment session and risk duplicate payment attempts. Please contact support with order ' + orderId + '.' };
        }
        if (readiness.code === 'ORDER_NOT_READY') {
          return { text: 'This order is not ready for payment. Ask me for the order status if needed.' };
        }
        if (readiness.code === 'QUOTE_EXPIRED') {
          return { text: 'The delivery quote has expired. Please place the order again so I can get a fresh courier quote.' };
        }
        if (readiness.code === 'PAYOUT_ACCOUNTS_MISSING') {
          return { text: 'Payment is not enabled yet: the restaurant and courier Paystack payout accounts must both be configured. No payment link has been created.' };
        }
        const marginCents = readiness.expectedPlatformShareCents;
        const paymentReference = `mrai-food-${order.order_id}`;
        const claimed = await menuService.claimPaymentInitialization({
          orderId, customerPhone: waId, email, reference: paymentReference,
          restaurantSubaccount: readiness.restaurantSubaccount,
          courierSubaccount: readiness.courierSubaccount,
          expectedRestaurantShareCents: readiness.expectedRestaurantShareCents,
          expectedCourierShareCents: readiness.expectedCourierShareCents,
          expectedPlatformShareCents: readiness.expectedPlatformShareCents
        });
        if (!claimed) {
          const latest = await menuService.getCustomerOrder(orderId, waId);
          if (latest?.payment_status === 'PAID') {
            return { text: 'Paystack has already confirmed this order. Do not pay again.' };
          }
          if (latest?.payment_initialization_state === 'READY' && latest.payment_authorization_url) {
            if (Number(latest.quote_expires_at) <= Date.now()) {
              return { text: 'The courier quote expired after the payment link was created. Do not use the old link; it may still be active at Paystack. If you already paid, do not pay again and contact support.' };
            }
            return { text: 'Your existing payment link is ready. Use that link; I will not create another one.' };
          }
          return { text: 'Payment setup has already been claimed or needs reconciliation. I will not start a second payment session.' };
        }
        try {
          const payment = await this.paystack.initializeFoodSplitPayment({

            email,
            reference: paymentReference,
            foodSubtotalCents: Number(order.item_price_cents),
            courierCostCents: Number(order.courier_amount_cents),
            courierMarginCents: marginCents,
            restaurantSubaccount: order.paystack_subaccount_code,
            courierSubaccount,
            callbackUrl: this.env?.PAYSTACK_CALLBACK_URL,
            metadata: { order_id: order.order_id, customer_phone: waId, restaurant_id: order.restaurant_id }
          });
          if (Number(payment.amountCents) !== Number(order.customer_total_cents)) {
            await menuService.markPaymentInitializationUncertain(orderId, 'PAYSTACK_AMOUNT_MISMATCH');
            return { text: 'Paystack returned an amount that does not match the approved order. The payment session is locked for reconciliation. Do not pay it.' };
          }
          const saved = await menuService.savePaymentInitialization({
            orderId, customerPhone: waId, email, reference: payment.reference,
            authorizationUrl: payment.authorizationUrl,
            restaurantSubaccount: order.paystack_subaccount_code,
            courierSubaccount,
            expectedRestaurantShareCents: Number(order.item_price_cents),
            expectedCourierShareCents: Number(order.courier_amount_cents),
            expectedPlatformShareCents: marginCents
          });
          if (!saved) {
            await menuService.markPaymentInitializationUncertain(orderId, 'PAYSTACK_SESSION_NOT_PERSISTED');
            return { text: 'Paystack created a payment session, but mrAI could not safely attach it to the order. The order is locked. Do not pay; contact support.' };
          }
          return {
            text: `💳 *Your restaurant order is ready for payment*\n\nOrder: *${orderId}*\nTotal: *R${(payment.amountCents / 100).toFixed(2)}*\nCourier quote valid until: *${new Date(Number(order.quote_expires_at)).toLocaleString('en-ZA')}*\n\nPay securely using this Paystack link:\n${payment.authorizationUrl}\n\nDo not pay after the courier quote expiry. Your order is not paid until Paystack confirms it. I will update you after verification.`
          };
        } catch (error) {
          await menuService.markPaymentInitializationUncertain(orderId, 'PAYSTACK_INITIALIZATION_OUTCOME_UNKNOWN');
          console.error('[food-order-payment] initialization failed:', error?.message || 'unknown');
          return { text: 'I could not confirm whether Paystack created the payment session. I have locked this order against creating a duplicate session. Please contact support before trying again.' };
        }
      }
    }

    // Restaurant acceptance is controlled only by the WhatsApp number registered as the owner.
    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER')) {
      const orderDecision = menuText.match(/^(accept|reject) order\s+([A-Za-z0-9_-]{6,100})[.! ]*$/i);
      if (orderDecision) {
        const decision = /^accept$/i.test(orderDecision[1]) ? 'ACCEPTED_BY_RESTAURANT' : 'REJECTED_BY_RESTAURANT';
        const result = await menuService.decideOrder(waId, orderDecision[2], decision);
        if (!result.updated) {
          const messages = {
            NOT_AUTHORISED: 'That order is not assigned to this restaurant account.',
            NOT_PENDING: 'That order is no longer awaiting a decision, or the order number is incorrect.',
            QUOTE_EXPIRED: 'The courier quote has expired. Please ask the customer to place the order again for a fresh quote.',
            MENU_CHANGED: 'The menu, item availability, price or pickup address changed after the order was placed. The order was rejected and no payment link can be created.',
            ALREADY_DECIDED: 'That order has already been actioned.'
          };
          if (result.reason === 'MENU_CHANGED' && result.customerPhone) {
            return {
              text: messages[result.reason] || 'I could not update that order.',
              outbound: [{
                to: result.customerPhone,
                ref: orderDecision[2],
                text: `❌ *Restaurant could not confirm your order*\\n\\nOrder: *${orderDecision[2]}* was not accepted because the menu, price, availability or pickup details changed. No payment link was created and no payment was taken. Please place a fresh order.`
              }]
            };
          }
          return { text: messages[result.reason] || 'I could not update that order.' };
        }
        const accepted = decision === 'ACCEPTED_BY_RESTAURANT';
        return {
          text: accepted
            ? '✅ Order accepted. The customer has been notified. Do not prepare it yet: payment and courier booking are not confirmed.'
            : 'Order rejected. The customer has been notified. No payment was taken.',
          outbound: [{
            to: result.customerPhone,
            ref: result.order.order_id,
            text: accepted
              ? `🍽️ *Restaurant accepted your order*\n\n${result.order.restaurant_name} accepted order *${result.order.order_id}*. To continue, reply:\n*PAY ORDER ${result.order.order_id} your@email.com*\n\nPayment and courier booking are still pending. Do not assume the order is confirmed until mrAI verifies payment and confirms the courier.`
              : `❌ *Restaurant could not accept your order*\n\n${result.order.restaurant_name} declined order *${result.order.order_id}*. No payment was taken. You can choose another restaurant.`
          }]
        };
      }
    }
    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER')) {
      const customerCancel = menuText.match(/^cancel order\s+([A-Za-z0-9_-]{6,100})[.! ]*$/i);
      if (customerCancel) {
        const result = await menuService.cancelPendingOrder(waId, customerCancel[1]);
        if (!result.updated) {
          const messages = {
            NOT_PENDING: 'That order is no longer awaiting the restaurant. It may already have been accepted, rejected or expired.',
            NOT_AUTHORISED: 'That order does not belong to this WhatsApp number.',
            QUOTE_EXPIRED: 'That delivery quote has expired. The order cannot be cancelled through this request.',
            ALREADY_DECIDED: 'The restaurant has already actioned that order.'
          };
          return { text: messages[result.reason] || 'I could not safely cancel that order.' };
        }
        return {
          text: `❌ Order *${customerCancel[1]}* cancelled. No payment was taken. ${result.restaurantName} has been notified.`,
          outbound: result.ownerPhone ? [{
            to: result.ownerPhone,
            ref: customerCancel[1],
            text: `❌ *Customer cancelled order request*\n\nOrder: *${customerCancel[1]}*\nThe customer cancelled before restaurant acceptance. Do not prepare this order.`
          }] : []
        };
      }
    }

    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER')) {
      const pauseMatch = menuText.match(/^(?:pause my restaurant|stop taking orders(?: for today)?)[.! ]*$/i);
      const resumeMatch = menuText.match(/^(?:resume my restaurant|start taking orders)[.! ]*$/i);
      const outMatch = menuText.match(/^(?:we(?:'re| are) out of|out of)\s+(.+?)[.! ]*$/i);
      const backMatch = menuText.match(/^we have\s+(.+?)\s+again[.! ]*$/i) || menuText.match(/^(.+?) is back[.! ]*$/i);
      if (pauseMatch || resumeMatch) {
        const changed = await menuService.setRestaurantStatus(waId, pauseMatch ? 'PAUSED' : 'ACTIVE');
        return { text: changed ? (pauseMatch ? '⏸️ Your restaurant is paused. Customers will not see your menu until you resume orders.' : '✅ Your restaurant is taking orders again. Your confirmed menu is live.') : 'I could not find a restaurant menu linked to this WhatsApp number. Send *add my restaurant* to get started.' };
      }
      if (outMatch || backMatch) {
        const result = await menuService.updateItemAvailability(waId, (outMatch || backMatch)[1], !!backMatch);
        return { text: result.updated ? (backMatch ? `✅ *${result.itemName}* is back on your menu.` : `Noted. *${result.itemName}* is marked unavailable and will not be offered to customers.`) : (result.ambiguous ? 'I found more than one matching item. Please send the full exact menu item name so I change the right one.' : 'I could not find that item on your restaurant menu. Please send the exact menu item name.') };
      }
    }

    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER')) {
      const priceMatch = menuText.match(/^(?:change|update) (?:the )?price of (.+?) to \s*R\s*([0-9]+(?:[.,][0-9]{1,2})?)[.! ]*$/i)
        || menuText.match(/^(.+?) price is now \s*R\s*([0-9]+(?:[.,][0-9]{1,2})?)[.! ]*$/i);
      if (priceMatch) {
        const amount = Number(priceMatch[2].replace(',', '.'));
        if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
          return { text: 'Please give a valid price, for example: *change price of Chicken burger to R75*.' };
        }
        const result = await menuService.updateItemPrice(waId, priceMatch[1], Math.round(amount * 100));
        if (result.updated) {
          return { text: `✅ Updated *${result.itemName}* to *R${amount.toFixed(2)}*. This owner-confirmed price refreshes your menu's 30-day verification period. Customers will see the new price.` };
        }
        return { text: result.ambiguous
          ? 'I found more than one matching item. Please use the exact full menu item name.'
          : 'I could not find that item on your restaurant menu. Please use its exact menu name.' };
      }
    }

    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER') &&
        /^(?:add|register|onboard) my restaurant(?: menu)?[.! ]*$/i.test(menuText)) {
      session.restaurantMenuStep = 'NAME';
      session.restaurantMenuDraft = {};
      await this.saveSession(waId, session);
      return { text: `🍽️ *Let's add your restaurant to mrAI*\n\nWhat is the restaurant's name?` };
    }
    if (!buttonPayload && session.restaurantMenuStep && verifiedSelectionOwner === 'restaurant-menu-setup') {
      const step = session.restaurantMenuStep;
      if (/^(?:cancel|stop|exit)[.! ]*$/i.test(menuText)) {
        session.restaurantMenuStep = null;
        session.restaurantMenuDraft = null;
        await this.saveSession(waId, session);
        return { text: 'No problem. Your restaurant menu setup has been cancelled.' };
      }
      if (step === 'NAME') {
        if (menuText.length < 2 || menuText.length > 100) return { text: 'Please send the restaurant name (2–100 characters).' };
        session.restaurantMenuDraft = { restaurantName: menuText };
        session.restaurantMenuStep = 'AUTH';
        await this.saveSession(waId, session);
        return { text: `Thanks. Before we continue, are you the owner or authorised manager of *${menuText}*? Reply *YES* to confirm, or *NO* to cancel.` };
      }
      if (step === 'AUTH') {
        if (/^no\b/i.test(menuText)) {
          session.restaurantMenuStep = null;
          session.restaurantMenuDraft = null;
          await this.saveSession(waId, session);
          return { text: 'Understood. Only the restaurant owner or an authorised manager should publish its menu.' };
        }
        if (!/^yes\b/i.test(menuText)) return { text: 'Please reply *YES* if you are authorised to manage this restaurant, or *NO* to cancel.' };
        session.restaurantMenuStep = 'ADDRESS';
        await this.saveSession(waId, session);
        return { text: 'Great. What is the restaurant\'s full street address, including suburb and city? Couriers need this exact pickup location.' };
      }
      if (step === 'ADDRESS_ONLY') {
        if (menuText.length < 8 || menuText.length > 240) return { text: 'Please send the full street address, including suburb and city.' };
        const updated = await menuService.updatePickupAddress(waId, menuText);
        session.restaurantMenuStep = null;
        await this.saveSession(waId, session);
        return { text: updated ? '✅ Your restaurant pickup address has been updated. New courier quotes will use this address.' : 'I could not update the address. Please check that your restaurant menu is published.' };
      }
      if (step === 'ADDRESS') {
        if (menuText.length < 8 || menuText.length > 240) return { text: 'Please send the full street address, including suburb and city.' };
        session.restaurantMenuDraft = { ...(session.restaurantMenuDraft || {}), pickupAddress: menuText };
        session.restaurantMenuStep = 'ITEMS';
        await this.saveSession(waId, session);
        return { text: 'Thanks. Now send the menu as text (one item and price per line), or send a clear JPG, PNG or WEBP menu photo. Example:\n\nChicken burger - R65\nBeef burger - R79\nChips - R25\n\nI will show you the extracted items and prices for checking before anything is published.' };
      }
      if (step === 'ITEMS') {
        const items = parseRestaurantMenu(menuText);
        if (!items.length) return { text: 'I could not read any reliable item-and-price pairs. Please use one per line, like *Chicken burger - R65*. I will not guess missing prices.' };
        session.restaurantMenuDraft = { ...(session.restaurantMenuDraft || {}), items };
        session.restaurantMenuStep = 'REVIEW';
        await this.saveSession(waId, session);
        return { text: renderMenuReview(session.restaurantMenuDraft.restaurantName, items) };
      }
      if (step === 'REVIEW') {
        if (/^yes\b/i.test(menuText)) {
          const draft = session.restaurantMenuDraft || {};
          try {
            const saved = await menuService.saveConfirmedMenu({ ownerPhone: waId, restaurantName: draft.restaurantName, items: draft.items || [], pickupAddress: draft.pickupAddress || null });
            session.restaurantMenuStep = null;
            session.restaurantMenuDraft = null;
            await this.saveSession(waId, session);
            return { text: `✅ *${draft.restaurantName} menu published to mrAI.*\n\n${draft.items.length} items saved. Prices are marked as owner-confirmed on ${new Date(saved.confirmedAt).toLocaleDateString('en-ZA')} and expire from customer search after 30 days unless you reconfirm them.\n\nOwner shortcuts: *update my menu* (replace prices), *we're out of Chicken burger* (hide a sold-out item), *we have Chicken burger again* (restore it), *stop taking orders* (pause), or *start taking orders* (resume). Customers only see items you have marked available.` };
          } catch (error) {
            return { text: 'I could not save the menu yet because restaurant menu storage is not ready. Nothing has been published. Please try again later.' };
          }
        }
        if (/^(?:update|change|correct)\b/i.test(menuText)) {
          session.restaurantMenuStep = 'ITEMS';
          await this.saveSession(waId, session);
          return { text: 'Send the corrected full menu, one item and price per line.' };
        }
        return { text: 'Please reply *YES* to publish these prices, or send the corrected full menu.' };
      }
    }
    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER') &&
        /^(?:update|change) my restaurant address[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number.' };
      session.restaurantMenuStep = 'ADDRESS_ONLY';
      await this.saveSession(waId, session);
      return { text: `Send the new full pickup address for *${existing.restaurantName}*, including suburb and city.` };
    }
    if (!buttonPayload && hasExactGateIntent('FOOD_GROCERY_ORDER') &&
        /^(?:update|change) my menu[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number. Start with *add my restaurant* first.' };
      session.restaurantMenuStep = 'ITEMS';
      session.restaurantMenuDraft = { restaurantName: existing.restaurantName, pickupAddress: existing.pickupAddress || null };
      await this.saveSession(waId, session);
      return { text: `Send your updated full menu for *${existing.restaurantName}*, one item and price per line. I will show it back to you for confirmation before replacing the live menu.` };
    }

    // A direct answer to mrAI's food-budget question belongs to that food conversation,
    // not to the money/payment intent classifier.
    if (!buttonPayload && session.foodRecommendationPending && verifiedSelectionOwner === 'food-recommendation') {
      const budgetMatch = String(text).match(/^\s*(?:R\s*)?([0-9]+(?:[.,][0-9]{1,2})?)\s*$/i);
      if (budgetMatch) {
        const budget = Number(budgetMatch[1].replace(',', '.'));
        if (Number.isFinite(budget) && budget > 0 && budget <= 100000) {
          session.foodRecommendationBudgetCents = Math.round(budget * 100);
          session.foodRecommendationPending = false;
          session.foodRecommendationAwaitingFoodType = true;
          await this.saveSession(waId, session);
          return { text: `Got it — your food budget is *R${budget.toFixed(2)}*. 👍 What are you in the mood for: chicken, burgers, pizza, kota, or something else?` };
        }
      }
    }

    // The next reply after a food budget is the requested food type, not a new unrelated intent.
    if (!buttonPayload && session.foodRecommendationAwaitingFoodType && text.trim() &&
        verifiedSelectionOwner === 'food-recommendation' &&
        groundedIntents.some(task => task.intent === 'FOOD_GROCERY_ORDER')) {
      const budgetCents = Number(session.foodRecommendationBudgetCents || 0);
      const matches = await this.commerce.searchCatalog(text.trim());
      const withinBudget = matches.filter((item) =>
        Number.isFinite(Number(item.priceCents)) &&
        Number(item.priceCents) > 0 &&
        (!budgetCents || Number(item.priceCents) <= budgetCents)
      );
      if (withinBudget.length) {
        session.foodRecommendationAwaitingFoodType = false;
        session.foodRecommendationPending = false;
        session.cart = [];
        await this.saveSession(waId, session);
        const storeNames = [...new Set(withinBudget.map((item) =>
          String(item.storeName || '').replace(/\s*\(via onecart\)/i, '').trim()
        ).filter(Boolean))];
        return this.uiBuilder.renderProductScreen({
          storeName: storeNames.join(' & ') || 'Available food options',
          items: withinBudget
        });
      }
      // Do not invent menu items or silently lose the customer's budget.
      return {
        text: `I couldn't find verified ${text.trim()} options${budgetCents ? ` within your R${(budgetCents / 100).toFixed(2)} budget` : ''} in the connected catalogue yet. 🙏\n\nYou can try another food choice, like chicken, pizza or kota. Your budget is still saved.`
      };
    }

    // Candidate-reported external applications are tracked without pretending
    // that mrAI or the employer independently verified submission.
    const reportedAppliedMatch = !buttonPayload && hasExactGateIntent('JOB_SEEKING') &&
      String(text).trim().match(/^(?:I\s+)?(?:APPLIED|SUBMITTED)\s+(MR-[A-Z0-9-]+)$/i);
    if (reportedAppliedMatch) {
      const result = await this.employmentJourney.recordCandidateReportedApplication(waId, reportedAppliedMatch[1]);
      if (result.status === 'CANDIDATE_REPORTED_SUBMITTED') return { text: `📝 I've recorded that you report applying for *${result.title}* at *${result.companyName}* (ref *${result.applicationRef}*). The employer has not independently confirmed receipt yet. I'll keep tracking it.` };
      return { text: result.status === 'DECLARED_GAP' ? 'I cannot update your application tracker because the employment database is unavailable.' : 'I could not match that application reference to your account.' };
    }

    // Each application requires its own explicit WhatsApp approval.
    const approveMatch = !buttonPayload && hasExactGateIntent('JOB_SEEKING') &&
      String(text).trim().match(/^(?:APPLY|YES)\s+(MR-[A-Z0-9-]+)$/i);
    const declineMatch = !buttonPayload && hasExactGateIntent('JOB_SEEKING') &&
      String(text).trim().match(/^(?:SKIP|NO)\s+(MR-[A-Z0-9-]+)$/i);
    if (approveMatch) {
      const result = await this.employmentJourney.approveApplication(waId, approveMatch[1]);
      if (result.status === 'APPROVED') {
        const dispatch = await this.employmentJourney.dispatchQueuedWork({ limit: 1, applicationId: result.applicationId });
        if (dispatch?.applicationsSubmitted > 0) {
          const journey = await this.employmentJourney.getCandidateJourney(waId);
          const submitted = (journey.applications || []).find((item) => item.application_ref === result.applicationRef);
          return { text: `✅ *Application submitted.*\n\n${result.title} at ${result.companyName} was accepted by the recruitment system. Reference: *${submitted?.provider_reference || result.applicationRef}*.\n\nI will track its status. This confirms receipt by the recruitment system, not a job offer.` };
        }
        if (dispatch?.submissionUncertain > 0) {
          return { text: `⚠️ Your approval for *${result.applicationRef}* was recorded, but the recruitment system's response was inconclusive. I have stopped automatic retries to avoid a duplicate application. Please check with the employer before trying again.` };
        }
        if (dispatch?.lastApplicationStatus === 'LEVER_REQUIRED_ANSWERS_MISSING' && dispatch?.missingQuestions?.length) {
          const sensitiveQuestion = dispatch.missingQuestions.find((item) =>
            /\b(?:password|passcode|otp|one[- ]time|bank account|account number|identity number|national id|passport number|race|ethnicity|religion|sexual orientation|disability|date of birth|gender|marital status|veteran status|national origin|sex)\b/i.test(item.label || '')
          );
          if (sensitiveQuestion) {
            return { text: `Your approval is recorded, but the employer requires sensitive information (${sensitiveQuestion.label}) that I will not collect in WhatsApp. Please complete the secure employer form directly: ${result.applicationUrl || 'the employer application page'}. Nothing has been submitted by mrAI.` };
          }
          const first = dispatch.missingQuestions[0];
          session.pendingLeverQuestions = {
            applicationId: result.applicationId, applicationRef: result.applicationRef,
            title: result.title, companyName: result.companyName,
            applicationUrl: result.applicationUrl || null,
            questions: dispatch.missingQuestions, index: 0
          };
          const durablePending = await this.employmentJourney.savePendingLeverQuestions(waId, session.pendingLeverQuestions);
          if (!durablePending.success) {
            return { text: `Approval is recorded for *${result.applicationRef}*, but I could not safely save the employer's required questions. Nothing has been submitted. Please send RESUME APPLICATION shortly to recover.` };
          }
          await this.saveSession(waId, session);
          const choices = first.options?.length ? '\nOptions: ' + first.options.map((item, i) => `${i + 1}. ${item}`).join(' | ') : '';
          return { text: `✅ Approval recorded for *${result.applicationRef}*. Before submitting, the employer requires: *${first.label}*.${choices}\n\nReply with your answer. I will ask only for required fields. Reply CANCEL to pause.` };
        }
        if (dispatch?.lastApplicationStatus === 'LEVER_REQUIRED_ANSWERS_MISSING') {
          return { text: `Approval recorded for *${result.applicationRef}*, but the employer's form requires: ${(dispatch.missingFields || []).join(', ')}. I could not safely collect those fields here. Nothing has been submitted.` };
        }
        if (dispatch?.lastApplicationStatus === 'LEVER_EEO_FIELDS_REQUIRE_EMPLOYER_PORTAL') {
          return { text: `✅ Your approval is recorded. This employer requires demographic/EEO information, which I will not collect in WhatsApp. Please complete the secure employer form directly: ${result.applicationUrl || 'the employer application page'}.\n\nAfter you submit it, reply *APPLIED ${result.applicationRef}* and I will update your tracker. Nothing has been submitted by mrAI.` };
        }
        return { text: `✅ Approval recorded for *${result.applicationRef}*. ${result.applicationUrl ? `Open this employer application link: ${result.applicationUrl}\n\nAfter you submit it, reply *APPLIED ${result.applicationRef}* and I'll update your tracker.\n\n` : 'The employer has not authorised a live mrAI submission connection for this vacancy yet.\n\n'}No submission has been confirmed.` };
      }
      if (result.status === 'VACANCY_STALE') return { text: 'That vacancy is no longer current or verified, so I have blocked the application.' };
      return { text: result.status === 'DECLARED_GAP' ? 'Application approval is temporarily unavailable because the employment database is not connected.' : 'I could not match that reference to one of your pending applications. Check the reference and try again.' };
    }
    if (declineMatch) {
      const result = await this.employmentJourney.declineApplication(waId, declineMatch[1]);
      return { text: result.success ? `Noted. I will not apply for *${declineMatch[1].toUpperCase()}*.` : 'I could not find that pending application reference.' };
    }
    if (!buttonPayload && hasExactGateIntent('JOB_SEEKING') &&
        /^(my applications|my job applications|job status|application status)[\s!.?]*$/i.test(String(text).trim())) {
      const journey = await this.employmentJourney.getCandidateJourney(waId);
      if (!journey.success) return { text: 'I have not recorded any applications for you yet.' };
      const items = (journey.applications || []).map((a, i) => {
        const note = a.status === 'SUBMITTED' ? ' — received by recruitment system' :
          a.status === 'CANDIDATE_REPORTED_SUBMITTED' ? ' — you reported applying; receipt unverified' :
          a.status === 'AWAITING_APPROVAL' ? ` — reply APPLY ${a.application_ref} to approve` : '';
        return `${i + 1}. *${a.title}* — ${a.company_name} (${a.status}${note})`;
      });
      return { text: `📋 *Your application history*\n\n${items.length ? items.join('\n') : 'No applications recorded yet.'}\n\nSay *find me a job* to refresh your matches.` };
    }
    if (!buttonPayload && hasExactGateIntent('CV_REQUEST') &&
        /^(make my cv|build my cv|create my cv|show my cv)[\s!.?]*$/i.test(String(text).trim())) {
      const seekerState = await this.jobOnboardingEngine.getOnboardingState(waId);
      if (seekerState?.step !== 'COMPLETED') {
        return { text: 'First complete your job-seeker profile. Then say *make my CV* and I will build it from the facts you supplied.' };
      }
      const profile = seekerState.data || {};
      if (!profile.experienceAndSkills) {
        session.cvAwaiting = true;
        await this.saveSession(waId, session);
        return { text: 'Tell me your work history and practical skills in your own words. If you have never worked, say so. I will not invent experience.' };
      }
      return { text: buildCv({ name: userProfile.name, phone: waId, jobProfile: profile, seekerType: seekerState.seekerType, extras: {} }) };
    }
    if (!buttonPayload && hasGroundedJobSeekingTask &&
        /^(find me a job|find jobs|search jobs|look for jobs|more job opportunities)[\s!.?]*$/i.test(String(text).trim())) {
      const seekerState = await this.jobOnboardingEngine.getOnboardingState(waId);
      const profile = seekerState?.data || {};
      if (seekerState?.step !== 'COMPLETED') {
        return { text: 'Let’s finish your job-seeker profile first. Tell me what kind of work you want and I’ll start your profile.' };
      }
      if (profile.applicationMandate !== true) {
        return { text: 'Your saved profile does not currently authorise me to prepare applications. I can still help build your CV, but I will not queue applications without your permission.' };
      }
      const campaign = await this.employmentJourney.startCandidateCampaign({ phone: waId, name: userProfile.name, profile });
      if (!campaign?.success) return { text: 'I could not refresh your job search just now. Your saved profile is safe; please try again shortly.' };
      const pending = await this.employmentJourney.getPendingApplications(waId);
      const opportunities = (pending.applications || []).map((a, i) =>
        `${i + 1}. *${a.title}* — ${a.company_name}, ${a.location}\n   Source: ${a.source_name}\n   Link: ${a.application_url || 'not supplied by source'}\n   Ref: *${a.application_ref}*\n   Reply *APPLY ${a.application_ref}* to approve, or *SKIP ${a.application_ref}* to decline.`
      );
      return { text: `🔎 *Your latest verified matches*\n\n${opportunities.length ? opportunities.join('\n\n') : 'No new verified matches are currently in the connected vacancy registry. I will not invent listings.'}\n\nYou approve each application separately. Nothing is sent automatically.` };
    }
    const isJobOnboardingContinue = !buttonPayload &&
      hasExactGateIntent('JOB_SEEKING', 'RESUME_SAVED_TASK') &&
      /^(continue|resume|carry on)[\s!.?]*$/i.test(String(text).trim());
    if (isJobOnboardingContinue && !session.flow && !session.parkedFlow) {
      const seekerState = await this.jobOnboardingEngine.getOnboardingState(waId);
      const interview = seekerState?.data?.workHistoryInterview;
      const hasParkedInterviewCheckpoint = !!seekerState?.data?.workHistoryInterviewPausedAt &&
        interview && typeof interview === 'object' && !Array.isArray(interview);

      if (hasParkedInterviewCheckpoint) {
        // Restore only a checkpoint explicitly written by the Worker. Preserve
        // the exact question bank, answer map and index; never create a fresh interview.
        interview.questions ||= getWorkHistoryQuestions(seekerState);
        seekerState.step = 'WORK_HISTORY_INTERVIEW';
        seekerState.isPaused = false;
        delete seekerState.data.workHistoryInterviewPausedAt;
        await this.jobOnboardingEngine.saveOnboardingState(waId, seekerState);
        session.parkedJobOnboarding = false;
        session.jobOnboardingActive = true;
        await this.saveSession(waId, session);
        return { text: getWorkHistoryInterviewQuestion(seekerState) };
      }

      // Retain the existing SessionEngine-level pause/resume path for checkpoints
      // that were not created by the Worker's work-history parking helper.
      if (session.parkedJobOnboarding) {
        session.parkedJobOnboarding = false;
        session.jobOnboardingActive = true;
        await this.saveSession(waId, session);
        const resumed = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, 'RESUME');
        return { text: resumed.text };
      }
    }

    // Flight search retry command
    if (text === 'search_flights_retry' || buttonPayload === 'search_flights_retry') {
      if (!this.flightsLive) return { text: FLIGHTS_NOT_LIVE_TEXT };
      const flight = await this.tripManager.searchMultiAirlineFlights({ origin: 'JNB', destination: 'CPT' });
      session.pendingFlight = flight;
      await this.saveSession(waId, session);
      return this.uiBuilder.renderFlightOptionsScreen({ flight });
    }

    // 0b. Employer Legal Contracts Retrieval & Export Commands
    const upperText = text.toUpperCase().trim();
    if ((buttonPayload === 'view_my_contracts' ||
        (hasExactGateIntent('BUSINESS_HELP') && (upperText === 'MY CONTRACTS' || upperText === 'MY_CONTRACTS')))) {
      const contracts = await this.contractEngine.getEmployerContracts(waId);
      if (contracts.length === 0) {
        return {
          text: `📜 *Your Legal Contracts*\n` +
            `───────────────\n\n` +
            `No signed Master Service Agreements or recruitment contracts found under your account (*ID:* ${waId}).\n\n` +
            `When you connect with candidate agents or hire staff, signed MSA contracts with cryptographic evidence trails will automatically appear here!`
        };
      }

      let summaryText = `📜 *Your Signed Legal Contracts (${contracts.length})*\n` +
        `───────────────\n\n`;

      const buttons = [];
      contracts.forEach((c, idx) => {
        summaryText += `${idx + 1}️⃣ *Ref:* ${c.contractId}\n` +
          `• Company: *${c.companyName}*\n` +
          `• Status: *${c.status}*\n` +
          `• Executed: *${c.isoDate ? c.isoDate.split('T')[0] : 'Today'}*\n` +
          `• SHA-256 Sig: \`${c.sha256DigitalSignature ? c.sha256DigitalSignature.substring(0, 12) : 'Verified'}...\`\n\n`;

        if (idx < 3) {
          buttons.push({
            type: 'reply',
            reply: { id: `view_contract_${c.contractId}`, title: `📄 Evidence Bundle ${idx + 1}` }
          });
        }
      });

      summaryText += `Reply *EXPORT CONTRACT <Ref>* to receive court-admissible legal evidence trails for any agreement.`;

      return {
        text: summaryText,
        buttons: buttons.length > 0 ? buttons : undefined
      };
    }

    if (hasExactGateIntent('BUSINESS_HELP') &&
        (upperText.startsWith('VIEW_CONTRACT_') || upperText.startsWith('EXPORT CONTRACT') || upperText.startsWith('EXPORT_CONTRACT_') || upperText.startsWith('VIEW CONTRACT'))) {
      const match = text.match(/(msa_[a-zA-Z0-9_]+)/i);
      const contractId = match ? match[1] : text.split(/\s+/).pop();
      const bundle = await this.contractEngine.getContractEvidenceBundle(contractId, waId);

      if (!bundle.success) {
        return { text: `❌ Contract reference *${contractId}* not found under your employer record.` };
      }

      return { text: bundle.evidenceText };
    }

    // 1. GPS Location Pin Handler
    if (locationObj && locationObj.latitude && locationObj.longitude) {
      session.gpsLocation = {
        lat: locationObj.latitude,
        lng: locationObj.longitude,
        address: locationObj.address || locationObj.name || `${locationObj.latitude.toFixed(4)}, ${locationObj.longitude.toFixed(4)}`
      };
      session.activeAddress = session.gpsLocation.address;

      let userProfile = await this.onboardingEngine.getUserProfile(waId);
      if (!userProfile && session.onboardingStep === 'ONBOARDING_AWAITING_LOCATION') {
        session.draftAddress = session.gpsLocation.address;
        session.onboardingStep = 'ONBOARDING_AWAITING_NAME';
        await this.saveSession(waId, session);

        return {
          text: `📍 *Location Saved:* ${session.gpsLocation.address}\n\n` +
            `Awesome! What is your *name* so I can build, personalize, and activate your Personal Agent?`
        };
      }

      await this.saveSession(waId, session);

      return this.uiBuilder.renderLocationPinCaptured({
        lat: locationObj.latitude,
        lng: locationObj.longitude,
        addressName: session.gpsLocation.address
      });
    }

    // 2. Multi-Vertical Dispute Handler
    const lowerText = text.toLowerCase();
    const classifiedDispute = this._lastAiInterpretation?.text === String(text) &&
      this._lastAiInterpretation.result?.ok === true &&
      (this._lastAiInterpretation.result.interpretation?.tasks || []).some(task =>
        task.intent === 'COMPLAINT_DISPUTE' && Number(task.confidence) >= 0.6 &&
        typeof task.evidence === 'string' && task.evidence.trim()
      );
    if (classifiedDispute && (lowerText.includes('dispute') || lowerText.includes('meter token failed') || lowerText.includes('hotel denied checkin') || lowerText.includes('rental deposit hold') || lowerText.includes('locker pin expired') || lowerText.includes('ticket barcode invalid') || lowerText.includes('esim not working') || lowerText.includes('double debited') || lowerText.includes('parcel not delivered'))) {
      let vertical = 'FLEET_FAULT_DELIVERY';
      let issueCode = 'DELIVERY_FAILURE';

      if (lowerText.includes('meter') || lowerText.includes('electricity') || lowerText.includes('token')) {
        vertical = 'AIRTIME_DATA_ELECTRICITY';
        issueCode = 'TOKEN_NOT_RECEIVED';
      } else if (lowerText.includes('hotel') || lowerText.includes('checkin') || lowerText.includes('flight')) {
        vertical = 'TRAVEL_HOTEL_FLIGHT';
        issueCode = 'CHECKIN_REFUSED';
      } else if (lowerText.includes('deposit') || lowerText.includes('rental')) {
        vertical = 'CAR_RENTAL';
        issueCode = 'DEPOSIT_HOLD_DISPUTE';
      } else if (lowerText.includes('ticket') || lowerText.includes('barcode') || lowerText.includes('quicket')) {
        vertical = 'EVENT_TICKETS';
        issueCode = 'INVALID_BARCODE';
      } else if (lowerText.includes('esim') || lowerText.includes('airalo')) {
        vertical = 'ESIM_DATA';
        issueCode = 'PROFILE_ACTIVATION_FAILED';
      } else if (lowerText.includes('locker') || lowerText.includes('pudo') || lowerText.includes('pin expired')) {
        vertical = 'COURIER_LOCKER';
        issueCode = 'LOCKER_PIN_EXPIRED';
      } else if (lowerText.includes('double debited') || lowerText.includes('duplicate payment') || lowerText.includes('stitch')) {
        vertical = 'INSTANT_EFT_BANK';
        issueCode = 'DUPLICATE_DEBIT';
      } else if (lowerText.includes('rates') || lowerText.includes('tshwane') || lowerText.includes('joburg')) {
        vertical = 'MUNICIPAL_RATES';
        issueCode = 'PAYMENT_CLEARANCE_QUERY';
      }

      const dispute = await this.disputeEngine.fileMultiVerticalDispute({
        orderId: session.transactionId || 'tx_recent_order',
        customerPhone: waId,
        vertical,
        issueCode,
        details: text
      });

      const autoRes = await this.disputeEngine.autoResolveVerticalDispute(dispute.disputeId);

      return this.uiBuilder.renderDisputeResolutionScreen({
        disputeId: dispute.disputeId,
        resolutionMessage: autoRes.customerMessage
      });
    }

    // Self-collection and face-to-face escrow PIN release are retired.
    // mrAI supports courier-fulfilled Pay & Collect only; six-digit messages are ordinary user text.

    // 3b. Multilingual Preference Detection
    const detectedLang = detectLanguage(text);
    if (detectedLang && detectedLang !== 'en') {
      session.preferredLanguage = detectedLang;
    }

    // 4. New User Onboarding Check
    let userProfile = await this.onboardingEngine.getUserProfile(waId);
    if (!userProfile && session.onboardingStep &&
        session.onboardingStep !== 'ONBOARDING_COMPLETED' &&
        !locationObj && verifiedSelectionOwner !== 'user-onboarding') {
      return { text: 'I could not verify that this message answers the current profile-setup question. Your profile has not been changed. Please answer the question shown or share a location pin.' };
    }
    if (!userProfile) {
      if (!session.onboardingStep) {
        session.onboardingStep = 'ONBOARDING_START';
      }

      // Do not treat an unsolicited first message or voice transcription as a confirmed request.
      // Complete onboarding first; the user can then state what they want help with.
      const onboardingResult = await this.onboardingEngine.handleOnboarding(waId, text, session.onboardingStep);
      session.onboardingStep = onboardingResult.nextStep;

      if (onboardingResult.draftProfile) {
        if (onboardingResult.draftProfile.address) session.draftAddress = onboardingResult.draftProfile.address;
        if (onboardingResult.draftProfile.name) session.draftName = onboardingResult.draftProfile.name;
      }

      if (onboardingResult.completedProfile) {
        userProfile = await this.onboardingEngine.saveUserProfile(waId, {
          name: onboardingResult.completedProfile.name || session.draftName || 'User',
          address: onboardingResult.completedProfile.address || session.draftAddress || 'Default Address',
          preferences: onboardingResult.completedProfile.preferences || null
        });
        session.onboardingStep = 'ONBOARDING_COMPLETED';
        session.activeAddress = userProfile.address;
        delete session.pendingRequest;
      }

      await this.saveSession(waId, session);
      if (session.onboardingStep === 'ONBOARDING_COMPLETED' && session.pendingDocumentIntake) {
        return {
          ...onboardingResult.screen,
          text: `${onboardingResult.screen?.text || ''}\\n\\nI also saved your document privately. What type is it? Reply *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`
        };
      }
      return onboardingResult.screen;
    }
    const isGreeting = looksLikeGreeting(text);
    // Data-driven rule-book flows (NSFAS and later services): active conversation
    if (session.flow && flowExpired(session.flow)) { session.flow = null; await this.saveSession(waId, session); }
    const ptextEarly = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const readOnlyLedgerCmd = !buttonPayload && (LEDGER_COMMANDS.owed.test(ptextEarly) || LEDGER_COMMANDS.quotes.test(ptextEarly) || LEDGER_COMMANDS.invoices.test(ptextEarly) || LEDGER_COMMANDS.customers.test(ptextEarly));
    // Resume a paused flow ("continue")
    if (session.parkedFlow && !buttonPayload && hasExactGateIntent('RESUME_SAVED_TASK')) {
      const pf = session.parkedFlow; session.parkedFlow = session.flow ? { ...session.flow, parkedAt: Date.now() } : null; // swap with whatever is open now
      session.flow = null;
      const prb = RULEBOOK_FLOWS[pf.rb];
      if (!prb || Date.now() - (pf.parkedAt || 0) > 2 * 60 * 60 * 1000) { await this.saveSession(waId, session); return { text: 'That one has expired, so let us start fresh. Just tell me what you need. 👍' }; }
      session.flow = pf; await this.saveSession(waId, session);
      return { text: reask(prb, pf) };
    }
    if (session.flow && !buttonPayload && !readOnlyLedgerCmd) {
      const fexit = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const flowIntent = this._lastAiInterpretation?.text === String(text) && this._lastAiInterpretation.result?.ok
        ? this._lastAiInterpretation.result.interpretation
        : null;
      const flowNewTasks = (flowIntent?.tasks || []).filter(task =>
        !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent) && Number(task.confidence) >= 0.6
      );
      const flowAmbiguous = !!flowIntent && !flowIntent.active_journey_response?.is_answer &&
        !flowIntent.active_journey_response?.is_help_request && flowNewTasks.length === 0;
      const frb = RULEBOOK_FLOWS[session.flow.rb];
      if (flowIntent?.active_journey_response?.is_help_request === true && frb) {
        return { text: reask(frb, session.flow) };
      }
      if (flowAmbiguous) {
        return { text: flowIntent.clarifying_question ||
          'I have kept your current task unchanged. Are you answering its question, or asking me to start something different?' };
      }
      // Only the universal AI classification may interrupt an active Rule Book journey.
      if (!fexit && !isGreeting && frb && flowNewTasks.length > 0 && !this._parking) {
        session.parkedFlow = { ...session.flow, parkedAt: Date.now() }; session.flow = null;
        await this.saveSession(waId, session);
        this._parking = true;
        let inner; try { inner = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj); } finally { this._parking = false; }
        const note = '\n\n_(Your unfinished request is paused. Say *continue* to carry on, or ignore this and it will expire.)_';
        return inner && typeof inner.text === 'string' ? { ...inner, text: inner.text + note } : inner;
      }
      if (fexit && verifiedSelectionOwner !== 'rulebook-flow') {
        return { text: 'I could not verify that this cancellation belongs to the active Rule Book task. Your saved progress is unchanged.' };
      }
      if (fexit || !frb) {
        session.flow = null;
        await this.saveSession(waId, session);
        if (fexit) return { text: `No problem, I've stopped that. Tell me whenever you want to carry on. 👍` };
      } else {
        if (verifiedSelectionOwner !== 'rulebook-flow') {
          return { text: 'I could not verify that this message answers the current Rule Book question. Your saved answers are unchanged. Please answer the question shown, or tell me if you want to start a different request.' };
        }
        const flowCtx = session.flow.ctx || {};
        const fres = stepFlow(frb, session.flow, text);
        session.flow = fres.state;
        if (fres.rejected && fres.state && fres.state.fails >= 2) { // two refused answers in a row: pause instead of nagging
          session.parkedFlow = { ...fres.state, parkedAt: Date.now() }; session.flow = null;
          await this.saveSession(waId, session);
          return { text: `I am not getting this one right, so I have paused it. Say *continue* to pick up where we were, or just tell me what you need. 👍` };
        }
        await this.saveSession(waId, session);
        if (fres.done && (frb.id === 'QUOTE' || frb.id === 'TRADES') && fres.problem) {
          try {
            const ledger = await loadLedger(this.kvUsers, waId);
            const doc = summariseDoc(fres.problem, fres.answers);
            addDoc(ledger, { ...doc, text: fres.text.split(/\n\n✅/)[0].replace(' (DRAFT, not sent)', ''), no: (flowCtx.numbers && flowCtx.numbers[fres.problem]) || nextNumber(ledger, fres.problem) });
            await saveLedger(this.kvUsers, waId, ledger);
          } catch (e) { console.error('[ledger] save failed', e && e.message); }
        }
        if (fres.done && (frb.id === 'QUOTE' || frb.id === 'TRADES') && fres.answers) {
          try {
            const had = await loadBizProfile(this.kvUsers, waId);
            const saved = await saveBizProfile(this.kvUsers, waId, { business: fres.answers.business, vat: /^(no|nope|n|not registered|not vat registered|none)[\s.!]*$/i.test(fres.answers.vat) ? 'no' : String(fres.answers.vat).replace(/\s+/g, ''), trade: fres.answers.trade });
            if (!had || had.business !== saved.business) return { text: `${fres.text}\n\n💾 I have saved your business name and VAT details so I do not ask again. Say *change business details* to reset them.` };
          } catch (e) { console.error('[bizprofile] save failed', e && e.message); }
        }
        return { text: fres.text };
      }
    }
    // Rule-book destinations are started only by a one-shot dispatch produced
    // from the universal intent gate. Raw message text never selects a destination.
    const requestedRuleBookId = orchestrationDispatch?.ruleBookId || null;
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive &&
        requestedRuleBookId && RULEBOOK_FLOWS[requestedRuleBookId]) {
      const ruleBook = RULEBOOK_FLOWS[requestedRuleBookId];
      const fstart = startFlow(ruleBook, orchestrationDispatch.evidence || text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text, type: 'RULEBOOK_FLOW', ruleBookId: requestedRuleBookId };
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive &&
        orchestrationDispatch?.dispatch === 'NSFAS_FLOW') {
      const fstart = startFlow(NSFAS, orchestrationDispatch.evidence || text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text };
    }
    // "Yes" to something the bot just offered (e.g. "Want me to build your CV now?"). An offer only applies to the very next message.
    // Legacy offer-command replay removed: a bare YES must never launch a saved command.
    // Any approval must be an exact answer to a current, version-bound Core journey.
    // Legacy free-text approval, phone-call and document-send command parser removed.
    // External actions must be dispatched only by a validated Core task and its
    // exact pending approval record; generic YES and regex command routes are not authority.

    // Back office ledger commands: who owes me, mark paid, my quotes/invoices/customers
    if (!buttonPayload && hasExactGateIntent('BUSINESS_HELP', 'MONEY_PAYMENTS') &&
        (!session.flow || readOnlyLedgerCmd) && !session.jobOnboardingActive) {
      const LC = LEDGER_COMMANDS; const ptext = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const wantsOwed = LC.owed.test(ptext); const wantsPaid = !wantsOwed && LC.paid.test(ptext);
      const wantsList = LC.quotes.test(ptext) ? 'QUOTE' : LC.invoices.test(ptext) ? 'INVOICE' : null; const wantsCust = LC.customers.test(ptext);
      if (wantsOwed || wantsPaid || wantsList || wantsCust) {
        const ledger = await loadLedger(this.kvUsers, waId);
        const openNote = session.flow ? '\n\n_(Your quote is still open. Answer where we left off, or say *cancel* to drop it.)_' : '';
        if (wantsOwed) return { text: owedText(ledger) + openNote };
        if (wantsList) return { text: listText(ledger, wantsList) + openNote };
        if (wantsCust) return { text: customersText(ledger) + openNote };
        if (wantsPaid && ledger.docs.some((d) => d.kind === 'INVOICE')) {
          const r = markPaid(ledger, ptext);
          if (!r.nomatch) { if (r.changed) await saveLedger(this.kvUsers, waId, ledger); return { text: r.text }; }
        }
      }
    }
    // Back office / trades: saved business profile, one-message quotes, and the guided flows
    if (!buttonPayload && hasExactGateIntent('BUSINESS_HELP') &&
        !session.flow && !session.jobOnboardingActive && CLEAR_PROFILE_COMMAND.test(text)) {
      await clearBizProfile(this.kvUsers, waId);
      return { text: 'Done. I have cleared your saved business details. I will ask for them again on your next quote or invoice.' };
    }
    const startBackOffice = async (rb, textIn, validatedEntities = {}) => {
      const prof = await loadBizProfile(this.kvUsers, waId);
      const fl = fastLane(textIn);
      const pre = {};
      if (prof) { pre.business = prof.business; pre.vat = prof.vat; if (rb.id === 'TRADES' && prof.trade) pre.trade = prof.trade; }
      Object.assign(pre, fl.prefill);
      if (rb.id === 'TRADES') {
        const extracted = extractTradesQuotePrefill(textIn);
        // Explicit trades extraction takes precedence over generic quote parsing.
        Object.assign(pre, extracted.prefill);
        fl.found.push(...extracted.found);
        if (validatedEntities.trade) pre.trade = validatedEntities.trade;
      }
      const st = startFlow(rb, textIn, userProfile.name, pre);
      try { const l0 = await loadLedger(this.kvUsers, waId); if (st.state) st.state.ctx = { ...(st.state.ctx || {}), numbers: { QUOTE: nextNumber(l0, 'QUOTE'), INVOICE: nextNumber(l0, 'INVOICE') } }; } catch { /* date reference fallback */ }
      const notes = [];
      if (prof) notes.push(`💾 Using your saved details: ${prettyName(prof.business)}${/^no/i.test(prof.vat) ? ' (not VAT-registered)' : ` (VAT no. ${prof.vat})`}. Say *change business details* to reset them.`);
      if (fl.found.length) notes.push(`👀 From your message I picked up: ${fl.found.join(', ')}. Tell me if any of it is wrong.`);
      session.flow = st.state;
      await this.saveSession(waId, session);
      return { text: notes.length ? st.text.replace('\n\n', `\n\n${notes.join('\n')}\n\n`) : st.text };
    };
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && orchestrationDispatch?.dispatch === 'TRADES_QUOTE_FLOW') {
      return await startBackOffice(TRADES, orchestrationDispatch.evidence || text, orchestrationDispatch.entities || {});
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && orchestrationDispatch?.dispatch === 'QUOTE_FLOW') {
      return await startBackOffice(QUOTE, orchestrationDispatch.evidence || text, orchestrationDispatch.entities || {});
    }
    // Job-seeker onboarding (Jules' intent-adaptive flow): active conversation
    if (session.jobOnboardingActive && !buttonPayload) {
      const jstate = await this.jobOnboardingEngine.getOnboardingState(waId);
      const exitWords = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      if (!exitWords && /^(continue|resume|carry on)[\s!.?]*$/i.test(String(text).trim()) &&
          jstate?.step === 'WORK_HISTORY_INTERVIEW' &&
          !jstate?.data?.workHistoryInterviewPausedAt) {
        // During an already-active interview, "continue" repeats the current
        // question; it must not be recorded as an answer or reset interview data.
        return { text: getWorkHistoryInterviewQuestion(jstate) };
      }
      const cachedIntent = this._lastAiInterpretation?.text === String(text)
        ? this._lastAiInterpretation.result
        : null;
      const classifiedTasks = cachedIntent?.ok
        ? buildOrchestrationTasks(cachedIntent.interpretation)
        : [];
      // A validated task is a new request, including a different job search or CV operation.
      // Genuine answers/help stay on the active interview path because the intent gate returns no task for them.
      const classifiedUnrelatedTask = classifiedTasks.length > 0;
      const unrelatedNewTask = !exitWords && !/^(pause|resume|continue)[\s!.?]*$/i.test(String(text).trim()) &&
        classifiedUnrelatedTask;
      if (unrelatedNewTask && !this._parkingJobOnboarding) {
        jstate.isPaused = true;
        await this.jobOnboardingEngine.saveOnboardingState(waId, jstate);
        session.jobOnboardingActive = false;
        session.parkedJobOnboarding = true;
        await this.saveSession(waId, session);
        this._parkingJobOnboarding = true;
        let otherTask;
        try { otherTask = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj); }
        finally { this._parkingJobOnboarding = false; }
        return otherTask && typeof otherTask.text === 'string'
          ? { ...otherTask, text: otherTask.text + '\n\n_(Your job profile is safely paused. Say *continue* whenever you want to resume.)_' }
          : otherTask;
      }
      if (verifiedSelectionOwner !== 'employment') {
        return { text: 'I could not verify that this message answers your active job-profile question. Your saved progress is unchanged. Please answer the current question or tell me what new task you want to start.' };
      }
      if (exitWords || (isGreeting && !jstate.isPaused)) {
        session.jobOnboardingActive = false;
        await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
        await this.saveSession(waId, session);
        if (exitWords) return { text: `No problem, I've stopped the job profile. Tell me whenever you want to carry on. 👍` };
      } else {
        const jres = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, isGreeting ? 'RESUME' : text);
        if (jres.completed) {
          session.jobOnboardingActive = false;
          await this.saveSession(waId, session);
          const savedProfile = await this.onboardingEngine.saveUserProfile(waId, { jobProfile: jres.candidateProfile, seekerType: jres.seekerType });
          const pendingCv = (savedProfile.pendingDocuments || []).find((doc) => doc.classification === 'CV');
          if (pendingCv?.objectKey) {
            const jobProfileWithCv = {
              ...jres.candidateProfile,
              resumeObjectKey: pendingCv.objectKey,
              resumeFileName: pendingCv.fileName,
              resumeContentType: pendingCv.contentType,
              resumeUploadedAt: pendingCv.receivedAt || Date.now()
            };
            const linked = await this.employmentJourney.upsertCandidate({
              phone: waId, name: savedProfile.name || userProfile.name, profile: jobProfileWithCv
            });
            if (linked?.success) {
              const remainingDocuments = savedProfile.pendingDocuments.filter((doc) => doc.objectKey !== pendingCv.objectKey);
              await this.onboardingEngine.saveUserProfile(waId, { jobProfile: jobProfileWithCv, pendingDocuments: remainingDocuments });
              jres.candidateProfile = jobProfileWithCv;
            }
          }
          let campaign = null;
          try {
            campaign = await this.employmentJourney.startCandidateCampaign({
              phone: waId, name: savedProfile.name || userProfile.name, profile: jres.candidateProfile
            });
          } catch (_) { campaign = { success: false, status: 'INTEGRATION_PENDING' }; }
          const pending = campaign?.success ? await this.employmentJourney.getPendingApplications(waId) : { applications: [] };
          const approvalList = (pending.applications || []).map((a, i) =>
            `${i + 1}. *${a.title}* — ${a.company_name}, ${a.location}\n   Link: ${a.application_url || 'not supplied by source'}\n   Ref: *${a.application_ref}*\n   Reply *APPLY ${a.application_ref}* to approve this one, or *SKIP ${a.application_ref}* to decline.`
          );
          session.offer = { command: 'make my cv', at: Date.now() }; await this.saveSession(waId, session);
          return { text: `✅ *Your job profile is saved, ${savedProfile.name || userProfile.name}.*\n\n` +
            `I'll build your CV and look for credible, current vacancies. You will approve every individual application before your CV is shared or anything is submitted. Nothing is sent automatically.\n\n` +
            `${approvalList.length ? '*Your first matching opportunities*\n\n' + approvalList.join('\n\n') : 'I do not yet have verified matching vacancies in the connected registry. I will not invent job listings.'}\n\n` +
            `Want me to build your CV now? Just say *make my CV*.` };
        }
        return { text: jres.text };
      }
    }
    if (session.cvAwaiting && !buttonPayload && verifiedSelectionOwner === 'cv-work-history-follow-up') {
      const explicitCvSkip = /^(skip|no|none|later|cancel|stop)[\s!.?]*$/i.test(text);
      const cvAnswerClassified = gateInterpretation?.ok === true &&
        gateInterpretation.interpretation?.active_journey_response?.is_answer === true &&
        (gateInterpretation.interpretation?.tasks || []).length === 0;
      if (!cvAnswerClassified && !explicitCvSkip) {
        return { text: 'I still have your CV work-history question open. Please describe your work history and practical skills, say *skip*, or tell me clearly what new task you want to do. I have not changed your CV.' };
      }
      session.cvAwaiting = false;
      await this.saveSession(waId, session);
      if (explicitCvSkip) {
        return { text: `No problem. Your CV stays as it is. Say *make my cv* whenever you want it again.` };
      }
      if (cvAnswerClassified && !isGreeting) {
        const saved = await this.onboardingEngine.saveUserProfile(waId, { cvExtras: { experienceAndSkills: String(text).trim().slice(0, 1500) } });
        return { text: `${buildCv({ name: saved.name, phone: waId, address: saved.address, jobProfile: saved.jobProfile, seekerType: saved.seekerType, extras: saved.cvExtras })}\n\n✅ Added. This CV only contains what you told me.` };
      }
    }
    if (!buttonPayload && !session.jobOnboardingActive && hasGroundedJobSeekingTask) {
      session.jobOnboardingActive = true;
      await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
      await this.saveSession(waId, session);
      const rest = text.replace(/[^a-z0-9 ]/gi, ' ').trim();
      if (rest.split(/\s+/).filter(Boolean).length < 2) {
        return { text: `💼 Let's get you work, ${userProfile.name}. What kind of work are you looking for? Tell me in your own words, like *cashier*, *driver with Code 10*, *I just finished matric*, or *I'm a BCom graduate*. You can say *PAUSE* any time and carry on later.` };
      }
      const jres = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, text);
      return { text: jres.text };
    }
    const nameChange = !buttonPayload && hasExactGateIntent('WORK_ASSISTANT') &&
      String(text).trim().match(/^(my name is|call me|change my name to|rename me to|i am called)\s+(.{2,40})$/i);
    if (nameChange) {
      const newName = cleanName(nameChange[2]);
      if (newName.length >= 2 && newName.length <= 40 && !looksLikeNonAnswer(newName) && !/\d{3,}/.test(newName)) {
        await this.onboardingEngine.saveUserProfile(waId, { name: newName });
        return { text: `Done. I'll call you *${newName}* from now on. 😊` };
      }
    }
    if (isGreeting) {
      return { text: `Welcome back, ${userProfile.name}! 👋 What can I help you with today? Tell me in your own words, or send a voice note or a 📍 pin. Your saved basket and unfinished work are unchanged.` };
    }
    // Dynamic Address Switcher Step
    if (session.step === 'AWAITING_NEW_ADDRESS' && verifiedSelectionOwner !== 'food-order-checkout') {
      return { text: 'I could not verify that this message answers the saved delivery-address question. Your basket and checkout are unchanged.' };
    }
    if (session.step === 'AWAITING_NEW_ADDRESS') {
      const deliveryAddress = String(text || '').trim();
      if (deliveryAddress.length < 8 || deliveryAddress.length > 240 || /^saved location$/i.test(deliveryAddress)) {
        return { text: 'Please send the full delivery address, including street or building, suburb and city.' };
      }
      const cart = Array.isArray(session.cart) ? session.cart : [];
      const storeId = cart[0]?.storeId;
      const validCart = cart.length > 0 && cart.length <= 20 &&
        cart.every(item => item?.storeId === storeId && item.priceStatus === 'OWNER_CONFIRMED' &&
          Number.isSafeInteger(item.priceCents) && item.priceCents > 0 &&
          item.pickupAddress === cart[0].pickupAddress);
      if (!validCart || !cart[0]?.pickupAddress) {
        session.step = 'STATE_IDLE'; session.cart = [];
        await this.saveSession(waId, session);
        return { text: 'I cannot verify every item in this basket or confirm that they come from one restaurant. Nothing has been ordered or paid. Please rebuild your basket.' };
      }
      const goodsSubtotalCents = cart.reduce((sum, item) => sum + item.priceCents, 0);
      if (!Number.isSafeInteger(goodsSubtotalCents) || goodsSubtotalCents <= 0) {
        return { text: 'The basket total is invalid. Nothing has been ordered or paid.' };
      }
      const quotes = await this.transport.getQuotes({
        pickupLocation: cart[0].pickupAddress, dropoffLocation: deliveryAddress, items: cart
      });
      if (!quotes.cheapestQuote?.isLive) {
        session.deliveryQuote = null; session.pricing = null;
        await this.saveSession(waId, session);
        return { text: 'A live courier quote is not available for this route. I will not invent a delivery price or take payment. Nothing has been ordered.' };
      }
      const pricing = calculateFoodDeliveryPrice({
        foodSubtotalCents: goodsSubtotalCents,
        courierQuoteCents: quotes.cheapestQuote.rawQuoteCents
      });
      const txId = `food-${crypto.randomUUID()}`;
      session.activeAddress = deliveryAddress;
      session.deliveryQuote = quotes.cheapestQuote;
      session.pricing = pricing;
      session.transactionId = txId;
      session.step = 'STATE_AWAITING_APPROVAL';
      await this.saveSession(waId, session);
      return this.uiBuilder.renderOneTapCheckoutScreen({
        storeName: cart[0].storeName,
        itemName: cart.map(item => item.name).join(', '),
        itemPriceCents: goodsSubtotalCents,
        vehicleClass: quotes.requiredVehicleClass,
        providerName: quotes.cheapestQuote.providerName,
        transportCostCents: quotes.cheapestQuote.rawQuoteCents,
        totalCustomerPaysCents: pricing.customerTotalCents,
        deliveryAddress, transactionId: txId
      });
    }

    // 5. Interactive Button Tap Handlers
    if (buttonPayload) {
      if (buttonPayload.startsWith('request_ground_transfer_')) {
        return { text: 'Airport transfers are not operated or dispatched by mrAI. No driver has been booked. Please arrange transport directly with a transport provider.' };
      }

      if (!this.flightsLive && /^(request_tax_invoice_|flight_free_|flight_concierge_)/.test(buttonPayload)) return { text: FLIGHTS_NOT_LIVE_TEXT };
      if (buttonPayload.startsWith('request_tax_invoice_')) {
        const pnr = buttonPayload.replace('request_tax_invoice_', '');
        const config = await getPricingConfig(this.db);
        const feeCents = config.CONCIERGE_FLIGHT_FEE_CENTS ?? 0;
        const flightPriceCents = session.pendingFlight?.priceCents || 95000;
        const totalPaidCents = flightPriceCents + feeCents;

        const invoice = this.tripManager.generateTaxInvoice({
          invoiceNumber: `INV-${pnr}-${Date.now().toString().substring(8)}`,
          customerName: userProfile.name || 'Business Traveler',
          customerVatNumber: '4001928374',
          totalPaidCents,
          flightPriceCents,
          conciergeFeeCents: feeCents
        });

        return { text: invoice.invoiceText };
      }

      if (buttonPayload.startsWith('flight_free_')) {
        const travelstartUrl = session.pendingFlight?.tier1TravelstartUrl || 'https://www.travelstart.co.za/?affId=mrai_ts_aff_99';
        return {
          text: `🔗 *Direct Travelstart Booking Link*\n\n` +
            `Here is your direct Travelstart booking link:\n` +
            `${travelstartUrl}\n\n` +
            `💡 Select Concierge anytime if you would like me to manage your check-in, PNR servicing, and WhatsApp boarding pass!`
        };
      }

      if (buttonPayload.startsWith('flight_concierge_')) {
        const offerId = buttonPayload.replace('flight_concierge_', '');
        const config = await getPricingConfig(this.db);
        const feeCents = config.CONCIERGE_FLIGHT_FEE_CENTS || 35000;
        const flightPriceCents = session.pendingFlight?.priceCents || 95000;
        const totalAllInCents = flightPriceCents + feeCents;

        session.aeronologyOfferId = offerId;
        session.flightTotalAllInCents = totalAllInCents;

        const sessionRef = waId;
        session.flightSessionRef = sessionRef;

        // Generate Single All-In Total Payment Link via Paystack
        const payRequest = await this.paystack.createPaymentRequest({
          waId,
          sessionRef,
          amountCents: totalAllInCents,
          description: 'mrAI Concierge Service - Flight Booking & Ticket'
        });

        session.conciergePaymentRef = payRequest.reference;
        await this.saveSession(waId, session);

        return this.uiBuilder.renderFlightConciergePaymentScreen({
          paymentUrl: payRequest.authorizationUrl,
          flightPriceCents,
          feeCents,
          totalAllInCents,
          expiryMins: 20
        });
      }

      if (buttonPayload === 'book_travel_bundle') {
        return { text: FLIGHTS_NOT_LIVE_TEXT };
      }

      if (buttonPayload === 'connect_job_agent') {
        return { text: 'I can help prepare a recruitment request, but no verified candidate match has been selected. No candidate has been contacted, unlocked or contracted. A real candidate must match and explicitly consent before any introduction.' };
      }

      if (buttonPayload === 'connect_prop_agent') {
        return { text: 'I can prepare a viewing request, but no property-agent network is connected. No agent has been contacted and no viewing has been scheduled.' };
      }

      if (buttonPayload === 'start_business_bot') {
        const draft = this.agentFactory.createDraft(waId, `${userProfile.name}'s Business`, 'General');
        session.businessAgentDraftId = draft.id;
        session.businessStep = 'AWAITING_BIZ_NAME';
        await this.saveSession(waId, session);

        return {
          text: `🏢 *Create Your Business AI Agent*\n\n` +
            `What is the official name of your business/shop? (e.g. *Sipho's Spaza & Groceries*)`
        };
      }

      if (buttonPayload.startsWith('accept_counter_')) {
        return { text: 'Your counter-offer acceptance has been recorded in this chat only. No provider has confirmed payment, courier collection or delivery, so no order or dispatch is marked active. The next step is to confirm both parties’ approval and obtain a real courier booking.' };
      }

      if (buttonPayload.startsWith('decline_counter_')) {
        session.step = 'STATE_IDLE';
        await this.saveSession(waId, session);
        return { text: '❌ A2A counter offer declined. Let me know if you would like to search for other items!' };
      }

      if (buttonPayload === 'swap_item') {
        const storeName = session.cart[0]?.storeName || 'KFC';
        const items = await this.commerce.searchCatalog(storeName);
        return this.uiBuilder.renderItemSwapperScreen({ storeName, items });
      }

      if (buttonPayload === 'change_location') {
        session.step = 'AWAITING_NEW_ADDRESS';
        await this.saveSession(waId, session);
        return this.uiBuilder.renderLocationPromptScreen();
      }

      if (buttonPayload.startsWith('dispute_')) {
        const orderId = buttonPayload.replace('dispute_', '');
        const dispute = await this.disputeEngine.fileDispute({ orderId, customerPhone: waId, issueType: 'PARCEL_NOT_DELIVERED' });
        const resolution = await this.disputeEngine.resolveDispute(dispute.disputeId, 'FREE_REMAKE');

        return {
          text: `🤝 *Dispute Support Center*\n` +
            `───────────────\n\n` +
            `We have registered your report (*Reference:* ${dispute.disputeId}). Payment to the driver has been *PAUSED* immediately for your protection.\n\n` +
            `${resolution.customerMessage}`
        };
      }

      if (buttonPayload === 'action_food') {
        return { text: '🍔 *Restaurant click-and-collect*\\n\\nmrAI is being built to order through each chain’s existing customer-facing collection channel — no restaurant API or partnership required.\\n\\nSupported chain targets: KFC, Burger King, Hungry Lion, Steers, Nando’s and McDonald’s.\\n\\nSend your area or suburb. I will only show live menus and confirm an order when the public checkout returns genuine order evidence. No sample prices and no invented confirmations.' };
      }

      if (buttonPayload === 'action_groceries') {
        return { text: '🛒 Live grocery retailer catalogues are not connected yet. I will not display sample prices or pretend an order can be placed.' };
      }

      if (buttonPayload === 'action_moving') {
        return { text: `🚚 *Moving & Furniture Delivery*\n\nTell me what item you need to move or pick up (e.g. *Move an L-Shape couch from Sandton to Randburg*).` };
      }

      if (buttonPayload === 'action_sell') {
        return { text: '🏷️ *Sell an Item*\n\nDescribe the item you want to sell, including its condition and your asking price. I will first check which verified selling steps are available. Nothing will be listed or published from this button.' };
      }

      if (buttonPayload.startsWith('tap_approve_')) {
        const txId = buttonPayload.replace('tap_approve_', '');

        // Customer approval creates a pending restaurant request only. It never charges,
        // marks paid, or dispatches a courier.
        if (session.cart?.length) {
          if (txId !== session.transactionId || session.step !== 'STATE_AWAITING_APPROVAL') {
            return { text: 'That checkout has expired. Please start the order again.' };
          }
          const cart = Array.isArray(session.cart) ? session.cart : [];
          const item = cart[0];
          const quote = session.deliveryQuote;
          const quoteExpiry = Date.parse(quote?.expiresAt || '');
          const goodsSubtotalCents = cart.reduce((sum, entry) => sum + Number(entry?.priceCents || 0), 0);
          if (!item?.storeId || cart.length === 0 || cart.length > 20 ||
              cart.some(entry => entry?.storeId !== item.storeId || entry.priceStatus !== 'OWNER_CONFIRMED' ||
                !Number.isSafeInteger(entry.priceCents) || entry.priceCents <= 0 ||
                entry.pickupAddress !== item.pickupAddress) ||
              !quote?.isLive || !Number.isSafeInteger(quote.rawQuoteCents) ||
              !Number.isFinite(quoteExpiry) || quoteExpiry <= Date.now() ||
              !session.activeAddress || !Number.isSafeInteger(goodsSubtotalCents) ||
              !session.pricing?.customerTotalCents ||
              session.pricing.goodsSubtotalCents !== goodsSubtotalCents ||
              session.pricing.courierCostCents !== quote.rawQuoteCents ||
              session.pricing.customerTotalCents !== goodsSubtotalCents + quote.rawQuoteCents + Math.round(quote.rawQuoteCents * (goodsSubtotalCents < 10000 ? 10 : 20) / 100)) {
            return { text: 'I cannot verify this order, its menu price or its live courier quote. Nothing has been ordered or paid. Please start again with a fresh quote.' };
          }
          try {
            const order = await menuService.createPendingOrder({
              orderId: txId,
              transactionId: txId,
              customerPhone: waId,
              restaurantId: item.storeId,
              itemName: cart.map(entry => entry.name).join(', '),
              itemPriceCents: goodsSubtotalCents,
              items: cart.map(entry => ({ id: entry.id, name: entry.name, priceCents: entry.priceCents, quantity: 1 })),
              deliveryAddress: session.activeAddress,
              pickupAddress: item.pickupAddress,
              courierProvider: quote.providerId,
              courierQuoteId: quote.providerQuoteId,
              courierAmountCents: quote.rawQuoteCents,
              customerTotalCents: session.pricing.customerTotalCents,
              quoteExpiresAt: quoteExpiry
            });
            session.step = 'STATE_AWAITING_RESTAURANT';
            session.restaurantOrderId = order.order_id;
            await this.saveSession(waId, session);
            if (!order.created) {
              return { text: `Your order request *${order.order_id}* has already been sent to the restaurant. It is still awaiting their decision. No payment has been taken.` };
            }
            return {
              text: `📨 *Order request sent to ${order.restaurant_name}.*\n\nOrder: *${order.order_id}*\nThe restaurant must accept before we proceed. No payment has been taken and no courier has been booked yet. Reply *CANCEL ORDER ${order.order_id}* if you change your mind.`,
              outbound: [{
                foodOrderId: order.order_id,
                to: order.ownerPhone,
                ref: order.order_id,
                text: `🍽️ *New mrAI order request*\n\nOrder: *${order.order_id}*\nCustomer: ${waId}\nItem: ${item.name}\nItem price: R${(item.priceCents / 100).toFixed(2)}\nDelivery: ${session.activeAddress}\nCustomer total: R${(session.pricing.customerTotalCents / 100).toFixed(2)}\n\nCourier quote expires: ${new Date(quoteExpiry).toLocaleString('en-ZA')}\n\nReply *ACCEPT ORDER ${order.order_id}* or *REJECT ORDER ${order.order_id}*. Do not prepare the order until payment and courier booking are separately confirmed.`
              }]
            };
          } catch (error) {
            return { text: 'I could not safely send this order to the restaurant. Nothing has been ordered or paid. Please try again later.' };
          }
        }

        if (txId !== session.transactionId) {
          return { text: 'That approval request has expired. Please start again.' };
        }
        return { text: 'I have your approval, but I cannot confirm payment, booking or dispatch without a verified payment and live provider confirmation. Nothing has been paid or dispatched.' };
      }

      if (buttonPayload.startsWith('tap_cancel_')) {
        const txId = buttonPayload.replace('tap_cancel_', '');
        if (!session.transactionId || txId !== session.transactionId) {
          return { text: 'That cancellation request has expired. Your current session has not been changed.' };
        }
        if (session.step === 'STATE_AWAITING_RESTAURANT' && session.restaurantOrderId) {
          const cancelled = await menuService.cancelPendingOrder(waId, session.restaurantOrderId);
          if (!cancelled.updated) {
            const reason = cancelled.reason === 'NOT_PENDING'
              ? 'The restaurant has already accepted, rejected or the request has expired.'
              : 'I could not verify that this order can still be cancelled.';
            return { text: `⚠️ ${reason} I have not changed the order. Please message us for help.` };
          }
          session.step = 'STATE_IDLE';
          session.cart = [];
          session.deliveryQuote = null;
          session.pricing = null;
          session.transactionId = null;
          session.restaurantOrderId = null;
          await this.saveSession(waId, session);
          return {
            text: `❌ Your order request was cancelled. No payment was taken.\n\n${cancelled.restaurantName} has been notified.`,
            outbound: cancelled.ownerPhone ? [{
              to: cancelled.ownerPhone,
              ref: cancelled.order.order_id,
              text: `❌ *Customer cancelled order request*\n\nOrder: *${cancelled.order.order_id}*\nThe customer cancelled before restaurant acceptance. Do not prepare this order.`
            }] : []
          };
        }
        session.step = 'STATE_IDLE';
        session.cart = [];
        session.deliveryQuote = null;
        session.pricing = null;
        session.transactionId = null;
        session.restaurantOrderId = null;
        await this.saveSession(waId, session);
        return { text: '❌ Checkout cancelled. No payment was taken and no order was placed. What else can I help with?' };
      }

      if (buttonPayload.startsWith('add_')) {
        const itemId = buttonPayload.slice(4);
        const catalogue = await this.commerce.searchCatalog('');
        const item = catalogue.find(i => i.id === itemId);
        if (!item || item.priceStatus !== 'OWNER_CONFIRMED' ||
            !Number.isSafeInteger(item.priceCents) || item.priceCents <= 0 ||
            !item.storeId || !item.pickupAddress) {
          return { text: 'That menu item is no longer verified or available. Please refresh the restaurant menu.' };
        }
        const cart = Array.isArray(session.cart) ? session.cart : [];
        if (cart.length && cart[0].storeId !== item.storeId) {
          return { text: 'One delivery basket can contain items from one restaurant only. Finish or clear your current basket before choosing another restaurant.' };
        }
        if (cart.some(existing => existing.id === item.id)) {
          return { text: 'That item is already in your basket. Choose another item or continue to delivery.' };
        }
        if (cart.length >= 20) return { text: 'This basket has reached its 20-item limit. Continue to delivery or start a separate order.' };
        cart.push(item);
        session.cart = cart;
        session.step = 'STATE_CART_REVIEW';
        session.deliveryQuote = null; session.pricing = null; session.transactionId = null;
        await this.saveSession(waId, session);
        return this.uiBuilder.renderCartScreen({
          items: cart, goodsSubtotalCents: cart.reduce((sum, entry) => sum + entry.priceCents, 0)
        });
      }

      if (buttonPayload === 'proceed_delivery' || (/^checkout basket$/i.test(String(text || '').trim()) && verifiedSelectionOwner === 'food-order-checkout')) {
        const cart = Array.isArray(session.cart) ? session.cart : [];
        const storeId = cart[0]?.storeId;
        if (!cart.length || cart.length > 20 || cart.some(item =>
          item?.storeId !== storeId || item.priceStatus !== 'OWNER_CONFIRMED' ||
          !Number.isSafeInteger(item.priceCents) || item.priceCents <= 0 ||
          item.pickupAddress !== cart[0].pickupAddress)) {
          return { text: 'Your basket is empty or contains unverified/mixed-restaurant items. Nothing has been ordered or paid. Please rebuild it.' };
        }
        if (!session.activeAddress && !userProfile.address) {
          session.step = 'AWAITING_NEW_ADDRESS';
          await this.saveSession(waId, session);
          return { text: 'What is the full delivery address, including street or building, suburb and city?' };
        }
        session.step = 'AWAITING_NEW_ADDRESS';
        const address = String(session.activeAddress || userProfile.address || '').trim();
        if (address.length < 8 || address.length > 240 || /^saved location$/i.test(address)) {
          await this.saveSession(waId, session);
          return { text: 'Please send the full delivery address, including street or building, suburb and city.' };
        }
        const subtotal = cart.reduce((sum, item) => sum + item.priceCents, 0);
        const quotes = await this.transport.getQuotes({
          pickupLocation: cart[0].pickupAddress, dropoffLocation: address, items: cart
        });
        if (!quotes.cheapestQuote?.isLive) {
          session.deliveryQuote = null; session.pricing = null;
          await this.saveSession(waId, session);
          return { text: 'A verified live courier quote is not available for this route. No order or payment has been created.' };
        }
        const pricing = calculateFoodDeliveryPrice({ foodSubtotalCents: subtotal, courierQuoteCents: quotes.cheapestQuote.rawQuoteCents });
        const txId = `food-${crypto.randomUUID()}`;
        session.deliveryQuote = quotes.cheapestQuote; session.pricing = pricing;
        session.transactionId = txId; session.activeAddress = address;
        session.step = 'STATE_AWAITING_APPROVAL';
        await this.saveSession(waId, session);
        return this.uiBuilder.renderOneTapCheckoutScreen({
          storeName: cart[0].storeName, itemName: cart.map(item => item.name).join(', '),
          itemPriceCents: subtotal, vehicleClass: quotes.requiredVehicleClass,
          providerName: quotes.cheapestQuote.providerName, transportCostCents: quotes.cheapestQuote.rawQuoteCents,
          totalCustomerPaysCents: pricing.customerTotalCents, deliveryAddress: address, transactionId: txId
        });
      }
    }
    // Business Agent Conversational Interview Steps
    if (session.businessStep === 'AWAITING_BIZ_NAME' && verifiedSelectionOwner === 'business-agent-setup') {
      const bizName = String(text || '').trim();
      if (bizName.length < 2 || bizName.length > 120) return { text: 'Please provide a business name between 2 and 120 characters.' };
      session.businessName = bizName;
      session.businessStep = 'AWAITING_BIZ_SERVICES';
      await this.saveSession(waId, session);
      return {
        text: `💼 *${bizName}*\n\nWhat main products or services do you offer? Include prices only where you know them. Nothing will be published until you review it.`
      };
    }

    if (session.businessStep === 'AWAITING_BIZ_SERVICES' && verifiedSelectionOwner === 'business-agent-setup') {
      const servicesText = String(text || '').trim();
      if (servicesText.length < 3 || servicesText.length > 2000) return { text: 'Please describe the products or services in 3–2,000 characters.' };
      session.businessServices = servicesText;
      session.businessStep = 'AWAITING_BIZ_REVIEW';
      await this.saveSession(waId, session);
      return {
        text: `Please review your business profile:\n\n*Business:* ${session.businessName}\n*Products/services:* ${servicesText}\n\nReply *PUBLISH* to make this profile discoverable, or *CANCEL* to discard it. Nothing is published yet.`
      };
    }

    if (session.businessStep === 'AWAITING_BIZ_REVIEW' && verifiedSelectionOwner === 'business-agent-setup') {
      const decision = String(text || '').trim().toUpperCase();
      if (decision === 'CANCEL') {
        session.businessStep = null;
        session.businessAgentDraftId = null;
        session.businessName = null;
        session.businessServices = null;
        await this.saveSession(waId, session);
        return { text: 'Business profile setup cancelled. Nothing was published.' };
      }
      if (decision !== 'PUBLISH') return { text: 'Please reply PUBLISH to publish this exact preview, or CANCEL to discard it. Nothing has been published.' };
      const draftId = session.businessAgentDraftId;
      if (!draftId || !session.businessName || !session.businessServices) {
        return { text: 'The business profile preview is incomplete. Nothing has been published; please restart the setup.' };
      }
      this.agentFactory.collectData(draftId, {
        catalog: [{ name: session.businessServices }]
      });
      const activeAgent = this.agentFactory.activate(draftId);
      const businessName = session.businessName;
      session.businessStep = null;
      session.businessAgentDraftId = null;
      session.businessServices = null;
      await this.saveSession(waId, session);
      return {
        text: `🎉 *Your Business Agent is published.*\n\n*Business:* ${businessName}\n*Agent ID:* ${activeAgent.id}\n\nThe profile is now discoverable. Any prices or services should be kept accurate and up to date.`
      };
    }

    // Flight-specific handling is allowed only after Core 2.0 classifies a travel request.
    const coreTravelRequest = this._lastAiInterpretation?.text === String(text) &&
      this._lastAiInterpretation.result?.ok === true &&
      (this._lastAiInterpretation.result.interpretation?.tasks || []).some(task =>
        task.intent === 'TRAVEL_BOOKING' && Number(task.confidence) >= 0.6 &&
        typeof task.evidence === 'string' && task.evidence.trim()
      );
    if (coreTravelRequest && (lowerText.includes('flight') || lowerText.includes('flysafair') || lowerText.includes('fly to') || lowerText.includes('book flight') || lowerText.includes('airlink'))) {
      if (!this.flightsLive) return { text: FLIGHTS_NOT_LIVE_TEXT };
      let destinationCode = 'CPT';
      if (lowerText.includes('durban') || lowerText.includes('dur')) destinationCode = 'DUR';
      if (lowerText.includes('skukuza') || lowerText.includes('szk') || lowerText.includes('kruger')) destinationCode = 'SZK';
      if (lowerText.includes('hoedspruit') || lowerText.includes('hds')) destinationCode = 'HDS';

      const flight = await this.tripManager.searchMultiAirlineFlights({ origin: 'JNB', destination: destinationCode });
      session.pendingFlight = flight;
      await this.saveSession(waId, session);

      const config = await getPricingConfig(this.db);
      return this.uiBuilder.renderFlightOptionsScreen({
        flight,
        feeCents: config.CONCIERGE_FLIGHT_FEE_CENTS || 35000
      });
    }

    // Pending Composite Text Continuation after Age Verification (e.g. User submitted 13-digit RSA ID)
    if (session.pendingCompositeText && verifiedSelectionOwner === 'age-verification' && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) {
        return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      }
      let prof = await this.onboardingEngine.getUserProfile(waId);
      if (prof) {
        prof.rsaIdVerified = true;
        await this.onboardingEngine.saveUserProfile(waId, prof);
      }

      session.pendingCompositeText = null;
      await this.saveSession(waId, session);
      return {
        text: 'Age verification is complete. Please resend the request you want me to continue so I can interpret that request through the normal AI gate. No purchase, booking or external action has been started.'
      };
    }

    // 5c. Proactive Clarification Intercept for Vague Product Queries
    const isVagueProductQuery = (txt) => {
      const lower = txt.toLowerCase().trim();
      const vaguePatterns = [
        'headphones', 'sony headphones', 'shoes', 'tv', 'television', 'laptop', 'fridge',
        'blender', 'couch', 'phone', 'smartphone', 'watch', 'sneakers', 'microwave'
      ];
      const hasVagueMatch = vaguePatterns.some(p => lower.includes(p));
      const hasSpecificDetails = lower.includes('from') || lower.includes('model') || lower.includes('under r') || lower.includes('new') || lower.includes('used') || lower.includes('refurbished');
      return hasVagueMatch && !hasSpecificDetails;
    };

    const coreShoppingRequest = this._lastAiInterpretation?.text === String(text) &&
      this._lastAiInterpretation.result?.ok === true &&
      (this._lastAiInterpretation.result.interpretation?.tasks || []).some(task =>
        ['RETAIL_SHOPPING', 'FOOD_GROCERY_ORDER'].includes(task.intent) &&
        Number(task.confidence) >= 0.6 &&
        typeof task.evidence === 'string' && task.evidence.trim()
      );
    if (coreShoppingRequest && isVagueProductQuery(text)) {
      session.step = 'AWAITING_PROACTIVE_CLARIFICATION';
      session.vagueQuery = text;
      await this.saveSession(waId, session);

      return this.uiBuilder.renderProactiveClarificationScreen({
        query: text,
        productCategory: 'Electronics / Retail'
      });
    }

    if (session.step === 'AWAITING_PROACTIVE_CLARIFICATION' && verifiedSelectionOwner !== 'proactive-product-clarification') {
      return { text: 'I could not verify that this message answers the saved product question. Your previous request is unchanged.' };
    }
    if (session.step === 'AWAITING_PROACTIVE_CLARIFICATION') {
      session.step = 'STATE_IDLE';
      const originalQuery = session.vagueQuery || 'Item';
      await this.saveSession(waId, session);

      const items = await this.commerce.searchCatalog(originalQuery);
      const matchedItem = items[0];
      if (!matchedItem) {
        return { text: 'I could not find a verified listing for that item. I will not invent a product or price. Tell me the exact item or choose something from a connected menu.' };
      }

      const quotes = await this.transport.getQuotes({ pickupLocation: matchedItem.pickupAddress, dropoffLocation: session.activeAddress || userProfile.address, distanceKm: 5, items: [matchedItem] });
      if (!quotes.cheapestQuote?.isLive) {
        return { text: 'I found the item, but a verified live courier quote is not available yet. I will not invent a delivery fee or show a payable total. No order has been placed.' };
      }
      const config = await getPricingConfig(this.db);
      const pricing = calculatePricing({
        intentMode: 'BUY_PLUS_DELIVER',
        goodsSubtotalCents: matchedItem.priceCents,
        rawTransportQuoteCents: quotes.cheapestQuote.rawQuoteCents,
        config
      });

      const txId = `food-${crypto.randomUUID()}`;
      session.cart = [matchedItem];
      session.deliveryQuote = quotes.cheapestQuote;
      session.pricing = pricing;
      session.transactionId = txId;
      session.activeAddress = session.activeAddress || userProfile.address || 'Saved Location';
      session.step = 'STATE_AWAITING_APPROVAL';
      await this.saveSession(waId, session);

      return this.uiBuilder.renderOneTapCheckoutScreen({
        storeName: matchedItem.storeName || 'Partner Store',
        itemName: matchedItem.name,
        itemPriceCents: matchedItem.priceCents,
        vehicleClass: quotes.requiredVehicleClass,
        providerName: quotes.cheapestQuote.providerName,
        transportCostCents: quotes.cheapestQuote.rawQuoteCents,
        totalCustomerPaysCents: pricing.totalCustomerPaysCents,
        deliveryAddress: session.activeAddress,
        transactionId: txId
      });
    }

    // Pending Composite Text Continuation after Age Verification
    // Never replay saved free text on an unrelated inbound message.
    // Age-gate continuation is handled only by the explicit 13-digit verification branch above.

    // Add independently grounded work to an existing task list without disturbing its active task.
    const addRequest = !buttonPayload && text.match(/^add request\s*:\s*(.+)$/i);
    if (addRequest && gateInterpretation?.ok) {
      try {
        const additions = buildOrchestrationTasks(gateInterpretation);
        if (!additions.length) return { text: 'I could not identify a clear, grounded task in that request. Nothing has been added. Please describe the task more clearly.' };
        const existing = session.pendingOrchestration || { version: 1, tasks: [], status: 'AWAITING_TASK_SELECTION', createdAt: Date.now() };
        const nextId = existing.tasks.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
        const appended = additions.slice(0, Math.max(0, 12 - existing.tasks.length)).map((item, index) => ({ ...item, id: nextId + index }));
        if (!appended.length) return { text: 'Your task list already has its 12-task limit. Finish or clear some tasks before adding more.' };
        existing.tasks.push(...appended);
        existing.updatedAt = Date.now();
        if (!existing.activeTaskId) existing.status = 'AWAITING_TASK_SELECTION';
        session.pendingOrchestration = existing;
        await this.saveSession(waId, session);
        return { text: `Added ${appended.length} task${appended.length === 1 ? '' : 's'} to your saved list.\n\n${formatOrchestrationStatus(existing)}`, type: 'UNIVERSAL_TASKS_UPDATED' };
      } catch (_) {
        return { text: 'I could not safely read that additional request just now. Your existing task list is unchanged.' };
      }
    }

    // Universal orchestration controls. These are session commands, not inferred service actions.
    const taskPlan = session.pendingOrchestration;
    if (!buttonPayload && taskPlan?.tasks?.length &&
        verifiedSelectionOwner === 'multi-task-orchestration') {
      if (/^(?:my tasks|show tasks|task list|show my tasks|list tasks)[.! ]*$/i.test(text)) {
        return { text: formatOrchestrationStatus(taskPlan), type: 'UNIVERSAL_TASK_STATUS' };
      }
      if (/^(?:cancel plan|cancel tasks|clear plan)$/i.test(text)) {
        session.pendingOrchestration = null;
        await this.saveSession(waId, session);
        return { text: 'Your mrAI task list has been cleared. No external action was taken by clearing it.' };
      }
      if (/^(?:pause task|pause current task)[.! ]*$/i.test(text)) {
        const active = taskPlan.tasks.find((item) => item.id === taskPlan.activeTaskId);
        if (!active) return { text: 'There is no active task to pause. Reply with a task number to start one.' };
        active.status = 'PAUSED'; active.updatedAt = Date.now();
        taskPlan.activeTaskId = null; taskPlan.status = 'AWAITING_TASK_SELECTION';
        await this.saveSession(waId, session);
        return { text: `Paused *Task ${active.id}: ${active.summary}*. Your progress and remaining tasks are saved. Reply with its number to resume.` };
      }
      const done = text.match(/^(?:mark )?task\s+(\d{1,2})\s+(?:done|complete|completed)[.! ]*$/i);
      if (done) {
        const item = taskPlan.tasks.find((entry) => entry.id === Number(done[1]));
        if (!item) return { text: 'That task number is not on your list.' };
        item.status = 'USER_CONFIRMED_COMPLETE'; item.userConfirmedAt = Date.now(); item.updatedAt = Date.now();
        if (taskPlan.activeTaskId === item.id) taskPlan.activeTaskId = null;
        taskPlan.status = taskPlan.tasks.some((entry) => ['PENDING','ACTIVE','PAUSED'].includes(entry.status)) ? 'IN_PROGRESS' : 'USER_CONFIRMED_COMPLETE';
        await this.saveSession(waId, session);
        return { text: `Noted. *Task ${item.id}* is marked complete based on your confirmation. I have not independently verified the outcome.\n\n${formatOrchestrationStatus(taskPlan)}` };
      }
      const nextCommand = /^(?:next task|start next task)[.! ]*$/i.test(text);
      const selectedId = nextCommand
        ? taskPlan.tasks.find((item) => item.status === 'PENDING' || item.status === 'PAUSED')?.id
        : parseTaskSelectionCommand(text);
      if (nextCommand && !selectedId) return { text: 'There are no waiting tasks. Send *my tasks* to review the list.' };
      if (selectedId !== null) {
        const item = taskPlan.tasks.find((entry) => entry.id === selectedId);
        if (!item) return { text: 'That task number is not on your list. Reply with one of the numbers shown.' };
        if (item.status === 'USER_CONFIRMED_COMPLETE' || item.status === 'CANCELLED') return { text: 'That task is no longer waiting. Send *my tasks* to see the current list.' };
        if (item.route?.dispatch === 'DESTINATION_CLARIFICATION') {
          const candidates = item.route.candidates || item.destinationOptions || [];
          session.pendingDestinationClarification = { taskId: item.id, candidates };
          await this.saveSession(waId, session);
          const options = candidates.map((candidate, index) => `${index + 1}. ${candidate.label}`).join('\n');
          return { text: `Before I start *Task ${item.id}*, I need to confirm the destination. Your request matches more than one service:\n\n${options}\n\nReply with the number or exact service name. Nothing has started.` };
        }
        const restartSelected = /^restart\s+task\s+\d{1,2}[.! ]*$/i.test(text);
        if (item.status === 'PREPARATION_READY' && !restartSelected && item.route?.dispatch === 'HEAVYWEIGHT_GUIDE') {
          const guide = getHeavyweightGuide(item.destinationId || item.route.destinationId);
          const answers = item.preparedAnswers || {};
          const summary = guide?.steps?.map((step) => `• *${step.key.replace(/[A-Z]/g, (letter) => ' ' + letter).replace(/^./, (letter) => letter.toUpperCase())}:* ${answers[step.key] || 'Not provided'}`).join('\n') || item.preparedSummary || 'Your preparation answers are saved.';
          return {
            text: `*Task ${item.id}: ${item.summary} — preparation saved*\n\n${summary}\n\n${guide ? `*Next step:* ${guide.nextStep}` : 'Your preparation details are saved.'}\n\nReply *RESTART TASK ${item.id}* if you want to redo the questions, or *my tasks* to return to your list.`
          };
        }
        if (restartSelected && item.status === 'PREPARATION_READY') {
          delete item.preparedAnswers;
          delete item.preparedSummary;
          delete item.preparedAt;
          item.status = 'PAUSED';
        }
        const previous = taskPlan.tasks.find((entry) => entry.id === taskPlan.activeTaskId && entry.id !== item.id);
        if (previous) { previous.status = 'PAUSED'; previous.updatedAt = Date.now(); }
        item.status = 'ACTIVE'; item.startedAt = item.startedAt || Date.now(); item.updatedAt = Date.now();
        taskPlan.activeTaskId = item.id; taskPlan.status = 'IN_PROGRESS';
        if (!item.route || !item.route.dispatch) {
          item.status = 'PAUSED'; taskPlan.activeTaskId = null; taskPlan.status = 'AWAITING_TASK_SELECTION';
          await this.saveSession(waId, session);
          return { text: 'I cannot safely connect that task to an execution pathway yet. It remains saved and has not been started.' };
        }
        session.orchestrationDispatch = { taskId: item.id, intent: item.intent, dispatch: item.route.dispatch, ruleBookId: item.route.ruleBookId || null, destinationId: item.route.destinationId || item.destinationId || null, summary: item.summary, evidence: item.evidence, entities: item.entities || {} };
        await this.saveSession(waId, session);
        const result = await this.handleIncomingMessage(waId, text, null, null);
        return result && typeof result.text === 'string'
          ? { ...result, text: `🎼 *Task ${item.id}: ${item.summary}*\n\n${result.text}\n\n_(Your other tasks are saved. Say *my tasks* to review them.)_` }
          : result;
      }
    }

    // Interpret a new request only when no task is currently active; never overwrite parked work.
    if (!buttonPayload && !taskPlan?.activeTaskId && gateInterpretation?.ok && text.length > 3) {
      try {
        const ai = gateInterpretation;
        if (ai?.ok) {
          const incomingTasks = buildOrchestrationTasks(ai.interpretation);
          if (incomingTasks.length === 1) {
            const incomingTask = incomingTasks[0];
            if (incomingTask.route?.dispatch === 'DESTINATION_CLARIFICATION') {
              const candidates = incomingTask.route.candidates || [];
              session.pendingOrchestration = { version: 1, tasks: [incomingTask], status: 'AWAITING_TASK_SELECTION', createdAt: Date.now() };
              session.pendingDestinationClarification = { taskId: incomingTask.id, candidates };
              await this.saveSession(waId, session);
              const options = candidates.map((candidate, index) => `${index + 1}. ${candidate.label}`).join('\\n');
              return { text: `I can help identify the right legal pathway, but first I need to know what kind of help you need:\\n\\n${options}\\n\\nReply with a number or service name. Nothing has started.` };
            }
            if (incomingTask.intent === 'BUSINESS_HELP' &&
                !['QUOTE_FLOW', 'TRADES_QUOTE_FLOW'].includes(incomingTask.route?.dispatch)) {
              session.pendingBusinessOperationClarification = {
                taskId: incomingTask.id,
                evidence: incomingTask.evidence,
                createdAt: Date.now()
              };
              await this.saveSession(waId, session);
              return { text: 'What would you like to prepare: a general quote, a trades quote, an invoice, or something else?' };
            }
            if (['QUOTE_FLOW', 'TRADES_QUOTE_FLOW'].includes(incomingTask.route?.dispatch) && !orchestrationDispatch) {
              session.orchestrationDispatch = {
                taskId: incomingTask.id, intent: incomingTask.intent,
                evidence: incomingTask.evidence, entities: incomingTask.entities || {},
                dispatch: incomingTask.route.dispatch,
                destinationId: incomingTask.route.destinationId || null
              };
              await this.saveSession(waId, session);
              return await this.handleIncomingMessage(waId, text, null, null);
            }
          }
          const plan = buildOrchestrationPlan(ai.interpretation);
          if (plan) {
            if (taskPlan?.tasks?.some((item) => ['PENDING','ACTIVE','PAUSED'].includes(item.status))) return { text: 'You already have saved tasks. Reply with a task number or *my tasks* to continue them. Use *add request: ...* to add more work without losing this list.' };
            session.pendingOrchestration = { ...plan, createdAt: Date.now() };
            await this.saveSession(waId, session);
            return { text: formatOrchestrationPlan(plan), type: 'UNIVERSAL_TASK_PLAN' };
          }
        }
      } catch (_) { this._lastAiInterpretation = { text, result: null }; }
    }

    // 5d. Heavyweight Request & Rule Book Render Dispatcher Intercept
    const heavyweightMatch = this.processHeavyweightRuleBookRequest(waId, text, session, userProfile);
    if (heavyweightMatch) {
      // Completed packs enter the shared execution ledger. SUBMIT is a separate
      // approval step; provider completion still requires verifiable provider proof.
      if (heavyweightMatch.type === 'HEAVYWEIGHT_GUIDE' &&
          /preparation summary/i.test(String(heavyweightMatch.text || '')) &&
          !session.pendingAgentExecution && this.db) {
        const journey = session.lastCompletedHeavyweightJourney || null;
        const destinationId = journey?.destinationId ||
          session.pendingOrchestration?.tasks?.find((task) => task.status === 'PREPARATION_READY' && task.preparedAt)?.destinationId;
        const guide = destinationId ? getHeavyweightGuide(destinationId) : null;
        const task = session.pendingOrchestration?.tasks?.find((item) => item.id === journey?.orchestrationTaskId);
        const answers = journey?.answers || task?.preparedAnswers || {};
        if (destinationId) {
          const prepared = await this.executionEngine.prepare({
            actorId: waId,
            destination: destinationId,
            action: 'SUBMIT_OR_LODGE',
            payload: {
              destinationId, answers,
              preparedSummary: String(heavyweightMatch.text || ''),
              officialUrl: guide?.officialUrl || null,
              orchestrationTaskId: journey?.orchestrationTaskId || task?.id || null
            },
            summary: `User-reviewed ${destinationId} submission pack`
          });
          if (prepared.success) {
            session.pendingAgentExecution = {
              executionId: prepared.executionId,
              payloadHash: prepared.payloadHash,
              destinationId,
              expiresAt: prepared.expiresAt
            };
            if (task) {
              task.executionId = prepared.executionId;
              task.submissionStatus = 'AWAITING_USER_APPROVAL';
              task.updatedAt = Date.now();
            }
            delete session.lastCompletedHeavyweightJourney;
            heavyweightMatch.text += '\n\n*Next: authorise submission*\nReview the preparation summary above. If everything is correct, reply *SUBMIT* within 10 minutes. If no verified authority connection exists, I will tell you plainly and nothing will be sent.';
          }
        }
      }
      await this.saveSession(waId, session);
      // Rule-book matches are internal data objects with no message text; render them honestly.
      const rendered = heavyweightMatch.text ? heavyweightMatch.text : renderRuleBook(heavyweightMatch);
      if (rendered) return { ...heavyweightMatch, text: rendered };
    }

    // Legacy session dispatch is subordinate to the universal front-door task.
    // Raw words such as "hotel", "rates" or "KFC" cannot select another service.
    const maskedText = this.scamEngine.maskOffPlatformContacts(text);
    const hasTaskIntent = (...intents) => groundedIntents.some(task => intents.includes(task.intent));
    const intentMode = hasTaskIntent('BUSINESS_HELP') ? INTENT_MODES.BUSINESS_AGENCY_REQUEST
      : hasTaskIntent('HEALTH_REFERRAL', 'LEGAL_HELP', 'INSURANCE') ? INTENT_MODES.SERVICE_REFERRAL
      : hasTaskIntent('SELL_ITEM') ? INTENT_MODES.A2A_SELL
      : hasTaskIntent('CV_REQUEST', 'GOV_APPLICATION') ? INTENT_MODES.EMPLOYMENT_PACK
      : null;

    // Travel can only be selected by a grounded TRAVEL_BOOKING task.
    if (hasTaskIntent('TRAVEL_BOOKING')) {
      const travelRes = await this.saStack.queryAmadeusTravel({ origin: null, destination: null, hotelCity: null });
      if (!travelRes.executed) {
        return {
          text: "✈️ I can help organise flights, accommodation and car hire, but live travel-provider search is not connected yet. I will not invent prices, hotels or availability. Tell me your origin, destination and travel dates and I can prepare the search details."
        };
      }
    }

    // Career tools may use deterministic profile rendering only after the universal gate
    // classifies the request as job seeking or a CV operation.
    const careerTaskAuthorized = hasTaskIntent('JOB_SEEKING', 'CV_REQUEST');
    const careerCommand = String(text || '').trim();
    const careerProfile = {
      ...(userProfile.jobProfile || {}),
      ...(userProfile.cvExtras || {}),
      pendingDocuments: Array.isArray(userProfile.pendingDocuments) ? userProfile.pendingDocuments : [],
      fullName: userProfile.name || userProfile.fullName,
      phone: waId,
      location: userProfile.jobProfile?.locationAndTransport || userProfile.address
    };

    const screeningAnswerMatch = careerCommand.match(/^ANSWER APPLICATION QUESTION\s+(\d+)\s*:\s*([\s\S]+)$/i);
    const applicationPackAnswerAuthorized = groundedIntents.some(task => task.intent === 'APPLICATION_PACK_ANSWER');
    if (screeningAnswerMatch && applicationPackAnswerAuthorized &&
        verifiedSelectionOwner === 'application-pack-screening-questions') {
      if (!session.pendingApplicationPack) return { text: 'There is no active application pack. Send FIND JOBS, then PREPARE APPLICATION 1.' };
      const result = recordApplicationPackAnswer(session.pendingApplicationPack, screeningAnswerMatch[1], screeningAnswerMatch[2]);
      if (!result.success) {
        const reason = result.reason === 'QUESTION_NOT_FOUND' ? 'I cannot find that question number in this application pack.' :
          result.reason === 'ANSWER_TOO_LONG' ? 'Please keep each answer under 2,000 characters.' : 'Please provide an answer after the colon.';
        return { text: reason };
      }
      session.pendingApplicationPack = result.pack;
      await this.saveSession(waId, session);
      // Persist against the exact question text. ATS submission can use this only
      // when the employer's live field label matches exactly.
      const answeredQuestion = result.pack.screeningAnswers[Number(screeningAnswerMatch[1]) - 1];
      const answerLink = await this.employmentJourney.saveCandidateApplicationAnswer(
        waId, { kind: 'custom', fieldId: answeredQuestion.question }, screeningAnswerMatch[2]
      );
      return { text: 'Saved as *your answer*, not independently verified.\n\n' +
        (answerLink.success ? 'It is also available for an exact-label match to the employer form.\n\n' :
          'It remains in your application-pack draft but could not be linked to the candidate application record.\n\n') +
        (result.remainingQuestions ? result.remainingQuestions + ' screening question(s) still need your answers. Send *SHOW APPLICATION QUESTIONS* to review them.' :
          'All screening questions now have candidate-supplied answers. Review the full pack before any application is submitted.') +
        '\nNothing has been sent to the employer.' };
    }
    if (/^SHOW APPLICATION QUESTIONS$/i.test(careerCommand) &&
        ['application-pack-management', 'application-pack-screening-questions'].includes(verifiedSelectionOwner)) {
      const pack = session.pendingApplicationPack;
      if (!pack) return { text: 'There is no active application pack. Send FIND JOBS, then PREPARE APPLICATION 1.' };
      const questions = pack.screeningAnswers || [];
      return { text: questions.length ? '*EMPLOYER SCREENING QUESTIONS*\n\n' + questions.map((item) =>
        (item.index + 1) + '. ' + item.question + '\n' +
        (item.answer ? 'Your answer: ' + item.answer + ' [' + item.status + ']' : 'Answer needed: send *ANSWER APPLICATION QUESTION ' + (item.index + 1) + ': your answer*')
      ).join('\n\n') + '\n\nYour answers are drafts for your review. Nothing has been submitted.' :
        'This vacancy supplied no screening questions.' };
    }

    // Vacancy-specific application pack preview. This prepares material only;
    // the existing APPLY <reference> command remains the separate approval gate.
    const preparePackMatch = careerCommand.match(/^(?:PREPARE APPLICATION|APPLICATION PACK)\s+(\d+)$/i);
    if (preparePackMatch && careerTaskAuthorized) {
      const index = Number(preparePackMatch[1]) - 1;
      const vacancy = Array.isArray(session.jobSearchVacancies) ? session.jobSearchVacancies[index] : null;
      if (!vacancy) return { text: 'I cannot find that vacancy in your latest job-search results. Send FIND JOBS again, then choose a listed number.' };
      const savedScreening = await this.employmentJourney.getCandidateApplicationAnswers(waId);
      const packProfile = {
        ...careerProfile,
        leverAnswers: {
          ...(careerProfile.leverAnswers || {}),
          ...(savedScreening.success ? savedScreening.answers : {})
        },
        leverPersonalInformation: {
          ...(careerProfile.leverPersonalInformation || {}),
          ...(savedScreening.success ? savedScreening.personalInformation : {})
        },
        leverUrls: {
          ...(careerProfile.leverUrls || {}),
          ...(savedScreening.success ? savedScreening.urls : {})
        }
      };
      const pack = buildApplicationPack(packProfile, vacancy, {
        candidateId: 'candidate_' + String(waId).replace(/[^0-9]/g, ''),
        vacancyId: vacancy.vacancy_id,
        version: String(Date.now())
      });
      session.pendingApplicationPack = pack;
      await this.saveSession(waId, session);
      return { text: '📁 *APPLICATION PACK PREVIEW*\n\n*' + pack.vacancySnapshot.title + ' — ' + pack.vacancySnapshot.company + '*\nLocation: ' + (pack.vacancySnapshot.location || 'Not supplied') +
        '\nMatch evidence score: ' + pack.fit.score + '% (keyword screening aid only)' +
        '\n\n*CV preview*\n' + pack.cv.text.slice(0, 2600) +
        '\n\n*Cover letter*\n' + pack.coverLetter +
        (pack.screeningAnswers.length ? '\n\n*Employer screening questions*\n' + pack.screeningAnswers.map((item) => (item.index + 1) + '. ' + item.question + (item.answer ? '\nYour answer: ' + item.answer + ' [' + item.status + ']' : '\nAnswer needed: ANSWER APPLICATION QUESTION ' + (item.index + 1) + ': your answer')).join('\n\n') : '') +
        (pack.requiredDocuments.length ? '\n\n*Employer document checklist*\n' + pack.documentChecklist.map((item) =>
          (item.status === 'AVAILABLE_CANDIDATE_DOCUMENT' ? '✅ ' : '❗ ') + item.requirement +
          (item.fileName ? ' — ' + item.fileName + ' (stored privately; confirm before sharing)' : ' — missing')
        ).join('\n') : '') +
        (pack.missingCandidateInput.length ? '\n\n*Still needed from you*\n' + pack.missingCandidateInput.join('\n') : '\n\nNo missing profile fields detected by this checklist.') +
        '\n\nThis is a draft only. Nothing has been sent. Check every detail. To proceed, use the separate application reference shown in your job results and reply *APPLY MR-...* for that vacancy. If no reference is shown, the employer application page is available here: ' + (pack.vacancySnapshot.applicationUrl || 'not supplied') };
    }
    if (/^(?:CANCEL PACK|DISCARD APPLICATION PACK)$/i.test(careerCommand) &&
        ['application-pack-management', 'application-pack-screening-questions'].includes(verifiedSelectionOwner)) {
      session.pendingApplicationPack = null;
      await this.saveSession(waId, session);
      return { text: 'Your application-pack draft has been discarded. No application was submitted.' };
    }

    if (/^(my career profile|career profile|profile completeness)[\s!.?]*$/i.test(careerCommand)) {
      const report = buildProfessionalProfile(careerProfile);
      return { text: '👤 *Your career profile*\n\nCompleteness: *' + report.completeness + '%*\nTarget roles: ' + (report.profile.targetRoles.join(', ') || 'Not supplied') +
        '\nSkills recorded: ' + report.profile.skills.length + '\nWork-history entries: ' + report.profile.experience.length +
        '\nQualifications: ' + report.profile.education.length + '\n\n' +
        (report.missing.length ? 'Still needed: ' + report.missing.join(', ') + '.' : 'Your core profile is ready for CV tailoring.') +
        '\n\nI only use facts you provide.' };
    }
    const tailorMatch = careerCommand.match(/^(?:tailor my cv|create tailored cv|make tailored cv)(?:\s+for\s+(.+))?$/i);
    if (careerTaskAuthorized && tailorMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(tailorMatch[1] || careerProfile.targetRole || careerProfile.intent || '').trim();
      const cv = generateProfessionalCv(careerProfile, { vacancy: role ? { title: role } : null, version: role || 'master' });
      return { text: '📄 *TAILORED CV — ' + cv.targetRole + '*\n\n' + cv.text + '\n\n' +
        (cv.omittedSections.length ? 'Not yet supplied: ' + cv.omittedSections.join(', ') + '.\n' : '') +
        'Review every detail before sending. I have not invented missing information.' };
    }
    const letterMatch = careerCommand.match(/^(?:cover letter|write my cover letter|prepare cover letter)(?:\s+for\s+(.+))?$/i);
    if (careerTaskAuthorized && letterMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(letterMatch[1] || careerProfile.targetRole || careerProfile.intent || 'the advertised position').trim();
      return { text: '✉️ *COVER LETTER — ' + role + '*\n\n' + generateCoverLetter(careerProfile, { title: role }) +
        '\n\nReview and personalise this before submission.' };
    }
    const interviewMatch = careerCommand.match(/^(?:prepare me for interview|interview preparation|mock interview)(?:\s+for\s+(.+))?$/i);
    if (careerTaskAuthorized && interviewMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(interviewMatch[1] || careerProfile.targetRole || careerProfile.intent || 'your target role').trim();
      const prep = buildInterviewPrep(careerProfile, { title: role });
      return { text: '🎯 *INTERVIEW PREPARATION — ' + role + '*\n\n' +
        prep.questions.map((item, index) => (index + 1) + '. *' + item.question + '*\n   Your evidence: ' +
          (item.preparation.join(', ') || 'Add a real example from your experience.')).join('\n\n') + '\n\n' + prep.instruction };
    }

    // Employment Readiness Pack & Intent-First Job Seeker Onboarding Intent
    if (intentMode === INTENT_MODES.EMPLOYMENT_PACK || orchestrationDispatch?.dispatch === 'CV_BUILDER') {
      const cvRequestText = orchestrationDispatch?.dispatch === 'CV_BUILDER'
        ? String(orchestrationDispatch.evidence || text)
        : text;
      if (/z83|government job|apply for/i.test(cvRequestText)) {
        return { text: `📋 *Z83 / job applications*\n\nFilling in the official Z83 form is not switched on yet, so I won't pretend I did. What I can do right now is build your CV from your own answers. Say *make my cv*.` };
      }
      if (!hasJobProfile(userProfile)) {
        session.jobOnboardingActive = true;
        await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
        await this.saveSession(waId, session);
        return { text: `📄 I'll build your CV only from what you tell me, so I need a few answers first.\n\nWhat kind of work are you looking for? Tell me in your own words, like *cashier*, *driver with Code 10*, *I just finished matric*, or *I'm a BCom graduate*.` };
      }
      const needsExtras = !(userProfile.cvExtras && userProfile.cvExtras.experienceAndSkills);
      session.cvAwaiting = needsExtras;
      await this.saveSession(waId, session);
      const cv = buildCv({ name: userProfile.name, phone: waId, address: userProfile.address, jobProfile: userProfile.jobProfile, seekerType: userProfile.seekerType, extras: userProfile.cvExtras });
      return { text: needsExtras
        ? `${cv}\n\nThis CV only contains what you told me. To complete it, send me your *work history and skills* in your own words, or say *skip*.`
        : `${cv}\n\nThis CV only contains what you told me. PDF export is not switched on yet, so copy this text into a document.` };
    }

    // Job matching uses only current, source-verified vacancies in the employment registry.
    if (intentMode === INTENT_MODES.JOB_MATCHING) {
      const profile = userProfile.jobProfile || {};
      if (!hasJobProfile(userProfile)) {
        session.jobOnboardingActive = true;
        await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
        await this.saveSession(waId, session);
        return { text: `💼 Let's build your professional job-seeker profile first. What kind of work are you looking for?` };
      }
      let matches = { success: false, vacancies: [] };
      try { matches = await this.employmentJourney.findMatchingVacancies(profile, { limit: 10 }); } catch (_) {}
      if (!matches.success || !matches.vacancies.length) {
        return { text: `💼 *Your job search is ready.*\n\nI do not currently have a matching, current vacancy from a connected and verified source. I will not invent jobs, employers or salaries. Your profile and CV remain available while we wait for credible listings.` };
      }
      session.jobSearchVacancies = matches.vacancies;
      await this.saveSession(waId, session);
      let pending = { applications: [] };
      if (profile.applicationMandate === true) {
        try {
          await this.employmentJourney.startCandidateCampaign({ phone: waId, name: userProfile.name, profile });
          pending = await this.employmentJourney.getPendingApplications(waId);
        } catch (_) {}
      }
      const pendingByVacancy = new Map((pending.applications || []).map((a) => [a.title + '|' + a.company_name, a]));
      const items = matches.vacancies.map((v, i) => {
        const salary = v.salary_min_cents == null && v.salary_max_cents == null ? 'Salary not supplied' :
          `R${v.salary_min_cents == null ? '?' : Math.round(v.salary_min_cents / 100)}–R${v.salary_max_cents == null ? '?' : Math.round(v.salary_max_cents / 100)}`;
        const app = pendingByVacancy.get(v.title + '|' + v.company_name);
        return `${i + 1}. *${v.title}* — ${v.company_name}, ${v.location}\n   ${salary} | Source: ${v.source_name}${v.application_url ? `\n   ${v.application_url}` : ''}${app ? `\n   Ref: *${app.application_ref}* — reply *APPLY ${app.application_ref}* to approve this one, or *SKIP ${app.application_ref}*.` : ''}`;
      });
      return { text: `💼 *Verified job opportunities matching your profile*\n\n${items.join('\n\n')}\n\nEvery application requires your separate YES. A match is not an application, and nothing is sent automatically.` };
    }

    // EXPLICIT BUSINESS AGENT CREATION REQUEST:
    if (intentMode === INTENT_MODES.BUSINESS_AGENCY_REQUEST) {
      return {
        text: `💼 *myAI™ Business AI Employee*\n` +
          `───────────────\n\n` +
          `I can build a dedicated *Business Agent* customized specifically for your business!\n\n` +
          `*Your Business AI Employee includes:*\n` +
          `• 📊 Basic Bookkeeping & Cash Flow summaries\n` +
          `• 🧾 Instant PDF Invoice & Quote Generation on WhatsApp\n` +
          `• 📋 Employer Records & CCMA-compliant employment contracts\n` +
          `• 🛒 24/7 Customer Query & Booking Management\n\n` +
          `*Subscription:* R180.00 / month (configurable)\n\n` +
          `Would you like me to assemble your Business Agent now?`,
        buttons: [
          { type: 'reply', reply: { id: 'start_business_bot', title: '🚀 Build My Business Bot' } },
          { type: 'reply', reply: { id: 'tap_cancel_biz', title: '❌ Not Right Now' } }
        ]
      };
    }

    // ADVICE PROHIBITION RULE INTERCEPT:
    if (intentMode === INTENT_MODES.SERVICE_REFERRAL) {
      return {
        text: `🏥 *Professional Service Referral Conduit*\n` +
          `───────────────\n\n` +
          `As your myAI™ Personal Agent, I do *not* provide direct medical, financial, or legal advice.\n\n` +
          `Instead, I can connect you directly with licensed, verified healthcare providers, registered financial advisors, or legal experts for a consultation!`
      };
    }

    if (intentMode === INTENT_MODES.A2A_SELL) {
      return {
        text: 'I understand that you want to sell an item. The verified seller-listing workflow is not available yet, so I cannot publish or create a listing. Nothing has been created or shared.'
      };
    }

    // Catalog access is available only to grounded commerce tasks. Unsupported
    // or unrelated requests must reach the AI response/clarification path, not
    // become a product search merely because the text contains a product word.
    const commerceTaskAuthorized = groundedIntents.some(task =>
      ['FOOD_GROCERY_ORDER', 'RETAIL_SHOPPING', 'GIFT_OR_DELIVERY_TO_OTHER'].includes(task.intent)
    );
    let items = commerceTaskAuthorized ? await this.commerce.searchCatalog(maskedText) : [];
    // Several asks in one message ("nandos and kfc pls"): answer what we have, say what we don't.
    if (commerceTaskAuthorized && items.length === 0) {
      const parts = String(maskedText).split(/\band\b|&|,|\+|\bplus\b|;/i)
        .map((p) => p.replace(/\b(pls|please|thanks|thank you)\b/gi, '').replace(/\s+/g, ' ').trim())
        .filter((p) => p.length > 1);
      if (parts.length > 1) {
        const found = [];
        const missing = [];
        for (const part of parts) {
          const res = await this.commerce.searchCatalog(part);
          if (res.length) found.push(...res); else missing.push(part);
        }
        if (found.length) {
          const seen = new Set();
          const uniq = found.filter((i) => (seen.has(i.id) ? false : seen.add(i.id)));
          session.cart = [];
          await this.saveSession(waId, session);
          const storeNames = [...new Set(uniq.map((i) => String(i.storeName || '').replace(/\s*\(via onecart\)/i, '').trim()).filter(Boolean))];
          const screen = this.uiBuilder.renderProductScreen({ storeName: storeNames.join(' & ') || 'Store', items: uniq });
          const note = missing.length ? `ℹ️ I don't have ${missing.map((m) => `"${m}"`).join(' or ')} yet, so here is what I can do:\n\n` : '';
          return { ...screen, text: note + (screen.text || '') };
        }
      }
    }
    if (items.length > 0) {
      const namedItem = items.find((i) => maskedText.toLowerCase().includes(i.name.toLowerCase()));
      if (!namedItem && items.length > 1) {
        session.cart = [];
        await this.saveSession(waId, session);
        return this.uiBuilder.renderProductScreen({ storeName: items[0].storeName || 'Store', items });
      }
      const explicitItem = items.find(i => maskedText.toLowerCase().includes(i.name.toLowerCase().substring(0, 4))) || items[0];

      if (!session.activeAddress && !userProfile.address) {
        session.cart = [explicitItem];
        session.step = 'AWAITING_NEW_ADDRESS';
        await this.saveSession(waId, session);
        return { text: `I found *${explicitItem.name}* at *${explicitItem.storeName}*. What is the full delivery address, including suburb and city?` };
      }

      const quotes = await this.transport.getQuotes({ pickupLocation: explicitItem.pickupAddress, dropoffLocation: session.activeAddress || userProfile.address, distanceKm: 5, items: [explicitItem] });
      if (!quotes.cheapestQuote?.isLive) {
        return { text: `I can help you choose, but live restaurant pricing and courier booking are not connected yet. I won't show you a made-up delivery price or take payment. Please try again when live checkout is available.` };
      }
      const pricing = calculateFoodDeliveryPrice({
        foodSubtotalCents: explicitItem.priceCents,
        courierQuoteCents: quotes.cheapestQuote.rawQuoteCents
      });

      const txId = `food-${crypto.randomUUID()}`;
      session.cart = [explicitItem];
      session.deliveryQuote = quotes.cheapestQuote;
      session.pricing = pricing;
      session.transactionId = txId;
      session.activeAddress = session.activeAddress || userProfile.address || 'Saved Location';
      session.step = 'STATE_AWAITING_APPROVAL';
      await this.saveSession(waId, session);

      return this.uiBuilder.renderOneTapCheckoutScreen({
        storeName: explicitItem.storeName || 'Partner Store',
        itemName: explicitItem.name,
        itemPriceCents: explicitItem.priceCents,
        vehicleClass: quotes.requiredVehicleClass,
        providerName: quotes.cheapestQuote.providerName,
        transportCostCents: quotes.cheapestQuote.rawQuoteCents,
        totalCustomerPaysCents: pricing.totalCustomerPaysCents,
        deliveryAddress: session.activeAddress,
        transactionId: txId
      });
    }

    // AI-assisted fallback: only when nothing deterministic matched. Never replaces a normal answer.
    if (!buttonPayload && String(text).trim().length > 2) {
      try {
        const cached = this._lastAiInterpretation?.text === text ? this._lastAiInterpretation.result : null;
        const ai = gateInterpretation?.ok ? gateInterpretation : cached;
        this._lastAiInterpretation = null;
        if (ai && ai.ok) {
          // A single grounded request must reach its real deterministic handler too.
          // Previously only multi-request messages entered orchestration; single job/CV,
          // trades and travel requests could fall through to a generic AI reply.
          const groundedTasks = buildOrchestrationTasks(ai.interpretation);
          if (groundedTasks.length === 1) {
            const task = groundedTasks[0];
            const dispatch = task.route?.dispatch;
            const executableDispatches = new Set([
              'JOB_SEEKER_ONBOARDING',
              'CV_BUILDER',
              'NSFAS_FLOW',
              'TRADES_QUOTE_FLOW',
              'QUOTE_FLOW',
              'TRADES_PROVIDER_SEARCH_UNAVAILABLE',
              'TRAVEL_UNAVAILABLE'
            ]);
            if (dispatch && executableDispatches.has(dispatch) && !orchestrationDispatch) {
              session.orchestrationDispatch = {
                taskId: task.id,
                intent: task.intent,
                evidence: task.evidence,
                entities: task.entities || {},
                dispatch,
                ruleBookId: task.route.ruleBookId || null,
                destinationId: task.route.destinationId || task.destinationId || null
              };
              await this.saveSession(waId, session);
              return await this.handleIncomingMessage(waId, text, null, null);
            }
          }

          const foodPreferenceUpdate = commerceTaskAuthorized ? extractFoodPreferences(text, userProfile.foodPreferences || {}) : null;
          if (foodPreferenceUpdate) userProfile = await this.onboardingEngine.saveUserProfile(waId, { foodPreferences: foodPreferenceUpdate });
          const composed = await composeReply({ interpretation: ai.interpretation, name: userProfile.name, profile: userProfile, searchCatalog: async (q) => { if (!commerceTaskAuthorized) return []; const matches = await this.commerce.searchCatalog(q); return session.foodRecommendationBudgetCents ? matches.filter((item) => Number(item.priceCents) <= session.foodRecommendationBudgetCents) : matches; } });
          if (composed && composed.kind === 'CATALOG') {
            session.cart = [];
            await this.saveSession(waId, session);
            const names = [...new Set(composed.items.map((x) => String(x.storeName || '').replace(/\s*\(via onecart\)/i, '').trim()).filter(Boolean))];
            const screen = this.uiBuilder.renderProductScreen({ storeName: names.join(' & ') || 'Store', items: composed.items });
            return { ...screen, text: composed.noteText + (screen.text || '') };
          }
          if (composed && composed.text) {
            if (/roughly what is your budget/i.test(composed.text) && ai.interpretation.tasks.some((t) => t.intent === 'FOOD_GROCERY_ORDER')) {
              session.foodRecommendationPending = true;
              session.foodRecommendationAwaitingFoodType = false;
              await this.saveSession(waId, session);
            }
            return { text: composed.text };
          }
        }
      } catch (_) { /* fall through to the normal message */ }
    }
    if (/^\s*(yes|y|no|n|confirm|approve)\s*[.!]?\s*$/i.test(String(text))) return { text: `There is nothing waiting for your answer right now. 👍 What can I help you with, ${userProfile.name}?` };
    return { text: `I hear you, but I haven't yet matched that request to a verified mrAI service. I won't guess, send you to the wrong service, or pretend anything has been done. Please tell me a little more about what outcome you want, and I'll identify the right available pathway.` };
  }
}
