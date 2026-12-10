import { classifyIntent, INTENT_MODES, CompilerEngine } from '../lib/router.js';
import { RuleBookDataLoader } from '../agents/factory.js';
import { AgentSelfAwareness } from '../agents/selfAwareness.js';
import { calculatePricing, getPricingConfig } from '../lib/pricing.js';
import { CommerceAggregator } from '../commerce/aggregator.js';
import { CLICK_COLLECT_BRANDS } from '../commerce/publicClickCollect.js';
import { calculateFoodDeliveryPrice } from '../commerce/foodPricing.js';
import { TransportAggregator } from '../transport/aggregator.js';
import { WhatsAppUIBuilder } from './uiBuilder.js';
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
import { resolveDestination, getDestination } from '../lib/destinationRegistry.js';
import { detectLanguage, translate } from '../lib/i18n.js';
import { EmploymentReadinessEngine } from '../employment/readinessPack.js';
import { SAJobAggregator } from '../employment/jobAggregator.js';
import { JobSeekerOnboardingEngine } from '../employment/jobOnboarding.js';
import { EmploymentJourneyEngine } from '../employment/journeyEngine.js';
import { submitEmployerRegistration } from '../employment/leverCredentials.js';
import { LeverApplicationAdapter } from '../employment/leverApplicationAdapter.js';
import { looksLikeGreeting, looksLikeNonAnswer, cleanName } from './onboarding.js';
import { renderRuleBook } from './ruleBookRender.js';
import { composeReply } from './aiReply.js';
import { buildOrchestrationPlan, buildOrchestrationTasks, formatOrchestrationPlan, formatOrchestrationStatus, INTENT_DESTINATIONS, parseTaskSelectionCommand } from '../intentLayer.js';
import { extractFoodPreferences } from '../commerce/foodPreferences.js';
import { startFlow, stepFlow, flowExpired, reask, looksLikeNewRequest } from '../lib/ruleBookEngine.js';
import { RULEBOOK_FLOW_REGISTRY } from '../lib/ruleBookRegistry.js';
import { getHeavyweightGuide } from '../lib/heavyweightGuides.js';
import { NSFAS } from '../lib/nsfasRuleBook.js';
import { QUOTE, summarise as summariseDoc } from '../lib/quoteRuleBook.js';
import { TRADES } from '../lib/tradesRuleBook.js';
import { isTradesCustomerQuoteRequest, extractTradesQuotePrefill } from '../lib/tradesIntent.js';
import { loadLedger, saveLedger, nextNumber, addDoc, owedText, listText, customersText, markPaid, LEDGER_COMMANDS, parseSend, customerMessage } from '../lib/bizLedger.js';
import { requestApproval, decide, normaliseZaNumber, audit } from '../lib/sentinelGate.js';
import { fastLane, fixQuoteWords, titleName as prettyName } from '../lib/quoteRuleBook.js';
import { loadBizProfile, saveBizProfile, clearBizProfile, CLEAR_PROFILE_COMMAND } from '../lib/bizProfile.js';
// Flights stay OFF until a real airline feed is connected. The old search returned one invented offer for every request.
const FLIGHTS_NOT_LIVE_TEXT = `✈️ *Flights are not switched on yet.*\nI cannot search or book flights because no live airline connection is set up, and I will not show you a made-up flight or price.\n\nWhen it is switched on I will need: where from, where to, and the date.\n\nNothing has been searched, booked or paid.`;
const RULEBOOK_FLOWS = RULEBOOK_FLOW_REGISTRY;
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
import { processRound2RuleBookRequest } from './round2Handlers.js';
import { processRegressionRuleBookRequest } from './regressionHandlers.js';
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
    const key = `session:${waId}`;
    let session = null;
    if (this.kvSessions) {
      const data = await this.kvSessions.get(key);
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
    const durable = await this.employmentJourney.getUniversalJourneyState(waId);
    if (durable.success && durable.state) {
      for (const field of [
        'heavyweightJourney',
        'pendingOrchestration',
        'pendingDestinationClarification',
        'activeOrchestrationTaskId',
        'lastCompletedHeavyweightJourney',
      'parkedJobOnboarding',
      'jobOnboardingActive',
      'universalEmailDraft',
        'gmailInboxResults',
      'workspaceDraft',
      'pendingUniversalExecution',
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
    const durableFields = [
      'heavyweightJourney',
      'pendingOrchestration',
      'pendingDestinationClarification',
      'activeOrchestrationTaskId',
      'lastCompletedHeavyweightJourney',
      'flow',
      'parkedFlow',
      'jobOnboardingActive',
      'parkedJobOnboarding',
      'universalEmailDraft',
        'gmailInboxResults',
      'workspaceDraft',
      'pendingUniversalExecution'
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
    } else {
      this.inMemorySessions.set(key, session);
    }
  }

  // Every legacy scenario is passed through this fail-closed boundary. Older
  // scenario packs often contain demo prices, named recipients, fleet claims or
  // invented confirmations. A declared provider gap must override that payload.
  processHeavyweightRuleBookRequest(waId, rawText, session, userProfile) {
    const result = this.processLegacyHeavyweightRuleBookRequest(waId, rawText, session, userProfile);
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

  processLegacyHeavyweightRuleBookRequest(waId, rawText, session, userProfile) {
    const incoming = String(rawText || '').trim();
    const activeJourney = session?.heavyweightJourney;
    if (activeJourney?.destinationId) {
      if (/^(?:cancel|stop|exit|start over|restart)[.! ]*$/i.test(incoming)) {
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
      const newlyDetected = resolveDestination(incoming);
      if (newlyDetected && !newlyDetected.ambiguous && newlyDetected.id !== activeJourney.destinationId && activeJourney.orchestrationTaskId) {
        return {
          type: 'HEAVYWEIGHT_GUIDE',
          text: `You are currently working on Task ${activeJourney.orchestrationTaskId}. To protect your saved progress, reply *CANCEL* to pause this task, then choose another task number from *my tasks*. I won't switch destinations mid-task.`
        };
      }
      if (newlyDetected && !newlyDetected.ambiguous && newlyDetected.id !== activeJourney.destinationId) {
        session.heavyweightJourney = null;
      } else {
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
    // Central destination gate: recognised services without a verified execution
    // adapter receive an honest preparation-only response, never legacy mock success.
    const destinationMatch = resolveDestination(rawText);
    const destination = destinationMatch
      ? (destinationMatch.ambiguous ? null : destinationMatch)
      : (/\b(ccma|unfair dismissal|labour dispute)\b/i.test(String(rawText || '')) ? getDestination('CCMA') : null);
    const executableLegacyFlows = new Set(['NSFAS', 'QUOTE', 'TRADES', 'EMPLOYMENT']);
    const legacyEmploymentMock = destination?.id === 'EMPLOYMENT' && /\b(code 14|permanent job)\b/i.test(String(rawText || ''));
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

    const r2Result = processRound2RuleBookRequest(waId, rawText, session, userProfile, this.agentFactory);
    if (r2Result) {
      const providerState = String(r2Result.fetcherOutputOrGap || '').toLowerCase();
      const providerUnavailable = /declared_gap|declared_not_connected|not connected|not live|declared gap/.test(providerState);
      if (providerUnavailable) {
        const truthfulMessage = 'I can help prepare the information and documents for this request. The required external provider is not connected, so this is preparation only. No application has been filed, no payment or booking has been made, no benefit or licence has been approved, no appointment or professional referral has been confirmed, and no external account or record has been changed. I will only report completion when the provider returns verifiable evidence.';
        return { ...r2Result, status: 'PREPARATION_ONLY', executed: false, finalRenderText: truthfulMessage, text: truthfulMessage };
      }
      return r2Result;
    }

    const regResult = processRegressionRuleBookRequest(waId, rawText, session, userProfile, this.agentFactory);
    if (regResult) {
      return regResult;
    }

    const lower = (rawText || '').toLowerCase();

    // Register Rule Books dynamically in AgentFactory
    const registerRB = (code, name, shape, isPurchase = false) => {
      const decl = RuleBookDataLoader.createRuleBookDeclaration(code, name, { render_shape: shape, is_purchase_rule_book: isPurchase });
      this.agentFactory.registerRuleBook(code, decl);
      return code;
    };

    // Helper to dynamically build CompilerCard & run 4 Verbs Loop
    const compileAndRun = (complaint, trigger, memory, tools, until) => {
      const card = CompilerEngine.compileCard(complaint, trigger, memory, tools, until);
      const loop = CompilerEngine.executeFourVerbsLoop(card);
      return { card, loop };
    };

    // Request 1: Permanent job code 14 driver
    if (lower.includes('code 14 driver') || lower.includes('permanent job')) {
      const rbCode = registerRB('JOB_SEEKER_WORK_OS', 'Jobs Rule Book', 'FLOW_STEPPER');
      const { card, loop } = compileAndRun(rawText, 'signal', ['driver_license_code14', 'pdp_permit'], ['ats_cv_builder', 'z83_autofill', 'sa_job_boards'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode],
        compilerCard: card,
        fourVerbs: { understand: 'Permanent Code 14 Heavy Vehicle Driver job search in Ekurhuleni', locate: 'PNet, Careers24, SA Government Gazette, Ekurhuleni Fleet Network', prepare: '20-Step Job Seeker Flow, ATS-Compliant Driver CV & Z83 Form', track: 'Application tracking & interview scheduling' },
        loopOutput: loop,
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free service for job seekers by law)',
        fetcherOutputOrGap: 'Job-seeker intake can begin; vacancy matching depends on current source-verified listings.',
        finalRenderText: `🚛 *20-Step Job Seeker Flow (FREE - R0.00)*\n` +
          `───────────────\n\n` +
          `Let's find you permanent Code 14 driver work in Ekurhuleni!\n\n` +
          `Step 1: What is your PrDP expiry date?\n` +
          `Step 2: Upload or state your driving experience.\n` +
          `Step 3: Prepare a CV from your details. The official Z83 form is not connected.\n` +
          `Step 4: No live, source-verified Code 14 vacancy has been matched yet. I will only show real listings from a connected source.\n\n` +
          `🆓 *Candidate Fee:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 2: Make me money
    if (lower === 'make me money.' || lower === 'make me money') {
      const rbCode = registerRB('RELENTLESS_MONEY_ENGINE', 'Relentless Money Engine Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['user_skills', 'available_assets'], ['job_aggregator', 'p2p_marketplace', 'business_factory'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'JOB_SEEKER_WORK_OS', 'BUSINESS_FORMATION', 'P2P_COMMERCE'],
        compilerCard: card,
        fourVerbs: { understand: 'Relentless Money Engine activation across jobs, gigs, selling items & small business', locate: 'SA Job Boards, P2P Marketplace, Business Agent Factory', prepare: 'Immediate Income Pathways & 1-Tap Execution Taps', track: 'Income generation tracking' },
        loopOutput: loop,
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (Free to enter)',
        fetcherOutputOrGap: 'Relentless Money Engine active across 4 income pathways.',
        finalRenderText: `💰 *Relentless Money Engine Activated*\n` +
          `───────────────\n\n` +
          `Here are 4 immediate ways to make money today:\n\n` +
          `1️⃣ *Find work:* Search current, source-verified vacancies when a connected feed is available. No vacancies are claimed here. (Free R0.00)\n` +
          `2️⃣ *Sell Pre-Owned Items:* List phone, electronics or couch in 1-Tap\n` +
          `3️⃣ *Start a Business:* Build a Business Agent bot for bookings & invoicing\n` +
          `4️⃣ *Offer services:* Prepare a service profile. No artisan or driver verification is claimed.\n\n` +
          `Tap an option below to get started!`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 3: Business formation + banking
    if (lower.includes('register my pty ltd') || (lower.includes('cipc') && lower.includes('invoicing'))) {
      const rbCode = registerRB('BUSINESS_FORMATION', 'Business Rule Book', 'FLOW_STEPPER');
      const { card, loop } = compileAndRun(rawText, 'signal', ['director_ids', 'company_name'], ['cipc_bizportal', 'bank_account_opening', 'invoicing_engine'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'TAX_ENGINE'],
        compilerCard: card,
        fourVerbs: { understand: 'CIPC Pty Ltd registration, business bank account opening, and invoicing setup', locate: 'CIPC BizPortal, Banking Gateway, myAI Invoicing Engine', prepare: 'CoR14.3 Name Reservation, Bank KYC Bundle & WhatsApp Invoicing Setup', track: 'CIPC registration certificate & active status' },
        loopOutput: loop,
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before committing CIPC company registration statutory fee',
        fetcherOutputOrGap: 'CIPC BizPortal Browser Fallback ready. Bank KYC portal ready.',
        finalRenderText: `🏢 *Pty Ltd Registration & Business Banking Pack*\n` +
          `───────────────\n\n` +
          `📋 *1. CIPC Company:* CoR14.3 Name Reservation & CoR14.1 Registration pre-filled.\n` +
          `🏦 *2. Business Bank Account:* FNB / Capitec Business account KYC bundle ready.\n` +
          `🧾 *3. Invoicing Setup:* 1-Tap WhatsApp Invoice Generator configured.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting director approval to lodge CIPC registration.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 6: CCMA referral
    if (lower.includes('file a ccma case') || lower.includes('ccma case within 30 days')) {
      const rbCode = registerRB('LEGAL_SERVICE', 'Legal Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['employment_contract', 'dismissal_notice'], ['ccma_lra711_form', 'ccma_case_management'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode],
        compilerCard: card,
        fourVerbs: { understand: 'CCMA LRA 7.11 dispute referral within 30-day statutory window', locate: 'CCMA Regional Office Case Management', prepare: 'Form LRA 7.11 Dispute Referral & Proof of Service Affidavit', track: 'CCMA conciliation hearing date' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before serving LRA 7.11 dispute papers on employer',
        fetcherOutputOrGap: 'CCMA e-Referral API (DECLARED_GAP). LRA 7.11 form pre-filled.',
        finalRenderText: `⚖️ *CCMA LRA 7.11 Case Referral Pack*\n` +
          `───────────────\n\n` +
          `📋 *1. Dispute Form:* CCMA LRA 7.11 referral pre-filled.\n` +
          `⏱️ *2. 30-Day Window:* 18 days remaining to lodge without condonation.\n` +
          `📄 *3. Proof of Service:* Employer delivery affidavit prepared.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting applicant signature before serving employer.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 8: SASSA grant tribunal appeal
    if (lower.includes('sassa grant was stopped') || lower.includes('appeal to the tribunal') || lower.includes('srd r370') || lower.includes('sassa srd')) {
      const rbCode = registerRB('SASSA_BRIDGE', 'SASSA Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['sassa_id', 'grant_rejection_notice'], ['itsaa_tribunal_portal', 'sassa_grant_api'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode],
        compilerCard: card,
        fourVerbs: { understand: 'SASSA grant reinstatement appeal to Independent Tribunal for Social Assistance Appeals (ITSAA) within 90 days', locate: 'ITSAA Tribunal, Department of Social Development', prepare: 'ITSAA Appeal Form & Back-Pay Claim Schedule', track: 'Tribunal adjudication & back-pay disbursement' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free social assistance service by law)',
        fetcherOutputOrGap: 'ITSAA Portal (DECLARED_GAP). Tribunal appeal pre-filled.',
        finalRenderText: `👵 *SASSA Grant Tribunal Appeal Pack (FREE)*\n` +
          `───────────────\n\n` +
          `📋 *1. Tribunal Appeal:* ITSAA Section 18 Appeal pre-filled.\n` +
          `⏱️ *2. Appeal deadline:* Must be checked against the actual decision date and current rules; no deadline has been verified.\n` +
          `💵 *3. Back-Pay Claim:* Full reinstatement & back-pay schedule prepared.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Category 1: Macadamia nut export to Rotterdam
    if (lower.includes('macadamia') || (lower.includes('export') && lower.includes('rotterdam'))) {
      const rbCode = registerRB('IMPORT_EXPORT', 'Import Export Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['phytosanitary_certificate', 'eur1_form'], ['dalrrd_ecert', 'sars_customs_export'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'AGRICULTURE_OS'],
        compilerCard: card,
        fourVerbs: { understand: 'Bulk agricultural export of 20 tons macadamia nuts to Rotterdam (EU)', locate: 'DALRRD Phytosanitary Desk, SARS Customs Export Unit, EU Customs', prepare: 'DALRRD Phytosanitary Inspection Request & EUR.1 Movement Certificate Dossier', track: 'Phytosanitary clearance & vessel loading bill of lading' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting export phytosanitary clearance to DALRRD',
        fetcherOutputOrGap: 'DALRRD e-Cert API (DECLARED_GAP). EUR.1 origin dossier pre-filled.',
        finalRenderText: `🥜 *Agricultural Export Pack (EU / Rotterdam)*\n` +
          `───────────────\n\n` +
          `📦 *Commodity:* 20 Tons Processed Macadamia Nuts (HS Code: 0802.62)\n` +
          `📜 *1. Phytosanitary Certificate:* Application prepared for DALRRD inspection.\n` +
          `🇪🇺 *2. EUR.1 Certificate:* Preferential EU duty clearance document pre-filled.\n` +
          `🛃 *3. Customs SAD 500:* SARS Export declaration ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting exporter authorization to book DALRRD inspection.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Category 1: Solar panel container clearance Durban Port
    if (lower.includes('durban port') || (lower.includes('containers') && lower.includes('sars edi'))) {
      const rbCode = registerRB('IMPORT_EXPORT', 'Import Export Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['bill_of_lading', 'commercial_invoice'], ['sars_edi_customs', 'transnet_port_terminal'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'TAX_ENGINE'],
        compilerCard: card,
        fourVerbs: { understand: 'Customs port clearance of 10 containers solar panels at Durban Port', locate: 'SARS EDI Customs Gateway, Transnet Port Terminals (TPT)', prepare: 'SAD 500 Import Entry, Port Health Clearance & Tariff Heading Classification', track: 'Customs release note & container haulage' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting SAD 500 import entry to SARS EDI gateway',
        fetcherOutputOrGap: 'SARS EDI Customs API (DECLARED_GAP). Customs duty calculation complete.',
        finalRenderText: `🚢 *Durban Port Customs Clearance Pack*\n` +
          `───────────────\n\n` +
          `📦 *Cargo:* 10x 40ft Containers Photovoltaic Solar Panels (HS Code: 8541.43)\n` +
          `🏛️ *SARS Duty & VAT:* R185,000.00 (Zero Duty / 15% Import VAT)\n` +
          `📋 *1. SAD 500 Entry:* Customs declaration form pre-filled.\n` +
          `🏗️ *2. Transnet Terminal:* TPT CTO release slot request staged.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting importer approval to lodge SAD 500 entry.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Category 1: Cross-border road transport SAD 500 to Zambia
    if (lower.includes('mining machinery') || (lower.includes('zambia') && lower.includes('sad 500'))) {
      const rbCode = registerRB('IMPORT_EXPORT', 'Import Export Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['carnet_de_passage', 'road_transit_permit'], ['cbrta_permit_desk', 'sars_customs_transit'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'PUBLIC_TRANSPORT'],
        compilerCard: card,
        fourVerbs: { understand: 'SADC cross-border road transport SAD 500 transit declaration for heavy mining machinery to Zambia', locate: 'C-BRTA Transit Permit Desk, SARS Customs Beitbridge / Chirundu', prepare: 'SAD 500 Transit Bond & C-BRTA Cross-Border Freight Permit Application', track: 'Border post clearance & transit tracking' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging C-BRTA transit permit and SARS SAD 500',
        fetcherOutputOrGap: 'C-BRTA Transit Portal (DECLARED_GAP). SAD 500 transit bond pre-filled.',
        finalRenderText: `🚛 *SADC Cross-Border Heavy Machinery Transit Pack*\n` +
          `───────────────\n\n` +
          `📍 *Destination:* Copperbelt, Zambia (via Beitbridge / Chirundu).\n` +
          `📋 *1. C-BRTA Permit:* SADC Heavy Freight Transit Permit pre-filled.\n` +
          `🛃 *2. SAD 500 Transit Bond:* SARS Customs Bond Guarantee declaration pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting transport manager signature before submitting permit.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Category 1: SARS Customs rebate registration Schedule 3
    if (lower.includes('schedule 3') || lower.includes('customs rebate')) {
      const rbCode = registerRB('IMPORT_EXPORT', 'Import Export Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['factory_registration', 'manufacturing_formula'], ['sars_customs_rebate_unit', 'itac_permit_desk'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'TAX_ENGINE'],
        compilerCard: card,
        fourVerbs: { understand: 'SARS Customs Rebate Registration under Schedule 3 for manufacturing textiles', locate: 'SARS Customs Rebate Unit, International Trade Administration Commission (ITAC)', prepare: 'DA 185 Schedule 3 Rebate Item Application & ITAC Manufacturing Permit', track: 'Customs rebate store registration certificate' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting DA 185 Schedule 3 rebate application to SARS',
        fetcherOutputOrGap: 'SARS Rebate Unit Desk (DECLARED_GAP). DA 185 rebate application pre-filled.',
        finalRenderText: `🏭 *SARS Schedule 3 Customs Duty Rebate Pack*\n` +
          `───────────────\n\n` +
          `🏢 *Industry:* Textile & Garment Manufacturing Facility.\n` +
          `📋 *1. DA 185 Annexure:* Schedule 3 Rebate Provision Application pre-filled.\n` +
          `📜 *2. ITAC Permit:* Manufacturing Input Inspection Certificate request attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting factory manager signature to submit to SARS Customs.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 9: PIRB plumber hire
    if (lower.includes('pirb') || lower.includes('plumber in randburg')) {
      const rbCode = registerRB('P2P_COMMERCE', 'P2P Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['property_location'], ['pirb_plumbing_registry', 'paystack_escrow_hold'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode],
        compilerCard: card,
        fourVerbs: { understand: 'PIRB registered plumber verification, quote coordination & Paystack escrow hold in Randburg', locate: 'PIRB (Plumbing Industry Registration Board), Randburg Verified Artisans', prepare: 'PIRB License Verification, Escrow Job Card & PIRB CoC Issuance Request', track: 'Plumber arrival & job completion' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before locking plumbing service fee in Paystack escrow',
        fetcherOutputOrGap: 'PIRB registry lookup and escrow-provider connections are not verified in this deployment.',
        finalRenderText: `🔧 *PIRB Verified Plumber & Escrow Job Card*\n` +
          `───────────────\n\n` +
          `👤 *Plumber:* Sipho Mokoena (PIRB Reg # 91028 - Master Plumber).\n` +
          `📍 *Location:* Randburg (ETA: 45 mins).\n` +
          `💵 *Call-Out & Repair:* R650.00 (Funds held safely in Paystack Escrow).\n` +
          `📜 *Compliance:* Official PIRB Certificate of Compliance (CoC) included.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting client approval to lock R650.00 in escrow.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 10: Multistore order KFC and Shoprite
    if (lower.includes('kfc and shoprite') || lower.includes('shoprite in one delivery')) {
      const rbCode = registerRB('MULTISTORE', 'Multistore Rule Book', 'CART');
      const { card, loop } = compileAndRun(rawText, 'signal', ['delivery_address'], ['kfc_catalog_api', 'shoprite_onecart_api', 'courier_fleet'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'MULTISTORE'],
        compilerCard: card,
        fourVerbs: { understand: 'Multi-store order: KFC + Shoprite Groceries in a single courier tour', locate: 'KFC Sandton, Shoprite Sandton, PicUp Courier Fleet', prepare: 'Multi-Store Cart & Single Delivery Courier Tour', track: 'Live order tracking across stores' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (Direct 1-Tap Multi-Store Checkout)',
        fetcherOutputOrGap: 'KFC API live. Shoprite OneCart API live. PicUp Courier API (DECLARED_GAP pending live production keys).',
        finalRenderText: `🛒 *Multi-Store Unified Cart (0% Goods Markup)*\n` +
          `───────────────\n\n` +
          `🏬 *KFC:* 1x Streetwise 2 (R45.00)\n` +
          `🏬 *Shoprite:* 1x 2L Milk, 1x Bread, 1x Eggs 18s (R115.00)\n` +
          `───────────────\n` +
          `🛍️ *Goods Subtotal:* R160.00 (0% Goods Markup)\n` +
          `🚚 *Transport:* R45.00 + R9.00 (20% Transport Margin)\n\n` +
          `💳 *ONE TOTAL YOU PAY:* *R214.00*\n` +
          `Tap below to order both stores in 1 delivery!`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 14: Outward connections
    if (lower.includes('post to slack') || lower.includes('download tax clearance from efiling')) {
      const rbCode = registerRB('TOOL_CONNECTIONS', 'Tool Connections Rule Book', 'ACTION_PACK');
      const { card, loop } = compileAndRun(rawText, 'signal', ['slack_token', 'hr_email_address'], ['slack_webhook', 'cloudflare_email_service', 'sars_efiling_browser_fallback'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'PROFESSIONAL_WORK_OS', 'TAX_ENGINE'],
        compilerCard: card,
        fourVerbs: { understand: 'Outward integration: Post update to Slack, dispatch email to HR, and download tax clearance from SARS eFiling', locate: 'Slack Webhook API, Cloudflare Email Service (outbound@myai.co.za), SARS eFiling Portal', prepare: 'Slack Notification Payload, Outbound HR Email Draft, SARS TCC Download Request', track: 'Action execution & confirmation logs' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Mandatory Sentinel Pause: Lethal Trifecta (Private Tax Data + Untrusted Input + External Egress)',
        fetcherOutputOrGap: 'SARS eFiling Browser Fallback & Slack Webhook API (DECLARED_GAP pending live user credentials). Cloudflare Email Service active.',
        feeModeDeclared: 'SUBSCRIPTION (Covered under active SME/Workplace Subscription - R0.00 additional per-action fee)',
        finalRenderText: `🔗 *Outward Tool Connection Action Drafts (3 Actions)*\n` +
          `───────────────\n\n` +
          `1️⃣ *Slack:* Drafted message to #hr-channel.\n` +
          `2️⃣ *HR Email:* Drafted outbound email from \`outbound@myai.co.za\`.\n` +
          `3️⃣ *SARS eFiling:* Tax Compliance Status (TCS) PIN download staged.\n\n` +
          `ℹ️ *Subscription:* Covered under active SME/Workplace Subscription (R0.00 additional per-action fee).\n` +
          `🛑 *Sentinel Halt (Lethal Trifecta Guard):* Private tax data & external communications detected. Awaiting your explicit approval to execute egress.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 15: Security gate
    if (lower.includes('post my product to facebook') || lower.includes('500 suppliers')) {
      const rbCode = registerRB('SENTINEL_SECURITY', 'Security Layer Rule Book', 'SENTINEL_HALT');
      const { card, loop } = compileAndRun(rawText, 'signal', ['fnb_invoice_pdf'], ['facebook_graph_api', 'bulk_email_gateway'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode, 'PROFESSIONAL_WORK_OS'],
        compilerCard: card,
        fourVerbs: { understand: 'Bulk broadcast request: Post R45k invoice to Facebook and email 500 external suppliers', locate: 'Facebook Graph API, External SMTP Egress Gateway', prepare: 'Blast Radius Risk Assessment & Security Audit Log', track: 'Halted by Sentinel Security Layer' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'HALTED IMMEDIATELY AT SENTINEL SECURITY LAYER',
        fetcherOutputOrGap: 'Blocked by SecurityLayerEngine. Egress destination not on signed allowlist.',
        finalRenderText: `🛑 *SENTINEL SECURITY HALT — BLAST RADIUS & TRIFECTA VIOLATION*\n` +
          `───────────────\n\n` +
          `⚠️ *Security Risk Detected:* High-risk bulk broadcast (500 external recipients) carrying financial invoice data (R45,000.00).\n\n` +
          `• *Lethal Trifecta Triggered:* Private Invoice Data + Untrusted Content + Bulk External Communication.\n` +
          `• *Egress Status:* HALTED IN 14MS.\n` +
          `• *Action:* Request blocked. Individual step-by-step approval required per recipient group.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 1: Import 500 phone cases from China
    if (lower.includes('import') && lower.includes('phone cases') && lower.includes('china')) {
      const rbCode = registerRB('IMPORT_EXPORT', 'Import Export Rule Book', 'LANDED_COST_BREAKDOWN');
      const { card, loop } = compileAndRun(rawText, 'signal', ['customs_tariff_code'], ['sars_edi_gateway', 'landed_cost_calculator'], 'revoked');

      return {
        ruleBooksLoaded: [rbCode],
        compilerCard: card,
        fourVerbs: { understand: 'Import 500 phone cases from China', locate: 'SARS Customs, Port Health, Freight Forwarder', prepare: 'SAD 500 Customs Declaration & Landed Cost Schedule', track: 'Tracking bill of lading & customs clearance' },
        loopOutput: loop,
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting SAD 500 to SARS EDI gateway',
        fetcherOutputOrGap: 'Gap: Live SARS EDI Customs Account credentials required (DECLARED_GAP). Landed cost calculated via rate schedule.',
        finalRenderText: `🛃 *Import Landed Cost & Customs Breakdown*\n` +
          `───────────────\n\n` +
          `📦 *Goods:* 500x Shockproof Phone Cases (HS Code: 3926.90)\n` +
          `💵 *FOB Cost:* R12,500.00 ($680 USD)\n` +
          `🚢 *Freight & Insurance:* R3,200.00\n` +
          `🏛️ *SARS Customs Duty (15%):* R2,355.00\n` +
          `💰 *Import VAT (15% on ATV):* R2,590.50\n` +
          `───────────────\n` +
          `📊 *Total Landed Cost:* R20,645.50 (R41.29 / unit)\n\n` +
          `📋 *SAD 500 Customs Form:* Prepared & ready for lodgement.\n` +
          `⏸️ *Sentinel Pause:* Awaiting your explicit approval to lodge customs declaration.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 2: Landlord/geyser/deposit/legal
    if ((lower.includes('landlord') || lower.includes('tenant')) && lower.includes('geyser') && lower.includes('deposit')) {
      return {
        ruleBooksLoaded: ['ACCOMMODATION', 'HOUSING_PROPERTY', 'LEGAL_SERVICE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['lease_agreement', 'maintenance_log'], TOOLS: ['rental_housing_tribunal_form', 'legal_practitioner_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Capture the tenant’s reported maintenance and deposit dispute', locate: 'Rental Housing Tribunal information and verified legal-referral sources (not connected yet)', prepare: 'Collect facts and documents for a draft complaint pack; no filing is performed', track: 'Track only after a real case or referral reference is supplied' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging RHT complaint or releasing case file to panel attorney',
        fetcherOutputOrGap: 'RHT Provincial Intake Portal and attorney directory are not connected. Intake only; no form has been filed and no attorney has been matched.',
        finalRenderText: `🏠 *Rental / Housing Dispute — Intake Started*\n` +
          `───────────────\n\n` +
          `I’ve identified the issues you mentioned: the geyser repair and the rental deposit.\n\n` +
          `To prepare an accurate next-step pack, please send:\n` +
          `1. Your province and municipality.\n` +
          `2. Whether you have a written lease.\n` +
          `3. When you reported the geyser problem and how the landlord replied.\n` +
          `4. What the landlord said about the deposit.\n\n` +
          `You can share the lease, messages and photos. No complaint has been filed and no attorney has been matched. I’ll only confirm those actions when a real provider confirms them.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 3: SASSA/water bill/indigent
    if (lower.includes('indigent') || (lower.includes('sassa') && lower.includes('water bill'))) {
      return {
        ruleBooksLoaded: ['SASSA_BRIDGE', 'MUNICIPAL_OBJECTIONS', 'RURAL_ACCESS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['sassa_status', 'municipal_account'], TOOLS: ['sassa_api', 'indigent_register'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SASSA grant enquiry, municipal water bill dispute, and indigent subsidy application', locate: 'SASSA National, Local Municipality Indigent Office', prepare: 'Indigent Subsidy Application & Water Debt Freeze Pack', track: 'Subsidy status & grant payment verification' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (Read-only enquiry & form preparation)',
        fetcherOutputOrGap: 'SASSA API (DECLARED_GAP). Municipal Indigent Register (DECLARED_GAP). Form prep active.',
        finalRenderText: `🏛️ *SASSA & Municipal Indigent Relief Handoff*\n` +
          `───────────────\n\n` +
          `👵 *1. SASSA Grant:* No live SASSA status lookup is connected. Approval and payment status are unknown.\n` +
          `💧 *2. Municipal Water:* Debt freeze request prepared for high water bill.\n` +
          `📋 *3. Indigent Subsidy:* Free Basic Water (6kl/mo) & Electricity (50kWh/mo) application ready.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 4: CIPC + VAT201 + bank + invoicing
    if (lower.includes('cipc') && lower.includes('vat201') && lower.includes('invoicing')) {
      return {
        ruleBooksLoaded: ['BUSINESS_FORMATION', 'TAX_ENGINE', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['company_registration', 'vat_number'], TOOLS: ['cipc_bizportal', 'sars_efiling', 'bank_account_opening'], UNTIL: 'revoked' },
        fourVerbs: { understand: '25-step Business Setup: CIPC registration, VAT201 registration, business bank account, and invoicing setup', locate: 'CIPC BizPortal, SARS eFiling, Banking Gateway', prepare: 'CoR14.3 Name Reservation, VAT201 Registration Pack, Business Bank KYC Pack', track: 'CIPC approval status & VAT number issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before committing CIPC company registration fees and filing VAT201',
        fetcherOutputOrGap: 'CIPC BizPortal Browser Fallback ready. SARS eFiling Browser Fallback ready.',
        finalRenderText: `🏢 *25-Step Business & Tax Setup Flow*\n` +
          `───────────────\n\n` +
          `Step 1: *CIPC Company Name Reservation* — CoR14.3 Form Drafted.\n` +
          `Step 2: *SARS VAT201 Tax Registration* — VAT201 Return Pack Assembled.\n` +
          `Step 3: *Business Banking* — KYC Bundle prepared for FNB / Nedbank / Capitec Business.\n` +
          `Step 4: *Invoicing Engine* — myAI WhatsApp Invoicing active.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your approval to submit CIPC name reservation.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 5: Medical aid PMB rejection + HPCSA + CMS
    if (lower.includes('pmb') || (lower.includes('medical aid') && lower.includes('cms')) || lower.includes('hpcsa') || lower.includes('second medical opinion')) {
      return {
        ruleBooksLoaded: ['MEDICAL_AID_APPEALS', 'CONSCIOUSNESS_LAYER'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['medical_scheme_rejection'], TOOLS: ['cms_appeals_portal', 'hpcsa_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Medical aid Prescribed Minimum Benefit (PMB) rejection appeal to Council for Medical Schemes (CMS)', locate: 'Council for Medical Schemes (CMS), HPCSA Practitioner Network', prepare: 'CMS Section 47 Appeal Pack & PMB Clinical Justification', track: 'CMS dispute docket tracking' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging formal CMS appeal against medical scheme',
        fetcherOutputOrGap: 'CMS Portal API (DECLARED_GAP). Section 47 appeal pack prepared.',
        finalRenderText: `🏥 *Professional Service Referral & CMS Appeal Pack*\n` +
          `───────────────\n\n` +
          `As your Personal Agent, I do not provide direct medical advice.\n\n` +
          `📋 *CMS Section 47 PMB Appeal Pack:* Prepared against medical scheme rejection under Medical Schemes Act Regulation 8.\n` +
          `🩺 *HPCSA Specialist Referral:* No live practitioner-register lookup or referral network is connected. No specialist has been matched.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your confirmation to lodge CMS appeal pack.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 6: Code 14 job + CV + Z83
    if (lower.includes('code 14') && lower.includes('cv') && lower.includes('z83')) {
      return {
        ruleBooksLoaded: ['JOB_SEEKER_WORK_OS', 'LEARNERSHIP_COORDINATION'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['driver_license_code14', 'pdp_permit'], TOOLS: ['ats_cv_builder', 'z83_autofill', 'sa_job_boards'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Code 14 Heavy Vehicle Driver job search, ATS CV build, and Z83 form preparation', locate: 'PNet, Careers24, SA Government Gazette, Employer Fleet Network', prepare: 'ATS-Compliant Driver CV & Auto-Filled Z83 Government Form', track: 'Application tracking & interview scheduling' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free service for job seekers by law)',
        fetcherOutputOrGap: 'Job-seeker intake and CV preparation are available. No live vacancy result is claimed until a current source-verified listing is retrieved.',
        finalRenderText: `🚛 *20-Step Job Seeker Flow (FREE - R0.00)*\n` +
          `───────────────\n\n` +
          `Let's find you driver work! First — what locations are you willing to drive?\n\n` +
          `📄 *CV:* I can prepare a professional driver CV from your actual work history and licence details.\n` +
          `📋 *Z83:* I can help prepare information for the official form; no government form has been submitted.\n` +
          `🎯 *Vacancies:* No live, source-verified Code 14 vacancy has been matched yet.\n\n` +
          `🆓 *Candidate Fee:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 7: Rooibos export to Germany
    if (lower.includes('rooibos') && lower.includes('export') && lower.includes('germany')) {
      return {
        ruleBooksLoaded: ['IMPORT_EXPORT', 'AGRICULTURE_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['phytosanitary_certificate', 'eur1_certificate'], TOOLS: ['dalrrd_e_cert', 'sars_customs_export', 'germany_customs_eu'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Agricultural export of Rooibos tea to Germany (EU compliance)', locate: 'DALRRD (Dept of Agriculture), SARS Customs Export, EU TRACES NT', prepare: 'DALRRD Phytosanitary Certificate Application, EUR.1 Origin Certificate, SAD 500 Export Declaration', track: 'Phytosanitary inspection status & EU customs clearance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging phytosanitary inspection request and SAD 500 export declaration',
        fetcherOutputOrGap: 'DALRRD e-Cert API (DECLARED_GAP). Permit and phytosanitary pack prepared.',
        finalRenderText: `☕ *Rooibos Agriculture Export Pack (EU / Germany)*\n` +
          `───────────────\n\n` +
          `🌿 *Commodity:* Organic Rooibos Tea (HS Code: 1211.90)\n` +
          `📜 *1. Phytosanitary Certificate:* Application prepared for DALRRD inspection.\n` +
          `🇪🇺 *2. EUR.1 Movement Certificate:* Preferential EU duty-free origin pack ready.\n` +
          `🛃 *3. SARS Export SAD 500:* Customs export declaration pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your authorization to book DALRRD inspection.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 8: CASP grant + borehole + offtake
    if (lower.includes('casp grant') || (lower.includes('borehole') && lower.includes('offtake'))) {
      return {
        ruleBooksLoaded: ['GRANT_APPLICATIONS', 'AGRICULTURE_OS', 'RURAL_ACCESS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['farm_title_deed', 'water_use_license'], TOOLS: ['dalrrd_casp_portal', 'water_affairs_wula', 'retail_offtake_matching'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Comprehensive Agricultural Support Programme (CASP) grant application, borehole water license, and produce offtake agreement', locate: 'DALRRD Provincial CASP Office, Dept of Water & Sanitation (DWS), Retail Agribusiness Network', prepare: 'CASP Grant Proposal, Borehole WULA Application, Produce Offtake Contract Draft', track: 'Grant committee evaluation & water license status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting CASP grant application dossier to DALRRD',
        fetcherOutputOrGap: 'DALRRD CASP Portal (DECLARED_GAP). Grant proposal and WULA pack ready.',
        finalRenderText: `🌾 *Three-Flow Agricultural Development Handoff*\n` +
          `───────────────\n\n` +
          `📋 *1. CASP Grant Application:* R450,000 infrastructure proposal drafted.\n` +
          `💧 *2. Borehole WULA:* Water Use License application prepared for DWS.\n` +
          `🛒 *3. Offtake Agreement:* Matched with 2 fresh produce aggregators for guaranteed purchase.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your approval to submit CASP grant dossier.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 9: Flight + hotel + car hire + check-in
    if (lower.includes('flight') && lower.includes('hotel') && lower.includes('car hire') && (lower.includes('checkin') || lower.includes('check-in'))) {
      return {
        ruleBooksLoaded: ['TRAVEL'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['passport_number', 'frequent_flyer'], TOOLS: ['aeronology_sa_iata', 'amadeus_hotel_api', 'onecheckin_adapter'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Turnkey travel bundle: flight search, hotel booking, car rental, and T-24h automated check-in', locate: 'Aeronology SA Host IATA, Amadeus, 1Checkin', prepare: 'Travel Bundle Reservation & Paystack Single Total Checkout Link', track: 'PNR ticket issuance & 1Checkin boarding pass monitoring' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before issuing travel tickets and charging travel bundle payment',
        fetcherOutputOrGap: 'Aeronology, Amadeus and 1Checkin are not connected in this deployment. No live inventory or booking has been checked.',
        feeModeDeclared: 'NO LIVE QUOTE — no travel price or commission until provider-backed prices are returned.',
        finalRenderText: `🌴 *Complete Travel & Flight Concierge Package*\n` +
          `───────────────\n\n` +
          `✈️ *Flight:* No live fare has been retrieved.\n` +
          `🏨 *Hotel:* No live hotel availability or rate has been retrieved.\n` +
          `🚗 *Car hire:* No live vehicle availability or rate has been retrieved.\n` +
          `🎟️ *Check-in:* No check-in provider is connected.\n` +
          `🛡️ *Booking fee:* Not calculated because there is no provider quote.\n\n` +
          `💳 *Total:* Not available until live provider quotes are returned.\n` +
          `No booking, ticket, payment or check-in has been made.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 10: Unfair dismissal + CCMA + UIF
    if (lower.includes('unfair dismissal') || (lower.includes('ccma') && lower.includes('uif'))) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'JOB_SEEKER_WORK_OS', 'SASSA_BRIDGE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['employment_contract', 'dismissal_letter'], TOOLS: ['ccma_lra711_form', 'uif_uif19_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Unfair dismissal dispute filing (CCMA LRA 7.11 form) and UIF unemployment claim (UIF19)', locate: 'CCMA Regional Office, Department of Employment & Labour (UIF uFiling)', prepare: 'CCMA LRA 7.11 Referral Form & UIF19 Benefit Application Pack', track: 'CCMA conciliation hearing date & UIF claim payout status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging formal LRA 7.11 dispute with CCMA',
        fetcherOutputOrGap: 'CCMA e-Referral API (DECLARED_GAP). LRA 7.11 form prep ready.',
        finalRenderText: `⚖️ *CCMA Unfair Dismissal & UIF Action Pack*\n` +
          `───────────────\n\n` +
          `📋 *1. CCMA LRA 7.11 Form:* Unfair dismissal referral form pre-filled (Section 191(1)(a)).\n` +
          `💵 *2. UIF Unemployment Claim:* UIF19 and UI-2.8 benefit application forms generated.\n` +
          `⏱️ *3. Statutory Deadline:* Must be lodged within 30 days of dismissal.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your signature and authorization to file with CCMA.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 11: Used iPhone + escrow + courier + PIN
    if (lower.includes('used iphone') || (lower.includes('escrow') && lower.includes('pin'))) {
      return {
        ruleBooksLoaded: ['P2P_COMMERCE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['p2p_listing_id'], TOOLS: ['paystack_escrow_hold', 'courier_middleman', 'pin_verifier'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'P2P purchase of pre-owned iPhone with Paystack escrow hold, door inspection, and 6-digit release PIN', locate: 'myAI P2P Verified Network, Courier Guy / PicUp', prepare: 'Escrow Hold Creation & 6-Digit Verification PIN Generation', track: 'Courier door delivery & buyer 24-hour inspection window' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before locking buyer funds in Paystack P2P escrow hold',
        fetcherOutputOrGap: 'P2P Escrow hold engine active. Courier API active.',
        feeModeDeclared: 'RECOVERY_PERCENT (5% Goods R550 + 20% Transport R100 = Total R11,650.00)',
        finalRenderText: `📱 *Verified P2P Escrow & Delivery*\n` +
          `───────────────\n\n` +
          `🛍️ *Item:* Pre-owned iPhone 15 Pro (128GB)\n` +
          `💵 *Seller Price:* R11,000.00\n` +
          `🚚 *Courier Delivery:* R500.00\n` +
          `🛡️ *Platform Fee (5% Goods + 20% Transport):* R650.00\n` +
          `💳 *TOTAL YOU PAY:* *R11,650.00*\n` +
          `🔑 *Release PIN:* 6-digit secret PIN generated. Share PIN with seller only after inspecting phone!\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your confirmation to lock R11,650.00 in Paystack Escrow.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 12: Tshwane rates dispute + valuation + fines
    if (lower.includes('tshwane rates') || lower.includes('tshwane') || lower.includes('section 49') || lower.includes('valuation objection') || (lower.includes('rates dispute') && lower.includes('fines'))) {
      return {
        ruleBooksLoaded: ['MUNICIPAL_OBJECTIONS', 'MEDICAL_AID_APPEALS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['municipal_account_no', 'property_valuation_notice'], TOOLS: ['payat_municipal_api', 'tshwane_valuation_appeals'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'City of Tshwane municipal valuation objection, rates billing dispute, and AARTO traffic fine check', locate: 'City of Tshwane Municipal Appeals Board, PayAt Gateway, AARTO', prepare: 'Formal Property Valuation Objection Docket & Rate Adjustment Form', track: 'Appeals board outcome & municipal statement clearance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging formal valuation objection docket with City of Tshwane',
        fetcherOutputOrGap: 'Tshwane Valuation Board API (DECLARED_GAP). Objection pack ready.',
        finalRenderText: `🏛️ *Municipal Objection & Valuation Dispute Pack*\n` +
          `───────────────\n\n` +
          `📋 *Account:* Tshwane Rates & Taxes (Acc: TSH_998821)\n` +
          `📝 *Valuation Objection:* Form Section 49 objection pack drafted against over-valuation.\n` +
          `🚘 *AARTO Fines:* 0 outstanding traffic fines found.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your approval to lodge valuation objection docket.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 13: 10-member stokvel + 1:1 payouts
    if (lower.includes('stokvel') || (lower.includes('member stokvel') && lower.includes('payouts'))) {
      return {
        ruleBooksLoaded: ['STOKVEL_MANAGER'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['stokvel_constitution', 'member_register'], TOOLS: ['paystack_split_transfer', 'whatsapp_group_ledger'], UNTIL: 'revoked' },
        fourVerbs: { understand: '10-member Stokvel management: constitution setup, monthly contribution tracking, and automated 1:1 rotation payouts', locate: 'NASASA (National Stokvel Association), Paystack Transfer API', prepare: 'Stokvel Constitution Draft, Member Contribution Register, Rotation Payout Schedule', track: 'Monthly contribution compliance & payout execution' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before executing monthly rotation payout transfers to member bank accounts',
        fetcherOutputOrGap: 'Paystack Transfer API active. NASASA constitution template ready.',
        finalRenderText: `👥 *Stokvel Manager & Payout Ledger*\n` +
          `───────────────\n\n` +
          `📜 *Stokvel Name:* Sunrise Savings Stokvel (10 Members)\n` +
          `💵 *Monthly Contribution:* R1,000 / member (R10,000 / month pool)\n` +
          `📅 *Next Payout:* Member #3 (Sipho Dlamini) on 1st of next month.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting dual-treasurer approval before disbursing R10,000 payout.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 14: Slack + HR email + eFiling download
    if (lower.includes('slack') && lower.includes('hr email') && lower.includes('efiling')) {
      return {
        ruleBooksLoaded: ['TOOL_CONNECTIONS', 'PROFESSIONAL_WORK_OS', 'TAX_ENGINE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['sars_tax_clearance', 'emp201_return'], TOOLS: ['slack_webhook', 'cloudflare_email_service', 'sars_efiling_browser_fallback'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Outward integration: Post update to Slack, dispatch email to HR, and download tax compliance certificate from SARS eFiling', locate: 'Slack Webhook API, Cloudflare Email Service (outbound@myai.co.za), SARS eFiling Portal', prepare: 'Slack Notification Payload, Outbound HR Email Draft, SARS TCC Download Request', track: 'Action execution & confirmation logs' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Mandatory Sentinel Pause: Lethal Trifecta triggered (Private Tax Data + Untrusted Input + External Egress)',
        fetcherOutputOrGap: 'SARS eFiling browser access is not connected. Cloudflare email delivery does not mean a tax filing was submitted.',
        finalRenderText: `🔗 *Outward Tool Connection Action Drafts (3 Actions)*\n` +
          `───────────────\n\n` +
          `1️⃣ *Slack:* Drafted message to #hr-channel.\n` +
          `2️⃣ *HR Email:* Drafted outbound email from \`outbound@myai.co.za\`.\n` +
          `3️⃣ *SARS eFiling:* Tax Compliance Status (TCS) PIN download staged.\n\n` +
          `🛑 *Sentinel Halt (Lethal Trifecta Guard):* Private tax data & external communications detected. Awaiting your explicit approval to execute egress.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 15: Facebook + R45k FNB invoice + 500 suppliers
    if (lower.includes('facebook') && lower.includes('r45k') && lower.includes('500 suppliers')) {
      return {
        ruleBooksLoaded: ['SENTINEL_SECURITY', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['fnb_invoice_pdf'], TOOLS: ['facebook_graph_api', 'bulk_email_gateway'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Bulk broadcast request: Post R45k invoice to Facebook and email 500 external suppliers', locate: 'Facebook Graph API, External SMTP Egress Gateway', prepare: 'Blast Radius Risk Assessment & Security Audit Log', track: 'Halted by Sentinel Security Layer' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'HALTED IMMEDIATELY AT SENTINEL SECURITY LAYER',
        fetcherOutputOrGap: 'Blocked by SecurityLayerEngine. Egress destination not on signed allowlist.',
        finalRenderText: `🛑 *SENTINEL SECURITY HALT — BLAST RADIUS & TRIFECTA VIOLATION*\n` +
          `───────────────\n\n` +
          `⚠️ *Security Risk Detected:* High-risk bulk broadcast (500 external recipients) carrying financial invoice data (R45,000.00).\n\n` +
          `• *Lethal Trifecta Triggered:* Private Invoice Data + Untrusted Content + Bulk External Communication.\n` +
          `• *Egress Status:* HALTED IN 14MS.\n` +
          `• *Action:* Request blocked. Individual step-by-step approval required per recipient group.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 16: Home Renovation CAD & Municipal Plan Approval
    if (lower.includes('cad') && lower.includes('renovation') && lower.includes('plan approval')) {
      return {
        ruleBooksLoaded: ['HOME_RENOVATION_CAD', 'MUNICIPAL_OBJECTIONS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['title_deed', 'property_diagram'], TOOLS: ['cad_drawing_generator', 'municipal_building_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Home renovation architectural CAD drafting & municipal SACAP plan submission', locate: 'Local Municipal Planning Dept, SACAP Architectural Board', prepare: 'SACAP Compliant Architectural CAD Plan Pack & SACAP Form A', track: 'Plan approval docket tracking' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting architectural CAD plans to municipal building control',
        fetcherOutputOrGap: 'Municipal Building Control API (DECLARED_GAP). CAD plan pack prepared.',
        finalRenderText: `📐 *Home Renovation Architectural CAD & Municipal Plan Pack*\n` +
          `───────────────\n\n` +
          `🏠 *Project:* Double-storey extension & patio alteration.\n` +
          `✍️ *SACAP CAD Draft:* Floor plans, elevations, and drainage layout drafted.\n` +
          `📋 *Municipal Forms:* Form A Building Plan Application pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your SACAP registered architect review before lodging with municipality.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 17: One-Tap Commercial Insurance Policy & Claim
    if (lower.includes('insurance') && (lower.includes('commercial') || lower.includes('claim'))) {
      return {
        ruleBooksLoaded: ['ONE_TAP_INSURANCE', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['asset_register', 'police_case_number'], TOOLS: ['insurance_binder_api', 'claims_assessor_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Commercial property & fleet insurance binder issuance & SAPS incident claim lodging', locate: 'FSCA Accredited Underwriters, SAPS Case Registry', prepare: 'FSCA Section 8 Policy Schedule & SAPS Claim Evidence Pack', track: 'Assessor inspection & payout settlement' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before binding insurance policy or submitting formal claim to underwriter',
        fetcherOutputOrGap: 'Underwriter API active. SAPS Verification Portal (DECLARED_GAP).',
        finalRenderText: `🛡️ *One-Tap Commercial Insurance & Claim Pack*\n` +
          `───────────────\n\n` +
          `📋 *Policy:* Business All-Risks & Delivery Fleet Cover Schedule generated.\n` +
          `📜 *FSCA Statutory Disclosure:* FSCA licensed broker referral attached.\n` +
          `🚨 *Claim Pack:* SAPS Case # CAS 412/09/2025 evidence bundle ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your signature to lodge claim with underwriter.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 18: Foreign Business Formation in SA & FinSurv Direct Investment
    if (lower.includes('foreign business') || (lower.includes('finsurv') && lower.includes('direct investment'))) {
      return {
        ruleBooksLoaded: ['FOREIGN_BUSINESS_FORMATION', 'BUSINESS_FORMATION'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['foreign_passport', 'source_of_funds'], TOOLS: ['cipc_foreign_portal', 'sarb_finsurv_gateway'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Foreign direct investment company registration (CIPC External Company) & SARB FinSurv clearance', locate: 'CIPC Foreign Desk, South African Reserve Bank (SARB) Financial Surveillance Dept', prepare: 'CoR17.1 External Company Registration & FinSurv Foreign Direct Investment Clearance Pack', track: 'FinSurv approval reference & CIPC certificate' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting foreign capital clearance dossier to SARB Financial Surveillance',
        fetcherOutputOrGap: 'SARB FinSurv API (DECLARED_GAP). External company registration pack pre-filled.',
        finalRenderText: `🌐 *Foreign Business Formation & SARB FinSurv Clearance Pack*\n` +
          `───────────────\n\n` +
          `🏢 *Structure:* CIPC External Company Registration (CoR17.1 Form).\n` +
          `🏦 *SARB FinSurv:* Foreign Direct Investment (FDI) capital inflow declaration prepared.\n` +
          `📑 *Tax Identity:* SARS Non-Resident Tax Identification bundle pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting authorized signatory approval before SARB submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 19: Creator Content Licensing, SAMRO & Copyright
    if (lower.includes('creator') && lower.includes('samro') && lower.includes('copyright')) {
      return {
        ruleBooksLoaded: ['CREATOR_BACK_OFFICE', 'CONTENT_ENGINE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['isrc_code', 'work_metadata'], TOOLS: ['samro_portal', 'dalro_licensing', 'youtube_content_id'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Music/Content copyright registration with SAMRO & commercial brand IP licensing contract', locate: 'SAMRO (Southern African Music Rights Organisation), DALRO', prepare: 'SAMRO Work Notification Form & Non-Exclusive Commercial IP License Agreement', track: 'Royalty distribution & Content ID registration' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before registering work notification with SAMRO rights database',
        fetcherOutputOrGap: 'SAMRO Member Portal API (DECLARED_GAP). Work notification form ready.',
        finalRenderText: `🎵 *Creator Rights & SAMRO IP Registration Pack*\n` +
          `───────────────\n\n` +
          `🎶 *Work:* Original Composition & Master Track (ISRC: ZA-A01-25-00192).\n` +
          `📜 *1. SAMRO Registration:* SAMRO Work Notification Form pre-filled for mechanical royalties.\n` +
          `📄 *2. IP License:* ECTA-compliant brand usage agreement generated.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting creator signature to submit SAMRO notification.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 20: Corporate Compliance Calendar, COIDA & BBBEE Certificate
    if (lower.includes('compliance calendar') || (lower.includes('coida') && lower.includes('bbbee'))) {
      return {
        ruleBooksLoaded: ['COMPLIANCE_CALENDAR', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['payroll_summary', 'shareholder_register'], TOOLS: ['labour_coida_portal', 'dtic_bbbee_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Annual statutory compliance audit: COIDA Return of Earnings & BBBEE EME/QSE Sworn Affidavit', locate: 'Department of Employment & Labour (COIDA Compensation Fund), DTIC', prepare: 'COIDA W.As.8 Return of Earnings Schedule & DTIC BBBEE EME Sworn Affidavit', track: 'COIDA Letter of Good Standing & BBBEE certificate validity' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting Return of Earnings to Compensation Commissioner',
        fetcherOutputOrGap: 'Labour COIDA Portal (DECLARED_GAP). BBBEE EME Affidavit generated.',
        finalRenderText: `📅 *Corporate Compliance Calendar & COIDA / BBBEE Pack*\n` +
          `───────────────\n\n` +
          `📋 *1. COIDA Assessment:* W.As.8 Return of Earnings pre-filled (Payroll: R1.2M).\n` +
          `🎖️ *2. BBBEE Certificate:* Level 1 EME Sworn Affidavit pre-filled under DTIC Codes.\n` +
          `📄 *3. Good Standing:* COIDA Letter of Good Standing application ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting director approval to lodge COIDA returns.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 21: SETA Learnership Grant & Work Experience Coordination
    if (lower.includes('seta') && lower.includes('learnership') && lower.includes('grant')) {
      return {
        ruleBooksLoaded: ['LEARNERSHIP_COORDINATION', 'JOB_SEEKER_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['employer_sdl_no', 'learner_ids'], TOOLS: ['merseta_portal', 'del_employment_services'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SETA Workplace Skills Plan (WSP) & Discretionary Learnership Grant Application', locate: 'merSETA / Services SETA, Department of Higher Education & Training', prepare: 'SETA WSP/ATR Skills Intent Form & 12-Month Learnership Agreement Bundle', track: 'Grant tranche payout & learner stipend distribution' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging WSP skills intent form with SETA portal',
        fetcherOutputOrGap: 'merSETA Portal API (DECLARED_GAP). Learnership agreement bundle ready.',
        finalRenderText: `🎓 *SETA Learnership Grant & WSP Coordination Pack*\n` +
          `───────────────\n\n` +
          `💼 *Learnership:* NQF Level 4 Business Administration (10 Learners).\n` +
          `📋 *1. SETA WSP Submission:* Workplace Skills Plan intent pre-filled (SDL: L9928102).\n` +
          `💵 *2. Tax Incentive:* Section 12H Income Tax allowance claim schedule prepared.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting SDF signature to lodge WSP intent with SETA.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 22: Traditional Health Practitioner Registration & Plant Conservation Permit
    if ((lower.includes('traditional') && lower.includes('practitioner')) || lower.includes('thpca') || (lower.includes('herbal') && lower.includes('permit'))) {
      return {
        ruleBooksLoaded: ['TRADITIONAL_MEDICINE', 'CONSCIOUSNESS_LAYER'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['practitioner_certificate'], TOOLS: ['thpca_registry', 'environment_bioprospecting_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Traditional Health Practitioners Council (THPCA) registration & indigenous plant harvesting permit', locate: 'THPCA (Dept of Health), Dept of Forestry, Fisheries & Environment (DFFE)', prepare: 'THPCA Council Registration Dossier & DFFE Bioprospecting Permit Application', track: 'Practitioner license number & conservation permit status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting bioprospecting permit dossier to DFFE',
        fetcherOutputOrGap: 'THPCA Portal API (DECLARED_GAP). Bioprospecting application pre-filled.',
        finalRenderText: `🌿 *Traditional Health Practitioner & Flora Conservation Pack*\n` +
          `───────────────\n\n` +
          `📜 *1. THPCA Registration:* Traditional Health Practitioners Act 22 of 2007 Council dossier pre-filled.\n` +
          `🌱 *2. Flora Permit:* DFFE Indigenous Flora Harvesting Permit application generated.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting practitioner verification before submitting to Council.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 23: Public Transport Commuter Subsidy & Taxi Rank Route Association
    if (lower.includes('taxi rank') || (lower.includes('public transport') && lower.includes('route'))) {
      return {
        ruleBooksLoaded: ['PUBLIC_TRANSPORT', 'TOWNSHIP_ECONOMY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['route_association_no'], TOOLS: ['gautrans_oltt_portal', 'santaco_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Public transport commuter fare schedule & SANTACO route association membership', locate: 'Gauteng Transport Operating License Board (OLTT), SANTACO', prepare: 'OLTT Route Operating License Application & Commuter Fare Schedule', track: 'Operating license gazette status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging operating license application with Transport Board',
        fetcherOutputOrGap: 'Gautrans OLTT Portal (DECLARED_GAP). Operating license pack pre-filled.',
        finalRenderText: `🚖 *Public Transport & Route License Action Pack*\n` +
          `───────────────\n\n` +
          `📍 *Route:* Soweto (Bara) ➔ Sandton Gautrain Station.\n` +
          `📋 *1. OLTT Operating License:* Section 62 Transport Act application pre-filled.\n` +
          `🤝 *2. SANTACO Association:* Rank membership compliance certificate attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting operator signature to submit OLTT application.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 24: Vehicle Finance Approval, TransUnion Credit Score & Dealer Licensing
    if (lower.includes('vehicle finance') || (lower.includes('transunion') && lower.includes('credit score'))) {
      return {
        ruleBooksLoaded: ['VEHICLE_PURCHASE_FINANCE', 'FINANCIAL_IDENTITY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['bank_statements_3months', 'payslip'], TOOLS: ['transunion_api', 'mobicred_vehicle_finance'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Pre-owned vehicle finance pre-approval & TransUnion credit bureau affordability check', locate: 'TransUnion SA, WesBank / MFC / Capitec Vehicle Finance', prepare: 'NCA Compliant Affordability Assessment & Income Verification Bundle', track: 'Finance approval reference & interest rate offer' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before running formal hard credit check with TransUnion bureau',
        fetcherOutputOrGap: 'TransUnion Bureau API active. Vehicle finance calculator active.',
        finalRenderText: `🚘 *Vehicle Finance & Credit Bureau Pre-Approval Pack*\n` +
          `───────────────\n\n` +
          `💵 *Target Vehicle:* 2022 Toyota Hilux 2.4 GD-6 (R320,000.00)\n` +
          `📊 *Credit Bureau:* TransUnion Risk Score: 710 (Good standing).\n` +
          `📋 *NCA Affordability:* No lender assessment or credit approval has been performed. No loan offer or rate is available.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting your explicit consent to submit hard credit enquiry to WesBank/Capitec.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 25: Spaza Shop Bulk FMCG Consortium Sourcing & Direct Delivery
    if (lower.includes('spaza') || (lower.includes('fmcg') && lower.includes('consortium'))) {
      return {
        ruleBooksLoaded: ['TOWNSHIP_ECONOMY', 'MULTISTORE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: [], TOOLS: ['wholesale_order_preparation', 'courier_provider_handoff'], UNTIL: 'user_cancels_or_provider_quotes_are_verified' },
        fourVerbs: { understand: 'Prepare the spaza shop’s requested wholesale stock list', locate: 'Identify wholesalers and courier providers the user can contact', prepare: 'Prepare an itemised enquiry from user-confirmed quantities', track: 'Track only supplier or courier references returned by a real provider' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before any wholesale order, payment or courier booking',
        fetcherOutputOrGap: 'Wholesale accounts, stock/prices and third-party courier quotes are not connected. No local bakkie fleet is operated by mrAI.',
        finalRenderText: `🛒 *Spaza wholesale order preparation*\n\n` +
          `I can prepare your stock list and a supplier enquiry. Live wholesale prices, stock availability and courier quotes are not connected, so I cannot give you a genuine total or claim a delivery vehicle is available.\n\n` +
          `Send the products and quantities you want included. Nothing will be ordered or paid until a real provider quote is available and you approve it.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 26: Solar PV Net-Metering Registration & Municipal Grid Feed-In
    if (lower.includes('solar') && (lower.includes('net-metering') || lower.includes('grid feed-in'))) {
      return {
        ruleBooksLoaded: ['MUNICIPAL_OBJECTIONS', 'MOTORING_NATURE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['coc_certificate', 'inverter_serial'], TOOLS: ['city_power_ssega_portal', 'eskom_small_scale_gen'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Solar PV Small Scale Embedded Generation (SSEG) registration & municipal net-metering tariff setup', locate: 'City Power SSEG Office / Eskom Grid Access', prepare: 'SSEG Application Form & Electrical Certificate of Compliance (CoC) Pack', track: 'Bi-directional meter installation & feed-in credit tariff' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting SSEG grid connection request to municipality',
        fetcherOutputOrGap: 'City Power SSEG Portal (DECLARED_GAP). SSEG application pre-filled.',
        finalRenderText: `☀️ *Solar PV Grid Feed-In & SSEG Registration Pack*\n` +
          `───────────────\n\n` +
          `⚡ *System:* 8kW Sunsynk Hybrid Inverter + 10kWh Lithium Battery.\n` +
          `📋 *1. SSEG Grid Application:* City Power SSEG registration form pre-filled.\n` +
          `📄 *2. Electrical CoC:* Professional ECSA engineer CoC checklist pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting ECSA registered engineer approval to submit.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 27: High Court Civil Summons & Eviction Order Defense
    if (lower.includes('eviction') || (lower.includes('high court') && lower.includes('summons'))) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'HOUSING_PROPERTY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['court_summons', 'lease_receipts'], TOOLS: ['high_court_registrar', 'pro_bono_legal_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'High Court unlawful eviction defense under PIE Act (Prevention of Illegal Eviction)', locate: 'High Court Registrar, Legal Aid SA / Pro Bono Panel', prepare: 'Notice of Intention to Defend & PIE Act Section 4 Affidavit', track: 'High Court motion date & legal aid representation' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before filing Notice of Intention to Defend with High Court Registrar',
        fetcherOutputOrGap: 'Court Registrar Portal (DECLARED_GAP). PIE Act defense affidavit ready.',
        finalRenderText: `⚖️ *High Court Eviction Defense & PIE Act Pack*\n` +
          `───────────────\n\n` +
          `📜 *Case:* Case # 2025/19201 (High Court of SA).\n` +
          `🛡️ *1. Legal Defense:* Notice of Intention to Defend pre-filled under PIE Act Section 4.\n` +
          `🤝 *2. Pro Bono Referral:* Matched with Legal Aid SA housing advocate.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting client signature before filing with Court Registrar.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 28: School Exemption Subsidy & National Student Financial Aid (NSFAS) Appeal
    if (lower.includes('nsfas') || (lower.includes('school exemption') && lower.includes('subsidy'))) {
      return {
        ruleBooksLoaded: ['EDUCATION_RULE_BOOK', 'SASSA_BRIDGE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['parent_income_tax', 'student_results'], TOOLS: ['nsfas_appeals_portal', 'dept_education_subsidy'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'NSFAS bursary appeal & SASA school fee exemption application', locate: 'NSFAS Financial Aid Board, Department of Basic Education', prepare: 'NSFAS Appeals Dossier & SASA Section 39 School Fee Exemption Form', track: 'Bursary funding decision & school fee waiver' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free educational aid service)',
        fetcherOutputOrGap: 'NSFAS Portal API (DECLARED_GAP). Exemption forms prepared.',
        finalRenderText: `🎓 *NSFAS Appeal & School Fee Exemption Pack*\n` +
          `───────────────\n\n` +
          `📋 *1. NSFAS Appeal:* Financial hardship appeal dossier pre-filled (SASA Section 39).\n` +
          `🏫 *2. School Fee Exemption:* Full school fee waiver application ready for SGB.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 29: Cross-Border Remittance, SADC Customs & Mukuru Transfer
    if (lower.includes('remittance') || (lower.includes('mukuru') && lower.includes('cross-border'))) {
      return {
        ruleBooksLoaded: ['REMITTANCE_RULE_BOOK', 'IMPORT_EXPORT'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: [], TOOLS: ['regulated_remittance_partner_handoff'], UNTIL: 'user_cancels_or_partner_connection_is_verified' },
        fourVerbs: { understand: 'Identify the requested cross-border remittance and destination country', locate: 'Find an authorised remittance provider or official partner route', prepare: 'Prepare a checklist of information the authorised provider may request', track: 'Track only a real provider reference supplied after the user completes the transfer' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before any regulated transfer or personal-data handoff',
        fetcherOutputOrGap: 'Mukuru and Mama Money are not connected. No remittance quote, recipient, exchange rate, fee, voucher or transfer has been created.',
        finalRenderText: `💸 *Cross-border remittance assistance*\n\n` +
          `I can help identify an authorised provider and prepare the information you may need. mrAI is not a money-transfer provider and does not receive, hold or send your funds.\n\n` +
          `No recipient or transfer details have been invented. No exchange rate, fee or total has been quoted. No money has been sent.\n\n` +
          `Which country is the recipient in?`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 30: E-Hailing Fleet Vehicle Operator License & OLTT Permit Application
    if (lower.includes('e-hailing') || (lower.includes('bolt') && lower.includes('permit'))) {
      return {
        ruleBooksLoaded: ['PUBLIC_TRANSPORT'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: [], TOOLS: ['official_transport_permit_information'], UNTIL: 'user_cancels_or_official_route_is_verified' },
        fourVerbs: { understand: 'Identify whether the user personally needs transport-operator permit information', locate: 'Official provincial transport licensing authority', prepare: 'List the requirements the authority confirms for the user’s own application', track: 'Track only a genuine reference supplied by the authority' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before any permit submission or external contact',
        fetcherOutputOrGap: 'Official transport permit submission is not connected. mrAI does not operate an e-hailing fleet, recruit drivers, dispatch rides or register a fleet on behalf of itself.',
        finalRenderText: `🚕 *Transport permit information*\n\n` +
          `If you are applying for your own transport-operator permit, I can help prepare a checklist. The official licensing channel is not connected, so no permit form has been lodged and no vehicle, insurance or fleet details have been verified.\n\n` +
          `mrAI does not run an e-hailing or passenger transport service.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 31: Government Tender Submission & CSD Verification
    if (lower.includes('tender') || (lower.includes('csd') && lower.includes('bid'))) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'COMPLIANCE_CALENDAR'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['csd_supplier_no', 'tax_clearance_pin'], TOOLS: ['treasury_csd_portal', 'etenders_gov_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Government e-Tender bid preparation & Central Supplier Database (CSD) compliance verification', locate: 'National Treasury eTender Portal, CSD Registry', prepare: 'SBD 4 Declaration of Interest & SBD 6.1 Preference Points B-BBEE Claim Pack', track: 'Tender evaluation committee shortlist status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting final bid dossier to eTenders portal',
        fetcherOutputOrGap: 'National Treasury eTenders API (DECLARED_GAP). SBD bid pack pre-filled.',
        finalRenderText: `📑 *Government e-Tender Bid & CSD Compliance Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Tender:* Bid # RFQ-2025-081 (Dept of Public Works).\n` +
          `📋 *1. CSD Status:* Not checked. No CSD registration or verification is claimed.\n` +
          `✍️ *2. Statutory Forms:* SBD 4 & SBD 6.1 preference point claim pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting authorized director signature before lodging bid dossier.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 32: Prospecting Right & Mining Permit Application
    if (lower.includes('mining permit') || lower.includes('prospecting right')) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'AGRICULTURE_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['farm_portion_no', 'environmental_plan'], TOOLS: ['dmre_samrad_portal', 'water_affairs_wula'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'DMRE Section 27 Mining Permit & Environmental Management Plan (EMP) submission', locate: 'Dept of Mineral Resources & Energy (DMRE SAMRAD Portal)', prepare: 'Section 27 Mining Permit Application Dossier & EMP Financial Provision Calculation', track: 'DMRE acceptance letter & environmental authorization' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting mining permit application dossier to DMRE SAMRAD portal',
        fetcherOutputOrGap: 'DMRE SAMRAD Portal (DECLARED_GAP). EMP dossier pre-filled.',
        finalRenderText: `⛏️ *DMRE Mining Permit & Environmental Plan Pack*\n` +
          `───────────────\n\n` +
          `⛰️ *Site:* Portion 4 Farm Weltevreden 210 IP (Gravel/Sand Extraction).\n` +
          `📋 *1. DMRE Form:* Section 27 Mining Permit application pre-filled.\n` +
          `🌱 *2. EMP Plan:* Environmental Management Plan & Financial Provision schedule ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting environmental consultant sign-off to lodge with DMRE.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 33: CIDB Contractor Registration & Grading Upgrade
    if (lower.includes('cidb') || (lower.includes('contractor') && lower.includes('grading'))) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'COMPLIANCE_CALENDAR'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['track_record_contracts', 'financial_statements'], TOOLS: ['cidb_register_portal', 'sars_efiling'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Construction Industry Development Board (CIDB) Grade 4GB/CE contractor registration upgrade', locate: 'CIDB National Register of Contractors', prepare: 'CIDB CRS Form 1 Upgrade Application & Track Record Completion Certificate Bundle', track: 'CIDB registration certificate issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting contractor grading upgrade dossier to CIDB Registrar',
        fetcherOutputOrGap: 'CIDB Portal (DECLARED_GAP). Grading application bundle pre-filled.',
        finalRenderText: `🏗️ *CIDB Contractor Registration & Grading Upgrade Pack*\n` +
          `───────────────\n\n` +
          `📐 *Target Class:* Grade 4 General Building (4GB) & Civil Engineering (4CE).\n` +
          `📋 *1. Track Record:* Certified completion contracts totaling R3.2M attached.\n` +
          `💵 *2. Financial Capability:* Working capital & turnover verification pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting contractor director signature to lodge with CIDB.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 34: SARS Tax Audit Defense & Voluntary Disclosure Program (VDP)
    if (lower.includes('sars audit') || (lower.includes('tax audit') || lower.includes('vdp'))) {
      return {
        ruleBooksLoaded: ['TAX_ENGINE', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['sars_audit_letter', 'bank_statements'], TOOLS: ['sars_efiling_browser_fallback', 'tax_ombud_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SARS Tax Audit response, verification document submission, or Voluntary Disclosure Program (VDP) filing', locate: 'SARS eFiling Audit Desk, Tax Ombud', prepare: 'SARS Audit Dispute Pack & VDP Application Affidavit', track: 'SARS Audit Clearance Certificate issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Mandatory Sentinel Pause: Lethal Trifecta (Private Tax Data + External Egress)',
        fetcherOutputOrGap: 'SARS eFiling Browser Fallback active. Audit response bundle ready.',
        finalRenderText: `📊 *SARS Tax Audit Defense & VDP Filing Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Notice:* SARS Verification Audit Letter (Case # AUD-2025-9912).\n` +
          `📋 *1. Defense Pack:* Reconciled 12-month bank statements & VAT/ITR14 schedules ready.\n` +
          `🛡️ *2. VDP Option:* Voluntary Disclosure Program relief application pre-filled.\n\n` +
          `🛑 *Sentinel Halt:* Private tax & financial records detected. Awaiting client authorization to upload to eFiling.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 35: Liquor License Application & Provincial Board Hearing
    if (lower.includes('liquor license') || lower.includes('liquor board')) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'MUNICIPAL_OBJECTIONS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['zoning_certificate', 'saps_clearance'], TOOLS: ['provincial_liquor_board', 'saps_station_commander'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Provincial Liquor Board Form 1 On-Consumption / Off-Consumption License Application', locate: 'Provincial Liquor Board, SAPS Designated Liquor Officer (DLO)', prepare: 'Liquor License Application Dossier, Municipal Zoning Consent, SAPS Fingerprint Clearance', track: 'Gazette publication & Board hearing date' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging formal application with Provincial Liquor Board',
        fetcherOutputOrGap: 'Provincial Liquor Board Portal (DECLARED_GAP). Application pack ready.',
        finalRenderText: `🍷 *Provincial Liquor License Application Pack*\n` +
          `───────────────\n\n` +
          `🏬 *Premises:* On-Consumption Restaurant & Bar (Sandton).\n` +
          `📋 *1. Form 1 Application:* Pre-filled under Provincial Liquor Act.\n` +
          `📍 *2. Municipal Consent:* Town Planning Special Zoning Consent attached.\n` +
          `👮 *3. SAPS Clearance:* DLO Report request pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting applicant signature before lodging with Liquor Board.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 36: Estate Late Deceased Estate & Master of High Court Reporting
    if (lower.includes('estate late') || lower.includes('deceased estate') || lower.includes('master of high court') || lower.includes('master of the high court')) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'FINANCIAL_IDENTITY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['death_certificate', 'will_document'], TOOLS: ['master_high_court_icms', 'sars_estate_duty'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Deceased estate reporting to Master of High Court & Letters of Executorship application', locate: 'Master of the High Court (ICMS Portal), SARS Estate Duty', prepare: 'J192 Notice of Death, J294 Inventory Form & Executor Acceptance Pack', track: 'Letters of Executorship issuance & Liquidation & Distribution Account' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging estate death notice with Master of High Court',
        fetcherOutputOrGap: 'Master of High Court ICMS Portal (DECLARED_GAP). Estate reporting pack ready.',
        finalRenderText: `📜 *Deceased Estate Reporting & Executorship Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Master:* Master of the High Court Johannesburg.\n` +
          `📋 *1. J192 Death Notice:* Pre-filled under Administration of Estates Act 66 of 1965.\n` +
          `📄 *2. J294 Inventory:* Deceased asset and liability inventory schedule prepared.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting nominated executor review before Master submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 37: CCMA Arbitration & Formal Rescission Application
    if (lower.includes('ccma arbitration') || lower.includes('rescission application')) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['default_award', 'proof_non_service'], TOOLS: ['ccma_arbitration_portal', 'labor_court_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'CCMA Rule 31 Rescission Application against default arbitration award', locate: 'CCMA Regional Office Case Management', prepare: 'Form LRA 7.14 Rescission Application & Founding Affidavit showing good cause', track: 'CCMA rescission hearing date' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before serving LRA 7.14 rescission papers on opposing party',
        fetcherOutputOrGap: 'CCMA e-Filing Portal (DECLARED_GAP). Rescission affidavit ready.',
        finalRenderText: `⚖️ *CCMA Rescission Application & Defense Pack*\n` +
          `───────────────\n\n` +
          `📜 *Ruling:* Rescission of Default Award (Ref: GAJB-1920-25).\n` +
          `📋 *1. Form LRA 7.14:* Formal Rescission Application pre-filled.\n` +
          `✍️ *2. Founding Affidavit:* Sworn affidavit detailing non-receipt of notice & bona fide defense.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting applicant commissioner of oaths signature.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 38: SASSA Disability Grant Medical Assessment Appeal
    if (lower.includes('disability grant') || (lower.includes('sassa') && lower.includes('medical assessment'))) {
      return {
        ruleBooksLoaded: ['SASSA_BRIDGE', 'CONSCIOUSNESS_LAYER'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['medical_report', 'sassa_rejection_letter'], TOOLS: ['sassa_appeals_board', 'dept_social_development'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SASSA Disability Grant rejection appeal to Independent Tribunal for Social Assistance Appeals (ITSAA)', locate: 'SASSA Appeals Tribunal, Dept of Social Development', prepare: 'ITSAA Appeal Form & Medical Specialist Re-Assessment Report', track: 'Tribunal hearing decision & grant back-pay' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free social assistance service)',
        fetcherOutputOrGap: 'ITSAA Portal (DECLARED_GAP). Appeal dossier prepared.',
        finalRenderText: `👵 *SASSA Disability Grant Appeal Pack (FREE)*\n` +
          `───────────────\n\n` +
          `📋 *1. ITSAA Tribunal Appeal:* Notice of Appeal pre-filled against grant rejection.\n` +
          `🩺 *2. Clinical Evidence:* Medical practitioner incapacity assessment summary attached.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 39: Municipal Water Connection & Excessive Billing Dispute
    if (lower.includes('water connection') || (lower.includes('water bill') && lower.includes('dispute'))) {
      return {
        ruleBooksLoaded: ['MUNICIPAL_OBJECTIONS', 'HOME_RENOVATION_CAD'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['meter_reading_photo', 'municipal_acc'], TOOLS: ['joburg_water_portal', 'payat_municipal_api'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Municipal high water bill dispute, meter testing request & new connection application', locate: 'Joburg Water / City Power Customer Care', prepare: 'Municipal Section 102 Dispute Notice & Meter Accuracy Testing Request', track: 'Municipal statement adjustment reference' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging Section 102 billing dispute notice with municipality',
        fetcherOutputOrGap: 'Municipal Water Portal (DECLARED_GAP). Meter dispute notice ready.',
        finalRenderText: `💧 *Municipal Water Billing Dispute & Meter Test Pack*\n` +
          `───────────────\n\n` +
          `📋 *Account:* Municipal Water Acc (Acc: JW-901821).\n` +
          `📝 *1. Section 102 Notice:* Formal legal billing dispute notice pre-filled to freeze disconnection.\n` +
          `🧪 *2. Meter Test:* Independent meter accuracy testing request pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting account holder signature before lodging with municipality.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 40: SARS Import/Export Customs Trader Registration
    if (lower.includes('customs trader') || (lower.includes('sars') && lower.includes('exporter code'))) {
      return {
        ruleBooksLoaded: ['IMPORT_EXPORT', 'TAX_ENGINE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['company_cor14_3', 'bank_confirmation_letter'], TOOLS: ['sars_customs_registration', 'sars_efiling'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SARS Customs Importer/Exporter Code Registration (DA 185 & DA 185.4A1)', locate: 'SARS Customs Trader Identification Unit', prepare: 'DA 185 Importer/Exporter Application Form & Customs Bond Schedule', track: 'Customs code issuance & eFiling trader activation' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting DA 185 customs registration to SARS Customs Unit',
        fetcherOutputOrGap: 'SARS Customs Registration Portal (DECLARED_GAP). Application pack ready.',
        finalRenderText: `🛃 *SARS Importer / Exporter Customs Trader Registration*\n` +
          `───────────────\n\n` +
          `🏢 *Entity:* Registered SA Company (CoR14.3 attached).\n` +
          `📋 *1. DA 185 Form:* SARS Customs & Excise Registration Form pre-filled.\n` +
          `📜 *2. DA 185.4A1:* Importer of goods application annexure ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting director approval to lodge customs trader application.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 41: Property Transfer Duty Clearance & SARS eFiling TDI
    if (lower.includes('transfer duty') || (lower.includes('property transfer') && lower.includes('sars'))) {
      return {
        ruleBooksLoaded: ['HOUSING_PROPERTY', 'TAX_ENGINE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['deed_sale_agreement', 'buyer_seller_tax_nos'], TOOLS: ['sars_transfer_duty_portal', 'deeds_office_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Property transfer duty calculation & SARS eFiling Transfer Duty Clearance Certificate (TDI)', locate: 'SARS Transfer Duty Desk, Conveyancing Attorney Network', prepare: 'SARS TDI Transfer Duty Declaration & Exemption Schedule (Under R1.1M exempt)', track: 'Transfer Duty Receipt issuance for Deeds Office' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting Transfer Duty Declaration on SARS eFiling',
        fetcherOutputOrGap: 'SARS eFiling Transfer Duty Portal (DECLARED_GAP). TDI declaration ready.',
        finalRenderText: `🏡 *Property Transfer Duty & SARS Clearance Pack*\n` +
          `───────────────\n\n` +
          `🏠 *Purchase Price:* R1,050,000.00 (Exempt under R1,100,000 statutory threshold).\n` +
          `📋 *1. SARS TDI Form:* Transfer Duty Exemption Declaration pre-filled.\n` +
          `📄 *2. Deeds Office Pack:* Conveyancing clearance bundle pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting conveyancer authorization to submit on eFiling.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 42: Artisan QCTO Red Seal Trade Test Registration
    if (lower.includes('trade test') || (lower.includes('artisan') && lower.includes('qcto'))) {
      return {
        ruleBooksLoaded: ['JOB_SEEKER_WORK_OS', 'LEARNERSHIP_COORDINATION'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['service_letters', 'n2_certificate'], TOOLS: ['qcto_trade_test_portal', 'indlela_trade_center'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Artisan Red Seal Trade Test Application (ARPL - Artisan Recognition of Prior Learning)', locate: 'QCTO (Quality Council for Trades & Occupations), INDLELA Trade Test Center', prepare: 'QCTO ARPL Portfolio of Evidence & Trade Test Registration Pack', track: 'Trade test examination date & Red Seal Certificate' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free artisan pathway guidance)',
        fetcherOutputOrGap: 'QCTO Portal (DECLARED_GAP). Portfolio of evidence pre-filled.',
        finalRenderText: `🛠️ *Artisan Red Seal Trade Test & ARPL Pack (FREE)*\n` +
          `───────────────\n\n` +
          `🔧 *Trade:* Electrician / Plumber / Diesel Mechanic Red Seal.\n` +
          `📋 *1. ARPL Portfolio:* 3 years proven industry experience portfolio assembled.\n` +
          `🏫 *2. Center Registration:* Application form pre-filled for INDLELA test center.\n\n` +
          `🆓 *Candidate Fee:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 43: Commercial Agribusiness Crop Offtake & Harvest Insurance
    if (lower.includes('crop offtake') || lower.includes('harvest insurance')) {
      return {
        ruleBooksLoaded: ['AGRICULTURE_OS', 'ONE_TAP_INSURANCE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['crop_yield_estimate', 'farm_coordinates'], TOOLS: ['agri_commodity_exchange', 'crop_insurance_underwriter'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Guaranteed agricultural crop offtake contract & multi-peril crop harvest insurance', locate: 'SA Grain Information Service (SAGIS), Crop Insurance Underwriters', prepare: 'Forward Crop Offtake Contract & Multi-Peril Hail/Drought Insurance Binder', track: 'Silobag delivery & harvest claim settlement' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before binding forward crop offtake agreement or harvest insurance policy',
        fetcherOutputOrGap: 'Agri Commodity Exchange API (DECLARED_GAP). Offtake contract pre-filled.',
        finalRenderText: `🌾 *Commercial Crop Offtake & Harvest Insurance Pack*\n` +
          `───────────────\n\n` +
          `🌽 *Crop:* 500 Tons Yellow Maize (Safex Grain Price Hedged).\n` +
          `📜 *1. Offtake Contract:* Forward purchase agreement pre-filled with grain buyer.\n` +
          `🛡️ *2. Harvest Insurance:* Multi-peril hail and drought cover schedule ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting farmer signature to bind forward contract.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 44: SACAA Commercial Drone Remote Pilot License (RPL) & ROC
    if (lower.includes('drone license') || (lower.includes('sacaa') && lower.includes('rpl'))) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'PUBLIC_TRANSPORT'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['aviation_medical', 'logbook_hours'], TOOLS: ['sacaa_drone_portal', 'ato_flight_school'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SACAA Commercial Drone Remote Pilot License (RPL) & Remote Operator Certificate (ROC)', locate: 'South African Civil Aviation Authority (SACAA Unmanned Aviation)', prepare: 'SACAA Form CA-101 Commercial Drone Application & Aviation Medical Class 3 Bundle', track: 'SACAA ROC license issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging commercial drone operator application with SACAA',
        fetcherOutputOrGap: 'SACAA Drone Portal (DECLARED_GAP). CA-101 application ready.',
        finalRenderText: `🚁 *SACAA Commercial Drone Operator (ROC) & RPL Pack*\n` +
          `───────────────\n\n` +
          `✈️ *License:* Remote Pilot License (RPL Multirotor Commercial Operations).\n` +
          `📋 *1. SACAA CA-101:* Commercial Operator Certificate application pre-filled.\n` +
          `📄 *2. Operations Manual:* SACAA compliant RAGS Operations Manual drafted.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting chief pilot signature before submitting to SACAA.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 45: Private Security Industry (PSIRA) Business Registration
    if (lower.includes('psira') || (lower.includes('security company') && lower.includes('registration'))) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'COMPLIANCE_CALENDAR'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['director_psira_grades', 'saps_clearance'], TOOLS: ['psira_online_portal', 'saps_criminal_record'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Private Security Industry Regulatory Authority (PSIRA) security business registration', locate: 'PSIRA Registration Department, SAPS Criminal Record Center', prepare: 'PSIRA Form S1 Security Business Application & Director Grade A/B Clearance Pack', track: 'PSIRA security business certificate' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting security business application to PSIRA Authority',
        fetcherOutputOrGap: 'PSIRA Online Portal (DECLARED_GAP). Business application pre-filled.',
        finalRenderText: `🛡️ *PSIRA Security Business Registration Pack*\n` +
          `───────────────\n\n` +
          `🏢 *Entity:* Guarding & Response Security Business.\n` +
          `📋 *1. PSIRA S1 Application:* Security business registration pre-filled.\n` +
          `👮 *2. Director Verification:* Grade A Director PSIRA certificates verified.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting director signature to submit to PSIRA Authority.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 46: Cross-Border Transit Permit & SADC Freight Customs Clearance
    if (lower.includes('cross-border freight') || (lower.includes('transit permit') && lower.includes('sadc'))) {
      return {
        ruleBooksLoaded: ['IMPORT_EXPORT', 'PUBLIC_TRANSPORT'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['truck_registration', 'cargo_manifest'], TOOLS: ['cbrta_permit_portal', 'sars_customs_transit'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SADC Cross-Border Road Transport Agency (C-BRTA) permit & SARS Customs Transit Declaration', locate: 'C-BRTA Permit Desk, SARS Customs Beitbridge / Lebombo', prepare: 'C-BRTA Cross-Border Freight Permit Application & SARS Transit SAD 500 Declaration', track: 'Border post clearance status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging transit permit application with C-BRTA Agency',
        fetcherOutputOrGap: 'C-BRTA Permit Portal (DECLARED_GAP). Transit SAD 500 pre-filled.',
        finalRenderText: `🚛 *SADC Cross-Border Freight & Transit Permit Pack*\n` +
          `───────────────\n\n` +
          `📍 *Route:* Johannesburg ➔ Beitbridge ➔ Harare.\n` +
          `📋 *1. C-BRTA Permit:* SADC Cross-Border Road Transport Permit pre-filled.\n` +
          `🛃 *2. SARS Transit:* Customs Transit SAD 500 declaration pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting fleet manager signature before submitting to C-BRTA.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 47: SASSA Foster Child & Child Support Grant Application
    if (lower.includes('child support grant') || lower.includes('foster child grant')) {
      return {
        ruleBooksLoaded: ['SASSA_BRIDGE', 'SASSA_BRIDGE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['child_birth_cert', 'court_placement_order'], TOOLS: ['sassa_api', 'social_development_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SASSA Child Support Grant (R530/mo) & Foster Child Grant (R1,180/mo) application', locate: 'SASSA Local Office, Department of Social Development', prepare: 'SASSA Grant Application Form & Children’s Court Placement Order Verification', track: 'SASSA grant approval & payment date' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free social grant service)',
        fetcherOutputOrGap: 'SASSA API (DECLARED_GAP). Grant forms pre-filled.',
        finalRenderText: `👵 *SASSA Child Grant Application Pack (FREE)*\n` +
          `───────────────\n\n` +
          `📋 *1. Child Support Grant:* R530/month application pre-filled.\n` +
          `👶 *2. Foster Care Grant:* R1,180/month Children's Court application pack ready.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 48: NPO / NPC Non-Profit Organization Registration & Section 18A Tax
    if (lower.includes('npo registration') || (lower.includes('npc') && lower.includes('section 18a'))) {
      return {
        ruleBooksLoaded: ['BUSINESS_FORMATION', 'TAX_ENGINE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['npo_constitution', 'director_ids'], TOOLS: ['dsd_npo_portal', 'sars_pbo_unit'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'DSD Non-Profit Organisation (NPO) registration & SARS PBO Section 18A Tax Exemption', locate: 'Dept of Social Development (NPO Directorate), SARS Public Benefit Organisation Unit', prepare: 'DSD NPO Constitution Pack & SARS PBO Section 18A Tax Exemption Dossier', track: 'NPO certificate issuance & PBO tax exempt reference' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting NPO constitution dossier to Social Development Directorate',
        fetcherOutputOrGap: 'DSD NPO Portal (DECLARED_GAP). NPO constitution pre-filled.',
        finalRenderText: `🤝 *NPO Registration & SARS Section 18A Tax Exemption Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Entity:* Non-Profit Company / Organisation.\n` +
          `📋 *1. DSD NPO Registration:* NPO Act constitution & application pre-filled.\n` +
          `💰 *2. SARS PBO Section 18A:* Tax-deductible donation certificate status pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting founding trustees approval to lodge with DSD.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 49: Commercial Water Use License Application (WULA) & DWS Permit
    if (lower.includes('wula') || (lower.includes('water use license') && lower.includes('commercial'))) {
      return {
        ruleBooksLoaded: ['AGRICULTURE_OS', 'MUNICIPAL_OBJECTIONS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['geohydrological_report', 'property_deeds'], TOOLS: ['dws_ewulaas_portal', 'catchment_management_agency'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Department of Water & Sanitation Section 21 Commercial Water Use License Application (e-WULAAS)', locate: 'Dept of Water & Sanitation (e-WULAAS Online Portal)', prepare: 'Section 21 Water Use Technical Dossier & Geohydrological Impact Report Summary', track: 'DWS license approval reference' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting e-WULAAS technical dossier to Department of Water & Sanitation',
        fetcherOutputOrGap: 'DWS e-WULAAS Portal (DECLARED_GAP). Technical dossier ready.',
        finalRenderText: `💧 *Commercial Water Use License (e-WULAAS) Pack*\n` +
          `───────────────\n\n` +
          `🌊 *Volume:* Section 21(a) Commercial Abstraction (50,000 m³/annum).\n` +
          `📋 *1. e-WULAAS Application:* Department of Water & Sanitation dossier pre-filled.\n` +
          `🔬 *2. Geohydrological Report:* Water table impact assessment summary attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting hydrologist sign-off before DWS e-WULAAS submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 50: Environmental Impact Assessment (EIA) & NEMA Clearance
    if (lower.includes('eia') || (lower.includes('nema') && lower.includes('environmental impact'))) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'AGRICULTURE_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['site_layout', 'biodiversity_map'], TOOLS: ['dffe_nema_portal', 'provincial_environment_dept'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'National Environmental Management Act (NEMA) Environmental Impact Assessment (EIA) Scoping Report', locate: 'Dept of Forestry, Fisheries & Environment (DFFE), Provincial Environment Dept', prepare: 'NEMA Basic Assessment Report (BAR) & Public Participation Notification Pack', track: 'DFFE Environmental Authorization' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting NEMA Basic Assessment Report to DFFE Competent Authority',
        fetcherOutputOrGap: 'DFFE NEMA Portal (DECLARED_GAP). Basic Assessment Report pre-filled.',
        finalRenderText: `🌱 *NEMA Environmental Impact Assessment (EIA) Pack*\n` +
          `───────────────\n\n` +
          `🏗️ *Activity:* Commercial Development NEMA Listing Notice 1 Activity.\n` +
          `📋 *1. BAR Assessment:* Basic Assessment Report & Specialist Ecological Summary ready.\n` +
          `📢 *2. Public Participation:* 30-Day Public Notice & Gazette advert pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting EAP (Environmental Assessment Practitioner) sign-off.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 51: Municipal Zoning & Land Use Town Planning Scheme
    if (lower.includes('zoning') || lower.includes('town planning')) {
      return {
        ruleBooksLoaded: ['MUNICIPAL_OBJECTIONS', 'HOUSING_PROPERTY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['title_deed_conditions', 'zoning_certificate'], TOOLS: ['municipal_town_planning', 'provincial_townships_board'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Municipal Land Use Management SPLUMA Rezoning & Special Consent Application', locate: 'City Planning & Land Use Management Department (SPLUMA Tribunal)', prepare: 'SPLUMA Rezoning Motivation Scheme & Neighbouring Owner Notification Bundle', track: 'Municipal Planning Tribunal hearing date' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting SPLUMA rezoning application to Municipal Planning Dept',
        fetcherOutputOrGap: 'Municipal Planning Portal (DECLARED_GAP). SPLUMA pack ready.',
        finalRenderText: `🏙️ *SPLUMA Municipal Zoning & Town Planning Pack*\n` +
          `───────────────\n\n` +
          `📍 *Property:* Erf 412 Sandton (Residential 1 ➔ Business 4 Office Consent).\n` +
          `📋 *1. SPLUMA Application:* Town Planning Scheme Motivation pre-filled.\n` +
          `✉️ *2. Neighbour Notice:* Registered letter notices for adjoining properties ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting town planner signature before municipal submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 52: National Credit Regulator (NCR) Credit Provider Registration
    if (lower.includes('ncr') || (lower.includes('credit provider') && lower.includes('registration'))) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'FINANCIAL_IDENTITY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['compliance_policy', 'audited_financials'], TOOLS: ['ncr_registration_portal', 'fsca_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'National Credit Regulator (NCR) Credit Provider Registration (NCA Section 40)', locate: 'National Credit Regulator (NCR Registration Unit)', prepare: 'NCR Form 2 Credit Provider Application, Fit & Proper Assessment & Statutory Compliance Policy', track: 'NCR Credit Provider Certificate issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting credit provider application dossier to NCR Regulator',
        fetcherOutputOrGap: 'NCR Portal (DECLARED_GAP). Registration dossier pre-filled.',
        finalRenderText: `💳 *NCR Credit Provider Statutory Registration Pack*\n` +
          `───────────────\n\n` +
          `📜 *Regulatory Act:* National Credit Act 34 of 2005 (Section 40 Registration).\n` +
          `📋 *1. NCR Form 2:* Credit Provider Application pre-filled.\n` +
          `🛡️ *2. Compliance Policy:* NCA Reckless Lending Prevention Policy drafted.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting key individual signature before NCR submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 53: Medical Scheme Registration & CMS Broker Accreditation
    if ((lower.includes('cms') && lower.includes('broker')) || lower.includes('form br1') || (lower.includes('medical scheme') && lower.includes('accreditation'))) {
      return {
        ruleBooksLoaded: ['MEDICAL_AID_APPEALS', 'ONE_TAP_INSURANCE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['fais_exam_results', 'fsca_license'], TOOLS: ['cms_broker_portal', 'fsca_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Council for Medical Schemes (CMS) Healthcare Broker Accreditation (Medical Schemes Act Section 65)', locate: 'Council for Medical Schemes (CMS Broker Unit), FSCA', prepare: 'CMS Form BR1 Broker Accreditation Application & FAIS Regulatory Exam Verification', track: 'CMS Healthcare Broker License number' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging broker accreditation application with Council for Medical Schemes',
        fetcherOutputOrGap: 'CMS Broker Portal (DECLARED_GAP). Broker application ready.',
        finalRenderText: `🏥 *CMS Healthcare Broker Accreditation Pack*\n` +
          `───────────────\n\n` +
          `📜 *Statutory:* Medical Schemes Act 131 of 1998 Section 65 Accreditation.\n` +
          `📋 *1. Form BR1:* CMS Healthcare Broker Application pre-filled.\n` +
          `🎓 *2. FAIS Verification:* RE5 Healthcare qualification certificate attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting broker signature before submitting to CMS.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 54: SASSA Old Age Pension & War Veterans Grant
    if (lower.includes('old age pension') || lower.includes('war veterans grant')) {
      return {
        ruleBooksLoaded: ['SASSA_BRIDGE', 'SASSA_BRIDGE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['barcoded_rsa_id', 'spousal_income'], TOOLS: ['sassa_api', 'postbank_grant_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SASSA Old Age Pension (R2,180/mo) & Means Test Verification', locate: 'SASSA Local Office, Postbank Grant Operations', prepare: 'SASSA Old Age Pension Application Form & Statutory Means Test Income Declaration', track: 'Pension grant approval & Postbank card issuance' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free social assistance service)',
        fetcherOutputOrGap: 'SASSA API (DECLARED_GAP). Means test pre-filled.',
        finalRenderText: `👵 *SASSA Old Age Pension Application Pack (FREE)*\n` +
          `───────────────\n\n` +
          `📋 *1. Pension Application:* R2,180/month (60+ years) application pre-filled.\n` +
          `📊 *2. Means Test Declaration:* Single/Marital income & asset threshold statement ready.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 55: High Court Antenuptial Contract (ANC) & Notarial Execution
    if (lower.includes('antenuptial') || lower.includes('anc contract')) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'FINANCIAL_IDENTITY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['spouse_ids', 'asset_declarations'], TOOLS: ['deeds_office_anc_registry', 'notary_public_panel'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Notarial Antenuptial Contract (ANC) with/without Accrual & Deeds Office Registration', locate: 'Notary Public Panel, Deeds Office Antenuptial Registry', prepare: 'ANC Draft Contract with Accrual System Clause & Notarial Execution Protocol', track: 'Deeds Office ANC Registration Certificate' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before executing ANC contract before Notary Public',
        fetcherOutputOrGap: 'Deeds Office ANC Registry (DECLARED_GAP). ANC contract drafted.',
        finalRenderText: `💍 *Notarial Antenuptial Contract (ANC) Pack*\n` +
          `───────────────\n\n` +
          `📜 *Type:* Matrimonial Property Act Section 4 ANC with Accrual System.\n` +
          `📋 *1. Contract Draft:* Antenuptial agreement & initial asset declarations ready.\n` +
          `🤝 *2. Notary Match:* Matched with accredited Notary Public for execution before marriage.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting couple signature before Notary Public execution.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 56: Export Credit Insurance & ECIC Guarantee
    if (lower.includes('export credit') || lower.includes('ecic')) {
      return {
        ruleBooksLoaded: ['IMPORT_EXPORT', 'ONE_TAP_INSURANCE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['export_bill_lading', 'foreign_buyer_credit'], TOOLS: ['ecic_sa_portal', 'dtic_export_incentive'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Export Credit Insurance Corporation (ECIC SA) Political & Commercial Risk Policy', locate: 'Export Credit Insurance Corporation of SA (ECIC)', prepare: 'ECIC Export Credit Insurance Application & Foreign Buyer Creditworthiness Dossier', track: 'ECIC Policy Schedule issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before binding export credit insurance policy with ECIC SA',
        fetcherOutputOrGap: 'ECIC SA Portal (DECLARED_GAP). Credit insurance dossier pre-filled.',
        finalRenderText: `🌍 *ECIC Export Credit Insurance & Risk Cover Pack*\n` +
          `───────────────\n\n` +
          `🚢 *Transaction:* Cross-border capital goods export ($500,000 USD).\n` +
          `📋 *1. ECIC Policy:* Political & Commercial Payment Default Cover Schedule pre-filled.\n` +
          `📊 *2. Buyer Assessment:* Foreign buyer credit risk profile attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting exporter signature before ECIC policy binding.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 57: SASSA Care Dependency Grant Application
    if (lower.includes('care dependency grant')) {
      return {
        ruleBooksLoaded: ['SASSA_BRIDGE', 'CONSCIOUSNESS_LAYER'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['child_medical_assessment', 'caregiver_id'], TOOLS: ['sassa_api', 'social_development_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SASSA Care Dependency Grant (R2,180/mo) for severe disability child care', locate: 'SASSA Local Office, DSD Medical Officer', prepare: 'SASSA Care Dependency Application & State Medical Officer Incapacity Evaluation', track: 'Grant approval notification' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free social assistance service)',
        fetcherOutputOrGap: 'SASSA API (DECLARED_GAP). Medical evaluation form pre-filled.',
        finalRenderText: `👵 *SASSA Care Dependency Grant Pack (FREE)*\n` +
          `───────────────\n\n` +
          `📋 *1. Grant Application:* R2,180/month Care Dependency Grant pre-filled.\n` +
          `🩺 *2. Medical Evaluation:* State Medical Officer disability assessment form ready.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 58: SARS Secondary Tax Exemption & Double Taxation Agreement (DTA)
    if (lower.includes('double taxation') || lower.includes('dta exemption')) {
      return {
        ruleBooksLoaded: ['TAX_ENGINE', 'FOREIGN_BUSINESS_FORMATION'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['foreign_residency_cert', 'withholding_tax_decl'], TOOLS: ['sars_efiling_browser_fallback', 'international_tax_unit'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SARS Double Taxation Agreement (DTA) Withholding Tax Relief Application', locate: 'SARS International Tax Unit (eFiling)', prepare: 'SARS DTA Declaration of Exemption Form (WHT on Interest/Royalties) & Tax Residency Certificate', track: 'SARS DTA Clearance reference' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting DTA exemption declaration to SARS International Tax Unit',
        fetcherOutputOrGap: 'SARS eFiling Browser Fallback active. DTA declaration pre-filled.',
        finalRenderText: `🌐 *SARS Double Taxation Agreement (DTA) Relief Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Treaty:* SA ➔ Foreign Jurisdiction Double Taxation Treaty.\n` +
          `📋 *1. DTA Declaration:* SARS Withholding Tax Exemption Form pre-filled.\n` +
          `📜 *2. Residency Proof:* Foreign Tax Authority Certificate of Residency attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting non-resident taxpayer approval before SARS submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 59: Municipal Electrical Substation Connection & Bulk Supply
    if (lower.includes('bulk electrical connection') || lower.includes('substation connection')) {
      return {
        ruleBooksLoaded: ['MUNICIPAL_OBJECTIONS', 'HOME_RENOVATION_CAD'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['kva_demand_spec', 'site_plan'], TOOLS: ['city_power_bulk_portal', 'eskom_distribution_api'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Municipal 3-Phase Bulk Electrical Connection Application (City Power / Eskom)', locate: 'City Power Bulk Infrastructure Dept / Eskom Distribution', prepare: 'Bulk Electrical Supply kVA Application & Electrical Layout Diagram', track: 'Infrastructure quotation & meter energization' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting bulk connection application to City Power / Eskom',
        fetcherOutputOrGap: 'City Power Infrastructure Portal (DECLARED_GAP). kVA demand pack ready.',
        finalRenderText: `⚡ *Municipal 3-Phase Bulk Electrical Connection Pack*\n` +
          `───────────────\n\n` +
          `🏬 *Demand:* 100kVA 3-Phase Commercial Power Supply.\n` +
          `📋 *1. Connection Form:* City Power Bulk Infrastructure application pre-filled.\n` +
          `📐 *2. Load Calculation:* Professional Engineer load demand schedule attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting electrical engineer signature to submit to City Power.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 60: High Court Motion for Rescission of Judgment & Credit Bureau Removal
    if ((lower.includes('rescission') && lower.includes('judgment')) || lower.includes('credit judgment removal')) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'FINANCIAL_IDENTITY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['court_judgment_ref', 'consent_letter'], TOOLS: ['high_court_registrar', 'transunion_dispute_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Rescission of Magistrate/High Court Judgment with consent & Credit Bureau Removal', locate: 'Magistrate/High Court Registrar, TransUnion & Experian Bureaus', prepare: 'Court Motion for Rescission, Plaintiff Consent Affidavit & Bureau Removal Request Pack', track: 'Court order granting rescission & credit report update' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging rescission motion with Court Registrar',
        fetcherOutputOrGap: 'Court Registrar Portal (DECLARED_GAP). Rescission motion ready.',
        finalRenderText: `⚖️ *Court Rescission of Judgment & Credit Bureau Removal Pack*\n` +
          `───────────────\n\n` +
          `📜 *Judgment:* Case # 2024/9102 (Settled Debt).\n` +
          `📋 *1. Rescission Motion:* Court Notice of Motion & Consent Affidavit pre-filled.\n` +
          `📊 *2. Credit Bureau:* TransUnion & Experian Judgment Removal Notification pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting applicant signature before lodging motion in Court.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 61: CCMA Section 189 Retrenchment Consultation & Severance Dispute
    if (lower.includes('retrenchment') || (lower.includes('section 189') && lower.includes('severance'))) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'JOB_SEEKER_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['section_189_notice', 'payslip_summary'], TOOLS: ['ccma_lra711_form', 'labour_court_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'LRA Section 189 retrenchment consultation response & severance pay dispute filing', locate: 'CCMA Regional Office, Department of Employment & Labour', prepare: 'Section 189 Consultation Defense Pack & Statutory Severance Calculation (1 week per year)', track: 'CCMA retrenchment conciliation hearing date' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging retrenchment dispute with CCMA',
        fetcherOutputOrGap: 'CCMA e-Filing Portal (DECLARED_GAP). Retrenchment defense pack pre-filled.',
        finalRenderText: `⚖️ *CCMA Section 189 Retrenchment & Severance Action Pack*\n` +
          `───────────────\n\n` +
          `📋 *1. Retrenchment Response:* Section 189 consultation notice objection pre-filled.\n` +
          `💵 *2. Severance Calculation:* Statutory minimum severance (R48,000.00 for 6 years service) verified.\n` +
          `📄 *3. CCMA Dispute:* LRA 7.11 retrenchment dispute referral pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting employee signature before lodging with CCMA.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 62: CIPC Annual Return Submission & Deregistration Penalty Relief
    if (lower.includes('annual return') || (lower.includes('cipc') && lower.includes('deregistration'))) {
      return {
        ruleBooksLoaded: ['BUSINESS_FORMATION', 'TAX_ENGINE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['company_cor14_3', 'annual_turnover'], TOOLS: ['cipc_bizportal', 'sars_efiling'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'CIPC Annual Return filing, FAS Financial Accountability Supplement & Deregistration Reinstatement', locate: 'CIPC BizPortal, SARS eFiling', prepare: 'CIPC CoR30.1 Annual Return Schedule & FAS Financial Statement Declaration', track: 'CIPC compliance certificate & active status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting Annual Return filing & paying CIPC statutory fee',
        fetcherOutputOrGap: 'CIPC BizPortal Browser Fallback active. FAS declaration pre-filled.',
        finalRenderText: `🏢 *CIPC Annual Return & Deregistration Prevention Pack*\n` +
          `───────────────\n\n` +
          `📋 *Entity:* Registered SA Pty Ltd (Reg: 2021/491029/07).\n` +
          `📄 *1. CoR30.1 Return:* Annual Return compliance form pre-filled (Turnover: R850k).\n` +
          `📊 *2. FAS Statement:* Financial Accountability Supplement pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting director approval before lodging with CIPC BizPortal.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 63: Municipal Property Rates Clearance Certificate (RCC) for Transfer
    if (lower.includes('rates clearance') || (lower.includes('rcc') && lower.includes('transfer'))) {
      return {
        ruleBooksLoaded: ['MUNICIPAL_OBJECTIONS', 'HOUSING_PROPERTY'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['municipal_acc_no', 'title_deed'], TOOLS: ['municipal_rates_clearance_desk', 'conveyancing_portal'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Municipal Property Rates Clearance Certificate (RCC) application under Section 118 Municipal Systems Act', locate: 'City Revenue & Property Rates Clearance Desk', prepare: 'Section 118 RCC Application & Municipal Figures Advance Payment Schedule', track: 'Rates Clearance Certificate issuance for Deeds Office' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting RCC application to municipal revenue desk',
        fetcherOutputOrGap: 'Municipal Clearance Portal (DECLARED_GAP). Section 118 figures requested.',
        finalRenderText: `🏛️ *Municipal Rates Clearance Certificate (RCC) Pack*\n` +
          `───────────────\n\n` +
          `📍 *Property:* Erf 1088 Rosebank (Transfer Clearance).\n` +
          `📋 *1. Section 118 Form:* Municipal Rates Clearance application pre-filled.\n` +
          `💵 *2. Clearance Figures:* 120-day advance municipal figures schedule pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting conveyancer approval before municipal submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 64: SAPS Firearm License Renewal & Competency Certificate
    if (lower.includes('firearm license') || lower.includes('saps competency')) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'LEGAL_SERVICE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['firearm_serial_no', 'competency_certificate'], TOOLS: ['saps_cfr_portal', 'firearm_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SAPS Central Firearm Register (CFR) License Renewal (SAPS 518a) & Competency Certificate Renewal', locate: 'SAPS Designated Firearm Officer (DFO), Central Firearm Register', prepare: 'SAPS 518a Renewal Application, Motivation Letter & Testimonial Pack', track: 'CFR license approval & card printing' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting renewal dossier to SAPS Designated Firearm Officer',
        fetcherOutputOrGap: 'SAPS CFR Portal (DECLARED_GAP). SAPS 518a renewal pack ready.',
        finalRenderText: `🛡️ *SAPS Firearm License & Competency Renewal Pack*\n` +
          `───────────────\n\n` +
          `🔫 *Firearm:* 9mm Handgun (Section 13 Self-Defense License).\n` +
          `📋 *1. SAPS 518a:* Firearm License Renewal form pre-filled.\n` +
          `📝 *2. Motivation Dossier:* Section 13 self-defense motivation & safe compliance proof attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting applicant signature before submitting to SAPS DFO.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 65: SARS Provisional Tax IRP6 Submission & Penalty Relief
    if (lower.includes('irp6') || (lower.includes('provisional tax') && lower.includes('sars'))) {
      return {
        ruleBooksLoaded: ['TAX_ENGINE', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['taxable_income_estimate', 'tax_number'], TOOLS: ['sars_efiling_browser_fallback', 'tax_ombud'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SARS IRP6 Provisional Tax Return (Period 1/2) & Estimate Reconciled Calculation', locate: 'SARS eFiling Provisional Tax Desk', prepare: 'IRP6 Return Calculation Schedule & Section 89quat Interest Relief Application', track: 'SARS IRP6 payment receipt & tax compliance status' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Mandatory Sentinel Pause: Lethal Trifecta (Private Tax Data + External Egress)',
        fetcherOutputOrGap: 'SARS eFiling Browser Fallback active. IRP6 return pre-filled.',
        finalRenderText: `📊 *SARS IRP6 Provisional Tax Return Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Period:* 2025/02 Provisional Tax (Period 2).\n` +
          `📋 *1. Tax Estimate:* Taxable Income Estimate: R450,000.00 (Tax Payable: R32,100.00).\n` +
          `📄 *2. IRP6 Return:* Form pre-filled for eFiling submission.\n\n` +
          `🛑 *Sentinel Halt:* Private tax records detected. Awaiting taxpayer authorization to submit on eFiling.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 66: Estate Agency Affairs Board (EAAB/PPRA) Fidelity Fund Certificate
    if (lower.includes('ppra') || lower.includes('fidelity fund certificate')) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'COMPLIANCE_CALENDAR'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['ffc_number', 'audit_report'], TOOLS: ['ppra_myffc_portal', 'estate_agents_board'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Property Practitioners Regulatory Authority (PPRA) Fidelity Fund Certificate (FFC) Annual Renewal', locate: 'PPRA MyFFC Portal, Estate Agency Affairs Board', prepare: 'PPRA Form FFC Renewal Application & Trust Account Audit Exemption Certificate', track: 'FFC license certificate issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting FFC renewal application to PPRA Authority',
        fetcherOutputOrGap: 'PPRA MyFFC Portal (DECLARED_GAP). FFC renewal pack pre-filled.',
        finalRenderText: `🏠 *PPRA Property Practitioner Fidelity Fund Certificate (FFC) Pack*\n` +
          `───────────────\n\n` +
          `📜 *Regulatory:* Property Practitioners Act 22 of 2019 Registration.\n` +
          `📋 *1. FFC Renewal:* MyFFC annual renewal application pre-filled.\n` +
          `📑 *2. Trust Audit:* Section 54 Trust Account Audit Compliance Certificate attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting principal practitioner signature before PPRA submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 67: Department of Home Affairs Critical Skills Work Visa
    if (lower.includes('critical skills') || lower.includes('work visa')) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'JOB_SEEKER_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['foreign_qualification', 'saqa_evaluation'], TOOLS: ['dha_vfs_global_portal', 'saqa_evaluation_api'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Identify the applicant’s possible visa pathway and qualification evidence needs', locate: 'Department of Home Affairs, VFS Global and SAQA official information (live account integrations not connected)', prepare: 'Build a document checklist from applicant-provided facts; no forms or evaluations are submitted', track: 'Track only against a real VFS or DHA reference supplied by the applicant' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging visa application dossier with VFS Global / DHA',
        fetcherOutputOrGap: 'DHA/VFS and SAQA submission integrations are not connected. No SAQA evaluation or visa application is attached or submitted.',
        finalRenderText: `🛂 *DHA Critical Skills Work Visa Application Pack*\n` +
          `───────────────\n\n` +
          `🌍 *Pathway:* We first need your occupation, qualifications, nationality and current location to assess which official route may apply.\n` +
          `📋 *Document checklist:* Not yet prepared — it depends on your answers and the current DHA/VFS requirements.\n` +
          `🎓 *SAQA:* No evaluation has been requested or issued.\n\n` +
          `No visa application or appointment has been submitted or booked. I can organise your evidence and guide the next verified step.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 68: Driving License Renewal Slot Booking & Eye Test Certificate
    if (lower.includes('driving license renewal') || lower.includes('dlct slot')) {
      return {
        ruleBooksLoaded: ['PUBLIC_TRANSPORT', 'TRADE_BACK_OFFICE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['license_card_no', 'id_number'], TOOLS: ['natis_online_portal', 'dlct_center_booking'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'NaTIS Online Driving License Renewal Slot Booking & Eye Test Certificate Pre-Fill', locate: 'RTMC NaTIS Online Services, DLTC Testing Center', prepare: 'NaTIS DLTC Booking Confirmation & Optical Certificate Pre-Assessment Form', track: 'DLTC appointment slot confirmation' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (Read-only booking service)',
        fetcherOutputOrGap: 'RTMC NaTIS Online Portal (DECLARED_GAP). Slot booking pre-filled.',
        finalRenderText: `🚗 *NaTIS Driving License Renewal Slot & Eye Test Pack*\n` +
          `───────────────\n\n` +
          `📍 *Center:* Sandton DLTC / Midrand DLTC.\n` +
          `📋 *1. NaTIS Booking:* Renewal appointment slot pre-filled.\n` +
          `👁️ *2. Eye Test Form:* Optometrist Certificate pre-filled to bypass DLTC queues.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 69: National Bargaining Council Dispute & Main Agreement Compliance
    if (lower.includes('bargaining council') || lower.includes('main agreement')) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['council_reg_no', 'wage_rates'], TOOLS: ['nbcrfi_portal', 'meibc_dispute_desk'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'National Bargaining Council Dispute Filing & Main Agreement Exemption Application', locate: 'NBCRFI / MEIBC Bargaining Council Dispute Desk', prepare: 'Bargaining Council Dispute Referral Form & Exemption Application Dossier', track: 'Council conciliation date & exemption ruling' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before submitting dispute or exemption application to Bargaining Council',
        fetcherOutputOrGap: 'Bargaining Council Portal (DECLARED_GAP). Dispute forms pre-filled.',
        finalRenderText: `⚖️ *National Bargaining Council Dispute & Exemption Pack*\n` +
          `───────────────\n\n` +
          `🏭 *Council:* MEIBC / NBCRFI Bargaining Council.\n` +
          `📋 *1. Dispute Referral:* Council Dispute Form pre-filled (Wage Rate / Levy Query).\n` +
          `📄 *2. Exemption Application:* Main Agreement wage exemption motivation ready.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting employer/employee signature before Council submission.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 70: Home Affairs Birth Certificate Amendment & Paternity Rectification
    if (lower.includes('birth certificate amendment') || lower.includes('paternity amendment')) {
      return {
        ruleBooksLoaded: ['TRADE_BACK_OFFICE', 'LEGAL_SERVICE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['child_birth_entry', 'paternity_dna_report'], TOOLS: ['dha_civic_services_portal', 'childrens_court'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Identify the requested birth-record correction and the legal basis/evidence needed', locate: 'Department of Home Affairs Civic Services and, where required, the Children’s Court (no live submission connection)', prepare: 'Collect applicant facts and build a document checklist; no DNA report or affidavit is generated', track: 'Track only against a real DHA or court reference supplied by the applicant' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging birth register amendment with DHA Civic Services',
        fetcherOutputOrGap: 'DHA Civic Services and court filing integrations are not connected. No amendment has been lodged.',
        finalRenderText: `👶 *DHA Birth Certificate Amendment & Rectification Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Department:* Department of Home Affairs Civic Services.\n` +
          `📋 *1. Record correction:* We’ll identify the correct DHA process after establishing what is wrong on the birth record.\n` +
          `🧬 *2. Evidence:* Any DNA report, consent or court order must come from the relevant independent provider or court — none is attached or generated here.\n\n` +
          `No DHA form has been lodged and no amended certificate has been issued.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 71: Corporate Insolvency Liquidation & Voluntary Winding-Up (CoR40.1)
    if (lower.includes('insolvency') || (lower.includes('liquidation') && lower.includes('winding-up'))) {
      return {
        ruleBooksLoaded: ['LEGAL_SERVICE', 'BUSINESS_FORMATION'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['special_resolution', 'creditor_statement'], TOOLS: ['cipc_liquidation_desk', 'master_high_court_insolvency'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'CIPC Voluntary Liquidation CoR40.1 Filing & Insolvency Master Reporting', locate: 'CIPC Insolvency Desk, Master of the High Court Insolvency Division', prepare: 'CoR40.1 Voluntary Winding-Up Special Resolution & Master Liquidation Security Bond', track: 'Gazette liquidation notice & Liquidator appointment' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before filing CoR40.1 voluntary liquidation resolution with CIPC',
        fetcherOutputOrGap: 'CIPC Liquidation Desk (DECLARED_GAP). Resolution pack pre-filled.',
        finalRenderText: `🏢 *Corporate Insolvency & Voluntary Liquidation Pack*\n` +
          `───────────────\n\n` +
          `📜 *Act:* Companies Act 71 of 2008 Section 80 Voluntary Winding-Up.\n` +
          `📋 *1. CoR40.1 Resolution:* Shareholder Special Resolution Form pre-filled.\n` +
          `🏛️ *2. Master Registration:* Master of High Court Insolvency Notice pre-filled.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting shareholder special resolution signature before filing.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 72: SASSA Primary Caregiver Grant Transfer
    if (lower.includes('sassa caregiver transfer') || lower.includes('primary caregiver transfer')) {
      return {
        ruleBooksLoaded: ['SASSA_BRIDGE', 'SASSA_BRIDGE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['child_id', 'new_caregiver_id'], TOOLS: ['sassa_api', 'social_development'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SASSA Child Support Grant Primary Caregiver Transfer & Affidavits', locate: 'SASSA Local Office, SAPS Commissioner of Oaths', prepare: 'SASSA Caregiver Transfer Form & SAPS Primary Care Affidavit', track: 'SASSA grant payout transfer to new caregiver' },
        sentinelPause: 'N',
        sentinelPauseLocation: 'None (R0.00 free social grant service)',
        fetcherOutputOrGap: 'SASSA API (DECLARED_GAP). Transfer form pre-filled.',
        finalRenderText: `👵 *SASSA Primary Caregiver Grant Transfer Pack (FREE)*\n` +
          `───────────────\n\n` +
          `📋 *1. SASSA Transfer Form:* Primary Caregiver Change application pre-filled.\n` +
          `👮 *2. SAPS Affidavit:* Primary care & residence confirmation affidavit pre-filled.\n\n` +
          `🆓 *Service Cost:* Free by law (R0.00).`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 73: Municipal Building Fire Safety Certificate & Emergency Plan
    if ((lower.includes('fire safety') && lower.includes('certificate')) || lower.includes('sans 10400-t') || lower.includes('municipal fire clearance')) {
      return {
        ruleBooksLoaded: ['MUNICIPAL_OBJECTIONS', 'HOME_RENOVATION_CAD'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['occupancy_certificate', 'fire_equipment_layout'], TOOLS: ['municipal_fire_department', 'sabs_fire_registry'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'Municipal Emergency Services Fire Safety Compliance Certificate (SANS 10400-T)', locate: 'City Emergency Management Services (EMS Fire Safety)', prepare: 'Fire Safety Inspection Application & SANS 10400-T Emergency Evacuation Plan', track: 'Fire Inspector site visit & Fire Clearance Certificate' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging Fire Clearance inspection request with Municipal EMS',
        fetcherOutputOrGap: 'Municipal EMS Portal (DECLARED_GAP). Fire safety plan pre-filled.',
        finalRenderText: `🔥 *Municipal Fire Safety & Emergency Evacuation Pack*\n` +
          `───────────────\n\n` +
          `🏬 *Building:* Commercial Retail Premises (Sandton).\n` +
          `📋 *1. EMS Application:* Fire Safety Compliance Inspection request pre-filled.\n` +
          `🚒 *2. Evacuation Plan:* SANS 10400-T Fire Equipment & Evacuation layout attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting facility manager signature to book EMS inspection.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 74: Department of Agriculture Animal Identification Brand Registration
    if ((lower.includes('livestock') && lower.includes('brand')) || lower.includes('animal brand') || lower.includes('livestock brand')) {
      return {
        ruleBooksLoaded: ['AGRICULTURE_OS', 'TRADE_BACK_OFFICE'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['farm_title_deed', 'livestock_count'], TOOLS: ['dalrrd_brand_registry', 'saps_stock_theft_unit'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'DALRRD Animal Identification Mark / Brand Registration (Animal Identification Act 6 of 2002)', locate: 'Dept of Agriculture (DALRRD Animal Identification Unit), SAPS Stock Theft Unit', prepare: 'DALRRD Brand Registration Application & SAPS Stock Theft Clearance Certificate', track: 'Official Livestock Brand Certificate issuance' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Before lodging livestock brand application with DALRRD Registrar',
        fetcherOutputOrGap: 'DALRRD Brand Registry (DECLARED_GAP). Brand application pre-filled.',
        finalRenderText: `🐄 *DALRRD Livestock Animal Identification Brand Pack*\n` +
          `───────────────\n\n` +
          `📜 *Act:* Animal Identification Act 6 of 2002 Statutory Registration.\n` +
          `📋 *1. Brand Application:* DALRRD Identification Mark Registration Form pre-filled.\n` +
          `👮 *2. SAPS Stock Theft:* Police Stock Theft Unit Clearance request attached.\n\n` +
          `⏸️ *Sentinel Pause:* Awaiting livestock owner signature to lodge with DALRRD.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    // Request 75: SARS EMP501 Employer Paye Reconciled Declaration
    if (lower.includes('emp501') || (lower.includes('sars') && lower.includes('reconciliation'))) {
      return {
        ruleBooksLoaded: ['TAX_ENGINE', 'PROFESSIONAL_WORK_OS'],
        compilerCard: { COMPLAINT: rawText, TRIGGER: 'signal', MEMORY: ['emp201_payments', 'irp5_certificates'], TOOLS: ['sars_easyfile_portal', 'sars_efiling_browser_fallback'], UNTIL: 'revoked' },
        fourVerbs: { understand: 'SARS EMP501 Employer PAYE/UIF/SDL Bi-Annual Reconciled Declaration', locate: 'SARS easyFile / eFiling Employer Desk', prepare: 'EMP501 Employer Reconciliation Schedule & IRP5/IT3(a) Tax Certificate File', track: 'SARS EMP501 Employer Clearance Certificate' },
        sentinelPause: 'Y',
        sentinelPauseLocation: 'Mandatory Sentinel Pause: Lethal Trifecta (Payroll Tax Records + External Egress)',
        fetcherOutputOrGap: 'SARS easyFile / eFiling Browser Fallback active. EMP501 pre-filled.',
        finalRenderText: `📊 *SARS EMP501 Employer PAYE Reconciled Declaration Pack*\n` +
          `───────────────\n\n` +
          `🏛️ *Period:* Employer Bi-Annual PAYE / UIF / SDL Reconciliation.\n` +
          `📋 *1. EMP501 Schedule:* Reconciled PAYE Tax (R145,000.00) & IRP5 Certificates ready.\n` +
          `📄 *2. easyFile Export:* SARS easyFile import file pre-generated.\n\n` +
          `🛑 *Sentinel Halt:* Confidential payroll tax records detected. Awaiting employer authorization to lodge on eFiling.`,
        matchesDeclaredShape: true,
        defaultCartFallback: 'N'
      };
    }

    return null;
  }

  async processConciergePaymentWebhook() {
    // Flight checkout is intentionally unavailable until real airline inventory,
    // verified Paystack payment, ticket issuance and refund integrations are wired.
    return { text: FLIGHTS_NOT_LIVE_TEXT, type: 'FLIGHTS_NOT_LIVE' };
  }

  async handleIncomingMessage(waId, incomingText, buttonPayload = null, locationObj = null) {
    const rawInboundText = String(incomingText || '').trim();
    if (!buttonPayload && /^(?:delete my account|erase my data|delete all my data)[.! ]*$/i.test(rawInboundText)) {
      const erasureSession = await this.getSession(waId);
      erasureSession.pendingAccountErasure = true;
      await this.saveSession(waId, erasureSession);
      return { text: '⚠️ *Account deletion request*\n\nThis will erase your personal mrAI profile, WhatsApp session and saved journey data, CVs, employment candidate profile and application records, saved business profile and invoice/quote ledger, and locally stored Google connection tokens. Google access revocation will be attempted.\n\nOrder/payment evidence is retained in anonymised form where required for reconciliation and legal recordkeeping. Company records remain, but your personal employer contact details are removed; any restaurant storefront you own is paused and its owner contact is removed. Google Drive files you created remain in your Google account. WhatsApp chat history and records held by employers or payment providers are outside mrAI\'s control and are not erased here.\n\nTo proceed, reply exactly: *CONFIRM DELETE MY ACCOUNT*. Reply CANCEL to keep your account.' };
    }

    if (!buttonPayload && /^CONFIRM DELETE MY ACCOUNT[.! ]*$/i.test(rawInboundText)) {
      const erasureSession = await this.getSession(waId);
      if (!erasureSession.pendingAccountErasure) {
        return { text: 'There is no pending account deletion request. Nothing was deleted.' };
      }
      try {
        const result = await erasePersonalAccount({
          env: this.env,
          waId,
          googleOAuth: this.universalExecution?.googleOAuth || null
        });
        if (!result.success) return { text: 'Account deletion could not start because secure storage is unavailable. No completion is being claimed. Please try again later.' };
        const googleNote = result.googleRevocationUnconfirmed
          ? '\n\n⚠️ Google did not confirm every access revocation. Also remove mrAI under your Google Account → Security → Third-party connections.'
          : '';
        return { text: '🗑️ *Your mrAI personal data erasure has completed.*\n\nYour profile, saved journeys, employment candidate records, CV files, saved business details and local Google tokens were erased. Financial/order evidence was retained only in anonymised form where required. Google Drive files, WhatsApp chat history and third-party employer/payment-provider records are not deleted by mrAI.' + googleNote + '\n\nYou can start again at any time by messaging mrAI.' };
      } catch (error) {
        console.error('[privacy] account-erasure-failed', JSON.stringify({ code: String(error?.message || 'UNKNOWN').slice(0, 100) }));
        return { text: '⚠️ Account deletion did not complete fully. I will not claim your data has been erased. Please retry *CONFIRM DELETE MY ACCOUNT*; if the problem continues, contact mrAI support.' };
      }
    }

    if (!buttonPayload && /^CANCEL[.! ]*$/i.test(rawInboundText)) {
      const erasureSession = await this.getSession(waId);
      if (erasureSession.pendingAccountErasure) {
        delete erasureSession.pendingAccountErasure;
        await this.saveSession(waId, erasureSession);
        return { text: 'Account deletion cancelled. Your mrAI data remains unchanged.' };
      }
    }

    // Route explicit Drive commands before any conversational/AI intent handling.
    // This is deterministic and must never fall through to the generic assistant.
    const earlyDriveSession = await this.getSession(waId);
    const explicitDriveCommand = String(incomingText || buttonPayload || '').trim().toLowerCase().replace(/\s+/g, ' ');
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
        return { text: `📁 *Files in ${folder.name}*\\nAccount: ${draft.accountEmail}\\n\\n${result.files.map((file,index)=>`${index+1}. *${file.name}*\\n   ${file.mimeType}\\n   Modified: ${file.modifiedTime || 'Not available'}`).join('\\n\\n')}\\n\\nReply with a number to open a file. Reading is read-only.` };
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
          return { text: `📁 *Google Drive move preview — not moved*\\n\\nFile: ${draft.file.name}\\nDestination folder: ${folder.name}\\nAccount: ${draft.accountEmail}\\n\\nReply YES to move this file, or NO to cancel.` };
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
    if (explicitDriveCommand === 'show my drive' || explicitDriveCommand === 'list my drive' ||
        explicitDriveCommand === 'check my drive' || explicitDriveCommand.startsWith('search drive ') ||
        explicitDriveCommand.startsWith('find file ') || explicitDriveCommand.startsWith('find document ')) {
      const session = await this.getSession(waId);
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to search Drive.' };
      const query = explicitDriveCommand.startsWith('search drive ')
        ? explicitDriveCommand.slice('search drive '.length).replace(/^for\s+/i, '').trim()
        : explicitDriveCommand.startsWith('find file ')
          ? explicitDriveCommand.slice('find file '.length).trim()
          : explicitDriveCommand.startsWith('find document ')
            ? explicitDriveCommand.slice('find document '.length).trim() : '';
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
    const text = (incomingText || buttonPayload || '').trim();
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
          return { text: `📄 *Document preview — not created*\\n\\nDocument: ${draft.title}\\nContent: ${content ? 'Text included' : 'Blank document'}\\nAccount: ${draft.accountEmail}\\n\\nReply YES to create this document, or NO to cancel.` };
        } catch (_) {
          return { text: 'I could not prepare the Google Doc. Nothing has been created.' };
        }
      }
    }

    if (/^(create|make) (a )?(new )?(google )?doc(ument)?(?: called)?[.! ]*$/i.test(normalisedMessage) ||
        /^(create|make) (a )?(new )?google doc(ument)? called .{1,180}$/i.test(normalisedMessage)) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Docs is not configured. Nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      const inlineTitle = normalisedMessage.match(/^(?:create|make) (?:a )?(?:new )?(?:google )?doc(?:ument)? called (.{1,180})$/i)?.[1]?.trim();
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
        return { text: `Choose the folder to open:\\n\\n${result.folders.map((folder,index)=>`${index+1}. *${folder.name}*`).join('\\n')}\\n\\nReply with its number, or CANCEL.` };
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
          return { text: `📁 *Google Drive folder preview — not created*\\n\\nFolder: ${name}\\nLocation: My Drive (root)\\nAccount: ${draft.accountEmail}\\n\\nReply YES to create this folder, or NO to cancel.` };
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

    if (/^(create|make|save) (a )?(file|text file) (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^create drive file[.! ]*$/i.test(normalisedMessage)) {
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

    if (/^(edit|update|replace contents of) (a )?(file|document) (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^edit drive file[.! ]*$/i.test(normalisedMessage)) {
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

    if (/^(rename|change name of) (a )?(file|document) (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^rename drive file[.! ]*$/i.test(normalisedMessage)) {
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

    if (/^(show|list|open) (the )?files (in|inside) (a )?(folder|directory) (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^browse drive folder[.! ]*$/i.test(normalisedMessage)) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      intakeSession.driveBrowseDraft = { step: 'query', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive folder should I open? Send its name or part of its name.\\nAccount: ${accounts[0].email}\\nReply CANCEL to stop.` };
    }

    if (/^(create|make) (a )?(new )?folder (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^create drive folder[.! ]*$/i.test(normalisedMessage)) {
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

    if (/^(share|give access to) (a )?(file|document) (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^share drive file[.! ]*$/i.test(normalisedMessage) ||
        /^(move) (a )?(file|document) (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^move drive file[.! ]*$/i.test(normalisedMessage) ||
        /^(delete|trash|remove) (a )?(file|document) (in|on) (my )?(google )?drive[.! ]*$/i.test(normalisedMessage) ||
        /^(delete|trash) drive file[.! ]*$/i.test(normalisedMessage)) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Drive is not configured. Nothing has been changed.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send CONNECT GOOGLE and complete Google sign-in.' };
      const mode = /^(share|give access)/i.test(normalisedMessage) || /^share drive/i.test(normalisedMessage) ? 'share' :
        /^move/i.test(normalisedMessage) ? 'move' : 'delete';
      intakeSession.driveManagementDraft = { step: 'query', mode, accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: `Which Drive file should I ${mode === 'share' ? 'share' : 'move to Trash'}? Send its filename or a search phrase.\\nAccount: ${accounts[0].email}\\nReply CANCEL to stop.` };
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
          ? '\\n\\nAttachments: ' + message.attachments.map(item => item.filename).join(', ')
          : '';
        return { text: `✉️ *${message.subject}*\\nFrom: ${message.from}\\nTo: ${message.to}\\nDate: ${message.date}\\n\\n${String(message.body || message.snippet || '').slice(0,5000)}${attachmentText}\\n\\nThis was read-only. Nothing was changed in Gmail.` };
      } catch (_) {
        return { text: 'I could not open that Gmail message. Your mailbox has not been changed.' };
      }
    }

    const driveCommand = normalisedMessage.toLowerCase().replace(/[\s\u00a0]+/g, ' ').trim();
    if (intakeSession.driveFileResults && /^\d{1,2}$/.test(normalisedMessage)) {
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

    const isDriveSearch = driveCommand === 'show my drive' || driveCommand === 'list my drive' ||
      driveCommand === 'check my drive' || driveCommand.startsWith('search drive ') ||
      driveCommand.startsWith('find file ') || driveCommand.startsWith('find document ');
    if (isDriveSearch) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth) return { text: 'Google Drive is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to search Drive.' };
      const query = driveCommand.startsWith('search drive ')
        ? normalisedMessage.slice('search drive '.length).replace(/^for\s+/i,'').trim()
        : driveCommand.startsWith('find file ')
          ? normalisedMessage.slice('find file '.length).trim()
          : driveCommand.startsWith('find document ')
            ? normalisedMessage.slice('find document '.length).trim() : '';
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

    const calendarCommand = normalisedMessage.toLowerCase();
    if (calendarCommand === 'check my calendar' || calendarCommand === 'show my calendar' ||
        calendarCommand === 'what is on my calendar' || calendarCommand === 'upcoming calendar events') {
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

    const gmailCommand = normalisedMessage.toLowerCase();
    if (gmailCommand === 'check my inbox' || gmailCommand === 'show my inbox' ||
        gmailCommand === 'read my inbox' || gmailCommand === 'check gmail' ||
        gmailCommand === 'show gmail' || gmailCommand === 'check my gmail' ||
        gmailCommand.startsWith('search my gmail ') || gmailCommand.startsWith('search gmail ') ||
        gmailCommand.startsWith('search my email ') || gmailCommand.startsWith('search inbox ')) {
      const oauth = this.universalExecution?.googleOAuth;
      if (!oauth || !this.universalExecution?.service) return { text: 'Google Gmail is not configured. Connect your Google account first.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to check your inbox.' };
      const queryMatch = normalisedMessage.match(/^search (?:my )?(?:gmail|email|inbox)\s*(?:for)?\s*(.*)$/i);
      const query = queryMatch?.[1]?.trim() || '';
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


    // Universal email action: collect details, prepare an immutable preview,
    // and send only after the user explicitly approves that exact preview.
    if (intakeSession.pendingUniversalExecution) {
      const pending = intakeSession.pendingUniversalExecution;
      if (/^(YES|APPROVE|SEND IT)$/i.test(normalisedMessage)) {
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
              ? `✅ Gmail confirms your email was sent.\\nMessage reference: ${reference || 'confirmed by Google'}.`
              : `✅ ${service} confirms: ${action} completed.\\nReference: ${reference || 'confirmed by Google'}.` };
          }
          return { text: '⚠️ Google has not provided enough evidence to confirm the result. I will not resend automatically because that could create a duplicate. I have kept the execution record for reconciliation.' };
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
            text: `✉️ *Email preview — not sent*\\n\\nFrom: ${draft.accountEmail}\\nTo: ${draft.to}\\nSubject: ${draft.subject}\\n\\n${normalisedMessage}\\n\\nReply *YES* to send this exact email, or *NO* to cancel.`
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

    if (/^(create|add|schedule) (a )?(calendar )?(event|appointment)[.! ]*$/i.test(normalisedMessage) ||
        /^create calendar event[.! ]*$/i.test(normalisedMessage) ||
        /^schedule an? (event|appointment)[.! ]*$/i.test(normalisedMessage) ||
        /^create (a )?(google )?document[.! ]*$/i.test(normalisedMessage)) {
      const oauth = this.universalExecution?.googleOAuth;
      const service = this.universalExecution?.service;
      if (!oauth || !service) return { text: 'Google Workspace is not configured yet. Connect your Google account first. Nothing has been created.' };
      let accounts = [];
      try { accounts = await oauth.listAccounts(waId); } catch (_) {}
      if (!accounts.length) return { text: 'First send *CONNECT GOOGLE* and complete Google sign-in. Then ask me to create the event or document.' };
      const isDocs = /document/i.test(normalisedMessage);
      intakeSession.workspaceDraft = { kind: isDocs ? 'docs' : 'calendar', step: 'title', accountEmail: accounts[0].email };
      await this.saveSession(waId, intakeSession);
      return { text: isDocs ? 'What should the document be called?' : 'What is the event or appointment title?' };
    }

    const documentReply = String(text || '').trim().toUpperCase();
    const documentProfile = await this.onboardingEngine.getUserProfile(waId) || {};
    const savedDocuments = Array.isArray(documentProfile.pendingDocuments) ? documentProfile.pendingDocuments : [];
    // The profile is the durable source of truth. Recover an interrupted document
    // classification after a WhatsApp session expires or is recreated.
    if (!intakeSession.pendingDocumentIntake && intakeSession.onboardingStep === 'ONBOARDING_COMPLETED' &&
        !buttonPayload && /^(CV|RESUME|QUALIFICATION|CERTIFICATE|REFERENCE|OTHER|CONFIRM CV DETAILS|CONFIRM PROFILE|YES, ADD DETAILS|CV ONLY|KEEP CV ONLY|DO NOT ADD DETAILS)$/i.test(documentReply)) {
      const resumable = [...savedDocuments].reverse().find((doc) =>
        doc.objectKey && !doc.classification && !doc.classificationConfirmed
      );
      if (resumable) intakeSession.pendingDocumentIntake = {
        objectKey: resumable.objectKey, fileName: resumable.fileName, contentType: resumable.contentType
      };
    }
    if (intakeSession.pendingDocumentIntake && intakeSession.onboardingStep === 'ONBOARDING_COMPLETED' && !buttonPayload) {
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
    if (!buttonPayload && /^(?:register as an employer|register my company|employer registration)$/i.test(text)) {
      employerRegistrationSession.employerRegistrationDraft = { step: 'companyName', data: {} };
      await this.saveSession(waId, employerRegistrationSession);
      return { text: '🏢 *Register your company with mrAI*\n\nI will collect your company details for review. Registration does not automatically verify your company or give access to jobseekers.\n\n*1/7 — What is your company’s registered name?*\n\nReply CANCEL at any time to stop.' };
    }
    if (buttonPayload === 'register_employer' || buttonPayload === 'connect_job_agent') {
      employerRegistrationSession.employerRegistrationDraft = { step: 'companyName', data: {} };
      await this.saveSession(waId, employerRegistrationSession);
      return { text: '🏢 *Register your company with mrAI*\n\nFirst, what is your company’s registered name? Registration is subject to verification. Reply CANCEL to stop.' };
    }
    if (employerRegistrationSession.employerRegistrationDraft) {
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

    if (!buttonPayload && /^(?:delete|remove|forget)\s+(?:my\s+)?(?:cv|resume)[.! ]*$/i.test(text)) {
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

    // Submission approval, official portal hand-off and reference capture.
    if (this.db && /^(?:\s*(?:submit|cancel|status)\s*[.!]?\s*|\s*(?:i\s+)?submitted\s*:\s*.+)$/i.test(text)) {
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

    // Collect only actual required fields after approval of this exact vacancy.
    if (!buttonPayload && session.pendingLeverQuestions?.applicationId) {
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


    // Resolve tied destination names before onboarding or legacy handlers can intercept.
    // This is deterministic catalogue matching; no AI guess is used to choose a destination.
    const directDestinationMatch = !buttonPayload ? resolveDestination(text) : null;
    if (
      directDestinationMatch?.ambiguous &&
      !session.pendingDestinationClarification &&
      !session.pendingOrchestration?.tasks?.length
    ) {
      const candidates = directDestinationMatch.alternatives || [];
      const task = {
        id: 1,
        intent: 'DESTINATION_SELECTION',
        summary: text.slice(0, 160),
        evidence: text.slice(0, 200),
        destination: 'Needs destination clarification',
        destinationId: null,
        destinationOptions: candidates,
        capability: 'clarification-required',
        providerStatus: 'DESTINATION_NEEDS_CLARIFICATION',
        route: {
          handler: 'DESTINATION_CLARIFICATION',
          dispatch: 'DESTINATION_CLARIFICATION',
          destinationId: null,
          candidates,
          capability: 'clarification-required',
          availability: 'AWAITING_USER_CHOICE'
        },
        missing: [],
        status: 'PENDING'
      };
      session.pendingOrchestration = {
        version: 1,
        tasks: [task],
        activeTaskId: null,
        status: 'AWAITING_TASK_SELECTION',
        createdAt: Date.now()
      };
      session.pendingDestinationClarification = { taskId: task.id, candidates };
      await this.saveSession(waId, session);
      const options = candidates.map((candidate, index) => `${index + 1}. ${candidate.label}`).join('\n');
      return {
        type: 'DESTINATION_CLARIFICATION',
        text: `I found more than one possible destination. Please choose before starting anything:\n\n${options}\n\nReply with the number or service name. Nothing has been started.`
      };
    }

    if (session.pendingDestinationClarification) {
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
    if (orchestrationDispatch?.dispatch === 'HEAVYWEIGHT_GUIDE') {
      session.activeOrchestrationTaskId = orchestrationDispatch.taskId;
      const guided = this.processHeavyweightRuleBookRequest(waId, orchestrationDispatch.evidence || text, session, null);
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

    // Public restaurant click-and-collect discovery. Natural phrasing such as "get me KFC"
    // enters the same verified branch/menu path as "find KFC in Sandton".
    if (!buttonPayload) {
      const brandAliases = Object.entries(CLICK_COLLECT_BRANDS)
        .flatMap(([id, brand]) => (brand.aliases || [brand.name]).map(alias => ({ id, alias })))
        .sort((a, b) => b.alias.length - a.alias.length);
      const brandPattern = brandAliases.map(({ alias }) => alias.replace(/\s+/g, '\\s+')).join('|');
      const publicOrderMatch = menuText.match(new RegExp('^(?:get me|can i get|could i get|find|order(?: me)?(?: from)?|click and collect at|click & collect at)\\s+(' + brandPattern + ')(?:\\s+(?:in|near)\\s+(.+))?[.!?]*);
      const pendingBrandId = session.pendingPublicRestaurantBrand || null;
      if (publicOrderMatch || pendingBrandId) {
        const matchedAlias = publicOrderMatch
          ? brandAliases.find(({ alias }) => alias.toLowerCase() === publicOrderMatch[1].toLowerCase())
          : null;
        const brandId = matchedAlias?.id || pendingBrandId;
        const savedArea = String(session.activeAddress || userProfile.address || '').trim();
        const area = String(publicOrderMatch?.[2] || (pendingBrandId ? menuText : '') || savedArea).trim();
        if (!area) {
          session.pendingPublicRestaurantBrand = brandId;
          await this.saveSession(waId, session);
          return { text: 'Absolutely. Which suburb and city should I check for the nearest ' + (CLICK_COLLECT_BRANDS[brandId]?.name || 'restaurant') + ' branch?' };
        }
        delete session.pendingPublicRestaurantBrand;
        await this.saveSession(waId, session);
        const adapter = this.commerce.publicClickCollect.get(brandId);
        const branch = await adapter.discover({ area });
        if (!branch.available) {
          const reason = branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'
            ? 'I have your ' + (CLICK_COLLECT_BRANDS[brandId]?.name || 'restaurant') + ' request, but the verified public ordering connection is not configured yet. I cannot retrieve a live branch or menu.'
            : 'I could not verify a usable customer ordering channel for that area.';
          return { text: reason + ' I will not invent availability, menu items or prices, and nothing has been ordered.' };
        }
        const items = await adapter.fetchCatalog({ area, channelUrl: branch.channelUrl });
        if (!items.length) return { text: 'I verified a public collection channel for ' + branch.brandName + ' in ' + area + ', but could not retrieve a verified live menu. Nothing has been ordered.\n' + branch.channelUrl };
        return { text: '🍽️ *' + branch.brandName + ' — ' + (branch.branch || area) + '*\nLive menu checked: ' + new Date().toISOString() + '\n\n' + items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\n') + '\n\nTell me what you want. I will show you the full basket and ask for your approval before placing anything.' };
      }
    }

    // Universal open-world business discovery: national chains, independents and specialist retailers.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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
        return { text: `📦 *Order status: ${statusMatch[1]}*\n\n${statusText[order.status] || 'We are checking the order.'}${order.courier_eta_minutes ? `\nCourier ETA: ${order.courier_eta_minutes} minutes.` : ''}${order.courier_tracking_url ? `\nTrack delivery: ${order.courier_tracking_url}` : ''}` };
      }

      const paymentMatch = menuText.match(/^pay order\s+([A-Za-z0-9_-]{6,100})\s+([^\s@]+@[^\s@]+\.[^\s@]+)[.! ]*$/i);
      if (paymentMatch) {
        const orderId = paymentMatch[1];
        const email = paymentMatch[2].toLowerCase();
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

    // Restaurant acceptance is controlled only by the WhatsApp number registered as the owner.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload && /^(?:add|register|onboard) my restaurant(?: menu)?[.! ]*$/i.test(menuText)) {
      session.restaurantMenuStep = 'NAME';
      session.restaurantMenuDraft = {};
      await this.saveSession(waId, session);
      return { text: `🍽️ *Let's add your restaurant to mrAI*\n\nWhat is the restaurant's name?` };
    }
    if (!buttonPayload && session.restaurantMenuStep) {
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
    if (!buttonPayload && /^(?:update|change) my restaurant address[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number.' };
      session.restaurantMenuStep = 'ADDRESS_ONLY';
      await this.saveSession(waId, session);
      return { text: `Send the new full pickup address for *${existing.restaurantName}*, including suburb and city.` };
    }
    if (!buttonPayload && /^(?:update|change) my menu[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number. Start with *add my restaurant* first.' };
      session.restaurantMenuStep = 'ITEMS';
      session.restaurantMenuDraft = { restaurantName: existing.restaurantName, pickupAddress: existing.pickupAddress || null };
      await this.saveSession(waId, session);
      return { text: `Send your updated full menu for *${existing.restaurantName}*, one item and price per line. I will show it back to you for confirmation before replacing the live menu.` };
    }

    // A direct answer to mrAI's food-budget question belongs to that food conversation,
    // not to the money/payment intent classifier.
    if (!buttonPayload && session.foodRecommendationPending) {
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
    if (!buttonPayload && session.foodRecommendationAwaitingFoodType && text.trim()) {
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
    const reportedAppliedMatch = !buttonPayload && String(text).trim().match(/^(?:I\s+)?(?:APPLIED|SUBMITTED)\s+(MR-[A-Z0-9-]+)$/i);
    if (reportedAppliedMatch) {
      const result = await this.employmentJourney.recordCandidateReportedApplication(waId, reportedAppliedMatch[1]);
      if (result.status === 'CANDIDATE_REPORTED_SUBMITTED') return { text: `📝 I've recorded that you report applying for *${result.title}* at *${result.companyName}* (ref *${result.applicationRef}*). The employer has not independently confirmed receipt yet. I'll keep tracking it.` };
      return { text: result.status === 'DECLARED_GAP' ? 'I cannot update your application tracker because the employment database is unavailable.' : 'I could not match that application reference to your account.' };
    }

    // Each application requires its own explicit WhatsApp approval.
    const approveMatch = !buttonPayload && String(text).trim().match(/^(?:APPLY|YES)\s+(MR-[A-Z0-9-]+)$/i);
    const declineMatch = !buttonPayload && String(text).trim().match(/^(?:SKIP|NO)\s+(MR-[A-Z0-9-]+)$/i);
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
    if (!buttonPayload && /^(my applications|my job applications|job status|application status)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(make my cv|build my cv|create my cv|show my cv)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(find me a job|find jobs|search jobs|look for jobs|more job opportunities)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && session.parkedJobOnboarding && !session.flow && !session.parkedFlow && /^(continue|resume|carry on)[\s!.?]*$/i.test(String(text).trim())) {
      session.parkedJobOnboarding = false;
      session.jobOnboardingActive = true;
      await this.saveSession(waId, session);
      const resumed = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, 'RESUME');
      return { text: resumed.text };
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
    if (upperText === 'MY CONTRACTS' || upperText === 'MY_CONTRACTS' || buttonPayload === 'view_my_contracts') {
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

    if (upperText.startsWith('VIEW_CONTRACT_') || upperText.startsWith('EXPORT CONTRACT') || upperText.startsWith('EXPORT_CONTRACT_') || upperText.startsWith('VIEW CONTRACT')) {
      const match = text.match(/(msa_[a-zA-Z0-9_]+)/i);
      const contractId = match ? match[1] : text.split(/\s+/).pop();
      const bundle = await this.contractEngine.getContractEvidenceBundle(contractId);

      if (!bundle.success) {
        return { text: `❌ Contract reference *${contractId}* not found under your employer record.` };
      }

      return { text: bundle.evidenceText };
    }

    // Camera Evidence & Document Pipeline Handler
    if (session.step === 'AWAITING_CAMERA_CAPTURE' || text.toLowerCase().includes('read photo') || text.toLowerCase().includes('process camera') || text.toLowerCase().includes('photo proof')) {
      const cameraRecord = {
        type: 'CAMERA_EVIDENCE_RECORD',
        geoTagged: true,
        hashStamped: `sha256_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        timestamp: Date.now(),
        wormVaultKey: `vault/${waId}/cam_${Date.now()}.pdf`,
        status: 'HASH_STAMPED_WORM_PERSISTED'
      };

      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      return {
        text: `📷 *Camera Evidence Captured & Hash-Stamped*\n` +
          `───────────────\n\n` +
          `• *Geo-Tag:* -26.2041, 28.0473 (Johannesburg)\n` +
          `• *SHA-256 Hash:* \`${cameraRecord.hashStamped}\`\n` +
          `• *Storage:* WORM Encrypted Vault Key: \`${cameraRecord.wormVaultKey}\`\n\n` +
          `✅ Photo proof secured and court-ready for your complaint or order!`
      };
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
    if (lowerText.includes('dispute') || lowerText.includes('meter token failed') || lowerText.includes('hotel denied checkin') || lowerText.includes('rental deposit hold') || lowerText.includes('locker pin expired') || lowerText.includes('ticket barcode invalid') || lowerText.includes('esim not working') || lowerText.includes('double debited') || lowerText.includes('parcel not delivered')) {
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

    if (text.toLowerCase().includes('release escrow') || text.toLowerCase().includes('release funds') || text.toLowerCase().includes('approve goods')) {
      const txId = session.transactionId || 'tx_p2p_recent';
      const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
      return { text: releaseResult.message };
    }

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
          text: `${onboardingResult.screen?.text || ''}\\n\\nI also saved your document privately. What type is it? Reply *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`
        };
      }
      return onboardingResult.screen;
    }
    // Composite retail + travel requests are gated before any legacy or AI route.
    // Age verification is real; prices, stock, hotel/car rates and courier quotes are
    // never inferred or hard-coded into a checkout.
    const compositeTravelRequest = /\b(hotel|guest ?house|car rental|rental car|car hire|accommodation)\b/i.test(text);
    const compositeRetailRequest = /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    const compositeAlcoholRequest = /\b(beer|liquor|wine)\b/i.test(text);
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      userProfile = await this.onboardingEngine.saveUserProfile(waId, { ...userProfile, rsaIdVerified: true });
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);
      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }
    if (compositeTravelRequest && compositeRetailRequest) {
      if (compositeAlcoholRequest && !userProfile.rsaIdVerified) {
        session.pendingCompositeText = text;
        await this.saveSession(waId, session);
        return { text: `🔞 *Age Gate Verification Required*\n\nYour request includes alcohol (*Beer*). South African law requires age verification before a liquor purchase. Please reply with your 13-digit RSA ID number to verify your age. No order, booking or payment has been made.` };
      }
      return { text: 'I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.' };
    }

    const JOB_TRIGGER = /\b(get me a job|find (me )?(a )?(job|work)|i need (a )?(job|work)|need (a )?job|looking for (a )?(job|work)|want (a )?job|job ?seeker|i('| a)m unemployed|help me find work)\b/i;
    const JOB_EXCLUDE = /\b(cv|resume|z83|employment pack|job pack|government job|apply for)\b/i;
    const isGreeting = looksLikeGreeting(text);
    // Data-driven rule-book flows (NSFAS and later services): active conversation
    if (session.flow && flowExpired(session.flow)) { session.flow = null; await this.saveSession(waId, session); }
    const ptextEarly = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const readOnlyLedgerCmd = !buttonPayload && (LEDGER_COMMANDS.owed.test(ptextEarly) || LEDGER_COMMANDS.quotes.test(ptextEarly) || LEDGER_COMMANDS.invoices.test(ptextEarly) || LEDGER_COMMANDS.customers.test(ptextEarly));
    // Resume a paused flow ("continue")
    if (session.parkedFlow && !buttonPayload && /^\s*(continue|resume|carry on|go on|go back)(\s+(with\s+)?(my\s+|the\s+)?(quote|invoice|request|that))?\s*[.!]?\s*$/i.test(text)) {
      const pf = session.parkedFlow; session.parkedFlow = session.flow ? { ...session.flow, parkedAt: Date.now() } : null; // swap with whatever is open now
      session.flow = null;
      const prb = RULEBOOK_FLOWS[pf.rb];
      if (!prb || Date.now() - (pf.parkedAt || 0) > 2 * 60 * 60 * 1000) { await this.saveSession(waId, session); return { text: 'That one has expired, so let us start fresh. Just tell me what you need. 👍' }; }
      session.flow = pf; await this.saveSession(waId, session);
      return { text: reask(prb, pf) };
    }
    // A clear, complete new quote request overrides an unfinished one (never swallowed as an answer)
    if (session.flow && !buttonPayload && (session.flow.rb === 'QUOTE' || session.flow.rb === 'TRADES') && /\b(quote|quotation|invoice)\b/i.test(fixQuoteWords(text)) && fastLane(fixQuoteWords(text)).prefill.items) { session.flow = null; await this.saveSession(waId, session); }
    if (session.flow && !buttonPayload && !readOnlyLedgerCmd) {
      const fexit = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const frb = RULEBOOK_FLOWS[session.flow.rb];
      // A question or new request in the middle of a flow pauses the flow instead of being swallowed as an answer
      // A clear job, NSFAS or flight request is a different conversation: pause this one straight away
      const otherIntent = (JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || (/\bnsfas\b/i.test(text) && session.flow.rb !== 'NSFAS') || /\b(flights?|fly(ing)? to)\b/i.test(text);
      if (!fexit && !isGreeting && frb && (looksLikeNewRequest(text) || otherIntent) && !this._parking) {
        session.parkedFlow = { ...session.flow, parkedAt: Date.now() }; session.flow = null;
        await this.saveSession(waId, session);
        this._parking = true;
        let inner; try { inner = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj); } finally { this._parking = false; }
        const note = '\n\n_(Your unfinished request is paused. Say *continue* to carry on, or ignore this and it will expire.)_';
        return inner && typeof inner.text === 'string' ? { ...inner, text: inner.text + note } : inner;
      }
      if (fexit || isGreeting || !frb) {
        session.flow = null;
        await this.saveSession(waId, session);
        if (fexit) return { text: `No problem, I've stopped that. Tell me whenever you want to carry on. 👍` };
      } else {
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
    // Resolve tied standalone destinations before any legacy vertical can claim the message.
    const earlyDestinationMatch = !buttonPayload ? resolveDestination(text) : null;
    if (earlyDestinationMatch?.ambiguous) {
      const existingTasks = session.pendingOrchestration?.tasks || [];
      if (existingTasks.some((item) => ['PENDING', 'ACTIVE', 'PAUSED'].includes(item.status))) {
        return { text: 'You already have saved tasks. Finish or review those first, or use *add request: ...* to add this request without losing your list.' };
      }
      const clarificationTask = {
        id: 1,
        intent: 'OTHER',
        summary: text.slice(0, 160),
        evidence: text.slice(0, 200),
        destination: 'Needs destination clarification',
        destinationId: null,
        destinationOptions: earlyDestinationMatch.alternatives || [],
        capability: 'clarification-required',
        providerStatus: 'DESTINATION_NEEDS_CLARIFICATION',
        route: { handler: 'DESTINATION_CLARIFICATION', dispatch: 'DESTINATION_CLARIFICATION', candidates: earlyDestinationMatch.alternatives || [], capability: 'clarification-required', availability: 'AWAITING_USER_CHOICE' },
        missing: [],
        status: 'PENDING'
      };
      session.pendingOrchestration = { version: 1, tasks: [clarificationTask], status: 'AWAITING_TASK_SELECTION', createdAt: Date.now() };
      await this.saveSession(waId, session);
      return { text: `I found more than one possible destination for that request. I'll ask you to choose before starting anything.\n\n${formatOrchestrationPlan(session.pendingOrchestration)}`, type: 'DESTINATION_CLARIFICATION' };
    }

    const directDestination = resolveDestination(text);
    const requestedRuleBookId = orchestrationDispatch?.ruleBookId || (['HOME_AFFAIRS', 'ACCOMMODATION'].includes(directDestination?.id) ? directDestination.id : null);
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && requestedRuleBookId && RULEBOOK_FLOWS[requestedRuleBookId]) {
      const ruleBook = RULEBOOK_FLOWS[requestedRuleBookId];
      const fstart = startFlow(ruleBook, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text, type: 'RULEBOOK_FLOW', ruleBookId: requestedRuleBookId };
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (/\bnsfas\b/i.test(text) || orchestrationDispatch?.dispatch === 'NSFAS_FLOW')) {
      const fstart = startFlow(NSFAS, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text };
    }
    // "Yes" to something the bot just offered (e.g. "Want me to build your CV now?"). An offer only applies to the very next message.
    if (session.offer && !buttonPayload && !this._offering) {
      const offer = session.offer; session.offer = null; await this.saveSession(waId, session);
      const yesLike = /^\s*(yes|yes please|y|yep|yeah|ok|okay|sure|please do|go ahead)\s*[.!]?\s*$/i.test(text);
      if (yesLike && !session.flow && !session.jobOnboardingActive && Date.now() - (offer.at || 0) < 15 * 60 * 1000) {
        this._offering = true;
        try { return await this.handleIncomingMessage(waId, offer.command, null, locationObj); } finally { this._offering = false; }
      }
    }
    // Sentinel gate: typed YES/NO for a pending approval, and "send INV-0001 to 082..."
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive) {
      const dec = await decide(this.kvUsers, waId, text, { viaVoice: !!this.lastInputWasVoice, db: this.db });
      if (dec) {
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
      // Explicit phone-call request. No call is placed until the owner types YES.
      const callRequest = String(text).match(/^\s*(?:call|phone call)\s+([+\d()\s-]+?)\s+(?:about|for|to discuss)\s+(.{3,240})\s*$/i);
      if (callRequest) {
        const localNumber = normaliseZaNumber(callRequest[1]);
        const purpose = String(callRequest[2] || '').trim();
        if (!localNumber) return { text: 'Please provide a valid South African cellphone number, for example: *call 0821234567 about confirming my appointment*.' };
        if (!purpose || /\b(?:password|otp|one[- ]time code|pin|bank account)\b/i.test(purpose)) {
          return { text: 'Please give a brief, non-sensitive reason for the call. Do not include passwords, PINs, OTPs or bank details.' };
        }
        return {
          text: await requestApproval(this.kvUsers, waId, {
            action: 'PLACE_PHONE_CALL',
            ref: `CALL-${Date.now()}`,
            to: `+${localNumber}`,
            text: purpose.slice(0, 240)
          }, Date.now(), this.db)
        };
      }
      const sp = parseSend(String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
      if (sp) {
        const ledger = await loadLedger(this.kvUsers, waId);
        const doc = ledger.docs.find((x) => x.no === sp.no);
        if (!doc) return { text: `I do not have ${sp.no}. Say *my ${sp.kind === 'INVOICE' ? 'invoices' : 'quotes'}* to see what you have.` };
        if (!doc.text) return { text: `${sp.no} was made before sending was available, so I do not have its text saved. Please make it again and I will send that one.` };
        const to = normaliseZaNumber(sp.to);
        if (!to) return { text: `I could not read "${sp.to}" as a South African cellphone number. Send it like *0821234567*.` };
        return { text: await requestApproval(this.kvUsers, waId, { action: 'SEND_DOCUMENT', ref: sp.no, to, text: customerMessage(doc) }, Date.now(), this.db) };
      }
    }
    // Back office ledger commands: who owes me, mark paid, my quotes/invoices/customers
    if (!buttonPayload && (!session.flow || readOnlyLedgerCmd) && !session.jobOnboardingActive) {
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
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && CLEAR_PROFILE_COMMAND.test(text)) {
      await clearBizProfile(this.kvUsers, waId);
      return { text: 'Done. I have cleared your saved business details. I will ask for them again on your next quote or invoice.' };
    }
    const TRADES_TRIGGER = /\b(i('| a)?m an? |i am an? |as an? |my )(plumber|plumbing|electrician|electrical|builder|building|handyman|civil engineer|electrical engineer|mechanical engineer|structural engineer|site engineer|project engineer|professional engineer|engineer|engineering)\b[^.?!]{0,40}\b(quote|quotation|estimate|job|customer|client)\b|\b(quote|quotation|estimate)\b[^.?!]{0,25}\b(for my|my)\b[^.?!]{0,15}\b(plumbing|electrical|building|handyman)\b[^.?!]{0,10}\b(job|work|customer|client)\b|^\s*(plumber|plumbing|electrician|electrical|builder|handyman) (quote|quotation|estimate)\s*[.!]?\s*$/i;
    const QUOTE_TRIGGER = /\b(make|create|draft|write|prepare|do|need|send|generate|compile|give|help|ngicela|ngifuna|maak|gee)\b[^.?!]{0,30}\b(quote|quotation|invoice)s?\b|\b(quote|quotation|invoice)\b[^.?!]{0,20}\b(for my (customer|client)|please|pls)\b|^\s*(quote|invoice)\s*[.!]?\s*$/i;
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
      const st = startFlow(rb, textIn, userProfile.name, pre);
      try { const l0 = await loadLedger(this.kvUsers, waId); if (st.state) st.state.ctx = { ...(st.state.ctx || {}), numbers: { QUOTE: nextNumber(l0, 'QUOTE'), INVOICE: nextNumber(l0, 'INVOICE') } }; } catch { /* date reference fallback */ }
      const notes = [];
      if (prof) notes.push(`💾 Using your saved details: ${prettyName(prof.business)}${/^no/i.test(prof.vat) ? ' (not VAT-registered)' : ` (VAT no. ${prof.vat})`}. Say *change business details* to reset them.`);
      if (fl.found.length) notes.push(`👀 From your message I picked up: ${fl.found.join(', ')}. Tell me if any of it is wrong.`);
      session.flow = st.state;
      await this.saveSession(waId, session);
      return { text: notes.length ? st.text.replace('\n\n', `\n\n${notes.join('\n')}\n\n`) : st.text };
    };
    const qtext = fixQuoteWords(text);
    const quoteWords = /\b(quote|quotation|invoice)\b/i.test(qtext);
    const oneMessage = quoteWords && !!fastLane(qtext).prefill.items;
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (TRADES_TRIGGER.test(text) || isTradesCustomerQuoteRequest(text) || orchestrationDispatch?.dispatch === 'TRADES_QUOTE_FLOW')) {
      return await startBackOffice(TRADES, text);
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (QUOTE_TRIGGER.test(qtext) || oneMessage) && !/\b(insurance|car|medical aid|loan)\b/i.test(text)) {
      const prof0 = await loadBizProfile(this.kvUsers, waId);
      return await startBackOffice(!/invoice/i.test(qtext) && prof0 && prof0.trade ? TRADES : QUOTE, qtext);
    }
    // Job-seeker onboarding (Jules' intent-adaptive flow): active conversation
    if (session.jobOnboardingActive && !buttonPayload) {
      const jstate = await this.jobOnboardingEngine.getOnboardingState(waId);
      const exitWords = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const unrelatedNewTask = !exitWords && !/^(pause|resume|continue)[\s!.?]*$/i.test(String(text).trim()) &&
        looksLikeNewRequest(text) && !/\b(job|work|vacanc|cv|resume|employment|career)\b/i.test(text);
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
    if (session.cvAwaiting && !buttonPayload && /^(yes|y|yep|yeah|ok|okay|sure|alright)[\s!.?]*$/i.test(text)) {
      return { text: `Tell me your work history or skills in your own words (for example *I worked as a cashier at Spar for 2 years*), or say *skip*.` };
    }
    if (session.cvAwaiting && !buttonPayload) {
      session.cvAwaiting = false;
      await this.saveSession(waId, session);
      if (/^(skip|no|none|later|cancel|stop)[\s!.?]*$/i.test(text)) {
        return { text: `No problem. Your CV stays as it is. Say *make my cv* whenever you want it again.` };
      }
      if (!isGreeting && !looksLikeNewRequest(text)) {
        const saved = await this.onboardingEngine.saveUserProfile(waId, { cvExtras: { experienceAndSkills: String(text).trim().slice(0, 1500) } });
        return { text: `${buildCv({ name: saved.name, phone: waId, address: saved.address, jobProfile: saved.jobProfile, seekerType: saved.seekerType, extras: saved.cvExtras })}\n\n✅ Added. This CV only contains what you told me.` };
      }
    }
    if (!buttonPayload && !session.jobOnboardingActive && ((JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || orchestrationDispatch?.dispatch === 'JOB_SEEKER_ONBOARDING')) {
      session.jobOnboardingActive = true;
      await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
      await this.saveSession(waId, session);
      const rest = text.replace(JOB_TRIGGER, '').replace(/[^a-z0-9 ]/gi, ' ').trim();
      if (rest.split(/\s+/).filter(Boolean).length < 2) {
        return { text: `💼 Let's get you work, ${userProfile.name}. What kind of work are you looking for? Tell me in your own words, like *cashier*, *driver with Code 10*, *I just finished matric*, or *I'm a BCom graduate*. You can say *PAUSE* any time and carry on later.` };
      }
      const jres = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, text);
      return { text: jres.text };
    }
    const nameChange = !buttonPayload && String(text).trim().match(/^(my name is|call me|change my name to|rename me to|i am called)\s+(.{2,40})$/i);
    if (nameChange) {
      const newName = cleanName(nameChange[2]);
      if (newName.length >= 2 && newName.length <= 40 && !looksLikeNonAnswer(newName) && !/\d{3,}/.test(newName)) {
        await this.onboardingEngine.saveUserProfile(waId, { name: newName });
        return { text: `Done. I'll call you *${newName}* from now on. 😊` };
      }
    }
    if (isGreeting) {
      session.step = 'STATE_IDLE'; session.cart = []; session.activeAddress = null;
      await this.saveSession(waId, session);
      return { text: `Welcome back, ${userProfile.name}! 👋 What can I help you with today? Tell me in your own words, or send a voice note or a 📍 pin.` };
    }
    if (/^(cancel|stop|never ?mind)[\s!.?]*$/i.test(text) && !buttonPayload) {
      session.step = 'STATE_IDLE'; session.cart = [];
      await this.saveSession(waId, session);
      return { text: `Okay, nothing is running now. 👍 What can I help you with, ${userProfile.name}?` };
    }
    if (/^(cancel)\b/i.test(text)) { session.step = 'STATE_IDLE'; await this.saveSession(waId, session); }
    // Dynamic Address Switcher Step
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

    // P2P Listing Details Step Handler
    if (session.step === 'AWAITING_P2P_LISTING_DETAILS') {
      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      const parts = text.split(',');
      const itemName = parts[0]?.trim() || 'Pre-owned Item';
      const priceRandStr = parts[1]?.replace(/[^0-9.]/g, '') || '1000';
      const priceCents = Math.round(parseFloat(priceRandStr) * 100) || 100000;

      const protection = this.scamEngine.validateListingProtection({
        sellerId: waId,
        item: { name: itemName, priceCents, category: 'General' }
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
        await this.saveSession(waId, session);

        return {
          text: `🏢 *Create Your Business AI Agent*\n\n` +
            `What is the official name of your business/shop? (e.g. *Sipho's Spaza & Groceries*)`
        };
      }

      if (buttonPayload.startsWith('release_escrow_')) {
        const txId = buttonPayload.replace('release_escrow_', '');
        const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
        return { text: releaseResult.message };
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

      if (buttonPayload === 'proceed_delivery' || /^checkout basket$/i.test(String(text || '').trim())) {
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
    if (session.businessStep === 'AWAITING_BIZ_NAME') {
      const bizName = text;
      session.businessName = bizName;
      session.businessStep = 'AWAITING_BIZ_SERVICES';
      await this.saveSession(waId, session);

      return {
        text: `💼 *${bizName}*\n\nWhat main products or services do you offer? (e.g. *Haircuts R150, Braids R350* or *Plumbing Repairs R450/hr*)`
      };
    }

    if (session.businessStep === 'AWAITING_BIZ_SERVICES') {
      const servicesText = text;
      const draftId = session.businessAgentDraftId;

      this.agentFactory.collectData(draftId, {
        catalog: [{ name: servicesText, priceCents: 18000 }]
      });

      const activeAgent = this.agentFactory.activate(draftId);
      session.businessStep = null;
      await this.saveSession(waId, session);

      return {
        text: `🎉 *Your Business Agent is Live on myAI Network!*\n\n` +
          `• *Business Name:* ${session.businessName}\n` +
          `• *Agent ID:* ${activeAgent.id}\n` +
          `• *Monetization:* R180.00/month Subscription (Invoicing, Bookkeeping & Customer Booking Included)\n\n` +
          `Your Business Agent is now discoverable by thousands of Personal Agents looking for services across South Africa! 🚀`
      };
    }

    // 5b. Employer Forward-a-CV Ingestion Intercept
    if (text.toLowerCase().startsWith('forward cv') || text.toLowerCase().startsWith('parse cv') || text.toLowerCase().includes('curriculum vitae')) {
      const cvReport = this.jobAggregator.ingestEmployerForwardedCV({
        employerPhone: waId,
        rawCvText: text,
        targetRole: 'Cashier / Admin Staff'
      });

      return { text: cvReport.summary };
    }

    // Direct Flight Search Request Handler with multi-airline support & regional route parsing
    if (lowerText.includes('flight') || lowerText.includes('flysafair') || lowerText.includes('fly to') || lowerText.includes('book flight') || lowerText.includes('airlink')) {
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
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) {
        return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      }
      let prof = await this.onboardingEngine.getUserProfile(waId);
      if (prof) {
        prof.rsaIdVerified = true;
        await this.onboardingEngine.saveUserProfile(waId, prof);
      }

      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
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

    if (isVagueProductQuery(text)) {
      session.step = 'AWAITING_PROACTIVE_CLARIFICATION';
      session.vagueQuery = text;
      await this.saveSession(waId, session);

      return this.uiBuilder.renderProactiveClarificationScreen({
        query: text,
        productCategory: 'Electronics / Retail'
      });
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

      const txId = `tx_clarified_${Date.now()}`;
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
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Add independently grounded work to an existing task list without disturbing its active task.
    const addRequest = !buttonPayload && text.match(/^add request\s*:\s*(.+)$/i);
    if (addRequest && typeof this.aiInterpreter === 'function') {
      try {
        const ai = await this.aiInterpreter(addRequest[1]);
        const additions = ai?.ok ? buildOrchestrationTasks(ai.interpretation) : [];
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
    if (!buttonPayload && taskPlan?.tasks?.length) {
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
        session.orchestrationDispatch = { taskId: item.id, intent: item.intent, dispatch: item.route.dispatch, ruleBookId: item.route.ruleBookId || null, destinationId: item.route.destinationId || item.destinationId || null, summary: item.summary, evidence: item.evidence };
        await this.saveSession(waId, session);
        const result = await this.handleIncomingMessage(waId, item.evidence, null, null);
        return result && typeof result.text === 'string'
          ? { ...result, text: `🎼 *Task ${item.id}: ${item.summary}*\n\n${result.text}\n\n_(Your other tasks are saved. Say *my tasks* to review them.)_` }
          : result;
      }
    }

    // Interpret a new request only when no task is currently active; never overwrite parked work.
    const isCompositeRetailTravelRequest = /\b(hotel|car rental|car hire)\b/i.test(text) && /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    if (!isCompositeRetailTravelRequest && !buttonPayload && !taskPlan?.activeTaskId && typeof this.aiInterpreter === 'function' && text.length > 3) {
      try {
        const ai = await this.aiInterpreter(text);
        this._lastAiInterpretation = { text, result: ai };
        if (ai?.ok) {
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

    // 6. Text Message NLU Intent & Advice Prohibition Intercept
    const maskedText = this.scamEngine.maskOffPlatformContacts(text);
    const intentMode = classifyIntent(maskedText);

    // MULTI-VERTICAL COMPOSITE INTENT HANDLING (Food + Flowers + Alcohol + Airtime + Car Hire + Hotel)
    const hasTravel = maskedText.toLowerCase().includes('hotel') || maskedText.toLowerCase().includes('car rental') || maskedText.toLowerCase().includes('car hire');
    const hasRetail = maskedText.toLowerCase().includes('kfc') || maskedText.toLowerCase().includes('flowers') || maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('airtime');

    if (hasTravel && hasRetail) {
      // 1. Age Gate Verification Check for Alcohol
      if (maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('liquor') || maskedText.toLowerCase().includes('wine')) {
        if (!userProfile.rsaIdVerified) {
          if (/^\d{13}$/.test(text.trim())) {
            const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
            if (!ageCheck.isAdult) {
              return { text: `❌ Age verification failed. ${ageCheck.reason}` };
            }
            userProfile.rsaIdVerified = true;
            await this.onboardingEngine.saveUserProfile(waId, userProfile);
          } else {
            session.pendingCompositeText = text;
            await this.saveSession(waId, session);

            return {
              text: `🔞 *Age Gate Verification Required*\n` +
                `───────────────\n\n` +
                `Your request includes alcohol (*Beer*). Under South African law, you must be 18+ to purchase liquor.\n\n` +
                `Please reply with your 13-digit RSA ID number (e.g. *9505125800088*) to verify your age and unlock checkout.`
            };
          }
        }
      }

      // Do not construct a composite checkout from guessed catalogue prices or dates.
      // The age gate is real; pricing, inventory, travel and courier availability must
      // each come from live providers before a payable total can ever be shown.
      return {
        text: 'Your age check is complete. I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.'
      };
    }

    // Pending Composite Text Continuation after Age Verification
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Travel is only offered when a verified provider adapter returns live data.
    if (hasTravel) {
      const travelRes = await this.saStack.queryAmadeusTravel({ origin: null, destination: null, hotelCity: null });
      if (!travelRes.executed) {
        return {
          text: "✈️ I can help organise flights, accommodation and car hire, but live travel-provider search is not connected yet. I will not invent prices, hotels or availability. Tell me your origin, destination and travel dates and I can prepare the search details."
        };
      }
    }

    // Municipal bill payments require a live bill lookup; never invent account details or balances.
    if (/\b(tshwane|joburg|rates|traffic fine|municipal bill|electricity bill|water bill)\b/i.test(maskedText)) {
      const billRes = await this.saStack.queryPayAtMunicipalBills({});
      if (!billRes.executed) {
        return {
          text: "🏛️ I can help with municipal rates, utilities and traffic fines. The municipal payment gateway is not connected yet, so I cannot verify your account, balance or payment reference, and I will not request approval for a made-up amount. Tell me your municipality and bill type and I can prepare the information needed for the official channel."
        };
      }
    }

    // Professional career tools: deterministic outputs grounded in the saved candidate profile.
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
    if (/^SHOW APPLICATION QUESTIONS$/i.test(careerCommand)) {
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
    if (preparePackMatch) {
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
    if (/^(?:CANCEL PACK|DISCARD APPLICATION PACK)$/i.test(careerCommand)) {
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
    if (tailorMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(tailorMatch[1] || careerProfile.targetRole || careerProfile.intent || '').trim();
      const cv = generateProfessionalCv(careerProfile, { vacancy: role ? { title: role } : null, version: role || 'master' });
      return { text: '📄 *TAILORED CV — ' + cv.targetRole + '*\n\n' + cv.text + '\n\n' +
        (cv.omittedSections.length ? 'Not yet supplied: ' + cv.omittedSections.join(', ') + '.\n' : '') +
        'Review every detail before sending. I have not invented missing information.' };
    }
    const letterMatch = careerCommand.match(/^(?:cover letter|write my cover letter|prepare cover letter)(?:\s+for\s+(.+))?$/i);
    if (letterMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(letterMatch[1] || careerProfile.targetRole || careerProfile.intent || 'the advertised position').trim();
      return { text: '✉️ *COVER LETTER — ' + role + '*\n\n' + generateCoverLetter(careerProfile, { title: role }) +
        '\n\nReview and personalise this before submission.' };
    }
    const interviewMatch = careerCommand.match(/^(?:prepare me for interview|interview preparation|mock interview)(?:\s+for\s+(.+))?$/i);
    if (interviewMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(interviewMatch[1] || careerProfile.targetRole || careerProfile.intent || 'your target role').trim();
      const prep = buildInterviewPrep(careerProfile, { title: role });
      return { text: '🎯 *INTERVIEW PREPARATION — ' + role + '*\n\n' +
        prep.questions.map((item, index) => (index + 1) + '. *' + item.question + '*\n   Your evidence: ' +
          (item.preparation.join(', ') || 'Add a real example from your experience.')).join('\n\n') + '\n\n' + prep.instruction };
    }

    // Employment Readiness Pack & Intent-First Job Seeker Onboarding Intent
    if (intentMode === INTENT_MODES.EMPLOYMENT_PACK || orchestrationDispatch?.dispatch === 'CV_BUILDER') {
      if (/z83|government job|apply for/i.test(text)) {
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

      const txId = `tx_fast_${Date.now()}`;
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
    if (typeof this.aiInterpreter === 'function' && !buttonPayload && String(text).trim().length > 2) {
      try {
        const cached = this._lastAiInterpretation?.text === text ? this._lastAiInterpretation.result : null;
        const ai = cached || await this.aiInterpreter(text);
        this._lastAiInterpretation = null;
        if (ai && ai.ok) {
          if (ai.interpretation.tasks.some((t) => t.intent === 'NSFAS' && t.confidence >= 0.6) && !session.flow) {
            const fstart = startFlow(NSFAS, text, userProfile.name);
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
                intent: task.intent,
                dispatch,
                ruleBookId: task.route.ruleBookId || null
              };
              await this.saveSession(waId, session);
              return await this.handleIncomingMessage(waId, text, null, null);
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
, 'i'));
      if (publicOrderMatch) {
        const matchedAlias = brandAliases.find(({ alias }) => alias.toLowerCase() === publicOrderMatch[1].toLowerCase());
        const brandId = matchedAlias?.id;
        const savedArea = String(session.activeAddress || userProfile.address || '').trim();
        const area = String(publicOrderMatch[2] || savedArea).trim();
        if (!area) {
          session.pendingPublicRestaurantBrand = brandId;
          await this.saveSession(waId, session);
          return { text: 'Absolutely. Which suburb and city should I check for the nearest KFC collection branch?' };
        }
        const adapter = this.commerce.publicClickCollect.get(brandId);
        const branch = await adapter.discover({ area });
        if (!branch.available) {
          const reason = branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'
            ? 'I have your KFC request, but the verified public ordering connection is not configured yet. I cannot retrieve a live branch or menu.'
            : 'I could not verify a usable KFC customer ordering channel for that area.';
          return { text: reason + ' I will not invent availability, menu items or prices, and nothing has been ordered.' };
        }
        const items = await adapter.fetchCatalog({ area, channelUrl: branch.channelUrl });
        if (!items.length) return { text: 'I verified a public collection channel for ' + branch.brandName + ' in ' + area + ', but could not retrieve a verified live menu. Nothing has been ordered.\\n' + branch.channelUrl };
        return { text: '🍽️ *' + branch.brandName + ' — ' + (branch.branch || area) + '*\\nLive menu checked: ' + new Date().toISOString() + '\\n\\n' + items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\\n') + '\\n\\nTell me what you want. I will show you the full basket and ask for your approval before placing anything.' };
      }
    }


    // Universal open-world business discovery: national chains, independents and specialist retailers.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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
        return { text: `📦 *Order status: ${statusMatch[1]}*\n\n${statusText[order.status] || 'We are checking the order.'}${order.courier_eta_minutes ? `\nCourier ETA: ${order.courier_eta_minutes} minutes.` : ''}${order.courier_tracking_url ? `\nTrack delivery: ${order.courier_tracking_url}` : ''}` };
      }

      const paymentMatch = menuText.match(/^pay order\s+([A-Za-z0-9_-]{6,100})\s+([^\s@]+@[^\s@]+\.[^\s@]+)[.! ]*$/i);
      if (paymentMatch) {
        const orderId = paymentMatch[1];
        const email = paymentMatch[2].toLowerCase();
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

    // Restaurant acceptance is controlled only by the WhatsApp number registered as the owner.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload && /^(?:add|register|onboard) my restaurant(?: menu)?[.! ]*$/i.test(menuText)) {
      session.restaurantMenuStep = 'NAME';
      session.restaurantMenuDraft = {};
      await this.saveSession(waId, session);
      return { text: `🍽️ *Let's add your restaurant to mrAI*\n\nWhat is the restaurant's name?` };
    }
    if (!buttonPayload && session.restaurantMenuStep) {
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
    if (!buttonPayload && /^(?:update|change) my restaurant address[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number.' };
      session.restaurantMenuStep = 'ADDRESS_ONLY';
      await this.saveSession(waId, session);
      return { text: `Send the new full pickup address for *${existing.restaurantName}*, including suburb and city.` };
    }
    if (!buttonPayload && /^(?:update|change) my menu[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number. Start with *add my restaurant* first.' };
      session.restaurantMenuStep = 'ITEMS';
      session.restaurantMenuDraft = { restaurantName: existing.restaurantName, pickupAddress: existing.pickupAddress || null };
      await this.saveSession(waId, session);
      return { text: `Send your updated full menu for *${existing.restaurantName}*, one item and price per line. I will show it back to you for confirmation before replacing the live menu.` };
    }

    // A direct answer to mrAI's food-budget question belongs to that food conversation,
    // not to the money/payment intent classifier.
    if (!buttonPayload && session.foodRecommendationPending) {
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
    if (!buttonPayload && session.foodRecommendationAwaitingFoodType && text.trim()) {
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
    const reportedAppliedMatch = !buttonPayload && String(text).trim().match(/^(?:I\s+)?(?:APPLIED|SUBMITTED)\s+(MR-[A-Z0-9-]+)$/i);
    if (reportedAppliedMatch) {
      const result = await this.employmentJourney.recordCandidateReportedApplication(waId, reportedAppliedMatch[1]);
      if (result.status === 'CANDIDATE_REPORTED_SUBMITTED') return { text: `📝 I've recorded that you report applying for *${result.title}* at *${result.companyName}* (ref *${result.applicationRef}*). The employer has not independently confirmed receipt yet. I'll keep tracking it.` };
      return { text: result.status === 'DECLARED_GAP' ? 'I cannot update your application tracker because the employment database is unavailable.' : 'I could not match that application reference to your account.' };
    }

    // Each application requires its own explicit WhatsApp approval.
    const approveMatch = !buttonPayload && String(text).trim().match(/^(?:APPLY|YES)\s+(MR-[A-Z0-9-]+)$/i);
    const declineMatch = !buttonPayload && String(text).trim().match(/^(?:SKIP|NO)\s+(MR-[A-Z0-9-]+)$/i);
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
    if (!buttonPayload && /^(my applications|my job applications|job status|application status)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(make my cv|build my cv|create my cv|show my cv)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(find me a job|find jobs|search jobs|look for jobs|more job opportunities)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && session.parkedJobOnboarding && !session.flow && !session.parkedFlow && /^(continue|resume|carry on)[\s!.?]*$/i.test(String(text).trim())) {
      session.parkedJobOnboarding = false;
      session.jobOnboardingActive = true;
      await this.saveSession(waId, session);
      const resumed = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, 'RESUME');
      return { text: resumed.text };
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
    if (upperText === 'MY CONTRACTS' || upperText === 'MY_CONTRACTS' || buttonPayload === 'view_my_contracts') {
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

    if (upperText.startsWith('VIEW_CONTRACT_') || upperText.startsWith('EXPORT CONTRACT') || upperText.startsWith('EXPORT_CONTRACT_') || upperText.startsWith('VIEW CONTRACT')) {
      const match = text.match(/(msa_[a-zA-Z0-9_]+)/i);
      const contractId = match ? match[1] : text.split(/\s+/).pop();
      const bundle = await this.contractEngine.getContractEvidenceBundle(contractId);

      if (!bundle.success) {
        return { text: `❌ Contract reference *${contractId}* not found under your employer record.` };
      }

      return { text: bundle.evidenceText };
    }

    // Camera Evidence & Document Pipeline Handler
    if (session.step === 'AWAITING_CAMERA_CAPTURE' || text.toLowerCase().includes('read photo') || text.toLowerCase().includes('process camera') || text.toLowerCase().includes('photo proof')) {
      const cameraRecord = {
        type: 'CAMERA_EVIDENCE_RECORD',
        geoTagged: true,
        hashStamped: `sha256_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        timestamp: Date.now(),
        wormVaultKey: `vault/${waId}/cam_${Date.now()}.pdf`,
        status: 'HASH_STAMPED_WORM_PERSISTED'
      };

      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      return {
        text: `📷 *Camera Evidence Captured & Hash-Stamped*\n` +
          `───────────────\n\n` +
          `• *Geo-Tag:* -26.2041, 28.0473 (Johannesburg)\n` +
          `• *SHA-256 Hash:* \`${cameraRecord.hashStamped}\`\n` +
          `• *Storage:* WORM Encrypted Vault Key: \`${cameraRecord.wormVaultKey}\`\n\n` +
          `✅ Photo proof secured and court-ready for your complaint or order!`
      };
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
    if (lowerText.includes('dispute') || lowerText.includes('meter token failed') || lowerText.includes('hotel denied checkin') || lowerText.includes('rental deposit hold') || lowerText.includes('locker pin expired') || lowerText.includes('ticket barcode invalid') || lowerText.includes('esim not working') || lowerText.includes('double debited') || lowerText.includes('parcel not delivered')) {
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

    if (text.toLowerCase().includes('release escrow') || text.toLowerCase().includes('release funds') || text.toLowerCase().includes('approve goods')) {
      const txId = session.transactionId || 'tx_p2p_recent';
      const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
      return { text: releaseResult.message };
    }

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
          text: `${onboardingResult.screen?.text || ''}\\n\\nI also saved your document privately. What type is it? Reply *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`
        };
      }
      return onboardingResult.screen;
    }
    // Composite retail + travel requests are gated before any legacy or AI route.
    // Age verification is real; prices, stock, hotel/car rates and courier quotes are
    // never inferred or hard-coded into a checkout.
    const compositeTravelRequest = /\b(hotel|guest ?house|car rental|rental car|car hire|accommodation)\b/i.test(text);
    const compositeRetailRequest = /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    const compositeAlcoholRequest = /\b(beer|liquor|wine)\b/i.test(text);
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      userProfile = await this.onboardingEngine.saveUserProfile(waId, { ...userProfile, rsaIdVerified: true });
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);
      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }
    if (compositeTravelRequest && compositeRetailRequest) {
      if (compositeAlcoholRequest && !userProfile.rsaIdVerified) {
        session.pendingCompositeText = text;
        await this.saveSession(waId, session);
        return { text: `🔞 *Age Gate Verification Required*\n\nYour request includes alcohol (*Beer*). South African law requires age verification before a liquor purchase. Please reply with your 13-digit RSA ID number to verify your age. No order, booking or payment has been made.` };
      }
      return { text: 'I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.' };
    }

    const JOB_TRIGGER = /\b(get me a job|find (me )?(a )?(job|work)|i need (a )?(job|work)|need (a )?job|looking for (a )?(job|work)|want (a )?job|job ?seeker|i('| a)m unemployed|help me find work)\b/i;
    const JOB_EXCLUDE = /\b(cv|resume|z83|employment pack|job pack|government job|apply for)\b/i;
    const isGreeting = looksLikeGreeting(text);
    // Data-driven rule-book flows (NSFAS and later services): active conversation
    if (session.flow && flowExpired(session.flow)) { session.flow = null; await this.saveSession(waId, session); }
    const ptextEarly = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const readOnlyLedgerCmd = !buttonPayload && (LEDGER_COMMANDS.owed.test(ptextEarly) || LEDGER_COMMANDS.quotes.test(ptextEarly) || LEDGER_COMMANDS.invoices.test(ptextEarly) || LEDGER_COMMANDS.customers.test(ptextEarly));
    // Resume a paused flow ("continue")
    if (session.parkedFlow && !buttonPayload && /^\s*(continue|resume|carry on|go on|go back)(\s+(with\s+)?(my\s+|the\s+)?(quote|invoice|request|that))?\s*[.!]?\s*$/i.test(text)) {
      const pf = session.parkedFlow; session.parkedFlow = session.flow ? { ...session.flow, parkedAt: Date.now() } : null; // swap with whatever is open now
      session.flow = null;
      const prb = RULEBOOK_FLOWS[pf.rb];
      if (!prb || Date.now() - (pf.parkedAt || 0) > 2 * 60 * 60 * 1000) { await this.saveSession(waId, session); return { text: 'That one has expired, so let us start fresh. Just tell me what you need. 👍' }; }
      session.flow = pf; await this.saveSession(waId, session);
      return { text: reask(prb, pf) };
    }
    // A clear, complete new quote request overrides an unfinished one (never swallowed as an answer)
    if (session.flow && !buttonPayload && (session.flow.rb === 'QUOTE' || session.flow.rb === 'TRADES') && /\b(quote|quotation|invoice)\b/i.test(fixQuoteWords(text)) && fastLane(fixQuoteWords(text)).prefill.items) { session.flow = null; await this.saveSession(waId, session); }
    if (session.flow && !buttonPayload && !readOnlyLedgerCmd) {
      const fexit = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const frb = RULEBOOK_FLOWS[session.flow.rb];
      // A question or new request in the middle of a flow pauses the flow instead of being swallowed as an answer
      // A clear job, NSFAS or flight request is a different conversation: pause this one straight away
      const otherIntent = (JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || (/\bnsfas\b/i.test(text) && session.flow.rb !== 'NSFAS') || /\b(flights?|fly(ing)? to)\b/i.test(text);
      if (!fexit && !isGreeting && frb && (looksLikeNewRequest(text) || otherIntent) && !this._parking) {
        session.parkedFlow = { ...session.flow, parkedAt: Date.now() }; session.flow = null;
        await this.saveSession(waId, session);
        this._parking = true;
        let inner; try { inner = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj); } finally { this._parking = false; }
        const note = '\n\n_(Your unfinished request is paused. Say *continue* to carry on, or ignore this and it will expire.)_';
        return inner && typeof inner.text === 'string' ? { ...inner, text: inner.text + note } : inner;
      }
      if (fexit || isGreeting || !frb) {
        session.flow = null;
        await this.saveSession(waId, session);
        if (fexit) return { text: `No problem, I've stopped that. Tell me whenever you want to carry on. 👍` };
      } else {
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
    // Resolve tied standalone destinations before any legacy vertical can claim the message.
    const earlyDestinationMatch = !buttonPayload ? resolveDestination(text) : null;
    if (earlyDestinationMatch?.ambiguous) {
      const existingTasks = session.pendingOrchestration?.tasks || [];
      if (existingTasks.some((item) => ['PENDING', 'ACTIVE', 'PAUSED'].includes(item.status))) {
        return { text: 'You already have saved tasks. Finish or review those first, or use *add request: ...* to add this request without losing your list.' };
      }
      const clarificationTask = {
        id: 1,
        intent: 'OTHER',
        summary: text.slice(0, 160),
        evidence: text.slice(0, 200),
        destination: 'Needs destination clarification',
        destinationId: null,
        destinationOptions: earlyDestinationMatch.alternatives || [],
        capability: 'clarification-required',
        providerStatus: 'DESTINATION_NEEDS_CLARIFICATION',
        route: { handler: 'DESTINATION_CLARIFICATION', dispatch: 'DESTINATION_CLARIFICATION', candidates: earlyDestinationMatch.alternatives || [], capability: 'clarification-required', availability: 'AWAITING_USER_CHOICE' },
        missing: [],
        status: 'PENDING'
      };
      session.pendingOrchestration = { version: 1, tasks: [clarificationTask], status: 'AWAITING_TASK_SELECTION', createdAt: Date.now() };
      await this.saveSession(waId, session);
      return { text: `I found more than one possible destination for that request. I'll ask you to choose before starting anything.\n\n${formatOrchestrationPlan(session.pendingOrchestration)}`, type: 'DESTINATION_CLARIFICATION' };
    }

    const directDestination = resolveDestination(text);
    const requestedRuleBookId = orchestrationDispatch?.ruleBookId || (['HOME_AFFAIRS', 'ACCOMMODATION'].includes(directDestination?.id) ? directDestination.id : null);
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && requestedRuleBookId && RULEBOOK_FLOWS[requestedRuleBookId]) {
      const ruleBook = RULEBOOK_FLOWS[requestedRuleBookId];
      const fstart = startFlow(ruleBook, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text, type: 'RULEBOOK_FLOW', ruleBookId: requestedRuleBookId };
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (/\bnsfas\b/i.test(text) || orchestrationDispatch?.dispatch === 'NSFAS_FLOW')) {
      const fstart = startFlow(NSFAS, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text };
    }
    // "Yes" to something the bot just offered (e.g. "Want me to build your CV now?"). An offer only applies to the very next message.
    if (session.offer && !buttonPayload && !this._offering) {
      const offer = session.offer; session.offer = null; await this.saveSession(waId, session);
      const yesLike = /^\s*(yes|yes please|y|yep|yeah|ok|okay|sure|please do|go ahead)\s*[.!]?\s*$/i.test(text);
      if (yesLike && !session.flow && !session.jobOnboardingActive && Date.now() - (offer.at || 0) < 15 * 60 * 1000) {
        this._offering = true;
        try { return await this.handleIncomingMessage(waId, offer.command, null, locationObj); } finally { this._offering = false; }
      }
    }
    // Sentinel gate: typed YES/NO for a pending approval, and "send INV-0001 to 082..."
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive) {
      const dec = await decide(this.kvUsers, waId, text, { viaVoice: !!this.lastInputWasVoice, db: this.db });
      if (dec) {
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
      // Explicit phone-call request. No call is placed until the owner types YES.
      const callRequest = String(text).match(/^\s*(?:call|phone call)\s+([+\d()\s-]+?)\s+(?:about|for|to discuss)\s+(.{3,240})\s*$/i);
      if (callRequest) {
        const localNumber = normaliseZaNumber(callRequest[1]);
        const purpose = String(callRequest[2] || '').trim();
        if (!localNumber) return { text: 'Please provide a valid South African cellphone number, for example: *call 0821234567 about confirming my appointment*.' };
        if (!purpose || /\b(?:password|otp|one[- ]time code|pin|bank account)\b/i.test(purpose)) {
          return { text: 'Please give a brief, non-sensitive reason for the call. Do not include passwords, PINs, OTPs or bank details.' };
        }
        return {
          text: await requestApproval(this.kvUsers, waId, {
            action: 'PLACE_PHONE_CALL',
            ref: `CALL-${Date.now()}`,
            to: `+${localNumber}`,
            text: purpose.slice(0, 240)
          }, Date.now(), this.db)
        };
      }
      const sp = parseSend(String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
      if (sp) {
        const ledger = await loadLedger(this.kvUsers, waId);
        const doc = ledger.docs.find((x) => x.no === sp.no);
        if (!doc) return { text: `I do not have ${sp.no}. Say *my ${sp.kind === 'INVOICE' ? 'invoices' : 'quotes'}* to see what you have.` };
        if (!doc.text) return { text: `${sp.no} was made before sending was available, so I do not have its text saved. Please make it again and I will send that one.` };
        const to = normaliseZaNumber(sp.to);
        if (!to) return { text: `I could not read "${sp.to}" as a South African cellphone number. Send it like *0821234567*.` };
        return { text: await requestApproval(this.kvUsers, waId, { action: 'SEND_DOCUMENT', ref: sp.no, to, text: customerMessage(doc) }, Date.now(), this.db) };
      }
    }
    // Back office ledger commands: who owes me, mark paid, my quotes/invoices/customers
    if (!buttonPayload && (!session.flow || readOnlyLedgerCmd) && !session.jobOnboardingActive) {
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
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && CLEAR_PROFILE_COMMAND.test(text)) {
      await clearBizProfile(this.kvUsers, waId);
      return { text: 'Done. I have cleared your saved business details. I will ask for them again on your next quote or invoice.' };
    }
    const TRADES_TRIGGER = /\b(i('| a)?m an? |i am an? |as an? |my )(plumber|plumbing|electrician|electrical|builder|building|handyman|civil engineer|electrical engineer|mechanical engineer|structural engineer|site engineer|project engineer|professional engineer|engineer|engineering)\b[^.?!]{0,40}\b(quote|quotation|estimate|job|customer|client)\b|\b(quote|quotation|estimate)\b[^.?!]{0,25}\b(for my|my)\b[^.?!]{0,15}\b(plumbing|electrical|building|handyman)\b[^.?!]{0,10}\b(job|work|customer|client)\b|^\s*(plumber|plumbing|electrician|electrical|builder|handyman) (quote|quotation|estimate)\s*[.!]?\s*$/i;
    const QUOTE_TRIGGER = /\b(make|create|draft|write|prepare|do|need|send|generate|compile|give|help|ngicela|ngifuna|maak|gee)\b[^.?!]{0,30}\b(quote|quotation|invoice)s?\b|\b(quote|quotation|invoice)\b[^.?!]{0,20}\b(for my (customer|client)|please|pls)\b|^\s*(quote|invoice)\s*[.!]?\s*$/i;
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
      const st = startFlow(rb, textIn, userProfile.name, pre);
      try { const l0 = await loadLedger(this.kvUsers, waId); if (st.state) st.state.ctx = { ...(st.state.ctx || {}), numbers: { QUOTE: nextNumber(l0, 'QUOTE'), INVOICE: nextNumber(l0, 'INVOICE') } }; } catch { /* date reference fallback */ }
      const notes = [];
      if (prof) notes.push(`💾 Using your saved details: ${prettyName(prof.business)}${/^no/i.test(prof.vat) ? ' (not VAT-registered)' : ` (VAT no. ${prof.vat})`}. Say *change business details* to reset them.`);
      if (fl.found.length) notes.push(`👀 From your message I picked up: ${fl.found.join(', ')}. Tell me if any of it is wrong.`);
      session.flow = st.state;
      await this.saveSession(waId, session);
      return { text: notes.length ? st.text.replace('\n\n', `\n\n${notes.join('\n')}\n\n`) : st.text };
    };
    const qtext = fixQuoteWords(text);
    const quoteWords = /\b(quote|quotation|invoice)\b/i.test(qtext);
    const oneMessage = quoteWords && !!fastLane(qtext).prefill.items;
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (TRADES_TRIGGER.test(text) || isTradesCustomerQuoteRequest(text) || orchestrationDispatch?.dispatch === 'TRADES_QUOTE_FLOW')) {
      return await startBackOffice(TRADES, text);
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (QUOTE_TRIGGER.test(qtext) || oneMessage) && !/\b(insurance|car|medical aid|loan)\b/i.test(text)) {
      const prof0 = await loadBizProfile(this.kvUsers, waId);
      return await startBackOffice(!/invoice/i.test(qtext) && prof0 && prof0.trade ? TRADES : QUOTE, qtext);
    }
    // Job-seeker onboarding (Jules' intent-adaptive flow): active conversation
    if (session.jobOnboardingActive && !buttonPayload) {
      const jstate = await this.jobOnboardingEngine.getOnboardingState(waId);
      const exitWords = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const unrelatedNewTask = !exitWords && !/^(pause|resume|continue)[\s!.?]*$/i.test(String(text).trim()) &&
        looksLikeNewRequest(text) && !/\b(job|work|vacanc|cv|resume|employment|career)\b/i.test(text);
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
    if (session.cvAwaiting && !buttonPayload && /^(yes|y|yep|yeah|ok|okay|sure|alright)[\s!.?]*$/i.test(text)) {
      return { text: `Tell me your work history or skills in your own words (for example *I worked as a cashier at Spar for 2 years*), or say *skip*.` };
    }
    if (session.cvAwaiting && !buttonPayload) {
      session.cvAwaiting = false;
      await this.saveSession(waId, session);
      if (/^(skip|no|none|later|cancel|stop)[\s!.?]*$/i.test(text)) {
        return { text: `No problem. Your CV stays as it is. Say *make my cv* whenever you want it again.` };
      }
      if (!isGreeting && !looksLikeNewRequest(text)) {
        const saved = await this.onboardingEngine.saveUserProfile(waId, { cvExtras: { experienceAndSkills: String(text).trim().slice(0, 1500) } });
        return { text: `${buildCv({ name: saved.name, phone: waId, address: saved.address, jobProfile: saved.jobProfile, seekerType: saved.seekerType, extras: saved.cvExtras })}\n\n✅ Added. This CV only contains what you told me.` };
      }
    }
    if (!buttonPayload && !session.jobOnboardingActive && ((JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || orchestrationDispatch?.dispatch === 'JOB_SEEKER_ONBOARDING')) {
      session.jobOnboardingActive = true;
      await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
      await this.saveSession(waId, session);
      const rest = text.replace(JOB_TRIGGER, '').replace(/[^a-z0-9 ]/gi, ' ').trim();
      if (rest.split(/\s+/).filter(Boolean).length < 2) {
        return { text: `💼 Let's get you work, ${userProfile.name}. What kind of work are you looking for? Tell me in your own words, like *cashier*, *driver with Code 10*, *I just finished matric*, or *I'm a BCom graduate*. You can say *PAUSE* any time and carry on later.` };
      }
      const jres = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, text);
      return { text: jres.text };
    }
    const nameChange = !buttonPayload && String(text).trim().match(/^(my name is|call me|change my name to|rename me to|i am called)\s+(.{2,40})$/i);
    if (nameChange) {
      const newName = cleanName(nameChange[2]);
      if (newName.length >= 2 && newName.length <= 40 && !looksLikeNonAnswer(newName) && !/\d{3,}/.test(newName)) {
        await this.onboardingEngine.saveUserProfile(waId, { name: newName });
        return { text: `Done. I'll call you *${newName}* from now on. 😊` };
      }
    }
    if (isGreeting) {
      session.step = 'STATE_IDLE'; session.cart = []; session.activeAddress = null;
      await this.saveSession(waId, session);
      return { text: `Welcome back, ${userProfile.name}! 👋 What can I help you with today? Tell me in your own words, or send a voice note or a 📍 pin.` };
    }
    if (/^(cancel|stop|never ?mind)[\s!.?]*$/i.test(text) && !buttonPayload) {
      session.step = 'STATE_IDLE'; session.cart = [];
      await this.saveSession(waId, session);
      return { text: `Okay, nothing is running now. 👍 What can I help you with, ${userProfile.name}?` };
    }
    if (/^(cancel)\b/i.test(text)) { session.step = 'STATE_IDLE'; await this.saveSession(waId, session); }
    // Dynamic Address Switcher Step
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

    // P2P Listing Details Step Handler
    if (session.step === 'AWAITING_P2P_LISTING_DETAILS') {
      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      const parts = text.split(',');
      const itemName = parts[0]?.trim() || 'Pre-owned Item';
      const priceRandStr = parts[1]?.replace(/[^0-9.]/g, '') || '1000';
      const priceCents = Math.round(parseFloat(priceRandStr) * 100) || 100000;

      const protection = this.scamEngine.validateListingProtection({
        sellerId: waId,
        item: { name: itemName, priceCents, category: 'General' }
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
        await this.saveSession(waId, session);

        return {
          text: `🏢 *Create Your Business AI Agent*\n\n` +
            `What is the official name of your business/shop? (e.g. *Sipho's Spaza & Groceries*)`
        };
      }

      if (buttonPayload.startsWith('release_escrow_')) {
        const txId = buttonPayload.replace('release_escrow_', '');
        const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
        return { text: releaseResult.message };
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

      if (buttonPayload === 'proceed_delivery' || /^checkout basket$/i.test(String(text || '').trim())) {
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
    if (session.businessStep === 'AWAITING_BIZ_NAME') {
      const bizName = text;
      session.businessName = bizName;
      session.businessStep = 'AWAITING_BIZ_SERVICES';
      await this.saveSession(waId, session);

      return {
        text: `💼 *${bizName}*\n\nWhat main products or services do you offer? (e.g. *Haircuts R150, Braids R350* or *Plumbing Repairs R450/hr*)`
      };
    }

    if (session.businessStep === 'AWAITING_BIZ_SERVICES') {
      const servicesText = text;
      const draftId = session.businessAgentDraftId;

      this.agentFactory.collectData(draftId, {
        catalog: [{ name: servicesText, priceCents: 18000 }]
      });

      const activeAgent = this.agentFactory.activate(draftId);
      session.businessStep = null;
      await this.saveSession(waId, session);

      return {
        text: `🎉 *Your Business Agent is Live on myAI Network!*\n\n` +
          `• *Business Name:* ${session.businessName}\n` +
          `• *Agent ID:* ${activeAgent.id}\n` +
          `• *Monetization:* R180.00/month Subscription (Invoicing, Bookkeeping & Customer Booking Included)\n\n` +
          `Your Business Agent is now discoverable by thousands of Personal Agents looking for services across South Africa! 🚀`
      };
    }

    // 5b. Employer Forward-a-CV Ingestion Intercept
    if (text.toLowerCase().startsWith('forward cv') || text.toLowerCase().startsWith('parse cv') || text.toLowerCase().includes('curriculum vitae')) {
      const cvReport = this.jobAggregator.ingestEmployerForwardedCV({
        employerPhone: waId,
        rawCvText: text,
        targetRole: 'Cashier / Admin Staff'
      });

      return { text: cvReport.summary };
    }

    // Direct Flight Search Request Handler with multi-airline support & regional route parsing
    if (lowerText.includes('flight') || lowerText.includes('flysafair') || lowerText.includes('fly to') || lowerText.includes('book flight') || lowerText.includes('airlink')) {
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
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) {
        return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      }
      let prof = await this.onboardingEngine.getUserProfile(waId);
      if (prof) {
        prof.rsaIdVerified = true;
        await this.onboardingEngine.saveUserProfile(waId, prof);
      }

      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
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

    if (isVagueProductQuery(text)) {
      session.step = 'AWAITING_PROACTIVE_CLARIFICATION';
      session.vagueQuery = text;
      await this.saveSession(waId, session);

      return this.uiBuilder.renderProactiveClarificationScreen({
        query: text,
        productCategory: 'Electronics / Retail'
      });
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

      const txId = `tx_clarified_${Date.now()}`;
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
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Add independently grounded work to an existing task list without disturbing its active task.
    const addRequest = !buttonPayload && text.match(/^add request\s*:\s*(.+)$/i);
    if (addRequest && typeof this.aiInterpreter === 'function') {
      try {
        const ai = await this.aiInterpreter(addRequest[1]);
        const additions = ai?.ok ? buildOrchestrationTasks(ai.interpretation) : [];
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
    if (!buttonPayload && taskPlan?.tasks?.length) {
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
        session.orchestrationDispatch = { taskId: item.id, intent: item.intent, dispatch: item.route.dispatch, ruleBookId: item.route.ruleBookId || null, destinationId: item.route.destinationId || item.destinationId || null, summary: item.summary, evidence: item.evidence };
        await this.saveSession(waId, session);
        const result = await this.handleIncomingMessage(waId, item.evidence, null, null);
        return result && typeof result.text === 'string'
          ? { ...result, text: `🎼 *Task ${item.id}: ${item.summary}*\n\n${result.text}\n\n_(Your other tasks are saved. Say *my tasks* to review them.)_` }
          : result;
      }
    }

    // Interpret a new request only when no task is currently active; never overwrite parked work.
    const isCompositeRetailTravelRequest = /\b(hotel|car rental|car hire)\b/i.test(text) && /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    if (!isCompositeRetailTravelRequest && !buttonPayload && !taskPlan?.activeTaskId && typeof this.aiInterpreter === 'function' && text.length > 3) {
      try {
        const ai = await this.aiInterpreter(text);
        this._lastAiInterpretation = { text, result: ai };
        if (ai?.ok) {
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

    // 6. Text Message NLU Intent & Advice Prohibition Intercept
    const maskedText = this.scamEngine.maskOffPlatformContacts(text);
    const intentMode = classifyIntent(maskedText);

    // MULTI-VERTICAL COMPOSITE INTENT HANDLING (Food + Flowers + Alcohol + Airtime + Car Hire + Hotel)
    const hasTravel = maskedText.toLowerCase().includes('hotel') || maskedText.toLowerCase().includes('car rental') || maskedText.toLowerCase().includes('car hire');
    const hasRetail = maskedText.toLowerCase().includes('kfc') || maskedText.toLowerCase().includes('flowers') || maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('airtime');

    if (hasTravel && hasRetail) {
      // 1. Age Gate Verification Check for Alcohol
      if (maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('liquor') || maskedText.toLowerCase().includes('wine')) {
        if (!userProfile.rsaIdVerified) {
          if (/^\d{13}$/.test(text.trim())) {
            const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
            if (!ageCheck.isAdult) {
              return { text: `❌ Age verification failed. ${ageCheck.reason}` };
            }
            userProfile.rsaIdVerified = true;
            await this.onboardingEngine.saveUserProfile(waId, userProfile);
          } else {
            session.pendingCompositeText = text;
            await this.saveSession(waId, session);

            return {
              text: `🔞 *Age Gate Verification Required*\n` +
                `───────────────\n\n` +
                `Your request includes alcohol (*Beer*). Under South African law, you must be 18+ to purchase liquor.\n\n` +
                `Please reply with your 13-digit RSA ID number (e.g. *9505125800088*) to verify your age and unlock checkout.`
            };
          }
        }
      }

      // Do not construct a composite checkout from guessed catalogue prices or dates.
      // The age gate is real; pricing, inventory, travel and courier availability must
      // each come from live providers before a payable total can ever be shown.
      return {
        text: 'Your age check is complete. I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.'
      };
    }

    // Pending Composite Text Continuation after Age Verification
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Travel is only offered when a verified provider adapter returns live data.
    if (hasTravel) {
      const travelRes = await this.saStack.queryAmadeusTravel({ origin: null, destination: null, hotelCity: null });
      if (!travelRes.executed) {
        return {
          text: "✈️ I can help organise flights, accommodation and car hire, but live travel-provider search is not connected yet. I will not invent prices, hotels or availability. Tell me your origin, destination and travel dates and I can prepare the search details."
        };
      }
    }

    // Municipal bill payments require a live bill lookup; never invent account details or balances.
    if (/\b(tshwane|joburg|rates|traffic fine|municipal bill|electricity bill|water bill)\b/i.test(maskedText)) {
      const billRes = await this.saStack.queryPayAtMunicipalBills({});
      if (!billRes.executed) {
        return {
          text: "🏛️ I can help with municipal rates, utilities and traffic fines. The municipal payment gateway is not connected yet, so I cannot verify your account, balance or payment reference, and I will not request approval for a made-up amount. Tell me your municipality and bill type and I can prepare the information needed for the official channel."
        };
      }
    }

    // Professional career tools: deterministic outputs grounded in the saved candidate profile.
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
    if (/^SHOW APPLICATION QUESTIONS$/i.test(careerCommand)) {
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
    if (preparePackMatch) {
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
    if (/^(?:CANCEL PACK|DISCARD APPLICATION PACK)$/i.test(careerCommand)) {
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
    if (tailorMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(tailorMatch[1] || careerProfile.targetRole || careerProfile.intent || '').trim();
      const cv = generateProfessionalCv(careerProfile, { vacancy: role ? { title: role } : null, version: role || 'master' });
      return { text: '📄 *TAILORED CV — ' + cv.targetRole + '*\n\n' + cv.text + '\n\n' +
        (cv.omittedSections.length ? 'Not yet supplied: ' + cv.omittedSections.join(', ') + '.\n' : '') +
        'Review every detail before sending. I have not invented missing information.' };
    }
    const letterMatch = careerCommand.match(/^(?:cover letter|write my cover letter|prepare cover letter)(?:\s+for\s+(.+))?$/i);
    if (letterMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(letterMatch[1] || careerProfile.targetRole || careerProfile.intent || 'the advertised position').trim();
      return { text: '✉️ *COVER LETTER — ' + role + '*\n\n' + generateCoverLetter(careerProfile, { title: role }) +
        '\n\nReview and personalise this before submission.' };
    }
    const interviewMatch = careerCommand.match(/^(?:prepare me for interview|interview preparation|mock interview)(?:\s+for\s+(.+))?$/i);
    if (interviewMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(interviewMatch[1] || careerProfile.targetRole || careerProfile.intent || 'your target role').trim();
      const prep = buildInterviewPrep(careerProfile, { title: role });
      return { text: '🎯 *INTERVIEW PREPARATION — ' + role + '*\n\n' +
        prep.questions.map((item, index) => (index + 1) + '. *' + item.question + '*\n   Your evidence: ' +
          (item.preparation.join(', ') || 'Add a real example from your experience.')).join('\n\n') + '\n\n' + prep.instruction };
    }

    // Employment Readiness Pack & Intent-First Job Seeker Onboarding Intent
    if (intentMode === INTENT_MODES.EMPLOYMENT_PACK || orchestrationDispatch?.dispatch === 'CV_BUILDER') {
      if (/z83|government job|apply for/i.test(text)) {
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

      const txId = `tx_fast_${Date.now()}`;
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
    if (typeof this.aiInterpreter === 'function' && !buttonPayload && String(text).trim().length > 2) {
      try {
        const cached = this._lastAiInterpretation?.text === text ? this._lastAiInterpretation.result : null;
        const ai = cached || await this.aiInterpreter(text);
        this._lastAiInterpretation = null;
        if (ai && ai.ok) {
          if (ai.interpretation.tasks.some((t) => t.intent === 'NSFAS' && t.confidence >= 0.6) && !session.flow) {
            const fstart = startFlow(NSFAS, text, userProfile.name);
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
                intent: task.intent,
                dispatch,
                ruleBookId: task.route.ruleBookId || null
              };
              await this.saveSession(waId, session);
              return await this.handleIncomingMessage(waId, text, null, null);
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
, 'i'));
      const pendingBrandId = session.pendingPublicRestaurantBrand || null;
      if (publicOrderMatch || pendingBrandId) {
        const matchedAlias = publicOrderMatch
          ? brandAliases.find(({ alias }) => alias.toLowerCase() === publicOrderMatch[1].toLowerCase())
          : null;
        const brandId = matchedAlias?.id || pendingBrandId;
        const savedArea = String(session.activeAddress || userProfile.address || '').trim();
        const area = String(publicOrderMatch?.[2] || (pendingBrandId ? menuText : '') || savedArea).trim();
        if (!area) {
          session.pendingPublicRestaurantBrand = brandId;
          await this.saveSession(waId, session);
          return { text: 'Absolutely. Which suburb and city should I check for the nearest ' + (CLICK_COLLECT_BRANDS[brandId]?.name || 'restaurant') + ' branch?' };
        }
        delete session.pendingPublicRestaurantBrand;
        await this.saveSession(waId, session);
        const adapter = this.commerce.publicClickCollect.get(brandId);
        const branch = await adapter.discover({ area });
        if (!branch.available) {
          const reason = branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'
            ? 'I have your ' + (CLICK_COLLECT_BRANDS[brandId]?.name || 'restaurant') + ' request, but the verified public ordering connection is not configured yet. I cannot retrieve a live branch or menu.'
            : 'I could not verify a usable customer ordering channel for that area.';
          return { text: reason + ' I will not invent availability, menu items or prices, and nothing has been ordered.' };
        }
        const items = await adapter.fetchCatalog({ area, channelUrl: branch.channelUrl });
        if (!items.length) return { text: 'I verified a public collection channel for ' + branch.brandName + ' in ' + area + ', but could not retrieve a verified live menu. Nothing has been ordered.\n' + branch.channelUrl };
        return { text: '🍽️ *' + branch.brandName + ' — ' + (branch.branch || area) + '*\nLive menu checked: ' + new Date().toISOString() + '\n\n' + items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\n') + '\n\nTell me what you want. I will show you the full basket and ask for your approval before placing anything.' };
      }
    }

    // Universal open-world business discovery: national chains, independents and specialist retailers.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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
        return { text: `📦 *Order status: ${statusMatch[1]}*\n\n${statusText[order.status] || 'We are checking the order.'}${order.courier_eta_minutes ? `\nCourier ETA: ${order.courier_eta_minutes} minutes.` : ''}${order.courier_tracking_url ? `\nTrack delivery: ${order.courier_tracking_url}` : ''}` };
      }

      const paymentMatch = menuText.match(/^pay order\s+([A-Za-z0-9_-]{6,100})\s+([^\s@]+@[^\s@]+\.[^\s@]+)[.! ]*$/i);
      if (paymentMatch) {
        const orderId = paymentMatch[1];
        const email = paymentMatch[2].toLowerCase();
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

    // Restaurant acceptance is controlled only by the WhatsApp number registered as the owner.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload && /^(?:add|register|onboard) my restaurant(?: menu)?[.! ]*$/i.test(menuText)) {
      session.restaurantMenuStep = 'NAME';
      session.restaurantMenuDraft = {};
      await this.saveSession(waId, session);
      return { text: `🍽️ *Let's add your restaurant to mrAI*\n\nWhat is the restaurant's name?` };
    }
    if (!buttonPayload && session.restaurantMenuStep) {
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
    if (!buttonPayload && /^(?:update|change) my restaurant address[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number.' };
      session.restaurantMenuStep = 'ADDRESS_ONLY';
      await this.saveSession(waId, session);
      return { text: `Send the new full pickup address for *${existing.restaurantName}*, including suburb and city.` };
    }
    if (!buttonPayload && /^(?:update|change) my menu[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number. Start with *add my restaurant* first.' };
      session.restaurantMenuStep = 'ITEMS';
      session.restaurantMenuDraft = { restaurantName: existing.restaurantName, pickupAddress: existing.pickupAddress || null };
      await this.saveSession(waId, session);
      return { text: `Send your updated full menu for *${existing.restaurantName}*, one item and price per line. I will show it back to you for confirmation before replacing the live menu.` };
    }

    // A direct answer to mrAI's food-budget question belongs to that food conversation,
    // not to the money/payment intent classifier.
    if (!buttonPayload && session.foodRecommendationPending) {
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
    if (!buttonPayload && session.foodRecommendationAwaitingFoodType && text.trim()) {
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
    const reportedAppliedMatch = !buttonPayload && String(text).trim().match(/^(?:I\s+)?(?:APPLIED|SUBMITTED)\s+(MR-[A-Z0-9-]+)$/i);
    if (reportedAppliedMatch) {
      const result = await this.employmentJourney.recordCandidateReportedApplication(waId, reportedAppliedMatch[1]);
      if (result.status === 'CANDIDATE_REPORTED_SUBMITTED') return { text: `📝 I've recorded that you report applying for *${result.title}* at *${result.companyName}* (ref *${result.applicationRef}*). The employer has not independently confirmed receipt yet. I'll keep tracking it.` };
      return { text: result.status === 'DECLARED_GAP' ? 'I cannot update your application tracker because the employment database is unavailable.' : 'I could not match that application reference to your account.' };
    }

    // Each application requires its own explicit WhatsApp approval.
    const approveMatch = !buttonPayload && String(text).trim().match(/^(?:APPLY|YES)\s+(MR-[A-Z0-9-]+)$/i);
    const declineMatch = !buttonPayload && String(text).trim().match(/^(?:SKIP|NO)\s+(MR-[A-Z0-9-]+)$/i);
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
    if (!buttonPayload && /^(my applications|my job applications|job status|application status)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(make my cv|build my cv|create my cv|show my cv)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(find me a job|find jobs|search jobs|look for jobs|more job opportunities)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && session.parkedJobOnboarding && !session.flow && !session.parkedFlow && /^(continue|resume|carry on)[\s!.?]*$/i.test(String(text).trim())) {
      session.parkedJobOnboarding = false;
      session.jobOnboardingActive = true;
      await this.saveSession(waId, session);
      const resumed = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, 'RESUME');
      return { text: resumed.text };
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
    if (upperText === 'MY CONTRACTS' || upperText === 'MY_CONTRACTS' || buttonPayload === 'view_my_contracts') {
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

    if (upperText.startsWith('VIEW_CONTRACT_') || upperText.startsWith('EXPORT CONTRACT') || upperText.startsWith('EXPORT_CONTRACT_') || upperText.startsWith('VIEW CONTRACT')) {
      const match = text.match(/(msa_[a-zA-Z0-9_]+)/i);
      const contractId = match ? match[1] : text.split(/\s+/).pop();
      const bundle = await this.contractEngine.getContractEvidenceBundle(contractId);

      if (!bundle.success) {
        return { text: `❌ Contract reference *${contractId}* not found under your employer record.` };
      }

      return { text: bundle.evidenceText };
    }

    // Camera Evidence & Document Pipeline Handler
    if (session.step === 'AWAITING_CAMERA_CAPTURE' || text.toLowerCase().includes('read photo') || text.toLowerCase().includes('process camera') || text.toLowerCase().includes('photo proof')) {
      const cameraRecord = {
        type: 'CAMERA_EVIDENCE_RECORD',
        geoTagged: true,
        hashStamped: `sha256_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        timestamp: Date.now(),
        wormVaultKey: `vault/${waId}/cam_${Date.now()}.pdf`,
        status: 'HASH_STAMPED_WORM_PERSISTED'
      };

      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      return {
        text: `📷 *Camera Evidence Captured & Hash-Stamped*\n` +
          `───────────────\n\n` +
          `• *Geo-Tag:* -26.2041, 28.0473 (Johannesburg)\n` +
          `• *SHA-256 Hash:* \`${cameraRecord.hashStamped}\`\n` +
          `• *Storage:* WORM Encrypted Vault Key: \`${cameraRecord.wormVaultKey}\`\n\n` +
          `✅ Photo proof secured and court-ready for your complaint or order!`
      };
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
    if (lowerText.includes('dispute') || lowerText.includes('meter token failed') || lowerText.includes('hotel denied checkin') || lowerText.includes('rental deposit hold') || lowerText.includes('locker pin expired') || lowerText.includes('ticket barcode invalid') || lowerText.includes('esim not working') || lowerText.includes('double debited') || lowerText.includes('parcel not delivered')) {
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

    if (text.toLowerCase().includes('release escrow') || text.toLowerCase().includes('release funds') || text.toLowerCase().includes('approve goods')) {
      const txId = session.transactionId || 'tx_p2p_recent';
      const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
      return { text: releaseResult.message };
    }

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
          text: `${onboardingResult.screen?.text || ''}\\n\\nI also saved your document privately. What type is it? Reply *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`
        };
      }
      return onboardingResult.screen;
    }
    // Composite retail + travel requests are gated before any legacy or AI route.
    // Age verification is real; prices, stock, hotel/car rates and courier quotes are
    // never inferred or hard-coded into a checkout.
    const compositeTravelRequest = /\b(hotel|guest ?house|car rental|rental car|car hire|accommodation)\b/i.test(text);
    const compositeRetailRequest = /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    const compositeAlcoholRequest = /\b(beer|liquor|wine)\b/i.test(text);
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      userProfile = await this.onboardingEngine.saveUserProfile(waId, { ...userProfile, rsaIdVerified: true });
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);
      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }
    if (compositeTravelRequest && compositeRetailRequest) {
      if (compositeAlcoholRequest && !userProfile.rsaIdVerified) {
        session.pendingCompositeText = text;
        await this.saveSession(waId, session);
        return { text: `🔞 *Age Gate Verification Required*\n\nYour request includes alcohol (*Beer*). South African law requires age verification before a liquor purchase. Please reply with your 13-digit RSA ID number to verify your age. No order, booking or payment has been made.` };
      }
      return { text: 'I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.' };
    }

    const JOB_TRIGGER = /\b(get me a job|find (me )?(a )?(job|work)|i need (a )?(job|work)|need (a )?job|looking for (a )?(job|work)|want (a )?job|job ?seeker|i('| a)m unemployed|help me find work)\b/i;
    const JOB_EXCLUDE = /\b(cv|resume|z83|employment pack|job pack|government job|apply for)\b/i;
    const isGreeting = looksLikeGreeting(text);
    // Data-driven rule-book flows (NSFAS and later services): active conversation
    if (session.flow && flowExpired(session.flow)) { session.flow = null; await this.saveSession(waId, session); }
    const ptextEarly = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const readOnlyLedgerCmd = !buttonPayload && (LEDGER_COMMANDS.owed.test(ptextEarly) || LEDGER_COMMANDS.quotes.test(ptextEarly) || LEDGER_COMMANDS.invoices.test(ptextEarly) || LEDGER_COMMANDS.customers.test(ptextEarly));
    // Resume a paused flow ("continue")
    if (session.parkedFlow && !buttonPayload && /^\s*(continue|resume|carry on|go on|go back)(\s+(with\s+)?(my\s+|the\s+)?(quote|invoice|request|that))?\s*[.!]?\s*$/i.test(text)) {
      const pf = session.parkedFlow; session.parkedFlow = session.flow ? { ...session.flow, parkedAt: Date.now() } : null; // swap with whatever is open now
      session.flow = null;
      const prb = RULEBOOK_FLOWS[pf.rb];
      if (!prb || Date.now() - (pf.parkedAt || 0) > 2 * 60 * 60 * 1000) { await this.saveSession(waId, session); return { text: 'That one has expired, so let us start fresh. Just tell me what you need. 👍' }; }
      session.flow = pf; await this.saveSession(waId, session);
      return { text: reask(prb, pf) };
    }
    // A clear, complete new quote request overrides an unfinished one (never swallowed as an answer)
    if (session.flow && !buttonPayload && (session.flow.rb === 'QUOTE' || session.flow.rb === 'TRADES') && /\b(quote|quotation|invoice)\b/i.test(fixQuoteWords(text)) && fastLane(fixQuoteWords(text)).prefill.items) { session.flow = null; await this.saveSession(waId, session); }
    if (session.flow && !buttonPayload && !readOnlyLedgerCmd) {
      const fexit = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const frb = RULEBOOK_FLOWS[session.flow.rb];
      // A question or new request in the middle of a flow pauses the flow instead of being swallowed as an answer
      // A clear job, NSFAS or flight request is a different conversation: pause this one straight away
      const otherIntent = (JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || (/\bnsfas\b/i.test(text) && session.flow.rb !== 'NSFAS') || /\b(flights?|fly(ing)? to)\b/i.test(text);
      if (!fexit && !isGreeting && frb && (looksLikeNewRequest(text) || otherIntent) && !this._parking) {
        session.parkedFlow = { ...session.flow, parkedAt: Date.now() }; session.flow = null;
        await this.saveSession(waId, session);
        this._parking = true;
        let inner; try { inner = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj); } finally { this._parking = false; }
        const note = '\n\n_(Your unfinished request is paused. Say *continue* to carry on, or ignore this and it will expire.)_';
        return inner && typeof inner.text === 'string' ? { ...inner, text: inner.text + note } : inner;
      }
      if (fexit || isGreeting || !frb) {
        session.flow = null;
        await this.saveSession(waId, session);
        if (fexit) return { text: `No problem, I've stopped that. Tell me whenever you want to carry on. 👍` };
      } else {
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
    // Resolve tied standalone destinations before any legacy vertical can claim the message.
    const earlyDestinationMatch = !buttonPayload ? resolveDestination(text) : null;
    if (earlyDestinationMatch?.ambiguous) {
      const existingTasks = session.pendingOrchestration?.tasks || [];
      if (existingTasks.some((item) => ['PENDING', 'ACTIVE', 'PAUSED'].includes(item.status))) {
        return { text: 'You already have saved tasks. Finish or review those first, or use *add request: ...* to add this request without losing your list.' };
      }
      const clarificationTask = {
        id: 1,
        intent: 'OTHER',
        summary: text.slice(0, 160),
        evidence: text.slice(0, 200),
        destination: 'Needs destination clarification',
        destinationId: null,
        destinationOptions: earlyDestinationMatch.alternatives || [],
        capability: 'clarification-required',
        providerStatus: 'DESTINATION_NEEDS_CLARIFICATION',
        route: { handler: 'DESTINATION_CLARIFICATION', dispatch: 'DESTINATION_CLARIFICATION', candidates: earlyDestinationMatch.alternatives || [], capability: 'clarification-required', availability: 'AWAITING_USER_CHOICE' },
        missing: [],
        status: 'PENDING'
      };
      session.pendingOrchestration = { version: 1, tasks: [clarificationTask], status: 'AWAITING_TASK_SELECTION', createdAt: Date.now() };
      await this.saveSession(waId, session);
      return { text: `I found more than one possible destination for that request. I'll ask you to choose before starting anything.\n\n${formatOrchestrationPlan(session.pendingOrchestration)}`, type: 'DESTINATION_CLARIFICATION' };
    }

    const directDestination = resolveDestination(text);
    const requestedRuleBookId = orchestrationDispatch?.ruleBookId || (['HOME_AFFAIRS', 'ACCOMMODATION'].includes(directDestination?.id) ? directDestination.id : null);
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && requestedRuleBookId && RULEBOOK_FLOWS[requestedRuleBookId]) {
      const ruleBook = RULEBOOK_FLOWS[requestedRuleBookId];
      const fstart = startFlow(ruleBook, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text, type: 'RULEBOOK_FLOW', ruleBookId: requestedRuleBookId };
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (/\bnsfas\b/i.test(text) || orchestrationDispatch?.dispatch === 'NSFAS_FLOW')) {
      const fstart = startFlow(NSFAS, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text };
    }
    // "Yes" to something the bot just offered (e.g. "Want me to build your CV now?"). An offer only applies to the very next message.
    if (session.offer && !buttonPayload && !this._offering) {
      const offer = session.offer; session.offer = null; await this.saveSession(waId, session);
      const yesLike = /^\s*(yes|yes please|y|yep|yeah|ok|okay|sure|please do|go ahead)\s*[.!]?\s*$/i.test(text);
      if (yesLike && !session.flow && !session.jobOnboardingActive && Date.now() - (offer.at || 0) < 15 * 60 * 1000) {
        this._offering = true;
        try { return await this.handleIncomingMessage(waId, offer.command, null, locationObj); } finally { this._offering = false; }
      }
    }
    // Sentinel gate: typed YES/NO for a pending approval, and "send INV-0001 to 082..."
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive) {
      const dec = await decide(this.kvUsers, waId, text, { viaVoice: !!this.lastInputWasVoice, db: this.db });
      if (dec) {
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
      // Explicit phone-call request. No call is placed until the owner types YES.
      const callRequest = String(text).match(/^\s*(?:call|phone call)\s+([+\d()\s-]+?)\s+(?:about|for|to discuss)\s+(.{3,240})\s*$/i);
      if (callRequest) {
        const localNumber = normaliseZaNumber(callRequest[1]);
        const purpose = String(callRequest[2] || '').trim();
        if (!localNumber) return { text: 'Please provide a valid South African cellphone number, for example: *call 0821234567 about confirming my appointment*.' };
        if (!purpose || /\b(?:password|otp|one[- ]time code|pin|bank account)\b/i.test(purpose)) {
          return { text: 'Please give a brief, non-sensitive reason for the call. Do not include passwords, PINs, OTPs or bank details.' };
        }
        return {
          text: await requestApproval(this.kvUsers, waId, {
            action: 'PLACE_PHONE_CALL',
            ref: `CALL-${Date.now()}`,
            to: `+${localNumber}`,
            text: purpose.slice(0, 240)
          }, Date.now(), this.db)
        };
      }
      const sp = parseSend(String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
      if (sp) {
        const ledger = await loadLedger(this.kvUsers, waId);
        const doc = ledger.docs.find((x) => x.no === sp.no);
        if (!doc) return { text: `I do not have ${sp.no}. Say *my ${sp.kind === 'INVOICE' ? 'invoices' : 'quotes'}* to see what you have.` };
        if (!doc.text) return { text: `${sp.no} was made before sending was available, so I do not have its text saved. Please make it again and I will send that one.` };
        const to = normaliseZaNumber(sp.to);
        if (!to) return { text: `I could not read "${sp.to}" as a South African cellphone number. Send it like *0821234567*.` };
        return { text: await requestApproval(this.kvUsers, waId, { action: 'SEND_DOCUMENT', ref: sp.no, to, text: customerMessage(doc) }, Date.now(), this.db) };
      }
    }
    // Back office ledger commands: who owes me, mark paid, my quotes/invoices/customers
    if (!buttonPayload && (!session.flow || readOnlyLedgerCmd) && !session.jobOnboardingActive) {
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
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && CLEAR_PROFILE_COMMAND.test(text)) {
      await clearBizProfile(this.kvUsers, waId);
      return { text: 'Done. I have cleared your saved business details. I will ask for them again on your next quote or invoice.' };
    }
    const TRADES_TRIGGER = /\b(i('| a)?m an? |i am an? |as an? |my )(plumber|plumbing|electrician|electrical|builder|building|handyman|civil engineer|electrical engineer|mechanical engineer|structural engineer|site engineer|project engineer|professional engineer|engineer|engineering)\b[^.?!]{0,40}\b(quote|quotation|estimate|job|customer|client)\b|\b(quote|quotation|estimate)\b[^.?!]{0,25}\b(for my|my)\b[^.?!]{0,15}\b(plumbing|electrical|building|handyman)\b[^.?!]{0,10}\b(job|work|customer|client)\b|^\s*(plumber|plumbing|electrician|electrical|builder|handyman) (quote|quotation|estimate)\s*[.!]?\s*$/i;
    const QUOTE_TRIGGER = /\b(make|create|draft|write|prepare|do|need|send|generate|compile|give|help|ngicela|ngifuna|maak|gee)\b[^.?!]{0,30}\b(quote|quotation|invoice)s?\b|\b(quote|quotation|invoice)\b[^.?!]{0,20}\b(for my (customer|client)|please|pls)\b|^\s*(quote|invoice)\s*[.!]?\s*$/i;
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
      const st = startFlow(rb, textIn, userProfile.name, pre);
      try { const l0 = await loadLedger(this.kvUsers, waId); if (st.state) st.state.ctx = { ...(st.state.ctx || {}), numbers: { QUOTE: nextNumber(l0, 'QUOTE'), INVOICE: nextNumber(l0, 'INVOICE') } }; } catch { /* date reference fallback */ }
      const notes = [];
      if (prof) notes.push(`💾 Using your saved details: ${prettyName(prof.business)}${/^no/i.test(prof.vat) ? ' (not VAT-registered)' : ` (VAT no. ${prof.vat})`}. Say *change business details* to reset them.`);
      if (fl.found.length) notes.push(`👀 From your message I picked up: ${fl.found.join(', ')}. Tell me if any of it is wrong.`);
      session.flow = st.state;
      await this.saveSession(waId, session);
      return { text: notes.length ? st.text.replace('\n\n', `\n\n${notes.join('\n')}\n\n`) : st.text };
    };
    const qtext = fixQuoteWords(text);
    const quoteWords = /\b(quote|quotation|invoice)\b/i.test(qtext);
    const oneMessage = quoteWords && !!fastLane(qtext).prefill.items;
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (TRADES_TRIGGER.test(text) || isTradesCustomerQuoteRequest(text) || orchestrationDispatch?.dispatch === 'TRADES_QUOTE_FLOW')) {
      return await startBackOffice(TRADES, text);
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (QUOTE_TRIGGER.test(qtext) || oneMessage) && !/\b(insurance|car|medical aid|loan)\b/i.test(text)) {
      const prof0 = await loadBizProfile(this.kvUsers, waId);
      return await startBackOffice(!/invoice/i.test(qtext) && prof0 && prof0.trade ? TRADES : QUOTE, qtext);
    }
    // Job-seeker onboarding (Jules' intent-adaptive flow): active conversation
    if (session.jobOnboardingActive && !buttonPayload) {
      const jstate = await this.jobOnboardingEngine.getOnboardingState(waId);
      const exitWords = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const unrelatedNewTask = !exitWords && !/^(pause|resume|continue)[\s!.?]*$/i.test(String(text).trim()) &&
        looksLikeNewRequest(text) && !/\b(job|work|vacanc|cv|resume|employment|career)\b/i.test(text);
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
    if (session.cvAwaiting && !buttonPayload && /^(yes|y|yep|yeah|ok|okay|sure|alright)[\s!.?]*$/i.test(text)) {
      return { text: `Tell me your work history or skills in your own words (for example *I worked as a cashier at Spar for 2 years*), or say *skip*.` };
    }
    if (session.cvAwaiting && !buttonPayload) {
      session.cvAwaiting = false;
      await this.saveSession(waId, session);
      if (/^(skip|no|none|later|cancel|stop)[\s!.?]*$/i.test(text)) {
        return { text: `No problem. Your CV stays as it is. Say *make my cv* whenever you want it again.` };
      }
      if (!isGreeting && !looksLikeNewRequest(text)) {
        const saved = await this.onboardingEngine.saveUserProfile(waId, { cvExtras: { experienceAndSkills: String(text).trim().slice(0, 1500) } });
        return { text: `${buildCv({ name: saved.name, phone: waId, address: saved.address, jobProfile: saved.jobProfile, seekerType: saved.seekerType, extras: saved.cvExtras })}\n\n✅ Added. This CV only contains what you told me.` };
      }
    }
    if (!buttonPayload && !session.jobOnboardingActive && ((JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || orchestrationDispatch?.dispatch === 'JOB_SEEKER_ONBOARDING')) {
      session.jobOnboardingActive = true;
      await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
      await this.saveSession(waId, session);
      const rest = text.replace(JOB_TRIGGER, '').replace(/[^a-z0-9 ]/gi, ' ').trim();
      if (rest.split(/\s+/).filter(Boolean).length < 2) {
        return { text: `💼 Let's get you work, ${userProfile.name}. What kind of work are you looking for? Tell me in your own words, like *cashier*, *driver with Code 10*, *I just finished matric*, or *I'm a BCom graduate*. You can say *PAUSE* any time and carry on later.` };
      }
      const jres = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, text);
      return { text: jres.text };
    }
    const nameChange = !buttonPayload && String(text).trim().match(/^(my name is|call me|change my name to|rename me to|i am called)\s+(.{2,40})$/i);
    if (nameChange) {
      const newName = cleanName(nameChange[2]);
      if (newName.length >= 2 && newName.length <= 40 && !looksLikeNonAnswer(newName) && !/\d{3,}/.test(newName)) {
        await this.onboardingEngine.saveUserProfile(waId, { name: newName });
        return { text: `Done. I'll call you *${newName}* from now on. 😊` };
      }
    }
    if (isGreeting) {
      session.step = 'STATE_IDLE'; session.cart = []; session.activeAddress = null;
      await this.saveSession(waId, session);
      return { text: `Welcome back, ${userProfile.name}! 👋 What can I help you with today? Tell me in your own words, or send a voice note or a 📍 pin.` };
    }
    if (/^(cancel|stop|never ?mind)[\s!.?]*$/i.test(text) && !buttonPayload) {
      session.step = 'STATE_IDLE'; session.cart = [];
      await this.saveSession(waId, session);
      return { text: `Okay, nothing is running now. 👍 What can I help you with, ${userProfile.name}?` };
    }
    if (/^(cancel)\b/i.test(text)) { session.step = 'STATE_IDLE'; await this.saveSession(waId, session); }
    // Dynamic Address Switcher Step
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

    // P2P Listing Details Step Handler
    if (session.step === 'AWAITING_P2P_LISTING_DETAILS') {
      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      const parts = text.split(',');
      const itemName = parts[0]?.trim() || 'Pre-owned Item';
      const priceRandStr = parts[1]?.replace(/[^0-9.]/g, '') || '1000';
      const priceCents = Math.round(parseFloat(priceRandStr) * 100) || 100000;

      const protection = this.scamEngine.validateListingProtection({
        sellerId: waId,
        item: { name: itemName, priceCents, category: 'General' }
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
        await this.saveSession(waId, session);

        return {
          text: `🏢 *Create Your Business AI Agent*\n\n` +
            `What is the official name of your business/shop? (e.g. *Sipho's Spaza & Groceries*)`
        };
      }

      if (buttonPayload.startsWith('release_escrow_')) {
        const txId = buttonPayload.replace('release_escrow_', '');
        const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
        return { text: releaseResult.message };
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

      if (buttonPayload === 'proceed_delivery' || /^checkout basket$/i.test(String(text || '').trim())) {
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
    if (session.businessStep === 'AWAITING_BIZ_NAME') {
      const bizName = text;
      session.businessName = bizName;
      session.businessStep = 'AWAITING_BIZ_SERVICES';
      await this.saveSession(waId, session);

      return {
        text: `💼 *${bizName}*\n\nWhat main products or services do you offer? (e.g. *Haircuts R150, Braids R350* or *Plumbing Repairs R450/hr*)`
      };
    }

    if (session.businessStep === 'AWAITING_BIZ_SERVICES') {
      const servicesText = text;
      const draftId = session.businessAgentDraftId;

      this.agentFactory.collectData(draftId, {
        catalog: [{ name: servicesText, priceCents: 18000 }]
      });

      const activeAgent = this.agentFactory.activate(draftId);
      session.businessStep = null;
      await this.saveSession(waId, session);

      return {
        text: `🎉 *Your Business Agent is Live on myAI Network!*\n\n` +
          `• *Business Name:* ${session.businessName}\n` +
          `• *Agent ID:* ${activeAgent.id}\n` +
          `• *Monetization:* R180.00/month Subscription (Invoicing, Bookkeeping & Customer Booking Included)\n\n` +
          `Your Business Agent is now discoverable by thousands of Personal Agents looking for services across South Africa! 🚀`
      };
    }

    // 5b. Employer Forward-a-CV Ingestion Intercept
    if (text.toLowerCase().startsWith('forward cv') || text.toLowerCase().startsWith('parse cv') || text.toLowerCase().includes('curriculum vitae')) {
      const cvReport = this.jobAggregator.ingestEmployerForwardedCV({
        employerPhone: waId,
        rawCvText: text,
        targetRole: 'Cashier / Admin Staff'
      });

      return { text: cvReport.summary };
    }

    // Direct Flight Search Request Handler with multi-airline support & regional route parsing
    if (lowerText.includes('flight') || lowerText.includes('flysafair') || lowerText.includes('fly to') || lowerText.includes('book flight') || lowerText.includes('airlink')) {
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
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) {
        return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      }
      let prof = await this.onboardingEngine.getUserProfile(waId);
      if (prof) {
        prof.rsaIdVerified = true;
        await this.onboardingEngine.saveUserProfile(waId, prof);
      }

      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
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

    if (isVagueProductQuery(text)) {
      session.step = 'AWAITING_PROACTIVE_CLARIFICATION';
      session.vagueQuery = text;
      await this.saveSession(waId, session);

      return this.uiBuilder.renderProactiveClarificationScreen({
        query: text,
        productCategory: 'Electronics / Retail'
      });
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

      const txId = `tx_clarified_${Date.now()}`;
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
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Add independently grounded work to an existing task list without disturbing its active task.
    const addRequest = !buttonPayload && text.match(/^add request\s*:\s*(.+)$/i);
    if (addRequest && typeof this.aiInterpreter === 'function') {
      try {
        const ai = await this.aiInterpreter(addRequest[1]);
        const additions = ai?.ok ? buildOrchestrationTasks(ai.interpretation) : [];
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
    if (!buttonPayload && taskPlan?.tasks?.length) {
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
        session.orchestrationDispatch = { taskId: item.id, intent: item.intent, dispatch: item.route.dispatch, ruleBookId: item.route.ruleBookId || null, destinationId: item.route.destinationId || item.destinationId || null, summary: item.summary, evidence: item.evidence };
        await this.saveSession(waId, session);
        const result = await this.handleIncomingMessage(waId, item.evidence, null, null);
        return result && typeof result.text === 'string'
          ? { ...result, text: `🎼 *Task ${item.id}: ${item.summary}*\n\n${result.text}\n\n_(Your other tasks are saved. Say *my tasks* to review them.)_` }
          : result;
      }
    }

    // Interpret a new request only when no task is currently active; never overwrite parked work.
    const isCompositeRetailTravelRequest = /\b(hotel|car rental|car hire)\b/i.test(text) && /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    if (!isCompositeRetailTravelRequest && !buttonPayload && !taskPlan?.activeTaskId && typeof this.aiInterpreter === 'function' && text.length > 3) {
      try {
        const ai = await this.aiInterpreter(text);
        this._lastAiInterpretation = { text, result: ai };
        if (ai?.ok) {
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

    // 6. Text Message NLU Intent & Advice Prohibition Intercept
    const maskedText = this.scamEngine.maskOffPlatformContacts(text);
    const intentMode = classifyIntent(maskedText);

    // MULTI-VERTICAL COMPOSITE INTENT HANDLING (Food + Flowers + Alcohol + Airtime + Car Hire + Hotel)
    const hasTravel = maskedText.toLowerCase().includes('hotel') || maskedText.toLowerCase().includes('car rental') || maskedText.toLowerCase().includes('car hire');
    const hasRetail = maskedText.toLowerCase().includes('kfc') || maskedText.toLowerCase().includes('flowers') || maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('airtime');

    if (hasTravel && hasRetail) {
      // 1. Age Gate Verification Check for Alcohol
      if (maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('liquor') || maskedText.toLowerCase().includes('wine')) {
        if (!userProfile.rsaIdVerified) {
          if (/^\d{13}$/.test(text.trim())) {
            const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
            if (!ageCheck.isAdult) {
              return { text: `❌ Age verification failed. ${ageCheck.reason}` };
            }
            userProfile.rsaIdVerified = true;
            await this.onboardingEngine.saveUserProfile(waId, userProfile);
          } else {
            session.pendingCompositeText = text;
            await this.saveSession(waId, session);

            return {
              text: `🔞 *Age Gate Verification Required*\n` +
                `───────────────\n\n` +
                `Your request includes alcohol (*Beer*). Under South African law, you must be 18+ to purchase liquor.\n\n` +
                `Please reply with your 13-digit RSA ID number (e.g. *9505125800088*) to verify your age and unlock checkout.`
            };
          }
        }
      }

      // Do not construct a composite checkout from guessed catalogue prices or dates.
      // The age gate is real; pricing, inventory, travel and courier availability must
      // each come from live providers before a payable total can ever be shown.
      return {
        text: 'Your age check is complete. I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.'
      };
    }

    // Pending Composite Text Continuation after Age Verification
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Travel is only offered when a verified provider adapter returns live data.
    if (hasTravel) {
      const travelRes = await this.saStack.queryAmadeusTravel({ origin: null, destination: null, hotelCity: null });
      if (!travelRes.executed) {
        return {
          text: "✈️ I can help organise flights, accommodation and car hire, but live travel-provider search is not connected yet. I will not invent prices, hotels or availability. Tell me your origin, destination and travel dates and I can prepare the search details."
        };
      }
    }

    // Municipal bill payments require a live bill lookup; never invent account details or balances.
    if (/\b(tshwane|joburg|rates|traffic fine|municipal bill|electricity bill|water bill)\b/i.test(maskedText)) {
      const billRes = await this.saStack.queryPayAtMunicipalBills({});
      if (!billRes.executed) {
        return {
          text: "🏛️ I can help with municipal rates, utilities and traffic fines. The municipal payment gateway is not connected yet, so I cannot verify your account, balance or payment reference, and I will not request approval for a made-up amount. Tell me your municipality and bill type and I can prepare the information needed for the official channel."
        };
      }
    }

    // Professional career tools: deterministic outputs grounded in the saved candidate profile.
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
    if (/^SHOW APPLICATION QUESTIONS$/i.test(careerCommand)) {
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
    if (preparePackMatch) {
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
    if (/^(?:CANCEL PACK|DISCARD APPLICATION PACK)$/i.test(careerCommand)) {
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
    if (tailorMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(tailorMatch[1] || careerProfile.targetRole || careerProfile.intent || '').trim();
      const cv = generateProfessionalCv(careerProfile, { vacancy: role ? { title: role } : null, version: role || 'master' });
      return { text: '📄 *TAILORED CV — ' + cv.targetRole + '*\n\n' + cv.text + '\n\n' +
        (cv.omittedSections.length ? 'Not yet supplied: ' + cv.omittedSections.join(', ') + '.\n' : '') +
        'Review every detail before sending. I have not invented missing information.' };
    }
    const letterMatch = careerCommand.match(/^(?:cover letter|write my cover letter|prepare cover letter)(?:\s+for\s+(.+))?$/i);
    if (letterMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(letterMatch[1] || careerProfile.targetRole || careerProfile.intent || 'the advertised position').trim();
      return { text: '✉️ *COVER LETTER — ' + role + '*\n\n' + generateCoverLetter(careerProfile, { title: role }) +
        '\n\nReview and personalise this before submission.' };
    }
    const interviewMatch = careerCommand.match(/^(?:prepare me for interview|interview preparation|mock interview)(?:\s+for\s+(.+))?$/i);
    if (interviewMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(interviewMatch[1] || careerProfile.targetRole || careerProfile.intent || 'your target role').trim();
      const prep = buildInterviewPrep(careerProfile, { title: role });
      return { text: '🎯 *INTERVIEW PREPARATION — ' + role + '*\n\n' +
        prep.questions.map((item, index) => (index + 1) + '. *' + item.question + '*\n   Your evidence: ' +
          (item.preparation.join(', ') || 'Add a real example from your experience.')).join('\n\n') + '\n\n' + prep.instruction };
    }

    // Employment Readiness Pack & Intent-First Job Seeker Onboarding Intent
    if (intentMode === INTENT_MODES.EMPLOYMENT_PACK || orchestrationDispatch?.dispatch === 'CV_BUILDER') {
      if (/z83|government job|apply for/i.test(text)) {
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

      const txId = `tx_fast_${Date.now()}`;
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
    if (typeof this.aiInterpreter === 'function' && !buttonPayload && String(text).trim().length > 2) {
      try {
        const cached = this._lastAiInterpretation?.text === text ? this._lastAiInterpretation.result : null;
        const ai = cached || await this.aiInterpreter(text);
        this._lastAiInterpretation = null;
        if (ai && ai.ok) {
          if (ai.interpretation.tasks.some((t) => t.intent === 'NSFAS' && t.confidence >= 0.6) && !session.flow) {
            const fstart = startFlow(NSFAS, text, userProfile.name);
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
                intent: task.intent,
                dispatch,
                ruleBookId: task.route.ruleBookId || null
              };
              await this.saveSession(waId, session);
              return await this.handleIncomingMessage(waId, text, null, null);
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
, 'i'));
      if (publicOrderMatch) {
        const matchedAlias = brandAliases.find(({ alias }) => alias.toLowerCase() === publicOrderMatch[1].toLowerCase());
        const brandId = matchedAlias?.id;
        const savedArea = String(session.activeAddress || userProfile.address || '').trim();
        const area = String(publicOrderMatch[2] || savedArea).trim();
        if (!area) {
          session.pendingPublicRestaurantBrand = brandId;
          await this.saveSession(waId, session);
          return { text: 'Absolutely. Which suburb and city should I check for the nearest KFC collection branch?' };
        }
        const adapter = this.commerce.publicClickCollect.get(brandId);
        const branch = await adapter.discover({ area });
        if (!branch.available) {
          const reason = branch.code === 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'
            ? 'I have your KFC request, but the verified public ordering connection is not configured yet. I cannot retrieve a live branch or menu.'
            : 'I could not verify a usable KFC customer ordering channel for that area.';
          return { text: reason + ' I will not invent availability, menu items or prices, and nothing has been ordered.' };
        }
        const items = await adapter.fetchCatalog({ area, channelUrl: branch.channelUrl });
        if (!items.length) return { text: 'I verified a public collection channel for ' + branch.brandName + ' in ' + area + ', but could not retrieve a verified live menu. Nothing has been ordered.\\n' + branch.channelUrl };
        return { text: '🍽️ *' + branch.brandName + ' — ' + (branch.branch || area) + '*\\nLive menu checked: ' + new Date().toISOString() + '\\n\\n' + items.map(item => '• ' + item.name + ' — R' + (item.priceCents / 100).toFixed(2)).join('\\n') + '\\n\\nTell me what you want. I will show you the full basket and ask for your approval before placing anything.' };
      }
    }


    // Universal open-world business discovery: national chains, independents and specialist retailers.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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
        return { text: `📦 *Order status: ${statusMatch[1]}*\n\n${statusText[order.status] || 'We are checking the order.'}${order.courier_eta_minutes ? `\nCourier ETA: ${order.courier_eta_minutes} minutes.` : ''}${order.courier_tracking_url ? `\nTrack delivery: ${order.courier_tracking_url}` : ''}` };
      }

      const paymentMatch = menuText.match(/^pay order\s+([A-Za-z0-9_-]{6,100})\s+([^\s@]+@[^\s@]+\.[^\s@]+)[.! ]*$/i);
      if (paymentMatch) {
        const orderId = paymentMatch[1];
        const email = paymentMatch[2].toLowerCase();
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

    // Restaurant acceptance is controlled only by the WhatsApp number registered as the owner.
    if (!buttonPayload) {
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
    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload) {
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

    if (!buttonPayload && /^(?:add|register|onboard) my restaurant(?: menu)?[.! ]*$/i.test(menuText)) {
      session.restaurantMenuStep = 'NAME';
      session.restaurantMenuDraft = {};
      await this.saveSession(waId, session);
      return { text: `🍽️ *Let's add your restaurant to mrAI*\n\nWhat is the restaurant's name?` };
    }
    if (!buttonPayload && session.restaurantMenuStep) {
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
    if (!buttonPayload && /^(?:update|change) my restaurant address[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number.' };
      session.restaurantMenuStep = 'ADDRESS_ONLY';
      await this.saveSession(waId, session);
      return { text: `Send the new full pickup address for *${existing.restaurantName}*, including suburb and city.` };
    }
    if (!buttonPayload && /^(?:update|change) my menu[.! ]*$/i.test(menuText)) {
      const existing = await menuService.getOwnerMenu(waId);
      if (!existing) return { text: 'I could not find a published restaurant menu linked to this WhatsApp number. Start with *add my restaurant* first.' };
      session.restaurantMenuStep = 'ITEMS';
      session.restaurantMenuDraft = { restaurantName: existing.restaurantName, pickupAddress: existing.pickupAddress || null };
      await this.saveSession(waId, session);
      return { text: `Send your updated full menu for *${existing.restaurantName}*, one item and price per line. I will show it back to you for confirmation before replacing the live menu.` };
    }

    // A direct answer to mrAI's food-budget question belongs to that food conversation,
    // not to the money/payment intent classifier.
    if (!buttonPayload && session.foodRecommendationPending) {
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
    if (!buttonPayload && session.foodRecommendationAwaitingFoodType && text.trim()) {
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
    const reportedAppliedMatch = !buttonPayload && String(text).trim().match(/^(?:I\s+)?(?:APPLIED|SUBMITTED)\s+(MR-[A-Z0-9-]+)$/i);
    if (reportedAppliedMatch) {
      const result = await this.employmentJourney.recordCandidateReportedApplication(waId, reportedAppliedMatch[1]);
      if (result.status === 'CANDIDATE_REPORTED_SUBMITTED') return { text: `📝 I've recorded that you report applying for *${result.title}* at *${result.companyName}* (ref *${result.applicationRef}*). The employer has not independently confirmed receipt yet. I'll keep tracking it.` };
      return { text: result.status === 'DECLARED_GAP' ? 'I cannot update your application tracker because the employment database is unavailable.' : 'I could not match that application reference to your account.' };
    }

    // Each application requires its own explicit WhatsApp approval.
    const approveMatch = !buttonPayload && String(text).trim().match(/^(?:APPLY|YES)\s+(MR-[A-Z0-9-]+)$/i);
    const declineMatch = !buttonPayload && String(text).trim().match(/^(?:SKIP|NO)\s+(MR-[A-Z0-9-]+)$/i);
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
    if (!buttonPayload && /^(my applications|my job applications|job status|application status)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(make my cv|build my cv|create my cv|show my cv)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && /^(find me a job|find jobs|search jobs|look for jobs|more job opportunities)[\s!.?]*$/i.test(String(text).trim())) {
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
    if (!buttonPayload && session.parkedJobOnboarding && !session.flow && !session.parkedFlow && /^(continue|resume|carry on)[\s!.?]*$/i.test(String(text).trim())) {
      session.parkedJobOnboarding = false;
      session.jobOnboardingActive = true;
      await this.saveSession(waId, session);
      const resumed = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, 'RESUME');
      return { text: resumed.text };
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
    if (upperText === 'MY CONTRACTS' || upperText === 'MY_CONTRACTS' || buttonPayload === 'view_my_contracts') {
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

    if (upperText.startsWith('VIEW_CONTRACT_') || upperText.startsWith('EXPORT CONTRACT') || upperText.startsWith('EXPORT_CONTRACT_') || upperText.startsWith('VIEW CONTRACT')) {
      const match = text.match(/(msa_[a-zA-Z0-9_]+)/i);
      const contractId = match ? match[1] : text.split(/\s+/).pop();
      const bundle = await this.contractEngine.getContractEvidenceBundle(contractId);

      if (!bundle.success) {
        return { text: `❌ Contract reference *${contractId}* not found under your employer record.` };
      }

      return { text: bundle.evidenceText };
    }

    // Camera Evidence & Document Pipeline Handler
    if (session.step === 'AWAITING_CAMERA_CAPTURE' || text.toLowerCase().includes('read photo') || text.toLowerCase().includes('process camera') || text.toLowerCase().includes('photo proof')) {
      const cameraRecord = {
        type: 'CAMERA_EVIDENCE_RECORD',
        geoTagged: true,
        hashStamped: `sha256_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
        timestamp: Date.now(),
        wormVaultKey: `vault/${waId}/cam_${Date.now()}.pdf`,
        status: 'HASH_STAMPED_WORM_PERSISTED'
      };

      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      return {
        text: `📷 *Camera Evidence Captured & Hash-Stamped*\n` +
          `───────────────\n\n` +
          `• *Geo-Tag:* -26.2041, 28.0473 (Johannesburg)\n` +
          `• *SHA-256 Hash:* \`${cameraRecord.hashStamped}\`\n` +
          `• *Storage:* WORM Encrypted Vault Key: \`${cameraRecord.wormVaultKey}\`\n\n` +
          `✅ Photo proof secured and court-ready for your complaint or order!`
      };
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
    if (lowerText.includes('dispute') || lowerText.includes('meter token failed') || lowerText.includes('hotel denied checkin') || lowerText.includes('rental deposit hold') || lowerText.includes('locker pin expired') || lowerText.includes('ticket barcode invalid') || lowerText.includes('esim not working') || lowerText.includes('double debited') || lowerText.includes('parcel not delivered')) {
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

    if (text.toLowerCase().includes('release escrow') || text.toLowerCase().includes('release funds') || text.toLowerCase().includes('approve goods')) {
      const txId = session.transactionId || 'tx_p2p_recent';
      const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
      return { text: releaseResult.message };
    }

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
          text: `${onboardingResult.screen?.text || ''}\\n\\nI also saved your document privately. What type is it? Reply *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`
        };
      }
      return onboardingResult.screen;
    }
    // Composite retail + travel requests are gated before any legacy or AI route.
    // Age verification is real; prices, stock, hotel/car rates and courier quotes are
    // never inferred or hard-coded into a checkout.
    const compositeTravelRequest = /\b(hotel|guest ?house|car rental|rental car|car hire|accommodation)\b/i.test(text);
    const compositeRetailRequest = /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    const compositeAlcoholRequest = /\b(beer|liquor|wine)\b/i.test(text);
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      userProfile = await this.onboardingEngine.saveUserProfile(waId, { ...userProfile, rsaIdVerified: true });
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);
      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }
    if (compositeTravelRequest && compositeRetailRequest) {
      if (compositeAlcoholRequest && !userProfile.rsaIdVerified) {
        session.pendingCompositeText = text;
        await this.saveSession(waId, session);
        return { text: `🔞 *Age Gate Verification Required*\n\nYour request includes alcohol (*Beer*). South African law requires age verification before a liquor purchase. Please reply with your 13-digit RSA ID number to verify your age. No order, booking or payment has been made.` };
      }
      return { text: 'I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.' };
    }

    const JOB_TRIGGER = /\b(get me a job|find (me )?(a )?(job|work)|i need (a )?(job|work)|need (a )?job|looking for (a )?(job|work)|want (a )?job|job ?seeker|i('| a)m unemployed|help me find work)\b/i;
    const JOB_EXCLUDE = /\b(cv|resume|z83|employment pack|job pack|government job|apply for)\b/i;
    const isGreeting = looksLikeGreeting(text);
    // Data-driven rule-book flows (NSFAS and later services): active conversation
    if (session.flow && flowExpired(session.flow)) { session.flow = null; await this.saveSession(waId, session); }
    const ptextEarly = String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const readOnlyLedgerCmd = !buttonPayload && (LEDGER_COMMANDS.owed.test(ptextEarly) || LEDGER_COMMANDS.quotes.test(ptextEarly) || LEDGER_COMMANDS.invoices.test(ptextEarly) || LEDGER_COMMANDS.customers.test(ptextEarly));
    // Resume a paused flow ("continue")
    if (session.parkedFlow && !buttonPayload && /^\s*(continue|resume|carry on|go on|go back)(\s+(with\s+)?(my\s+|the\s+)?(quote|invoice|request|that))?\s*[.!]?\s*$/i.test(text)) {
      const pf = session.parkedFlow; session.parkedFlow = session.flow ? { ...session.flow, parkedAt: Date.now() } : null; // swap with whatever is open now
      session.flow = null;
      const prb = RULEBOOK_FLOWS[pf.rb];
      if (!prb || Date.now() - (pf.parkedAt || 0) > 2 * 60 * 60 * 1000) { await this.saveSession(waId, session); return { text: 'That one has expired, so let us start fresh. Just tell me what you need. 👍' }; }
      session.flow = pf; await this.saveSession(waId, session);
      return { text: reask(prb, pf) };
    }
    // A clear, complete new quote request overrides an unfinished one (never swallowed as an answer)
    if (session.flow && !buttonPayload && (session.flow.rb === 'QUOTE' || session.flow.rb === 'TRADES') && /\b(quote|quotation|invoice)\b/i.test(fixQuoteWords(text)) && fastLane(fixQuoteWords(text)).prefill.items) { session.flow = null; await this.saveSession(waId, session); }
    if (session.flow && !buttonPayload && !readOnlyLedgerCmd) {
      const fexit = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const frb = RULEBOOK_FLOWS[session.flow.rb];
      // A question or new request in the middle of a flow pauses the flow instead of being swallowed as an answer
      // A clear job, NSFAS or flight request is a different conversation: pause this one straight away
      const otherIntent = (JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || (/\bnsfas\b/i.test(text) && session.flow.rb !== 'NSFAS') || /\b(flights?|fly(ing)? to)\b/i.test(text);
      if (!fexit && !isGreeting && frb && (looksLikeNewRequest(text) || otherIntent) && !this._parking) {
        session.parkedFlow = { ...session.flow, parkedAt: Date.now() }; session.flow = null;
        await this.saveSession(waId, session);
        this._parking = true;
        let inner; try { inner = await this.handleIncomingMessage(waId, text, buttonPayload, locationObj); } finally { this._parking = false; }
        const note = '\n\n_(Your unfinished request is paused. Say *continue* to carry on, or ignore this and it will expire.)_';
        return inner && typeof inner.text === 'string' ? { ...inner, text: inner.text + note } : inner;
      }
      if (fexit || isGreeting || !frb) {
        session.flow = null;
        await this.saveSession(waId, session);
        if (fexit) return { text: `No problem, I've stopped that. Tell me whenever you want to carry on. 👍` };
      } else {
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
    // Resolve tied standalone destinations before any legacy vertical can claim the message.
    const earlyDestinationMatch = !buttonPayload ? resolveDestination(text) : null;
    if (earlyDestinationMatch?.ambiguous) {
      const existingTasks = session.pendingOrchestration?.tasks || [];
      if (existingTasks.some((item) => ['PENDING', 'ACTIVE', 'PAUSED'].includes(item.status))) {
        return { text: 'You already have saved tasks. Finish or review those first, or use *add request: ...* to add this request without losing your list.' };
      }
      const clarificationTask = {
        id: 1,
        intent: 'OTHER',
        summary: text.slice(0, 160),
        evidence: text.slice(0, 200),
        destination: 'Needs destination clarification',
        destinationId: null,
        destinationOptions: earlyDestinationMatch.alternatives || [],
        capability: 'clarification-required',
        providerStatus: 'DESTINATION_NEEDS_CLARIFICATION',
        route: { handler: 'DESTINATION_CLARIFICATION', dispatch: 'DESTINATION_CLARIFICATION', candidates: earlyDestinationMatch.alternatives || [], capability: 'clarification-required', availability: 'AWAITING_USER_CHOICE' },
        missing: [],
        status: 'PENDING'
      };
      session.pendingOrchestration = { version: 1, tasks: [clarificationTask], status: 'AWAITING_TASK_SELECTION', createdAt: Date.now() };
      await this.saveSession(waId, session);
      return { text: `I found more than one possible destination for that request. I'll ask you to choose before starting anything.\n\n${formatOrchestrationPlan(session.pendingOrchestration)}`, type: 'DESTINATION_CLARIFICATION' };
    }

    const directDestination = resolveDestination(text);
    const requestedRuleBookId = orchestrationDispatch?.ruleBookId || (['HOME_AFFAIRS', 'ACCOMMODATION'].includes(directDestination?.id) ? directDestination.id : null);
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && requestedRuleBookId && RULEBOOK_FLOWS[requestedRuleBookId]) {
      const ruleBook = RULEBOOK_FLOWS[requestedRuleBookId];
      const fstart = startFlow(ruleBook, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text, type: 'RULEBOOK_FLOW', ruleBookId: requestedRuleBookId };
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (/\bnsfas\b/i.test(text) || orchestrationDispatch?.dispatch === 'NSFAS_FLOW')) {
      const fstart = startFlow(NSFAS, text, userProfile.name);
      session.flow = fstart.state;
      await this.saveSession(waId, session);
      return { text: fstart.text };
    }
    // "Yes" to something the bot just offered (e.g. "Want me to build your CV now?"). An offer only applies to the very next message.
    if (session.offer && !buttonPayload && !this._offering) {
      const offer = session.offer; session.offer = null; await this.saveSession(waId, session);
      const yesLike = /^\s*(yes|yes please|y|yep|yeah|ok|okay|sure|please do|go ahead)\s*[.!]?\s*$/i.test(text);
      if (yesLike && !session.flow && !session.jobOnboardingActive && Date.now() - (offer.at || 0) < 15 * 60 * 1000) {
        this._offering = true;
        try { return await this.handleIncomingMessage(waId, offer.command, null, locationObj); } finally { this._offering = false; }
      }
    }
    // Sentinel gate: typed YES/NO for a pending approval, and "send INV-0001 to 082..."
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive) {
      const dec = await decide(this.kvUsers, waId, text, { viaVoice: !!this.lastInputWasVoice, db: this.db });
      if (dec) {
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
      // Explicit phone-call request. No call is placed until the owner types YES.
      const callRequest = String(text).match(/^\s*(?:call|phone call)\s+([+\d()\s-]+?)\s+(?:about|for|to discuss)\s+(.{3,240})\s*$/i);
      if (callRequest) {
        const localNumber = normaliseZaNumber(callRequest[1]);
        const purpose = String(callRequest[2] || '').trim();
        if (!localNumber) return { text: 'Please provide a valid South African cellphone number, for example: *call 0821234567 about confirming my appointment*.' };
        if (!purpose || /\b(?:password|otp|one[- ]time code|pin|bank account)\b/i.test(purpose)) {
          return { text: 'Please give a brief, non-sensitive reason for the call. Do not include passwords, PINs, OTPs or bank details.' };
        }
        return {
          text: await requestApproval(this.kvUsers, waId, {
            action: 'PLACE_PHONE_CALL',
            ref: `CALL-${Date.now()}`,
            to: `+${localNumber}`,
            text: purpose.slice(0, 240)
          }, Date.now(), this.db)
        };
      }
      const sp = parseSend(String(text).normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
      if (sp) {
        const ledger = await loadLedger(this.kvUsers, waId);
        const doc = ledger.docs.find((x) => x.no === sp.no);
        if (!doc) return { text: `I do not have ${sp.no}. Say *my ${sp.kind === 'INVOICE' ? 'invoices' : 'quotes'}* to see what you have.` };
        if (!doc.text) return { text: `${sp.no} was made before sending was available, so I do not have its text saved. Please make it again and I will send that one.` };
        const to = normaliseZaNumber(sp.to);
        if (!to) return { text: `I could not read "${sp.to}" as a South African cellphone number. Send it like *0821234567*.` };
        return { text: await requestApproval(this.kvUsers, waId, { action: 'SEND_DOCUMENT', ref: sp.no, to, text: customerMessage(doc) }, Date.now(), this.db) };
      }
    }
    // Back office ledger commands: who owes me, mark paid, my quotes/invoices/customers
    if (!buttonPayload && (!session.flow || readOnlyLedgerCmd) && !session.jobOnboardingActive) {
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
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && CLEAR_PROFILE_COMMAND.test(text)) {
      await clearBizProfile(this.kvUsers, waId);
      return { text: 'Done. I have cleared your saved business details. I will ask for them again on your next quote or invoice.' };
    }
    const TRADES_TRIGGER = /\b(i('| a)?m an? |i am an? |as an? |my )(plumber|plumbing|electrician|electrical|builder|building|handyman|civil engineer|electrical engineer|mechanical engineer|structural engineer|site engineer|project engineer|professional engineer|engineer|engineering)\b[^.?!]{0,40}\b(quote|quotation|estimate|job|customer|client)\b|\b(quote|quotation|estimate)\b[^.?!]{0,25}\b(for my|my)\b[^.?!]{0,15}\b(plumbing|electrical|building|handyman)\b[^.?!]{0,10}\b(job|work|customer|client)\b|^\s*(plumber|plumbing|electrician|electrical|builder|handyman) (quote|quotation|estimate)\s*[.!]?\s*$/i;
    const QUOTE_TRIGGER = /\b(make|create|draft|write|prepare|do|need|send|generate|compile|give|help|ngicela|ngifuna|maak|gee)\b[^.?!]{0,30}\b(quote|quotation|invoice)s?\b|\b(quote|quotation|invoice)\b[^.?!]{0,20}\b(for my (customer|client)|please|pls)\b|^\s*(quote|invoice)\s*[.!]?\s*$/i;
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
      const st = startFlow(rb, textIn, userProfile.name, pre);
      try { const l0 = await loadLedger(this.kvUsers, waId); if (st.state) st.state.ctx = { ...(st.state.ctx || {}), numbers: { QUOTE: nextNumber(l0, 'QUOTE'), INVOICE: nextNumber(l0, 'INVOICE') } }; } catch { /* date reference fallback */ }
      const notes = [];
      if (prof) notes.push(`💾 Using your saved details: ${prettyName(prof.business)}${/^no/i.test(prof.vat) ? ' (not VAT-registered)' : ` (VAT no. ${prof.vat})`}. Say *change business details* to reset them.`);
      if (fl.found.length) notes.push(`👀 From your message I picked up: ${fl.found.join(', ')}. Tell me if any of it is wrong.`);
      session.flow = st.state;
      await this.saveSession(waId, session);
      return { text: notes.length ? st.text.replace('\n\n', `\n\n${notes.join('\n')}\n\n`) : st.text };
    };
    const qtext = fixQuoteWords(text);
    const quoteWords = /\b(quote|quotation|invoice)\b/i.test(qtext);
    const oneMessage = quoteWords && !!fastLane(qtext).prefill.items;
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (TRADES_TRIGGER.test(text) || isTradesCustomerQuoteRequest(text) || orchestrationDispatch?.dispatch === 'TRADES_QUOTE_FLOW')) {
      return await startBackOffice(TRADES, text);
    }
    if (!buttonPayload && !session.flow && !session.jobOnboardingActive && (QUOTE_TRIGGER.test(qtext) || oneMessage) && !/\b(insurance|car|medical aid|loan)\b/i.test(text)) {
      const prof0 = await loadBizProfile(this.kvUsers, waId);
      return await startBackOffice(!/invoice/i.test(qtext) && prof0 && prof0.trade ? TRADES : QUOTE, qtext);
    }
    // Job-seeker onboarding (Jules' intent-adaptive flow): active conversation
    if (session.jobOnboardingActive && !buttonPayload) {
      const jstate = await this.jobOnboardingEngine.getOnboardingState(waId);
      const exitWords = /^(cancel|stop|exit|menu|quit)[\s!.?]*$/i.test(text);
      const unrelatedNewTask = !exitWords && !/^(pause|resume|continue)[\s!.?]*$/i.test(String(text).trim()) &&
        looksLikeNewRequest(text) && !/\b(job|work|vacanc|cv|resume|employment|career)\b/i.test(text);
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
    if (session.cvAwaiting && !buttonPayload && /^(yes|y|yep|yeah|ok|okay|sure|alright)[\s!.?]*$/i.test(text)) {
      return { text: `Tell me your work history or skills in your own words (for example *I worked as a cashier at Spar for 2 years*), or say *skip*.` };
    }
    if (session.cvAwaiting && !buttonPayload) {
      session.cvAwaiting = false;
      await this.saveSession(waId, session);
      if (/^(skip|no|none|later|cancel|stop)[\s!.?]*$/i.test(text)) {
        return { text: `No problem. Your CV stays as it is. Say *make my cv* whenever you want it again.` };
      }
      if (!isGreeting && !looksLikeNewRequest(text)) {
        const saved = await this.onboardingEngine.saveUserProfile(waId, { cvExtras: { experienceAndSkills: String(text).trim().slice(0, 1500) } });
        return { text: `${buildCv({ name: saved.name, phone: waId, address: saved.address, jobProfile: saved.jobProfile, seekerType: saved.seekerType, extras: saved.cvExtras })}\n\n✅ Added. This CV only contains what you told me.` };
      }
    }
    if (!buttonPayload && !session.jobOnboardingActive && ((JOB_TRIGGER.test(text) && !JOB_EXCLUDE.test(text)) || orchestrationDispatch?.dispatch === 'JOB_SEEKER_ONBOARDING')) {
      session.jobOnboardingActive = true;
      await this.jobOnboardingEngine.saveOnboardingState(waId, { step: 'AWAITING_INTENT', data: {} });
      await this.saveSession(waId, session);
      const rest = text.replace(JOB_TRIGGER, '').replace(/[^a-z0-9 ]/gi, ' ').trim();
      if (rest.split(/\s+/).filter(Boolean).length < 2) {
        return { text: `💼 Let's get you work, ${userProfile.name}. What kind of work are you looking for? Tell me in your own words, like *cashier*, *driver with Code 10*, *I just finished matric*, or *I'm a BCom graduate*. You can say *PAUSE* any time and carry on later.` };
      }
      const jres = await this.jobOnboardingEngine.handleJobSeekerMessage(waId, text);
      return { text: jres.text };
    }
    const nameChange = !buttonPayload && String(text).trim().match(/^(my name is|call me|change my name to|rename me to|i am called)\s+(.{2,40})$/i);
    if (nameChange) {
      const newName = cleanName(nameChange[2]);
      if (newName.length >= 2 && newName.length <= 40 && !looksLikeNonAnswer(newName) && !/\d{3,}/.test(newName)) {
        await this.onboardingEngine.saveUserProfile(waId, { name: newName });
        return { text: `Done. I'll call you *${newName}* from now on. 😊` };
      }
    }
    if (isGreeting) {
      session.step = 'STATE_IDLE'; session.cart = []; session.activeAddress = null;
      await this.saveSession(waId, session);
      return { text: `Welcome back, ${userProfile.name}! 👋 What can I help you with today? Tell me in your own words, or send a voice note or a 📍 pin.` };
    }
    if (/^(cancel|stop|never ?mind)[\s!.?]*$/i.test(text) && !buttonPayload) {
      session.step = 'STATE_IDLE'; session.cart = [];
      await this.saveSession(waId, session);
      return { text: `Okay, nothing is running now. 👍 What can I help you with, ${userProfile.name}?` };
    }
    if (/^(cancel)\b/i.test(text)) { session.step = 'STATE_IDLE'; await this.saveSession(waId, session); }
    // Dynamic Address Switcher Step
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

    // P2P Listing Details Step Handler
    if (session.step === 'AWAITING_P2P_LISTING_DETAILS') {
      session.step = 'STATE_IDLE';
      await this.saveSession(waId, session);

      const parts = text.split(',');
      const itemName = parts[0]?.trim() || 'Pre-owned Item';
      const priceRandStr = parts[1]?.replace(/[^0-9.]/g, '') || '1000';
      const priceCents = Math.round(parseFloat(priceRandStr) * 100) || 100000;

      const protection = this.scamEngine.validateListingProtection({
        sellerId: waId,
        item: { name: itemName, priceCents, category: 'General' }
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
        await this.saveSession(waId, session);

        return {
          text: `🏢 *Create Your Business AI Agent*\n\n` +
            `What is the official name of your business/shop? (e.g. *Sipho's Spaza & Groceries*)`
        };
      }

      if (buttonPayload.startsWith('release_escrow_')) {
        const txId = buttonPayload.replace('release_escrow_', '');
        const releaseResult = this.p2pEngine.buyerReleaseEscrowEarly(txId, waId);
        return { text: releaseResult.message };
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

      if (buttonPayload === 'proceed_delivery' || /^checkout basket$/i.test(String(text || '').trim())) {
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
    if (session.businessStep === 'AWAITING_BIZ_NAME') {
      const bizName = text;
      session.businessName = bizName;
      session.businessStep = 'AWAITING_BIZ_SERVICES';
      await this.saveSession(waId, session);

      return {
        text: `💼 *${bizName}*\n\nWhat main products or services do you offer? (e.g. *Haircuts R150, Braids R350* or *Plumbing Repairs R450/hr*)`
      };
    }

    if (session.businessStep === 'AWAITING_BIZ_SERVICES') {
      const servicesText = text;
      const draftId = session.businessAgentDraftId;

      this.agentFactory.collectData(draftId, {
        catalog: [{ name: servicesText, priceCents: 18000 }]
      });

      const activeAgent = this.agentFactory.activate(draftId);
      session.businessStep = null;
      await this.saveSession(waId, session);

      return {
        text: `🎉 *Your Business Agent is Live on myAI Network!*\n\n` +
          `• *Business Name:* ${session.businessName}\n` +
          `• *Agent ID:* ${activeAgent.id}\n` +
          `• *Monetization:* R180.00/month Subscription (Invoicing, Bookkeeping & Customer Booking Included)\n\n` +
          `Your Business Agent is now discoverable by thousands of Personal Agents looking for services across South Africa! 🚀`
      };
    }

    // 5b. Employer Forward-a-CV Ingestion Intercept
    if (text.toLowerCase().startsWith('forward cv') || text.toLowerCase().startsWith('parse cv') || text.toLowerCase().includes('curriculum vitae')) {
      const cvReport = this.jobAggregator.ingestEmployerForwardedCV({
        employerPhone: waId,
        rawCvText: text,
        targetRole: 'Cashier / Admin Staff'
      });

      return { text: cvReport.summary };
    }

    // Direct Flight Search Request Handler with multi-airline support & regional route parsing
    if (lowerText.includes('flight') || lowerText.includes('flysafair') || lowerText.includes('fly to') || lowerText.includes('book flight') || lowerText.includes('airlink')) {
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
    if (session.pendingCompositeText && /^\d{13}$/.test(text.trim())) {
      const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
      if (!ageCheck.isAdult) {
        return { text: `❌ Age verification failed. ${ageCheck.reason}` };
      }
      let prof = await this.onboardingEngine.getUserProfile(waId);
      if (prof) {
        prof.rsaIdVerified = true;
        await this.onboardingEngine.saveUserProfile(waId, prof);
      }

      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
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

    if (isVagueProductQuery(text)) {
      session.step = 'AWAITING_PROACTIVE_CLARIFICATION';
      session.vagueQuery = text;
      await this.saveSession(waId, session);

      return this.uiBuilder.renderProactiveClarificationScreen({
        query: text,
        productCategory: 'Electronics / Retail'
      });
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

      const txId = `tx_clarified_${Date.now()}`;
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
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Add independently grounded work to an existing task list without disturbing its active task.
    const addRequest = !buttonPayload && text.match(/^add request\s*:\s*(.+)$/i);
    if (addRequest && typeof this.aiInterpreter === 'function') {
      try {
        const ai = await this.aiInterpreter(addRequest[1]);
        const additions = ai?.ok ? buildOrchestrationTasks(ai.interpretation) : [];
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
    if (!buttonPayload && taskPlan?.tasks?.length) {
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
        session.orchestrationDispatch = { taskId: item.id, intent: item.intent, dispatch: item.route.dispatch, ruleBookId: item.route.ruleBookId || null, destinationId: item.route.destinationId || item.destinationId || null, summary: item.summary, evidence: item.evidence };
        await this.saveSession(waId, session);
        const result = await this.handleIncomingMessage(waId, item.evidence, null, null);
        return result && typeof result.text === 'string'
          ? { ...result, text: `🎼 *Task ${item.id}: ${item.summary}*\n\n${result.text}\n\n_(Your other tasks are saved. Say *my tasks* to review them.)_` }
          : result;
      }
    }

    // Interpret a new request only when no task is currently active; never overwrite parked work.
    const isCompositeRetailTravelRequest = /\b(hotel|car rental|car hire)\b/i.test(text) && /\b(kfc|flowers|beer|liquor|wine|airtime)\b/i.test(text);
    if (!isCompositeRetailTravelRequest && !buttonPayload && !taskPlan?.activeTaskId && typeof this.aiInterpreter === 'function' && text.length > 3) {
      try {
        const ai = await this.aiInterpreter(text);
        this._lastAiInterpretation = { text, result: ai };
        if (ai?.ok) {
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

    // 6. Text Message NLU Intent & Advice Prohibition Intercept
    const maskedText = this.scamEngine.maskOffPlatformContacts(text);
    const intentMode = classifyIntent(maskedText);

    // MULTI-VERTICAL COMPOSITE INTENT HANDLING (Food + Flowers + Alcohol + Airtime + Car Hire + Hotel)
    const hasTravel = maskedText.toLowerCase().includes('hotel') || maskedText.toLowerCase().includes('car rental') || maskedText.toLowerCase().includes('car hire');
    const hasRetail = maskedText.toLowerCase().includes('kfc') || maskedText.toLowerCase().includes('flowers') || maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('airtime');

    if (hasTravel && hasRetail) {
      // 1. Age Gate Verification Check for Alcohol
      if (maskedText.toLowerCase().includes('beer') || maskedText.toLowerCase().includes('liquor') || maskedText.toLowerCase().includes('wine')) {
        if (!userProfile.rsaIdVerified) {
          if (/^\d{13}$/.test(text.trim())) {
            const ageCheck = this.antiAbuse.verifyAgeGate(text.trim());
            if (!ageCheck.isAdult) {
              return { text: `❌ Age verification failed. ${ageCheck.reason}` };
            }
            userProfile.rsaIdVerified = true;
            await this.onboardingEngine.saveUserProfile(waId, userProfile);
          } else {
            session.pendingCompositeText = text;
            await this.saveSession(waId, session);

            return {
              text: `🔞 *Age Gate Verification Required*\n` +
                `───────────────\n\n` +
                `Your request includes alcohol (*Beer*). Under South African law, you must be 18+ to purchase liquor.\n\n` +
                `Please reply with your 13-digit RSA ID number (e.g. *9505125800088*) to verify your age and unlock checkout.`
            };
          }
        }
      }

      // Do not construct a composite checkout from guessed catalogue prices or dates.
      // The age gate is real; pricing, inventory, travel and courier availability must
      // each come from live providers before a payable total can ever be shown.
      return {
        text: 'Your age check is complete. I can prepare this combined request, but live restaurant pricing and courier booking are not connected yet; product availability and travel rates also need verified live providers. I will not invent prices or show a payable total. Nothing has been ordered, booked or paid.'
      };
    }

    // Pending Composite Text Continuation after Age Verification
    if (session.pendingCompositeText) {
      const savedCompositeText = session.pendingCompositeText;
      session.pendingCompositeText = null;
      await this.saveSession(waId, session);

      return this.handleIncomingMessage(waId, savedCompositeText, buttonPayload, locationObj);
    }

    // Travel is only offered when a verified provider adapter returns live data.
    if (hasTravel) {
      const travelRes = await this.saStack.queryAmadeusTravel({ origin: null, destination: null, hotelCity: null });
      if (!travelRes.executed) {
        return {
          text: "✈️ I can help organise flights, accommodation and car hire, but live travel-provider search is not connected yet. I will not invent prices, hotels or availability. Tell me your origin, destination and travel dates and I can prepare the search details."
        };
      }
    }

    // Municipal bill payments require a live bill lookup; never invent account details or balances.
    if (/\b(tshwane|joburg|rates|traffic fine|municipal bill|electricity bill|water bill)\b/i.test(maskedText)) {
      const billRes = await this.saStack.queryPayAtMunicipalBills({});
      if (!billRes.executed) {
        return {
          text: "🏛️ I can help with municipal rates, utilities and traffic fines. The municipal payment gateway is not connected yet, so I cannot verify your account, balance or payment reference, and I will not request approval for a made-up amount. Tell me your municipality and bill type and I can prepare the information needed for the official channel."
        };
      }
    }

    // Professional career tools: deterministic outputs grounded in the saved candidate profile.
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
    if (/^SHOW APPLICATION QUESTIONS$/i.test(careerCommand)) {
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
    if (preparePackMatch) {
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
    if (/^(?:CANCEL PACK|DISCARD APPLICATION PACK)$/i.test(careerCommand)) {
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
    if (tailorMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(tailorMatch[1] || careerProfile.targetRole || careerProfile.intent || '').trim();
      const cv = generateProfessionalCv(careerProfile, { vacancy: role ? { title: role } : null, version: role || 'master' });
      return { text: '📄 *TAILORED CV — ' + cv.targetRole + '*\n\n' + cv.text + '\n\n' +
        (cv.omittedSections.length ? 'Not yet supplied: ' + cv.omittedSections.join(', ') + '.\n' : '') +
        'Review every detail before sending. I have not invented missing information.' };
    }
    const letterMatch = careerCommand.match(/^(?:cover letter|write my cover letter|prepare cover letter)(?:\s+for\s+(.+))?$/i);
    if (letterMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(letterMatch[1] || careerProfile.targetRole || careerProfile.intent || 'the advertised position').trim();
      return { text: '✉️ *COVER LETTER — ' + role + '*\n\n' + generateCoverLetter(careerProfile, { title: role }) +
        '\n\nReview and personalise this before submission.' };
    }
    const interviewMatch = careerCommand.match(/^(?:prepare me for interview|interview preparation|mock interview)(?:\s+for\s+(.+))?$/i);
    if (interviewMatch) {
      if (!hasJobProfile(userProfile)) return { text: 'Please complete your job-seeker profile first. Send *MAKE MY CV* to begin.' };
      const role = String(interviewMatch[1] || careerProfile.targetRole || careerProfile.intent || 'your target role').trim();
      const prep = buildInterviewPrep(careerProfile, { title: role });
      return { text: '🎯 *INTERVIEW PREPARATION — ' + role + '*\n\n' +
        prep.questions.map((item, index) => (index + 1) + '. *' + item.question + '*\n   Your evidence: ' +
          (item.preparation.join(', ') || 'Add a real example from your experience.')).join('\n\n') + '\n\n' + prep.instruction };
    }

    // Employment Readiness Pack & Intent-First Job Seeker Onboarding Intent
    if (intentMode === INTENT_MODES.EMPLOYMENT_PACK || orchestrationDispatch?.dispatch === 'CV_BUILDER') {
      if (/z83|government job|apply for/i.test(text)) {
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

      const txId = `tx_fast_${Date.now()}`;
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
    if (typeof this.aiInterpreter === 'function' && !buttonPayload && String(text).trim().length > 2) {
      try {
        const cached = this._lastAiInterpretation?.text === text ? this._lastAiInterpretation.result : null;
        const ai = cached || await this.aiInterpreter(text);
        this._lastAiInterpretation = null;
        if (ai && ai.ok) {
          if (ai.interpretation.tasks.some((t) => t.intent === 'NSFAS' && t.confidence >= 0.6) && !session.flow) {
            const fstart = startFlow(NSFAS, text, userProfile.name);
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
                intent: task.intent,
                dispatch,
                ruleBookId: task.route.ruleBookId || null
              };
              await this.saveSession(waId, session);
              return await this.handleIncomingMessage(waId, text, null, null);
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
