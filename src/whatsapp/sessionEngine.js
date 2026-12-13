import { INTENT_MODES } from '../lib/router.js';
import { AgentSelfAwareness } from '../agents/selfAwareness.js';
import { calculatePricing, getPricingConfig } from '../lib/pricing.js';
import { CommerceAggregator } from '../commerce/aggregator.js';
import { CLICK_COLLECT_BRANDS } from '../commerce/publicClickCollect.js';
import { calculateFoodDeliveryPrice } from '../commerce/foodPricing.js';
import { TransportAggregator } from '../transport/aggregator.js';
import { buildUberRideDeepLink } from '../transport/uberDeepLink.js';
import { WhatsAppUIBuilder } from './uiBuilder.js';
import { ScamPreventionEngine } from '../trust/scamPrevention.js';
import { UserOnboardingEngine } from './onboarding.js';
import { erasePersonalAccount, createAccountErasureApproval, isAccountErasureApprovalValid } from '../privacy/accountErasure.js';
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
import { JobSeekerOnboardingEngine } from '../employment/jobOnboarding.js';
import { EmploymentJourneyEngine } from '../employment/journeyEngine.js';
import { submitEmployerRegistration } from '../employment/leverCredentials.js';
import { LeverApplicationAdapter } from '../employment/leverApplicationAdapter.js';
import { looksLikeGreeting, looksLikeNonAnswer, cleanName } from './onboarding.js';
import { renderRuleBook } from './ruleBookRender.js';
import { composeReply } from './aiReply.js';
import { buildOrchestrationTasks, formatOrchestrationPlan, formatOrchestrationStatus, INTENT_DESTINATIONS, INTENT_WHITELIST, parseTaskSelectionCommand } from '../intentLayer.js';
import { createInterpretationEnvelope, validateInterpretationEnvelope } from '../lib/interpretationEnvelope.js';
import { isProfessionalAdviceRequest, PROFESSIONAL_ADVICE_BLOCK_MESSAGE } from '../lib/professionalAdvicePolicy.js';
import { extractFoodPreferences } from '../commerce/foodPreferences.js';
import { startFlow, stepFlow, flowExpired, reask, looksLikeNewRequest } from '../lib/ruleBookEngine.js';
import { RULEBOOK_FLOW_REGISTRY } from '../lib/ruleBookRegistry.js';
import { getHeavyweightGuide } from '../lib/heavyweightGuides.js';
import { NSFAS } from '../lib/nsfasRuleBook.js';
import { QUOTE, summarise as summariseDoc } from '../lib/quoteRuleBook.js';
import { TRADES } from '../lib/tradesRuleBook.js';
import { extractTradesQuotePrefill } from '../lib/tradesIntent.js';
import { loadLedger, saveLedger, nextNumber, addDoc, owedText, listText, customersText, markPaid, customerMessage } from '../lib/bizLedger.js';
import { requestApproval, decide, normaliseZaNumber, audit } from '../lib/sentinelGate.js';
import { hashApprovalPayload, reserveActionApproval, releaseActionApproval } from '../lib/approvalLedger.js';
import { fastLane, titleName as prettyName } from '../lib/quoteRuleBook.js';
import { loadBizProfile, saveBizProfile, clearBizProfile, CLEAR_PROFILE_COMMAND } from '../lib/bizProfile.js';
// Flights stay OFF until a real airline feed is connected. The old search returned one invented offer for every request.
const FLIGHTS_NOT_LIVE_TEXT = `✈️ *Flights are not switched on yet.*\nI cannot search or book flights because no live airline connection is set up, and I will not show you a made-up flight or price.\n\nWhen it is switched on I will need: where from, where to, and the date.\n\nNothing has been searched, booked or paid.`;
const RULEBOOK_FLOWS = RULEBOOK_FLOW_REGISTRY;
const WORKSPACE_DRAFT_FIELDS = [
  'driveBrowseDraft', 'driveFolderDraft', 'driveManagementDraft', 'driveWriteDraft',
  'googleDocDraft', 'workspaceDraft', 'universalEmailDraft', 'gmailInboxResults', 'driveFileResults'
];
const workspaceDraftSnapshot = (value) => JSON.stringify(WORKSPACE_DRAFT_FIELDS.map((field) => value?.[field] ?? null));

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


/**
 * Prevent an approval from being interpreted by one execution system while
 * another system has a live approval for the same WhatsApp actor.
 */
async function findApprovalConflicts(db, waId, session, except = null, exceptApplicationRef = null) {
  const conflicts = [];
  if (except !== 'submission' && session?.pendingAgentExecution) {
    const submissionExpiry = Date.parse(session.pendingAgentExecution.expiresAt || '');
    if (!Number.isFinite(submissionExpiry) || submissionExpiry > Date.now()) {
      conflicts.push('official submission');
    }
  }
  if (except !== 'universal' && session?.pendingUniversalExecution && !db?.prepare) {
    conflicts.push('Google Workspace');
  }
  if (db?.prepare) {
    try {
      if (except !== 'universal' && session?.pendingUniversalExecution) {
        const universal = await db.prepare(
          "SELECT 1 AS pending FROM mrai_executions WHERE id = ? AND user_id = ? AND state = 'PREPARED' AND expires_at > ? LIMIT 1"
        ).bind(String(session.pendingUniversalExecution.id), String(waId), new Date().toISOString()).first();
        if (universal) conflicts.push('Google Workspace');
      }
      if (except !== 'sentinel') {
        const sentinel = await db.prepare(
          'SELECT 1 AS pending FROM sentinel_approvals WHERE user_id = ? AND expires_at > ? LIMIT 1'
        ).bind(String(waId), Date.now()).first();
        if (sentinel) conflicts.push('message/call');
      }
      // Employment uses APPLY <exact reference>, never generic YES. Do not let
      // several pending job choices block the candidate from selecting one exact application.
      if (except !== 'employment') {
        const phone = String(waId || '').replace(/[^0-9]/g, '');
        const employment = await db.prepare(
          "SELECT 1 AS pending FROM employment_applications a JOIN employment_candidates c ON c.candidate_id = a.candidate_id WHERE c.phone_number = ? AND a.status = 'AWAITING_APPROVAL' AND a.approval_status = 'PENDING' AND a.approval_expires_at > ? LIMIT 1"
        ).bind(phone, Date.now()).first();
        if (employment) conflicts.push('employment application');
      }
    } catch {
      return { blocked: true, reason: 'I could not verify all pending approvals safely.' };
    }
  }
  // In isolated tests or non-D1 development, only session-local conflicts can
  // be inspected here. Production Sentinel approvals are disabled without D1.
  return { blocked: conflicts.length > 0, conflicts };
}

export class WhatsAppSessionEngine {
  constructor(kvSessions, kvUsers, kvCatalog, db, env = {}) {
    this.kvSessions = kvSessions;
    this.kvUsers = kvUsers;
    this.flightsLive = false; // stays off until a real airline feed is connected
    // Product audit: mrAI does not operate an e-hailing or passenger transport fleet.
    this.kvCatalog = kvCatalog;
    this.db = db;
    this.env = env;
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
    this.workspaceDraftSnapshots = new Map();
  }

  async getSession(waId) {
    const key = `session:${waId}`;
    let session = null;
    if (this.kvSessions) {
      const data = await this.kvSessions.get(key);
      if (data) {
        session = JSON.parse(data);
        this.workspaceDraftSnapshots.set(key, workspaceDraftSnapshot(session));
      }
    }
    if (!session && this.inMemorySessions.has(key)) {
      session = this.inMemorySessions.get(key);
      if (!this.workspaceDraftSnapshots.has(key)) this.workspaceDraftSnapshots.set(key, workspaceDraftSnapshot(session));
    }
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
    const durable = await this.employmentJourney.getUniversalJourneyState(waId);
    if (durable.success && durable.state) {
      for (const field of [
        'heavyweightJourney',
        'pendingOrchestration',
        'pendingDestinationClarification',
        'activeOrchestrationTaskId',
        'lastCompletedHeavyweightJourney',
        'pendingAccountErasure',
      'parkedJobOnboarding',
      'jobOnboardingActive',
      'universalEmailDraft',
        'gmailInboxResults',
        'workspaceStateVersion',
      'workspaceDraft',
      'pendingUniversalExecution',
      'pendingUberRide',
      'parkedFlow',
      'flow'
      ]) {
        if (Object.prototype.hasOwnProperty.call(durable.state, field)) {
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
    let previousWorkspaceSnapshot = this.workspaceDraftSnapshots.get(key);
    if (previousWorkspaceSnapshot === undefined) {
      try {
        if (this.kvSessions) {
          const previousData = await this.kvSessions.get(key);
          previousWorkspaceSnapshot = workspaceDraftSnapshot(previousData ? JSON.parse(previousData) : null);
        } else {
          previousWorkspaceSnapshot = workspaceDraftSnapshot(this.inMemorySessions.get(key) || null);
        }
      } catch (_) {
        previousWorkspaceSnapshot = workspaceDraftSnapshot(null);
      }
    }
    const nextWorkspaceSnapshot = workspaceDraftSnapshot(session);
    if (session && previousWorkspaceSnapshot !== nextWorkspaceSnapshot) {
      session.workspaceStateVersion = (Number(session.workspaceStateVersion) || 0) + 1;
    }
    const currentStep = String(session?.step || 'STATE_IDLE');
    if (session._lastSavedStep !== currentStep) {
      session.stepVersion = (Number(session.stepVersion) || 0) + 1;
      session._lastSavedStep = currentStep;
    }
    const durableFields = [
      'heavyweightJourney',
      'pendingOrchestration',
      'pendingDestinationClarification',
      'activeOrchestrationTaskId',
      'lastCompletedHeavyweightJourney',
      'pendingAccountErasure',
      'flow',
      'parkedFlow',
      'jobOnboardingActive',
      'parkedJobOnboarding',
      'universalEmailDraft',
        'gmailInboxResults',
      'workspaceStateVersion',
      'workspaceDraft',
      'pendingUniversalExecution',
      'pendingUberRide'
    ];
    if (durableFields.some((field) => Object.prototype.hasOwnProperty.call(session || {}, field)) && this.db) {
      // Commit the durable checkpoint first. If D1 is unavailable, do not
      // advance the short-lived session cache beyond the last safe checkpoint.
      const persisted = await this.employmentJourney.saveUniversalJourneyState(waId, session);
      if (!persisted.success) {
        throw new Error('Could not persist resumable journey state. The task has not been safely checkpointed.');
      }
    }
    if (this.db) {
      try {
        const selfCheckpoint = await this.selfAwareness.checkpoint(waId, session);
        session.selfAwarenessCheckpointStatus = selfCheckpoint.success ? 'SAVED' : 'DEGRADED';
      } catch (_) {
        // Self-model telemetry must never block a user's actual journey.
        // Core journey persistence above remains fail-closed.
        session.selfAwarenessCheckpointStatus = 'DEGRADED';
      }
    }
    if (this.kvSessions) {
      await this.kvSessions.put(key, JSON.stringify(session), { expirationTtl: 86400 });
      this.workspaceDraftSnapshots.set(key, nextWorkspaceSnapshot);
    } else {
      this.inMemorySessions.set(key, session);
      this.workspaceDraftSnapshots.set(key, nextWorkspaceSnapshot);
    }
  }

  // Production orchestration may start a preparation guide only from the
  // already-validated AI task route. Never re-interpret raw text here.
  startHeavyweightGuideFromRoute(route, session) {
    const destinationId = String(route?.destinationId || '').trim().toUpperCase();
    const guide = getHeavyweightGuide(destinationId);
    if (!destinationId || !guide?.steps?.length || route?.dispatch !== 'HEAVYWEIGHT_GUIDE') {
      return { type: 'HEAVYWEIGHT_GUIDE', text: 'I cannot safely start that preparation pathway because its registered guide is unavailable. Your task remains saved; nothing has been started.' };
    }
    const destination = getDestination(destinationId);
    if (!destination || destination.id !== destinationId) {
      return { type: 'HEAVYWEIGHT_GUIDE', text: 'I cannot verify that preparation destination. Your task remains saved; nothing has been started.' };
    }
    const taskId = Number.isInteger(route.taskId) ? route.taskId : null;
    const existing = session.heavyweightJourney;
    if (existing?.destinationId === destinationId && existing.orchestrationTaskId === taskId &&
        existing.status === 'PAUSED' && Number.isInteger(Number(existing.stepIndex)) &&
        guide.steps[Number(existing.stepIndex)]?.key === existing.questionKey) {
      existing.status = 'ACTIVE';
      existing.stateVersion = (Number(existing.stateVersion) || 0) + 1;
      delete existing.pausedAt;
    } else {
      session.heavyweightJourney = {
        destinationId,
        destinationLabel: destination.label,
        stepIndex: 0,
        answers: {},
        orchestrationTaskId: taskId,
        startedAt: new Date().toISOString(),
        questionKey: String(guide.steps[0].key || ''),
        stateVersion: 1,
        status: 'ACTIVE'
      };
    }
    return {
      type: 'HEAVYWEIGHT_GUIDE',
      ruleBooksLoaded: [destinationId],
      destination: { id: destination.id, label: destination.label, capability: destination.capability, providerStatus: destination.providerStatus },
      text: `I can guide you through *${destination.label}*, one step at a time.\n\n${guide.steps[0].question}\n\n*Preparation checklist*\n• ${guide.checklist.join('\n• ')}\n\n*Official starting point:* ${guide.officialUrl}\n\nPlease do not send ID numbers, passwords, OTPs, bank details or account numbers. Nothing will be submitted, paid or changed with the official provider.`
    };
  }

  // Legacy parser retained only for isolated compatibility tests. Production
  // dispatch must call startHeavyweightGuideFromRoute with a validated route.
  // Every legacy scenario is passed through this fail-closed boundary. Older
  // scenario packs often contain demo prices, named recipients, fleet claims or
  // invented confirmations. A declared provider gap must override that payload.
  // Compatibility entry point accepts only a validated AI-selected route.
  // Raw message text is deliberately not inspected here.
  processHeavyweightRuleBookRequest(_waId, _rawText, session, _userProfile, validatedRoute = null) {
    if (!validatedRoute || validatedRoute.dispatch !== 'HEAVYWEIGHT_GUIDE') return null;
    return this.startHeavyweightGuideFromRoute(validatedRoute, session);
  }

  async processConciergePaymentWebhook() {
    // Flight checkout is intentionally unavailable until real airline inventory,
    // verified Paystack payment, ticket issuance and refund integrations are wired.
    return { text: FLIGHTS_NOT_LIVE_TEXT, type: 'FLIGHTS_NOT_LIVE' };
  }

  async handleIncomingMessage(waId, incomingText, buttonPayload = null, locationObj = null, interpretationEnvelope = null, expectedMessageId = null) {
    const rawInboundText = String(incomingText || '').trim();
    const text = String(incomingText || buttonPayload || '').trim();
    const session = await this.getSession(waId);
    // Free text must arrive with the worker's canonical, message-bound AI envelope.
    // Never create a second classification authority inside the session engine.
    if (!interpretationEnvelope && rawInboundText) {
      return { text: 'I cannot safely interpret this message right now. Nothing has been executed. Please try again shortly.' };
    }
    // Every free-text message must arrive with the canonical front-door AI contract.
    // Buttons are typed protocol events; any accompanying free text is still classified.
    if (rawInboundText) {
      const envelopeCheck = validateInterpretationEnvelope(interpretationEnvelope, {
        actorId: waId,
        messageId: expectedMessageId,
        allowedIntents: INTENT_WHITELIST
      });
      if (!envelopeCheck.ok) {
        console.error('[intent-gate] session engine rejected unbound or invalid AI envelope:', envelopeCheck.code);
        return { text: 'I could not reliably understand that message, so I have not started, changed or deleted anything. Please try again shortly.' };
      }
    }
    // An AI-confirmed active-journey answer is independently classified without
    // journey context. This prevents a follow-up advice request from being
    // swallowed as an answer to the previous question.
    if (interpretationEnvelope?.activeJourneyResponse?.isAnswer === true && rawInboundText) {
      if (typeof this.aiStandaloneInterpreter !== 'function') {
        return { text: 'I could not independently classify that message, so I have not advanced the current journey or taken any action. Please try again shortly.' };
      }
      let standaloneInterpretation;
      try {
        standaloneInterpretation = await this.aiStandaloneInterpreter(rawInboundText);
      } catch (error) {
        console.error('[intent-gate] standalone journey classification failed:', error?.message || error);
        return { text: 'I could not independently classify that message, so I have not advanced the current journey or taken any action. Please try again shortly.' };
      }
      // Apply the professional-advice prohibition to the classifier result
      // before evidence filtering can discard an advice task from a mixed reply.
      if (isProfessionalAdviceRequest(standaloneInterpretation)) {
        return { text: PROFESSIONAL_ADVICE_BLOCK_MESSAGE };
      }
      const standalone = createInterpretationEnvelope({
        interpretationResult: standaloneInterpretation,
        messageId: `standalone:${crypto.randomUUID()}`,
        actorId: waId,
        rawText: rawInboundText,
        allowedIntents: INTENT_WHITELIST
      });
      if (!standalone.ok) {
        return { text: 'I could not independently classify that message, so I have not advanced the current journey or taken any action. Please try again shortly.' };
      }
    }
    const frontDoorSession = await this.getSession(waId);
    // A valid envelope is not enough: free text with no AI-confirmed task and no
    // exact active-journey answer must never fall through to legacy phrase handlers.
    // This front-door stop protects every downstream raw-text parser.
    if (rawInboundText &&
        (!Array.isArray(interpretationEnvelope?.tasks) || interpretationEnvelope.tasks.length === 0) &&
        interpretationEnvelope?.activeJourneyResponse?.isAnswer !== true) {
      if (frontDoorSession.pendingUniversalExecution) {
        const approvalConflict = await findApprovalConflicts(this.db, waId, frontDoorSession, 'universal');
        if (approvalConflict.blocked) return { text: `🛡️ Another approval may also be pending (${(approvalConflict.conflicts || []).join(', ') || approvalConflict.reason}). I have not executed the Google Workspace preview. Resolve the other approval first.` };
        return { text: 'The exact Google Workspace preview is still awaiting approval. I could not confirm this message as approval for that specific preview, so nothing was executed. Review the preview and reply YES or NO.' };
      }
      if (frontDoorSession.pendingAgentExecution) return { text: 'The exact official submission is still awaiting approval. I could not confirm this message as approval for that specific submission, so nothing was submitted. Review the pack and reply SUBMIT or CANCEL.' };
      return { text: 'I could not confirm what you want me to do, so I have not started, changed, submitted or cancelled anything. Please explain the outcome you want in your own words.' };
    }

    const interpretedIntents = new Set(interpretationEnvelope?.tasks?.map(task => task.intent) || []);
    const aiConfirmedJourneyAnswer = interpretationEnvelope?.activeJourneyResponse?.isAnswer === true;
    const hasIntent = (...intents) => intents.some((intent) => interpretedIntents.has(intent));
    const taskForIntent = (intent) => interpretationEnvelope?.tasks?.find(task => task.intent === intent) || null;

    // FOUNDATIONAL POLICY GATE: advice-seeking is intercepted before every journey,
    // legacy handler, provider dispatch, generated response or execution pathway.
    // A disclaimer never makes prohibited advice acceptable.
    if (isProfessionalAdviceRequest(interpretationEnvelope)) {
      return { text: PROFESSIONAL_ADVICE_BLOCK_MESSAGE };
    }

    const businessTask = taskForIntent('BUSINESS_HELP');
    const businessAction = String(businessTask?.entities?.action || '').toUpperCase();
    const foodTask = taskForIntent('FOOD_GROCERY_ORDER');
    const foodAction = String(foodTask?.entities?.action || '').toUpperCase();

    // Submission approval, official portal hand-off and reference capture.
    if (this.db && (hasIntent('JOB_SEEKING', 'JOB_SEARCH_CONTROL', 'JOB_APPLICATIONS_STATUS') || aiConfirmedJourneyAnswer) && (hasIntent('JOB_APPLICATIONS_STATUS') || (aiConfirmedJourneyAnswer && /^(?:\s*(?:submit|cancel)\s*[.!]?\s*)$/i.test(text)))) {
      const pendingSession = await this.getSession(waId);
      const pending = pendingSession.pendingAgentExecution;
      if (pending && /^\s*status\s*[.!]?\s*$/i.test(text)) {
        const status = await this.executionEngine.get(pending.executionId, waId);
        if (status.success) {
          const execution = status.execution;
          const reference = execution.user_reported_reference || execution.provider_reference || 'not yet supplied';
          const verified = execution.status === 'COMPLETED' ? 'authority/provider confirmed' : 'not independently verified';
          return { text: `Your ${execution.destination} journey is *${execution.status}*. Reference: *${reference}*. Verification: *${verified}*.`, execution };
        }
        return { text: 'I could not retrieve that execution record. Please try again.' };
      }
      if (pending && aiConfirmedJourneyAnswer &&
          String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase() === 'cancel' &&
          /^\s*cancel\s*[.!]?\s*$/i.test(text)) {
        delete pendingSession.pendingAgentExecution;
        await this.saveSession(waId, pendingSession);
        return { text: 'Submission approval cancelled. Your prepared pack remains saved. Nothing was sent or lodged.' };
      }
      if (pending && aiConfirmedJourneyAnswer &&
          String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase() === 'submit' &&
          /^\s*submit\s*[.!]?\s*$/i.test(text)) {
        // Reconcile durable execution state before creating another approval lock.
        // This prevents a retry after an ambiguous D1 response from minting a
        // fresh approval for an execution that may already have been claimed.
        const priorExecution = await this.executionEngine.get(pending.executionId, waId);
        if (priorExecution.success && priorExecution.execution.status !== 'AWAITING_APPROVAL') {
          const state = priorExecution.execution.status;
          if (state === 'APPROVED') {
            const channel = getSubmissionChannel(pending.destinationId);
            const portalUrl = channel?.portalUrls?.[0];
            if (portalUrl) {
              const handoff = await this.executionEngine.beginPortalHandoff(pending.executionId, waId, portalUrl);
              if (handoff.success) {
                pendingSession.pendingAgentExecution.status = 'AWAITING_USER_PORTAL';
                pendingSession.pendingAgentExecution.portalUrl = portalUrl;
                await this.saveSession(waId, pendingSession);
                return { text: 'Your exact submission approval was recorded, but no verified provider connection is available. Nothing has been submitted. Continue through the official portal below.', execution: handoff };
              }
            }
            return { text: 'Your exact submission approval was recorded. No provider is connected and no submission has been made. I will not ask you to approve the same action again.' };
          }
          return { text: `This submission is already in *${state}*. I will not create or consume another approval. Send STATUS to check its recorded outcome; an uncertain provider result must be reconciled before any retry.` };
        }
        const approvalConflict = await findApprovalConflicts(this.db, waId, pendingSession, 'submission');
        if (approvalConflict.blocked) return { text: `🛡️ I have not submitted anything. Another approval may also be pending (${(approvalConflict.conflicts || []).join(', ') || approvalConflict.reason}). Resolve or cancel it first, then send SUBMIT again.` };
        const submissionExpiry = Date.parse(pending.expiresAt || '');
        if (!pending.executionId || !pending.payloadHash || !Number.isFinite(submissionExpiry) || submissionExpiry <= Date.now()) {
          return { text: '🛡️ This submission approval is missing its exact action identity or has expired. Nothing was submitted. Please prepare the pack again.' };
        }
        const submissionReserved = await reserveActionApproval(this.db, {
          userId: waId, approvalId: pending.executionId, domain: 'OFFICIAL_SUBMISSION',
          action: 'SUBMIT_OR_LODGE', resourceId: pending.executionId,
          payloadHash: pending.payloadHash, expiresAt: submissionExpiry
        });
        if (!submissionReserved) return { text: '🛡️ Another action is already awaiting your approval. I have not submitted anything.' };
        const result = await this.executionEngine.executeApproved(pending.executionId, {
          approved: true, actorId: waId, payloadHash: pending.payloadHash,
          approvedAt: new Date().toISOString(),
          actionApprovalLock: {
            domain: 'OFFICIAL_SUBMISSION', action: 'SUBMIT_OR_LODGE',
            resourceId: pending.executionId, payloadHash: pending.payloadHash,
            expiresAt: submissionExpiry
          }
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
          return { text: 'I have your instruction, but there is no verified submission connection yet. Nothing has been submitted or lodged.', execution: result };
        }
        await this.saveSession(waId, pendingSession);
        return { text: `I could not complete the submission: ${result.status}. Nothing has been confirmed as submitted.`, execution: result };
      }
      const portalReportTask = interpretationEnvelope?.tasks?.find(task =>
        task.intent === 'JOB_APPLICATIONS_STATUS' && task.entities?.action === 'REPORT_SUBMITTED'
      );
      const reportedReference = String(portalReportTask?.entities?.reference || '').trim();
      if (pending && pending.status === 'AWAITING_USER_PORTAL' && reportedReference) {
        const report = await this.executionEngine.recordUserReportedSubmission(
          pending.executionId, waId, reportedReference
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

    if (!buttonPayload && interpretedIntents.has('ACCOUNT_ERASURE')) {
      const erasureTasks = interpretationEnvelope?.tasks || [];
      if (erasureTasks.length !== 1) {
        return { text: 'Account deletion is irreversible, so I need it as a separate request. I have not deleted or changed anything. Please send the account-deletion request on its own.' };
      }
      if (!this.db?.prepare) {
        return { text: '🛡️ Secure approval storage is unavailable. I have not started account deletion. Please try again later.' };
      }
      const approval = await createAccountErasureApproval(waId);
      const reserved = await reserveActionApproval(this.db, {
        userId: waId, approvalId: approval.approvalId, domain: 'PRIVACY',
        action: 'ERASE_PERSONAL_ACCOUNT', resourceId: approval.actorId,
        payloadHash: approval.payloadHash, expiresAt: approval.expiresAt
      });
      if (!reserved) {
        return { text: '🛡️ Another action is already awaiting your approval. Resolve it first. Account deletion has not started.' };
      }
      const erasureSession = await this.getSession(waId);
      erasureSession.pendingAccountErasure = approval;
      try {
        await this.saveSession(waId, erasureSession);
      } catch (error) {
        await releaseActionApproval(this.db, {
          userId: waId, approvalId: approval.approvalId, domain: 'PRIVACY',
          action: 'ERASE_PERSONAL_ACCOUNT', resourceId: approval.actorId,
          payloadHash: approval.payloadHash
        });
        throw error;
      }
      return { text: '⚠️ *Account deletion request*\n\nThis will erase your personal mrAI profile, WhatsApp session and saved journey data, CVs, employment candidate profile and application records, saved business profile and invoice/quote ledger, and locally stored Google connection tokens. Google access revocation will be attempted.\n\nOrder/payment evidence is retained in anonymised form where required for reconciliation and legal recordkeeping. Company records remain, but your personal employer contact details are removed; any restaurant storefront you own is paused and its owner contact is removed. Google Drive files you created remain in your Google account. WhatsApp chat history and records held by employers or payment providers are outside mrAI\'s control and are not erased here.\n\nTo proceed within 10 minutes, reply exactly: *CONFIRM DELETE MY ACCOUNT*. Reply CANCEL to keep your account.' };
    }

    if (!buttonPayload && aiConfirmedJourneyAnswer && /^CONFIRM DELETE MY ACCOUNT[.! ]*$/i.test(rawInboundText)) {
      const erasureSession = await this.getSession(waId);
      const erasureApproval = erasureSession.pendingAccountErasure;
      if (!erasureApproval || erasureApproval.action !== 'ERASE_PERSONAL_ACCOUNT' ||
          erasureApproval.scopeVersion !== 1 || !Number.isFinite(Number(erasureApproval.expiresAt))) {
        return { text: 'There is no valid pending account-deletion approval. Nothing was deleted. Please request account deletion again if you still want to proceed.' };
      }
      if (!(await isAccountErasureApprovalValid(erasureApproval, Date.now(), waId))) {
        if (typeof erasureApproval.approvalId === 'string' && typeof erasureApproval.actorId === 'string' &&
            typeof erasureApproval.payloadHash === 'string' && erasureApproval.payloadHash) {
          await releaseActionApproval(this.db, {
            userId: waId, approvalId: erasureApproval.approvalId, domain: 'PRIVACY',
            action: 'ERASE_PERSONAL_ACCOUNT', resourceId: erasureApproval.actorId,
            payloadHash: erasureApproval.payloadHash
          });
        }
        delete erasureSession.pendingAccountErasure;
        await this.saveSession(waId, erasureSession);
        return { text: 'Your account-deletion confirmation expired or is invalid. Nothing was deleted. Please request account deletion again if you still want to proceed.' };
      }
      try {
        if (!this.db?.prepare) {
          return { text: '🛡️ Secure approval storage is unavailable. Nothing was deleted. Please try again later.' };
        }
        const result = await erasePersonalAccount({
          env: this.env,
          waId,
          approval: erasureApproval,
          googleOAuth: this.universalExecution?.googleOAuth || null
        });
        if (!result.success) {
          if (result.status === 'ERASURE_APPROVAL_NOT_FOUND' || result.status === 'ERASURE_APPROVAL_INVALID') {
            return { text: 'The exact account-deletion approval is no longer active. Nothing was deleted. Please request account deletion again and review the confirmation before proceeding.' };
          }
          return { text: 'Account deletion could not start because secure storage is unavailable. No completion is being claimed. Please try again later.' };
        }
        const googleNote = result.googleRevocationUnconfirmed
          ? '\n\n⚠️ Google did not confirm every access revocation. Also remove mrAI under your Google Account → Security → Third-party connections.'
          : '';
        return { text: '🗑️ *Your mrAI personal data erasure has completed.*\n\nYour profile, saved journeys, employment candidate records, CV files, saved business details and local Google tokens were erased. Financial/order evidence was retained only in anonymised form where required. Google Drive files, WhatsApp chat history and third-party employer/payment-provider records are not deleted by mrAI.' + googleNote + '\n\nYou can start again at any time by messaging mrAI.' };
      } catch (error) {
        console.error('[privacy] account-erasure-failed', JSON.stringify({ code: String(error?.message || 'UNKNOWN').slice(0, 100) }));
        return { text: '⚠️ Account deletion did not complete fully. I will not claim your data has been erased. Please request account deletion again, review the confirmation, and confirm again; if the problem continues, contact mrAI support.' };
      }
    }

    if (!buttonPayload && aiConfirmedJourneyAnswer && /^CANCEL[.! ]*$/i.test(rawInboundText)) {
      const erasureSession = await this.getSession(waId);
      if (erasureSession.pendingAccountErasure) {
        const approval = erasureSession.pendingAccountErasure;
        if (typeof approval.approvalId === 'string' && typeof approval.actorId === 'string' &&
            typeof approval.payloadHash === 'string' && approval.payloadHash) {
          await releaseActionApproval(this.db, {
            userId: waId, approvalId: approval.approvalId, domain: 'PRIVACY',
            action: 'ERASE_PERSONAL_ACCOUNT', resourceId: approval.actorId,
            payloadHash: approval.payloadHash
          });
        }
        delete erasureSession.pendingAccountErasure;
        await this.saveSession(waId, erasureSession);
        return { text: 'Account deletion cancelled. Your mrAI data remains unchanged.' };
      }
    }

    // Route explicit Drive commands before any conversational/AI intent handling.
    // This is deterministic and must never fall through to the generic assistant.
    const earlyDriveSession = session;
    // A selected orchestration task carries a one-shot dispatch instruction.
    // Consume it immediately so it cannot leak into later replies or sessions.
    const pendingDispatch = session.orchestrationDispatch || null;
    const dispatchMatches = Boolean(
      pendingDispatch &&
      pendingDispatch.actorId === String(waId) &&
      Number.isFinite(Number(pendingDispatch.expiresAt)) &&
      Date.now() < Number(pendingDispatch.expiresAt) &&
      String(pendingDispatch.evidence || '').trim().toLowerCase().replace(/\s+/g, ' ') ===
        String(text || '').trim().toLowerCase().replace(/\s+/g, ' ') &&
      interpretedIntents.has(pendingDispatch.intent)
    );
    const orchestrationDispatch = dispatchMatches ? pendingDispatch : null;
    if (pendingDispatch) {
      delete session.orchestrationDispatch;
      if (!dispatchMatches && !aiConfirmedJourneyAnswer) {
        const plan = session.pendingOrchestration;
        const interrupted = plan?.tasks?.find((item) => item.id === pendingDispatch.taskId);
        if (interrupted && interrupted.status === 'ACTIVE') {
          interrupted.status = 'PAUSED';
          interrupted.updatedAt = Date.now();
        }
        if (plan?.activeTaskId === pendingDispatch.taskId) {
          plan.activeTaskId = null;
          plan.status = 'AWAITING_TASK_SELECTION';
        }
      }
      await this.saveSession(waId, session);
    }
    if (orchestrationDispatch?.dispatch === 'TRAVEL_UNAVAILABLE') {
      return { text: FLIGHTS_NOT_LIVE_TEXT, type: 'FLIGHTS_NOT_LIVE' };
    }
    if (orchestrationDispatch?.dispatch === 'HEAVYWEIGHT_GUIDE') {
      session.activeOrchestrationTaskId = orchestrationDispatch.taskId;
      const guided = this.startHeavyweightGuideFromRoute({ ...orchestrationDispatch, taskId: orchestrationDispatch.taskId }, session);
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

    // Universal orchestration controls. These are session commands, not inferred service actions.
    const taskPlan = session.pendingOrchestration;
    if (!buttonPayload && taskPlan?.tasks?.length) {
      const expectedPlanVersion = Number(taskPlan.version) || 1;
      const suppliedPlanVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      const exactHeavyweightAnswer = Boolean(session.heavyweightJourney && aiConfirmedJourneyAnswer &&
        suppliedPlanVersion === Number(session.heavyweightJourney.stateVersion) &&
        interpretationEnvelope?.activeJourneyResponse?.evidence?.replace(/\s+/g, ' ').trim().toLowerCase() === rawInboundText.replace(/\s+/g, ' ').trim().toLowerCase());
      if (aiConfirmedJourneyAnswer && !exactHeavyweightAnswer && suppliedPlanVersion !== expectedPlanVersion) {
        return { text: 'Your task list changed after that question was shown. Nothing was started or changed. Please send *my tasks* and choose from the current list.' };
      }
      if (aiConfirmedJourneyAnswer && /^(?:my tasks|show tasks|task list|show my tasks|list tasks)[.! ]*$/i.test(text)) {
        return { text: formatOrchestrationStatus(taskPlan), type: 'UNIVERSAL_TASK_STATUS' };
      }
      if (aiConfirmedJourneyAnswer && /^(?:cancel plan|cancel tasks|clear plan)$/i.test(text)) {
        session.pendingOrchestration = null;
        await this.saveSession(waId, session);
        return { text: 'Your mrAI task list has been cleared. No external action was taken by clearing it.' };
      }
      if (aiConfirmedJourneyAnswer && /^(?:pause task|pause current task)[.! ]*$/i.test(text)) {
        const active = taskPlan.tasks.find((item) => item.id === taskPlan.activeTaskId);
        if (!active) return { text: 'There is no active task to pause. Reply with a task number to start one.' };
        active.status = 'PAUSED'; active.updatedAt = Date.now();
        taskPlan.activeTaskId = null; taskPlan.status = 'AWAITING_TASK_SELECTION';
        taskPlan.version = expectedPlanVersion + 1;
        await this.saveSession(waId, session);
        return { text: `Paused *Task ${active.id}: ${active.summary}*. Your progress and remaining tasks are saved. Reply with its number to resume.` };
      }
      const done = aiConfirmedJourneyAnswer ? text.match(/^(?:mark )?task\s+(\d{1,2})\s+(?:done|complete|completed)[.! ]*$/i) : null;
      if (done) {
        const item = taskPlan.tasks.find((entry) => entry.id === Number(done[1]));
        if (!item) return { text: 'That task number is not on your list.' };
        item.status = 'USER_CONFIRMED_COMPLETE'; item.userConfirmedAt = Date.now(); item.updatedAt = Date.now();
        taskPlan.version = expectedPlanVersion + 1;
        if (taskPlan.activeTaskId === item.id) taskPlan.activeTaskId = null;
        taskPlan.status = taskPlan.tasks.some((entry) => ['PENDING','ACTIVE','PAUSED'].includes(entry.status)) ? 'IN_PROGRESS' : 'USER_CONFIRMED_COMPLETE';
        await this.saveSession(waId, session);
        return { text: `Noted. *Task ${item.id}* is marked complete based on your confirmation. I have not independently verified the outcome.\n\n${formatOrchestrationStatus(taskPlan)}` };
      }
      const nextCommand = aiConfirmedJourneyAnswer && /^(?:next task|start next task)[.! ]*$/i.test(text);
      const selectedId = nextCommand
        ? taskPlan.tasks.find((item) => item.status === 'PENDING' || item.status === 'PAUSED')?.id
        : (aiConfirmedJourneyAnswer && !session.pendingDestinationClarification) ? parseTaskSelectionCommand(text) : null;
      if (nextCommand && !selectedId) return { text: 'There are no waiting tasks. Send *my tasks* to review the list.' };
      if (selectedId !== null) {
        const item = taskPlan.tasks.find((entry) => entry.id === selectedId);
        if (!item) return { text: 'That task number is not on your list. Reply with one of the numbers shown.' };
        if (item.status === 'USER_CONFIRMED_COMPLETE' || item.status === 'CANCELLED') return { text: 'That task is no longer waiting. Send *my tasks* to see the current list.' };
        if (item.route?.dispatch === 'DESTINATION_CLARIFICATION') {
          const candidates = item.route.candidates || item.destinationOptions || [];
          session.pendingDestinationClarification = { taskId: item.id, candidates, stateVersion: 1 };
          await this.saveSession(waId, session);
          const options = candidates.map((candidate, index) => `${index + 1}. ${candidate.label}`).join('\n');
          return { text: `Before I start *Task ${item.id}*, I need to confirm the destination. Your request matches more than one service:\n\n${options}\n\nReply with the number or exact service name. Nothing has started.` };
        }
        const restartSelected = aiConfirmedJourneyAnswer && /^restart\s+task\s+\d{1,2}[.! ]*$/i.test(text);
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
        taskPlan.version = expectedPlanVersion + 1;
        if (!item.route || !item.route.dispatch) {
          item.status = 'PAUSED'; taskPlan.activeTaskId = null; taskPlan.status = 'AWAITING_TASK_SELECTION';
          await this.saveSession(waId, session);
          return { text: 'I cannot safely connect that task to an execution pathway yet. It remains saved and has not been started.' };
        }
        const internalDispatchId = 'internal-dispatch:' + crypto.randomUUID();
        const internalDispatchEnvelope = createInterpretationEnvelope({
          interpretationResult: {
            ok: true,
            interpretation: {
              tasks: [{
                intent: item.intent,
                evidence: item.evidence,
                confidence: 1,
                entities: item.entities || {}
              }]
            }
          },
          messageId: internalDispatchId,
          actorId: waId,
          rawText: item.evidence,
          allowedIntents: INTENT_WHITELIST
        });
        if (!internalDispatchEnvelope.ok || !internalDispatchEnvelope.envelope.tasks.length) {
          item.status = 'PAUSED';
          taskPlan.activeTaskId = null;
          taskPlan.status = 'AWAITING_TASK_SELECTION';
          await this.saveSession(waId, session);
          return { text: 'I could not safely revalidate that saved task. It remains paused and no action was started.' };
        }
        session.orchestrationDispatch = { taskId: item.id, actorId: String(waId), intent: item.intent, dispatch: item.route.dispatch, ruleBookId: item.route.ruleBookId || null, problemId: item.route.problemId || item.problemId || null, destinationId: item.route.destinationId || item.destinationId || null, summary: item.summary, evidence: item.evidence, createdAt: Date.now(), expiresAt: Date.now() + (2 * 60 * 1000) };
        await this.saveSession(waId, session);
        const result = await this.handleIncomingMessage(
          waId, item.evidence, null, null,
          internalDispatchEnvelope.envelope, internalDispatchId
        );
        return result && typeof result.text === 'string'
          ? { ...result, text: `🎼 *Task ${item.id}: ${item.summary}*\n\n${result.text}\n\n_(Your other tasks are saved. Say *my tasks* to review them.)_` }
          : result;
      }
    }

    const journeyControlTasks = interpretationEnvelope?.tasks?.filter(task => task.intent === 'JOURNEY_CONTROL') || [];
    if (!buttonPayload && journeyControlTasks.length) {
      if (journeyControlTasks.length !== 1 || interpretationEnvelope.tasks.length !== 1) {
        return { text: 'Please send a pause, resume or cancel instruction for the current preparation journey separately. Nothing has been changed.' };
      }
      const action = String(journeyControlTasks[0].entities?.action || '').toUpperCase();
      const journey = session.heavyweightJourney;
      if (!['PAUSE', 'CANCEL', 'RESUME'].includes(action)) {
        return { text: 'I could not verify a valid pause, resume or cancel action. Nothing has been changed.' };
      }
      if (!journey) {
        const expectedStepVersion = Number(session.stepVersion) || 1;
        const suppliedStepVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
        const pausedStep = session.pausedStep || null;
        if (action === 'RESUME' && pausedStep) {
          if (suppliedStepVersion !== expectedStepVersion) return { text: 'That paused step has changed. Nothing has been resumed. Please review your current task list.' };
          session.step = pausedStep.step;
          delete session.pausedStep;
          await this.saveSession(waId, session);
          const prompts = {
            AWAITING_NEW_ADDRESS: 'Please send the full delivery address, including street or building, suburb and city.',
            AWAITING_P2P_LISTING_DETAILS: 'Please send the item name, exact asking price in rand, and category, separated by commas.',
            AWAITING_PROACTIVE_CLARIFICATION: `Please provide the missing details for: ${session.vagueQuery || 'the product search'}.`,
            STATE_CART_REVIEW: 'Reply CHECKOUT BASKET to continue to delivery, or use the available buttons.'
          };
          return { text: `Your saved step is resumed.\n\n${prompts[session.step] || 'Continue with the question shown in this chat.'}` };
        }
        if (action === 'PAUSE' && session.step && session.step !== 'STATE_IDLE' && session.step !== 'STATE_AWAITING_RESTAURANT') {
          if (suppliedStepVersion !== expectedStepVersion) return { text: 'That step has changed. Nothing has been paused.' };
          session.pausedStep = { step: session.step, pausedAt: Date.now() };
          session.step = 'STATE_IDLE';
          await this.saveSession(waId, session);
          return { text: 'Your current step is paused. Its saved details are preserved. Reply RESUME when you want to continue.' };
        }
        if (action === 'CANCEL' && ((session.step && session.step !== 'STATE_IDLE' && session.step !== 'STATE_AWAITING_RESTAURANT') || pausedStep)) {
          if (suppliedStepVersion !== expectedStepVersion) return { text: 'That step has changed. Nothing has been cancelled.' };
          const cancelledStep = session.step !== 'STATE_IDLE' ? session.step : pausedStep?.step;
          session.step = 'STATE_IDLE';
          delete session.pausedStep;
          if (['AWAITING_NEW_ADDRESS', 'STATE_CART_REVIEW', 'STATE_AWAITING_APPROVAL'].includes(cancelledStep)) {
            session.cart = [];
            session.deliveryQuote = null;
            session.pricing = null;
            session.transactionId = null;
          }
          if (cancelledStep === 'AWAITING_PROACTIVE_CLARIFICATION') delete session.vagueQuery;
          await this.saveSession(waId, session);
          return { text: 'That step is cancelled. No order, listing or external action was completed.' };
        }
        return { text: 'I could not verify an active journey or paused step to control. Nothing has been changed.' };
      }
      const plan = session.pendingOrchestration;
      const task = plan?.tasks?.find(item => item.id === journey.orchestrationTaskId);
      if (action === 'PAUSE') {
        journey.status = 'PAUSED';
        journey.pausedAt = Date.now();
        journey.stateVersion = (Number(journey.stateVersion) || 0) + 1;
        if (task && task.status === 'ACTIVE') task.status = 'PAUSED';
        if (plan?.activeTaskId === journey.orchestrationTaskId) plan.activeTaskId = null;
        if (plan) plan.status = 'AWAITING_TASK_SELECTION';
        await this.saveSession(waId, session);
        return { text: 'Your preparation journey is paused. Your saved answers are safe. Reply with its task number when you want to resume.' };
      }
      if (action === 'CANCEL') {
        if (task) task.status = 'CANCELLED';
        if (plan?.activeTaskId === journey.orchestrationTaskId) plan.activeTaskId = null;
        if (plan) plan.status = 'AWAITING_TASK_SELECTION';
        session.lastCompletedHeavyweightJourney = { ...journey, status: 'CANCELLED' };
        session.heavyweightJourney = null;
        await this.saveSession(waId, session);
        return { text: 'Your preparation journey is cancelled. Its saved answers will not be used for another task. No external action was taken.' };
      }
      if (action === 'RESUME') {
        if (journey.status !== 'PAUSED' || (plan?.activeTaskId && plan.activeTaskId !== journey.orchestrationTaskId)) {
          return { text: 'That preparation journey is not available to resume right now. Send *my tasks* to review your saved tasks.' };
        }
        journey.status = 'ACTIVE';
        journey.stateVersion = (Number(journey.stateVersion) || 0) + 1;
        delete journey.pausedAt;
        if (task) task.status = 'ACTIVE';
        if (plan) {
          plan.activeTaskId = journey.orchestrationTaskId;
          plan.status = 'IN_PROGRESS';
        }
        const guide = getHeavyweightGuide(journey.destinationId);
        const step = guide?.steps?.[Number(journey.stepIndex) || 0];
        if (!step || step.key !== journey.questionKey) {
          journey.status = 'PAUSED';
          if (task) task.status = 'PAUSED';
          if (plan) { plan.activeTaskId = null; plan.status = 'AWAITING_TASK_SELECTION'; }
          await this.saveSession(waId, session);
          return { text: 'I could not verify the saved question, so the journey remains paused. Nothing was changed.' };
        }
        await this.saveSession(waId, session);
        return { text: `Your preparation journey is resumed.\n\n${step.question}` };
      }
    }

    // The front-door AI envelope is the only source of new-task routing.
    // Compound requests and requests that interrupt a live journey are queued
    // before any legacy phrase handler can consume only part of the message.
    if (!buttonPayload && !orchestrationDispatch && interpretationEnvelope?.tasks?.length) {
      const additions = buildOrchestrationTasks({ tasks: interpretationEnvelope.tasks });
      const hasActiveJourney = Boolean(
        session.flow || session.jobOnboardingActive || session.pendingDestinationClarification || session.pendingAccountErasure ||
        session.pendingAgentExecution || session.pendingUniversalExecution ||
        session.driveBrowseDraft || session.driveFileResults || session.driveManagementDraft ||
        session.driveFolderDraft || session.driveWriteDraft || session.googleDocDraft ||
        session.gmailInboxResults || session.universalEmailDraft || session.workspaceDraft || session.onboardingStep ||
        session.pendingDocumentIntake || session.pendingCvProfileDraft || session.cvAwaiting ||
        session.employerRegistrationDraft || session.restaurantMenuDraft || session.pendingPublicRestaurantBrand ||
        session.businessStep || session.heavyweightJourney ||
        (session.step && session.step !== 'STATE_IDLE')
      );
      const isOfficialPortalControl = Boolean(session.pendingAgentExecution) &&
        hasIntent('JOB_APPLICATIONS_STATUS') &&
        !interpretationEnvelope.tasks.some(task => task.intent === 'JOB_APPLICATIONS_STATUS' && task.entities?.applicationRef);
      const needsQueue = !isOfficialPortalControl && (additions.length > 1 || Boolean(taskPlan?.tasks?.length) ||
        hasActiveJourney || additions.some((item) => item.route?.dispatch === 'DESTINATION_CLARIFICATION'));
      if (additions.length && needsQueue) {
        const plan = taskPlan || {
          version: 1, tasks: [], activeTaskId: null,
          status: 'AWAITING_TASK_SELECTION', createdAt: Date.now()
        };
        if (plan.activeTaskId) {
          const active = plan.tasks.find((item) => item.id === plan.activeTaskId);
          if (active && active.status === 'ACTIVE') {
            active.status = 'PAUSED';
            active.updatedAt = Date.now();
          }
          plan.activeTaskId = null;
        }
        if (session.flow) {
          session.parkedFlow = { ...session.flow, parkedAt: Date.now() };
          session.flow = null;
        }
        if (session.jobOnboardingActive) {
          session.parkedJobOnboarding = true;
          session.jobOnboardingActive = false;
        }
        if (session.heavyweightJourney) {
          session.heavyweightJourney.status = 'PAUSED';
          session.heavyweightJourney.pausedAt = Date.now();
          session.heavyweightJourney.stateVersion = (Number(session.heavyweightJourney.stateVersion) || 0) + 1;
        }
        if (session.step && session.step !== 'STATE_IDLE' && session.step !== 'STATE_AWAITING_RESTAURANT') {
          session.pausedStep = session.pausedStep || { step: session.step, pausedAt: Date.now() };
          session.step = 'STATE_IDLE';
        }
        delete session.pendingDestinationClarification;
        let nextId = plan.tasks.reduce((max, item) => Math.max(max, Number(item.id) || 0), 0) + 1;
        for (const addition of additions) {
          if (plan.tasks.some((item) => item.intent === addition.intent && item.evidence === addition.evidence &&
              ['PENDING', 'ACTIVE', 'PAUSED'].includes(item.status))) continue;
          plan.tasks.push({ ...addition, id: nextId++ });
        }
        if (!plan.tasks.length) return { text: 'That request is already on your task list. Reply with a task number or *my tasks* to continue.' };
        if (taskPlan) plan.version = (Number(plan.version) || 1) + 1;
        plan.status = plan.activeTaskId ? 'IN_PROGRESS' : 'AWAITING_TASK_SELECTION';
        session.pendingOrchestration = plan;
        await this.saveSession(waId, session);
        const intro = hasActiveJourney
          ? 'I have paused your current journey without discarding its saved answers. Your new request is safely queued.'
          : 'I have separated your requests so none is silently dropped.';
        return {
          text: intro + '\n\n' + (additions.length > 1 && !taskPlan ? formatOrchestrationPlan(plan) : formatOrchestrationStatus(plan)),
          type: 'UNIVERSAL_TASK_PLAN'
        };
      }
    }

    if (session.pendingDestinationClarification) {
      const pending = session.pendingDestinationClarification;
      const expectedVersion = Number(pending.stateVersion) || 1;
      const suppliedVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!aiConfirmedJourneyAnswer || suppliedVersion !== expectedVersion) {
        return { text: 'I still need an AI-confirmed choice for the current destination question. Nothing has been assigned or started. Please choose one of the listed numbers or exact service names.' };
      }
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
      plan.version = (Number(plan.version) || 1) + 1;
      delete session.pendingDestinationClarification;
      await this.saveSession(waId, session);
      return { text: `Thanks. I've assigned *Task ${task.id}* to *${choice.label}*. Nothing has been started. Reply *${task.id}* when you're ready.` };
    }
    if (session.heavyweightJourney?.destinationId && session.heavyweightJourney.status !== 'PAUSED') {
      const journey = session.heavyweightJourney;
      const expectedVersion = Number(journey.stateVersion);
      const suppliedVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!Number.isInteger(expectedVersion) || expectedVersion < 1 || suppliedVersion !== expectedVersion) {
        return { text: 'Your saved preparation question has changed, so I have not attached this message to it. Nothing was saved. Please send *my tasks* and resume the task to continue safely.' };
      }
      if (!aiConfirmedJourneyAnswer || interpretationEnvelope?.activeJourneyResponse?.evidence?.replace(/\s+/g, ' ').trim().toLowerCase() !== rawInboundText.replace(/\s+/g, ' ').trim().toLowerCase()) {
        return { text: 'I still need an answer to the current preparation question. I have not saved this message as an answer. You can send a new request separately, or pause this task first.' };
      }
      const guide = getHeavyweightGuide(journey.destinationId);
      const steps = guide?.steps || [];
      const currentStep = steps[Number(journey.stepIndex) || 0];
      if (!currentStep || currentStep.key !== journey.questionKey) {
        return { text: 'The saved preparation step no longer matches the registered guide. I have not changed your answers. Please resume the task from *my tasks*.' };
      }
      if (/\b(?:otp|one[- ]time password|password|bank account|account number|13[- ]digit id|identity number)\b/i.test(rawInboundText) || /\b\d{13}\b/.test(rawInboundText)) {
        return { text: 'Please do not send ID numbers, OTPs, passwords, bank details or account numbers here. I have not stored that message. Please answer in general terms.' };
      }
      if (!rawInboundText || rawInboundText.length > 600) {
        return { text: 'Please send a short answer (up to 600 characters), without private numbers or login details. Nothing was saved.' };
      }
      journey.answers = journey.answers || {};
      journey.answers[currentStep.key] = rawInboundText;
      journey.stepIndex = (Number(journey.stepIndex) || 0) + 1;
      journey.stateVersion = expectedVersion + 1;
      const nextStep = steps[journey.stepIndex];
      if (nextStep) {
        journey.questionKey = nextStep.key;
        await this.saveSession(waId, session);
        return { type: 'HEAVYWEIGHT_GUIDE', text: `Thanks. I have saved that answer for this preparation step.\n\n${nextStep.question}\n\nPlease do not send ID numbers, passwords, OTPs or bank details.` };
      }
      const summary = steps.map((step) => `• *${step.key.replace(/[A-Z]/g, letter => ' ' + letter).replace(/^./, letter => letter.toUpperCase())}:* ${journey.answers[step.key] || 'Not provided'}`).join('\n');
      const taskId = journey.orchestrationTaskId;
      const plan = session.pendingOrchestration;
      const task = plan?.tasks?.find(item => item.id === taskId);
      if (task) {
        task.status = 'PREPARATION_READY';
        task.preparedAt = Date.now();
        task.preparedAnswers = { ...journey.answers };
        task.preparedSummary = summary;
        task.updatedAt = Date.now();
        if (plan.activeTaskId === taskId) plan.activeTaskId = null;
        plan.status = plan.tasks.some(item => ['PENDING', 'PAUSED', 'ACTIVE'].includes(item.status)) ? 'IN_PROGRESS' : 'PREPARATION_READY';
        plan.version = (Number(plan.version) || 1) + 1;
      }
      session.lastCompletedHeavyweightJourney = { ...journey, answers: { ...journey.answers }, status: 'COMPLETED' };
      session.heavyweightJourney = null;
      await this.saveSession(waId, session);
      return {
        type: 'HEAVYWEIGHT_GUIDE',
        text: `*Your ${journey.destinationLabel || journey.destinationId} preparation summary*\n\n${summary}\n\n*Preparation checklist*\n• ${guide.checklist.join('\n• ')}\n\n*Official starting point:* ${guide.officialUrl}\n${guide.nextStep}\n\nThis is preparation only. No application, payment, booking or submission has been made. Verify current requirements on the official channel.`
      };
    }

    if (hasIntent('BUSINESS_HELP', 'BUSINESS_REGISTRATION', 'FOOD_GROCERY_ORDER', 'GOOGLE_CONNECT', 'GOOGLE_STATUS', 'WORKSPACE_ACTION') || aiConfirmedJourneyAnswer || buttonPayload || frontDoorSession.pendingUniversalExecution) {
    if (hasIntent('GOOGLE_CONNECT', 'GOOGLE_STATUS', 'WORKSPACE_ACTION') || aiConfirmedJourneyAnswer || buttonPayload || session.pendingUniversalExecution) {
    const workspaceTask = interpretationEnvelope?.tasks?.find(task => task.intent === 'WORKSPACE_ACTION') || null;
    const workspaceAction = String(workspaceTask?.entities?.action || '').toUpperCase();
    const hasWorkspaceAction = (...actions) => actions.includes(workspaceAction);
    const workspaceQuery = String(workspaceTask?.entities?.query || '').trim();
    const activeGoogleDraft = Boolean(
      earlyDriveSession.driveBrowseDraft || earlyDriveSession.driveFolderDraft ||
      earlyDriveSession.driveManagementDraft || earlyDriveSession.driveWriteDraft ||
      earlyDriveSession.googleDocDraft || earlyDriveSession.workspaceDraft ||
      earlyDriveSession.universalEmailDraft || earlyDriveSession.gmailInboxResults ||
      earlyDriveSession.driveFileResults
    );
    const googleJourneyVersionMatches = String(interpretationEnvelope?.stateVersion || '') === String(earlyDriveSession.workspaceStateVersion || 1);
    const exactGoogleJourneyAnswer = aiConfirmedJourneyAnswer && googleJourneyVersionMatches &&
      String(interpretationEnvelope?.activeJourneyResponse?.evidence || '').replace(/\s+/g, ' ').trim().toLowerCase() ===
      String(rawInboundText || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const explicitGoogleDraftCancel = /^(?:CANCEL|STOP|NO)[.! ]*$/i.test(String(rawInboundText || '').trim());
    if (activeGoogleDraft && rawInboundText && !exactGoogleJourneyAnswer && !explicitGoogleDraftCancel && !buttonPayload) {
      return { text: 'Your Google Workspace draft or result list is unchanged. I have not used this message as draft content or selected a file. Reply to the current Google question, or send CANCEL before starting a different request.' };
    }

    if (earlyDriveSession.driveBrowseDraft?.step === 'folderSelect' && /^\d{1,2}$/.test(String(incomingText || '').trim())) {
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
        return { text: `📁 *Files in ${folder.name}*\nAccount: ${draft.accountEmail}\n\n${result.files.map((file,index)=>`${index+1}. *${file.name}*\n   ${file.mimeType}\n   Modified: ${file.modifiedTime || 'Not available'}`).join('\n\n')}\n\nReply with a number to open a file. Reading is read-only.` };
      } catch (_) {
        delete earlyDriveSession.driveBrowseDraft;
        await this.saveSession(waId, earlyDriveSession);
        return { text: 'I could not list that folder. No Drive files were changed.' };
      }
    }
    if (earlyDriveSession.driveFileResults && /^\d{1,2}$/.test(String(incomingText || '').trim())) {
      const selected = earlyDriveSession.driveFileResults.files?.[Number(String(incomingText).trim()) - 1];
      if (!selected) return { text: 'That file number is not in the latest Drive results. Search Drive again.' };
      if (earlyDriveSession.driveManagementDraft?.step === 'folderSelect') {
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
          return { text: `📁 *Google Drive move preview — not moved*\n\nFile: ${draft.file.name}\nDestination folder: ${folder.name}\nAccount: ${draft.accountEmail}\n\nReply YES to move this file, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare the move. The file has not been moved.' };
        }
      }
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
            return { text: `🗑️ *Google Drive deletion preview — not performed*\n\nFile: ${selected.name}\nAccount: ${draft.accountEmail}\nThis moves the file to Google Drive Trash; it is not permanent deletion. Reply YES to confirm or NO to cancel.` };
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
    if (hasWorkspaceAction('LIST_DRIVE', 'SEARCH_DRIVE')) {
      if (workspaceAction === 'SEARCH_DRIVE' && !workspaceQuery) return { text: 'What exact file name or search phrase should I look for in Google Drive?' };
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to search Drive.' };
      const query = workspaceQuery;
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

    const intakeSession = await this.getSession(waId);
    const normalisedMessage = String(text || '').trim();

    // Google Docs creation: deterministic title collection, immutable preview,
    // and the shared explicit-approval execution path.
    if (intakeSession.googleDocDraft) {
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
          return { text: `📄 *Document preview — not created*\n\nDocument: ${draft.title}\nContent: ${content ? 'Text included' : 'Blank document'}\nAccount: ${draft.accountEmail}\n\nReply YES to create this document, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare the Google Doc. Nothing has been created.' };
        }
      }
    }

    if (hasWorkspaceAction('CREATE_GOOGLE_DOC')) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Docs is not configured. Nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      const inlineTitle = String(workspaceTask?.entities?.title || '').trim();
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
          return { text: `📄 *Google Docs creation preview — not created*\n\nDocument: ${inlineTitle}\nAccount: ${accounts[0].email}\n\nReply YES to create this document, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare the Google Doc. Nothing has been created.' };
        }
      }
      intakeSession.googleDocDraft = { step: 'title', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `What should the Google Doc be called? It will be created under ${accounts[0].email}. Reply CANCEL to stop.` };
    }

    if (intakeSession.driveBrowseDraft?.step === 'query') {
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
        return { text: `Choose the folder to open:\n\n${result.folders.map((folder,index)=>`${index+1}. *${folder.name}*`).join('\n')}\n\nReply with its number, or CANCEL.` };
      } catch (_) {
        return { text: 'I could not search Drive folders. Nothing was changed.' };
      }
    }

    if (intakeSession.driveFolderDraft) {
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
          return { text: `📁 *Google Drive folder preview — not created*\n\nFolder: ${name}\nLocation: My Drive (root)\nAccount: ${draft.accountEmail}\n\nReply YES to create this folder, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare that folder. Nothing has been created.' };
        }
      }
    }

    // Drive rename wizard. File selection and the final rename both require
    // deterministic steps; the shared execution service still gates the write on YES.
    if (intakeSession.driveManagementDraft) {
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
          return { text: `${selectionPrompt}\n\n${result.files.map((file,index)=>`${index+1}. *${file.name}*`).join('\n')}\n\nReply with its number, or CANCEL.` };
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
          return { text: `🔐 *Google Drive sharing preview — not shared*\n\nFile: ${draft.file.name}\nRecipient: ${draft.recipient}\nPermission: ${role}\nAccount: ${draft.accountEmail}\n\nReply YES to grant this access, or NO to cancel.` };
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
          return { text: `Choose the destination folder:\n\n${draft.folders.map((folder,index)=>`${index+1}. *${folder.name}*`).join('\n')}\n\nReply with its number, or CANCEL.` };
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
          return { text: `📁 *Google Drive edit preview — not saved*\n\nFile: ${selected.name}\nCurrent characters: ${String(selected.content).length}\nReplacement characters: ${normalisedMessage.length}\n\nNew content:\n${normalisedMessage.slice(0,3000)}${normalisedMessage.length > 3000 ? '…' : ''}\n\nThis replaces the entire existing file. Reply *YES* to save, or *NO* to cancel.` };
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
          return { text: `📁 *Google Drive rename preview — not changed*\n\nAccount: ${draft.accountEmail}\nCurrent name: ${selected.name}\nNew name: ${normalisedMessage}\n\nReply *YES* to rename this exact file, or *NO* to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare that rename. The Drive file has not been changed.' };
        }
      }
    }

    // Google Drive file creation: gather content first, then prepare an immutable
    // execution preview. The only write path is the shared explicit YES approval.
    if (intakeSession.driveWriteDraft) {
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

    if (hasWorkspaceAction('CREATE_DRIVE_FILE')) {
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

    if (hasWorkspaceAction('EDIT_DRIVE_FILE')) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been changed.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in.' };
      intakeSession.driveManagementDraft = { step: 'query', mode: 'edit', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive text file should I edit? Send its current filename or a search phrase. I will replace the complete contents only after your approval.\nAccount: ${accounts[0].email}\nReply CANCEL to stop.` };
    }

    if (hasWorkspaceAction('RENAME_DRIVE_FILE')) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been changed.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in.' };
      intakeSession.driveManagementDraft = { step: 'query', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive file should I rename? Send its current filename or a search phrase.\nAccount: ${accounts[0].email}\nReply CANCEL to stop.` };
    }

    if (hasWorkspaceAction('BROWSE_DRIVE_FOLDER')) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      intakeSession.driveBrowseDraft = { step: 'query', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive folder should I open? Send its name or part of its name.\nAccount: ${accounts[0].email}\nReply CANCEL to stop.` };
    }

    if (hasWorkspaceAction('CREATE_DRIVE_FOLDER')) {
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

    if (hasWorkspaceAction('SHARE_DRIVE_FILE', 'MOVE_DRIVE_FILE', 'DELETE_DRIVE_FILE')) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been changed.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      const mode = workspaceAction === 'SHARE_DRIVE_FILE' ? 'share' : workspaceAction === 'MOVE_DRIVE_FILE' ? 'move' : 'delete';
      intakeSession.driveManagementDraft = { step: 'query', mode, accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive file should I ${mode === 'share' ? 'share' : 'move to Trash'}? Send its filename or a search phrase.\nAccount: ${accounts[0].email}\nReply CANCEL to stop.` };
    }

    // Gmail inbox reading is read-only; selecting/opening a message never changes
    // mailbox state and never enters the send/approval execution queue.
    const gmailInboxSelection = intakeSession.gmailInboxResults;
    if (gmailInboxSelection && /^\d{1,2}$/.test(normalisedMessage)) {
      const selectedIndex = Number(normalisedMessage) - 1;
      const selected = gmailInboxSelection.messages?.[selectedIndex];
      if (!selected) return { text: 'That message number is not in the latest inbox list. Ask me to check your inbox again.' };
      try {
        const message = await this.universalExecution.googleOAuth.getGmailMessage({
          userId:waId,email:gmailInboxSelection.email,messageId:selected.id
        });
        const attachmentText = message.attachments?.length
          ? '\n\nAttachments: ' + message.attachments.map(item => item.filename).join(', ')
          : '';
        return { text: `✉️ *${message.subject}*\nFrom: ${message.from}\nTo: ${message.to}\nDate: ${message.date}\n\n${String(message.body || message.snippet || '').slice(0,5000)}${attachmentText}\n\nThis was read-only. Nothing was changed in Gmail.` };
      } catch (_) {
        return { text: 'I could not open that Gmail message. Your mailbox has not been changed.' };
      }
    }

    if (intakeSession.driveFileResults && /^\d{1,2}$/.test(normalisedMessage)) {
      const selectedIndex = Number(normalisedMessage) - 1;
      const selected = intakeSession.driveFileResults.files?.[selectedIndex];
      if (!selected) return { text: 'That file number is not in the latest Drive results. Search Drive again.' };
      try {
        const file = await this.universalExecution.googleOAuth.getDriveFile({
          userId:waId,email:intakeSession.driveFileResults.email,fileId:selected.id
        });
        const detail = file.content
          ? `\n\nContent preview:\n${String(file.content).slice(0,5000)}`
          : (file.contentNote ? `\n\n${file.contentNote}` : '');
        return { text: `📄 *${file.name}*\nType: ${file.mimeType}\nModified: ${file.modifiedTime || 'Not available'}${file.webViewLink ? `\nOpen: ${file.webViewLink}` : ''}${detail}\n\nRead-only: the file was not changed.` };
      } catch (_) {
        return { text: 'I could not retrieve that Drive file. Nothing in Drive was changed.' };
      }
    }

    const isDriveSearch = hasWorkspaceAction('LIST_DRIVE', 'SEARCH_DRIVE');
    if (isDriveSearch) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to search Drive.' };
      if (workspaceAction === 'SEARCH_DRIVE' && !workspaceQuery) return { text: 'What exact file name or search phrase should I look for in Google Drive?' };
      const query = workspaceQuery;
      try {
        const result = await oauth.listDriveFiles({userId:waId,email:accounts[0].email,query,maxResults:10});
        intakeSession.driveFileResults = {email:accounts[0].email,files:result.files || []};
        await this.saveSession(waId,intakeSession);
        if (!result.files?.length) return { text: query ? `No Drive files matched "${query}".` : 'Your Google Drive has no files to show.' };
        const lines = result.files.map((file,index) =>
          `${index+1}. *${file.name}*\n   ${file.mimeType}\n   Modified: ${file.modifiedTime || 'Not available'}`
        );
        return { text: `📁 *Google Drive — ${accounts[0].email}*\n${lines.join('\n\n')}\n\nReply with a number to retrieve file details and, where supported, a text preview. Nothing will be edited or deleted.` };
      } catch (_) {
        return { text: 'I could not search Google Drive. Your files have not been changed. If Google reports missing access, we can upgrade permissions without deleting the existing connection.' };
      }
    }

    if (hasWorkspaceAction('LIST_CALENDAR')) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Calendar is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to check your calendar.' };
      try {
        const result = await oauth.listCalendarEvents({userId:waId,email:accounts[0].email,maxResults:10});
        if (!result.events?.length) return { text: '📅 Your Google Calendar has no upcoming events to show.' };
        const lines = result.events.map((event,index) =>
          `${index+1}. *${event.summary}*\n   ${event.start}${event.end ? ' – '+event.end : ''}${event.location ? '\n   '+event.location : ''}`
        );
        return { text: `📅 *Upcoming Google Calendar events*\n${lines.join('\n\n')}\n\nRead-only: no events were changed.` };
      } catch (_) {
        return { text: 'I could not retrieve Google Calendar. No events were changed.' };
      }
    }

    if (hasWorkspaceAction('SEARCH_GMAIL', 'READ_GMAIL')) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth || !this.universalExecution?.service) return { text: 'Google Gmail is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to check your inbox.' };
      if (workspaceAction === 'SEARCH_GMAIL' && !workspaceQuery) return { text: 'What exact words or sender should I search for in Gmail?' };
      const query = workspaceQuery;
      try {
        const result = await oauth.listGmailMessages({userId:waId,email:accounts[0].email,query,maxResults:10});
        intakeSession.gmailInboxResults = {email:accounts[0].email,messages:result.messages || []};
        await this.saveSession(waId,intakeSession);
        if (!result.messages?.length) return { text: query ? 'No Gmail messages matched that search.' : 'Your inbox has no messages to show.' };
        const lines = result.messages.map((item,index) =>
          `${index+1}. ${item.unread ? '🔵 ' : ''}${item.subject}\n   From: ${item.from}\n   ${item.date}\n   ${item.snippet}`
        );
        return { text: `📥 *Gmail — ${accounts[0].email}*\n${lines.join('\n\n')}\n\nReply with a message number to open it. Reading is read-only; nothing will be marked read, moved or deleted.` };
      } catch (_) {
        return { text: 'I could not retrieve Gmail. Your mailbox has not been changed. If Google says access is missing, we will upgrade permissions without deleting the existing account connection.' };
      }
    }


    // Universal email action: collect details, prepare an immutable preview,
    // and send only after the user explicitly approves that exact preview.
    if (intakeSession.pendingUniversalExecution && !interpretationEnvelope?.tasks?.length) {
      const pending = intakeSession.pendingUniversalExecution;
      const approvedAnswer = String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase();
      if (aiConfirmedJourneyAnswer && approvedAnswer === 'yes' && /^(YES|APPROVE|SEND IT)$/i.test(normalisedMessage)) {
        const approvalConflict = await findApprovalConflicts(this.db, waId, intakeSession, 'universal');
        if (approvalConflict.blocked) return { text: `🛡️ I have not executed anything. Another approval may also be pending (${(approvalConflict.conflicts || []).join(', ') || approvalConflict.reason}). Resolve or cancel it first, then review this exact preview again.` };
        try {
          const result = await this.universalExecution.service.approveAndExecute({
            executionId: pending.id,
            userId: waId,
            approval: true,
            previewVersion: pending.previewVersion
          });
          delete intakeSession.pendingUniversalExecution;
          await this.saveSession(waId, intakeSession);
          if (result.state === 'SUCCEEDED') {
            const evidence = result.evidence || {};
            const service = pending.service || 'Gmail';
            const reference = evidence.messageId || evidence.eventId || evidence.documentId || evidence.fileId || result.submission?.messageId || result.submission?.eventId || result.submission?.documentId || result.submission?.fileId;
            const action = pending.action || 'send email';
            return { text: service === 'Gmail'
              ? `✅ Gmail confirms your email was sent.\nMessage reference: ${reference || 'confirmed by Google'}.`
              : `✅ ${service} confirms: ${action} completed.\nReference: ${reference || 'confirmed by Google'}.` };
          }
          return { text: '⚠️ Google has not provided enough evidence to confirm the result. I will not resend automatically because that could create a duplicate. I have kept the execution record for reconciliation.' };
        } catch (error) {
          return { text: 'I could not complete that approved action safely. No success has been claimed. Please check the execution again before attempting another send.' };
        }
      }
      if (aiConfirmedJourneyAnswer && approvedAnswer === 'no' && /^(NO|CANCEL|STOP)$/i.test(normalisedMessage)) {
        delete intakeSession.pendingUniversalExecution;
        await this.saveSession(waId, intakeSession);
        return { text: `Cancelled. ${pending.service || 'Google Workspace'} action was not performed; nothing was changed.` };
      }
      return { text: `Your ${pending.service || 'email'} action is awaiting approval. Reply *YES* to perform exactly the preview shown, or *NO* to cancel.` };
    }

    if (intakeSession.universalEmailDraft) {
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
          const prepared = await this.universalExecution.service.prepare({
            userId: waId,
            provider: 'google-workspace',
            domain: 'email',
            action: 'gmail.send',
            accountId: draft.accountEmail,
            input: {
              email: draft.accountEmail,
              message: { to: draft.to, subject: draft.subject, text: normalisedMessage }
            }
          });
          intakeSession.pendingUniversalExecution = {
            id: prepared.id,
            previewVersion: prepared.previewVersion
          };
          delete intakeSession.universalEmailDraft;
          await this.saveSession(waId, intakeSession);
          return {
            text: `✉️ *Email preview — not sent*\n\nFrom: ${draft.accountEmail}\nTo: ${draft.to}\nSubject: ${draft.subject}\n\n${normalisedMessage}\n\nReply *YES* to send this exact email, or *NO* to cancel.`
          };
        } catch (error) {
          return { text: 'I could not prepare that email. Please check the recipient address and try again. Nothing was sent.' };
        }
      }
    }

    if (hasWorkspaceAction('SEND_GMAIL')) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth || !this.universalExecution?.service) {
        return { text: 'Google email is not configured yet. Connect your Google account first; no email has been sent.' };
      }
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) {
        return { text: 'First connect your Gmail account. Send *CONNECT GOOGLE*, complete Google sign-in, then ask me to send the email.' };
      }
      const inlineRecipient = String(workspaceTask?.entities?.recipientEmail || '').trim() || null;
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
    if (intakeSession.workspaceDraft) {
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
          return { text: `📅 *Calendar preview — not created*\n\nTitle: ${draft.title}\nStart: ${draft.start}\nEnd: ${normalisedMessage}\nAccount: ${draft.accountEmail}\n\nReply *YES* to create this exact event, or *NO* to cancel.` };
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
          return { text: `📄 *Document preview — not created*\n\nTitle: ${draft.title}\nAccount: ${draft.accountEmail}\nCharacters: ${normalisedMessage.length}\n\n${normalisedMessage.slice(0,1800)}${normalisedMessage.length > 1800 ? '…' : ''}\n\nReply *YES* to create this exact document, or *NO* to cancel.` };
        } catch (error) {
          return { text: 'I could not prepare that document. Nothing was created.' };
        }
      }
    }

    if (hasWorkspaceAction('CREATE_CALENDAR_EVENT', 'CREATE_GOOGLE_DOC')) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Workspace is not configured yet. Connect your Google account first. Nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to create the event or document.' };
      const isDocs = workspaceAction === 'CREATE_GOOGLE_DOC';
      intakeSession.workspaceDraft = { kind: isDocs ? 'docs' : 'calendar', step: 'title', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: isDocs ? 'What should the document be called?' : 'What is the event or appointment title?' };
    }

    const documentReply = String(text || '').trim().toUpperCase();
    const documentProfile = await this.onboardingEngine.getUserProfile(waId) || {};
    const savedDocuments = Array.isArray(documentProfile.pendingDocuments) ? documentProfile.pendingDocuments : [];
    if (intakeSession.pendingDocumentIntake && intakeSession.onboardingStep === 'ONBOARDING_COMPLETED' && !buttonPayload) {
      const pendingDocumentState = intakeSession.pendingDocumentIntake;
      const expectedDocumentVersion = Number(pendingDocumentState.stateVersion) || 1;
      const suppliedDocumentVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!aiConfirmedJourneyAnswer || suppliedDocumentVersion !== expectedDocumentVersion) {
        return { text: 'I need the answer to the current document question before changing its classification or your career profile. Nothing has been changed. Please answer the question shown above.' };
      }
      pendingDocumentState.stateVersion = expectedDocumentVersion;
      const classification = String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toUpperCase();
      const profile = documentProfile;
      const pendingDocuments = savedDocuments;
      const document = pendingDocuments.find((doc) => doc.objectKey === intakeSession.pendingDocumentIntake.objectKey);
      if (intakeSession.pendingCvProfileDraft && ['CONFIRM CV DETAILS', 'CONFIRM PROFILE', 'YES, ADD DETAILS'].includes(classification)) {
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
        await this.onboardingEngine.saveUserProfile(waId, { jobProfile, pendingDocuments, pendingCvProfileDraft: null, pendingDocumentIntake: null });
        delete intakeSession.pendingCvProfileDraft;
        delete intakeSession.pendingDocumentIntake;
        await this.saveSession(waId, intakeSession);
        return { text: '✅ I have added the CV details you confirmed to your private career profile and attached the original document. No employer has received it. Say *MY CAREER PROFILE* to review your profile.' };
      }
      if (intakeSession.pendingCvProfileDraft && ['CV ONLY', 'KEEP CV ONLY', 'DO NOT ADD DETAILS'].includes(classification)) {
        const jobProfile = { ...(profile.jobProfile || {}), resumeObjectKey: intakeSession.pendingDocumentIntake.objectKey,
          resumeFileName: intakeSession.pendingDocumentIntake.fileName, resumeContentType: intakeSession.pendingDocumentIntake.contentType, resumeUploadedAt: Date.now() };
        const linked = await this.employmentJourney.upsertCandidate({ phone: waId, name: profile.name, profile: jobProfile });
        if (!linked?.success) return { text: 'Your CV is safely stored, but I could not attach it to your career profile yet. Nothing was shared.' };
        await this.onboardingEngine.saveUserProfile(waId, { jobProfile, pendingDocuments, pendingCvProfileDraft: null, pendingDocumentIntake: null });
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
          intakeSession.pendingDocumentIntake.stateVersion = expectedDocumentVersion + 1;
          await this.onboardingEngine.saveUserProfile(waId, {
            pendingDocuments,
            pendingCvProfileDraft: draft,
            pendingDocumentIntake: { ...intakeSession.pendingDocumentIntake }
          });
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
      await this.onboardingEngine.saveUserProfile(waId, { pendingDocuments, pendingCvProfileDraft: null, pendingDocumentIntake: null });
      delete intakeSession.pendingDocumentIntake;
      await this.saveSession(waId, intakeSession);
      return { text: 'I have safely stored your ' + kind.toLowerCase() + ' document. It remains private and has not been sent anywhere.' };
    }


    }
    
    const employerRegistrationSession = await this.getSession(waId);
    if (!buttonPayload && interpretationEnvelope?.tasks?.some(task => task.intent === 'BUSINESS_REGISTRATION' && String(task.entities?.action || '').toUpperCase() === 'REGISTER_EMPLOYER')) {
      employerRegistrationSession.employerRegistrationDraft = { step: 'companyName', data: {}, stateVersion: 1 };
      await this.saveSession(waId, employerRegistrationSession);
      return { text: '🏢 *Register your company with mrAI*\n\nI will collect your company details for review. Registration does not automatically verify your company or give access to jobseekers.\n\n*1/7 — What is your company’s registered name?*\n\nReply CANCEL at any time to stop.' };
    }
    if (buttonPayload === 'register_employer' || buttonPayload === 'connect_job_agent') {
      employerRegistrationSession.employerRegistrationDraft = { step: 'companyName', data: {}, stateVersion: 1 };
      await this.saveSession(waId, employerRegistrationSession);
      return { text: '🏢 *Register your company with mrAI*\n\nFirst, what is your company’s registered name? Registration is subject to verification. Reply CANCEL to stop.' };
    }
    if (employerRegistrationSession.employerRegistrationDraft && aiConfirmedJourneyAnswer) {
      const draft = employerRegistrationSession.employerRegistrationDraft;
      const expectedDraftVersion = Number(draft.stateVersion) || 1;
      const suppliedDraftVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!buttonPayload && suppliedDraftVersion !== expectedDraftVersion) {
        return { text: 'I have not added that to your employer registration because the question changed. Nothing was saved. Please answer the current question shown above.' };
      }
      if (String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase() === 'cancel') {
        delete employerRegistrationSession.employerRegistrationDraft;
        await this.saveSession(waId, employerRegistrationSession);
        return { text: 'Employer registration cancelled. No company details were submitted.' };
      }
      if (draft.step === 'REVIEW') {
        const reviewAnswer = String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase();
        if (!['submit', 'submit employer registration'].includes(reviewAnswer)) {
          return { text: 'Please review the company details shown above. Nothing has been submitted. Reply *SUBMIT EMPLOYER REGISTRATION* to send these exact details, or *CANCEL* to stop.' };
        }
        const request = new Request('https://mrai.internal/api/v25/employer/register', {
          method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft.data)
        });
        const submitted = await submitEmployerRegistration({ request, env: this.env });
        delete employerRegistrationSession.employerRegistrationDraft;
        await this.saveSession(waId, employerRegistrationSession);
        if (submitted.status === 202) return { text: `✅ Your company registration has been received.\n\n*Reference:* ${submitted.body.requestId}\n*Status:* Pending review\n\nOur team must independently verify the company and your authority to represent it. Registration does not publish vacancies or provide access to jobseeker information. We will update you when the review is complete.` };
        if (submitted.status === 409) return { text: 'A registration using this business email is already pending or approved. If you need help, contact the mrAI team.' };
        if (submitted.status === 429) return { text: 'A registration was recently submitted using this email. Please wait before trying again.' };
        return { text: 'I could not accept those details. Please check the company name, business email, phone number and use an HTTPS website address, then start a new registration.' };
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
        draft.stateVersion = expectedDraftVersion + 1;
        await this.saveSession(waId, employerRegistrationSession);
        return { text: next.prompt + '\n\nReply CANCEL to stop.' };
      }
      draft.step = 'REVIEW';
      draft.stateVersion = expectedDraftVersion + 1;
      await this.saveSession(waId, employerRegistrationSession);
      return { text: 'Please review your company registration details:\n\n' + Object.entries(draft.data).map(([key, value]) => `• *${key}:* ${value || 'Not supplied'}`).join('\n') + '\n\nNothing has been submitted. Reply *SUBMIT EMPLOYER REGISTRATION* to send these exact details, or *CANCEL* to stop.' };
    }

    if (!buttonPayload && hasIntent('CV_REQUEST') && interpretationEnvelope?.tasks?.some(task => task.intent === 'CV_REQUEST' && String(task.entities?.action || '').toUpperCase() === 'DELETE_CV')) {
      const saved = await this.onboardingEngine.getUserProfile(waId);
      const jobProfile = saved?.jobProfile || {};
      const key = jobProfile.resumeObjectKey;
      if (!key) return { text: 'There is no saved CV on your job profile.' };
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
        // If the dedicated namespace is not bound, a missing legacy copy cannot
        // prove that a current RESUMES_KV object is absent. Do not claim deletion.
        if (!foundStoredResume && !this.env?.RESUMES_KV) {
          return { text: 'I cannot verify the private CV storage namespace right now. Your CV record has not been changed; please try again later.' };
        }
        const nextJobProfile = { ...jobProfile };
        delete nextJobProfile.resumeObjectKey;
        delete nextJobProfile.resumeFileName;
        delete nextJobProfile.resumeContentType;
        delete nextJobProfile.resumeUploadedAt;
        await this.employmentJourney.upsertCandidate({ phone: waId, name: saved.name, profile: nextJobProfile });
        await this.onboardingEngine.saveUserProfile(waId, { jobProfile: nextJobProfile });
        return { text: '🗑️ Your saved CV has been deleted from private storage. No employer was contacted.' };
      } catch {
        return { text: 'I could not delete your CV right now. It remains saved privately; please try again.' };
      }
    }

    // 0. Anti-Abuse Check
    const abuseCheck = await this.antiAbuse.screenInboundMessage(waId, text);
    if (abuseCheck.isBlocked) {
      return { text: abuseCheck.message };
    }

    let restoredLeverQuestions = false;
    if (!session.pendingLeverQuestions?.applicationId) {
      const durablePending = await this.employmentJourney.getPendingLeverQuestions(waId);
      if (durablePending.success && durablePending.pending) {
        session.pendingLeverQuestions = durablePending.pending;
        restoredLeverQuestions = true;
        await this.saveSession(waId, session);
      }
    }

    // Collect only actual required fields after approval of this exact vacancy.
    if (!buttonPayload && session.pendingLeverQuestions?.applicationId) {
      const pending = session.pendingLeverQuestions;
      const reply = String(text || '').trim();
      const expectedQuestionVersion = Number(pending.stateVersion) || 1;
      const suppliedQuestionVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      const exactQuestionAnswer = aiConfirmedJourneyAnswer && suppliedQuestionVersion === expectedQuestionVersion &&
        String(interpretationEnvelope?.activeJourneyResponse?.evidence || '').replace(/\s+/g, ' ').trim().toLowerCase() === reply.replace(/\s+/g, ' ').trim().toLowerCase();
      if (!exactQuestionAnswer) {
        const current = pending.questions?.[pending.index || 0];
        return { text: `I have not attached that message to the employer's application form because it was not confirmed as an answer to the current question.\n\n${current?.label || 'Please resume the saved application question.'}\n\nNothing was submitted.` };
      }
      if (restoredLeverQuestions && /^(?:hi|hello|hey|menu|help|resume application|continue application)[!. ]*$/i.test(reply)) {
        const current = pending.questions?.[pending.index || 0];
        const choices = current?.options?.length ? '\nOptions: ' + current.options.join(' | ') : '';
        return { text: current
          ? `You have an unfinished application for *${pending.title}* at *${pending.companyName}*. Your previous answers are safe. Reply *RESUME APPLICATION* to continue.\n\nCurrent question: *${current.label}*${choices}`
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
      pending.stateVersion = expectedQuestionVersion + 1;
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


    // Restaurant owners can onboard and maintain their own menu entirely in WhatsApp.
    const menuService = new RestaurantMenuService(this.db);
    const menuText = String(text || '').trim();

    // Exact, customer-authenticated commands for a replacement delivery quote.
    // The approval is bound to the stored quote and consumed before a new,
    // delivery-only Paystack session can be initialized.
    const approveRecoveryCommand = menuText.match(/^APPROVE DELIVERY ([A-Za-z0-9_-]{16,128})$/i);
    const declineRecoveryCommand = menuText.match(/^DECLINE DELIVERY ([A-Za-z0-9_-]{16,128})$/i);
    if (!buttonPayload && (approveRecoveryCommand || declineRecoveryCommand)) {
      const approvalId = (approveRecoveryCommand || declineRecoveryCommand)[1];
      const offer = await menuService.getFoodDeliveryRecoveryOffer(approvalId, waId);
      if (!offer) return { text: 'I could not find a pending delivery quote approval linked to your WhatsApp account. Nothing was charged or booked.' };
      if (declineRecoveryCommand) {
        const declined = await menuService.declineFoodDeliveryRecoveryOffer({ approvalId, customerPhone: waId });
        return { text: declined.declined
          ? 'The replacement delivery quote was declined. No additional payment was taken and no courier was booked. Your original food payment remains recorded; support will need to resolve delivery.'
          : 'I could not safely decline that quote because its approval is no longer pending or has expired. Nothing was charged or booked.' };
      }
      const order = await menuService.getCustomerOrder(offer.order_id, waId);
      if (!order || !order.customer_email || !/^ACCT_[A-Za-z0-9]{6,}$/.test(String(order.paystack_courier_subaccount_code || ''))) {
        return { text: 'I cannot start the separate delivery payment because the customer receipt email or verified Picup payout account is missing. Your approval has not been consumed. Nothing was charged or booked; support must configure the payment route.' };
      }
      if (!this.paystack || typeof this.paystack.initializeFoodDeliveryRecoveryPayment !== 'function') {
        return { text: 'The separate delivery payment connection is not available. Your approval has not been consumed. Nothing was charged or booked.' };
      }
      const approved = await menuService.approveFoodDeliveryRecoveryOffer({ approvalId, customerPhone: waId });
      if (!approved.approved) {
        return { text: approved.reason === 'OFFER_EXPIRED'
          ? 'That replacement courier quote has expired. It cannot be approved or paid. Nothing was charged or booked.'
          : 'I could not verify that exact quote approval. Nothing was charged or booked.' };
      }
      const paymentReference = 'mrai-food-recovery-' + approvalId;
      const claimed = await menuService.claimFoodDeliveryRecoveryPaymentInitialization({
        approvalId, customerPhone: waId, paymentReference
      });
      if (!claimed.claimed) {
        return { text: 'Your exact quote approval was recorded, but payment setup could not be safely claimed. No payment link was created and no courier was booked. Support must reconcile this order; do not approve or pay again.' };
      }
      try {
        const payment = await this.paystack.initializeFoodDeliveryRecoveryPayment({
          email: claimed.payment.customer_email,
          reference: paymentReference,
          orderId: offer.order_id,
          approvalId,
          goodsSubtotalCents: Number(offer.goods_subtotal_cents),
          courierCostCents: Number(offer.courier_cost_cents),
          courierMarginCents: Number(offer.courier_margin_cents),
          courierSubaccount: claimed.payment.paystack_courier_subaccount_code,
          callbackUrl: this.env?.PAYSTACK_CALLBACK_URL
        });
        const expectedAmount = Number(offer.courier_cost_cents) + Number(offer.courier_margin_cents);
        if (Number(payment.amountCents) !== expectedAmount) {
          await menuService.markFoodDeliveryRecoveryPaymentInitializationUncertain(
            approvalId, paymentReference, 'PAYSTACK_RECOVERY_AMOUNT_MISMATCH'
          );
          return { text: 'Paystack returned an amount that does not match the approved delivery quote. Payment setup is locked for reconciliation. Do not pay the link; no courier has been booked.' };
        }
        const saved = await menuService.saveFoodDeliveryRecoveryPaymentInitialization({
          approvalId, customerPhone: waId, paymentReference,
          authorizationUrl: payment.authorizationUrl
        });
        if (!saved) {
          await menuService.markFoodDeliveryRecoveryPaymentInitializationUncertain(
            approvalId, paymentReference, 'PAYSTACK_RECOVERY_LINK_NOT_PERSISTED'
          );
          return { text: 'Paystack may have created the delivery payment session, but mrAI could not safely attach it to your order. The payment attempt is locked. Do not pay; contact support.' };
        }
        return { text: '💳 *Your approved delivery-only payment link is ready*\n\nOrder: *' + offer.order_id +
          '*\nAdditional delivery payment: *R' + (expectedAmount / 100).toFixed(2) +
          '*\nCourier: *' + offer.provider_name + '*\nQuote expires: *' +
          new Date(Number(offer.quote_expires_at)).toLocaleString('en-ZA') +
          '*\n\nPay securely using this Paystack link:\n' + payment.authorizationUrl +
          '\n\nYour food payment is not being charged again. The courier will not be booked until Paystack confirms this separate delivery payment. Do not pay after the quote expiry.' };
      } catch (error) {
        await menuService.markFoodDeliveryRecoveryPaymentInitializationUncertain(
          approvalId, paymentReference, 'PAYSTACK_RECOVERY_INITIALIZATION_OUTCOME_UNKNOWN'
        );
        console.error('[food-delivery-recovery-payment] initialization failed:', error?.message || 'unknown');
        return { text: 'I could not confirm whether Paystack created the delivery payment session. The attempt is locked to prevent duplicate payment. Do not pay or retry; contact support with order ' + offer.order_id + '.' };
      }
    }


    // Public restaurant discovery is selected by AI brandId and area entities.
    // A missing area becomes a version-bound follow-up question, never a raw-text brand guess.
    const publicRestaurantTask = foodTask || taskForIntent('RETAIL_SHOPPING') || taskForIntent('GIFT_OR_DELIVERY_TO_OTHER');
    const publicRestaurantEntities = publicRestaurantTask?.entities || {};
    const pendingRestaurantBrand = session.pendingPublicRestaurantBrand || null;
    const pendingRestaurantAnswer = Boolean(pendingRestaurantBrand && aiConfirmedJourneyAnswer &&
      Number(interpretationEnvelope?.stateVersion) === (Number(session.pendingPublicRestaurantBrandVersion) || 1));
    const requestedBrandId = String(publicRestaurantEntities.brandId || '').trim().toLowerCase();
    const restaurantRequest = pendingRestaurantAnswer
      ? { brandId: pendingRestaurantBrand, area: rawInboundText.trim(), needsArea: false, resumed: true }
      : (CLICK_COLLECT_BRANDS[requestedBrandId]
        ? {
            brandId: requestedBrandId,
            area: String(publicRestaurantEntities.area || session.activeAddress || '').trim(),
            needsArea: !String(publicRestaurantEntities.area || session.activeAddress || '').trim(),
            resumed: false
          }
        : null);
    if (!buttonPayload && restaurantRequest) {
      const brand = CLICK_COLLECT_BRANDS[restaurantRequest.brandId];
      if (restaurantRequest.needsArea) {
        session.pendingPublicRestaurantBrand = restaurantRequest.brandId;
        session.pendingPublicRestaurantBrandVersion = 1;
        await this.saveSession(waId, session);
        return { text: 'Absolutely. Which suburb and city should I check for the nearest ' + brand.name + ' branch?' };
      }
      delete session.pendingPublicRestaurantBrand;
      delete session.pendingPublicRestaurantBrandVersion;
      await this.saveSession(waId, session);
      const adapter = this.commerce.publicClickCollect.get(restaurantRequest.brandId);
      if (!adapter) return { text: 'I recognise ' + brand.name + ', but its ordering route is not available yet. Nothing has been ordered.' };
      const branch = await adapter.discover({ area: restaurantRequest.area });
      if (!branch.available) {
        if (branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED' && brand.orderUrl) {
          return { text: 'I have your ' + brand.name + ' request and your area, but mrAI’s live menu/order connection is not configured yet. I will not pretend to place the order. You can complete it safely through the official ordering site: ' + brand.orderUrl + '\n\nThat order will be placed directly with ' + brand.name + ', not through mrAI.' };
        }
        const reason = branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'
          ? 'The verified public ordering connection for ' + brand.name + ' is not configured yet. I cannot retrieve a live branch or menu.'
          : 'I could not verify a usable customer ordering channel for ' + brand.name + ' in ' + restaurantRequest.area + '.';
        return { text: reason + ' I will not invent availability, menu items or prices, and nothing has been ordered.' };
      }
      const items = await adapter.fetchCatalog({ area: restaurantRequest.area, channelUrl: branch.channelUrl });
      if (!items.length) return { text: 'I verified a public collection channel for ' + branch.brandName + ' in ' + restaurantRequest.area + ', but could not retrieve a verified live menu. Nothing has been ordered.\n' + branch.channelUrl };
      return { text: '🍽️ *' + branch.brandName + ' — ' + (branch.branch || restaurantRequest.area) + '*\nLive menu checked: ' + new Date().toISOString() + '\n\n' + items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\n') + '\n\nTell me what you want. I will show you the full basket and ask for your approval before placing anything.' };
    }

    // Universal open-world business discovery: national chains, independents and specialist retailers.
    const businessDiscoveryTask = taskForIntent('FOOD_GROCERY_ORDER') || taskForIntent('RETAIL_SHOPPING') || taskForIntent('GIFT_OR_DELIVERY_TO_OTHER');
    const businessDiscoveryAction = String(businessDiscoveryTask?.entities?.action || '').toUpperCase();
    if (!buttonPayload && ['FIND_STORE', 'CLICK_AND_COLLECT'].includes(businessDiscoveryAction)) {
      const query = String(businessDiscoveryTask?.entities?.storeName || '').trim();
      const area = String(businessDiscoveryTask?.entities?.area || '').trim();
      if (query && area) {
        const discovery = await this.commerce.publicClickCollect.discoverAnyBusiness({ query, area, fulfilment: 'CLICK_AND_COLLECT' });
        if (!discovery.available) {
          if (discovery.code === 'HUMAN_SELECTION_REQUIRED' && discovery.candidates?.length) {
            const choices = discovery.candidates.map((item, index) => (index + 1) + '. ' + (item.title || 'Possible store page') + '\n' + item.url).join('\n\n');
            return { text: 'I found possible public store pages, but could not prove the exact branch and collection service automatically. Please check these links and tell me which is the correct branch. I will not treat them as verified stock or checkout options yet.\n\n' + choices };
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
    if (!buttonPayload && (businessAction === 'SET_RESTAURANT_PAYOUT_ACCOUNT' || foodAction === 'GET_ORDER_STATUS' || foodAction === 'PAY_ORDER')) {
      const payoutCode = String(businessTask?.entities?.subaccountCode || '').trim();
      if (businessAction === 'SET_RESTAURANT_PAYOUT_ACCOUNT' && /^ACCT_[A-Za-z0-9]{6,}$/.test(payoutCode)) {
        const saved = await menuService.setPaystackSubaccount(waId, payoutCode);
        return { text: saved
          ? '✅ Restaurant Paystack payout account saved. Future food orders can route the restaurant share directly to this subaccount.'
          : '🛡️ I have not changed the payout destination. Account binding is disabled until the Paystack recipient is independently verified and the exact change is approved.' };
      }

      const orderId = String(foodTask?.entities?.orderId || '').trim();
      const validOrderId = /^[A-Za-z0-9_-]{6,100}$/.test(orderId);
      if ((foodAction === 'GET_ORDER_STATUS' || foodAction === 'PAY_ORDER') && !validOrderId) {
        return { text: 'Please provide the exact order reference. I have not retrieved or changed any order.' };
      }
      if (foodAction === 'GET_ORDER_STATUS') {
        const order = await menuService.getCustomerOrder(orderId, waId);
        if (!order) return { text: 'I could not find an order with that number belonging to your WhatsApp account.' };
        const recovery = await menuService.getLatestFoodDeliveryRecoveryForOrder(orderId, waId);
        if (order.status === 'PAID' && !order.courier_booking_id && recovery) {
          const expiry = new Date(Number(recovery.quote_expires_at)).toLocaleString('en-ZA');
          const additionalAmount = (Number(recovery.customer_total_cents) / 100).toFixed(2);
          if (recovery.offer_state === 'PENDING_APPROVAL' &&
              Number(recovery.approval_expires_at) > Date.now() &&
              Number(recovery.quote_expires_at) > Date.now()) {
            return { text: '📦 *Order status: ' + orderId + '*\n\nYour original food payment is confirmed. A replacement ' +
              recovery.provider_name + ' delivery quote is waiting for your approval. Additional delivery payment: *R' +
              additionalAmount + '*; ETA: *' + recovery.eta_minutes + ' minutes*; quote expires: *' + expiry +
              '*\n\nNothing has been charged or booked for this replacement. Reply exactly:\n*APPROVE DELIVERY ' +
              recovery.approval_id + '* or *DECLINE DELIVERY ' + recovery.approval_id + '*.' };
          }
          if (recovery.offer_state === 'PAYMENT_PENDING' &&
              recovery.payment_initialization_state === 'READY' &&
              recovery.payment_state === 'PENDING' &&
              Number(recovery.quote_expires_at) > Date.now() &&
              recovery.payment_authorization_url) {
            return { text: '📦 *Order status: ' + orderId + '*\n\nYour original food payment is confirmed and you approved the replacement delivery. The separate delivery-only payment is still pending.\n\nAdditional delivery payment: *R' +
              additionalAmount + '*\nQuote expires: *' + expiry + '*\nPay securely using the existing Paystack link:\n' +
              recovery.payment_authorization_url + '\n\nDo not pay more than once. The courier will not be booked until Paystack confirms this payment.' };
          }
          if (recovery.offer_state === 'PAYMENT_PENDING' &&
              Number(recovery.quote_expires_at) <= Date.now()) {
            return { text: '⚠️ *Order status: ' + orderId + '*\n\nThe replacement delivery quote has expired. Do not pay its old Paystack link. If you already paid, do not pay again; Paystack confirmation and support reconciliation are required. No courier booking will be attempted against the expired quote.' };
          }
          if (recovery.offer_state === 'PAYMENT_PENDING' &&
              recovery.payment_initialization_state === 'PROCESSING') {
            return { text: '📦 *Order status: ' + orderId + '*\n\nYour approval for the replacement delivery was recorded. Paystack payment-link setup is still being checked; no usable link is confirmed and no courier has been booked. Do not pay again or retry. Ask support to reconcile if this does not update.' };
          }
          if (recovery.payment_state === 'VERIFIED' &&
              ['PAYMENT_VERIFIED','BOOKING_PROCESSING'].includes(recovery.offer_state)) {
            return { text: '📦 *Order status: ' + orderId + '*\n\nYour original food payment and separate replacement delivery payment are both verified. mrAI is processing the Picup booking. No further payment is required. Do not pay again.' };
          }
          if (recovery.offer_state === 'UNCERTAIN' || recovery.payment_initialization_state === 'UNCERTAIN' ||
              (recovery.payment_state === 'VERIFIED' && recovery.offer_state !== 'BOOKED')) {
            return { text: '⚠️ *Order status: ' + orderId + '*\n\nYour original food payment is confirmed.' +
              (recovery.payment_state === 'VERIFIED' ? ' The separate replacement delivery payment is also verified.' : '') +
              ' The replacement delivery is under support reconciliation. No further payment or automatic courier booking will be attempted. Please do not pay again.' };
          }
          if (['EXPIRED','DECLINED','REJECTED'].includes(recovery.offer_state)) {
            return { text: '⚠️ *Order status: ' + orderId + '*\n\nThe replacement delivery quote is ' +
              recovery.offer_state.toLowerCase() + '. No further payment or courier booking has been made for this quote. Your original food payment remains recorded. Support must arrange the next step; please do not pay again.' };
          }
          if (recovery.offer_state === 'APPROVED') {
            return { text: 'Your approval for the exact replacement delivery quote was recorded, but payment setup is not confirmed. No courier has been booked. Support must reconcile order ' + orderId + '; do not pay again.' };
          }
        }
        const statusText = {
          PENDING_RESTAURANT: 'Waiting for the restaurant to accept.',
          ACCEPTED_BY_RESTAURANT: 'Restaurant accepted. Waiting for your payment.',
          PAYMENT_PENDING: 'Waiting for Paystack to confirm your payment.',
          PAID: 'Payment verified. Courier booking is pending.',
          COURIER_BOOKED: 'Courier booked. Your order is being prepared for collection.',
          PICKED_UP: 'Courier has collected your order.',
          IN_TRANSIT: 'Your order is on its way.',
          DELIVERED: 'Your order has been delivered.',
          DELIVERY_FAILED: 'Courier reported a delivery problem. Support intervention is required.',
          REJECTED_BY_RESTAURANT: 'Restaurant declined the order. No payment was taken.',
          CANCELLED: 'Order request was cancelled.',
          EXPIRED: 'The courier quote expired before payment was completed. No payment was taken.'
        };
        if (order.status === 'PAYMENT_PENDING' && order.payment_status === 'PENDING' &&
            Number(order.quote_expires_at) <= Date.now()) {
          statusText.PAYMENT_PENDING = 'The courier quote expired after the Paystack link was created. Do not pay the old link; it may still be active. If you already paid, do not pay again and contact support.';
        }
        if (order.status === 'PAID' && order.courier_booking_state === 'REJECTED' &&
            order.courier_booking_error === 'COURIER_QUOTE_EXPIRED') {
          statusText.PAID = 'Your payment is confirmed, but the courier quote expired before a booking was made. No courier has been booked. Do not pay again. A fresh delivery quote and your approval are required before mrAI can proceed.';
        } else if (order.status === 'PAID' && order.courier_booking_state === 'UNCERTAIN') {
          statusText.PAID = 'Your payment is confirmed, but the courier booking outcome is uncertain. No second booking will be attempted until support verifies the courier record. Do not pay again.';
        }
        return { text: `📦 *Order status: ${orderId}*\n\n${statusText[order.status] || 'We are checking the order.'}${order.courier_eta_minutes ? `\nCourier ETA: ${order.courier_eta_minutes} minutes.` : ''}${order.courier_tracking_url ? `\nTrack delivery: ${order.courier_tracking_url}` : ''}` };
      }

      const email = String(foodTask?.entities?.email || '').trim().toLowerCase();
      if (foodAction === 'PAY_ORDER') {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { text: 'Please provide the email address for the payment receipt. No payment link has been created.' };
        const order = await menuService.getCustomerOrder(orderId, waId);
        if (!order) return { text: 'I could not find an order with that number belonging to your WhatsApp account.' };
        const quoteExpired = Number(order.quote_expires_at) <= Date.now();
        if (order.payment_status === 'PAID') {
          return { text: `✅ Paystack has already confirmed payment for order *${orderId}*. Do not pay again. Ask me for the order status to see the courier or support update.` };
        }
        if (order.payment_status === 'PENDING' && quoteExpired) {
          return { text: `⚠️ The delivery quote for order *${orderId}* has expired. Do not use the old Paystack link. The link may still be active because mrAI cannot cancel a checkout already created at Paystack. If you already paid, do not pay again; wait for Paystack confirmation and contact support.` };
        }
        if (order.payment_initialization_state === 'READY' && order.payment_authorization_url) {
          return { text: `💳 *Your payment link is ready*\n\nOrder: *${orderId}*\nTotal: *R${(Number(order.customer_total_cents) / 100).toFixed(2)}*\nCourier quote valid until: *${new Date(Number(order.quote_expires_at)).toLocaleString('en-ZA')}*\n\nPay securely using this existing Paystack link:\n${order.payment_authorization_url}\n\nDo not create another payment. Do not pay after the courier quote expiry. Your order is not paid until Paystack confirms it.` };
        }
        if (order.payment_initialization_state === 'PROCESSING' || order.payment_initialization_state === 'UNCERTAIN') {
          return { text: 'Payment setup is already in progress or needs reconciliation. I will not create another payment session and risk duplicate payment attempts. Please contact support with order ' + orderId + '.' };
        }
        if (order.status !== 'ACCEPTED_BY_RESTAURANT' || order.payment_status !== 'NOT_STARTED') {
          return { text: 'This order is not ready for payment. Ask me for the order status if needed.' };
        }
        if (quoteExpired) {
          return { text: 'The delivery quote has expired. Please place the order again so I can get a fresh courier quote.' };
        }
        const courierSubaccount = this.env?.COURIER_PAYSTACK_SUBACCOUNT;
        if (!order.paystack_subaccount_code || !courierSubaccount) {
          return { text: 'Payment is not enabled yet: the restaurant and courier Paystack payout accounts must both be configured. No payment link has been created.' };
        }
        const marginCents = Number(order.customer_total_cents) - Number(order.item_price_cents) - Number(order.courier_amount_cents);
        const paymentReference = `mrai-food-${order.order_id}`;
        const claimed = await menuService.claimPaymentInitialization({
          orderId, customerPhone: waId, email, reference: paymentReference,
          restaurantSubaccount: order.paystack_subaccount_code,
          courierSubaccount,
          expectedRestaurantShareCents: Number(order.item_price_cents),
          expectedCourierShareCents: Number(order.courier_amount_cents),
          expectedPlatformShareCents: marginCents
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

    // Owner-authenticated, bounded delay report. The revised ETA is recorded and sent to the customer.
    const prepDelayCommand = String(text || '').trim().match(/^DELAY\s+ORDER\s+([A-Za-z0-9_-]{6,100})\s+MINUTES\s+(\d{1,3})$/i);
    if (prepDelayCommand) {
      const result = await menuService.reportPreparationDelay(waId, prepDelayCommand[1], Number(prepDelayCommand[2]));
      if (!result.updated) return { text: 'I could not record that delay. The order must be paid, verified and still awaiting food preparation or courier booking; enter 5–120 additional minutes.' };
      return { text: `Delay recorded for order *${prepDelayCommand[1]}*. The customer will receive the revised ETA: ${new Date(result.revisedEta).toLocaleString('en-ZA')}.` };
    }

    // Exact, owner-authenticated command. This is a status confirmation, not an AI inference.
    const readyOrderCommand = String(text || '').trim().match(/^READY\s+ORDER\s+([A-Za-z0-9_-]{6,100})$/i);
    if (readyOrderCommand) {
      const result = await menuService.confirmOrderReady(waId, readyOrderCommand[1]);
      if (!result.updated) {
        return { text: 'I could not confirm that order as ready. Check the exact order reference, restaurant account and verified payment status. No courier was booked.' };
      }
      return {
        text: `✅ Order *${readyOrderCommand[1]}* marked ready. The customer notification is safely queued; mrAI will now attempt the courier booking and confirm once the courier accepts it.`
      };
    }

    // Restaurant order and menu operations are dispatched only by bounded AI action enums.
    if (!buttonPayload && ['ACCEPT_RESTAURANT_ORDER', 'REJECT_RESTAURANT_ORDER'].includes(businessAction)) {
      const orderId = String(businessTask?.entities?.orderId || '').trim();
      if (!/^[A-Za-z0-9_-]{6,100}$/.test(orderId)) {
        return { text: 'I could not verify the exact restaurant order reference. No order was changed.' };
      }
      const decision = businessAction === 'ACCEPT_RESTAURANT_ORDER' ? 'ACCEPTED_BY_RESTAURANT' : 'REJECTED_BY_RESTAURANT';
      const result = await menuService.decideOrder(waId, orderId, decision);
      if (!result.updated) {
        const messages = {
          NOT_AUTHORISED: 'That order is not assigned to this restaurant account.',
          NOT_PENDING: 'That order is no longer awaiting a decision, or the order number is incorrect.',
          QUOTE_EXPIRED: 'The courier quote has expired. Please ask the customer to place the order again for a fresh quote.',
          MENU_CHANGED: 'The menu, item availability, price or pickup address changed after the order was placed. The order was rejected and no payment link can be created.',
          ALREADY_DECIDED: 'That order has already been actioned.'
        };
        if (result.reason === 'MENU_CHANGED' && result.customerPhone) {
          return { text: `${messages[result.reason]} The customer notification is safely queued; no payment link was created and no payment was taken.` };
        }
        return { text: messages[result.reason] || 'I could not update that order.' };
      }
      const accepted = decision === 'ACCEPTED_BY_RESTAURANT';
      return {
        text: accepted
          ? '✅ Order accepted. The customer notification is safely queued. Do not prepare it yet: payment and courier booking are not confirmed.'
          : 'Order rejected. The customer notification is safely queued. No payment was taken.'
      };
    }
    // The exact customer command is parsed deterministically; cancellation must
    // not depend on an AI intent classifier recognising the user's own order ID.
    const explicitCancelOrderCommand = String(text || '').trim()
      .match(/^CANCEL\s+ORDER\s+([A-Za-z0-9_-]{6,100})$/i);
    if (!buttonPayload && (foodAction === 'CANCEL_ORDER' || explicitCancelOrderCommand)) {
      const orderId = explicitCancelOrderCommand?.[1] || String(foodTask?.entities?.orderId || '').trim();
      if (!/^[A-Za-z0-9_-]{6,100}$/.test(orderId)) {
        return { text: 'I could not verify the exact order reference. No order was cancelled.' };
      }
      let result = await menuService.cancelPendingOrder(waId, orderId);
      if (!result.updated && result.reason === 'NOT_PENDING') {
        result = await menuService.requestUnresolvedPaidOrderCancellation(waId, orderId);
        if (result.updated) {
          return {
            text: result.notificationQueued
              ? `⚠️ Your cancellation request for paid order *${orderId}* has been recorded. A notification has been queued for the restaurant instructing them not to dispatch or hand over the food; delivery of that notice is not yet confirmed. Support must now initiate the full original-payment refund through independent two-person review. No refund has been submitted yet; once submitted, we will track it until Paystack confirms the outcome.`
              : `⚠️ Your cancellation request for paid order *${orderId}* has been recorded, but the restaurant notification needs support attention. Your full original-payment refund still requires independent two-person review. No refund has been submitted yet.`
          };
        }
      }
      if (!result.updated) {
        const messages = {
          NOT_PENDING: 'That order is no longer awaiting the restaurant, and it does not qualify for the unresolved paid-order cancellation process.',
          NOT_AUTHORISED: 'That order does not belong to this WhatsApp number.',
          QUOTE_EXPIRED: 'That delivery quote has expired. The order cannot be cancelled through this request.',
          ALREADY_DECIDED: 'The restaurant has already actioned that order.',
          ALREADY_REQUESTED: 'Your cancellation request for this paid order is already recorded. The refund has not been submitted automatically.',
          NOT_ELIGIBLE: 'I cannot safely cancel that paid order. It must be paid, split-verified, unresolved after the preparation escalation, and have no courier or replacement-delivery payment in progress.',
          NOT_FOUND: 'I could not find that order.'
        };
        return { text: messages[result.reason] || 'I could not safely cancel that order.' };
      }
      return {
        text: result.notificationQueued
          ? `❌ Order *${orderId}* cancelled. No payment was taken. A notification to ${result.restaurantName} has been safely queued.`
          : `❌ Order *${orderId}* cancelled. No payment was taken. The restaurant notification could not be queued; support must notify the restaurant before any preparation.`
      };
    }
    if (!buttonPayload && ['PAUSE_RESTAURANT', 'RESUME_RESTAURANT'].includes(businessAction)) {
      const pause = businessAction === 'PAUSE_RESTAURANT';
      const changed = await menuService.setRestaurantStatus(waId, pause ? 'PAUSED' : 'ACTIVE');
      return { text: changed ? (pause ? '⏸️ Your restaurant is paused. Customers will not see your menu until you resume orders.' : '✅ Your restaurant is taking orders again. Your confirmed menu is live.') : '🛡️ I have not changed your restaurant status. This write is temporarily disabled until it is protected by an exact, action-specific approval.' };
    }
    if (!buttonPayload && session.restaurantStockApproval) {
      const pending = session.restaurantStockApproval;
      const answer = String(text || '').trim();
      if (!aiConfirmedJourneyAnswer || Number(interpretationEnvelope?.stateVersion) !== Number(pending.stateVersion)) {
        return { text: 'I have not changed stock. Please confirm the exact item and action shown in the pending request.' };
      }
      if (/^no[.! ]*$/i.test(answer)) {
        await releaseActionApproval(this.db, {
          userId: waId, approvalId: pending.approvalId, domain: 'RESTAURANT_MENU',
          action: 'UPDATE_ITEM_AVAILABILITY', resourceId: pending.approvalId,
          payloadHash: pending.payloadHash
        });
        delete session.restaurantStockApproval;
        await this.saveSession(waId, session);
        return { text: 'Cancelled. The menu stock was not changed.' };
      }
      if (!/^yes[.! ]*$/i.test(answer)) return { text: 'Reply *YES* to confirm this exact stock change, or *NO* to cancel.' };
      if (Number(pending.expiresAt) <= Date.now()) {
        await releaseActionApproval(this.db, {
          userId: waId, approvalId: pending.approvalId, domain: 'RESTAURANT_MENU',
          action: 'UPDATE_ITEM_AVAILABILITY', resourceId: pending.approvalId,
          payloadHash: pending.payloadHash
        });
        delete session.restaurantStockApproval;
        await this.saveSession(waId, session);
        return { text: 'This stock-change approval expired. Nothing was changed. Please request it again.' };
      }
      try {
        await menuService.updateItemAvailabilityWithApproval({
          ownerPhone: waId, restaurantId: pending.restaurantId,
          itemId: pending.itemId, available: pending.available,
          expectedItemsJson: pending.expectedItemsJson, nextItemsJson: pending.nextItemsJson,
          approvalId: pending.approvalId, payloadHash: pending.payloadHash,
          expiresAt: pending.expiresAt
        });
        delete session.restaurantStockApproval;
        await this.saveSession(waId, session);
        return { text: pending.available
          ? `✅ *${pending.itemName}* is back on your menu and available to customers.`
          : `✅ *${pending.itemName}* is marked sold out and hidden from customer searches.` };
      } catch {
        return { text: '🛡️ I could not verify the stock update and approval as one transaction. Nothing is reported as changed. Please check the menu before trying again.' };
      }
    }
    if (!buttonPayload && ['MARK_ITEM_UNAVAILABLE', 'MARK_ITEM_AVAILABLE'].includes(businessAction)) {
      const itemName = String(businessTask?.entities?.itemName || '').trim();
      if (!itemName) return { text: 'I could not identify the exact menu item. Nothing was changed.' };
      const available = businessAction === 'MARK_ITEM_AVAILABLE';
      const preview = await menuService.prepareItemAvailabilityChange(waId, itemName, available);
      if (!preview.found) return { text: preview.ambiguous
        ? 'I found more than one exact matching menu item. Nothing was changed.'
        : 'I could not find that exact item on your active menu. Nothing was changed.' };
      if (preview.unchanged) return { text: `* ${preview.itemName}* is already marked ${available ? 'available' : 'sold out'}.` };
      if (!this.db?.prepare || typeof this.db.batch !== 'function') {
        return { text: '🛡️ Secure approval storage is unavailable. No stock change was made.' };
      }
      const approvalId = `restaurant-stock:${crypto.randomUUID()}`;
      const payloadHash = await hashApprovalPayload({
        ownerPhone: String(waId), restaurantId: preview.restaurantId,
        itemId: preview.itemId, expectedItemsJson: preview.expectedItemsJson,
        nextItemsJson: preview.nextItemsJson, available
      });
      const expiresAt = Date.now() + 5 * 60 * 1000;
      const reserved = await reserveActionApproval(this.db, {
        userId: waId, approvalId, domain: 'RESTAURANT_MENU',
        action: 'UPDATE_ITEM_AVAILABILITY', resourceId: approvalId,
        payloadHash, expiresAt
      });
      if (!reserved) return { text: '🛡️ Another action is awaiting your approval. Resolve it first; no stock change was made.' };
      session.restaurantStockApproval = {
        approvalId, payloadHash, expiresAt, stateVersion: Number(interpretationEnvelope?.stateVersion) || 1,
        restaurantId: preview.restaurantId, itemId: preview.itemId, itemName: preview.itemName,
        available, expectedItemsJson: preview.expectedItemsJson, nextItemsJson: preview.nextItemsJson
      };
      await this.saveSession(waId, session);
      return { text: `Please confirm this exact stock change for *${preview.restaurantName}*:\n\nItem: *${preview.itemName}*\nChange: *${available ? 'MARK AVAILABLE' : 'MARK SOLD OUT'}*\n\nReply *YES* to approve this one change, or *NO* to cancel. Approval expires in 5 minutes.` };
    }
    if (!buttonPayload && businessAction === 'UPDATE_MENU_ITEM_PRICE') {
      const itemName = String(businessTask?.entities?.itemName || '').trim();
      const priceText = String(businessTask?.entities?.price || businessTask?.entities?.amount || '').replace(/[^0-9.,]/g, '');
      const amount = Number(priceText.replace(',', '.'));
      if (!itemName || !Number.isFinite(amount) || amount <= 0 || amount > 100000) {
        return { text: 'I could not verify the exact menu item and price. Nothing was changed.' };
      }
      const result = await menuService.updateItemPrice(waId, itemName, Math.round(amount * 100));
      if (result.updated) return { text: `✅ Updated *${result.itemName}* to *R${amount.toFixed(2)}*. This owner-confirmed price refreshes your menu's 30-day verification period. Customers will see the new price.` };
      return { text: result.ambiguous
        ? 'I found more than one matching item. Please use the exact full menu item name.'
        : (result.reason === 'CENTRAL_ACTION_APPROVAL_REQUIRED' ? '🛡️ I have not changed the price. This write is temporarily disabled until exact action-specific approval is connected.' : 'I could not find that item on your restaurant menu. Please use its exact menu name.') };
    }

    if (!buttonPayload && interpretationEnvelope?.tasks?.some(task => ['BUSINESS_REGISTRATION', 'BUSINESS_HELP'].includes(task.intent) && String(task.entities?.action || '').toUpperCase() === 'ADD_RESTAURANT_MENU')) {
      session.restaurantMenuStep = 'NAME';
      session.restaurantMenuStateVersion = 1;
      session.restaurantMenuDraft = {};
      await this.saveSession(waId, session);
      return { text: `🍽️ *Let's add your restaurant to mrAI*\n\nWhat is the restaurant's name?` };
    }
    if (!buttonPayload && session.restaurantMenuStep) {
      const expectedMenuVersion = Number(session.restaurantMenuStateVersion) || 1;
      if (!aiConfirmedJourneyAnswer || Number(interpretationEnvelope?.stateVersion) !== expectedMenuVersion) {
        return { text: 'I have not used that message to change your restaurant menu because it was not confirmed as an answer to the current menu question. Your saved menu draft is unchanged.' };
      }
      const advanceMenuStep = (nextStep) => {
        session.restaurantMenuStep = nextStep;
        if (nextStep) session.restaurantMenuStateVersion = expectedMenuVersion + 1;
        else delete session.restaurantMenuStateVersion;
      };
      const step = session.restaurantMenuStep;
      if (/^(?:cancel|stop|exit)[.! ]*$/i.test(menuText)) {
        const approval = session.restaurantMenuDraft?.approval;
        if (approval && this.db?.prepare) await releaseActionApproval(this.db, { userId: waId, approvalId: approval.id, domain: 'RESTAURANT_MENU', action: 'PUBLISH_RESTAURANT_MENU', resourceId: approval.id, payloadHash: approval.payloadHash });
        advanceMenuStep(null);
        session.restaurantMenuDraft = null;
        await this.saveSession(waId, session);
        return { text: 'No problem. Your restaurant menu setup has been cancelled.' };
      }
      if (step === 'NAME') {
        if (menuText.length < 2 || menuText.length > 100) return { text: 'Please send the restaurant name (2–100 characters).' };
        session.restaurantMenuDraft = { restaurantName: menuText };
        advanceMenuStep('AUTH');
        await this.saveSession(waId, session);
        return { text: `Thanks. Before we continue, are you the owner or authorised manager of *${menuText}*? Reply *YES* to confirm, or *NO* to cancel.` };
      }
      if (step === 'AUTH') {
        if (/^no\b/i.test(menuText)) {
          advanceMenuStep(null);
          session.restaurantMenuDraft = null;
          await this.saveSession(waId, session);
          return { text: 'Understood. Only the restaurant owner or an authorised manager should publish its menu.' };
        }
        if (!/^yes\b/i.test(menuText)) return { text: 'Please reply *YES* if you are authorised to manage this restaurant, or *NO* to cancel.' };
        advanceMenuStep('ADDRESS');
        await this.saveSession(waId, session);
        return { text: 'Great. What is the restaurant\'s full street address, including suburb and city? Couriers need this exact pickup location.' };
      }
      if (step === 'ADDRESS_ONLY') {
        if (menuText.length < 8 || menuText.length > 240) return { text: 'Please send the full street address, including suburb and city.' };
        const updated = await menuService.updatePickupAddress(waId, menuText);
        advanceMenuStep(null);
        await this.saveSession(waId, session);
        return { text: updated ? '✅ Your restaurant pickup address has been updated. New courier quotes will use this address.' : 'I could not update the address. Please check that your restaurant menu is published.' };
      }
      if (step === 'ADDRESS') {
        if (menuText.length < 8 || menuText.length > 240) return { text: 'Please send the full street address, including suburb and city.' };
        session.restaurantMenuDraft = { ...(session.restaurantMenuDraft || {}), pickupAddress: menuText };
        advanceMenuStep('ITEMS');
        await this.saveSession(waId, session);
        return { text: 'Thanks. Now send the menu as text (one item and price per line), or send a clear JPG, PNG or WEBP menu photo. Example:\n\nChicken burger - R65\nBeef burger - R79\nChips - R25\n\nI will show you the extracted items and prices for checking before anything is published.' };
      }
      if (step === 'ITEMS') {
        const items = parseRestaurantMenu(menuText);
        if (!items.length) return { text: 'I could not read any reliable item-and-price pairs. Please use one per line, like *Chicken burger - R65*. I will not guess missing prices.' };
        if (!this.db?.prepare) return { text: '🛡️ Secure approval storage is unavailable. Your menu has not been published. Please try again later.' };
        const approvalConflict = await findApprovalConflicts(this.db, waId, session, 'restaurant-menu');
        if (approvalConflict.blocked) return { text: `🛡️ Another approval is already pending (${(approvalConflict.conflicts || []).join(', ') || approvalConflict.reason}). Your menu has not been published. Resolve that action first.` };
        const draft = { ...(session.restaurantMenuDraft || {}), items };
        const approvalId = `restaurant-menu:${crypto.randomUUID()}`;
        const payloadHash = await hashApprovalPayload({
          ownerPhone: String(waId), restaurantName: draft.restaurantName,
          pickupAddress: draft.pickupAddress || null, items
        });
        const expiresAt = Date.now() + 10 * 60 * 1000;
        const reserved = await reserveActionApproval(this.db, {
          userId: waId, approvalId, domain: 'RESTAURANT_MENU',
          action: 'PUBLISH_RESTAURANT_MENU', resourceId: approvalId,
          payloadHash, expiresAt
        });
        if (!reserved) return { text: '🛡️ Another action is already awaiting your approval. Your menu has not been published. Resolve that approval first.' };
        draft.approval = { id: approvalId, payloadHash, expiresAt };
        session.restaurantMenuDraft = draft;
        advanceMenuStep('REVIEW');
        await this.saveSession(waId, session);
        return { text: renderMenuReview(draft.restaurantName, items) + '\n\nReply *YES* to publish this exact menu, or *NO* to cancel. This approval expires in 10 minutes.' };
      }
      if (step === 'REVIEW') {
        if (/^yes[.! ]*$/i.test(menuText)) {
          const draft = session.restaurantMenuDraft || {};
          const approval = draft.approval;
          if (!approval || !this.db?.prepare || !Number.isFinite(Number(approval.expiresAt)) || Number(approval.expiresAt) <= Date.now()) {
            return { text: '🛡️ This menu approval is missing or expired. Nothing has been published. Please send the menu again for a fresh review.' };
          }
          const payloadHash = await hashApprovalPayload({
            ownerPhone: String(waId), restaurantName: draft.restaurantName,
            pickupAddress: draft.pickupAddress || null, items: draft.items || []
          });
          if (payloadHash !== approval.payloadHash) {
            await releaseActionApproval(this.db, { userId: waId, approvalId: approval.id, domain: 'RESTAURANT_MENU', action: 'PUBLISH_RESTAURANT_MENU', resourceId: approval.id, payloadHash: approval.payloadHash });
            return { text: '🛡️ The menu changed after your review. Nothing has been published. Please send it again for a fresh review.' };
          }
          try {
            const saved = await menuService.saveConfirmedMenuWithApproval({
              ownerPhone: waId, restaurantName: draft.restaurantName,
              items: draft.items || [], pickupAddress: draft.pickupAddress || null,
              approvalId: approval.id, payloadHash, expiresAt: Number(approval.expiresAt)
            });
            advanceMenuStep(null);
            session.restaurantMenuDraft = null;
            await this.saveSession(waId, session);
            return { text: `✅ *${draft.restaurantName} menu published to mrAI.*\n\n${draft.items.length} items saved. Prices are marked as owner-confirmed on ${new Date(saved.confirmedAt).toLocaleDateString('en-ZA')} and expire from customer search after 30 days unless you reconfirm them.\n\nTo change your menu or prices, send *update my menu* and submit the full revised menu. Individual sold-out controls and pause/resume controls are not active yet, so please contact support if your availability changes. Customers will only see items in the currently published menu.` };
          } catch (error) {
            return { text: 'I could not confirm the menu publication transaction. I have not reported it as published. Please wait while the saved state is checked; do not send another approval for this menu yet.' };
          }
        }
        if (/^no[.! ]*$/i.test(menuText)) {
          const approval = session.restaurantMenuDraft?.approval;
          if (approval && this.db?.prepare) await releaseActionApproval(this.db, { userId: waId, approvalId: approval.id, domain: 'RESTAURANT_MENU', action: 'PUBLISH_RESTAURANT_MENU', resourceId: approval.id, payloadHash: approval.payloadHash });
          advanceMenuStep(null);
          session.restaurantMenuDraft = null;
          await this.saveSession(waId, session);
          return { text: 'Cancelled. Your restaurant menu was not published.' };
        }
        if (/^(?:update|change|correct)\b/i.test(menuText)) {
          const approval = session.restaurantMenuDraft?.approval;
          if (approval && this.db?.prepare) await releaseActionApproval(this.db, { userId: waId, approvalId: approval.id, domain: 'RESTAURANT_MENU', action: 'PUBLISH_RESTAURANT_MENU', resourceId: approval.id, payloadHash: approval.payloadHash });
          delete session.restaurantMenuDraft?.approval;
          advanceMenuStep('ITEMS');
          await this.saveSession(waId, session);
          return { text: 'Send the corrected full menu, one item and price per line.' };
        }
        return { text: 'Please reply *YES* to publish this exact menu, *NO* to cancel, or send the corrected full menu.' };
      }
    }
    if (!buttonPayload && interpretationEnvelope?.tasks?.some(task => task.intent === 'BUSINESS_HELP' && String(task.entities?.action || '').toUpperCase() === 'UPDATE_RESTAURANT_ADDRESS')) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number.' };
      session.restaurantMenuStep = 'ADDRESS_ONLY';
      session.restaurantMenuStateVersion = 1;
      await this.saveSession(waId, session);
      return { text: `Send the new full pickup address for *${existing.restaurantName}*, including suburb and city.` };
    }
    if (!buttonPayload && interpretationEnvelope?.tasks?.some(task => task.intent === 'BUSINESS_HELP' && String(task.entities?.action || '').toUpperCase() === 'UPDATE_RESTAURANT_MENU')) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number. Start with *add my restaurant* first.' };
      session.restaurantMenuStep = 'ITEMS';
      session.restaurantMenuStateVersion = 1;
      session.restaurantMenuDraft = { restaurantName: existing.restaurantName, pickupAddress: existing.pickupAddress || null };
      await this.saveSession(waId, session);
      return { text: `Send your updated full menu for *${existing.restaurantName}*, one item and price per line. I will show it back to you for confirmation before replacing the live menu.` };
    }

    // A budget is accepted only as an AI-confirmed answer to the active food question.
    if (!buttonPayload && aiConfirmedJourneyAnswer && session.foodRecommendationPending) {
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
    }

    // Only an AI-confirmed answer to the active food question may drive catalogue lookup.
    if (!buttonPayload && aiConfirmedJourneyAnswer && session.foodRecommendationAwaitingFoodType && text.trim()) {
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
        text: `I couldn't find verified ${text.trim()} options${budgetCents ? ` within your R${(budgetCents / 100).toFixed(2)} budget` : ''} in the connected catalogue yet. 🙏\n\nThe budget is still saved. Send another food category if you want a different catalogue search.`
      };
    }

    // Candidate-reported external applications are tracked without pretending
    // that mrAI or the employer independently verified submission.
    const reportedApplicationTask = !buttonPayload
      ? interpretationEnvelope?.tasks?.find(task => task.intent === 'JOB_APPLICATIONS_STATUS' && task.entities?.action === 'REPORT_SUBMITTED')
      : null;
    const reportedApplicationRef = String(reportedApplicationTask?.entities?.applicationRef || '').trim().toUpperCase();
    if (reportedApplicationRef) {
      const result = await this.employmentJourney.recordCandidateReportedApplication(waId, reportedApplicationRef);
      if (result.status === 'CANDIDATE_REPORTED_SUBMITTED') return { text: `📝 I've recorded that you report applying for *${result.title}* at *${result.companyName}* (ref *${result.applicationRef}*). The employer has not independently confirmed receipt yet. I'll keep tracking it.` };
      return { text: result.status === 'DECLARED_GAP' ? 'I cannot update your application tracker because the employment database is unavailable.' : 'I could not match that application reference to your account.' };
    }

    // Each application requires its own explicit WhatsApp approval.
    const applicationDecisionTask = !buttonPayload
      ? interpretationEnvelope?.tasks?.find(task => task.intent === 'JOB_APPLICATION_DECISION')
      : null;
    const decisionReference = String(applicationDecisionTask?.entities?.applicationRef || '').trim().toUpperCase();
    const approveMatch = applicationDecisionTask?.entities?.action === 'APPROVE' && decisionReference
      ? [null, decisionReference] : null;
    const declineMatch = applicationDecisionTask?.entities?.action === 'DECLINE' && decisionReference
      ? [null, decisionReference] : null;
    if (approveMatch) {
      const approvalConflict = await findApprovalConflicts(this.db, waId, session, 'employment', approveMatch[1]);
      if (approvalConflict.blocked) return { text: `🛡️ I have not approved or submitted that application. Another approval may also be pending (${(approvalConflict.conflicts || []).join(', ') || approvalConflict.reason}). Resolve or cancel it first, then use APPLY ${approveMatch[1]} again.` };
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
    const applicationStatusTask = !buttonPayload
      ? interpretationEnvelope?.tasks?.find(task => task.intent === 'JOB_APPLICATIONS_STATUS')
      : null;
    if (applicationStatusTask && applicationStatusTask.entities?.action !== 'REPORT_SUBMITTED' &&
        (!session.pendingAgentExecution || applicationStatusTask.entities?.applicationRef)) {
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
    if (!buttonPayload && (interpretationEnvelope?.tasks?.some(task => task.intent === 'CV_REQUEST' && String(task.entities?.action || '').toUpperCase() === 'BUILD_CV') || orchestrationDispatch?.dispatch === 'CV_BUILDER')) {
      const seekerState = await this.jobOnboardingEngine.getOnboardingState(waId);
      if (seekerState?.step !== 'COMPLETED') {
        return { text: 'First complete your job-seeker profile. Then say *make my CV* and I will build it from the facts you supplied.' };
      }
      const profile = seekerState.data || {};
      if (!profile.experienceAndSkills) {
        session.cvAwaiting = true;
        session.cvAwaitingVersion = 1;
        await this.saveSession(waId, session);
        return { text: 'Tell me your work history and practical skills in your own words. If you have never worked, say so. I will not invent experience.' };
      }
      return { text: buildCv({ name: userProfile.name, phone: waId, jobProfile: profile, seekerType: seekerState.seekerType, extras: {} }) };
    }
    if (!buttonPayload && interpretationEnvelope?.tasks?.some(task => task.intent === 'JOB_SEEKING' && String(task.entities?.action || '').toUpperCase() === 'FIND_JOBS')) {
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
    if (!buttonPayload && session.parkedJobOnboarding && !session.flow && !session.parkedFlow &&
        interpretationEnvelope?.tasks?.some(task => task.intent === 'JOURNEY_CONTROL' && String(task.entities?.action || '').toUpperCase() === 'RESUME')) {
      session.parkedJobOnboarding = false;
      session.jobOnboardingActive = true;
      await this.saveSession(waId, session);
      const resumed = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, 'RESUME');
      return { text: resumed.text };
    }

    // Flight search retry command
    if (buttonPayload === 'search_flights_retry') {
      if (!this.flightsLive) return { text: FLIGHTS_NOT_LIVE_TEXT };
      const flight = await this.tripManager.searchMultiAirlineFlights({ origin: 'JNB', destination: 'CPT' });
      session.pendingFlight = flight;
      await this.saveSession(waId, session);
      return this.uiBuilder.renderFlightOptionsScreen({ flight });
    }

    // Contract records are metadata-only and strictly owner-bound.
    const contractTask = interpretationEnvelope?.tasks?.find(task =>
      task.intent === 'WORK_ASSISTANT' && ['LIST_CONTRACTS', 'EXPORT_CONTRACT'].includes(String(task.entities?.action || '').toUpperCase())
    ) || null;
    const listContractsRequested = buttonPayload === 'view_my_contracts' ||
      String(contractTask?.entities?.action || '').toUpperCase() === 'LIST_CONTRACTS';
    if (listContractsRequested) {
      const contracts = await this.contractEngine.getEmployerContracts(waId);
      if (contracts.length === 0) {
        return {
          text: 'No legacy contract records were found under your employer account. mrAI does not draft, certify or accept legal contracts. I can help locate a qualified legal practitioner and prepare factual information for review.'
        };
      }
      let summaryText = `📜 *Your Stored Contract Records (${contracts.length}) — Metadata Only*\n\n`;
      const buttons = [];
      contracts.forEach((record, idx) => {
        summaryText += `${idx + 1}. *Ref:* ${record.contractId}\n• Company: *${record.companyName}*\n• Record status: *${record.status}*\n• Recorded: *${record.isoDate || 'not available'}*\n\n`;
        if (idx < 3) buttons.push({ type: 'reply', reply: { id: `view_contract_${record.contractId}`, title: `📄 Record ${idx + 1}` } });
      });
      summaryText += 'Reply *EXPORT CONTRACT <Ref>* to view stored metadata and its hash. mrAI does not assess legal validity, enforceability or court admissibility.';
      return { text: summaryText, buttons: buttons.length ? buttons : undefined };
    }

    const buttonContractId = typeof buttonPayload === 'string' && buttonPayload.startsWith('view_contract_')
      ? buttonPayload.slice('view_contract_'.length) : '';
    const requestedContractId = buttonContractId || String(contractTask?.entities?.contractId || '').trim();
    const exportRequested = Boolean(buttonContractId) || String(contractTask?.entities?.action || '').toUpperCase() === 'EXPORT_CONTRACT';
    if (exportRequested) {
      if (!requestedContractId) return { text: 'Please provide the exact contract reference. I have not retrieved any record.' };
      const bundle = await this.contractEngine.getContractEvidenceBundle(requestedContractId, waId);
      if (!bundle.success) return { text: 'I could not find that contract record under your employer account.' };
      return { text: bundle.evidenceText };
    }

    // Evidence capture is not available through this text-only handler.
    // Never fabricate a photo, GPS coordinate, hash, timestamp or storage receipt.
    if ((session.step === 'AWAITING_CAMERA_CAPTURE' && aiConfirmedJourneyAnswer) || String(taskForIntent('WORK_ASSISTANT')?.entities?.action || '').toUpperCase() === 'PROCESS_PHOTO_EVIDENCE') {
      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);
      return {
        text: '📷 I can help organise photo evidence, but this chat handler has not received an actual image or a verified evidence-storage receipt. Please attach the original photo in WhatsApp. Nothing has been captured, geo-tagged, hashed, stored or certified yet.'
      };
    }

    // 1. GPS Location Pin Handler
    if (locationObj && locationObj.latitude !== null && locationObj.latitude !== undefined && String(locationObj.latitude).trim() !== '' && Number.isFinite(Number(locationObj.latitude)) && locationObj.longitude !== null && locationObj.longitude !== undefined && String(locationObj.longitude).trim() !== '' && Number.isFinite(Number(locationObj.longitude))) {
      if (session.pendingUberRide?.status === 'AWAITING_DESTINATION_PIN') {
        const pendingRide = session.pendingUberRide;
        if (!Number.isFinite(Number(pendingRide.requestedAt)) || Date.now() - Number(pendingRide.requestedAt) > 15 * 60 * 1000) {
          session.pendingUberRide = null;
          await this.saveSession(waId, session);
          return { text: 'That Uber request expired for your safety. Please ask me to prepare the ride again.' };
        }
        const destination = {
          latitude: locationObj.latitude,
          longitude: locationObj.longitude,
          address: locationObj.address || locationObj.name || pendingRide.destinationLabel || 'Shared destination'
        };
        const handoff = buildUberRideDeepLink(destination);
        if (!handoff.ok) {
          return { text: 'I could not validate that destination pin. Please share a fresh WhatsApp location pin. No Uber request has been opened.' };
        }
        session.pendingUberRide = null;
        session.lastUberHandoff = { destinationLabel: handoff.destinationLabel, createdAt: Date.now(), status: 'LINK_READY' };
        await this.saveSession(waId, session);
        return {
          text: `🚗 *Your Uber request is ready*\n\nDestination: *${handoff.destinationLabel}*\nPickup: your current location in Uber.\n\nOpen Uber: ${handoff.url}\n\nUber will show the available ride options and fare. Check the pickup, vehicle and price, then confirm inside Uber. *No ride has been booked and mrAI has not charged you.*`
        };
      }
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

    // Self-collection and face-to-face escrow PIN release are retired.
    // mrAI supports courier-fulfilled Pay & Collect only; six-digit messages are ordinary user text.

    // Retired escrow-release shortcut intentionally removed. Any future payment
    // release must use the verified order state and the centralized approval ledger.

    // 3b. Multilingual Preference Detection
    const detectedLang = detectLanguage(text);
    if (detectedLang && detectedLang !== 'en') {
      session.preferredLanguage = detectedLang;
    }

    // 4. New User Onboarding Check
    let userProfile = await this.onboardingEngine.getUserProfile(waId);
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
          text: `${onboardingResult.screen?.text || ''}\n\nI also saved your document privately. What type is it? Reply *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`
        };
      }
      return onboardingResult.screen;
    }
    const isGreeting = hasIntent('SMALL_TALK_GREETING') && looksLikeGreeting(text);
    // Data-driven rule-book flows (NSFAS and later services): active conversation
    if (session.flow && flowExpired(session.flow)) { session.flow = null; await this.saveSession(waId, session); }
    const ledgerTask = taskForIntent('BUSINESS_HELP');
    const ledgerAction = String(ledgerTask?.entities?.action || '').toUpperCase();
    const readOnlyLedgerCmd = !buttonPayload && ['SHOW_OUTSTANDING_INVOICES', 'LIST_QUOTES', 'LIST_INVOICES', 'LIST_CUSTOMERS'].includes(ledgerAction);
    // Resume a paused flow ("continue")
    if (session.parkedFlow && !buttonPayload && aiConfirmedJourneyAnswer && /^\s*(continue|resume|carry on|go on|go back)(\s+(with\s+)?(my\s+|the\s+)?(quote|invoice|request|that))?\s*[.!]?\s*$/i.test(text)) {
      const pf = session.parkedFlow; session.parkedFlow = session.flow ? { ...session.flow, parkedAt: Date.now() } : null; // swap with whatever is open now
      session.flow = null;
      const prb = RULEBOOK_FLOWS[pf.rb];
      if (!prb || Date.now() - (pf.parkedAt || 0) > 2 * 60 * 60 * 1000) { await this.saveSession(waId, session); return { text: 'That one has expired, so let us start fresh. Just tell me what you need. 👍' }; }
      session.flow = pf; await this.saveSession(waId, session);
      return { text: reask(prb, pf) };
    }
    if (session.flow && !buttonPayload && !readOnlyLedgerCmd) {
      const fexit = aiConfirmedJourneyAnswer && /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const frb = RULEBOOK_FLOWS[session.flow.rb];
      // A question or new request in the middle of a flow pauses the flow instead of being swallowed as an answer
      // A clear job, NSFAS or flight request is a different conversation: pause this one straight away
      const otherIntent = Boolean(interpretationEnvelope?.tasks?.length);
      if (!fexit && !isGreeting && frb && otherIntent && !this._parking) {
        session.parkedFlow = { ...session.flow, parkedAt: Date.now() }; session.flow = null;
        await this.saveSession(waId, session);
        this._parking = true;
        let inner; try { inner = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj, interpretationEnvelope, expectedMessageId); } finally { this._parking = false; }
        const note = '\n\n_(Your unfinished request is paused. Say *continue* to carry on, or ignore this and it will expire.)_';
        return inner && typeof inner.text === 'string' ? { ...inner, text: inner.text + note } : inner;
      }
      if (fexit || isGreeting || !frb) {
        session.flow = null;
        await this.saveSession(waId, session);
        if (fexit) return { text: `No problem, I've stopped that. Tell me whenever you want to carry on. 👍` };
      } else {
        const flowCtx = session.flow.ctx || {};
        const expectedFlowVersion = Number(session.flow.stateVersion) || 1;
        const suppliedFlowVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
        if (!aiConfirmedJourneyAnswer || suppliedFlowVersion !== expectedFlowVersion ||
            String(interpretationEnvelope?.activeJourneyResponse?.evidence || '').replace(/\s+/g, ' ').trim().toLowerCase() !== rawInboundText.replace(/\s+/g, ' ').trim().toLowerCase()) {
          return { text: 'I have not advanced this Rule Book journey because the AI could not confirm that your entire message answers its current question. Your saved progress is unchanged. Please answer the question shown, or tell me what new task you want.' };
        }
        const fres = stepFlow(frb, session.flow, text, interpretationEnvelope?.activeJourneyResponse?.answerValue);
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
    // Destination routing comes only from the validated AI task envelope.
    const requestedRuleBookId = orchestrationDispatch?.ruleBookId || null;
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && requestedRuleBookId && RULEBOOK_FLOWS[requestedRuleBookId]) {
      const ruleBook = RULEBOOK_FLOWS[requestedRuleBookId];
      const fstart = startFlow(ruleBook, text, userProfile.name, null, orchestrationDispatch?.problemId);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text, type: 'RULEBOOK_FLOW', ruleBookId: requestedRuleBookId };
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (interpretedIntents.has('NSFAS') || orchestrationDispatch?.dispatch === 'NSFAS_FLOW')) {
      const nsfasProblemId = orchestrationDispatch?.problemId || interpretationEnvelope?.tasks?.find(task => task.intent === 'NSFAS')?.entities?.problemId;
      const fstart = startFlow(NSFAS, text, userProfile.name, null, nsfasProblemId);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text };
    }
    // Sentinel gate: typed YES/NO for a pending approval, and "send INV-0001 to 082..."
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive) {
      const sentinelAnswer = String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase();
      const isApprovalDecision = aiConfirmedJourneyAnswer && ['yes', 'no'].includes(sentinelAnswer) &&
        /^(yes|y|yes send|yes please|confirm|approve|send it|no|n|nope|cancel|stop|don't send|do not send)[.!]?$/i.test(String(text || '').trim());
      if (isApprovalDecision) {
        const approvalConflict = await findApprovalConflicts(this.db, waId, session, 'sentinel');
        if (approvalConflict.blocked) return { text: `🛡️ I have not sent or called anyone. Another approval may also be pending (${(approvalConflict.conflicts || []).join(', ') || approvalConflict.reason}). Resolve or cancel it first, then reply YES or NO to this exact preview.` };
      }
      const dec = aiConfirmedJourneyAnswer && ['yes', 'no'].includes(sentinelAnswer)
        ? await decide(this.kvUsers, waId, text, { viaVoice: !!this.lastInputWasVoice, db: this.db })
        : null;
      if (dec) {
        // This inbound message has been consumed by an explicit approval
        // decision; do not leave an older conversational offer armed.
        if (session.offer) {
          session.offer = null;
          await this.saveSession(waId, session);
        }
        if (dec.approved) {
          if (dec.payload.action === 'PLACE_PHONE_CALL') {
            return {
              text: 'Approval received. I am submitting your phone-call request now.',
              phoneCall: {
                toNumber: dec.payload.to,
                purpose: dec.payload.text,
                actionId: dec.payload.actionId,
                authorized: true
              }
            };
          }
          try {
            const l1 = await loadLedger(this.kvUsers, waId); const d1 = l1.docs.find((x) => x.no === dec.payload.ref);
            if (d1) { d1.sentTo = dec.payload.to; d1.sentAt = new Date().toISOString(); await saveLedger(this.kvUsers, waId, l1); }
          } catch { /* the send still goes ahead; the record is a convenience */ }
          return { text: dec.text, outbound: [{ to: dec.payload.to, text: dec.payload.text, ref: dec.payload.ref }] };
        }
        return { text: dec.text };
      }
      // External call and document-send requests are dispatched only from
      // exact AI-classified action enums and grounded entities, never raw-text parsers.
      const workTask = taskForIntent('WORK_ASSISTANT');
      if (workTask?.entities?.action === 'PLACE_PHONE_CALL') {
        const localNumber = normaliseZaNumber(workTask.entities.phoneNumber);
        const purpose = String(workTask.entities.purpose || '').trim();
        if (!localNumber) return { text: 'Please provide a valid South African cellphone number. No call has been requested.' };
        if (!purpose || purpose.length > 240 || /\\b(?:password|otp|one[- ]time code|pin|bank account)\\b/i.test(purpose)) {
          return { text: 'Please provide a brief, non-sensitive reason for the call. Do not include passwords, PINs, OTPs or bank details. No call has been requested.' };
        }
        return {
          text: await requestApproval(this.kvUsers, waId, {
            action: 'PLACE_PHONE_CALL',
            ref: `CALL-${crypto.randomUUID()}`,
            to: `+${localNumber}`,
            text: purpose
          }, Date.now(), this.db)
        };
      }
      if (ledgerAction === 'SEND_DOCUMENT') {
        const kind = String(ledgerTask?.entities?.documentKind || '').toUpperCase();
        const digits = String(ledgerTask?.entities?.documentNumber || '').trim();
        const recipient = String(ledgerTask?.entities?.recipientPhone || '').trim();
        if (!['INVOICE', 'QUOTE'].includes(kind) || !/^\\d{1,6}$/.test(digits) || !recipient) {
          return { text: 'Please provide the exact invoice or quote reference and the recipient’s South African cellphone number. Nothing has been sent.' };
        }
        const prefix = kind === 'INVOICE' ? 'INV' : 'QUO';
        const documentRef = `${prefix}-${digits.padStart(4, '0')}`;
        const ledger = await loadLedger(this.kvUsers, waId);
        const doc = ledger.docs.find((entry) => entry.no === documentRef && entry.kind === kind);
        if (!doc) return { text: `I do not have ${documentRef}. Say *my ${kind === 'INVOICE' ? 'invoices' : 'quotes'}* to see what you have.` };
        if (!doc.text) return { text: `${documentRef} has no saved message text, so I cannot send it. Please prepare it again.` };
        const to = normaliseZaNumber(recipient);
        if (!to) return { text: 'I could not verify that as a South African cellphone number. Nothing has been sent.' };
        return { text: await requestApproval(this.kvUsers, waId, { action: 'SEND_DOCUMENT', ref: documentRef, to, text: customerMessage(doc) }, Date.now(), this.db) };
      }
    }
    // Explicit pending approvals take precedence over conversational offers.
    // "Yes" to something the bot just offered (e.g. "Want me to build your CV now?"). An offer only applies to the very next message.
    if (session.offer && !buttonPayload && !this._offering) {
      const offer = session.offer; session.offer = null; await this.saveSession(waId, session);
      const yesLike = aiConfirmedJourneyAnswer && /^\s*(yes|yes please|y|yep|yeah|ok|okay|sure|please do|go ahead)\s*[.!]?\s*$/i.test(text);
      if (yesLike && !session.flow && !session.jobOnboardingActive && Date.now() - (offer.at || 0) < 15 * 60 * 1000) {
        this._offering = true;
        try {
          const command = String(offer.command || '').trim().toLowerCase();
          const offeredTask = command === 'make my cv'
            ? { intent: 'CV_REQUEST', evidence: offer.command, confidence: 1, entities: { action: 'BUILD_CV' } }
            : null;
          if (!offeredTask) {
            return { text: 'That offer is no longer available. Tell me what you would like me to prepare.' };
          }
          const offerMessageId = 'internal-offer:' + crypto.randomUUID();
          const offerEnvelope = createInterpretationEnvelope({
            interpretationResult: { ok: true, interpretation: { tasks: [offeredTask] } },
            messageId: offerMessageId, actorId: waId,
            rawText: offer.command, allowedIntents: INTENT_WHITELIST
          });
          if (!offerEnvelope.ok || !offerEnvelope.envelope.tasks.length) {
            return { text: 'I could not safely revalidate that offer. Nothing has been started.' };
          }
          return await this.handleIncomingMessage(
            waId, offer.command, null, locationObj,
            offerEnvelope.envelope, offerMessageId
          );
        } finally { this._offering = false; }
      }
    }
    // Back office ledger commands: who owes me, mark paid, my quotes/invoices/customers
    if (!buttonPayload && ledgerAction && (!session.flow || readOnlyLedgerCmd) && !session.jobOnboardingActive) {
      const ledger = await loadLedger(this.kvUsers, waId);
      const openNote = session.flow ? '\n\n_(Your quote is still open. Answer where we left off, or say *cancel* to drop it.)_' : '';
      if (ledgerAction === 'SHOW_OUTSTANDING_INVOICES') return { text: owedText(ledger) + openNote };
      if (ledgerAction === 'LIST_QUOTES') return { text: listText(ledger, 'QUOTE') + openNote };
      if (ledgerAction === 'LIST_INVOICES') return { text: listText(ledger, 'INVOICE') + openNote };
      if (ledgerAction === 'LIST_CUSTOMERS') return { text: customersText(ledger) + openNote };
      if (ledgerAction === 'MARK_INVOICE_PAID') {
        const paymentReference = String(ledgerTask?.entities?.invoiceRef || ledgerTask?.entities?.customerName || '').trim();
        if (!paymentReference) return { text: 'Please provide the exact invoice reference or customer name to mark as paid. No ledger record has been changed.' };
        const result = markPaid(ledger, paymentReference);
        if (!result.nomatch) {
          if (result.changed) await saveLedger(this.kvUsers, waId, ledger);
          return { text: result.text };
        }
      }
    }
    // Back office / trades: saved business profile, one-message quotes, and the guided flows
    if (!buttonPayload && interpretationEnvelope?.tasks?.some(task => task.intent === 'BUSINESS_HELP' && String(task.entities?.action || '').toUpperCase() === 'CLEAR_BUSINESS_PROFILE')) {
      await clearBizProfile(this.kvUsers, waId);
      return { text: 'Done. I have cleared your saved business details. I will ask for them again on your next quote or invoice.' };
    }
    const startBackOffice = async (rb, textIn) => {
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
      }
      const tm = textIn.match(/\b(plumber|plumbing|electrician|electrical|builder|building|handyman)\b/i);
      if (rb.id === 'TRADES' && !pre.trade && tm) pre.trade = tm[1].toLowerCase().replace('plumbing', 'plumber').replace('electrical', 'electrician').replace('building', 'builder');
      const taskForRuleBook = interpretationEnvelope?.tasks?.find(task => ['TRADES_HIRE', 'BUSINESS_HELP'].includes(task.intent));
      const aiProblemId = orchestrationDispatch?.problemId || taskForRuleBook?.entities?.problemId || null;
      const st = startFlow(rb, textIn, userProfile.name, pre, aiProblemId);
      try { const l0 = await loadLedger(this.kvUsers, waId); if (st.state) st.state.ctx = { ...(st.state.ctx || {}), numbers: { QUOTE: nextNumber(l0, 'QUOTE'), INVOICE: nextNumber(l0, 'INVOICE') } }; } catch { /* date reference fallback */ }
      const notes = [];
      if (prof) notes.push(`💾 Using your saved details: ${prettyName(prof.business)}${/^no/i.test(prof.vat) ? ' (not VAT-registered)' : ` (VAT no. ${prof.vat})`}. Say *change business details* to reset them.`);
      if (fl.found.length) notes.push(`👀 From your message I picked up: ${fl.found.join(', ')}. Tell me if any of it is wrong.`);
      session.flow = st.state;
      await this.saveSession(waId, session);
      return { text: notes.length ? st.text.replace('\n\n', `\n\n${notes.join('\n')}\n\n`) : st.text };
    };
    if (!buttonPayload && orchestrationDispatch?.dispatch === 'TRADES_QUOTE_FLOW' && !session.flow && !session.jobOnboardingActive) {
      return await startBackOffice(TRADES, text);
    }
    // Job-seeker onboarding (Jules' intent-adaptive flow): active conversation
    if (session.jobOnboardingActive && !buttonPayload) {
      const jstate = await this.jobOnboardingEngine.getOnboardingState(waId);
      const activeAnswerValue = String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase();
      const exactJobAnswer = aiConfirmedJourneyAnswer &&
        Number(interpretationEnvelope?.stateVersion) === (Number(jstate.stateVersion) || 1) &&
        String(interpretationEnvelope?.activeJourneyResponse?.evidence || '').replace(/\s+/g, ' ').trim().toLowerCase() ===
          rawInboundText.replace(/\s+/g, ' ').trim().toLowerCase();
      const exitWords = exactJobAnswer && ['cancel', 'stop', 'exit', 'menu', 'quit'].includes(activeAnswerValue);
      const unrelatedNewTask = !exactJobAnswer && interpretationEnvelope?.tasks?.length > 0;
      if (unrelatedNewTask && !this._parkingJobOnboarding) {
        jstate.isPaused = true;
        await this.jobOnboardingEngine.saveOnboardingState(waId, jstate);
        session.jobOnboardingActive = false;
        session.parkedJobOnboarding = true;
        await this.saveSession(waId, session);
        this._parkingJobOnboarding = true;
        let otherTask;
        try { otherTask = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj, interpretationEnvelope, expectedMessageId); }
        finally { this._parkingJobOnboarding = false; }
        return otherTask && typeof otherTask.text === 'string'
          ? { ...otherTask, text: otherTask.text + '\n\n_(Your job profile is safely paused. Say *continue* whenever you want to resume.)_' }
          : otherTask;
      }
      if (!exactJobAnswer && !unrelatedNewTask && !isGreeting) {
        return { text: 'I have not used that message to change your job profile because it was not confirmed as an answer to the current question. Your saved answers are unchanged. You can answer the question shown or make a separate request.' };
      }
      if (exitWords) {
        jstate.isPaused = true;
        await this.jobOnboardingEngine.saveOnboardingState(waId, jstate);
        session.jobOnboardingActive = false;
        session.parkedJobOnboarding = true;
        await this.saveSession(waId, session);
        return { text: `No problem. Your job profile is safely paused with its saved answers. Tell me *continue my job profile* when you want to resume. 👍` };
      }
      if (isGreeting && !jstate.isPaused) {
        return { text: `Welcome back. Your job profile is still saved. Answer the current question whenever you're ready, or ask me to do something else.` };
      }
      {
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
    if (session.cvAwaiting && !buttonPayload) {
      const expectedCvVersion = Number(session.cvAwaitingVersion) || 1;
      const suppliedCvVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!aiConfirmedJourneyAnswer || suppliedCvVersion !== expectedCvVersion) {
        return { text: 'I have not used that message to change your CV because it was not confirmed as an answer to the current CV question. Your saved CV is unchanged. Please send your work history and skills, or say SKIP.' };
      }
      const cvAnswerValue = String(interpretationEnvelope?.activeJourneyResponse?.answerValue || '').trim().toLowerCase();
      if (['yes', 'y', 'yeah', 'yep', 'ok', 'okay', 'sure', 'alright'].includes(cvAnswerValue)) {
        return { text: 'Please send your work history and practical skills in your own words, or say SKIP. I will only add facts you provide.' };
      }
      session.cvAwaiting = false;
      delete session.cvAwaitingVersion;
      await this.saveSession(waId, session);
      if (['skip', 'no', 'none', 'later', 'cancel', 'stop'].includes(cvAnswerValue)) {
        return { text: 'No problem. Your CV stays as it is. Say *make my CV* whenever you want to update it.' };
      }
      const saved = await this.onboardingEngine.saveUserProfile(waId, { cvExtras: { experienceAndSkills: String(text).trim().slice(0, 1500) } });
      return { text: `${buildCv({ name: saved.name, phone: waId, address: saved.address, jobProfile: saved.jobProfile, seekerType: saved.seekerType, extras: saved.cvExtras })}\n\n✅ Added. This CV only contains what you told me.` };
    }
    if (!buttonPayload && !session.jobOnboardingActive && (hasIntent('JOB_SEEKING') || orchestrationDispatch?.dispatch === 'JOB_SEEKER_ONBOARDING')) {
      session.jobOnboardingActive = true;
      await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
      await this.saveSession(waId, session);
      if (String(interpretationEnvelope?.tasks?.find(task => task.intent === 'JOB_SEEKING')?.entities?.role || '').trim().length < 2) {
        return { text: `💼 Let's get you work, ${userProfile.name}. What kind of work are you looking for? Tell me in your own words, like *cashier*, *driver with Code 10*, *I just finished matric*, or *I'm a BCom graduate*. You can say *PAUSE* any time and carry on later.` };
      }
      const initialRole = String(interpretationEnvelope?.tasks?.find(task => task.intent === 'JOB_SEEKING')?.entities?.role || '').trim();
      const jres = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, initialRole);
      return { text: jres.text };
    }
    const nameChangeTask = interpretationEnvelope?.tasks?.find(task => task.intent === 'WORK_ASSISTANT' && String(task.entities?.action || '').toUpperCase() === 'UPDATE_PROFILE_NAME');
    const nameChange = !buttonPayload && nameChangeTask?.entities?.name ? String(nameChangeTask.entities.name).trim() : null;
    if (nameChange) {
      const newName = cleanName(nameChange);
      if (newName.length >= 2 && newName.length <= 40 && !looksLikeNonAnswer(newName) && !/\d{3,}/.test(newName)) {
        await this.onboardingEngine.saveUserProfile(waId, { name: newName });
        return { text: `Done. I'll call you *${newName}* from now on. 😊` };
      }
    }
    if (isGreeting) {
      return { text: `Welcome back, ${userProfile.name}! 👋 What can I help you with today? Your saved progress is still here.` };
    }
    if (aiConfirmedJourneyAnswer && /^(cancel|stop|never ?mind)[\s!.?]*$/i.test(text) && !buttonPayload) {
      session.step = 'STATE_IDLE'; session.cart = [];
      await this.saveSession(waId, session);
      return { text: `Okay, nothing is running now. 👍 What can I help you with, ${userProfile.name}?` };
    }
    if (aiConfirmedJourneyAnswer && /^(cancel)\b/i.test(text)) { session.step = 'STATE_IDLE'; await this.saveSession(waId, session); }
    // Dynamic Address Switcher Step
    if (session.step === 'AWAITING_NEW_ADDRESS') {
      const expectedStepVersion = Number(session.stepVersion) || 1;
      const suppliedStepVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!aiConfirmedJourneyAnswer || suppliedStepVersion !== expectedStepVersion) {
        return { text: 'I have not used that message as a delivery address because it was not confirmed as an answer to the current address question. Nothing has been ordered. Please send the full address shown above.' };
      }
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
      const goodsSubtotalCents = cart.reduce((sum, item) => sum + item.priceCents * (item.quantity || 1), 0);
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

    // P2P Listing Details Step Handler
    if (session.step === 'AWAITING_P2P_LISTING_DETAILS') {
      const expectedStepVersion = Number(session.stepVersion) || 1;
      const suppliedStepVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!aiConfirmedJourneyAnswer || suppliedStepVersion !== expectedStepVersion) {
        return { text: 'I have not treated that message as listing details because it was not confirmed as an answer to the current listing question. Please send the item, exact asking price in rand, and category.' };
      }
      const parts = String(text || '').split(',');
      const itemName = parts[0]?.trim() || '';
      const priceRandStr = String(parts[1] || '').replace(/[^0-9.]/g, '');
      const priceValue = Number(priceRandStr);
      const priceCents = Math.round(priceValue * 100);
      const category = parts.slice(2).join(',').trim();
      if (!itemName || !priceRandStr || !Number.isFinite(priceValue) || !Number.isSafeInteger(priceCents) || priceCents <= 0 || !category) {
        return { text: 'Please include all three details: item name, an explicit asking price (for example R250), and category, separated by commas. I will not invent a price or category.' };
      }
      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);
      const protection = this.scamEngine.validateListingProtection({
        sellerId: waId,
        item: { name: itemName, priceCents, category }
      });

      return {
        text: `🏷️ *Listing Draft Prepared*\n` +
          `───────────────\n\n` +
          `🛍️ *Item:* ${itemName}\n` +
          `💵 *Asking Price:* R${(priceCents / 100).toFixed(2)}\n` +
          `🛡️ *Safety check:* ${protection.escrowHoldNotice}\n\n` +
          `This is a draft only. It has not been published to a live marketplace and no buyer agents have been matched or contacted.`
      };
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
        session.businessStepVersion = 1;
        await this.saveSession(waId, session);

        return {
          text: `🏢 *Create Your Business AI Agent*\n\n` +
            `What is the official name of your business/shop? (e.g. *Sipho's Spaza & Groceries*)`
        };
      }

      // Retired escrow-release buttons are deliberately ignored. Old WhatsApp
      // messages cannot authorize a funds release through a stale button payload.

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
        return { text: '🍔 *Restaurant click-and-collect*\n\nmrAI is being built to order through each chain’s existing customer-facing collection channel — no restaurant API or partnership required.\n\nSupported chain targets: KFC, Burger King, Hungry Lion, Steers, Nando’s and McDonald’s.\n\nSend your area or suburb. I will only show live menus and confirm an order when the public checkout returns genuine order evidence. No sample prices and no invented confirmations.' };
      }

      if (buttonPayload === 'action_groceries') {
        return { text: '🛒 Live grocery retailer catalogues are not connected yet. I will not display sample prices or pretend an order can be placed.' };
      }

      if (buttonPayload === 'action_moving') {
        return { text: `🚚 *Moving & Furniture Delivery*\n\nTell me what item you need to move or pick up (e.g. *Move an L-Shape couch from Sandton to Randburg*).` };
      }

      if (buttonPayload === 'action_sell') {
        session.step = 'AWAITING_P2P_LISTING_DETAILS';
        await this.saveSession(waId, session);
        return { text: `🏷️ *Sell an Item*\n\nReply with what you are selling, your price, and category (e.g. *iPhone 15, R12000, Electronics*).` };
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
          const goodsSubtotalCents = cart.reduce((sum, entry) => sum + Number(entry?.priceCents || 0) * (entry.quantity || 1), 0);
          if (!item?.storeId || cart.length === 0 || cart.length > 20 ||
              cart.some(entry => entry?.storeId !== item.storeId || entry.priceStatus !== 'OWNER_CONFIRMED' ||
                !Number.isSafeInteger(entry.priceCents) || entry.priceCents <= 0 ||
                (entry.quantity !== undefined && (!Number.isSafeInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 20)) ||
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
              itemName: cart.map(entry => `${entry.name} x${entry.quantity || 1}`).join(', '),
              itemPriceCents: goodsSubtotalCents,
              items: cart.map(entry => ({ id: entry.id, name: entry.name, priceCents: entry.priceCents, quantity: entry.quantity || 1 })),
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
                text: `🍽️ *New mrAI order request*\n\nOrder: *${order.order_id}*\nCustomer: ${waId}\nItems:\n${cart.map(entry => `• ${entry.name} × ${entry.quantity || 1} — R${((entry.priceCents * (entry.quantity || 1)) / 100).toFixed(2)}`).join('\n')}\nFood subtotal: R${(goodsSubtotalCents / 100).toFixed(2)}\nDelivery: ${session.activeAddress}\nCustomer total: R${(session.pricing.customerTotalCents / 100).toFixed(2)}\n\nCourier quote expires: ${new Date(quoteExpiry).toLocaleString('en-ZA')}\n\nReply *ACCEPT ORDER ${order.order_id}* or *REJECT ORDER ${order.order_id}*. Do not prepare the order until payment and courier booking are separately confirmed.`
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
            text: cancelled.notificationQueued
              ? `❌ Your order request was cancelled. No payment was taken. A notification to ${cancelled.restaurantName} has been safely queued.`
              : `❌ Your order request was cancelled. No payment was taken. The restaurant notification could not be queued; support must notify the restaurant before any preparation.`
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

      if (buttonPayload.startsWith('remove_item_')) {
        let itemId = '';
        try { itemId = decodeURIComponent(buttonPayload.slice('remove_item_'.length)); } catch {
          return { text: 'I could not verify which basket item you want removed. Your basket is unchanged.' };
        }
        const cart = Array.isArray(session.cart) ? session.cart : [];
        const index = cart.findIndex(item => String(item?.id || '') === itemId);
        if (!itemId || index < 0) return { text: 'That item is no longer in your basket. Your basket is unchanged.' };
        cart.splice(index, 1);
        session.cart = cart;
        session.deliveryQuote = null;
        session.pricing = null;
        session.transactionId = null;
        session.step = cart.length ? 'STATE_CART_REVIEW' : 'STATE_IDLE';
        await this.saveSession(waId, session);
        if (!cart.length) return { text: 'That was the last item. Your basket is now empty. Nothing has been ordered or paid.' };
        return this.uiBuilder.renderCartScreen({
          items: cart,
          goodsSubtotalCents: cart.reduce((sum, entry) => sum + entry.priceCents * (entry.quantity || 1), 0)
        });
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
        const existingItem = cart.find(existing => existing.id === item.id);
        if (existingItem) {
          const currentQuantity = Number.isSafeInteger(existingItem.quantity) ? existingItem.quantity : 1;
          if (currentQuantity >= 20) return { text: 'You have reached the 20-unit limit for that item.' };
          existingItem.quantity = currentQuantity + 1;
        } else {
          if (cart.length >= 20) return { text: 'This basket has reached its 20-item limit. Continue to delivery or start a separate order.' };
          cart.push({ ...item, quantity: 1 });
        }
        session.cart = cart;
        session.step = 'STATE_CART_REVIEW';
        session.deliveryQuote = null; session.pricing = null; session.transactionId = null;
        await this.saveSession(waId, session);
        return this.uiBuilder.renderCartScreen({
          items: cart, goodsSubtotalCents: cart.reduce((sum, entry) => sum + entry.priceCents * (entry.quantity || 1), 0)
        });
      }

      const checkoutTextConfirmed = aiConfirmedJourneyAnswer &&
        Number(interpretationEnvelope?.stateVersion) === (Number(session.stepVersion) || 1) &&
        /^checkout basket$/i.test(String(text || '').trim());
      if (buttonPayload === 'proceed_delivery' || checkoutTextConfirmed) {
        const cart = Array.isArray(session.cart) ? session.cart : [];
        const storeId = cart[0]?.storeId;
        if (!cart.length || cart.length > 20 || cart.some(item =>
          item?.storeId !== storeId || item.priceStatus !== 'OWNER_CONFIRMED' ||
          !Number.isSafeInteger(item.priceCents) || item.priceCents <= 0 ||
          (item.quantity !== undefined && (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 20)) ||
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
        const subtotal = cart.reduce((sum, item) => sum + item.priceCents * (item.quantity || 1), 0);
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
    // Business-agent onboarding currently has no durable catalogue publisher or
    // subscription/payment activation. Keep collected details as a draft only.
    const expectedBusinessStepVersion = Number(session.businessStepVersion) || 1;
    if (session.businessStep) {
      if (!aiConfirmedJourneyAnswer || Number(interpretationEnvelope?.stateVersion) !== expectedBusinessStepVersion) {
        return { text: 'I have not used that message to update your business-agent draft because it was not confirmed as an answer to the current question. Your saved draft is unchanged.' };
      }
    }
    if (session.businessStep === 'AWAITING_BIZ_NAME') {
      const bizName = String(text || '').trim();
      if (!bizName || bizName.length > 120) return { text: 'Please send a business name between 1 and 120 characters.' };
      session.businessName = bizName;
      session.businessStep = 'AWAITING_BIZ_SERVICES';
      session.businessStepVersion = expectedBusinessStepVersion + 1;
      await this.saveSession(waId, session);
      return {
        text: `💼 *${bizName}*\n\nList the products or services you offer. Include prices only where you have confirmed them. I will keep this as a draft; it will not be published or activated from this chat yet.`
      };
    }

    if (session.businessStep === 'AWAITING_BIZ_SERVICES') {
      const servicesText = String(text || '').trim();
      if (!servicesText || servicesText.length > 3000) return { text: 'Please send a product/service list under 3,000 characters.' };
      const draftId = session.businessAgentDraftId;
      if (!draftId) {
        session.businessStep = null;
        delete session.businessStepVersion;
        await this.saveSession(waId, session);
        return { text: 'I could not recover the business draft safely. Nothing has been published. Please start the business-agent setup again.' };
      }
      this.agentFactory.collectData(draftId, {
        catalog: [{ name: servicesText }]
      });
      session.businessStep = null;
      delete session.businessStepVersion;
      await this.saveSession(waId, session);
      return {
        text: `📝 *Business-agent draft captured*\n\n*Business:* ${session.businessName}\n*Products/services supplied:* ${servicesText}\n\nThis is an in-memory draft only. No price has been invented, no subscription has been charged, and the agent has not been saved to the live business directory, published or activated. Those capabilities need to be connected and verified first.`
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

    if (hasIntent('RETAIL_SHOPPING', 'FOOD_GROCERY_ORDER') && isVagueProductQuery(text)) {
      session.step = 'AWAITING_PROACTIVE_CLARIFICATION';
      session.vagueQuery = text;
      await this.saveSession(waId, session);

      return this.uiBuilder.renderProactiveClarificationScreen({
        query: text,
        productCategory: 'Electronics / Retail'
      });
    }

    if (session.step === 'AWAITING_PROACTIVE_CLARIFICATION') {
      const expectedStepVersion = Number(session.stepVersion) || 1;
      const suppliedStepVersion = interpretationEnvelope?.stateVersion == null ? null : Number(interpretationEnvelope.stateVersion);
      if (!aiConfirmedJourneyAnswer || suppliedStepVersion !== expectedStepVersion) {
        return { text: 'I have not used that message to refine the product search because it was not confirmed as an answer to the current question. Please provide the missing product detail shown above.' };
      }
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

    // Legacy phrase-scenario packs are retired from runtime routing. Their
    // examples belong in tests; new requests must use the AI envelope and
    // verified deterministic destination registry.
    const heavyweightMatch = null;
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

    // Downstream execution mode comes only from the validated AI task.
    // No second phrase classifier may override the front-door interpretation.
    const maskedText = this.scamEngine.maskOffPlatformContacts(text);
    const primaryIntent = interpretationEnvelope?.tasks?.[0]?.intent || null;
    const INTENT_MODE_BY_AI_INTENT = {
      FOOD_GROCERY_ORDER: INTENT_MODES.BUY_PLUS_DELIVER,
      RETAIL_SHOPPING: INTENT_MODES.BUY_PLUS_DELIVER,
      JOB_SEEKING: INTENT_MODES.JOB_MATCHING,
      CV_REQUEST: INTENT_MODES.EMPLOYMENT_PACK,
      SELL_ITEM: INTENT_MODES.A2A_SELL,
      BUY_USED_ITEM: INTENT_MODES.A2A_BUY,
      MOVING_TRANSPORT: INTENT_MODES.TRANSPORT_ONLY,
      HEALTH_REFERRAL: INTENT_MODES.SERVICE_REFERRAL,
      LEGAL_HELP: INTENT_MODES.SERVICE_REFERRAL,
      INSURANCE: INTENT_MODES.SERVICE_REFERRAL,
      BUSINESS_REGISTRATION: INTENT_MODES.BUSINESS_AGENCY_REQUEST
    };
    const intentMode = INTENT_MODE_BY_AI_INTENT[primaryIntent] || null;

    if (/^CANCEL (?:UBER|RIDE) REQUEST$/i.test(String(text || '').trim()) && session.pendingUberRide) {
      session.pendingUberRide = null;
      await this.saveSession(waId, session);
      return { text: 'Your pending Uber handoff has been cancelled. Nothing was opened or booked.' };
    }

    const uberRideTask = interpretationEnvelope?.tasks?.find(task => task.intent === 'UBER_RIDE_BOOKING') || null;
    if (uberRideTask && interpretationEnvelope.tasks.length === 1) {
      const entities = uberRideTask.entities || {};
      const destinationLabel = String(entities.destination || entities.dropoff || entities.place || entities.location || '').trim().slice(0, 180);
      session.pendingUberRide = {
        status: 'AWAITING_DESTINATION_PIN',
        destinationLabel: destinationLabel || 'Shared destination',
        requestedAt: Date.now()
      };
      await this.saveSession(waId, session);
      return {
        text: `🚗 I can prepare the Uber handoff.\n\n${destinationLabel ? `Destination: *${destinationLabel}*\n\n` : ''}Please share the *destination's WhatsApp location pin* (open the paperclip / plus menu, choose Location, then select the destination). I'll prepare an official Uber link with your current location as pickup.\n\nUber will show the fare and vehicle options. You will still confirm the ride inside Uber. Reply *CANCEL UBER REQUEST* to stop.`
      };
    }
    if (uberRideTask && interpretationEnvelope.tasks.length > 1) {
      return { text: 'I can prepare the Uber handoff, but I will handle it separately so none of your other requests are lost. Please send the Uber request on its own.' };
    }

    // Professional career tools: deterministic outputs grounded in the saved candidate profile.
    const careerCommand = String(text || '').trim();
    const jobCareerTask = interpretationEnvelope?.tasks?.find(task => task.intent === 'JOB_SEEKING') || null;
    const jobCareerAction = String(jobCareerTask?.entities?.action || '').toUpperCase();
    const jobCareerEntities = jobCareerTask?.entities || {};
    const careerProfile = {
      ...(userProfile.jobProfile || {}),
      ...(userProfile.cvExtras || {}),
      pendingDocuments: Array.isArray(userProfile.pendingDocuments) ? userProfile.pendingDocuments : [],
      fullName: userProfile.name || userProfile.fullName,
      phone: waId,
      location: userProfile.jobProfile?.locationAndTransport || userProfile.address
    };

    const screeningQuestionNumber = Number(jobCareerEntities.questionNumber);
    const screeningAnswerText = String(jobCareerEntities.answer || '').trim();
    const screeningAnswerMatch = jobCareerAction === 'ANSWER_SCREENING_QUESTION' &&
      Number.isInteger(screeningQuestionNumber) && screeningQuestionNumber > 0 && screeningAnswerText
      ? [null, String(screeningQuestionNumber), screeningAnswerText] : null;
    if (screeningAnswerMatch) {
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
    if (jobCareerAction === 'SHOW_APPLICATION_QUESTIONS') {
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
    const applicationIndex = Number(jobCareerEntities.applicationIndex);
    if (jobCareerAction === 'PREPARE_APPLICATION' && Number.isInteger(applicationIndex) && applicationIndex > 0) {
      const index = applicationIndex - 1;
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
    if (jobCareerAction === 'CANCEL_APPLICATION_PACK') {
      session.pendingApplicationPack = null;
      await this.saveSession(waId, session);
      return { text: 'Your application-pack draft has been discarded. No application was submitted.' };
    }

    if (jobCareerAction === 'SHOW_CAREER_PROFILE') {
      const report = buildProfessionalProfile(careerProfile);
      return { text: '👤 *Your career profile*\n\nCompleteness: *' + report.completeness + '%*\nTarget roles: ' + (report.profile.targetRoles.join(', ') || 'Not supplied') +
        '\nSkills recorded: ' + report.profile.skills.length + '\nWork-history entries: ' + report.profile.experience.length +
        '\nQualifications: ' + report.profile.education.length + '\n\n' +
        (report.missing.length ? 'Still needed: ' + report.missing.join(', ') + '.' : 'Your core profile is ready for CV tailoring.') +
        '\n\nI only use facts you provide.' };
    }
    const tailorMatch = jobCareerAction === 'TAILOR_CV' ? { 1: String(jobCareerEntities.targetRole || '') } : null;
    if (tailorMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(tailorMatch[1] || careerProfile.targetRole || careerProfile.intent || '').trim();
      const cv = generateProfessionalCv(careerProfile, { vacancy: role ? { title: role } : null, version: role || 'master' });
      return { text: '📄 *TAILORED CV — ' + cv.targetRole + '*\n\n' + cv.text + '\n\n' +
        (cv.omittedSections.length ? 'Not yet supplied: ' + cv.omittedSections.join(', ') + '.\n' : '') +
        'Review every detail before sending. I have not invented missing information.' };
    }
    const letterMatch = jobCareerAction === 'CREATE_COVER_LETTER' ? { 1: String(jobCareerEntities.targetRole || '') } : null;
    if (letterMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(letterMatch[1] || careerProfile.targetRole || careerProfile.intent || 'the advertised position').trim();
      return { text: '✉️ *COVER LETTER — ' + role + '*\n\n' + generateCoverLetter(careerProfile, { title: role }) +
        '\n\nReview and personalise this before submission.' };
    }
    const interviewMatch = jobCareerAction === 'INTERVIEW_PREP' ? { 1: String(jobCareerEntities.targetRole || '') } : null;
    if (interviewMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(interviewMatch[1] || careerProfile.targetRole || careerProfile.intent || 'your target role').trim();
      const prep = buildInterviewPrep(careerProfile, { title: role });
      return { text: '🎯 *INTERVIEW PREPARATION — ' + role + '*\n\n' +
        prep.questions.map((item, index) => (index + 1) + '. *' + item.question + '*\n   Your evidence: ' +
          (item.preparation.join(', ') || 'Add a real example from your experience.')).join('\n\n') + '\n\n' + prep.instruction };
    }

    // Employment Readiness Pack & Intent-First Job Seeker Onboarding Intent
    if ((intentMode === INTENT_MODES.EMPLOYMENT_PACK && interpretationEnvelope?.tasks?.some(task => task.intent === 'CV_REQUEST' && ['BUILD_CV', 'Z83_FORM'].includes(String(task.entities?.action || '').toUpperCase()))) || orchestrationDispatch?.dispatch === 'CV_BUILDER') {
      if (interpretationEnvelope?.tasks?.some(task => task.intent === 'CV_REQUEST' && String(task.entities?.action || '').toUpperCase() === 'Z83_FORM')) {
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
      if (needsExtras) session.cvAwaitingVersion = 1;
      else delete session.cvAwaitingVersion;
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
        text: `💼 *Business-agent setup*\n` +
          `───────────────\n\n` +
          `I can collect your business name and product/service list as a draft.\n\n` +
          `Live publishing, customer bookings, bookkeeping, invoicing and subscription billing are not connected in this build. I will not quote a subscription price or claim those services are active.\n\n` +
          `Would you like to prepare a business listing draft?`,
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
          `mrAI does not provide advice or professional judgements. I can help identify the appropriate qualified professional, licensed provider or responsible authority, and prepare your information and questions.\n\n` +
          `I will only describe a contact or referral as verified when I have actually checked it. No professional consultation or referral has been booked by this message.`
      };
    }

    if (intentMode === INTENT_MODES.A2A_SELL) {
      session.step = 'AWAITING_P2P_LISTING_DETAILS';
      await this.saveSession(waId, session);

      const velocityCheck = await this.antiAbuse.validateListingVelocity(waId);
      if (!velocityCheck.allowed) {
        return { text: velocityCheck.message };
      }

      return {
        text: `🏷️ *Create Listing*\n\n` +
          `What item are you selling? Please reply with:\n` +
          `Item Name, Price in Rand, and Category (e.g. *iPhone 15, R12000, Electronics*).`
      };
    }

    // Default: Search catalog
    let items = await this.commerce.searchCatalog(maskedText);
    // Several asks in one message ("nandos and kfc pls"): answer what we have, say what we don't.
    if (items.length === 0) {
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

    // AI-assisted fallback replies may use only the already validated, actor- and
    // message-bound front-door envelope. Never make a second raw model call here:
    // that would create a competing routing authority after the safety gate.
    if (Array.isArray(interpretationEnvelope?.tasks) && interpretationEnvelope.tasks.length > 0 && !buttonPayload) {
      try {
        const ai = {
          ok: true,
          interpretation: {
            tasks: interpretationEnvelope.tasks.map(task => ({
              ...task,
              summary: String(task.evidence || task.intent).slice(0, 160)
            }))
          }
        };
        if (ai && ai.ok) {
          if (ai.interpretation?.tasks?.some((task) => task.intent === 'PROFESSIONAL_ADVICE')) {
            return { text: 'I cannot provide advice, recommendations or professional judgements. I can help locate the appropriate qualified professional or responsible authority and prepare your information and questions.' };
          }
          if (ai.interpretation.tasks.some((t) => t.intent === 'NSFAS' && t.confidence >= 0.6) && !session.flow) {
            const nsfasTask = ai.interpretation.tasks.find(task => task.intent === 'NSFAS');
            const fstart = startFlow(NSFAS, text, userProfile.name, null, nsfasTask?.entities?.problemId);
            session.flow = fstart.state;
            await this.saveSession(waId, session);
            return { text: fstart.text };
          }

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
              'TRAVEL_UNAVAILABLE'
            ]);
            if (dispatch && executableDispatches.has(dispatch) && !orchestrationDispatch) {
              session.orchestrationDispatch = {
                taskId: task.id,
                actorId: String(waId),
                intent: task.intent,
                dispatch,
                ruleBookId: task.route.ruleBookId || null,
                evidence: text,
                createdAt: Date.now(),
                expiresAt: Date.now() + (2 * 60 * 1000)
              };
              await this.saveSession(waId, session);
              return await this.handleIncomingMessage(waId, text, null, null, interpretationEnvelope, expectedMessageId);
            }
          }

          const foodPreferenceUpdate = extractFoodPreferences(text, userProfile.foodPreferences || {});
          if (foodPreferenceUpdate) userProfile = await this.onboardingEngine.saveUserProfile(waId, { foodPreferences: foodPreferenceUpdate });
          const composed = await composeReply({ interpretation: ai.interpretation, name: userProfile.name, profile: userProfile, searchCatalog: async (q) => { const matches = await this.commerce.searchCatalog(q); return session.foodRecommendationBudgetCents ? matches.filter((item) => Number(item.priceCents) <= session.foodRecommendationBudgetCents) : matches; } });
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
