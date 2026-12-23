/**
 * Compose Core 2.0 behind the Worker's existing WhatsApp transport boundary.
 *
 * Core-owned records use env.CORE_DB. Inbound event identity/result fields are
 * bound to the Worker's already-claimed env.DB event using its processing token.
 * No event is re-claimed and no production Worker DB fallback is permitted.
 */
import { createCoreV2Runtime } from '../runtime.js';
import { createWorkerInboundEventBinding } from '../orchestration/workerInboundEventBinding.js';
import { createWhatsAppCoreBridge } from './whatsappCoreBridge.js';
import { createOwnershipGuardedD1 } from './ownershipGuardedDatabase.js';
import { createD1WhatsAppActorLinkStore } from '../identity/d1WhatsAppActorLinkStore.js';
import { createCrossDatabaseLegacyHandover } from '../compatibility/crossDatabaseLegacyJourneyHandover.js';
import { isValidatedInterpretationForMessage } from '../interpretation/validator.js';
import { createResponseOutboxDispatcher } from './responseOutboxDispatcher.js';
import { createTradesNotificationQueue } from '../commerce/tradesNotificationQueue.js';
import { createProfessionalClientIntakeTokenStore } from '../profession/professionalClientIntakeTokenStore.js';
import { createProfessionalClientWhatsAppIdentityStore } from '../profession/professionalClientWhatsAppIdentityStore.js';
import { createProfessionalClientRoomAccessStore } from '../profession/professionalClientRoomAccessStore.js';
import { createPaystackUniversalMerchantPaymentAdapter } from '../commerce/paystackUniversalMerchantPaymentAdapter.js';
import { createPayFastUniversalMerchantPaymentAdapter } from '../commerce/payfastUniversalMerchantPaymentAdapter.js';
import { createUniversalMerchantCourierAdapter } from '../commerce/universalMerchantCourierAdapter.js';
import { CloudflareBrowserRunBridge } from '../commerce/cloudflareBrowserRun.js';
import { createD1GovernmentPortalSessionStore } from './d1GovernmentPortalSessionStore.js';
import { shouldUseManagedGovernmentPortalHandoff } from './governmentPortalHandoffPolicy.js';
import { getSaPublicServiceExecutionPolicy, resolveSaPublicServiceDestination } from '../../lib/saPublicServiceRegistry.js';
import { SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER } from '../../commerce/submissionPartnerAdapter.js';
import { renderTenderCoreResponse } from '../procurement/tenderResponse.js';

const browserCloseAccepted = result => result === 'closing' || result === 'closed' ||
  result?.status === 'closing' || result?.status === 'closed' ||
  result?.success === true || result?.ok === true;

export function createWorkerCoreBridge({
  env,
  senderLock,
  senderPhoneNumber,
  deliverApplicationPack,
  deliverCandidateCv,
  deliverCandidateCvReviewButton,
  executionService = null,
  capabilityAdapters = {},
  modalityAdapters = {},
  modalityAdapterContext = {},
  interpretInbound = null,
  previewOnly = false,
  sendResponseMessage = null,
  sendInteractiveApproval = null,
  merchantPaymentAdapter = null,
  merchantOrderAdapter = null,
  merchantCourierAdapter = null,
  authorizeMerchantRefundReview = null,
  verifyProfessionalVaultConsent = null,
  verifyProfessionalVaultActionApproval = null
} = {}) {
  if (!senderLock?.stub || typeof senderLock.token !== 'string' ||
      !Number.isSafeInteger(senderLock.fence) || senderLock.fence < 1) {
    throw new TypeError('A verified Worker sender lock with token and fence is required');
  }
  if (!/^\d{7,15}$/.test(senderPhoneNumber || '') || senderLock.phoneNumber !== senderPhoneNumber) {
    throw new TypeError('An authenticated normalized sender phone number is required');
  }
  if (previewOnly !== false &&
      !(previewOnly === true && env?.APP_ENV === 'preview' &&
        env?.CORE_V2_PREVIEW_HANDOFF === 'true' &&
        env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true')) {
    throw new TypeError('Core preview-only mode requires all preview safety environment guards');
  }
  if (!env?.DB || typeof env.DB.prepare !== 'function') {
    throw new TypeError('The existing Worker D1 binding is required for inbound event binding');
  }
  if (!env?.CORE_DB || typeof env.CORE_DB.prepare !== 'function' ||
      typeof env.CORE_DB.batch !== 'function') {
    throw new TypeError('A separately provisioned CORE_DB binding is required');
  }

  const assertWriteOwnership = async () => {
    if (senderLock.lost) throw new Error('SENDER_LOCK_LOST');
    const verified = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: senderLock.token })
    });
    if (!verified.ok) {
      senderLock.lost = true;
      throw new Error('SENDER_LOCK_OWNERSHIP_INVALID');
    }
    const current = await verified.json();
    if (current?.fence !== senderLock.fence) {
      senderLock.lost = true;
      throw new Error('SENDER_LOCK_FENCE_MISMATCH');
    }
  };

  // Guard the Worker's event-ledger updates with the same sender fence too.
  // The claim token protects event identity; the Durable Object fence protects
  // the current sender owner. Both checks are required.
  const guardedWorkerDb = createOwnershipGuardedD1(env.DB, assertWriteOwnership);
  const inboundEventStore = createWorkerInboundEventBinding(guardedWorkerDb);
  const actorLinkStore = createD1WhatsAppActorLinkStore(guardedWorkerDb);
  // Intake bearer-token records belong to Worker DB, protected by the same
  // sender-ownership fence as other Worker-owned identity/event writes.
  const professionalClientIntakeTokenStore = createProfessionalClientIntakeTokenStore({ db: guardedWorkerDb });
  // Client identity remains unavailable unless a dedicated keyed phone-hash secret is configured.
  const professionalClientWhatsAppIdentityStore =
    typeof env.MRAI_CLIENT_PHONE_HASH_SECRET === 'string' && env.MRAI_CLIENT_PHONE_HASH_SECRET.length >= 32
      ? createProfessionalClientWhatsAppIdentityStore({
          db: guardedWorkerDb, phoneHashSecret: env.MRAI_CLIENT_PHONE_HASH_SECRET
        })
      : null;
  // Browser room grants are stored beside the verified member identity, not in Core task data.
  const professionalClientRoomAccessStore = createProfessionalClientRoomAccessStore({ db: guardedWorkerDb });
  let tradesNotificationQueue = null;
  let responseDispatcher = null;
  const queueTradesNotification = async (input) => {
    if (!tradesNotificationQueue) return { ok: false, code: 'TRADES_NOTIFICATION_QUEUE_NOT_READY' };
    const queued = await tradesNotificationQueue.queueForTaskResult(input);
    if (!queued?.ok || !queued.queued || !responseDispatcher ||
        typeof queued.recipientActorId !== 'string') return queued;
    // The initiating sender's verified lock remains active while the durable
    // outbox sends the notice to the other, independently verified recipient.
    const delivery = await responseDispatcher.deliverPending(queued.recipientActorId, {
      now: Number.isSafeInteger(input?.now) ? input.now : Date.now()
    });
    return {
      ...queued,
      delivery: delivery?.ok ? 'DISPATCHED' : 'QUEUED_PENDING',
      deliveryResult: delivery
    };
  };
  const governmentPortalSessionStore = !previewOnly && env?.CORE_DB?.prepare &&
      typeof env?.GOV_PORTAL_SESSION_ENCRYPTION_KEY === 'string' &&
      env.GOV_PORTAL_SESSION_ENCRYPTION_KEY.length >= 32
    ? createD1GovernmentPortalSessionStore({
        db: env.CORE_DB,
        encryptionSecret: env.GOV_PORTAL_SESSION_ENCRYPTION_KEY
      })
    : null;
  const governmentPortalBrowser = !previewOnly && env?.BROWSER
    ? new CloudflareBrowserRunBridge(env)
    : null;
  const configuredPaymentProvider = String(env?.CORE_MERCHANT_PAYMENT_PROVIDER || 'PAYSTACK').toUpperCase();
  const resolvedMerchantPaymentAdapter = previewOnly ? null : (merchantPaymentAdapter ||
    (configuredPaymentProvider === 'PAYFAST' &&
      env?.PAYFAST_MERCHANT_ID && env?.PAYFAST_MERCHANT_KEY && env?.PAYFAST_PASSPHRASE
      ? createPayFastUniversalMerchantPaymentAdapter({ env })
      : configuredPaymentProvider === 'PAYSTACK' && env?.PAYSTACK_SECRET_KEY && env?.PAYSTACK_CALLBACK_URL
        ? createPaystackUniversalMerchantPaymentAdapter({
            secretKey: env.PAYSTACK_SECRET_KEY,
            callbackUrl: env.PAYSTACK_CALLBACK_URL
          })
        : null));
  const resolvedMerchantCourierAdapter = previewOnly ? null : (merchantCourierAdapter || createUniversalMerchantCourierAdapter({ env }));
  const runtime = createCoreV2Runtime({
    env,
    deliverApplicationPack,
    deliverCandidateCv,
    deliverCandidateCvReviewButton,
    verifiedWhatsAppPhone:senderPhoneNumber,
    executionService,
    capabilityAdapters,
    modalityAdapters,
    modalityAdapterContext: {
      ...modalityAdapterContext,
      authenticatedSenderPhone: senderPhoneNumber,
      ...(typeof sendInteractiveApproval === 'function' ? { sendInteractiveApproval } : {}),
      ...(typeof sendResponseMessage === 'function' ? { sendResponseMessage } : {})
    },
    interpretInbound,
    assertWriteOwnership,
    inboundEventStore,
    previewOnly,
    merchantPaymentAdapter: resolvedMerchantPaymentAdapter,
    merchantOrderAdapter,
    merchantCourierAdapter: resolvedMerchantCourierAdapter,
    authorizeMerchantRefundReview,
    professionalClientIntakeTokenStore,
    professionalClientWhatsAppIdentityStore,
    queueTradesNotification,
    resolveProfessionalVaultOwner: async ({ actorId }) => {
      if (typeof actorId !== 'string' || !actorId.trim()) return null;
      return senderPhoneNumber;
    },
    verifyProfessionalVaultConsent: verifyProfessionalVaultConsent || (async ({ action }) =>
      action === 'LIST' || action === 'LINK'),
    verifyProfessionalVaultActionApproval: verifyProfessionalVaultActionApproval || (async ({ action }) =>
      action === 'LINK')
  });
  tradesNotificationQueue = createTradesNotificationQueue({
    actorLinkStore, responseOutbox: runtime.responseOutbox
  });
  const bridge = createWhatsAppCoreBridge({ runtime, assertWriteOwnership });
  if (previewOnly && sendResponseMessage !== null) {
    throw new TypeError('Preview-only Core bridge cannot enable external response delivery');
  }
  responseDispatcher = !previewOnly && typeof sendResponseMessage === 'function'
    ? createResponseOutboxDispatcher({
        responseOutbox: runtime.responseOutbox,
        sendMessage: sendResponseMessage,
        assertWriteOwnership
      })
    : null;
  // Compose the durable two-database transfer protocol at the factory boundary.
  // This exposes an explicit API only; it does not enable Worker routing or
  // initiate a transfer. Callers still need verified identity, claim, source,
  // and Core journey evidence before prepare() can write anything.
  const legacyHandover = createCrossDatabaseLegacyHandover({
    workerDb: env.DB,
    coreDb: env.CORE_DB,
    senderPhoneNumber,
    assertWriteOwnership
  });

  async function employmentOwnerAction(action, { actorId, sourceHash, reservationId } = {}) {
    try { await assertWriteOwnership(); }
    catch (_) { return { ok:false, code:'EMPLOYMENT_OWNER_SENDER_FENCE_INVALID', retrySafe:true }; }
    let response;
    try {
      response = await senderLock.stub.fetch('https://user-passport-do/employment-owner/' + action, {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          lockToken:senderLock.token, lockFence:senderLock.fence,
          actorId, sourceHash, reservationId
        })
      });
    } catch (_) {
      return { ok:false, code:'EMPLOYMENT_OWNER_TRANSPORT_UNAVAILABLE', retrySafe:true };
    }
    let result;
    try { result = await response.json(); } catch (_) {
      return { ok:false, code:'EMPLOYMENT_OWNER_RESPONSE_INVALID', retrySafe:true };
    }
    return response.ok && result?.ok === true
      ? result
      : { ok:false, code:result?.error || 'EMPLOYMENT_OWNER_ACTION_FAILED', retrySafe:true };
  }

  async function activateCoreForCleanEmploymentState({ actorId, proof } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim() ||
        !proof || proof.schemaVersion !== 1 ||
        proof.senderPhoneNumber !== senderPhoneNumber ||
        typeof proof.eventId !== 'string' || !proof.eventId.trim() ||
        proof.legacyOnboardingLookupCompleted !== true ||
        proof.noActiveOnboarding !== true ||
        proof.noPendingApplicationPack !== true ||
        proof.noPendingEmployerQuestions !== true ||
        proof.noPendingCvDocuments !== true ||
        proof.candidateProfileLookupCompleted !== true ||
        typeof proof.candidateProfileExists !== 'boolean') {
      return { ok:false, code:'EMPLOYMENT_CLEAN_ACTIVATION_PROOF_INVALID' };
    }
    let sourceHash;
    let reservationId;
    try {
      const canonical = JSON.stringify({
        schemaVersion:1, senderPhoneNumber, actorId, eventId:proof.eventId,
        legacyOnboardingLookupCompleted:true,
        noActiveOnboarding:true,
        noPendingApplicationPack:true,
        noPendingEmployerQuestions:true,
        noPendingCvDocuments:true,
        candidateProfileLookupCompleted:true,
        candidateProfileExists:proof.candidateProfileExists
      });
      const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
      sourceHash = [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
      reservationId = crypto.randomUUID();
    } catch (_) {
      return { ok:false, code:'EMPLOYMENT_CLEAN_ACTIVATION_HASH_UNAVAILABLE', retrySafe:true };
    }
    const activated = await employmentOwnerAction('activate-core',{actorId,sourceHash,reservationId});
    return activated.ok
      ? { ok:true, status:'CORE', actorId, sourceHash, reservationId, replay:activated.replay===true }
      : activated;
  }

  async function readLegacyJourneyCheckpoint() {
    try { await assertWriteOwnership(); }
    catch (_) { return {ok:false,code:'LEGACY_CHECKPOINT_SENDER_FENCE_INVALID',retrySafe:true}; }
    try {
      const row = await guardedWorkerDb.prepare(
        'SELECT state_json,updated_at,journey_owner FROM mrai_journey_state WHERE phone_number=? LIMIT 1'
      ).bind(senderPhoneNumber).first();
      if (!row || typeof row.state_json !== 'string' ||
          !Number.isSafeInteger(Number(row.updated_at)) ||
          !['LEGACY','TRANSFER_PENDING','CORE'].includes(row.journey_owner)) {
        return {ok:false,code:'LEGACY_CHECKPOINT_NOT_FOUND_OR_INVALID'};
      }
      let state;
      try { state = JSON.parse(row.state_json); } catch (_) {
        return {ok:false,code:'LEGACY_CHECKPOINT_PAYLOAD_INVALID'};
      }
      if (!state || typeof state !== 'object' || Array.isArray(state)) {
        return {ok:false,code:'LEGACY_CHECKPOINT_PAYLOAD_INVALID'};
      }
      return {ok:true,sourcePayload:row.state_json,sourceVersion:Number(row.updated_at),
        owner:row.journey_owner,state};
    } catch (_) { return {ok:false,code:'LEGACY_CHECKPOINT_READ_FAILED',retrySafe:true}; }
  }

  async function getActiveEmploymentJourneyContext({ actorId } = {}) {
    if (typeof actorId !== 'string' || !actorId.trim()) {
      return {ok:false,code:'CORE_EMPLOYMENT_CONTEXT_ACTOR_INVALID'};
    }
    try { await assertWriteOwnership(); }
    catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
    let journeys;
    try { journeys = await journeyStore.listByActor(actorId); }
    catch (_) { return {ok:false,code:'CORE_EMPLOYMENT_JOURNEY_LOOKUP_FAILED',retrySafe:true}; }
    const active = (journeys || []).filter(item => item?.status === 'ACTIVE');
    if (active.length > 1) return {ok:false,code:'MULTIPLE_ACTIVE_CORE_JOURNEYS_REQUIRE_RECONCILIATION'};
    const journey = active[0] || null;
    if (!journey || journey.data?.adapter !== 'employment.job_seeker_onboarding') {
      return {ok:true,context:null};
    }
    const question = journey.currentQuestion;
    if (!question?.questionId || !question?.text || !question?.answerContract ||
        !Number.isSafeInteger(journey.version) || journey.version < 1 ||
        !journey.data?.onboardingState?.step) {
      return {ok:false,code:'CORE_EMPLOYMENT_JOURNEY_CONTEXT_INVALID'};
    }
    return {ok:true,context:{
      type:'employment',
      journeyLabel:journey.data?.onboardingState?.data?.targetRole
        ? String(journey.data.onboardingState.data.targetRole)+' interview'
        : 'Job-seeker interview',
      currentQuestion:question.text,
      answerContract:question.answerContract,
      step:journey.data.onboardingState.step,
      journeyId:journey.journeyId,
      questionId:question.questionId,
      stateVersion:journey.version,
      capability:journey.capability
    }};
  }

  async function handoverEmploymentJourney(input = {}) {
    const { identity, inboundClaim, sourcePayload, sourceVersion, coreJourney,
      employmentOnboarding, messageHash, now = Date.now() } = input;
    const legacySource = coreJourney?.data?.legacySource;
    const onboardingState = coreJourney?.data?.onboardingState;
    let checkpoint;
    try { checkpoint = typeof sourcePayload === 'string' ? JSON.parse(sourcePayload) : null; }
    catch (_) { checkpoint = null; }
    const pendingValue = value => value !== undefined && value !== null && value !== false &&
      !(Array.isArray(value) && value.length === 0) &&
      !(value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0);
    if (typeof sourcePayload !== 'string' || !Number.isSafeInteger(sourceVersion) ||
        !identity?.actorId || !coreJourney || !Number.isSafeInteger(now) ||
        !checkpoint || checkpoint.jobOnboardingActive !== true ||
        pendingValue(checkpoint.parkedJobOnboarding) ||
        pendingValue(checkpoint.pendingLeverQuestions) ||
        pendingValue(checkpoint.pendingApplicationPack) ||
        pendingValue(checkpoint.cvAwaiting) ||
        employmentOnboarding?.source !== 'job_onboard_kv' ||
        !/^[a-f0-9]{64}$/.test(employmentOnboarding.sourceHash || '') ||
        employmentOnboarding.sourceHash !== legacySource?.sourceHash ||
        legacySource?.source !== 'job_onboard_kv' ||
        legacySource?.verifiedPhone !== senderPhoneNumber ||
        legacySource?.provider !== identity.provider ||
        legacySource?.identityVersion !== identity.identityVersion ||
        legacySource?.step !== onboardingState?.step ||
        onboardingState?.isPaused === true ||
        coreJourney.data?.adapter !== 'employment.job_seeker_onboarding' ||
        coreJourney.actorId !== identity.actorId) {
      return { ok:false, code:'EMPLOYMENT_HANDOVER_INPUT_INVALID' };
    }
    let sourceHash;
    let reservationId;
    try {
      const sourceDigest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sourcePayload));
      sourceHash = [...new Uint8Array(sourceDigest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
      reservationId = crypto.randomUUID();
    } catch (_) {
      return { ok:false, code:'EMPLOYMENT_HANDOVER_RESERVATION_ID_UNAVAILABLE', retrySafe:true };
    }
    const reserved = await employmentOwnerAction('reserve', { actorId:identity.actorId, sourceHash, reservationId });
    if (!reserved.ok) return reserved;
    const prepared = await legacyHandover.prepare({
      ...input, intentId:reservationId, sourceHash
    });
    if (!prepared.ok) {
      const aborted = await employmentOwnerAction('abort', { actorId:identity.actorId, sourceHash, reservationId });
      return aborted.ok
        ? { ...prepared, ownerRestored:true }
        : { ok:false, code:'EMPLOYMENT_HANDOVER_ABORT_PENDING', reservationId, prepareCode:prepared.code, retrySafe:true };
    }
    const committed = await legacyHandover.commitCore(reservationId, now);
    if (!committed.ok) {
      return { ok:false, code:'EMPLOYMENT_HANDOVER_CORE_COMMIT_PENDING',
        reservationId, sourceHash, detail:committed.code, retrySafe:true };
    }
    const coreOwner = await employmentOwnerAction('commit', { actorId:identity.actorId, sourceHash, reservationId });
    if (!coreOwner.ok) {
      return { ok:false, code:'EMPLOYMENT_HANDOVER_OWNER_COMMIT_PENDING',
        reservationId, sourceHash, detail:coreOwner.code, retrySafe:true };
    }
    const finalized = await legacyHandover.finalize({ intentId:reservationId }, now);
    if (!finalized.ok) {
      return { ok:false, code:'EMPLOYMENT_HANDOVER_FINALIZE_PENDING',
        reservationId, sourceHash, detail:finalized.code, retrySafe:true };
    }
    return { ok:true, status:'COMPLETED', reservationId, actorId:identity.actorId,
      sourceHash, journeyId:coreJourney.journeyId };
  }

  async function recoverEmploymentOwnerState(now = Date.now()) {
    const owner = await employmentOwnerAction('status');
    if (!owner.ok) return owner;
    if (!['TRANSFER_PENDING','CORE'].includes(owner.owner)) {
      return { ok:true, status:owner.owner, recovered:false };
    }
    if (typeof owner.reservationId !== 'string' || !owner.reservationId) {
      return owner.owner === 'CORE'
        ? { ok:true, status:'CORE', recovered:false }
        : { ok:false, code:'EMPLOYMENT_OWNER_RESERVATION_MISSING', retrySafe:true };
    }
    let intent;
    try { intent = await legacyHandover.inspect(owner.reservationId); }
    catch (_) { return { ok:false, code:'EMPLOYMENT_HANDOVER_STORE_UNAVAILABLE', retrySafe:true }; }
    if (!intent) {
      if (owner.owner === 'CORE') {
        return { ok:false, code:'EMPLOYMENT_CORE_OWNER_WITHOUT_HANDOVER_RECEIPT', retrySafe:true };
      }
      const aborted = await employmentOwnerAction('abort', {
        actorId:owner.actorId, sourceHash:owner.sourceHash, reservationId:owner.reservationId
      });
      return aborted.ok
        ? { ok:true, status:'LEGACY', recovered:true, action:'ABORTED_ORPHAN_RESERVATION' }
        : { ok:false, code:'EMPLOYMENT_HANDOVER_ORPHAN_ABORT_PENDING', retrySafe:true };
    }
    return recoverEmploymentHandover(owner.reservationId, now);
  }

  async function recoverPendingEmploymentHandovers(now = Date.now(), limit = 10) {
    const listed = await legacyHandover.listRecoverable({ phoneNumber:senderPhoneNumber, limit });
    if (!listed.ok) return listed;
    const outcomes = [];
    for (const intent of listed.intents) {
      outcomes.push(await recoverEmploymentHandover(intent.intent_id, now));
    }
    return {
      ok:outcomes.every(item=>item.ok),
      recovered:outcomes.filter(item=>item.ok),
      pending:outcomes.filter(item=>!item.ok)
    };
  }

  async function recoverEmploymentHandover(reservationId, now = Date.now()) {
    const intent = await legacyHandover.inspect(reservationId);
    if (!intent) return { ok:false, code:'EMPLOYMENT_HANDOVER_INTENT_NOT_FOUND' };
    if (intent.phone_number !== senderPhoneNumber) return { ok:false, code:'EMPLOYMENT_HANDOVER_SENDER_MISMATCH' };
    if (intent.status === 'COMPLETED') {
      const owner = await employmentOwnerAction('commit', {
        actorId:intent.actor_id, sourceHash:intent.source_hash, reservationId
      });
      return owner.ok
        ? { ok:true, status:'COMPLETED', reservationId, actorId:intent.actor_id, replay:true }
        : { ok:false, code:'EMPLOYMENT_HANDOVER_OWNER_RECONCILIATION_REQUIRED',
            reservationId, detail:owner.code, retrySafe:true };
    }
    const committed = await legacyHandover.commitCore(reservationId, now);
    if (!committed.ok) return { ok:false, code:'EMPLOYMENT_HANDOVER_CORE_COMMIT_PENDING',
      reservationId, detail:committed.code, retrySafe:true };
    const coreOwner = await employmentOwnerAction('commit', {
      actorId:intent.actor_id, sourceHash:intent.source_hash, reservationId
    });
    if (!coreOwner.ok) return { ok:false, code:'EMPLOYMENT_HANDOVER_OWNER_COMMIT_PENDING',
      reservationId, detail:coreOwner.code, retrySafe:true };
    const finalized = await legacyHandover.finalize({ intentId:reservationId }, now);
    return finalized.ok
      ? { ok:true, status:'COMPLETED', reservationId, actorId:intent.actor_id }
      : { ok:false, code:'EMPLOYMENT_HANDOVER_FINALIZE_PENDING',
          reservationId, detail:finalized.code, retrySafe:true };
  }

  async function resolveActor({ provider, eventId, workerClaimToken, senderAddress, now = Date.now() } = {}) {
    if (typeof workerClaimToken !== 'string' || workerClaimToken.length < 16 || workerClaimToken.length > 256) {
      return { ok: false, code: 'WORKER_INBOUND_CLAIM_REQUIRED', retrySafe: true };
    }
    const suppliedPhone = typeof senderAddress === 'string'
      ? senderAddress.trim().match(/^(\d{7,15})(?:@c\.us|@s\.whatsapp\.net)?$/)?.[1]
      : null;
    if (suppliedPhone !== senderPhoneNumber) {
      return { ok: false, code: 'WHATSAPP_SENDER_LOCK_IDENTITY_MISMATCH', retrySafe: true };
    }
    try { await assertWriteOwnership(); }
    catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
    const identity = await actorLinkStore.resolveActorForInbound({
      provider, messageId: eventId, processingToken: workerClaimToken, senderAddress, now
    });
    if (!identity?.ok || identity.address !== senderPhoneNumber + '@c.us') {
      return identity?.ok
        ? { ok:false, code:'WHATSAPP_SENDER_LOCK_IDENTITY_MISMATCH', retrySafe:true }
        : identity;
    }
    return identity;
  }

  async function prepareAndSendUniversalMerchantOrderApproval(input = {}) {
    if (previewOnly || typeof sendInteractiveApproval !== 'function') {
      return { ok: false, code: 'INTERACTIVE_APPROVAL_DELIVERY_UNAVAILABLE' };
    }
    const { actorId, taskId, journeyId, recipient } = input;
    if (recipient !== senderPhoneNumber) return { ok: false, code: 'APPROVAL_RECIPIENT_MISMATCH' };
    if (typeof actorId !== 'string' || !actorId || typeof taskId !== 'string' || !taskId ||
        typeof journeyId !== 'string' || !journeyId) {
      return { ok: false, code: 'MERCHANT_BASKET_CONTEXT_INVALID' };
    }
    try { await assertWriteOwnership(); }
    catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
    const stableDigest = await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(actorId + ':' + taskId + ':' + journeyId)
    );
    const stableKey = [...new Uint8Array(stableDigest)]
      .map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 40);
    const prepared = await runtime.prepareUniversalMerchantOrderFromBasket({
      actorId, taskId, journeyId,
      orderId: 'morder-' + stableKey,
      idempotencyKey: 'merchant-order-' + stableKey
    });
    if (!prepared?.ok) return prepared;
    const orderId = prepared.order?.order_id || prepared.order?.orderId;
    if (!orderId) return { ok: false, code: 'MERCHANT_ORDER_REFERENCE_MISSING', retrySafe: true, prepared };
    const prompt = await runtime.getUniversalMerchantOrderApprovalPrompt({ actorId, orderId });
    if (!prompt.ok) return { ...prompt, prepared };
    const money = (cents) => Number.isSafeInteger(cents) && cents >= 0
      ? 'R' + (cents / 100).toFixed(2) : null;
    const goods = money(prompt.goodsSubtotalCents);
    const delivery = money(prompt.courierAmountCents || 0);
    const total = money(prompt.customerTotalCents);
    const basket = Array.isArray(prompt.basket) ? prompt.basket : [];
    const serviceFeeCents = prompt.customerTotalCents - prompt.goodsSubtotalCents - (prompt.courierAmountCents || 0);
    if (!goods || !delivery || !total || !basket.length || !Number.isSafeInteger(serviceFeeCents) || serviceFeeCents < 0) {
      return { ok: false, code: 'MERCHANT_APPROVAL_SUMMARY_INVALID', prepared };
    }
    const lines = basket.map((item) => {
      const name = typeof item?.name === 'string' ? item.name.trim().slice(0, 100) : '';
      const quantity = item?.quantity;
      const line = money(item?.lineTotalCents);
      return name && Number.isSafeInteger(quantity) && quantity > 0 && line
        ? quantity + ' x ' + name + ' — ' + line : null;
    });
    if (lines.some((line) => !line)) return { ok: false, code: 'MERCHANT_APPROVAL_BASKET_INVALID', prepared };
    const fulfilment = prompt.fulfilmentMethod === 'CLICK_AND_COLLECT'
      ? 'Collection: ' + String(prompt.branchName || prompt.collectionAddress || '').slice(0, 180)
      : prompt.fulfilmentMethod === 'DELIVERY'
        ? 'Delivery to: ' + String(prompt.deliveryAddress || '').slice(0, 220) : '';
    if (!fulfilment || fulfilment.endsWith(': ')) {
      return { ok: false, code: 'MERCHANT_APPROVAL_FULFILMENT_INVALID', prepared };
    }
    const summary = [
      'Order summary — ' + String(prompt.merchantName || 'Merchant').slice(0, 120),
      fulfilment,
      '',
      ...lines,
      '',
      'Items subtotal: ' + goods,
      (prompt.fulfilmentMethod === 'CLICK_AND_COLLECT' ? 'Collection fee: R0.00' : 'Delivery fee: ' + delivery),
      ...(serviceFeeCents ? ['Service fee: ' + money(serviceFeeCents)] : []),
      'Total: ' + total,
      '',
      'Press Approve order to authorise this exact order. No payment has been taken and nothing has been submitted to the merchant.'
    ].join('\n');
    try {
      await assertWriteOwnership();
      const receipt = await sendInteractiveApproval(recipient, {
        text: summary,
        buttons: [{ buttonId: prompt.buttonId, buttonText: 'Approve order' }]
      });
      if (receipt?.success !== true || receipt?.provider !== 'GREEN_API') {
        return { ok: false, code: 'MERCHANT_APPROVAL_BUTTON_DELIVERY_NOT_CONFIRMED', retrySafe: false, prepared };
      }
      return {
        ok: true, orderId, approvalId: prompt.approvalId,
        approvalDelivery: { ok: true, provider: 'GREEN_API', messageId: receipt.messageId || null },
        customerTotalCents: prompt.customerTotalCents, currency: prompt.currency
      };
    } catch (_) {
      return { ok: false, code: 'MERCHANT_APPROVAL_BUTTON_DELIVERY_UNCERTAIN', retrySafe: false, prepared };
    }
  }

  async function prepareAndSendMarketplacePublicationApproval({ actorId, listingId, recipient } = {}) {
    if (previewOnly || typeof sendInteractiveApproval !== 'function') {
      return {ok:false,code:'MARKETPLACE_INTERACTIVE_APPROVAL_DELIVERY_UNAVAILABLE'};
    }
    if (recipient !== senderPhoneNumber) return {ok:false,code:'MARKETPLACE_APPROVAL_RECIPIENT_MISMATCH'};
    try { await assertWriteOwnership(); }
    catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
    const prepared = await runtime.prepareMarketplacePublicationApproval({actorId,listingId});
    if (!prepared?.ok) return prepared;
    const preview = prepared.preview;
    const price = Number.isSafeInteger(preview?.askingPriceCents) && preview.askingPriceCents > 0
      ? 'R' + (preview.askingPriceCents/100).toFixed(2) : null;
    if (!price || !preview.item || !preview.condition || !preview.locality) {
      return {ok:false,code:'MARKETPLACE_PUBLICATION_PREVIEW_INVALID'};
    }
    const summary = [
      'Review your Marketplace listing',
      'Item: ' + String(preview.item).slice(0,180),
      'Condition: ' + String(preview.condition).slice(0,120),
      'Asking price: ' + price,
      'Location: ' + String(preview.locality).slice(0,160),
      '',
      'Publishing makes this listing visible to Marketplace buyers. Your WhatsApp number and personal contact details will NOT be shown.',
      'No payment, sale, collection or delivery is started.',
      '',
      'Press Publish listing only if these details are correct and you authorise publication.'
    ].join('\n');
    try {
      await assertWriteOwnership();
      const receipt = await sendInteractiveApproval(recipient,{
        text:summary,
        buttons:[{buttonId:prepared.buttonId,buttonText:'Publish listing'}]
      });
      if (receipt?.success !== true || receipt?.provider !== 'GREEN_API') {
        return {ok:false,code:'MARKETPLACE_PUBLICATION_BUTTON_DELIVERY_NOT_CONFIRMED',retrySafe:false};
      }
      return {ok:true,outcome:'MARKETPLACE_PUBLICATION_APPROVAL_SENT',
        approvalId:prepared.approvalId,expiresAt:prepared.expiresAt,
        messageId:receipt.messageId || null};
    } catch (_) {
      return {ok:false,code:'MARKETPLACE_PUBLICATION_BUTTON_DELIVERY_UNCERTAIN',retrySafe:false};
    }
  }

  async function sendMarketplaceBuyerMatches({ preparation, recipient } = {}) {
    if (previewOnly || typeof sendResponseMessage !== 'function' ||
        recipient !== senderPhoneNumber || preparation?.kind !== 'MARKETPLACE_BUYER_SEARCH_REQUEST') {
      return {ok:false,code:'MARKETPLACE_BUYER_RESULT_DELIVERY_UNAVAILABLE'};
    }
    const matches = Array.isArray(preparation.matchingListings)
      ? preparation.matchingListings.slice(0,3) : [];
    let text;
    if (!matches.length) {
      text = 'I saved your Marketplace search request, but there are no published listings matching those details in that area right now. I will not invent or show unverified listings. You can try a nearby area or adjust the item, condition or budget.';
    } else {
      const lines = matches.map((item,index) => {
        const price = Number.isSafeInteger(item.asking_price_cents)
          ? 'R' + (item.asking_price_cents/100).toFixed(2) : 'Price unavailable';
        return [
          (index+1)+'. '+String(item.item_name || 'Item').slice(0,120),
          'Condition: '+String(item.condition_label || 'Not stated').slice(0,80),
          'Price: '+price,
          'Area: '+String(item.locality || 'Not stated').slice(0,100)
        ].join('\n');
      });
      text = 'I found '+matches.length+' published Marketplace match'+(matches.length===1?'':'es')+' for your search:

'+
        lines.join('

')+
        '

Choose a listing below to send the seller an enquiry. Your phone number is not shared.';
    }
    try {
      await assertWriteOwnership();
      let receipt;
      if (matches.length && typeof sendInteractiveApproval === 'function') {
        receipt = await sendInteractiveApproval(recipient,{
          text,
          buttons:matches.map((item,index)=>({
            buttonId:'core:v1:marketplace-enquire:'+item.listing_id,
            buttonText:'Ask about '+(index+1)
          }))
        });
      } else {
        receipt = await sendResponseMessage(recipient,{text});
      }
      if (receipt?.success !== true) return {ok:false,code:'MARKETPLACE_BUYER_RESULT_DELIVERY_UNCERTAIN',retrySafe:false};
      return {ok:true,outcome:'MARKETPLACE_BUYER_RESULTS_DELIVERED',
        resultCount:matches.length,messageId:receipt.messageId || null};
    } catch (_) {
      return {ok:false,code:'MARKETPLACE_BUYER_RESULT_DELIVERY_UNCERTAIN',retrySafe:false};
    }
  }

  async function handleFrontDoor({
    frontDoorInterpretation,
    messageText,
    inputModality = 'TEXT',
    ...transport
  } = {}) {
    // This is the sole handoff contract for the Worker's existing AI gate.
    // Do not reinterpret here: only forward its validator-branded envelope,
    // and only when it is bound to the exact text the Worker interpreted.
    const envelope = frontDoorInterpretation?.coreEnvelope;
    if (frontDoorInterpretation?.ok !== true ||
        !isValidatedInterpretationForMessage(envelope, messageText)) {
      return { ok:false, code:'CORE_FRONT_DOOR_INTERPRETATION_MISSING_OR_MISMATCHED' };
    }
    return handle({
      ...transport,
      messageText,
      inputModality,
      validatedInterpretation: envelope
    });
  }

  async function handle(input = {}) {
      if (typeof input.workerClaimToken !== 'string' ||
          input.workerClaimToken.length < 16 || input.workerClaimToken.length > 256) {
        return { ok: false, code: 'WORKER_INBOUND_CLAIM_REQUIRED', retrySafe: true };
      }
      // Government portal revocation is an opaque, actor/task-bound WhatsApp button.
      // The button carries no bearer URL or portal credentials.
      if (typeof input.buttonPayload === 'string' &&
          input.buttonPayload.startsWith('core:v1:govportal-revoke:')) {
        const parts = input.buttonPayload.split(':');
        if (parts.length !== 5 || parts[0] !== 'core' || parts[1] !== 'v1' ||
            parts[2] !== 'govportal-revoke' ||
            !/^[-A-Za-z0-9_]{1,180}$/.test(parts[3]) ||
            !/^govportal-[-A-Za-z0-9_]{1,180}$/.test(parts[4])) {
          return { ok:false, code:'GOVERNMENT_PORTAL_REVOKE_BUTTON_INVALID' };
        }
        if (previewOnly || !governmentPortalSessionStore || !governmentPortalBrowser) {
          return { ok:false, code:'GOVERNMENT_PORTAL_SESSION_REVOCATION_UNAVAILABLE' };
        }
        const identity = await resolveActor({
          provider:input.provider,eventId:input.eventId,
          workerClaimToken:input.workerClaimToken,senderAddress:input.senderAddress,
          now:typeof input.now === 'function' ? input.now() : Date.now()
        });
        if (!identity?.ok) return identity;
        const owned = await governmentPortalSessionStore.getOwned({
          actorId:identity.actorId,taskId:parts[3],sessionRecordId:parts[4]
        });
        if (!owned?.ok) return owned;
        try {
          if (typeof governmentPortalBrowser.browser?.closeSession !== 'function') {
            return { ok:false, code:'GOVERNMENT_PORTAL_BROWSER_CLOSE_UNAVAILABLE', retrySafe:false };
          }
          const closed = await governmentPortalBrowser.browser.closeSession(owned.session.sessionId);
          if (!browserCloseAccepted(closed)) {
            return { ok:false, code:'GOVERNMENT_PORTAL_BROWSER_CLOSE_UNCERTAIN', retrySafe:false };
          }
        } catch {
          return { ok:false, code:'GOVERNMENT_PORTAL_BROWSER_CLOSE_UNCERTAIN', retrySafe:false };
        }
        const revoked = await governmentPortalSessionStore.revoke({
          actorId:identity.actorId,taskId:parts[3],
          sessionRecordId:parts[4],reason:'ACTOR_REQUESTED_VIA_WHATSAPP'
        });
        return revoked?.ok
          ? { ...revoked, outcome:'GOVERNMENT_PORTAL_SESSION_REVOKED' }
          : revoked;
      }
      // Refund reviewer approvals are structured WhatsApp protocol events.
      // Resolve the sender through the verified actor link, then let Core
      // enforce active reviewer role, independent approval and one-time claim.
      if (typeof input.buttonPayload === 'string' &&
          input.buttonPayload.startsWith('core:v1:merchant-refund-review:')) {
        const parts = input.buttonPayload.split(':');
        if (parts.length !== 5 || parts[0] !== 'core' || parts[1] !== 'v1' ||
            parts[2] !== 'merchant-refund-review' || !parts[3] ||
            !['MERCHANT_REFUND_APPROVER','INDEPENDENT_REFUND_REVIEWER'].includes(parts[4])) {
          return { ok: false, code: 'MERCHANT_REFUND_REVIEW_BUTTON_INVALID' };
        }
        const now = typeof input.now === 'function' ? input.now() : Date.now();
        const identity = await resolveActor({
          provider: input.provider, eventId: input.eventId,
          workerClaimToken: input.workerClaimToken,
          senderAddress: input.senderAddress, now
        });
        if (!identity?.ok) return identity;
        const decision = await runtime.approveAndSubmitUniversalMerchantRefund({
          refundId: parts[3], reviewerId: identity.actorId, role: parts[4]
        }, now);
        if ((decision?.ok === true || decision?.reconciliationRequired === true) && decision.replay !== true) {
          const refundResult = await runtime.getUniversalMerchantRefund(parts[3]);
          const refund = refundResult?.ok ? refundResult.refund : null;
          if (refund && typeof refund.actor_id === 'string') {
            const customer = await actorLinkStore.resolveRecipient({
              actorId: refund.actor_id, now
            });
            if (customer?.ok && customer.provider === 'GREEN_API' &&
                typeof customer.address === 'string') {
              const phone = customer.address.replace(/@c\.us$/,'');
              if (/^\d{7,15}$/.test(phone)) {
                const message = decision.outcome === 'MERCHANT_REFUND_REVIEW_RECORDED'
                  ? 'Your mrAI refund request has passed one review step. A separate authorised reviewer must still complete the second step. No refund has been submitted yet.'
                  : decision.outcome === 'MERCHANT_REFUND_SUBMITTED' ||
                    decision.outcome === 'MERCHANT_REFUND_PROCESSED'
                    ? 'Your mrAI refund has been accepted by the payment provider. Status: ' +
                      String(decision.providerStatus || decision.outcome) +
                      '. We will update you when the provider confirms the final outcome.'
                    : 'Your mrAI refund request has been reviewed, but its payment-provider outcome needs reconciliation. We will not submit it again automatically.';
                const queued = await runtime.responseOutbox.enqueue({
                  actorId: refund.actor_id, provider: customer.provider,
                  inboundEventId: input.eventId, taskId: parts[3],
                  executionId: 'merchant-refund-customer-update:' + parts[3] + ':' +
                    String(decision.outcome || 'REVIEW'),
                  recipient: phone, responseText: message
                }, now);
                if (queued?.ok && responseDispatcher) {
                  await responseDispatcher.deliverPending(refund.actor_id, { now });
                }
              }
            }
          }
        }
        return decision;
      }
      const clientMessageTasks = input.validatedInterpretation?.tasks || [];
      if (clientMessageTasks.length === 1 &&
          ['CLIENT_ENGAGEMENT_MESSAGE','CLIENT_APPOINTMENT_REQUEST'].includes(clientMessageTasks[0]?.intent)) {
        if (previewOnly || !professionalClientWhatsAppIdentityStore ||
            typeof sendResponseMessage !== 'function') {
          return { ok:false,code:'CLIENT_MESSAGE_ROUTE_NOT_CONFIGURED' };
        }
        const relationships = await professionalClientWhatsAppIdentityStore.resolveClientRelationships({
          senderPhone:senderPhoneNumber,provider:input.provider,
          messageId:input.eventId,processingToken:input.workerClaimToken,
          now:typeof input.now === 'function' ? input.now() : Date.now()
        });
        if (!relationships?.ok) return relationships;
        if (relationships.relationships.length !== 1) {
          const text = relationships.relationships.length === 0
            ? 'I could not find an active mrAI client engagement linked to this WhatsApp number. Please ask your professional to invite you first.'
            : 'This WhatsApp number is linked to more than one engagement. Please open the shared room for the correct engagement or ask your professional which one to use.';
          await assertWriteOwnership();
          const sent = await sendResponseMessage(senderPhoneNumber,{text});
          return sent?.success === true
            ? { ok:true,outcome:'CLIENT_ENGAGEMENT_SELECTION_REQUIRED',relationshipCount:relationships.relationships.length }
            : { ok:false,code:'CLIENT_MESSAGE_CLARIFICATION_DELIVERY_UNCERTAIN',retrySafe:false };
        }
        const relationship = relationships.relationships[0];
        const authorised = await professionalClientWhatsAppIdentityStore.authorizeMemberAction({
          senderPhone:senderPhoneNumber,provider:input.provider,
          messageId:input.eventId,processingToken:input.workerClaimToken,
          actorId:relationship.actor_id,workTaskId:relationship.work_task_id,
          clientRef:relationship.client_ref,engagementId:relationship.engagement_id,
          permission:clientMessageTasks[0].intent === 'CLIENT_APPOINTMENT_REQUEST' ? 'COORDINATE_APPOINTMENTS' : 'MESSAGE_PROFESSIONAL',
          now:typeof input.now === 'function' ? input.now() : Date.now()
        });
        if (!authorised?.ok) {
          await assertWriteOwnership();
          const denied = await sendResponseMessage(senderPhoneNumber,{
            text:clientMessageTasks[0].intent === 'CLIENT_APPOINTMENT_REQUEST'
              ? 'Your current engagement role does not allow coordinating appointments. Please contact the client lead or professional.'
              : 'Your current engagement role does not allow sending messages to the professional. Please contact the client lead or professional.'
          });
          return denied?.success === true
            ? { ok:true,outcome:'CLIENT_MESSAGE_PERMISSION_DENIED' } : authorised;
        }
        await assertWriteOwnership();
        const saved = await runtime.recordProfessionalClientMemberMessage({
          actorId:relationship.actor_id,taskId:relationship.work_task_id,
          clientRef:relationship.client_ref,engagementId:relationship.engagement_id,
          memberId:relationship.memberId,memberRole:relationship.memberRole,
          provider:input.provider,inboundMessageId:input.eventId,
          messageText:input.messageText,
          interactionType:clientMessageTasks[0].intent === 'CLIENT_APPOINTMENT_REQUEST' ? 'APPOINTMENT_REQUEST' : 'CLIENT_MESSAGE',
          requestedDate:clientMessageTasks[0].entities.find((item)=>item.type==='date')?.value || null,
          requestedTime:clientMessageTasks[0].entities.find((item)=>item.type==='time')?.value || null,
          availability:clientMessageTasks[0].entities.find((item)=>item.type==='availability')?.value || null,
          now:typeof input.now === 'function' ? input.now() : Date.now()
        });
        if (!saved?.ok) return saved;
        try {
          await assertWriteOwnership();
          const sent = await sendResponseMessage(senderPhoneNumber,{
            text:clientMessageTasks[0].intent === 'CLIENT_APPOINTMENT_REQUEST'
              ? 'Your appointment request has been added to the professional’s engagement inbox. No appointment is booked or changed until the professional confirms it.'
              : 'Your message has been added to the professional’s engagement inbox. They can review it and respond through mrAI.'
          });
          if (sent?.success !== true) return { ok:false,code:'CLIENT_MESSAGE_CONFIRMATION_UNCERTAIN',retrySafe:false,recorded:true };
          return { ok:true,outcome:'CLIENT_MESSAGE_RECORDED',messageRecorded:true,
            clientReference:relationship.client_ref,engagementId:relationship.engagement_id };
        } catch (_) {
          return { ok:false,code:'CLIENT_MESSAGE_CONFIRMATION_UNCERTAIN',retrySafe:false,recorded:true };
        }
      }

      const clientDecisionTasks = input.validatedInterpretation?.tasks || [];
      if (clientDecisionTasks.length === 1 &&
          clientDecisionTasks[0]?.intent === 'CLIENT_DECISION_ACKNOWLEDGEMENT') {
        if (previewOnly || !professionalClientWhatsAppIdentityStore ||
            typeof sendResponseMessage !== 'function') {
          return {ok:false,code:'CLIENT_DECISION_RESPONSE_NOT_CONFIGURED'};
        }
        const task = clientDecisionTasks[0];
        const value = (type) => task.entities.find((item)=>item.type===type)?.value || null;
        const rawOperation = String(value('operation') || '').toLocaleLowerCase().replace(/[^a-z]+/g,' ').trim();
        const operation = ['acknowledge','accept','accepted','agree','agreed','approve','approved'].includes(rawOperation)
          ? 'ACKNOWLEDGE'
          : ['decline','declined','reject','rejected','disagree','disagreed'].includes(rawOperation)
            ? 'DECLINE'
            : ['clarification','question','explain','explanation'].includes(rawOperation)
              ? 'CLARIFICATION' : null;
        const decisionReference = value('decision_reference');
        if (!operation ||
            typeof decisionReference !== 'string' || !decisionReference.trim()) {
          return {ok:false,code:'CLIENT_DECISION_RESPONSE_INVALID'};
        }
        const relationships = await professionalClientWhatsAppIdentityStore.resolveClientRelationships({
          senderPhone:senderPhoneNumber,provider:input.provider,messageId:input.eventId,
          processingToken:input.workerClaimToken,
          now:typeof input.now==='function'?input.now():Date.now()
        });
        if (!relationships?.ok) return relationships;
        if (relationships.relationships.length !== 1) {
          await assertWriteOwnership();
          const sent = await sendResponseMessage(senderPhoneNumber,{text:'I need to identify one exact client engagement before recording this response. Please contact your professional to clarify which engagement applies.'});
          return sent?.success===true
            ? {ok:true,outcome:'CLIENT_DECISION_ENGAGEMENT_SELECTION_REQUIRED'}
            : {ok:false,code:'CLIENT_DECISION_CLARIFICATION_DELIVERY_UNCERTAIN'};
        }
        const relationship = relationships.relationships[0];
        const authorised = await professionalClientWhatsAppIdentityStore.authorizeMemberAction({
          senderPhone:senderPhoneNumber,provider:input.provider,messageId:input.eventId,
          processingToken:input.workerClaimToken,actorId:relationship.actor_id,
          workTaskId:relationship.work_task_id,clientRef:relationship.client_ref,
          engagementId:relationship.engagement_id,permission:'ACKNOWLEDGE_CLIENT_DECISIONS',
          now:typeof input.now==='function'?input.now():Date.now()
        });
        if (!authorised?.ok) {
          await assertWriteOwnership();
          const sent = await sendResponseMessage(senderPhoneNumber,{text:'Your current client-team role does not allow responding to shared decisions. Please contact the client lead or professional.'});
          return sent?.success===true ? {ok:true,outcome:'CLIENT_DECISION_PERMISSION_DENIED'} : authorised;
        }
        await assertWriteOwnership();
        let recorded;
        try {
          recorded = await runtime.recordProfessionalClientDecisionAcknowledgement({
            actorId:relationship.actor_id,taskId:relationship.work_task_id,
            clientRef:relationship.client_ref,engagementId:relationship.engagement_id,
            memberId:relationship.memberId,memberRole:relationship.memberRole,
            provider:input.provider,inboundMessageId:input.eventId,
            decisionReference,decisionOutcome:operation,messageText:input.messageText,
            now:typeof input.now==='function'?input.now():Date.now()
          });
        } catch (_) { recorded={ok:false,code:'CLIENT_DECISION_RECORD_UNAVAILABLE'}; }
        if (!recorded?.ok) return recorded;
        await assertWriteOwnership();
        const sent = await sendResponseMessage(senderPhoneNumber,{
          text:'Your response has been recorded against the shared decision. It is your acknowledgement only; it does not change or approve the professional’s decision. The professional can review your response in the engagement record.'
        });
        return sent?.success===true
          ? {ok:true,outcome:'CLIENT_DECISION_RESPONSE_RECORDED',decisionOutcome:operation}
          : {ok:false,code:'CLIENT_DECISION_CONFIRMATION_UNCERTAIN',recorded:true};
      }

      const invitationTasks = input.validatedInterpretation?.tasks || [];
      if (invitationTasks.length === 1 &&
          invitationTasks[0]?.intent === 'CLIENT_WHATSAPP_INVITATION_RESPONSE') {
        if (previewOnly || !professionalClientWhatsAppIdentityStore ||
            typeof sendResponseMessage !== 'function') {
          return { ok:false,code:'CLIENT_INVITATION_RESPONSE_NOT_CONFIGURED' };
        }
        const task = invitationTasks[0];
        const value = (type) => task.entities.find((item) => item.type === type)?.value || null;
        const operation = String(value('operation') || '').toUpperCase();
        const token = value('invitation_token');
        if (!['ACCEPT','DECLINE'].includes(operation) ||
            typeof token !== 'string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
          return { ok:false,code:'CLIENT_INVITATION_RESPONSE_INVALID' };
        }
        try { await assertWriteOwnership(); }
        catch (_) { return { ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true }; }
        const response = await professionalClientWhatsAppIdentityStore.respond({
          token, senderPhone:senderPhoneNumber, decision:operation,
          provider:input.provider, messageId:input.eventId,
          processingToken:input.workerClaimToken,
          now:typeof input.now === 'function' ? input.now() : Date.now()
        });
        if (!response?.ok) return response;
        if (operation === 'ACCEPT') {
          const synced = await runtime.confirmProfessionalClientWhatsAppConsent({
            actorId:response.actorId, taskId:response.workTaskId,
            clientRef:response.clientRef, engagementId:response.engagementId,
            consentVersion:response.consentVersion || 'CLIENT_WHATSAPP_LINK_V1',
            provider:input.provider, messageId:input.eventId,
            consentedAt:response.consentedAt
          });
          if (!synced?.ok) {
            await professionalClientWhatsAppIdentityStore.revoke({
              actorId:response.actorId,workTaskId:response.workTaskId,clientRef:response.clientRef,
              engagementId:response.engagementId,senderPhone:senderPhoneNumber,
              now:typeof input.now === 'function' ? input.now() : Date.now()
            });
            return { ok:false,code:'CLIENT_CONSENT_RECORD_SYNC_FAILED',retrySafe:true };
          }
        }
        let roomLink = null;
        const configuredPublicBaseUrl = env.MRAI_PUBLIC_BASE_URL || env.MRAI_PUBLIC_URL;
        if (operation === 'ACCEPT' && response.memberId && configuredPublicBaseUrl) {
          try {
            const base = new URL(configuredPublicBaseUrl);
            if (base.protocol === 'https:' && !base.username && !base.password && !base.search && !base.hash) {
              grant = await professionalClientRoomAccessStore.issue({
                actorId:response.actorId,workTaskId:response.workTaskId,
                clientRef:response.clientRef,engagementId:response.engagementId,
                memberId:response.memberId
              });
              if (grant?.ok) {
                const url = new URL('/client-room',base.origin);
                url.hash = grant.token;
                roomLink = { token:grant.token,url:url.toString(),expiresAt:grant.expiresAt };
              }
            }
          } catch (_) { roomLink = null; }
        }
        try {
          await assertWriteOwnership();
          const confirmationText = operation === 'ACCEPT'
            ? 'Thank you. Your WhatsApp identity is now linked to this specific engagement. You can use mrAI to share information and view updates that the professional makes available to you.'
            : 'You have declined the engagement invitation. Your WhatsApp number has not been linked to this client workspace.';
          const receipt = await sendResponseMessage(senderPhoneNumber, {
            text:roomLink
              ? `${confirmationText}

Open your secure shared engagement room: ${roomLink.url}\nThis single-use link expires at ${new Date(roomLink.expiresAt).toISOString()}.`
              : confirmationText
          });
          if (receipt?.success !== true) {
            if (roomLink) await professionalClientRoomAccessStore.revokeGrant({
              actorId:response.actorId,workTaskId:response.workTaskId,clientRef:response.clientRef,
              engagementId:response.engagementId,memberId:response.memberId,token:roomLink.token
            });
            return { ok:false,code:'CLIENT_INVITATION_CONFIRMATION_DELIVERY_UNCERTAIN',retrySafe:false,
              consentRecorded:operation === 'ACCEPT',roomAccessDelivery:'NOT_CONFIRMED' };
          }
          return { ok:true,outcome:operation === 'ACCEPT'
            ? 'CLIENT_WHATSAPP_ENGAGEMENT_ACCEPTED' : 'CLIENT_WHATSAPP_ENGAGEMENT_DECLINED',
            consentRecorded:operation === 'ACCEPT',provider:input.provider,
            inboundMessageId:input.eventId,
            roomAccessDelivery:roomLink ? 'SENT' : operation === 'ACCEPT' ? 'NOT_CONFIGURED_OR_UNAVAILABLE' : 'NOT_APPLICABLE' };
        } catch (_) {
          if (roomLink) await professionalClientRoomAccessStore.revokeGrant({
            actorId:response.actorId,workTaskId:response.workTaskId,clientRef:response.clientRef,
            engagementId:response.engagementId,memberId:response.memberId,token:roomLink.token
          });
          return { ok:false,code:'CLIENT_INVITATION_CONFIRMATION_DELIVERY_UNCERTAIN',retrySafe:false,
            consentRecorded:operation === 'ACCEPT',roomAccessDelivery:'NOT_CONFIRMED' };
        }
      }

      const refundTasks = input.validatedInterpretation?.tasks || [];
      if (refundTasks.length === 1 && refundTasks[0]?.intent === 'MERCHANT_REFUND_REQUEST') {
        if (previewOnly || !runtime.responseOutbox || !responseDispatcher ||
            typeof input.eventId !== 'string' || !input.eventId) {
          return { ok:false, code:'MERCHANT_REFUND_REQUEST_NOT_CONFIGURED' };
        }
        const task = refundTasks[0];
        const entityValue = (type) => task.entities.find((item) => item.type === type)?.value || null;
        const orderIdRaw = entityValue('order_id');
        const orderId = typeof orderIdRaw === 'string' ? orderIdRaw.trim().replace(/^#/, '') : '';
        const amountRaw = entityValue('amount');
        const currencyRaw = String(entityValue('currency') || '').trim().toUpperCase();
        const reason = entityValue('reason');
        const amountText = typeof amountRaw === 'string' ? amountRaw.trim() : '';
        const amountMatch = amountText.match(/^(?:R\s*|ZAR\s*)?((?:\d{1,3}(?:,\d{3})+|\d+))(?:\.(\d{1,2}))?$/i);
        const amountCents = amountMatch
          ? Number(amountMatch[1].replace(/,/g, '')) * 100 + Number((amountMatch[2] || '').padEnd(2, '0'))
          : NaN;
        const embeddedRand = /^R\s*/i.test(amountText) || /^ZAR\s*/i.test(amountText);
        const currencyValid = ['ZAR','R','RAND'].includes(currencyRaw) || embeddedRand;
        const missing = [];
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(orderId)) missing.push('the exact mrAI order reference');
        if (!Number.isSafeInteger(amountCents) || amountCents <= 0) missing.push('the refund amount');
        if (!currencyValid) missing.push('the currency (mrAI merchant refunds are in ZAR)');
        if (typeof reason !== 'string' || reason.trim().length < 10 || reason.length > 500) missing.push('the reason for the refund');
        const now = typeof input.now === 'function' ? input.now() : Date.now();
        const identity = await resolveActor({
          provider:input.provider,eventId:input.eventId,
          workerClaimToken:input.workerClaimToken,senderAddress:input.senderAddress,now
        });
        if (!identity?.ok) return identity;
        if (missing.length) {
          const question = 'I can help record the refund request. Please send ' +
            missing.join(', ') + '. No refund request has been submitted and no money has moved.';
          const queued = await runtime.responseOutbox.enqueue({
            actorId:identity.actorId,provider:'GREEN_API',inboundEventId:input.eventId,
            taskId:'merchant-refund-clarification:'+input.eventId,
            executionId:'merchant-refund-clarification:'+input.eventId,
            recipient:senderPhoneNumber,responseText:question
          },now);
          if (!queued?.ok) return {ok:false,code:'MERCHANT_REFUND_CLARIFICATION_QUEUE_FAILED',retrySafe:true};
          const delivery = await responseDispatcher.deliverPending(identity.actorId,{now});
          return {ok:true,outcome:'MERCHANT_REFUND_DETAILS_REQUIRED',
            missing,delivery:delivery?.ok?'SENT_OR_QUEUED':'QUEUED_PENDING'};
        }
        const eventDigest = await crypto.subtle.digest('SHA-256',
          new TextEncoder().encode(String(input.provider) + ':' + input.eventId));
        const idempotencyKey = 'MRAI_EVT_' +
          Array.from(new Uint8Array(eventDigest), byte => byte.toString(16).padStart(2, '0')).join('');
        const requested = await requestUniversalMerchantRefund({
          orderId,idempotencyKey,amountCents,reason:reason.trim(),
          provider:input.provider,eventId:input.eventId,
          workerClaimToken:input.workerClaimToken,senderAddress:input.senderAddress,now
        });
        if (!requested?.ok) return requested;
        const reviewUnavailable = ['NO_ACTIVE_REVIEWERS_CONFIGURED','TWO_PERSON_REVIEWER_ROSTER_INCOMPLETE'].includes(requested.reviewStatus);
        const customerMessage = reviewUnavailable
          ? 'Your refund request has been recorded, but mrAI cannot yet route it for the required two-person review. No refund has been submitted and no money has moved.'
          : requested.replay === true
            ? 'Your refund request is already recorded in mrAI. It still requires two separate authorised reviews. No refund is submitted until both reviews are complete.'
            : 'Your refund request has been recorded in mrAI. It requires two separate authorised reviews before any refund can be submitted. No money has been moved.';
        const confirmation = await runtime.responseOutbox.enqueue({
          actorId:identity.actorId,provider:'GREEN_API',inboundEventId:input.eventId,
          taskId:requested.refundId,
          executionId:'merchant-refund-customer-confirmation:'+requested.refundId,
          recipient:senderPhoneNumber,responseText:customerMessage
        },now);
        if (confirmation?.ok) {
          await responseDispatcher.deliverPending(identity.actorId,{now});
        }
        return {...requested,customerConfirmation:confirmation?.ok?'QUEUED':'NOT_QUEUED'};
      }

      const identity = await resolveActor({
        provider: input.provider,
        eventId: input.eventId,
        workerClaimToken: input.workerClaimToken,
        senderAddress: input.senderAddress,
        now: typeof input.now === 'function' ? input.now() : Date.now()
      });
      if (!identity.ok) return identity;
      const result = await bridge.handle({
        ...input,
        actorId: identity.actorId,
        authenticatedRecipientPhone: identity.address.replace(/@c\.us$/, ''),
        receivedAt: identity.receivedAt,
        workerClaimToken: input.workerClaimToken
      });
      if (result?.ok && [
          'CANDIDATE_CV_APPROVED','CANDIDATE_CV_ALREADY_APPROVED','CANDIDATE_CV_APPROVAL_RECOVERED'
        ].includes(result.outcome) && responseDispatcher && typeof input.eventId === 'string') {
        const taskId = result.taskId;
        if (typeof taskId === 'string' && taskId) {
          const queued = await runtime.responseOutbox.enqueue({
            actorId:identity.actorId,provider:input.provider,inboundEventId:input.eventId,
            taskId,executionId:'candidate-cv-approved:'+taskId+':'+result.cvSha256,
            recipient:identity.address.replace(/@c\.us$/,''),
            responseText:'Your CV draft has been approved. This approval applies only to the exact version you reviewed. It does not share the CV with an employer or submit any job application.'
          },typeof input.now === 'function' ? input.now() : Date.now());
          if (queued?.ok) await responseDispatcher.deliverPending(identity.actorId,{
            now:typeof input.now === 'function' ? input.now() : Date.now()
          });
        }
      }
      const tenderSourceFailure = result?.ok !== true &&
        result?.code === 'TASK_ADAPTER_START_PENDING' &&
        typeof result?.reason === 'string' &&
        /^TENDER_(?:SOURCE|REFERENCE_SOURCE)_/.test(result.reason);
      const tenderSourceFailureText = tenderSourceFailure
        ? renderTenderCoreResponse({ outcome: result.reason }) : null;
      if (tenderSourceFailureText && !previewOnly) {
        if (typeof result.taskId !== 'string' || !result.taskId || !responseDispatcher ||
            !runtime.responseOutbox || typeof input.eventId !== 'string' || !input.eventId) {
          return result;
        }
        try {
          await assertWriteOwnership();
          const queued = await runtime.responseOutbox.enqueue({
            actorId: identity.actorId, provider: input.provider, inboundEventId: input.eventId,
            taskId: result.taskId,
            executionId: 'public-tender-source-unavailable:' + result.taskId + ':' + result.reason,
            recipient: identity.address.replace(/@c\\.us$/, ''), responseText: tenderSourceFailureText
          }, typeof input.now === 'function' ? input.now() : Date.now());
          if (!queued?.ok) return result;
          const delivery = await responseDispatcher.deliverPending(identity.actorId, {
            now: typeof input.now === 'function' ? input.now() : Date.now()
          });
          return {
            ok: true, outcome: 'TENDER_SOURCE_FAILURE_NOTICE_QUEUED',
            originalFailure: result.reason, taskId: result.taskId,
            tenderResponseDelivery: {
              ok: delivery?.ok === true,
              status: delivery?.ok === true ? 'SENT_OR_QUEUED' : 'QUEUED_PENDING',
              result: delivery
            }
          };
        } catch (_) {
          return result;
        }
      }
      const tenderResult = typeof result?.startedTask?.outcome === 'string' && result.startedTask.outcome.startsWith('TENDER_')
        ? result.startedTask
        : typeof result?.outcome === 'string' && result.outcome.startsWith('TENDER_') ? result : null;
      const tenderResponseText = result?.ok && tenderResult ? renderTenderCoreResponse(tenderResult) : null;
      if (tenderResponseText && !previewOnly) {
        if (!tenderResult?.task?.taskId || !responseDispatcher || !runtime.responseOutbox ||
            typeof input.eventId !== 'string' || !input.eventId) {
          return { ...result, ok: false, code: 'TENDER_RESPONSE_DELIVERY_NOT_CONFIGURED', retrySafe: true };
        }
        try {
          await assertWriteOwnership();
          const queued = await runtime.responseOutbox.enqueue({
            actorId: identity.actorId, provider: input.provider, inboundEventId: input.eventId,
            taskId: tenderResult.task.taskId,
            executionId: 'public-tender-response:' + tenderResult.task.taskId + ':' + tenderResult.outcome,
            recipient: identity.address.replace(/@c\.us$/, ''), responseText: tenderResponseText
          }, typeof input.now === 'function' ? input.now() : Date.now());
          if (!queued?.ok) {
            return { ...result, ok: false, code: queued.code || 'TENDER_RESPONSE_QUEUE_FAILED', retrySafe: true };
          }
          const delivery = await responseDispatcher.deliverPending(identity.actorId, {
            now: typeof input.now === 'function' ? input.now() : Date.now()
          });
          return { ...result, tenderResponseDelivery: {
            ok: delivery?.ok === true,
            status: delivery?.ok === true ? 'SENT_OR_QUEUED' : 'QUEUED_PENDING',
            result: delivery
          } };
        } catch (_) {
          return { ...result, ok: false, code: 'TENDER_RESPONSE_DELIVERY_PENDING', retrySafe: true };
        }
      }
      const saPreparation = result?.startedTask?.outcome === 'SA_SERVICE_PACK_PREPARED'
        ? result.startedTask
        : result?.outcome === 'SA_SERVICE_PACK_PREPARED' ? result : null;
      if (result?.ok && saPreparation?.task?.status === 'PREPARED' &&
          typeof saPreparation.task.taskId === 'string' &&
          saPreparation.preparation?.kind === 'SA_PUBLIC_SERVICE_PREPARATION') {
        const answers = saPreparation.preparation.answers || {};
        const destination = resolveSaPublicServiceDestination(saPreparation.preparation.destination);
        const servicePolicy = getSaPublicServiceExecutionPolicy(destination);
        const directProvider = servicePolicy?.directProvider || null;
        const directConnectorReady = typeof directProvider === 'string' &&
          executionService?.registry?.has?.(directProvider, 'applications') === true;
        const partnerConnectorReady = Boolean(servicePolicy?.submissionAction) &&
          env?.GOVERNMENT_PARTNER_FALLBACK_ENABLED === 'true' &&
          executionService?.registry?.has?.(SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER, 'applications') === true;
        // When no authorised direct filing connector exists, prefer a verified
        // applicant-operated official portal route before considering a partner.
        // This is navigation only: the applicant authenticates, completes,
        // reviews and submits on the official site. mrAI does not file.
        let officialGuideUrl = null;
        let officialPortalUrl = null;
        const expectedPortal = servicePolicy?.portal || null;
        try {
          const candidate = new URL(String(saPreparation.preparation.officialUrl || ''));
          if (candidate.protocol === 'https:' && !candidate.username &&
              !candidate.password && !candidate.port) {
            officialGuideUrl = candidate.toString();
            if (expectedPortal && candidate.hostname.toLowerCase() === expectedPortal.host &&
                candidate.origin === new URL(expectedPortal.url).origin) {
              officialPortalUrl = candidate.toString();
            }
          }
        } catch {}
        if (!directConnectorReady && officialGuideUrl && (officialPortalUrl || !partnerConnectorReady)) {
          if (previewOnly || !responseDispatcher || !runtime.responseOutbox ||
              typeof input.eventId !== 'string' || !input.eventId) {
            return { ...result, governmentPortalHandoff: {
              ok: false, code: 'GOVERNMENT_PORTAL_HANDOFF_DELIVERY_NOT_CONFIGURED',
              preparationSaved: true, submissionStatus: 'NOT_SUBMITTED'
            } };
          }
          let portalText;
          let handoffMode = 'OFFICIAL_URL_ONLY';
          let liveSessionRecordId = null;
          const managedHandoffReady = shouldUseManagedGovernmentPortalHandoff({
            enabled: env?.GOV_PORTAL_MANAGED_BROWSER_ENABLED !== 'false',
            officialPortalUrl,
            browser: governmentPortalBrowser,
            sessionStore: governmentPortalSessionStore,
            responseEncryptionKey: env?.CORE_RESPONSE_OUTBOX_ENCRYPTION_KEY
          });
          if (managedHandoffReady) {
            const handoff = await governmentPortalBrowser.startGovernmentPortalHandoff({
              destination, channelUrl: officialPortalUrl
            });
            if (handoff?.ok) {
              const stored = await governmentPortalSessionStore.create({
                actorId: identity.actorId, taskId: saPreparation.task.taskId, destination,
                sessionId: handoff.sessionId, targetId: handoff.targetId,
                liveViewUrl: handoff.liveViewUrl, finalUrl: handoff.finalUrl,
                expiresAt: handoff.expiresAt, liveViewExpiresAt: handoff.liveViewExpiresAt
              });
              if (stored?.ok) {
                portalText = [
                  'Your government-service preparation is saved.',
                  'Your private, time-limited official portal session is ready: ' + handoff.liveViewUrl,
                  'Sign in yourself. Complete the portal steps, review every detail and submit only when you are satisfied.',
                  'mrAI has not logged in, uploaded documents, signed declarations or submitted this application.',
                  'This private browser session expires automatically. Do not forward its link.',
                  'Preparation checklist: ' + (Array.isArray(saPreparation.preparation.checklist)
                    ? saPreparation.preparation.checklist.map((item) => String(item).slice(0, 180)).join('; ').slice(0, 1200)
                    : 'Review the information and documents requested by the official portal.')
                ].join('

');
                handoffMode = 'MANAGED_APPLICANT_LIVE_VIEW';
                liveSessionRecordId = stored.sessionRecordId;
              } else {
                try { await governmentPortalBrowser.browser?.closeSession?.(handoff.sessionId); } catch {}
              }
            }
          }
          if (!portalText) {
            portalText = [
              'Your government-service preparation is saved.',
              (officialPortalUrl ? 'Official portal: ' : 'Official information route: ') + officialGuideUrl,
              officialPortalUrl
                ? 'Open the official site and sign in yourself. Complete the portal steps, review every detail and submit only when you are satisfied.'
                : 'Use this official information page to confirm the correct application channel and current requirements. It is not being presented as a verified filing portal.',
              'mrAI has not logged in, uploaded documents, signed declarations or submitted this application.',
              officialPortalUrl
                ? 'A managed browser session is not being shared until its encrypted delivery is available.'
                : 'No direct filing connector or verified portal handoff is currently connected for this destination.',
              'Preparation checklist: ' + (Array.isArray(saPreparation.preparation.checklist)
                ? saPreparation.preparation.checklist.map((item) => String(item).slice(0, 180)).join('; ').slice(0, 1200)
                : 'Review the information and documents requested by the official portal.')
            ].join('

');
          }
          const queued = await runtime.responseOutbox.enqueue({
            actorId: identity.actorId, provider: 'GREEN_API', inboundEventId: input.eventId,
            taskId: saPreparation.task.taskId,
            executionId: 'government-portal-handoff:' + saPreparation.task.taskId,
            recipient: senderPhoneNumber, responseText: portalText,
            ...(handoffMode === 'MANAGED_APPLICANT_LIVE_VIEW' ? { sensitive: true } : {})
          }, typeof input.now === 'function' ? input.now() : Date.now());
          if (!queued?.ok) {
            let cleanupPending = false;
            if (liveSessionRecordId) {
              const owned = await governmentPortalSessionStore.getOwned({
                actorId: identity.actorId, taskId: saPreparation.task.taskId,
                sessionRecordId: liveSessionRecordId
              });
              if (owned?.ok && typeof governmentPortalBrowser.browser?.closeSession === 'function') {
                try {
                  const closed = await governmentPortalBrowser.browser.closeSession(owned.session.sessionId);
                  if (closed?.success === true || closed?.ok === true) {
                    const revoked = await governmentPortalSessionStore.revoke({
                      actorId: identity.actorId, taskId: saPreparation.task.taskId,
                      sessionRecordId: liveSessionRecordId, reason: 'OUTBOX_QUEUE_FAILED'
                    });
                    if (!revoked?.ok) cleanupPending = true;
                  } else cleanupPending = true;
                } catch { cleanupPending = true; }
              } else cleanupPending = true;
            }
            return { ...result, governmentPortalHandoff: {
            ok: false, code: queued?.code || 'GOVERNMENT_PORTAL_HANDOFF_QUEUE_FAILED',
            cleanupPending, preparationSaved: true, submissionStatus: 'NOT_SUBMITTED'
          } };
          }
          const delivery = await responseDispatcher.deliverPending(identity.actorId, {
            now: typeof input.now === 'function' ? input.now() : Date.now()
          });
          let revokeControl = null;
          if (liveSessionRecordId && delivery?.ok === true && typeof sendInteractiveApproval === 'function') {
            try {
              await assertWriteOwnership();
              const sent = await sendInteractiveApproval(senderPhoneNumber, {
                text: "Your official portal session is active. When you finish, use this button to close it and revoke mrAI's access to the session.",
                buttons: [{
                  buttonId: 'core:v1:govportal-revoke:' + saPreparation.task.taskId + ':' + liveSessionRecordId,
                  buttonText: 'Close session'
                }]
              });
              revokeControl = sent?.success === true ? 'DELIVERED' : 'DELIVERY_UNCERTAIN';
            } catch {
              revokeControl = 'DELIVERY_UNCERTAIN';
            }
          }
          return { ...result, governmentPortalHandoff: {
            ok: delivery?.ok === true, outcome: delivery?.ok
              ? 'OFFICIAL_GOVERNMENT_PORTAL_LINK_DELIVERED'
              : 'OFFICIAL_GOVERNMENT_PORTAL_LINK_QUEUED',
            taskId: saPreparation.task.taskId, destination,
            sessionRecordId: liveSessionRecordId,
            handoffMode,
            submissionStatus: 'NOT_SUBMITTED',
            delivery: delivery?.ok ? 'SENT' : 'QUEUED_PENDING',
            revokeControl
          } };
        }

        // A partner is last resort: only consider it when no direct connector
        // and no verified applicant-operated official portal route is available.
        const filingProvider = directConnectorReady ? directProvider
          : partnerConnectorReady ? SA_GOVERNMENT_SUBMISSION_PARTNER_PROVIDER : null;
        if (!filingProvider) {
          return { ...result, governmentSubmission: {
            ok: false, code: 'GOVERNMENT_FILING_INTEGRATION_NOT_CONFIGURED',
            preparationSaved: true, submissionStatus: 'NOT_SUBMITTED'
          } };
        }
        const submissionAction = servicePolicy?.submissionAction || null;
        if (!submissionAction) {
          return { ...result, governmentSubmission: {
            ok: false, code: 'GOVERNMENT_SUBMISSION_ACTION_UNSUPPORTED',
            preparationSaved: true, submissionStatus: 'NOT_SUBMITTED'
          } };
        }
        const previewSummary = Object.entries(answers).map(([key, value]) =>
          key + ': ' + String(value).slice(0, 1200)).join('\n').slice(0, 6000);
        const approval = await runtime.prepareTaskAction({
          actorId: identity.actorId,
          taskId: saPreparation.task.taskId,
          approvalId: 'task-' + crypto.randomUUID(),
          expiresAt: (typeof input.now === 'function' ? input.now() : Date.now()) + 15 * 60 * 1000,
          provider: filingProvider,
          domain: 'applications',
          action: submissionAction,
          actionInput: {
            destination,
            payload: answers,
            previewSummary
          },
          now: typeof input.now === 'function' ? input.now() : Date.now()
        });
        if (!approval?.ok) {
          return { ...result, governmentSubmission: {
            ok: false, code: approval?.code || 'GOVERNMENT_SUBMISSION_PREPARATION_FAILED',
            preparationSaved: true, submissionStatus: 'NOT_SUBMITTED'
          } };
        }
        const approvalText = [
          'Review this government application before submission.',
          'Destination: ' + destination + ' | Operation: ' + submissionAction,
          'Official route: ' + saPreparation.preparation.officialUrl,
          'Application details:',
          previewSummary,
          'Nothing has been submitted. Press Approve only if every detail is correct.'
        ].join('

');
        const delivered = await sendTaskApprovalButton({
          actorId: identity.actorId, taskId: saPreparation.task.taskId,
          recipient: senderPhoneNumber, approvalText, buttonText: 'Approve submission'
        });
        return { ...result, governmentSubmission: {
          ok: delivered?.ok === true,
          outcome: delivered?.ok ? 'GOVERNMENT_SUBMISSION_AWAITING_APPROVAL' : 'GOVERNMENT_SUBMISSION_APPROVAL_DELIVERY_UNCERTAIN',
          taskId: saPreparation.task.taskId, executionId: approval.execution.id,
          submissionStatus: 'NOT_SUBMITTED', approvalDelivery: delivered
        } };
      }
      const merchantEmailQuestion = result?.startedTask?.result?.outcome === 'MERCHANT_CUSTOMER_EMAIL_REQUIRED'
        ? result.startedTask.result : result?.outcome === 'MERCHANT_CUSTOMER_EMAIL_REQUIRED' ? result : null;
      if (merchantEmailQuestion) {
        if (previewOnly || !responseDispatcher || !runtime.responseOutbox ||
            typeof merchantEmailQuestion.taskId !== 'string' || typeof input.eventId !== 'string') {
          return { ...result, ok:false, code:'MERCHANT_CUSTOMER_EMAIL_PROMPT_DELIVERY_NOT_CONFIGURED' };
        }
        const questionText = String(merchantEmailQuestion.question?.text ||
          'What email address should we use for your secure payment receipt? Your payment provider requires it. Nothing will be charged by providing it.').slice(0, 500);
        const queued = await runtime.responseOutbox.enqueue({
          actorId:identity.actorId, provider:'GREEN_API', inboundEventId:input.eventId,
          taskId:merchantEmailQuestion.taskId,
          executionId:'merchant-customer-email:'+merchantEmailQuestion.taskId,
          recipient:senderPhoneNumber, responseText:questionText
        }, typeof input.now === 'function' ? input.now() : Date.now());
        if (!queued?.ok) return { ...result, ok:false, code:'MERCHANT_CUSTOMER_EMAIL_PROMPT_QUEUE_FAILED', retrySafe:true };
        const delivery = await responseDispatcher.deliverPending(identity.actorId, {
          now:typeof input.now === 'function' ? input.now() : Date.now()
        });
        return { ...result, customerEmailPromptDelivery:delivery?.ok?'SENT':'QUEUED_PENDING' };
      }
      // A verified inbound from this actor is also a safe opportunity to
      // deliver notifications queued for this actor. The sender fence remains
      // active, and uncertain sends are never automatically replayed.
      if (responseDispatcher) {
        try {
          await responseDispatcher.deliverPending(identity.actorId, {
            now: typeof input.now === 'function' ? input.now() : Date.now()
          });
        } catch (_) {
          // Keep the durable outbox state for a later, separately verified inbound.
        }
      }
      const clientInvitation = result?.startedTask?.result;
      if (result?.ok && clientInvitation?.outcome === 'PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_CREATED') {
        const recipient = clientInvitation.deliveryRecipient;
        const token = clientInvitation.token;
        if (previewOnly || typeof sendResponseMessage !== 'function' ||
            typeof recipient !== 'string' || !/^[0-9]{7,15}$/.test(recipient) ||
            typeof token !== 'string') {
          await professionalClientWhatsAppIdentityStore.revokeInvitation({ actorId:identity.actorId,token });
          return { ...result, ok:false, code:'CLIENT_INVITATION_DELIVERY_NOT_CONFIGURED' };
        }
        try {
          await assertWriteOwnership();
          const receipt = await sendResponseMessage(recipient, {
            text: `A professional has invited you to join a specific mrAI engagement as a ${clientInvitation.memberRole.toLowerCase().replaceAll('_',' ')}. To accept, reply: ACCEPT ${token}. To decline, reply: DECLINE ${token}. Your access will not start until you explicitly accept. You will only see information deliberately shared with this engagement. This invitation expires at ${new Date(clientInvitation.expiresAt).toISOString()}.`
          });
          if (receipt?.success !== true) throw new Error('CLIENT_INVITATION_SEND_NOT_CONFIRMED');
          const { token: _token, deliveryRecipient: _recipient, ...safeCommandResult } = clientInvitation;
          const safeStartedTask = { ...result.startedTask, result:safeCommandResult };
          const safeStartedTasks = (result.startedTasks || []).map((item) =>
            item.taskId === result.startedTask.task?.taskId
              ? { ...item, result:safeStartedTask } : item);
          return { ...result, startedTask:safeStartedTask, startedTasks:safeStartedTasks,
            invitationDelivery:{ status:'SENT', messageId:receipt.messageId || null } };
        } catch (_) {
          await professionalClientWhatsAppIdentityStore.revokeInvitation({ actorId:identity.actorId,token });
          return { ok:false,code:'CLIENT_INVITATION_DELIVERY_FAILED',retrySafe:true };
        }
      }
      const clientReplyRequest = result?.startedTask?.result;
      if (result?.ok && clientReplyRequest?.outcome === 'PROFESSIONAL_CLIENT_REPLY_REQUESTED') {
        if (previewOnly || !professionalClientWhatsAppIdentityStore ||
            typeof sendResponseMessage !== 'function') return {ok:false,code:'PROFESSIONAL_CLIENT_REPLY_NOT_CONFIGURED'};
        const listed = await runtime.listProfessionalClientTeamMembers({
          actorId:identity.actorId,taskId:clientReplyRequest.taskId,
          clientRef:clientReplyRequest.clientReference,engagementId:clientReplyRequest.engagementId
        });
        if (!listed?.ok) return listed;
        const active=(listed.members||[]).filter((member)=>member.status==='ACTIVE');
        let recipients=[];
        if (clientReplyRequest.recipientScope==='TEAM') recipients=active;
        else {
          const leads=active.filter((member)=>member.memberRole==='CLIENT_LEAD');
          if (leads.length===1) recipients=leads;
          else if (leads.length===0 && active.length===1) recipients=active;
        }
        if (recipients.length > 20) return {ok:false,code:'PROFESSIONAL_CLIENT_REPLY_TEAM_BATCH_LIMIT',recipientCount:recipients.length,maxBatch:20};
        if (!recipients.length) {
          await assertWriteOwnership();
          const sent=await sendResponseMessage(senderPhoneNumber,{text:'I could not identify one authorised client recipient. Tell me to reply to the client lead or to the whole team; nothing was sent.'});
          return sent?.success===true
            ? {ok:true,outcome:'PROFESSIONAL_CLIENT_REPLY_RECIPIENT_CLARIFICATION'}
            : {ok:false,code:'PROFESSIONAL_CLIENT_REPLY_CLARIFICATION_UNCERTAIN'};
        }
        let delivered=0,failed=0,auditFailed=0;
        for (const member of recipients) {
          let deliveryStatus='NOT_SENT',providerMessageId=null;
          try {
            const consent = await runtime.getProfessionalClientEngagementStatus({
              actorId:identity.actorId,taskId:clientReplyRequest.taskId,
              clientRef:clientReplyRequest.clientReference,engagementId:clientReplyRequest.engagementId
            });
            if (!consent?.ok || consent.clientConsentStatus !== 'CONSENTED') {
              failed++; deliveryStatus='NOT_SENT';
            } else {
              await assertWriteOwnership();
              const address=await professionalClientWhatsAppIdentityStore.getMemberDeliveryAddress({
                actorId:identity.actorId,workTaskId:clientReplyRequest.taskId,
                clientRef:clientReplyRequest.clientReference,
                engagementId:clientReplyRequest.engagementId,memberId:member.memberId
              });
              if (!address?.ok || address.provider!==input.provider) {
                failed++; deliveryStatus='NOT_SENT';
              } else {
                const receipt=await sendResponseMessage(address.phone,{text:clientReplyRequest.messageText});
                if (receipt?.success===true) {
                  delivered++; deliveryStatus='SENT'; providerMessageId=receipt.messageId || null;
                } else { failed++; deliveryStatus='DELIVERY_UNCERTAIN'; }
              }
            }
          } catch (_) { failed++; deliveryStatus='DELIVERY_UNCERTAIN'; }
          try {
            const audit=await runtime.recordProfessionalClientReply({
              actorId:identity.actorId,taskId:clientReplyRequest.taskId,
              clientRef:clientReplyRequest.clientReference,engagementId:clientReplyRequest.engagementId,
              memberId:member.memberId,provider:input.provider,sourceEventId:input.eventId,
              messageText:clientReplyRequest.messageText,deliveryStatus,providerMessageId
            });
            if (!audit?.ok) auditFailed++;
          } catch (_) { auditFailed++; }
        }
        return {ok:delivered>0,outcome:delivered===recipients.length
          ? 'PROFESSIONAL_CLIENT_REPLY_DELIVERED'
          : delivered>0 ? 'PROFESSIONAL_CLIENT_REPLY_PARTIALLY_DELIVERED'
            : 'PROFESSIONAL_CLIENT_REPLY_NOT_DELIVERED',
          deliveredCount:delivered,failedCount:failed,auditFailedCount:auditFailed,
          recipientCount:recipients.length,
          ...(delivered===0?{code:'PROFESSIONAL_CLIENT_REPLY_DELIVERY_FAILED'}:{})};
      }
      const clientInvitation = result?.startedTask?.result;
      if (result?.ok && clientInvitation?.outcome === 'PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_CREATED') {
        if (previewOnly || !professionalClientWhatsAppIdentityStore ||
            typeof sendResponseMessage !== 'function') {
          return {ok:false,code:'PROFESSIONAL_CLIENT_INVITATION_DELIVERY_NOT_CONFIGURED'};
        }
        const recipient=String(clientInvitation.deliveryRecipient || '');
        const token=clientInvitation.token;
        if (!/^[0-9]{7,15}$/.test(recipient) ||
            typeof token!=='string' || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) {
          return {ok:false,code:'PROFESSIONAL_CLIENT_INVITATION_DELIVERY_INPUT_INVALID'};
        }
        try {
          await assertWriteOwnership();
          const receipt=await sendResponseMessage(recipient,{
            text:`You have been invited to join a secure mrAI client engagement as ${clientInvitation.memberRole}. To accept, reply exactly: ACCEPT ${token}. To decline, reply: DECLINE ${token}. The invitation expires at ${new Date(clientInvitation.expiresAt).toISOString()}. Access is not granted unless you accept.`
          });
          if (receipt?.success===true) {
            return {ok:true,outcome:'PROFESSIONAL_CLIENT_WHATSAPP_INVITATION_DELIVERED',
              clientReference:clientInvitation.clientReference,engagementId:clientInvitation.engagementId,
              memberRole:clientInvitation.memberRole,expiresAt:clientInvitation.expiresAt};
          }
        } catch (_) {}
        try {
          await professionalClientWhatsAppIdentityStore.revokeInvitation({
            actorId:identity.actorId,token
          });
        } catch (_) {}
        return {ok:false,code:'PROFESSIONAL_CLIENT_INVITATION_DELIVERY_UNCERTAIN',
          invitationRevoked:true};
      }

      const roomRequest = result?.startedTask?.result;
      if (result?.ok && roomRequest?.outcome === 'PROFESSIONAL_CLIENT_ROOM_INVITATION_REQUESTED') {
        if (previewOnly || typeof sendResponseMessage !== 'function' || !(env.MRAI_PUBLIC_BASE_URL || env.MRAI_PUBLIC_URL)) {
          return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_DELIVERY_NOT_CONFIGURED' };
        }
        let base;
        try {
          base = new URL(env.MRAI_PUBLIC_BASE_URL || env.MRAI_PUBLIC_URL);
          if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) throw new Error('INVALID_BASE_URL');
        } catch (_) { return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_PUBLIC_URL_NOT_CONFIGURED' }; }
        const listed = await runtime.listProfessionalClientTeamMembers({
          actorId:identity.actorId,taskId:roomRequest.taskId,
          clientRef:roomRequest.clientReference,engagementId:roomRequest.engagementId
        });
        if (!listed?.ok) return listed;
        const members = (listed.members || []).filter((member) => member.status === 'ACTIVE');
        if (!members.length) return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_NO_ACTIVE_MEMBERS' };
        if (members.length > 20) return {ok:false,code:'PROFESSIONAL_CLIENT_ROOM_TEAM_BATCH_LIMIT',memberCount:members.length,maxBatch:20};
        const outcomes = [];
        for (const member of members) {
          let grant = null;
          try {
            await assertWriteOwnership();
            const address = await professionalClientWhatsAppIdentityStore.getMemberDeliveryAddress({
              actorId:identity.actorId,workTaskId:roomRequest.taskId,clientRef:roomRequest.clientReference,
              engagementId:roomRequest.engagementId,memberId:member.memberId
            });
            if (!address?.ok) { outcomes.push({ok:false,code:address?.code || 'MEMBER_ADDRESS_UNAVAILABLE'}); continue; }
            const grant = await professionalClientRoomAccessStore.issue({
              actorId:identity.actorId,workTaskId:roomRequest.taskId,
              clientRef:roomRequest.clientReference,engagementId:roomRequest.engagementId,
              memberId:member.memberId
            });
            if (!grant?.ok) { outcomes.push({ok:false,code:grant?.code || 'ROOM_GRANT_FAILED'}); continue; }
            const url = new URL('/client-room',base.origin);
            url.hash = grant.token;
            const receipt = await sendResponseMessage(address.phone,{
              text:`Your secure mrAI shared engagement room is ready: ${url.toString()}. This individual link is single-use and expires at ${new Date(grant.expiresAt).toISOString()}. It shows only information explicitly shared with this engagement.`
            });
            if (receipt?.success !== true) {
              await professionalClientRoomAccessStore.revokeGrant({
                actorId:identity.actorId,workTaskId:roomRequest.taskId,clientRef:roomRequest.clientReference,
                engagementId:roomRequest.engagementId,memberId:member.memberId,token:grant.token
              });
              outcomes.push({ok:false,code:'ROOM_LINK_DELIVERY_UNCERTAIN'});
              continue;
            }
            outcomes.push({ok:true});
          } catch (_) {
            if (grant?.ok) await professionalClientRoomAccessStore.revokeGrant({
              actorId:identity.actorId,workTaskId:roomRequest.taskId,clientRef:roomRequest.clientReference,
              engagementId:roomRequest.engagementId,memberId:member.memberId,token:grant.token
            });
            outcomes.push({ok:false,code:'ROOM_LINK_DELIVERY_FAILED'});
          }
        }
        const delivered = outcomes.filter((item)=>item.ok).length;
        return { ok:delivered>0,outcome:delivered===members.length
          ? 'PROFESSIONAL_CLIENT_ROOM_INVITATIONS_DELIVERED'
          : delivered>0 ? 'PROFESSIONAL_CLIENT_ROOM_INVITATIONS_PARTIALLY_DELIVERED'
            : 'PROFESSIONAL_CLIENT_ROOM_INVITATIONS_NOT_DELIVERED',
          deliveredCount:delivered,failedCount:members.length-delivered,
          memberCount:members.length,clientReference:roomRequest.clientReference,
          engagementId:roomRequest.engagementId,
          ...(delivered===0 ? {code:'PROFESSIONAL_CLIENT_ROOM_DELIVERY_FAILED'} : {}) };
      }
      const marketplacePreparation = result?.startedTask || result;
      if (result?.ok && marketplacePreparation?.outcome === 'MARKETPLACE_PREPARATION_SAVED' &&
          marketplacePreparation.preparation?.kind === 'MARKETPLACE_SELLER_LISTING_DRAFT' &&
          typeof marketplacePreparation.preparation.listingId === 'string') {
        const approval = await prepareAndSendMarketplacePublicationApproval({
          actorId:identity.actorId,listingId:marketplacePreparation.preparation.listingId,
          recipient:senderPhoneNumber
        });
        return {...result,marketplacePublicationApproval:approval};
      }
      const buyerPreparation = marketplacePreparation?.preparation ||
        marketplacePreparation?.task?.preparedActionRef || null;
      if (result?.ok && ['MARKETPLACE_PREPARATION_SAVED','MARKETPLACE_PREPARATION_ALREADY_SAVED'].includes(marketplacePreparation?.outcome) &&
          buyerPreparation?.kind === 'MARKETPLACE_BUYER_SEARCH_REQUEST') {
        const delivery = await sendMarketplaceBuyerMatches({
          preparation:buyerPreparation,recipient:senderPhoneNumber
        });
        return {...result,marketplaceBuyerResults:delivery};
      }
      if (result?.ok && result.outcome === 'UNIVERSAL_MERCHANT_BASKET_SELECTED') {
        const approval = await prepareAndSendUniversalMerchantOrderApproval({
          actorId: identity.actorId, taskId: result.taskId,
          journeyId: result.journeyId, recipient: senderPhoneNumber
        });
        return { ...result, merchantOrderApproval: approval };
      }
      return result;
  }

  async function sendTaskApprovalButton({ actorId, taskId, recipient, approvalText, buttonText } = {}) {
    if (previewOnly || typeof sendInteractiveApproval !== 'function') {
      return { ok: false, code: 'INTERACTIVE_APPROVAL_DELIVERY_UNAVAILABLE' };
    }
    if (recipient !== senderPhoneNumber) {
      return { ok: false, code: 'APPROVAL_RECIPIENT_MISMATCH' };
    }
    try { await assertWriteOwnership(); }
    catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
    const prompt = await runtime.getTaskApprovalPrompt({ actorId, taskId });
    if (!prompt.ok) return prompt;
    // Prompt lookup is an await: revalidate the sender fence immediately before
    // the external Green-API send, not merely before reading the approval.
    try {
      await assertWriteOwnership();
      const receipt = await sendInteractiveApproval(recipient, {
        text: typeof approvalText === 'string' && approvalText.trim()
          ? approvalText.slice(0, 7000)
          : 'Please review and approve this action. Nothing will be executed unless you press Approve.',
        buttons: [{ buttonId: prompt.buttonId,
          buttonText: typeof buttonText === 'string' && buttonText.trim() ? buttonText.slice(0, 20) : 'Approve' }]
      });
      if (receipt?.success !== true || receipt?.provider !== 'GREEN_API') {
        return { ok: false, code: 'APPROVAL_BUTTON_DELIVERY_NOT_CONFIRMED', retrySafe: false };
      }
      return { ok: true, taskId, approvalId: prompt.approvalId, messageId: receipt.messageId || null };
    } catch (_) {
      return { ok: false, code: 'APPROVAL_BUTTON_DELIVERY_UNCERTAIN', retrySafe: false };
    }
  }

  const requestUniversalMerchantRefund = async ({ orderId, idempotencyKey, amountCents, reason, provider, eventId, workerClaimToken, senderAddress, now = Date.now() } = {}) {
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      const requested = await runtime.requestUniversalMerchantRefund({
        actorId: identity.actorId, orderId, idempotencyKey, amountCents, reason
      }, now);
      if (!requested?.ok) return requested;
      const reviewerList = await runtime.getUniversalMerchantRefundReviewers(orderId, now);
      if (!reviewerList?.ok || !reviewerList.reviewers?.length) {
        return { ...requested, reviewerNotifications: [], reviewStatus: 'NO_ACTIVE_REVIEWERS_CONFIGURED' };
      }
      const hasApprover = reviewerList.reviewers.some(item => item.role === 'MERCHANT_REFUND_APPROVER');
      const hasIndependentReviewer = reviewerList.reviewers.some(item => item.role === 'INDEPENDENT_REFUND_REVIEWER');
      if (!hasApprover || !hasIndependentReviewer) {
        return { ...requested, reviewerNotifications: [], reviewStatus: 'TWO_PERSON_REVIEWER_ROSTER_INCOMPLETE' };
      }
      const refundResult = await runtime.getUniversalMerchantRefund(requested.refundId);
      if (!refundResult?.ok) return { ...requested, reviewerNotifications: [], reviewStatus: 'REFUND_LOOKUP_FAILED' };
      const notifications = [];
      for (const reviewer of reviewerList.reviewers) {
        const target = await actorLinkStore.resolveRecipient({ actorId: reviewer.actor_id, now });
        if (!target?.ok || target.provider !== 'GREEN_API' ||
            typeof target.address !== 'string') {
          notifications.push({ role: reviewer.role, status: 'RECIPIENT_NOT_VERIFIED' });
          continue;
        }
        const phone = target.address.replace(/@c\.us$/,'');
        if (!/^\d{7,15}$/.test(phone)) {
          notifications.push({ role: reviewer.role, status: 'RECIPIENT_INVALID' });
          continue;
        }
        const queued = await runtime.responseOutbox.enqueue({
          actorId: reviewer.actor_id, provider: target.provider, inboundEventId: eventId,
          taskId: requested.refundId,
          executionId: 'merchant-refund-review:' + requested.refundId + ':' + reviewer.role,
          recipient: phone,
          responseText: 'A customer has requested a mrAI merchant refund of R' +
            (Number(refundResult.refund.amount_cents) / 100).toFixed(2) +
            '. Review the request and use the secure approval button that follows. A second, independent reviewer is required. No refund has been submitted.'
        }, now);
        if (!queued?.ok) {
          notifications.push({ role: reviewer.role, status: 'OUTBOX_REJECTED' });
          continue;
        }
        const delivery = responseDispatcher
          ? await responseDispatcher.deliverPending(reviewer.actor_id, { now })
          : { ok: false };
        const sent = delivery?.outcomes?.some(item => item.ok && item.status === 'SENT') === true;
        if (!sent || typeof sendInteractiveApproval !== 'function') {
          notifications.push({ role: reviewer.role, status: 'NOTICE_QUEUED_NO_BUTTON' });
          continue;
        }
        try {
          await assertWriteOwnership();
          const button = await sendInteractiveApproval(phone, {
            text: 'Authorise this refund review step. Your identity and role are checked by Core; one person cannot approve both stages.',
            buttons: [{
              buttonId: 'core:v1:merchant-refund-review:' + requested.refundId + ':' + reviewer.role,
              buttonText: reviewer.role === 'MERCHANT_REFUND_APPROVER' ? 'Approve refund' : 'Independent review'
            }]
          });
          notifications.push({ role: reviewer.role, status: button?.success === true ? 'BUTTON_SENT' : 'BUTTON_DELIVERY_UNCERTAIN' });
        } catch {
          notifications.push({ role: reviewer.role, status: 'BUTTON_DELIVERY_UNCERTAIN' });
        }
      }
      return { ...requested, reviewerNotifications: notifications,
        reviewStatus: notifications.every(item => item.status === 'BUTTON_SENT') ? 'REVIEWERS_NOTIFIED' : 'REVIEW_NOTIFICATION_INCOMPLETE' };
  };

  return Object.freeze({
    runtime,
    legacyHandover,
    readLegacyJourneyCheckpoint,
    getActiveEmploymentJourneyContext,
    handoverEmploymentJourney,
    activateCoreForCleanEmploymentState,
    recoverEmploymentHandover,
    recoverPendingEmploymentHandovers,
    recoverEmploymentOwnerState,

    async authorizeProfessionalClientWhatsAppAction({ actorId, workTaskId, clientRef, engagementId, permission, provider, eventId, workerClaimToken, now = Date.now() } = {}) {
      if (!professionalClientWhatsAppIdentityStore?.authorizeMemberAction) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_WHATSAPP_IDENTITY_NOT_CONFIGURED' };
      }
      try { await assertWriteOwnership(); }
      catch (_) { return { ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true }; }
      return professionalClientWhatsAppIdentityStore.authorizeMemberAction({
        senderPhone:senderPhoneNumber, provider, messageId:eventId,
        processingToken:workerClaimToken, actorId, workTaskId, clientRef, engagementId, permission, now
      });
    },
    async resolveProfessionalVaultOwnerForClientSubmission({ actorId, now = Date.now() } = {}) {
      if (typeof actorId !== 'string' || !actorId.trim()) return {ok:false,code:'PROFESSIONAL_VAULT_OWNER_INVALID'};
      try { await assertWriteOwnership(); }
      catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
      const recipient = await actorLinkStore.resolveRecipient({actorId,now});
      if (!recipient?.ok || typeof recipient.address !== 'string') {
        return {ok:false,code:'PROFESSIONAL_VAULT_OWNER_NOT_RESOLVED'};
      }
      const vaultOwnerId = recipient.address.replace(/[^0-9]/g,'');
      return /^[0-9]{7,15}$/.test(vaultOwnerId)
        ? {ok:true,vaultOwnerId,provider:recipient.provider}
        : {ok:false,code:'PROFESSIONAL_VAULT_OWNER_ADDRESS_INVALID'};
    },

    async recordProfessionalClientDocumentSubmission({ provider, eventId, workerClaimToken, senderAddress, vaultOwnerId, vaultItemId, fileName, contentType, size, now = Date.now() } = {}) {
      if (!professionalClientWhatsAppIdentityStore?.resolveClientRelationships ||
          typeof runtime.recordProfessionalClientDocumentSubmission !== 'function') {
        return { ok:false,code:'PROFESSIONAL_CLIENT_DOCUMENT_SUBMISSION_NOT_CONFIGURED' };
      }
      try { await assertWriteOwnership(); }
      catch (_) { return { ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true }; }
      const relationships = await professionalClientWhatsAppIdentityStore.resolveClientRelationships({
        senderPhone:senderPhoneNumber,provider,messageId:eventId,
        processingToken:workerClaimToken,now
      });
      if (!relationships?.ok) return relationships;
      if (relationships.relationships.length !== 1) {
        return { ok:false,code:relationships.relationships.length
          ? 'PROFESSIONAL_CLIENT_DOCUMENT_ENGAGEMENT_SELECTION_REQUIRED'
          : 'PROFESSIONAL_CLIENT_DOCUMENT_RELATIONSHIP_NOT_FOUND' };
      }
      const relationship = relationships.relationships[0];
      const authorised = await professionalClientWhatsAppIdentityStore.authorizeMemberAction({
        senderPhone:senderPhoneNumber,provider,messageId:eventId,
        processingToken:workerClaimToken,actorId:relationship.actor_id,
        workTaskId:relationship.work_task_id,clientRef:relationship.client_ref,
        engagementId:relationship.engagement_id,permission:'UPLOAD_DOCUMENTS',now
      });
      if (!authorised?.ok) return authorised;
      const owner = await this.resolveProfessionalVaultOwnerForClientSubmission({actorId:relationship.actor_id,now});
      if (!owner?.ok || owner.vaultOwnerId !== vaultOwnerId) return {ok:false,code:'PROFESSIONAL_CLIENT_DOCUMENT_VAULT_OWNER_MISMATCH'};
      try { await assertWriteOwnership(); }
      catch (_) { return { ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true }; }
      try {
        return await runtime.recordProfessionalClientDocumentSubmission({
          actorId:relationship.actor_id,taskId:relationship.work_task_id,
          clientRef:relationship.client_ref,engagementId:relationship.engagement_id,
          memberId:relationship.memberId,memberRole:relationship.memberRole,
          provider,inboundMessageId:eventId,vaultOwnerId,vaultItemId,fileName,contentType,size,now
        });
      } catch (_) { return { ok:false,code:'PROFESSIONAL_CLIENT_DOCUMENT_RECORD_UNAVAILABLE',retrySafe:true }; }
    },

    async resolveProfessionalClientWhatsAppRelationships({ provider, eventId, workerClaimToken, now = Date.now() } = {}) {
      if (!professionalClientWhatsAppIdentityStore) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_WHATSAPP_IDENTITY_NOT_CONFIGURED' };
      }
      try { await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      return professionalClientWhatsAppIdentityStore.resolveClientRelationships({
        senderPhone: senderPhoneNumber, provider, messageId: eventId,
        processingToken: workerClaimToken, now
      });
    },
    async getProfessionalClientWhatsAppWorkspace({ clientRef, engagementId, provider, eventId, workerClaimToken, now = Date.now() } = {}) {
      if (!professionalClientWhatsAppIdentityStore) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_WHATSAPP_IDENTITY_NOT_CONFIGURED' };
      }
      try { await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      const resolved = await professionalClientWhatsAppIdentityStore.resolveClientRelationships({
        senderPhone: senderPhoneNumber, provider, messageId: eventId,
        processingToken: workerClaimToken, now
      });
      if (!resolved?.ok) return resolved;
      const matches = resolved.relationships.filter((item) =>
        item.client_ref === clientRef && item.engagement_id === engagementId);
      if (matches.length !== 1) {
        return { ok: false, code: matches.length ? 'PROFESSIONAL_CLIENT_WORKSPACE_SELECTION_AMBIGUOUS'
          : 'PROFESSIONAL_CLIENT_WORKSPACE_RELATIONSHIP_NOT_FOUND',
          requiresSelection: resolved.relationships.length > 1 };
      }
      const relationship = matches[0];
      const consent = await runtime.confirmProfessionalClientWhatsAppConsent({
        actorId: relationship.actor_id, taskId: relationship.work_task_id,
        clientRef: relationship.client_ref, engagementId: relationship.engagement_id,
        consentVersion: relationship.consent_version, provider,
        messageId: relationship.inbound_message_id, consentedAt: relationship.consented_at
      });
      if (!consent?.ok) return { ok: false, code: 'PROFESSIONAL_CLIENT_CONSENT_SYNC_REQUIRED',
        retrySafe: true, reason: consent?.code || 'CONSENT_RECORD_NOT_CONFIRMED' };
      const workspace = await runtime.getProfessionalClientWorkspace({
        actorId: relationship.actor_id, taskId: relationship.work_task_id,
        clientRef: relationship.client_ref, engagementId: relationship.engagement_id
      });
      if (!workspace?.ok) return workspace;
      return {
        ...workspace,
        workspace: {
          ...workspace.workspace,
          membership: {
            role: relationship.memberRole,
            permissions: relationship.permissions,
            memberId: relationship.phone_hash
          }
        }
      };
    },
    async listProfessionalClientTeamMembers({ taskId, clientRef, engagementId, provider, eventId, workerClaimToken, senderAddress, now = Date.now() } = {}) {
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      return runtime.listProfessionalClientTeamMembers({
        actorId: identity.actorId, taskId, clientRef, engagementId
      });
    },
    async issueProfessionalClientRoomAccess({ taskId, clientRef, engagementId, memberId, ttlMs, provider, eventId, workerClaimToken, senderAddress, now = Date.now() } = {}) {
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      const workspace = await runtime.getProfessionalClientWorkspace({
        actorId: identity.actorId, taskId, clientRef, engagementId
      });
      if (!workspace?.ok) return workspace;
      if (previewOnly || typeof sendResponseMessage !== 'function') {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_DELIVERY_UNAVAILABLE' };
      }
      let base;
      try {
        base = new URL(env.MRAI_PUBLIC_BASE_URL || env.MRAI_PUBLIC_URL);
        if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash) {
          throw new Error('INVALID_PUBLIC_BASE_URL');
        }
      } catch (_) {
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_PUBLIC_URL_NOT_CONFIGURED' };
      }
      const recipient = await professionalClientWhatsAppIdentityStore.getMemberDeliveryAddress({
        actorId: identity.actorId, workTaskId:taskId, clientRef, engagementId, memberId
      });
      if (!recipient?.ok) return recipient;
      const issued = await professionalClientRoomAccessStore.issue({
        actorId: identity.actorId, workTaskId: taskId, clientRef, engagementId, memberId, ttlMs
      });
      if (!issued?.ok) return issued;
      const roomUrl = new URL('/client-room', base.origin);
      roomUrl.hash = issued.token;
      try {
        await assertWriteOwnership();
        const delivery = await sendResponseMessage(recipient.phone, {
          text: `Your secure mrAI engagement room is ready: ${roomUrl.toString()}

This private link is single-use and expires at ${new Date(issued.expiresAt).toISOString()}. Only information explicitly shared with your engagement is visible.`
        });
        if (delivery?.success !== true) throw new Error('CLIENT_ROOM_PROVIDER_SEND_NOT_CONFIRMED');
        return { ok:true,outcome:'PROFESSIONAL_CLIENT_ROOM_INVITATION_DELIVERED',
          clientRef,engagementId,memberId,expiresAt:issued.expiresAt,
          access:'READ_ONLY_SHARED_ROOM',deliveryStatus:'SENT' };
      } catch (_) {
        await professionalClientRoomAccessStore.revokeGrant({
          actorId:identity.actorId,workTaskId:taskId,clientRef,engagementId,memberId,token:issued.token
        });
        return { ok:false,code:'PROFESSIONAL_CLIENT_ROOM_DELIVERY_FAILED',retrySafe:true };
      }
    },
    async revokeProfessionalClientTeamMember({ taskId, clientRef, engagementId, memberId, provider, eventId, workerClaimToken, senderAddress, now = Date.now() } = {}) {
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      const revoked = await runtime.revokeProfessionalClientTeamMember({
        actorId: identity.actorId, taskId, clientRef, engagementId, memberId, now
      });
      if (revoked?.ok) await professionalClientRoomAccessStore.revokeMember({
        actorId: identity.actorId, workTaskId:taskId, clientRef, engagementId, memberId, now
      });
      return revoked;
    },
    async respondToProfessionalClientWhatsAppInvitation({ token, decision, provider, eventId, workerClaimToken, now = Date.now() } = {}) {
      if (!professionalClientWhatsAppIdentityStore) {
        return { ok: false, code: 'PROFESSIONAL_CLIENT_WHATSAPP_IDENTITY_NOT_CONFIGURED' };
      }
      try { await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      return professionalClientWhatsAppIdentityStore.respond({
        token, senderPhone: senderPhoneNumber, decision, provider,
        messageId: eventId, processingToken: workerClaimToken, now
      });
    },
    deliverPendingResponses(actorId, options) {
      if (!responseDispatcher) return Promise.resolve({ ok: false, code: 'RESPONSE_DELIVERY_TRANSPORT_NOT_CONFIGURED' });
      return responseDispatcher.deliverPending(actorId, options);
    },
    requestUniversalMerchantRefund,
    async approveAndSubmitUniversalMerchantRefund({ refundId, role, provider, eventId, workerClaimToken, senderAddress, now = Date.now() } = {}) {
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      return runtime.approveAndSubmitUniversalMerchantRefund({
        refundId, reviewerId: identity.actorId, role
      }, now);
    },
    async reconcileUniversalMerchantRefund({ refundReference, paymentProvider = 'PAYSTACK', provider = 'GREEN_API', eventId, workerClaimToken, senderAddress, now = Date.now() } = {}) {
      const normalizedPaymentProvider = String(paymentProvider || '').toUpperCase();
      if (!['PAYSTACK', 'PAYFAST'].includes(normalizedPaymentProvider)) {
        return { ok: false, code: 'MERCHANT_REFUND_PROVIDER_UNSUPPORTED' };
      }
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      return runtime.reconcileUniversalMerchantRefund({
        provider: normalizedPaymentProvider, refundReference
      }, now);
    },
    async listMarketplaceEnquiries({ provider, eventId, workerClaimToken, senderAddress, limit = 30, now = Date.now() } = {}) {
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      return runtime.listMarketplaceEnquiries(identity.actorId, limit);
    },
    async getMarketplaceEnquiryConversation({ enquiryId, provider, eventId, workerClaimToken, senderAddress, limit = 100, now = Date.now() } = {}) {
      const identity = await resolveActor({ provider, eventId, workerClaimToken, senderAddress, now });
      if (!identity?.ok) return identity;
      return runtime.getMarketplaceEnquiryConversation(identity.actorId, enquiryId, limit);
    },
    async notifyMarketplaceSellerEnquiry({ sellerActorId, enquiryId, listingTitle, buyerMessage, provider, eventId, now = Date.now() } = {}) {
      if (previewOnly || !responseDispatcher || provider !== 'GREEN_API' ||
          typeof sellerActorId !== 'string' || !sellerActorId ||
          typeof enquiryId !== 'string' || !enquiryId ||
          typeof eventId !== 'string' || !eventId) {
        return {ok:false,code:'MARKETPLACE_SELLER_NOTIFICATION_NOT_CONFIGURED'};
      }
      try { await assertWriteOwnership(); }
      catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
      const recipient = await actorLinkStore.resolveRecipient({actorId:sellerActorId,now});
      if (!recipient?.ok || recipient.provider !== 'GREEN_API' ||
          typeof recipient.address !== 'string') {
        return {ok:false,code:'MARKETPLACE_SELLER_WHATSAPP_NOT_VERIFIED'};
      }
      const phone = recipient.address.replace(/@c\.us$/,'');
      if (!/^\d{7,15}$/.test(phone)) return {ok:false,code:'MARKETPLACE_SELLER_RECIPIENT_INVALID'};
      const responseText = [
        'New enquiry on your mrAI Marketplace listing: '+String(listingTitle || 'your listing').slice(0,160),
        'Buyer message: '+String(buyerMessage || 'I am interested in this listing. Is it still available?').slice(0,1000),
        'Use the quick-reply buttons that follow to respond. The buyer’s phone number has not been shared.'
      ].join('

');
      const queued = await runtime.responseOutbox.enqueue({
        actorId:sellerActorId,provider:'GREEN_API',inboundEventId:eventId,
        taskId:enquiryId,executionId:'marketplace-enquiry:'+enquiryId,
        recipient:phone,responseText
      },now);
      if (!queued?.ok) return queued;
      const delivery = await responseDispatcher.deliverPending(sellerActorId,{now});
      let quickReplies = null;
      const sent = delivery?.outcomes?.some((item)=>item.ok && item.status==='SENT') === true;
      if (sent && typeof sendInteractiveApproval === 'function') {
        try {
          await assertWriteOwnership();
          const buttons = [
            {buttonId:'core:v1:marketplace-reply:'+enquiryId+':available',buttonText:'Yes, available'},
            {buttonId:'core:v1:marketplace-reply:'+enquiryId+':offer',buttonText:'Ask for offer'},
            {buttonId:'core:v1:marketplace-reply:'+enquiryId+':details',buttonText:'More details'}
          ];
          const receipt = await sendInteractiveApproval(phone,{
            text:'Choose a quick reply to this buyer. This sends a message through mrAI; it does not share either phone number.',
            buttons
          });
          quickReplies = receipt?.success===true ? 'SENT' : 'DELIVERY_UNCERTAIN';
        } catch (_) { quickReplies='DELIVERY_UNCERTAIN'; }
      }
      return {ok:true,outcome:delivery?.ok?'MARKETPLACE_SELLER_NOTIFIED':'MARKETPLACE_SELLER_NOTIFICATION_QUEUED',
        quickReplies,delivery};
    },
    async notifyMarketplaceEnquiryParticipant({ recipientActorId, recipientRole, enquiryId, message, provider, eventId, now = Date.now() } = {}) {
      if (previewOnly || !responseDispatcher || provider !== 'GREEN_API' ||
          typeof recipientActorId !== 'string' || !recipientActorId ||
          typeof enquiryId !== 'string' || !enquiryId || typeof eventId !== 'string' || !eventId) {
        return {ok:false,code:'MARKETPLACE_ENQUIRY_PARTICIPANT_NOTIFICATION_NOT_CONFIGURED'};
      }
      try { await assertWriteOwnership(); }
      catch (_) { return {ok:false,code:'WHATSAPP_SENDER_OWNERSHIP_LOST',retrySafe:true}; }
      const recipient = await actorLinkStore.resolveRecipient({actorId:recipientActorId,now});
      if (!recipient?.ok || recipient.provider !== 'GREEN_API' || typeof recipient.address !== 'string') {
        return {ok:false,code:'MARKETPLACE_ENQUIRY_PARTICIPANT_WHATSAPP_NOT_VERIFIED'};
      }
      const phone = recipient.address.replace(/@c\.us$/,'');
      if (!/^\d{7,15}$/.test(phone)) return {ok:false,code:'MARKETPLACE_ENQUIRY_PARTICIPANT_RECIPIENT_INVALID'};
      const queued = await runtime.responseOutbox.enqueue({
        actorId:recipientActorId,provider:'GREEN_API',inboundEventId:eventId,
        taskId:enquiryId,executionId:'marketplace-message:'+enquiryId+':'+eventId,
        recipient:phone,
        responseText:'New message in your mrAI Marketplace enquiry: '+String(message || '').slice(0,1500)+
          '

If quick-reply buttons appear below, use one to respond. Phone numbers remain private.'
      },now);
      if (!queued?.ok) return queued;
      const delivery = await responseDispatcher.deliverPending(recipientActorId,{now});
      let quickReplies = null;
      const sent = delivery?.outcomes?.some((item)=>item.ok && item.status==='SENT') === true;
      if (sent && typeof sendInteractiveApproval === 'function' &&
          ['BUYER','SELLER'].includes(recipientRole)) {
        const prefix = recipientRole === 'BUYER'
          ? 'core:v1:marketplace-buyer-reply:' : 'core:v1:marketplace-reply:';
        const buttons = recipientRole === 'BUYER'
          ? [
              {buttonId:prefix+enquiryId+':interested',buttonText:'I am interested'},
              {buttonId:prefix+enquiryId+':offer',buttonText:'Lower price?'},
              {buttonId:prefix+enquiryId+':thanks',buttonText:'Thanks'}
            ]
          : [
              {buttonId:prefix+enquiryId+':available',buttonText:'Yes, available'},
              {buttonId:prefix+enquiryId+':offer',buttonText:'Ask for offer'},
              {buttonId:prefix+enquiryId+':details',buttonText:'More details'}
            ];
        try {
          await assertWriteOwnership();
          const receipt = await sendInteractiveApproval(phone,{
            text:'Choose a quick reply in this Marketplace enquiry. Messages go through mrAI; phone numbers remain private.',
            buttons
          });
          quickReplies = receipt?.success===true?'SENT':'DELIVERY_UNCERTAIN';
        } catch (_) { quickReplies='DELIVERY_UNCERTAIN'; }
      }
      return {ok:true,outcome:delivery?.ok?'MARKETPLACE_ENQUIRY_PARTICIPANT_NOTIFIED':'MARKETPLACE_ENQUIRY_PARTICIPANT_NOTIFICATION_QUEUED',
        quickReplies,delivery};
    },
    prepareAndSendUniversalMerchantOrderApproval,
    async submitUniversalMerchantOrder(input = {}) {
      if (previewOnly) return { ok:false, code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      const identity = await resolveActor({
        provider:input.provider,eventId:input.eventId,
        workerClaimToken:input.workerClaimToken,senderAddress:input.senderAddress,
        now:Number.isSafeInteger(input.now)?input.now:Date.now()
      });
      if (!identity?.ok) return identity;
      const now = Number.isSafeInteger(input.now)?input.now:Date.now();
      const result = await runtime.submitUniversalMerchantOrder({
        actorId:identity.actorId,orderId:input.orderId,now
      });
      if (!result?.ok) return result;
      const found = await runtime.universalMerchantOrders.getOwnedOrder(identity.actorId,input.orderId);
      if (found?.ok && responseDispatcher && typeof input.eventId === 'string') {
        const phone = identity.address.replace(/@c\.us$/,'');
        if (/^\d{7,15}$/.test(phone)) {
          const courier = result.courier;
          const responseText = courier?.ok && courier.trackingUrl
            ? 'Your order '+input.orderId+' has been accepted and your courier is booked. Track it here: '+courier.trackingUrl
            : 'Your order '+input.orderId+' has been accepted by the merchant. Courier booking is being confirmed; I will update you when it is verified.';
          const queued = await runtime.responseOutbox.enqueue({
            actorId:identity.actorId,provider:'GREEN_API',inboundEventId:input.eventId,
            taskId:found.order.task_id,executionId:'merchant-fulfilment:'+input.orderId,
            recipient:phone,responseText
          },now);
          if (queued?.ok) await responseDispatcher.deliverPending(identity.actorId,{now});
        }
      }
      return result;
    },
    async bookUniversalMerchantCourier(input = {}) {
      if (previewOnly) return { ok:false, code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      const identity = await resolveActor({
        provider:input.provider,eventId:input.eventId,
        workerClaimToken:input.workerClaimToken,senderAddress:input.senderAddress,
        now:Number.isSafeInteger(input.now)?input.now:Date.now()
      });
      if (!identity?.ok) return identity;
      const result = await runtime.bookUniversalMerchantCourier({
        actorId:identity.actorId,orderId:input.orderId,
        now:Number.isSafeInteger(input.now)?input.now:Date.now()
      });
      if (!result?.ok) return result;
      const found = await runtime.universalMerchantOrders.getOwnedOrder(identity.actorId,input.orderId);
      if (found?.ok && responseDispatcher && typeof input.eventId === 'string') {
        const order = found.order;
        const phone = identity.address.replace(/@c\.us$/,'');
        if (/^\d{7,15}$/.test(phone)) {
          const queued = await runtime.responseOutbox.enqueue({
            actorId:identity.actorId,provider:'GREEN_API',inboundEventId:input.eventId,
            taskId:order.task_id,executionId:'merchant-courier-booked:'+input.orderId,
            recipient:phone,
            responseText:'Your courier booking is confirmed for order '+input.orderId+
              '. Tracking: '+result.trackingUrl
          },Number.isSafeInteger(input.now)?input.now:Date.now());
          if (queued?.ok) await responseDispatcher.deliverPending(identity.actorId,{now:Number.isSafeInteger(input.now)?input.now:Date.now()});
        }
      }
      return result;
    },
    async reconcileUniversalMerchantDelivery(input = {}) {
      if (previewOnly) return { ok:false, code:'CORE_PREVIEW_DOMAIN_ADAPTERS_DISABLED' };
      const identity = await resolveActor({
        provider:input.provider,eventId:input.eventId,
        workerClaimToken:input.workerClaimToken,senderAddress:input.senderAddress,
        now:Number.isSafeInteger(input.now)?input.now:Date.now()
      });
      if (!identity?.ok) return identity;
      const now = Number.isSafeInteger(input.now)?input.now:Date.now();
      const result = await runtime.reconcileUniversalMerchantDelivery({
        actorId:identity.actorId,orderId:input.orderId,now
      });
      if (!result?.ok) return result;
      const found = await runtime.universalMerchantOrders.getOwnedOrder(identity.actorId,input.orderId);
      if (found?.ok && responseDispatcher && typeof input.eventId === 'string') {
        const phone = identity.address.replace(/@c\.us$/,'');
        if (/^\d{7,15}$/.test(phone)) {
          const status = result.deliveryStatus || 'UPDATED';
          const message = status === 'DELIVERED'
            ? 'Your order '+input.orderId+' has been delivered.'
            : status === 'FAILED'
              ? 'Your order '+input.orderId+' has a delivery issue. mrAI is checking the next step.'
              : 'Delivery update for order '+input.orderId+': '+status+'.';
          const queued = await runtime.responseOutbox.enqueue({
            actorId:identity.actorId,provider:'GREEN_API',inboundEventId:input.eventId,
            taskId:found.order.task_id,executionId:'merchant-delivery-status:'+input.orderId+':'+status,
            recipient:phone,responseText:message
          },now);
          if (queued?.ok) await responseDispatcher.deliverPending(identity.actorId,{now});
        }
      }
      return result;
    },
    async prepareAndSendTaskExecutionRequest(input = {}) {
      if (previewOnly || typeof sendInteractiveApproval !== 'function') {
        return { ok: false, code: 'INTERACTIVE_APPROVAL_DELIVERY_UNAVAILABLE' };
      }
      const { request, recipient, now = Date.now() } = input;
      if (!request || recipient !== senderPhoneNumber ||
          request.actorId == null || request.taskId == null) {
        return { ok: false, code: 'APPROVAL_RECIPIENT_OR_REQUEST_INVALID' };
      }
      try { await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      const approvalId = 'task-' + crypto.randomUUID();
      const expiresAt = now + 15 * 60 * 1000;
      const prepared = await runtime.prepareTaskExecutionRequest({
        request, approvalId, expiresAt, now
      });
      if (!prepared?.ok) return prepared;
      const delivered = await sendTaskApprovalButton({
        actorId: request.actorId, taskId: request.taskId, recipient
      });
      return delivered.ok
        ? { ...prepared, approvalDelivery: delivered }
        : { ok: false, code: delivered.code, retrySafe: delivered.retrySafe === true, prepared };
    },
    async prepareAndSendTaskApproval(input = {}) {
      if (previewOnly || typeof sendInteractiveApproval !== 'function') {
        return { ok: false, code: 'INTERACTIVE_APPROVAL_DELIVERY_UNAVAILABLE' };
      }
      const { actorId, taskId, recipient } = input;
      if (recipient !== senderPhoneNumber) return { ok: false, code: 'APPROVAL_RECIPIENT_MISMATCH' };
      try { await assertWriteOwnership(); }
      catch (_) { return { ok: false, code: 'WHATSAPP_SENDER_OWNERSHIP_LOST', retrySafe: true }; }
      const prepared = await runtime.prepareTaskAction(input);
      if (!prepared?.ok) return prepared;
      const delivered = await sendTaskApprovalButton({ actorId, taskId, recipient });
      return delivered.ok
        ? { ...prepared, approvalDelivery: delivered }
        : { ok: false, code: delivered.code, retrySafe: delivered.retrySafe === true, prepared };
    },
    async revokeGovernmentPortalHandoff(input = {}) {
      if (previewOnly || !governmentPortalSessionStore || !governmentPortalBrowser) {
        return { ok: false, code: 'GOVERNMENT_PORTAL_SESSION_REVOCATION_UNAVAILABLE' };
      }
      const identity = await resolveActor({
        provider: input.provider, eventId: input.eventId,
        workerClaimToken: input.workerClaimToken, senderAddress: input.senderAddress,
        now: Number.isSafeInteger(input.now) ? input.now : Date.now()
      });
      if (!identity?.ok) return identity;
      const owned = await governmentPortalSessionStore.getOwned({
        actorId: identity.actorId, taskId: input.taskId,
        sessionRecordId: input.sessionRecordId
      });
      if (!owned?.ok) return owned;
      if (typeof governmentPortalBrowser.browser?.closeSession !== 'function') {
        return { ok:false, code:'GOVERNMENT_PORTAL_BROWSER_CLOSE_UNAVAILABLE', retrySafe:false };
      }
      try {
        const closed = await governmentPortalBrowser.browser.closeSession(owned.session.sessionId);
        if (!browserCloseAccepted(closed)) {
          return { ok:false, code:'GOVERNMENT_PORTAL_BROWSER_CLOSE_UNCERTAIN', retrySafe:false };
        }
      } catch {
        return { ok:false, code:'GOVERNMENT_PORTAL_BROWSER_CLOSE_UNCERTAIN', retrySafe:false };
      }
      return governmentPortalSessionStore.revoke({
        actorId: identity.actorId, taskId: input.taskId,
        sessionRecordId: input.sessionRecordId, reason: 'ACTOR_REQUESTED'
      });
    },
    sendTaskApprovalButton,
    resolveActor,
    handleFrontDoor,
    handle
  });
}
