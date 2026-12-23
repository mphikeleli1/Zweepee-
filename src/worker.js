import { consumeApiRateLimit } from './security/apiRateLimit.js';
import { runScheduledTask } from './lib/scheduledJobs.js';
import { getEmploymentSourceHealth } from './employment/sourceHealth.js';
import { calculatePricing, getPricingConfig } from './lib/pricing.js';
import { DoubleEntryLedger } from './lib/ledger.js';
import { TransactionStateMachine, TRANSACTION_STATES } from './lib/stateMachine.js';
import { IdempotencyManager } from './lib/idempotency.js';
import { PersonalAgent, UserPassportDO } from './agents/personalAgent.js';
import { inspectLegacyEmploymentOnboardingState } from './core/compatibility/legacyEmploymentOnboarding.js';

export { UserPassportDO };
import { AgentFactory } from './agents/factory.js';
import { CommerceAggregator } from './commerce/aggregator.js';
import { PaystackPaymentGateway } from './payments/paystack.js';
import { PayFastPaymentGateway } from './payments/payfast.js';
import { ScamPreventionEngine } from './trust/scamPrevention.js';
import { WhatsAppTransportAdapter, parseGreenApiIncoming } from './whatsapp/transport.js';
import { createGreenApiMediaReferenceRegistry } from './whatsapp/greenApiMediaReferenceRegistry.js';
import { quarantineWhatsAppInboundEvent } from './whatsapp/inboundQuarantine.js';
import { claimWhatsAppInboundAction, completeWhatsAppInboundAction, markWhatsAppInboundActionUncertain, createInboundActionTrackedTransport, isInboundEventReplaySafe } from './whatsapp/inboundActionLedger.js';
import { reconcileStaleWhatsAppInboundEvents, wrapInboundExecutionService } from './whatsapp/inboundRecovery.js';
import { encryptInboundPayload, decryptInboundPayload } from './whatsapp/inboundPayloadCrypto.js';
import { WhatsAppUIBuilder } from './whatsapp/uiBuilder.js';
import { WhatsAppSessionEngine, INTERRUPTIBLE_SESSION_JOURNEY_FIELDS, isPendingBusinessOperationClarificationFresh } from './whatsapp/sessionEngine.js';
import { appendParkedSessionJourney } from './whatsapp/journeyCheckpoint.js';
import { RestaurantMenuService } from './commerce/restaurantMenus.js';
import { createVaultPinGuard } from './vault/vaultPinGuard.js';
import { createEncryptedVaultStore } from './vault/encryptedVaultStore.js';
import { saveWhatsAppDocumentToVault } from './vault/whatsappVaultUpload.js';
import { FoodRefundService } from './commerce/foodRefunds.js';
import { fetchFoodSettlementEvidence } from './commerce/foodSettlementReconciliation.js';
import { SentinelSelfHealingMonitor } from './sentinel/sentinel.js';
import { ExternalAgentInteropAdapter } from './network/interop.js';
import { AgentMatchingEngine } from './network/matching.js';
import { NetworkDiscovery } from './network/discovery.js';
import { RecruitmentContractEngine } from './employment/msaContract.js';
import { transcribeVoiceNote } from './voice.js';
import { startKrosAiOutboundCall } from './voiceCalling/krosai.js';
import { promoteDpsaVacancyDrafts } from './employment/dpsaVacancyParser.js';
import { SouthAfricanVacancyFeed, OfficialDpsaDocumentFeed, extractOfficialDpsaDocuments, AdzunaSouthAfricaFeed, LeverPublicVacancyFeed, GreenhousePublicVacancyFeed, selectAdzunaSearchTerms, assertEmploymentFeedResult } from './employment/vacancyFeeds.js';
import { getJobSeekerCurrentQuestion, getJobSeekerAnswerContract, getWorkHistoryInterviewQuestion, getWorkHistoryQuestions, getActiveEmploymentQuestion, EDUCATION_UPDATE_QUESTION, shouldAskForExistingCv, getReturningCandidateStep } from './core/adapters/jobSeekerOnboardingCoordinator.js';
import { createUniversalExecutionRuntime } from './execution/runtime.js';
import { LeverApplicationAdapter } from './employment/leverApplicationAdapter.js';
import { provisionLeverEmployerCredential, reviewLeverEmployerVerification, listPendingEmployerIntegrations, submitEmployerRegistration, listPendingEmployerRegistrations, reviewEmployerRegistration, linkEmployerVacancySource } from './employment/leverCredentials.js';
import { issueEmployerRecruitmentToken, revokeEmployerRecruitmentToken, listEmployerApplicants, updateEmployerApplicationStatus, dispatchCandidateEmploymentNotifications } from './employment/employerRecruitment.js';
import { saveJobResume } from './employment/resumeStorage.js';
import { extractCandidateProfileDraft, mergeConfirmedCvFields } from './employment/cvProfileExtraction.js';
import { buildApplicationPack, recordApplicationPackAnswer, resolveApplicationPackQuestion, correctApplicationPackAnswer } from './employment/professionalCareer.js';
import { analyseEmploymentFitWithAI, draftEmploymentNarrativeWithAI } from './employment/intelligence.js';

import { buildCv, getCvMissingFields, getCvProfileWithInterviewAnswers, isCvRejectionCommand, getCvStorage, auditCvQuality, getCvClarificationQueue, getCvClarificationQuestion, applyCvClarification } from './employment/cvBuilder.js';
import { renderCvPdf } from './employment/cvPdf.js';
import { renderCvDocx } from './employment/cvDocx.js';
import { registerCandidateCvDraft, approveCandidateCvDraft, rejectCandidateCvDraft } from './employment/candidateAccess.js';
import { logInterpretation, readInterpretations, formatInterpretations, isAiDebugCommand } from './intentLayer.js';
import { interpretWhatsAppWithCore } from './core/compatibility/whatsappIntentBridge.js';
import { createWorkerCoreBridge } from './core/transport/workerCoreBridgeFactory.js';
import { createCoreV2Runtime } from './core/runtime.js';
import { createOwnershipGuardedD1 } from './core/transport/ownershipGuardedDatabase.js';
import { createFoodCoreRuntime } from './core/commerce/legacyFoodOrderFulfilment.js';
import { getFoodPaymentSettlementEvidence, isValidFoodSplitPayment } from './core/commerce/foodPaymentSettlement.js';
export { getFoodPaymentSettlementEvidence, isValidFoodSplitPayment };
import { createPaystackUniversalMerchantPaymentAdapter } from './core/commerce/paystackUniversalMerchantPaymentAdapter.js';
import { createPayFastUniversalMerchantPaymentAdapter } from './core/commerce/payfastUniversalMerchantPaymentAdapter.js';
import { createUniversalMerchantCourierAdapter } from './core/commerce/universalMerchantCourierAdapter.js';
import { createD1WhatsAppActorLinkStore } from './core/identity/d1WhatsAppActorLinkStore.js';
import { createProfessionalClientRoomAccessStore } from './core/profession/professionalClientRoomAccessStore.js';
import { dispatchProfessionalReminders } from './core/profession/professionalReminderDispatcher.js';
import { dispatchCoreResponseOutbox } from './core/transport/scheduledResponseOutboxDispatcher.js';
import { createD1GovernmentPortalSessionStore } from './core/transport/d1GovernmentPortalSessionStore.js';
import { CloudflareBrowserRunBridge } from './commerce/cloudflareBrowserRun.js';
import { reconcileCoreCourierDeliveries } from './core/transport/scheduledCourierDeliveryReconciler.js';
import { classifyActiveJourneyMessage, getPendingApplicationPackQuestionContext, shouldUseJobSearchFailureFallback } from './employment/activeJourneyIntent.js';


function getEncryptedUserVault(env) {
  if (!env?.DB?.prepare || !env?.MRAI_VAULT_BUCKET?.put || !env?.VAULT_DATA_ENCRYPTION_KEY) return null;
  return createEncryptedVaultStore({
    db: env.DB, bucket: env.MRAI_VAULT_BUCKET,
    encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY
  });
}

async function readVaultCv(env, ownerId, reference, includeBytes = false) {
  if (typeof reference !== 'string' || !reference.startsWith('mrai-vault:')) return null;
  const itemId = reference.slice('mrai-vault:'.length);
  if (!itemId || itemId.length > 180) return null;
  const store = getEncryptedUserVault(env);
  if (!store) return null;
  if (includeBytes) return store.get(ownerId, itemId);
  return store.getMetadata(ownerId, itemId);
}

function encodeBase64(bytes) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

async function findEmploymentCandidateIdentityId(db, phone) {
  const phoneNumber = String(phone || '').replace(/[^0-9]/g, '');
  if (!db?.prepare || !phoneNumber) return null;
  const row = await db.prepare(`SELECT i.identity_id
    FROM employment_candidate_identities i
    JOIN employment_candidates c ON c.candidate_id=i.legacy_candidate_id
    WHERE c.phone_number=? AND i.status='ACTIVE' LIMIT 1`).bind(phoneNumber).first();
  return row?.identity_id || null;
}

async function constantTimeSecretMatch(expected, supplied) {
  if (typeof expected !== 'string' || expected.length < 24 || typeof supplied !== 'string') return false;
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(supplied);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export async function readJsonBodyLimited(request, maxBytes = 256 * 1024) {
  if (!request?.body || !Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    return { ok: false, code: 'INVALID_JSON_BODY' };
  }
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
    return { ok: false, code: Number(declared) > maxBytes ? 'BODY_TOO_LARGE' : 'INVALID_CONTENT_LENGTH' };
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, code: 'BODY_TOO_LARGE' };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false, code: 'INVALID_JSON_BODY' };
  }
}


export async function readTextBodyLimited(request, maxBytes = 256 * 1024) {
  if (!request?.body || !Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    return { ok: false, code: 'INVALID_BODY' };
  }
  const declared = request.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
    return { ok: false, code: Number(declared) > maxBytes ? 'BODY_TOO_LARGE' : 'INVALID_CONTENT_LENGTH' };
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        return { ok: false, code: 'BODY_TOO_LARGE' };
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { ok: true, value: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } catch {
    return { ok: false, code: 'INVALID_BODY' };
  }
}

function normalizeVerifiedWhatsAppSender(value) {
  if (typeof value !== 'string') return null;
  const sender = value.trim();
  const match = sender.match(/^(\d{7,15})(?:@c\.us|@s\.whatsapp\.net)?$/);
  return match ? match[1] : null;
}

export async function claimWhatsAppInboundEvent(db, provider, messageId, payload = null, recoveryToken = null, encryptionSecret = null) {
  const source = String(provider || '');
  const id = String(messageId || '').trim();
  if (!id) return { claimed: false, deduplicated: true, reason: 'MISSING_EVENT_ID' };
  if (!['GREEN_API', 'META_WEBHOOK'].includes(source) || id.length > 256) {
    return { claimed: false, deduplicated: true, reason: 'INVALID_EVENT_ID' };
  }
  if (!db?.prepare) throw new Error('DURABLE_INBOUND_DEDUPLICATION_UNAVAILABLE');
  const now = Date.now();
  if (recoveryToken) {
    const recovery = await db.prepare("SELECT status, processing_token FROM whatsapp_inbound_events WHERE provider=? AND message_id=? LIMIT 1").bind(source, id).first();
    if (recovery?.status === 'PROCESSING' && recovery.processing_token === recoveryToken) {
      return { claimed: true, deduplicated: true, duplicate: false, token: recoveryToken, recovered: true };
    }
    return { claimed: false, deduplicated: true, duplicate: true, record: { status: recovery?.status || 'UNCERTAIN' } };
  }
  const token = crypto.randomUUID();
  const normalizedPayload = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? {
        sender: String(payload.sender || '').slice(0, 128),
        messageText: String(payload.messageText || '').slice(0, 12000),
        buttonPayload: payload.buttonPayload ? String(payload.buttonPayload).slice(0, 500) : null,
        location: payload.location && typeof payload.location === 'object'
          ? { latitude: Number(payload.location.latitude), longitude: Number(payload.location.longitude) }
          : null,
        receivedAt: now,
        replayableText: payload.replayableText === true,
        identityProofVerified: payload.identityProofVerified === true
      }
    : null;
  // Recovery is optional. If the encryption secret is unavailable, retain no
  // message text, phone number, button payload or location in D1.
  const safePayload = await encryptInboundPayload(normalizedPayload, encryptionSecret);
  // This function is called only after the provider webhook's authentication
  // has succeeded. Persist the sender proof beside the exact claimed event;
  // malformed sender IDs remain unverified and cannot enter Core identity flow.
  const verifiedSender = normalizedPayload?.identityProofVerified === true
    ? normalizeVerifiedWhatsAppSender(normalizedPayload?.sender)
    : null;
  const inserted = await db.prepare(`INSERT OR IGNORE INTO whatsapp_inbound_events
    (provider, message_id, actor_id, identity_verified, received_at, status, processing_token, updated_at, payload_json)
    VALUES (?, ?, ?, ?, ?, 'PROCESSING', ?, ?, ?)`)
    .bind(source, id, verifiedSender, verifiedSender ? 1 : 0, now, token, now, safePayload).run();
  if (Number(inserted?.meta?.changes || 0) === 1) return { claimed: true, deduplicated: true, duplicate: false, token };
  const reclaimed = await db.prepare(`UPDATE whatsapp_inbound_events
    SET status='PROCESSING', processing_token=?, updated_at=?, last_error=NULL,
        processing_phase='SAFE_PREPARATION',
        actor_id=CASE WHEN actor_id IS NULL THEN ? ELSE actor_id END,
        identity_verified=CASE WHEN ? IS NOT NULL AND (actor_id IS NULL OR actor_id=?) THEN 1 ELSE identity_verified END
    WHERE provider=? AND message_id=? AND status='RETRYABLE'`)
    .bind(token, now, verifiedSender, verifiedSender, verifiedSender, source, id).run();
  if (Number(reclaimed?.meta?.changes || 0) === 1) return { claimed: true, deduplicated: true, duplicate: false, token, reclaimed: true };
  await db.prepare(`UPDATE whatsapp_inbound_events
    SET status='UNCERTAIN', processing_token=NULL, updated_at=?,
        last_error=COALESCE(last_error, 'PROCESSING_LEASE_EXPIRED')
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND updated_at < ?`)
    .bind(now, source, id, now - 5 * 60 * 1000).run();
  const record = await db.prepare(`SELECT status FROM whatsapp_inbound_events
    WHERE provider=? AND message_id=? LIMIT 1`).bind(source, id).first();
  return { claimed: false, deduplicated: true, duplicate: true, record };
}

export function getWhatsAppDuplicateInboundResponse(lock) {
  const status = String(lock?.record?.status || 'PROCESSING').toUpperCase();
  if (status === 'COMPLETED') {
    return new Response(JSON.stringify({ success: true, duplicate: true, completed: true }), {
      status: 200, headers: { 'Content-Type': 'application/json' }
    });
  }
  // Never acknowledge an inbound event as safely handled unless its durable
  // completion marker exists. This keeps provider retries visible during
  // active or crash-interrupted processing instead of silently dropping them.
  return new Response(JSON.stringify({
    success: false, retry: true, duplicate: true,
    error: status === 'UNCERTAIN' ? 'INBOUND_EVENT_REQUIRES_RECONCILIATION' : 'INBOUND_EVENT_STILL_PROCESSING'
  }), {
    status: 503,
    headers: { 'Content-Type': 'application/json', 'Retry-After': '60' }
  });
}

export async function completeWhatsAppInboundEvent(db, provider, messageId, token) {
  if (!token || !db?.prepare) return false;
  const result = await db.prepare(`UPDATE whatsapp_inbound_events SET status='COMPLETED',
    processing_token=NULL, completed_at=?, updated_at=?
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
    .bind(Date.now(), Date.now(), provider, messageId, token).run();
  return result?.meta?.changes === 1;
}

export async function markWhatsAppInboundEventPhase(db, provider, messageId, token, phase) {
  if (!token || !['SAFE_PREPARATION', 'SESSION_MUTATION', 'SIDE_EFFECT'].includes(phase)) return;
  await db.prepare(`UPDATE whatsapp_inbound_events
    SET processing_phase=CASE WHEN processing_phase='SIDE_EFFECT' THEN 'SIDE_EFFECT' ELSE ? END,
        updated_at=?
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
    .bind(phase, Date.now(), provider, messageId, token).run();
}

export async function failWhatsAppInboundEvent(db, provider, messageId, token, retryable, error) {
  if (!token || !db?.prepare) return false;
  const result = await db.prepare(`UPDATE whatsapp_inbound_events SET status=?,
    processing_token=NULL, updated_at=?, last_error=?
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
    .bind(retryable ? 'RETRYABLE' : 'UNCERTAIN', Date.now(),
      String(error || 'PROCESSING_FAILED').slice(0, 180), provider, messageId, token).run();
  return result?.meta?.changes === 1;
}

export async function verifyGreenApiWebhookAuthorization(expectedToken, authorization) {
  // Backward compatibility: existing Green-API instances may have been configured
  // before webhookUrlToken was enabled. Preserve that no-token mode only when no
  // secret is configured; once a secret exists, require its Bearer credential.
  if (expectedToken == null || expectedToken === '') return authorization == null || authorization === '';
  const match = typeof authorization === 'string' ? authorization.match(/^Bearer\s+(.+)$/i) : null;
  if (!match) return false;
  return constantTimeSecretMatch(expectedToken, match[1]);
}

async function verifyMetaWebhookSignature(rawBody, signature, appSecret) {
  if (typeof appSecret !== 'string' || !appSecret || typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/i.test(signature)) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const hex = Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
  const expected = 'sha256=' + hex;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.toLowerCase().charCodeAt(i);
  return diff === 0;
}

export function extractMetaWhatsAppMessages(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return [];
  const messages = [];
  for (const entry of Array.isArray(body.entry) ? body.entry : []) {
    for (const change of Array.isArray(entry?.changes) ? entry.changes : []) {
      const batch = change?.value?.messages;
      if (!Array.isArray(batch)) continue;
      for (const message of batch) {
        if (message && typeof message === 'object' && !Array.isArray(message)) messages.push(message);
      }
    }
  }
  return messages;
}


export function isValidPaystackSuccessEvent(payload) {
  return payload?.event === 'charge.success' &&
    typeof payload?.data?.reference === 'string' && payload.data.reference.trim().length > 0 &&
    Number.isSafeInteger(payload?.data?.amount) && payload.data.amount > 0 &&
    String(payload?.data?.currency || '').toUpperCase() === 'ZAR' &&
    payload?.data?.status === 'success' &&
    ((Number.isSafeInteger(payload?.data?.id) && payload.data.id > 0) ||
      (typeof payload?.data?.id === 'string' && /^[1-9][0-9]{0,19}$/.test(payload.data.id)));
}

export function getPaystackDuplicateWebhookResponse(lock) {
  const status = String(lock?.record?.status || 'PROCESSING').toUpperCase();
  if (status === 'COMPLETED') {
    return new Response('Duplicate event already completed', { status: 200 });
  }
  // A duplicate delivery while another invocation owns the lease is NOT
  // proof that processing completed. Ask Paystack to retry after the lease
  // can be reclaimed if the original Worker crashes.
  return new Response('Payment event is still processing; retry required', {
    status: 503,
    headers: { 'Retry-After': '60' }
  });
}

async function readResponseBytesLimited(response, maxBytes) {
  if (response?.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      return bytes;
    } catch {
      try { await reader.cancel(); } catch {}
      return null;
    }
  }
  try {
    const bytes = new Uint8Array(await response.arrayBuffer());
    return bytes.length <= maxBytes ? bytes : null;
  } catch {
    return null;
  }
}

export async function extractRestaurantMenuFromImage(env, media, fetchImpl = globalThis.fetch) {
  if (!env?.AI?.run) return { ok: false, reason: 'AI vision is not configured.' };
  const mimeType = String(media?.mimeType || '').toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mimeType)) {
    return { ok: false, reason: 'Please send a menu photo (JPG, PNG or WEBP). PDF menus are not supported yet.' };
  }
  try {
    const eventId = typeof media?.eventId === 'string' && media.eventId.trim()
      ? media.eventId.trim().slice(0, 256) : 'menu-image-' + crypto.randomUUID();
    const resolver = createGreenApiMediaReferenceRegistry({
      fetchImpl, maxBytes: 5 * 1024 * 1024, timeoutMs: 12000
    });
    const mediaRef = resolver.register({
      provider: 'GREEN_API', eventId, url: media?.url,
      fileName: typeof media?.fileName === 'string' ? media.fileName : ''
    });
    if (!mediaRef) return { ok: false, reason: 'The media host is not trusted.' };
    const downloaded = await resolver.resolve({
      provider: 'GREEN_API', eventId, mediaRef, expectedType: 'IMAGE'
    });
    resolver.clear();
    if (!downloaded?.ok) return {
      ok: false,
      reason: downloaded?.code === 'GREEN_API_MEDIA_SIZE_OR_READ_INVALID'
        ? 'Please send a menu photo smaller than 5 MB.'
        : 'The menu photo could not be downloaded.'
    };
    if (downloaded.mimeType !== mimeType) return { ok: false, reason: 'The menu photo file type could not be verified.' };
    const bytes = downloaded.bytes;
    let binary = '';
    for (let offset = 0; offset < bytes.length; offset += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
    }
    const image = btoa(binary);
    const result = await env.AI.run('@cf/meta/llama-3.2-11b-vision-instruct', {
      prompt: 'Read this restaurant menu image. Return ONLY menu lines in the exact format item name - R price, one item per line. Preserve prices exactly as printed. Ignore descriptions, phone numbers, addresses and promotional text. If a price is unclear or missing, omit that item. Never guess or calculate prices.',
      image,
      max_tokens: 1200,
      temperature: 0
    });
    const extracted = String(result?.response || result?.result || '').trim();
    if (!extracted) return { ok: false, reason: 'I could not read clear item prices from that photo. Please send a sharper photo or type the menu.' };
    return { ok: true, text: extracted };
  } catch (error) {
    console.error('[restaurant-menu-image] extraction failed:', error?.message || 'unknown error');
    return { ok: false, reason: 'I could not read that menu photo right now. Please try again or send the menu as text.' };
  }
}

const worker = {
  async fetch(request, env, ctx) {
    return worker.handleWebhookRequest(request, env, ctx);
  },

  // Internal handler keeps the Cloudflare fetch signature unchanged and allows
  // integration tests to inject a call-through classifier dependency.
  async handleWebhookRequest(request, env, ctx, internalDeps = {}) {
    const classifyMessage = typeof internalDeps.interpretMessage === 'function'
      ? internalDeps.interpretMessage
      : interpretWhatsAppWithCore;
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // Shared Engagement Room: browser access is exchanged from a one-time token
    // into an HttpOnly session. The room reads only explicitly shared client items.
    if (path === '/client-room' && method === 'GET') {
      const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>mrAI Shared Engagement Room</title><style>body{font:16px system-ui;margin:0;background:#f5f6f8;color:#18202a}main{max-width:760px;margin:32px auto;padding:20px}section{background:white;border:1px solid #e2e5e9;border-radius:14px;padding:18px;margin:14px 0}h1{font-size:26px}small,.muted{color:#596575}.item{border-top:1px solid #e7e9ed;padding:14px 0;white-space:pre-wrap;overflow-wrap:anywhere}.status{padding:12px;background:#eef2f7;border-radius:8px}button{padding:12px 18px;border:0;border-radius:8px;background:#172b4d;color:white;font-size:16px}</style><main><h1>Shared Engagement Room</h1><p class="muted">A private space for information the professional has explicitly shared with this engagement.</p><p id="status" class="status">Checking your secure invitation…</p><section id="room" hidden><h2 id="engagement"></h2><p id="client" class="muted"></p><div id="items"></div><p class="muted">Only explicitly shared items appear here. Private professional notes and other clients' information are excluded.</p></section></main><script>
const statusEl=document.getElementById('status');
async function loadRoom(){try{const r=await fetch('/api/v25/client-room/data',{credentials:'same-origin',cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.message||'Your access has expired or been revoked. Ask the professional for a new invitation.');document.getElementById('engagement').textContent=d.workspace.engagement.title||'Shared engagement';document.getElementById('client').textContent=d.workspace.client.displayLabel||'Client workspace';const list=document.getElementById('items');list.replaceChildren();if(!d.workspace.sharedItems.length){const p=document.createElement('p');p.textContent='Nothing has been shared here yet.';list.append(p);}for(const item of d.workspace.sharedItems){const article=document.createElement('article');article.className='item';const h=document.createElement('h3');h.textContent=item.title||'Shared item';const body=document.createElement('p');body.textContent=item.content||'';article.append(h,body);if(item.downloadAvailable&&item.shareId){const link=document.createElement('a');link.href='/api/v25/client-room/document/'+encodeURIComponent(item.shareId);link.textContent='Download document';link.setAttribute('download','');article.append(link);}list.append(article);}document.getElementById('room').hidden=false;statusEl.textContent='You are viewing the latest shared information.';}catch(e){statusEl.textContent=e.message;}}
(async()=>{const token=location.hash.slice(1);if(token){history.replaceState(null,'',location.pathname);statusEl.textContent='Opening your secure room…';try{const r=await fetch('/api/v25/client-room/exchange',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({token})});const d=await r.json();if(!r.ok||!d.ok)throw new Error(d.message||'This invitation is invalid, expired or already used.');await loadRoom();}catch(e){statusEl.textContent=e.message;}}else{await loadRoom();}setInterval(()=>{if(document.visibilityState==='visible')loadRoom();},15000);document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')loadRoom();});})();
</script></main></html>`;
      return new Response(html, { headers: {
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, max-age=0',
        'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
      }});
    }
    if (path === '/api/v25/client-room/exchange' && method === 'POST') {
      if (!env?.DB?.prepare) return Response.json({ok:false,message:'Shared room access is not configured.'},{status:503,headers:{'Cache-Control':'no-store'}});
      const parsed=await readJsonBodyLimited(request,4096);
      if(!parsed.ok||!parsed.value||typeof parsed.value.token!=='string') return Response.json({ok:false,message:'Invalid invitation.'},{status:400,headers:{'Cache-Control':'no-store'}});
      try {
        const store=createProfessionalClientRoomAccessStore({db:env.DB});
        const result=await store.exchange({token:parsed.value.token});
        if(!result.ok) return Response.json({ok:false,message:'This invitation is invalid, expired, already used or revoked.'},{status:401,headers:{'Cache-Control':'no-store'}});
        return Response.json({ok:true},{headers:{
          'Cache-Control':'no-store',
          'Set-Cookie':`mrai_client_room=${result.sessionToken}; Path=/api/v25/client-room; Max-Age=1800; HttpOnly; Secure; SameSite=Strict`
        }});
      } catch (_) { return Response.json({ok:false,message:'Shared room access is temporarily unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}}); }
    }
    const clientDocumentMatch = path.match(/^\/api\/v25\/client-room\/document\/([A-Za-z0-9_-]{1,120})$/);
    if (clientDocumentMatch && method === 'GET') {
      if (!env?.DB?.prepare || !env?.CORE_DB?.prepare ||
          !env?.MRAI_VAULT_BUCKET?.get || !env?.VAULT_DATA_ENCRYPTION_KEY) {
        return Response.json({ok:false,message:'Secure document access is not configured.'},{status:503,headers:{'Cache-Control':'no-store'}});
      }
      const cookie=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('mrai_client_room='));
      const sessionToken=cookie?.slice('mrai_client_room='.length)||'';
      try {
        const roomStore=createProfessionalClientRoomAccessStore({db:env.DB});
        const session=await roomStore.resolveSession({sessionToken});
        if(!session.ok) return Response.json({ok:false,message:'Your room access has expired or been revoked.'},{status:401,headers:{'Cache-Control':'no-store'}});
        const row=await env.CORE_DB.prepare('SELECT actor_id,task_id,status,record_json FROM core_v2_tasks WHERE actor_id=? AND task_id=? LIMIT 1')
          .bind(session.actorId,session.workTaskId).first();
        if(!row||row.status!=='PREPARED'||typeof row.record_json!=='string') return Response.json({ok:false,message:'This engagement is no longer available.'},{status:404,headers:{'Cache-Control':'no-store'}});
        let record;try{record=JSON.parse(row.record_json);}catch(_){record=null;}
        const work=record?.preparedActionRef;
        if(record?.actorId!==session.actorId||record?.taskId!==session.workTaskId||
          work?.kind!=='UNIVERSAL_PROFESSIONAL_WORK_RECORD'||work.actorId!==session.actorId) {
          return Response.json({ok:false,message:'The shared engagement could not be verified.'},{status:403,headers:{'Cache-Control':'no-store'}});
        }
        const client=(work.clientRecords||[]).find(v=>v.clientRef===session.clientRef);
        const engagement=(work.engagementRecords||[]).find(v=>v.engagementId===session.engagementId&&v.clientReference===session.clientRef);
        if(!client||client.consentStatus!=='CONSENTED'||!engagement) return Response.json({ok:false,message:'Client consent or engagement access is no longer active.'},{status:403,headers:{'Cache-Control':'no-store'}});
        const shared=(work.clientSharedItems||[]).find(v=>v.shareId===clientDocumentMatch[1]&&
          v.clientRef===session.clientRef&&v.engagementId===session.engagementId&&
          v.itemType==='DOCUMENT'&&v.visibility==='CLIENT_VISIBLE'&&v.downloadable===true&&!v.revokedAt);
        if(!shared||typeof shared.vaultOwnerId!=='string'||!/^[0-9]{7,15}$/.test(shared.vaultOwnerId)||
          typeof shared.vaultItemId!=='string') return Response.json({ok:false,message:'This document is no longer shared.'},{status:404,headers:{'Cache-Control':'no-store'}});
        const vault=createEncryptedVaultStore({db:env.DB,bucket:env.MRAI_VAULT_BUCKET,encryptionSecret:env.VAULT_DATA_ENCRYPTION_KEY});
        const stored=await vault.get(shared.vaultOwnerId,shared.vaultItemId);
        if(!stored?.item||!stored.bytes||stored.item.contentType!==shared.contentType||stored.item.size!==shared.size||stored.item.fileName!==shared.fileName) {
          return Response.json({ok:false,message:'The shared document could not be verified.'},{status:404,headers:{'Cache-Control':'no-store'}});
        }
        const fileName=String(stored.item.fileName||'shared-document').replace(/[^A-Za-z0-9._ -]/g,'_').slice(0,140)||'shared-document';
        return new Response(stored.bytes,{headers:{
          'Content-Type':stored.item.contentType,
          'Content-Length':String(stored.item.size),
          'Content-Disposition':"attachment; filename=\""+fileName+"\"",
          'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
          'Referrer-Policy':'no-referrer'
        }});
      } catch (_) {
        return Response.json({ok:false,message:'The shared document is temporarily unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}});
      }
    }

    if (path === '/api/v25/client-room/data' && method === 'GET') {
      if (!env?.DB?.prepare || !env?.CORE_DB?.prepare) return Response.json({ok:false,message:'Shared room is not configured.'},{status:503,headers:{'Cache-Control':'no-store'}});
      const cookie=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).find(v=>v.startsWith('mrai_client_room='));
      const sessionToken=cookie?.slice('mrai_client_room='.length)||'';
      try {
        const store=createProfessionalClientRoomAccessStore({db:env.DB});
        const session=await store.resolveSession({sessionToken});
        if(!session.ok) return Response.json({ok:false,message:'Your room access has expired or been revoked. Ask the professional for a new invitation.'},{status:401,headers:{'Cache-Control':'no-store'}});
        const row=await env.CORE_DB.prepare(`SELECT actor_id,task_id,status,record_json FROM core_v2_tasks WHERE actor_id=? AND task_id=? LIMIT 1`)
          .bind(session.actorId,session.workTaskId).first();
        if(!row||row.status!=='PREPARED'||typeof row.record_json!=='string') return Response.json({ok:false,message:'This engagement is no longer available.'},{status:404,headers:{'Cache-Control':'no-store'}});
        let record;try{record=JSON.parse(row.record_json);}catch(_){record=null;}
        const work=record?.preparedActionRef;
        if(record?.actorId!==session.actorId||record?.taskId!==session.workTaskId||
          work?.kind!=='UNIVERSAL_PROFESSIONAL_WORK_RECORD'||work.actorId!==session.actorId) {
          return Response.json({ok:false,message:'The shared engagement could not be verified.'},{status:403,headers:{'Cache-Control':'no-store'}});
        }
        const client=(work.clientRecords||[]).find(v=>v.clientRef===session.clientRef);
        const engagement=(work.engagementRecords||[]).find(v=>v.engagementId===session.engagementId&&v.clientReference===session.clientRef);
        if(!client||client.consentStatus!=='CONSENTED'||!engagement) return Response.json({ok:false,message:'Client consent or engagement access is no longer active.'},{status:403,headers:{'Cache-Control':'no-store'}});
        const sharedItems=(work.clientSharedItems||[]).filter(v=>v.clientRef===session.clientRef&&v.engagementId===session.engagementId&&v.visibility==='CLIENT_VISIBLE'&&!v.revokedAt)
          .sort((a,b)=>(a.recordedAt||0)-(b.recordedAt||0)).slice(-100)
          .map((item)=>({shareId:item.shareId,itemType:item.itemType,title:item.title,content:item.content,sharedAt:item.recordedAt||null,downloadAvailable:item.itemType==='DOCUMENT'&&item.downloadable===true&&Boolean(item.vaultItemId)}));
        return Response.json({ok:true,workspace:{
          client:{displayLabel:client.displayLabel},
          engagement:{title:engagement.title,status:engagement.status,dueDate:engagement.dueDate||null},
          sharedItems,privacy:{professionalPrivateRecordsIncluded:false,onlyExplicitlySharedItems:true}
        }},{headers:{'Cache-Control':'no-store'}});
      } catch (_) { return Response.json({ok:false,message:'Shared room data is temporarily unavailable.'},{status:503,headers:{'Cache-Control':'no-store'}}); }
    }

    if (path === '/vault/pin' && method === 'GET') {
      if (!env?.DB?.prepare || !env?.VAULT_DATA_ENCRYPTION_KEY) {
        return new Response('Secure Vault setup is unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
      const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>mrAI Vault PIN</title><body style="font-family:system-ui;max-width:420px;margin:48px auto;padding:20px"><h1>Secure mrAI Vault</h1><p id="purpose">Protect your private documents with a six-digit PIN.</p><form id="pin-form"><label for="pin">Six-digit PIN</label><input id="pin" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{6}" maxlength="6" required style="display:block;width:100%;box-sizing:border-box;padding:14px;margin:12px 0;font-size:22px;letter-spacing:8px"><button style="padding:12px 20px">Continue securely</button></form><p id="message" role="status"></p><script>const token=location.hash.slice(1);history.replaceState(null,'',location.pathname+location.search);const purpose=new URLSearchParams(location.search).get('purpose');document.getElementById('purpose').textContent=purpose==='UNLOCK'?'Enter your six-digit Vault PIN to unlock your documents.':'Choose a six-digit PIN for your private documents. Do not reuse your banking PIN.';document.getElementById('pin-form').addEventListener('submit',async e=>{e.preventDefault();const field=document.getElementById('pin');const pin=field.value;if(!/^[0-9]{6}$/.test(pin)){document.getElementById('message').textContent='Enter exactly six numbers.';return;}field.value='';document.getElementById('message').textContent='Checking securely…';try{const response=await fetch('/api/v25/vault/pin/challenge',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,pin})});const result=await response.json();document.getElementById('message').textContent=response.ok&&result.ok?'Vault unlocked for five minutes. Return to WhatsApp and send your document again.':(result.message||'That PIN or link could not be accepted. Return to WhatsApp and request a fresh link.');if(response.ok&&result.ok)document.getElementById('pin-form').remove();}catch{document.getElementById('message').textContent='Connection problem. Return to WhatsApp and request a fresh link.';}});</script></body></html>`;
      return new Response(html, { headers: {
        'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store, max-age=0',
        'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
      }});
    }
    if (path === '/api/v25/vault/pin/challenge' && method === 'POST') {
      if (!env?.DB?.prepare || !env?.VAULT_DATA_ENCRYPTION_KEY) {
        return Response.json({ ok: false, message: 'Secure Vault setup is unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
      const parsed = await readJsonBodyLimited(request, 4096);
      if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
        return Response.json({ ok: false, message: 'Invalid request.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
      }
      try {
        const guard = createVaultPinGuard({ db: env.DB, encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY });
        const result = await guard.completeChallenge(parsed.value.token, parsed.value.pin);
        if (!result.ok) {
          const message = result.code === 'PIN_TEMPORARILY_LOCKED'
            ? 'Too many incorrect attempts. Wait before requesting another link.'
            : 'That link or PIN could not be accepted. Return to WhatsApp and request a fresh link.';
          return Response.json({ ok: false, message }, { status: 400, headers: { 'Cache-Control': 'no-store' } });
        }
        return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
      } catch (error) {
        console.error('[vault-pin] challenge failed:', String(error?.message || 'UNKNOWN').slice(0, 100));
        return Response.json({ ok: false, message: 'Secure Vault setup could not be completed. Please try again.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    // Short-lived, opaque bearer URL for Core-generated application-pack PDFs.
    const applicationPackDownloadMatch = path.match(/^\/employment\/application-pack-download\/([a-f0-9]{64})$/);
    if (applicationPackDownloadMatch && method === 'GET') {
      const token = applicationPackDownloadMatch[1];
      let record = null;
      try {
        const raw = await env?.USERS_KV?.get?.('core-application-pack-download:' + token);
        record = raw ? JSON.parse(raw) : null;
      } catch {}
      if (!record || !/^employment\/application-packs\/[A-Za-z0-9._/-]{1,220}$/.test(record.objectKey || '') ||
          String(record.objectKey).split('/').some(segment => !segment || segment === '.' || segment === '..') ||
          !/^[A-Za-z0-9._-]{1,120}\.pdf$/i.test(record.fileName || '') ||
          record.contentType !== 'application/pdf' || !/^[a-f0-9]{64}$/.test(record.sha256 || '') ||
          !Number.isSafeInteger(record.sizeBytes) || record.sizeBytes <= 0 ||
          !Number.isSafeInteger(record.expiresAt) || record.expiresAt <= Date.now()) {
        return new Response('This application document link has expired.', {
          status:404,headers:{'Cache-Control':'no-store'}
        });
      }
      try {
        const encoded = await (env?.RESUMES_KV || env?.USERS_KV)?.get?.(record.objectKey);
        if (typeof encoded !== 'string' || !encoded) {
          return new Response('Application document unavailable.', {
            status:404,headers:{'Cache-Control':'no-store'}
          });
        }
        const raw = atob(encoded);
        const bytes = new Uint8Array(raw.length);
        for (let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
        if (bytes.length !== record.sizeBytes) {
          return new Response('Application document integrity check failed.', {status:409,headers:{'Cache-Control':'no-store'}});
        }
        const digest = await crypto.subtle.digest('SHA-256',bytes);
        const actualSha256 = [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
        if (actualSha256 !== record.sha256) {
          return new Response('Application document integrity check failed.', {status:409,headers:{'Cache-Control':'no-store'}});
        }
        return new Response(bytes,{headers:{
          'Content-Type':'application/pdf',
          'Content-Disposition':'attachment; filename="' + record.fileName + '"',
          'Cache-Control':'private, no-store, max-age=0',
          'X-Content-Type-Options':'nosniff'
        }});
      } catch {
        return new Response('Application document unavailable.', {
          status:500,headers:{'Cache-Control':'no-store'}
        });
      }
    }

    // Short-lived bearer URL for a generated candidate CV; PDF bytes remain in private KV.
    const cvDownloadMatch = path.match(/^\/employment\/cv-download(?:-(docx))?\/([a-f0-9]{64})$/);
    if (cvDownloadMatch && method === 'GET') {
      const resumeStore = getCvStorage(env);
      const isDocx = cvDownloadMatch[1] === 'docx';
      const encoded = await resumeStore?.get?.(`${isDocx ? 'generated-cv-docx' : 'generated-cv'}/${cvDownloadMatch[2]}`);
      if (!encoded) return new Response('This CV link has expired.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      try {
        const raw = atob(encoded);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return new Response(bytes, { headers: {
          'Content-Type': isDocx ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' : 'application/pdf',
          'Content-Disposition': `attachment; filename="mrAI-CV.${isDocx ? 'docx' : 'pdf'}"`,
          'Cache-Control': 'private, no-store, max-age=0',
          'X-Content-Type-Options': 'nosniff'
        }});
      } catch {
        return new Response('CV document unavailable.', { status: 500, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    // Public, immutable mrAI logo asset used by Green-API's sendFileByUrl.
    if (path === '/assets/mrai-logo.jpg' && method === 'GET' && env?.ASSETS?.fetch) {
      const assetRequest = new Request(new URL('/mrai-logo.jpg', request.url), request);
      const asset = await env.ASSETS.fetch(assetRequest);
      if (!asset.ok) return new Response('Not Found', { status: 404 });
      const headers = new Headers(asset.headers);
      headers.set('Content-Type', 'image/jpeg');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('X-Content-Type-Options', 'nosniff');
      return new Response(asset.body, { status: 200, headers });
    }

    // Google OAuth callback: state is single-use, short-lived and tied to the
    // WhatsApp identity that initiated the connection.
    if ((path === '/api/v26/execution/operations/review' || path === '/api/v26/execution/operations/review/resolve') && ['GET','POST'].includes(method)) {
      const supplied = request.headers.get('x-mrai-execution-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.EXECUTION_OPERATIONS_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      if (!env?.DB?.prepare || (method === 'POST' && typeof env.DB.batch !== 'function')) {
        return new Response(JSON.stringify({ error: 'Execution review ledger unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      const rate = await consumeApiRateLimit(env.DB, request, 'execution-operations-review', { limit: method === 'GET' ? 6 : 10, windowMs: 60000, identity: supplied });
      if (!rate.allowed) return new Response(JSON.stringify({ error: 'Rate limit exceeded', retryAfterSeconds: rate.retryAfterSeconds || 60 }), { status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      if (method === 'GET') {
        const executionRuntime = createUniversalExecutionRuntime(env);
        if (!executionRuntime.service) {
          return new Response(JSON.stringify({ error: 'Core execution store unavailable' }), {
            status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        }
        const queue = await executionRuntime.service.listOperationalReviewQueue();
        return new Response(JSON.stringify({
          universal: queue.universal, legacy: queue.legacy,
          note: 'Encrypted payloads are never exposed. No item in this queue is automatically replayed.'
        }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      const parsed = await readJsonBodyLimited(request, 8 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), { status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      const body = parsed.value || {};
      const system = String(body.system || '').trim().toUpperCase();
      const executionId = String(body.executionId || '').trim();
      const resolution = String(body.resolution || '').trim().toUpperCase();
      const reviewer = String(env?.EXECUTION_OPERATIONS_REVIEWER_ID || '').trim();
      const evidenceReference = String(body.evidenceReference || '').trim();
      if (!reviewer) {
        return new Response(JSON.stringify({ error: 'Execution reviewer identity is not configured.' }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      if (!['UNIVERSAL','LEGACY'].includes(system) || !/^[A-Za-z0-9._:-]{8,160}$/.test(executionId) ||
          !['COMPLETED','REJECTED'].includes(resolution) || reviewer.length > 120 ||
          !evidenceReference || evidenceReference.length > 500 || /[\\|\r\n<>]/.test(evidenceReference)) {
        return new Response(JSON.stringify({ error: 'Valid system, executionId, resolution, reviewer and evidenceReference are required.' }), { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      if (system === 'LEGACY') {
        const executionRuntime = createUniversalExecutionRuntime(env);
        if (!executionRuntime.service) {
          return new Response(JSON.stringify({ error: 'Core execution store unavailable' }), {
            status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        }
        const reconciled = await executionRuntime.service.reconcileLegacyExecution({
          executionId, resolution, reviewer, evidenceReference
        });
        if (!reconciled.success) {
          return new Response(JSON.stringify({ error: reconciled.status }), {
            status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        }
        return new Response(JSON.stringify({
          status: 'resolved', system, executionId, resolution: reconciled.targetState,
          reconciliationId: reconciled.reconciliationId, reviewer, evidenceRecorded: true,
          warning: 'This records an operator decision only. It never replays or resubmits the external action.'
        }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      const executionRuntime = createUniversalExecutionRuntime(env);
      if (!executionRuntime.service) {
        return new Response(JSON.stringify({ error: 'Core execution store unavailable' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const reconciled = await executionRuntime.service.reconcileUniversalExecution({
        executionId, resolution, reviewer, evidenceReference
      });
      if (!reconciled.success) {
        return new Response(JSON.stringify({ error: reconciled.status }), {
          status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      return new Response(JSON.stringify({
        status: 'resolved', system, executionId, resolution: reconciled.targetState,
        reconciliationId: reconciled.reconciliationId, reviewer, evidenceRecorded: true,
        warning: 'This records an operator decision only. It never replays or resubmits the external action.'
      }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    if (path === '/api/v26/google/callback' && method === 'GET') {
      const oauthError = url.searchParams.get('error');
      const state = url.searchParams.get('state');
      const callbackFingerprint = typeof state === 'string' && state
        ? await crypto.subtle.digest('SHA-256', new TextEncoder().encode(state)).then(bytes =>
            Array.from(new Uint8Array(bytes).slice(0, 8), b => b.toString(16).padStart(2, '0')).join(''))
        : 'missing';
      console.log('[google-oauth] callback-arrived', JSON.stringify({
        fingerprint: callbackFingerprint, statePresent: !!state,
        stateLength: typeof state === 'string' ? state.length : 0,
        codePresent: !!url.searchParams.get('code'),
        oauthError: oauthError ? String(oauthError).slice(0, 80) : null,
        host: url.host, path, method, colo: request.cf?.colo || null,
        timestamp: Math.floor(Date.now() / 1000),
        dbBindingPresent: !!env?.DB?.prepare,
        clientIdPresent: !!env?.GOOGLE_CLIENT_ID,
        clientSecretPresent: !!env?.GOOGLE_CLIENT_SECRET,
        redirectUriPresent: !!env?.GOOGLE_OAUTH_REDIRECT_URI
      }));
      if (oauthError) {
        return new Response('Google account connection was cancelled. You can close this page and try again in WhatsApp.', {
          status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      }
      try {
        const runtime = createUniversalExecutionRuntime(env);
        if (!runtime.googleOAuth) throw new Error('GOOGLE_OAUTH_NOT_CONFIGURED');
        const linked = await runtime.googleOAuth.completeAuthorization({
          code: url.searchParams.get('code'),
          state
        });
        if (linked.returnTo === 'GREEN_API' || linked.returnTo === 'META_WEBHOOK') {
          const transport = new WhatsAppTransportAdapter(linked.returnTo, env);
          await transport.sendMessage(linked.userId, {
            text: `✅ Google account connected: *${linked.email}*\n\nGmail, Calendar, Drive and Docs are now linked. I will still show you each action and ask your approval before sending, booking, editing or sharing anything.`
          });
        }
        return new Response('Google account connected successfully. You can return to WhatsApp.', {
          headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      } catch (error) {
        const diagnostic = /^[A-Z0-9_:-]{1,100}$/.test(String(error?.message || '')) ? String(error.message) : 'GOOGLE_OAUTH_CALLBACK_FAILED';
        console.error('[google-oauth] callback failed:', diagnostic);
        return new Response(`Google could not be connected (${diagnostic}). Return to WhatsApp and try again. No action has been performed.`, {
          status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
        });
      }
    }

    if (path === '/' || path === '/health') {
      return new Response(JSON.stringify({ status: 'ok', service: 'myAI v25 Network Node' }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    // Phase 1 is candidate-first. Employer-side recruitment access, candidate
    // browsing, placement contracts and employer applicant management are deferred.
    // Keep vacancy/ATS provider connectivity separate: it may support a candidate-
    // approved application, but it does not grant an employer access to the database.
    if (path === '/api/v25/employer/contracts' ||
        path.startsWith('/api/v25/employer/recruitment/')) {
      return new Response(JSON.stringify({
        success: false,
        status: 'PHASE_ONE_CANDIDATE_SERVICE_ONLY',
        message: 'Employer recruitment services are not available in Phase 1.'
      }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/admin/employment/source-health' && method === 'GET') {
      const result = await getEmploymentSourceHealth({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/register' && method === 'POST') {
      const result = await submitEmployerRegistration({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/vacancy-source/link' && method === 'POST') {
      const result = await linkEmployerVacancySource({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/registrations/review' && method === 'POST') {
      const result = await reviewEmployerRegistration({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/registrations/pending' && method === 'GET') {
      const result = await listPendingEmployerRegistrations({
        request, env, limit: url.searchParams.get('limit')
      });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/integrations/pending' && method === 'GET') {
      const result = await listPendingEmployerIntegrations({
        request, env, limit: url.searchParams.get('limit')
      });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    // Employer integration verification is an operator-reviewed, auditable gate.
    if (path === '/api/v25/employer/integrations/verification' && method === 'POST') {
      const result = await reviewLeverEmployerVerification({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    // Protected employer credential provisioning; stored only as authenticated ciphertext.
    if (path === '/api/v25/employer/lever/credential' && method === 'POST') {
      const result = await provisionLeverEmployerCredential({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/recruitment/access' && method === 'POST') {
      const result = await issueEmployerRecruitmentToken({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/recruitment/access/revoke' && method === 'POST') {
      const result = await revokeEmployerRecruitmentToken({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/recruitment/applicants' && method === 'GET') {
      const result = await listEmployerApplicants({ request, env, limit: url.searchParams.get('limit') });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/employer/recruitment/application/status' && method === 'POST') {
      const result = await updateEmployerApplicationStatus({ request, env });
      return new Response(JSON.stringify(result.body), {
        status: result.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    // Employer legal evidence is private. Never expose records by enumerable ID.
    if (path === '/api/v25/employer/contracts' && method === 'GET') {
      if (!await constantTimeSecretMatch(env?.EMPLOYER_CONTRACTS_TOKEN, (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''))) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401, headers: { 'Cache-Control': 'no-store' } });
      }
      try {
        const employerId = url.searchParams.get('employerId');
        if (!employerId) return new Response(JSON.stringify({ error: 'employerId is required' }), { status: 400 });
        const contractId = url.searchParams.get('contractId');
        const contractEngine = new RecruitmentContractEngine(env?.DB, env?.SESSIONS_KV);

        if (contractId) {
          const bundle = await contractEngine.getContractEvidenceBundle(contractId, employerId);
          return new Response(JSON.stringify(bundle), {
            headers: { 'Content-Type': 'application/json' }
          });
        }

        const contracts = await contractEngine.getEmployerContracts(employerId);
        return new Response(JSON.stringify({ success: true, employerId, count: contracts.length, contracts }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: 'Internal server error' }), { status: 500 });
      }
    }

    // Legacy MCP marketplace tools are retired. Marketplace operations are
    // Core-owned only; this endpoint cannot publish offers, negotiate or checkout.
    if ((path === '/api/v25/mcp/rpc' || path === '/api/v25/mcp/tools') && method === 'POST') {
      return new Response(JSON.stringify({
        error: 'LEGACY_MARKETPLACE_ENDPOINT_RETIRED',
        message: 'Marketplace operations are available through the Core-owned workflow only.'
      }), {
        status: 410,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    // Route: External Agent Interoperability Protocol (Google A2A / Meta / Open Protocols)
    if (path === '/api/v25/a2a/interop' && method === 'POST') {
      const suppliedToken = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!await constantTimeSecretMatch(env?.A2A_API_TOKEN, suppliedToken)) return new Response('Unauthorized', { status: 401 });
      const rate = await consumeApiRateLimit(env?.DB, request, 'a2a-interop', {
        limit: 60, windowMs: 60 * 1000, identity: suppliedToken
      });
      if (!rate.allowed) return new Response(JSON.stringify({ error: 'RATE_LIMITED', retryAfterSeconds: rate.retryAfterSeconds || 60 }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      try {
        const parsed = await readJsonBodyLimited(request, 256 * 1024);
        if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), {
          status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400,
          headers: { 'Content-Type': 'application/json' }
        });
        const body = parsed.value;
        const discovery = new NetworkDiscovery();
        const matching = new AgentMatchingEngine(discovery);
        const interop = new ExternalAgentInteropAdapter(matching);

        const response = await interop.handleExternalAgentQuery(body);
        return new Response(JSON.stringify(response), {
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), { status: 500 });
      }
    }

    if (path === '/api/v25/executions/provider-confirmation' && method === 'POST') {
      if (!env?.PROVIDER_CALLBACK_SECRET) {
        return new Response(JSON.stringify({ success: false, status: 'CALLBACK_NOT_CONFIGURED' }), {
          status: 503, headers: { 'Content-Type': 'application/json' }
        });
      }
      try {
        const parsed = await readJsonBodyLimited(request, 64 * 1024);
        if (!parsed.ok) return new Response(JSON.stringify({ success: false, status: parsed.code }), {
          status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400,
          headers: { 'Content-Type': 'application/json' }
        });
        const body = parsed.value;
        const executionRuntime = createUniversalExecutionRuntime(env);
        if (!executionRuntime.service) {
          return new Response(JSON.stringify({ success: false, status: 'CORE_EXECUTION_STORE_NOT_CONFIGURED' }), {
            status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        }
        const result = await executionRuntime.service.confirmLegacyProviderEvidence(body, env.PROVIDER_CALLBACK_SECRET);
        const status = result.success ? 200
          : result.status === 'INVALID_CALLBACK_SIGNATURE' ? 401
            : result.status === 'CALLBACK_SECRET_NOT_CONFIGURED' || result.status === 'LEGACY_COMPATIBILITY_STORE_UNAVAILABLE' ? 503
              : 409;
        return new Response(JSON.stringify(result), {
          status, headers: { 'Content-Type': 'application/json' }
        });
      } catch (_) {
        return new Response(JSON.stringify({ success: false, status: 'INVALID_CALLBACK' }), {
          status: 400, headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    if (path === '/api/v25/sentinel/health' && method === 'POST') {
      if (!await constantTimeSecretMatch(env?.SENTINEL_ADMIN_TOKEN, (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''))) return new Response('Unauthorized', { status: 401 });
      const sentinel = new SentinelSelfHealingMonitor(env?.DB, env?.SESSIONS_KV, env?.CATALOG_CACHE_KV);
      const report = await sentinel.runHealthCheckAndSelfHeal();
      return new Response(JSON.stringify(report), {
        headers: { 'Content-Type': 'application/json' }
      });
    }

    if (path === '/api/v25/webhook/whatsapp' && method === 'GET') {
      const mode = url.searchParams.get('hub.mode');
      const token = url.searchParams.get('hub.verify_token');
      const challenge = url.searchParams.get('hub.challenge');

      const verifyToken = env?.VERIFY_TOKEN;

      if (verifyToken && verifyToken.length >= 24 && mode === 'subscribe' && token === verifyToken) {
        return new Response(challenge, { status: 200 });
      }
      return new Response('Forbidden', { status: 403 });
    }

    // Green-API live diagnostics: shows whether outbound secrets are configured
    // and whether the last webhook events reached this worker. Never leaks tokens.
    if (path === '/api/v25/webhook/greenapi/diag' && method === 'GET') {
      const missing = ['GREEN_API_INSTANCE_ID', 'GREEN_API_TOKEN', 'GREEN_API_URL']
        .filter((key) => !env?.[key]);
      return new Response(JSON.stringify({
        status: missing.length ? 'MISCONFIGURED' : 'OK',
        missingSecrets: missing,
        outboundReady: missing.length === 0,
        hint: missing.length
          ? 'Add the missing Green-API secrets as Worker secrets/variables, then redeploy.'
          : 'Outbound secrets are set. If replies still do not arrive, check that the Green-API instance is authorized and its webhook URL points at this endpoint.'
      }), { headers: { 'Content-Type': 'application/json' } });
    }

    // Green-API one-click webhook self-registration. Visiting this URL points the
    // Green-API instance at this worker (the settings step Lovable performed),
    // so incoming WhatsApp messages are delivered here without console clicks.
    if (path === '/api/v25/webhook/greenapi/setup' && method === 'POST') {
      if (!await constantTimeSecretMatch(env?.SENTINEL_ADMIN_TOKEN, (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''))) return new Response('Unauthorized', { status: 401 });
      if (!env?.GREEN_API_WEBHOOK_TOKEN || env.GREEN_API_WEBHOOK_TOKEN.length < 24) return new Response(JSON.stringify({ success: false, error: 'GREEN_API_WEBHOOK_TOKEN must be configured (minimum 24 characters).' }), { status: 503 });
      const instanceId = env?.GREEN_API_INSTANCE_ID;
      const token = env?.GREEN_API_TOKEN;
      const apiUrl = env?.GREEN_API_URL;

      if (!instanceId || !token || !apiUrl) {
        return new Response(JSON.stringify({
          success: false,
          error: 'Green-API is not configured. Add GREEN_API_INSTANCE_ID, GREEN_API_TOKEN, and GREEN_API_URL as Worker secrets/variables first.'
        }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      }

      const baseUrl = String(apiUrl).replace(/\/+$/, '');
      const callbackUrl = `${url.origin}/api/v25/webhook/greenapi`;
      const settings = {
        webhookUrl: callbackUrl,
        webhookUrlToken: `Bearer ${env.GREEN_API_WEBHOOK_TOKEN}`,
        delaySendMessagesMilliseconds: 500,
        markIncomingMessagesReaded: 'no',
        incomingWebhook: 'yes',
        outgoingWebhook: 'yes',
        outgoingMessageWebhook: 'yes',
        outgoingAPIMessageWebhook: 'yes',
        stateWebhook: 'yes',
        deviceInfoWebhook: 'no',
        incomingCallWebhook: 'no'
      };

      try {
        const setResponse = await fetch(`${baseUrl}/waInstance${encodeURIComponent(instanceId)}/setSettings/${encodeURIComponent(token)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(settings)
        });
        if (!setResponse.ok) {
          return new Response(JSON.stringify({
            success: false,
            error: `Green-API rejected the settings update (HTTP ${setResponse.status}). Check the instance state and token.`,
            callbackUrl
          }), { status: 502, headers: { 'Content-Type': 'application/json' } });
        }

        const stateResponse = await fetch(`${baseUrl}/waInstance${encodeURIComponent(instanceId)}/getStateInstance/${encodeURIComponent(token)}`);
        const state = await stateResponse.json().catch(() => ({}));

        return new Response(JSON.stringify({
          success: true,
          webhookConfigured: callbackUrl,
          instanceState: state?.state || 'unknown',
          nextStep: state?.state === 'authorized'
            ? 'Done. Send a WhatsApp message to the instance number to test.'
            : 'Webhook is set. Open your Green-API console and scan the WhatsApp QR code to authorize the instance.'
        }), { headers: { 'Content-Type': 'application/json' } });
      } catch (err) {
        return new Response(JSON.stringify({ success: false, error: err.message, callbackUrl }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' }
        });
      }
    }

    // Green-API and Meta both post to the WhatsApp webhook. Green-API webhook
    // events are detected by typeWebhook; unrelated status notifications are ignored.
    if ((path === '/api/v25/webhook/whatsapp' || path === '/api/v25/webhook/greenapi') && method === 'POST') {
      try {
        const rawWebhook = await readTextBodyLimited(request, 1024 * 1024);
        if (!rawWebhook.ok) return new Response(rawWebhook.code, { status: rawWebhook.code === 'BODY_TOO_LARGE' ? 413 : 400 });
        const rawWebhookBody = rawWebhook.value;
        let providerType;
        if (path === '/api/v25/webhook/whatsapp') {
          if (!await verifyMetaWebhookSignature(rawWebhookBody, request.headers.get('x-hub-signature-256'), env?.META_APP_SECRET)) return new Response('Invalid webhook signature', { status: 401 });
          providerType = 'META_WEBHOOK';
        } else {
          if (!await verifyGreenApiWebhookAuthorization(env?.GREEN_API_WEBHOOK_TOKEN, request.headers.get('authorization'))) return new Response('Invalid webhook token', { status: 401 });
          providerType = 'GREEN_API';
        }
        const body = JSON.parse(rawWebhookBody);
        const greenMessage = providerType === 'GREEN_API' ? parseGreenApiIncoming(body) : null;
        if (providerType === 'GREEN_API' && !greenMessage) {
          return new Response(JSON.stringify({ success: true, ignored: true }), { headers: { 'Content-Type': 'application/json' } });
        }
        const metaMessages = providerType === 'META_WEBHOOK' ? extractMetaWhatsAppMessages(body) : [];
        const inboundItems = providerType === 'GREEN_API'
          ? [{ greenMessage, metaMessage: null }]
          : metaMessages.map(metaMessage => ({ greenMessage: null, metaMessage }));
        if (!inboundItems.length) {
          return new Response(JSON.stringify({ success: true, ignored: true }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (inboundItems.length > 50) {
          return new Response(JSON.stringify({ success: false, error: 'WEBHOOK_BATCH_TOO_LARGE' }), { status: 413, headers: { 'Content-Type': 'application/json' } });
        }

        // Process each provider message independently and sequentially. This preserves
        // per-message deduplication and sender-session ordering within Meta batches.
        let processed = 0;
        let duplicates = 0;
        let rejected = 0;
        let inboundItemIndex = 0;
        for (const inboundItem of inboundItems) {
          const currentInboundItemIndex = inboundItemIndex++;
          const greenMessage = inboundItem.greenMessage;
          const metaMessage = inboundItem.metaMessage;
          let inboundEventClaim = null;
          let inboundPhase = 'SAFE_PREPARATION';
          let inboundProvider = providerType;
          const inboundStartedAt = Date.now();
          let inboundMessageIdForOutcome = null;
          const inboundResponse = async (...args) => {
            if (inboundEventClaim?.token && inboundProvider && inboundMessageIdForOutcome) {
              const completed = await completeWhatsAppInboundEvent(
                env?.DB, inboundProvider, inboundMessageIdForOutcome, inboundEventClaim.token
              );
              if (!completed) {
                console.error('[whatsapp-inbound] completion claim lost; refusing successful acknowledgement');
                return new Response(JSON.stringify({
                  success: false, retry: true, error: 'INBOUND_EVENT_COMPLETION_NOT_CONFIRMED'
                }), {
                  status: 503,
                  headers: { 'Content-Type': 'application/json', 'Retry-After': '30' }
                });
              }
            }
            return new Response(...args);
          };

          const trackInboundTransport = (adapter) => {
            if (!inboundEventClaim?.token || !inboundMessageId) return adapter;
            const tracked = createInboundActionTrackedTransport(adapter, env?.DB, providerType, inboundMessageId);
            return new Proxy(tracked, {
              get(target, property) {
                if (property === 'sendMessage') return async (...args) => {
                  if (senderLock) {
                    if (senderLock.lost) throw new Error('SENDER_LOCK_LOST');
                    // The local heartbeat flag can lag behind lease expiry. Renew
                    // atomically immediately before every provider send so an expired
                    // or superseded owner cannot emit a stale reply.
                    const renewed = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/renew', {
                      method: 'POST', headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ token: senderLock.token })
                    });
                    if (!renewed.ok) {
                      senderLock.lost = true;
                      throw new Error('SENDER_LOCK_LOST');
                    }
                    const grant = await renewed.json();
                    if (grant?.fence !== senderLock.fence) {
                      senderLock.lost = true;
                      throw new Error('SENDER_LOCK_LOST');
                    }
                  }
                  inboundPhase = 'SIDE_EFFECT';
                  await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT');
                  return target.sendMessage(...args);
                };
                const value = Reflect.get(target, property, target);
                return typeof value === 'function' ? value.bind(target) : value;
              }
            });
          };
          let sender;
          let messageText;
          let buttonPayload;
          let locationObj;
          let inboundMedia = null;
          let inboundMessageId = null;
          if (greenMessage) {
            ({ sender, messageText, buttonPayload, locationObj } = greenMessage);
            inboundMessageId = greenMessage.messageId || null;
          } else {
            inboundMessageId = typeof metaMessage?.id === 'string' ? metaMessage.id : null;
            sender = metaMessage?.from;
            messageText = metaMessage?.text?.body || '';
            buttonPayload = metaMessage?.interactive?.button_reply?.id || metaMessage?.interactive?.list_reply?.id || null;
            locationObj = metaMessage?.location || null;
            const metaMediaType = metaMessage?.type;
            const metaMedia = metaMediaType === 'document' ? metaMessage?.document : metaMediaType === 'image' ? metaMessage?.image : null;
            if (metaMedia && typeof metaMedia.id === 'string') inboundMedia = { kind: metaMediaType, mediaId: metaMedia.id, mimeType: String(metaMedia.mime_type || '').toLowerCase(), fileName: String(metaMedia.filename || ({ 'image/png':'image.png', 'image/jpeg':'image.jpg', 'application/pdf':'document.pdf', 'application/msword':'document.doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'document.docx' }[String(metaMedia.mime_type || '').toLowerCase()] || 'document')).slice(0,160) };
          }
          // Validate the same provider-ID contract used by durable deduplication.
          // Meta messages also require a sender identity before any session handling.
          const rawProviderMessageId = inboundMessageId;
          const normalizedProviderMessageId = typeof rawProviderMessageId === 'string'
            ? rawProviderMessageId.trim() : '';
          const invalidProviderMessageId = !normalizedProviderMessageId || normalizedProviderMessageId.length > 256;
          const missingSender = typeof sender !== 'string' || !sender.trim();
          const invalidSender = !missingSender && sender.length > 128;
          if (!invalidProviderMessageId) inboundMessageId = normalizedProviderMessageId;
          if (invalidProviderMessageId || missingSender || invalidSender) {
            const reason = missingSender
              ? 'MISSING_SENDER_ID'
              : invalidSender
                ? 'INVALID_SENDER_ID'
                : (rawProviderMessageId == null || rawProviderMessageId === ''
                  ? 'MISSING_PROVIDER_MESSAGE_ID' : 'INVALID_PROVIDER_MESSAGE_ID');
            try {
              const quarantined = await quarantineWhatsAppInboundEvent(env?.DB, {
                provider: providerType,
                rawBody: rawWebhookBody,
                itemIndex: currentInboundItemIndex,
                reason,
                eventType: providerType === 'GREEN_API' ? 'incomingMessageReceived' : 'META_MESSAGE'
              });
              console.warn('[whatsapp-inbound-quarantine] malformed inbound event recorded', {
                provider: providerType,
                fingerprint: quarantined.fingerprint,
                reason,
                duplicate: !quarantined.inserted
              });
              rejected++;
              continue;
            } catch (quarantineError) {
              console.error('[whatsapp-inbound-quarantine] durable quarantine unavailable:', quarantineError?.message || 'unknown');
              return new Response(JSON.stringify({
                success: false, retry: true, error: 'INBOUND_QUARANTINE_UNAVAILABLE'
              }), {
                status: 503,
                headers: { 'Retry-After': '60', 'Content-Type': 'application/json' }
              });
            }
          }
          // Serialize all inbound messages for this WhatsApp sender across Worker isolates.
          // Event-ID deduplication remains a separate protection inside the critical section.
          let senderLock = null;
          if (sender) {
            const lockNamespace = env?.USER_PASSPORT_DO;
            if (!lockNamespace) {
              return new Response(JSON.stringify({ success: false, retry: true, error: 'SENDER_LOCK_UNAVAILABLE' }), {
                status: 503, headers: { 'Retry-After': '5', 'Content-Type': 'application/json' }
              });
            }
            const lockId = lockNamespace.idFromName('whatsapp:' + String(sender).replace(/[^0-9]/g, ''));
            const lockStub = lockNamespace.get(lockId);
            const suppliedLockToken = request.headers.get('x-mrai-sender-lock-token');
            const suppliedFence = Number(request.headers.get('x-mrai-sender-lock-fence'));
            let lockToken = suppliedLockToken || crypto.randomUUID();
            let lockGrant = null;
            if (suppliedLockToken) {
              const verified = await lockStub.fetch('https://user-passport-do/inbound-lock/verify', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: suppliedLockToken })
              });
              try { lockGrant = await verified.json(); } catch (_) { lockGrant = null; }
              if (!verified.ok || !Number.isSafeInteger(suppliedFence) || lockGrant?.fence !== suppliedFence) {
                return new Response(JSON.stringify({ success: false, retry: true, error: 'SENDER_LOCK_OWNERSHIP_INVALID' }), {
                  status: 503, headers: { 'Retry-After': '5', 'Content-Type': 'application/json' }
                });
              }
              senderLock = { stub: lockStub, token: suppliedLockToken, fence: suppliedFence, phoneNumber: String(sender).replace(/[^0-9]/g, ''), lost: false, externallyOwned: true };
            } else {
              const lockResponse = await lockStub.fetch('https://user-passport-do/inbound-lock/acquire', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: lockToken })
              });
              if (!lockResponse.ok) {
                return new Response(JSON.stringify({ success: false, retry: true, error: 'SENDER_SESSION_BUSY' }), {
                  status: 503, headers: { 'Retry-After': '2', 'Content-Type': 'application/json' }
                });
              }
              try { lockGrant = await lockResponse.json(); } catch (_) { lockGrant = null; }
              if (!Number.isSafeInteger(lockGrant?.fence) || lockGrant.fence < 1) {
                return new Response(JSON.stringify({ success: false, retry: true, error: 'SENDER_LOCK_INVALID_GRANT' }), {
                  status: 503, headers: { 'Retry-After': '5', 'Content-Type': 'application/json' }
                });
              }
              senderLock = { stub: lockStub, token: lockToken, fence: lockGrant.fence, phoneNumber: String(sender).replace(/[^0-9]/g, ''), lost: false, externallyOwned: false };
            }
            // A live request renews every 30 seconds. A crashed isolate stops
            // renewing and the 90-second lease can be recovered by the next delivery.
            senderLock.heartbeat = setInterval(async () => {
              try {
                const renewed = await lockStub.fetch('https://user-passport-do/inbound-lock/renew', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ token: senderLock.token })
                });
                if (!renewed.ok) {
                  senderLock.lost = true;
                  console.error('[whatsapp-inbound-lock] lease renewal rejected:', renewed.status);
                  return;
                }
                const grant = await renewed.json();
                if (grant?.fence !== senderLock.fence) senderLock.lost = true;
              } catch (renewError) {
                senderLock.lost = true;
                console.error('[whatsapp-inbound-lock] lease renewal failed:', renewError?.message || 'unknown');
              }
            }, 30 * 1000);
          }
          // Read employment ownership only while holding the sender's current
          // Durable Object lock. Failure is fail-closed: legacy employment state
          // must never be read or written when ownership cannot be established.
          let employmentOwnerState = { owner: 'UNAVAILABLE' };
          if (senderLock) {
            try {
              const ownerResponse = await senderLock.stub.fetch('https://user-passport-do/employment-owner/status', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ lockToken: senderLock.token, lockFence: senderLock.fence })
              });
              const ownerResult = ownerResponse.ok ? await ownerResponse.json() : null;
              if (ownerResult?.ok === true && ['LEGACY', 'TRANSFER_PENDING', 'CORE'].includes(ownerResult.owner) &&
                  Number.isSafeInteger(ownerResult.version) && ownerResult.version >= 0) {
                employmentOwnerState = ownerResult;
              } else {
                console.error('[employment-owner] ownership status unavailable or invalid; employment access blocked');
              }
            } catch (ownerError) {
              console.error('[employment-owner] ownership status failed; employment access blocked:', ownerError?.message || 'unknown');
            }
          }
          let messageResult;
          try { messageResult = await (async () => {
            try {
        // Claim the provider's stable message ID before transcription, state changes,
        // or outbound sends. This is one atomic D1 insert, not a sender/session lock.
        if (sender && inboundMessageId) {
          inboundProvider = providerType;
          inboundMessageIdForOutcome = inboundMessageId;
          inboundEventClaim = await claimWhatsAppInboundEvent(env?.DB, providerType, inboundMessageId, {
            sender, messageText, buttonPayload, location: locationObj,
            replayableText: !buttonPayload && !locationObj && !greenMessage?.media && !inboundMedia && !greenMessage?.audio && !greenMessage?.unsupportedMedia && (!metaMessage || metaMessage.type === 'text'),
            // Meta always requires a valid signed webhook. Green-API is only
            // identity-proofing eligible when its configured bearer secret is present.
            identityProofVerified: providerType === 'META_WEBHOOK' ||
              (providerType === 'GREEN_API' && typeof env?.GREEN_API_WEBHOOK_TOKEN === 'string' &&
                env.GREEN_API_WEBHOOK_TOKEN.length >= 24)
          }, request.headers.get('x-mrai-inbound-replay-token'), env?.EXECUTION_DATA_ENCRYPTION_KEY);
          if (!inboundEventClaim.claimed) {
            return getWhatsAppDuplicateInboundResponse(inboundEventClaim);
          }
        }
        // Acknowledge receipt immediately with WhatsApp's native typing indicator.
        // Keep it off the critical path: a slow presence API must never delay the actual reply.
        if (sender && (String(messageText || '').trim() || buttonPayload || locationObj || greenMessage?.media || inboundMedia)) {
          const typingTransport = new WhatsAppTransportAdapter(providerType, env);
          const typingTask = typingTransport.sendTyping(sender, 20000).catch((error) => {
            console.warn('[whatsapp-typing] indicator unavailable:', error?.message || 'unknown');
          });
          if (typeof ctx?.waitUntil === 'function') ctx.waitUntil(typingTask);
          else await typingTask;
        }

        // Voice notes: transcribe, then handle exactly like typed text. Always show what was heard.
        // Voice notes: transcribe, then handle exactly like typed text. Always show what was heard.
        let voiceHeard = null;
        if (greenMessage && (greenMessage.audio || greenMessage.unsupportedMedia) && sender) {
          const earlyTransport = trackInboundTransport(new WhatsAppTransportAdapter(providerType, env));
          if (greenMessage.unsupportedMedia && !String(messageText).trim()) {
            inboundPhase = 'SIDE_EFFECT';
            if (inboundEventClaim?.token && inboundMessageId) await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT');
            await earlyTransport.sendMessage(sender, { text: `I can't read ${greenMessage.unsupportedMedia}s yet. Please type what you need, or send a voice note. 🙏` });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'unsupported-media' }), { headers: { 'Content-Type': 'application/json' } });
          }
          if (greenMessage.audio) {
            const heard = await transcribeVoiceNote(env, greenMessage.audio);
            if (heard.ok) {
              voiceHeard = heard.text;
              messageText = heard.text;
            } else {
              console.error(`[voice] transcription failed: ${heard.reason}`);
              try { await logInterpretation(env?.SESSIONS_KV, sender, '[voice note]', { ok: false, reason: `voice: ${heard.reason}` }); } catch (_) {}
              inboundPhase = 'SIDE_EFFECT';
            if (inboundEventClaim?.token && inboundMessageId) await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT');
              await earlyTransport.sendMessage(sender, { text: `🎙️ I couldn't make out that voice note. Please send it again a bit closer to the phone, or type what you need.` });
              return await inboundResponse(JSON.stringify({ success: true, handled: 'voice-failed' }), { headers: { 'Content-Type': 'application/json' } });
            }
          }
        }

        if (!sender || (!String(messageText).trim() && !buttonPayload && !locationObj && !greenMessage?.media && !inboundMedia)) {
          console.log(`[greenapi-webhook] ignored: no replyable message content (sender=${sender || 'none'})`);
          return await inboundResponse(JSON.stringify({ success: true, ignored: true }), {
            headers: { 'Content-Type': 'application/json' }
          });
        }

                // All employment-domain operations enter Core. Existing Worker D1 rows are
        // retained behind the same verified sender-fence assertion as Core writes.
        let employmentCoreRuntimeForSender = null;
        const assertEmploymentSenderOwnership = async () => {
          if (!senderLock || senderLock.lost) throw new Error('EMPLOYMENT_SENDER_LOCK_LOST');
          const verified = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/verify', {
            method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({token:senderLock.token})
          });
          if (!verified.ok) { senderLock.lost=true; throw new Error('EMPLOYMENT_SENDER_LOCK_INVALID'); }
          const current = await verified.json();
          if (current?.fence !== senderLock.fence) { senderLock.lost=true; throw new Error('EMPLOYMENT_SENDER_FENCE_MISMATCH'); }
        };
        const getEmploymentCoreRuntime = () => {
          if (!employmentCoreRuntimeForSender) {
            employmentCoreRuntimeForSender = createCoreV2Runtime({
              env,assertWriteOwnership:assertEmploymentSenderOwnership
            });
          }
          return employmentCoreRuntimeForSender;
        };
        let employmentCoordinatorFacade = null;
        try {
          const employmentRuntime = getEmploymentCoreRuntime();
          employmentCoordinatorFacade = new Proxy({}, {
            get(_target, property) {
              if (property === 'jobSeekerOnboarding') return employmentRuntime.jobSeekerOnboarding;
              const coordinator = employmentRuntime.employmentCandidateJourney;
              const value = coordinator?.[property];
              return typeof value === 'function' ? value.bind(coordinator) : value;
            }
          });
        } catch (employmentCoreError) {
          console.warn('[employment-core] unavailable; legacy employment execution remains disabled:', employmentCoreError?.message || 'unknown error');
          employmentCoordinatorFacade = new Proxy({}, {
            get(_target, property) {
              if (property === 'jobSeekerOnboarding') return {
                getOnboardingState:async()=>({step:'CORE_UNAVAILABLE',data:{}}),
                saveOnboardingState:async()=>({success:false,status:'CORE_EMPLOYMENT_UNAVAILABLE'}),
                handleJobSeekerMessage:async()=>({success:false,text:'Employment services are temporarily unavailable. Your saved information has not been changed.'})
              };
              return async () => ({ success:false,status:'CORE_EMPLOYMENT_UNAVAILABLE',code:'CORE_EMPLOYMENT_UNAVAILABLE' });
            }
          });
        }
        const coreExecutionRuntime = createUniversalExecutionRuntime(env);
        const sessionEngine = new WhatsAppSessionEngine(env?.SESSIONS_KV, env?.USERS_KV, env?.CATALOG_CACHE_KV, env?.DB, env, coreExecutionRuntime, employmentCoordinatorFacade, employmentCoordinatorFacade.jobSeekerOnboarding);
        if (senderLock) {
          sessionEngine.assertWriteOwnership = async () => {
            if (senderLock.lost) throw new Error('Sender session lease was lost; refusing to persist this session snapshot.');
            const verified = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/verify', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ token: senderLock.token })
            });
            if (!verified.ok) {
              senderLock.lost = true;
              throw new Error('Sender session lease ownership could not be verified.');
            }
            const ownership = await verified.json();
            if (ownership?.fence !== senderLock.fence) {
              senderLock.lost = true;
              throw new Error('Sender session fencing token changed; refusing to persist stale state.');
            }
            // Only record mutation after the durable sender-lock authority confirms
            // this request still owns the current fencing token.
            if (inboundEventClaim?.token && inboundMessageId) {
              inboundPhase = 'SESSION_MUTATION';
              await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SESSION_MUTATION');
            }
          };
        }
        const executionService = sessionEngine.universalExecution?.service;
        wrapInboundExecutionService(executionService, async () => {
          inboundPhase = 'SIDE_EFFECT';
          if (inboundEventClaim?.token && inboundMessageId) {
            await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT');
          }
        });
        const transportAdapter = trackInboundTransport(new WhatsAppTransportAdapter(providerType, env));
        // Tender document consent is an exact provider button, never a free-text YES.
        const tenderButtonMatch = typeof buttonPayload === 'string'
          ? buttonPayload.match(/^core:v1:tender-doc:(save|discard):([a-f0-9]{32})$/) : null;
        if (tenderButtonMatch) {
          const [, action, token] = tenderButtonMatch;
          const rejectTenderButton = async (code, retryable = false) => {
            const recorded = await failWhatsAppInboundEvent(
              env?.DB, providerType, inboundMessageId, inboundEventClaim?.token, retryable, code
            );
            return new Response(JSON.stringify({ success: false, retry: retryable, error: recorded ? code : 'INBOUND_EVENT_FAILURE_NOT_CONFIRMED' }), {
              status: retryable ? 503 : 200,
              headers: { 'Content-Type': 'application/json', ...(retryable ? { 'Retry-After': '30' } : {}) }
            });
          };
          if (providerType !== 'GREEN_API' || !senderLock || !inboundEventClaim?.token ||
              !inboundMessageId || !env?.USERS_KV?.get || !env?.USERS_KV?.put ||
              typeof env?.VAULT_DATA_ENCRYPTION_KEY !== 'string' ||
              env.VAULT_DATA_ENCRYPTION_KEY.length < 32 || !env?.CORE_DB?.prepare) {
            return await rejectTenderButton('TENDER_DOCUMENT_APPROVAL_ROUTE_NOT_CONFIGURED', true);
          }
          let pending;
          try {
            const encrypted = await env.USERS_KV.get('core-tender-document:' + token);
            pending = await decryptInboundPayload(encrypted, env.VAULT_DATA_ENCRYPTION_KEY);
          } catch (_) { pending = null; }
          if (!pending || pending.schemaVersion !== 1 || pending.token !== token ||
              pending.provider !== 'GREEN_API' || pending.status !== 'AWAITING_EXACT_BUTTON' ||
              !Number.isSafeInteger(pending.expiresAt) || pending.expiresAt <= Date.now() ||
              typeof pending.taskId !== 'string' || !pending.taskId ||
              typeof pending.mediaEventId !== 'string' || !pending.mediaEventId ||
              typeof pending.mediaUrl !== 'string' || !pending.mediaUrl ||
              pending.mediaRef !== 'tender-media:' + token ||
              pending.senderPhone !== normalizeVerifiedWhatsAppSender(sender)) {
            return await rejectTenderButton('TENDER_DOCUMENT_REQUEST_EXPIRED_OR_INVALID');
          }
          let bridge;
          let identity;
          let mediaResolver = null;
          let providerMediaRef = null;
          try {
            bridge = createWorkerCoreBridge({
              env, senderLock, senderPhoneNumber: normalizeVerifiedWhatsAppSender(sender),
              executionService: null, capabilityAdapters: {}, modalityAdapters: {},
              previewOnly: false,
              modalityAdapterContext: {
                resolveDocumentMedia: async ({ provider, eventId, mediaRef }) => {
                  if (!mediaResolver || !providerMediaRef || mediaRef !== pending.mediaRef) {
                    return { ok: false, code: 'TENDER_DOCUMENT_MEDIA_REFERENCE_MISMATCH' };
                  }
                  return mediaResolver.resolve({
                    provider, eventId, mediaRef: providerMediaRef, expectedType: 'DOCUMENT'
                  });
                }
              }
            });
            identity = await bridge.resolveActor({
              provider: providerType, eventId: inboundMessageId,
              workerClaimToken: inboundEventClaim.token, senderAddress: sender
            });
          } catch (_) { identity = null; }
          if (!identity?.ok || identity.actorId !== pending.actorId) {
            return await rejectTenderButton('TENDER_DOCUMENT_ACTOR_BINDING_MISMATCH');
          }
          if (action === 'discard') {
            await env.USERS_KV.delete('core-tender-document:' + token);
            await transportAdapter.sendMessage(sender, { text: 'The tender document was discarded. Nothing was saved to your Vault.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'core-tender-document-discarded' }), { headers: { 'Content-Type': 'application/json' } });
          }
          mediaResolver = createGreenApiMediaReferenceRegistry({
            fetchImpl: globalThis.fetch, maxBytes: 10 * 1024 * 1024, timeoutMs: 12000
          });
          providerMediaRef = mediaResolver.register({
            provider: pending.provider, eventId: pending.mediaEventId,
            url: pending.mediaUrl, fileName: pending.fileName
          });
          if (!providerMediaRef || typeof pending.mediaRef !== 'string' ||
              pending.mediaRef !== 'tender-media:' + token) {
            mediaResolver.clear();
            return await rejectTenderButton('TENDER_DOCUMENT_MEDIA_REFERENCE_INVALID', true);
          }
          await markWhatsAppInboundEventPhase(
            env.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT'
          );
          inboundPhase = 'SIDE_EFFECT';
          let attached;
          try {
            attached = await bridge.runtime.approveAndAttachTenderDocument({
              actorId: identity.actorId, taskId: pending.taskId,
              provider: pending.provider, eventId: pending.mediaEventId,
              mediaRef: pending.mediaRef, mimeType: pending.mimeType, fileName: pending.fileName,
              now: Date.now()
            });
          } catch (_) { attached = { ok: false, code: 'TENDER_DOCUMENT_ATTACHMENT_FAILED', retrySafe: true }; }
          mediaResolver.clear();
          if (!attached?.ok) {
            const retryable = attached.retrySafe === true;
            return await rejectTenderButton(attached.code || 'TENDER_DOCUMENT_ATTACHMENT_FAILED', retryable);
          }
          try { await env.USERS_KV.delete('core-tender-document:' + token); } catch (_) {}
          let confirmationDelivery = 'DELIVERY_UNCERTAIN';
          try {
            const receipt = await transportAdapter.sendMessage(sender, {
              text: 'Your document has been saved securely in your mrAI Vault and linked to the tender preparation task. It has not been submitted to the tender authority.'
            });
            if (receipt?.success === true) confirmationDelivery = 'SENT';
          } catch (_) {}
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'core-tender-document-attached',
            taskId: pending.taskId, vaultItemId: attached.vaultItemId,
            confirmationDelivery
          }), { headers: { 'Content-Type': 'application/json' } });
        }

        // Explicit, opt-in Core approval-button route. Free text never enters
        // this route; the opaque structured button ID is resolved from Core DB.
        // Green-API is the only enabled sender here because the Meta transport
        // adapter currently does not provide a confirmed outbound send receipt.
        const isCoreTaskApprovalButton = typeof buttonPayload === 'string' &&
          buttonPayload.startsWith('core:v1:approve:');
        const isCoreProtocolButton = typeof buttonPayload === 'string' &&
          buttonPayload.startsWith('core:v1:');
        if (isCoreProtocolButton &&
            ((isCoreTaskApprovalButton && env?.CORE_V2_APPROVAL_HANDOFF === 'true') ||
             env?.CORE_V2_WHATSAPP_ENABLED === 'true')) {
          const rejectApprovalHandoff = async (code, retryable = false) => {
            const recorded = await failWhatsAppInboundEvent(
              env?.DB, providerType, inboundMessageId, inboundEventClaim?.token, retryable, code
            );
            if (!recorded) {
              return new Response(JSON.stringify({ success: false, retry: true, error: 'INBOUND_EVENT_FAILURE_NOT_CONFIRMED' }), {
                status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' }
              });
            }
            return new Response(JSON.stringify({ success: !retryable, retry: retryable, error: code }), {
              status: retryable ? 503 : 200,
              headers: { 'Content-Type': 'application/json', ...(retryable ? { 'Retry-After': '30' } : {}) }
            });
          };
          if (providerType !== 'GREEN_API') {
            return await rejectApprovalHandoff('CORE_APPROVAL_PROVIDER_NOT_CONFIGURED');
          }
          if (!senderLock || !inboundEventClaim?.token || !inboundMessageId ||
              !env?.CORE_DB || (isCoreTaskApprovalButton && !executionService)) {
            return await rejectApprovalHandoff('CORE_APPROVAL_HANDOFF_NOT_CONFIGURED', true);
          }
          let coreBridge;
          let coreResult;
          try {
            coreBridge = createWorkerCoreBridge({
              env,
              senderLock,
              senderPhoneNumber: normalizeVerifiedWhatsAppSender(sender),
              executionService: isCoreTaskApprovalButton ? executionService : null,
              capabilityAdapters: {},
              modalityAdapters: {},
              previewOnly: false,
              sendResponseMessage: (to, payload) => transportAdapter.sendMessage(to, payload),
              sendInteractiveApproval: (to, payload) => transportAdapter.sendInteractiveButtonsReply(to, payload)
            });
            coreResult = await coreBridge.handle({
              provider: providerType,
              eventId: inboundMessageId,
              senderAddress: sender,
              buttonPayload,
              workerClaimToken: inboundEventClaim.token,
              receivedAt: Date.now(),
              now: () => Date.now()
            });
          } catch (error) {
            coreResult = {
              ok: false,
              code: 'CORE_APPROVAL_HANDOFF_UNAVAILABLE',
              retrySafe: true,
              reason: String(error?.message || 'unknown').slice(0, 120)
            };
          }
          if (!coreResult?.ok) {
            return await rejectApprovalHandoff(coreResult?.code || 'CORE_APPROVAL_HANDOFF_FAILED', coreResult?.retrySafe === true);
          }
          let marketplaceEnquiryReplyDelivery = null;
          if (coreResult.outcome === 'MARKETPLACE_ENQUIRY_REPLY_SENT' && coreResult.replayed !== true) {
            if (coreResult.replayed !== true && coreResult.replay !== true &&
                typeof coreResult.notificationRecipientActorId === 'string') {
              marketplaceEnquiryReplyDelivery = await coreBridge.notifyMarketplaceEnquiryParticipant({
                recipientActorId:coreResult.notificationRecipientActorId,
                recipientRole:coreResult.notificationRecipientRole,
                enquiryId:coreResult.message?.enquiryId,message:coreResult.message?.body,
                provider:providerType,eventId:inboundMessageId,now:Date.now()
              });
            }
            try {
              await sessionEngine.assertWriteOwnership();
              const notificationOutcome = marketplaceEnquiryReplyDelivery?.outcome;
              const recipientLabel = coreResult.message?.senderRole === 'SELLER' ? 'buyer' : 'seller';
              const confirmationText = notificationOutcome === 'MARKETPLACE_ENQUIRY_PARTICIPANT_NOTIFIED'
                ? 'Your reply has been recorded and the '+recipientLabel+' has been notified through mrAI. Neither phone number has been shared.'
                : notificationOutcome === 'MARKETPLACE_ENQUIRY_PARTICIPANT_NOTIFICATION_QUEUED'
                  ? 'Your reply has been saved. The '+recipientLabel+' notification is queued for delivery through mrAI. Neither phone number has been shared.'
                  : coreResult.replay === true || coreResult.replayed === true
                    ? 'That reply was already recorded. mrAI has not sent it a second time.'
                    : 'Your reply has been saved, but the '+recipientLabel+' could not be notified because their verified WhatsApp connection is unavailable. Neither phone number has been shared.';
              const sent = await transportAdapter.sendMessage(sender,{text:confirmationText});
              marketplaceEnquiryReplyDelivery = {
                ...(marketplaceEnquiryReplyDelivery || {}),
                participantConfirmation:sent?.success===true?'SENT':'DELIVERY_UNCERTAIN'
              };
            } catch (_) {
              marketplaceEnquiryReplyDelivery = {
                ...(marketplaceEnquiryReplyDelivery || {}),
                participantConfirmation:'DELIVERY_UNCERTAIN'
              };
            }
          }
          let marketplaceEnquiryDelivery = null;
          if (coreResult.outcome === 'MARKETPLACE_ENQUIRY_CREATED' && coreResult.replayed !== true) {
            if (coreResult.replayed !== true && coreResult.replay !== true &&
                typeof coreResult.notificationRecipientActorId === 'string') {
              marketplaceEnquiryDelivery = await coreBridge.notifyMarketplaceSellerEnquiry({
                sellerActorId:coreResult.notificationRecipientActorId,
                enquiryId:coreResult.enquiry?.enquiryId,
                listingTitle:coreResult.listingTitle,
                buyerMessage:coreResult.enquiry?.initialMessage,
                provider:providerType,eventId:inboundMessageId,now:Date.now()
              });
            }
            try {
              await sessionEngine.assertWriteOwnership();
              const notificationOutcome = marketplaceEnquiryDelivery?.outcome;
              const confirmationText = notificationOutcome === 'MARKETPLACE_SELLER_NOTIFIED'
                ? 'Your enquiry has been sent to the seller through mrAI. Your phone number has not been shared.'
                : notificationOutcome === 'MARKETPLACE_SELLER_NOTIFICATION_QUEUED'
                  ? 'Your enquiry is saved and the seller notification is queued for delivery. Your phone number has not been shared.'
                  : coreResult.replay === true || coreResult.replayed === true
                    ? 'That enquiry was already recorded. mrAI has not created a duplicate.'
                    : 'Your enquiry is saved, but the seller could not be notified because their verified WhatsApp connection is unavailable. Your phone number has not been shared.';
              const sent = await transportAdapter.sendMessage(sender,{text:confirmationText});
              marketplaceEnquiryDelivery = {
                ...(marketplaceEnquiryDelivery || {}),
                buyerConfirmation:sent?.success===true?'SENT':'DELIVERY_UNCERTAIN'
              };
            } catch (_) {
              marketplaceEnquiryDelivery = {
                ...(marketplaceEnquiryDelivery || {}),
                buyerConfirmation:'DELIVERY_UNCERTAIN'
              };
            }
          }
          let marketplaceConfirmation = null;
          let marketplaceListingManagement = null;
          if (coreResult.outcome === 'MARKETPLACE_LISTING_PUBLISHED' && coreResult.replayed !== true) {
            try {
              await sessionEngine.assertWriteOwnership();
              const sent = await transportAdapter.sendMessage(sender, {
                text: 'Your Marketplace listing is now published. Buyers can find it in Marketplace. Your WhatsApp number and personal contact details remain private. No payment or sale has taken place.'
              });
              marketplaceConfirmation = sent?.success === true
                ? {status:'SENT',messageId:sent.messageId || null}
                : {status:'DELIVERY_UNCONFIRMED'};
              if (sent?.success === true && typeof coreResult.listing?.listing_id === 'string') {
                await sessionEngine.assertWriteOwnership();
                const controls = await transportAdapter.sendInteractiveButtonsReply(sender,{
                  text:'Manage this listing. Mark it as sold only after you have agreed a sale; withdraw it if you no longer want buyers to see it.',
                  buttons:[
                    {buttonId:'core:v1:marketplace-listing:'+coreResult.listing.listing_id+':sold',buttonText:'Mark as sold'},
                    {buttonId:'core:v1:marketplace-listing:'+coreResult.listing.listing_id+':withdrawn',buttonText:'Withdraw listing'}
                  ]
                });
                marketplaceListingManagement = controls?.success===true?'SENT':'DELIVERY_UNCERTAIN';
              }
            } catch (_) {
              marketplaceConfirmation = marketplaceConfirmation || {status:'DELIVERY_UNCERTAIN'};
              marketplaceListingManagement = 'DELIVERY_UNCERTAIN';
            }
          }
          if (coreResult.outcome === 'MARKETPLACE_LISTING_STATUS_UPDATED' && coreResult.replayed !== true) {
            try {
              await sessionEngine.assertWriteOwnership();
              const statusText = coreResult.listing?.status === 'SOLD'
                ? 'Your listing is marked as sold and is no longer shown to buyers.'
                : 'Your listing has been withdrawn and is no longer shown to buyers.';
              const sent = await transportAdapter.sendMessage(sender,{text:statusText});
              marketplaceListingManagement = sent?.success===true?'STATUS_CONFIRMED':'STATUS_CONFIRMATION_UNCERTAIN';
            } catch (_) { marketplaceListingManagement='STATUS_CONFIRMATION_UNCERTAIN'; }
          }
          let governmentPortalRevocationConfirmation = null;
          if (coreResult.outcome === 'GOVERNMENT_PORTAL_SESSION_REVOKED') {
            try {
              await sessionEngine.assertWriteOwnership();
              const sent = await transportAdapter.sendMessage(sender, {
                text: "Your official portal session is now closed. mrAI's stored session access has been revoked. Your government application was not submitted by mrAI."
              });
              governmentPortalRevocationConfirmation = sent?.success === true
                ? 'SENT' : 'DELIVERY_UNCERTAIN';
            } catch (_) {
              governmentPortalRevocationConfirmation = 'DELIVERY_UNCERTAIN';
            }
          }
          let delivery;
          try {
            const identity = await coreBridge.resolveActor({
              provider: providerType,
              eventId: inboundMessageId,
              workerClaimToken: inboundEventClaim.token,
              senderAddress: sender
            });
            if (!identity?.ok) throw new Error(identity?.code || 'CORE_APPROVAL_ACTOR_RESOLUTION_FAILED');
            delivery = await coreBridge.deliverPendingResponses(identity.actorId);
          } catch (_) {
            delivery = { ok: false, code: 'CORE_RESPONSE_DELIVERY_PENDING', retrySafe: true };
          }
          const safeCoreResult = ['MARKETPLACE_ENQUIRY_CREATED','MARKETPLACE_ENQUIRY_REPLY_SENT'].includes(coreResult.outcome)
            ? (({notificationRecipientActorId:_participantActorId,...safe})=>safe)(coreResult)
            : coreResult;
          return await inboundResponse(JSON.stringify({
            success: true,
            handled: 'core-typed-button',
            coreResult:safeCoreResult,
            ...(governmentPortalRevocationConfirmation ? {governmentPortalRevocationConfirmation} : {}),
            ...(marketplaceConfirmation ? {marketplaceConfirmation} : {}),
            ...(marketplaceListingManagement ? {marketplaceListingManagement} : {}),
            ...(marketplaceEnquiryDelivery ? {marketplaceEnquiryDelivery} : {}),
            ...(marketplaceEnquiryReplyDelivery ? {marketplaceEnquiryReplyDelivery} : {}),
            responseDelivery: delivery
          }), { headers: { 'Content-Type': 'application/json' } });
        }

        const inboundFile = greenMessage?.media || inboundMedia;
        if (inboundFile?.kind === 'document' || inboundFile?.kind === 'image') {
          const mediaMime = String(inboundFile.mimeType || inboundFile.mimetype || '').toLowerCase();
          const fallbackImageName = mediaMime === 'image/png' ? 'image.png' : mediaMime === 'image/jpeg' ? 'image.jpg' : '';
          const fileName = String(inboundFile.fileName || fallbackImageName || 'document').slice(0, 120);
          const supportedFile = /\.(pdf|doc|docx|jpg|jpeg|png)$/i.test(fileName);
          if (!supportedFile || (inboundFile.kind === 'image' && !/\.(jpg|jpeg|png)$/i.test(fileName))) {
            await transportAdapter.sendMessage(sender, { text: 'I can securely receive PDF, DOC, DOCX, JPG, JPEG and PNG files. Please send one of those formats.' });
            return await inboundResponse(JSON.stringify({success:true,handled:'unsupported-document-format'}),{headers:{'Content-Type':'application/json'}});
          }
          if (env.CORE_V2_WHATSAPP_ENABLED === 'true' &&
              env.APP_ENV !== 'preview' && env.DISABLE_EXTERNAL_SIDE_EFFECTS !== 'true' &&
              env.CORE_DB?.prepare && senderLock && inboundEventClaim?.token && inboundMessageId) {
            let tenderDocumentTask = null;
            let tenderIdentity = null;
            let tenderLookupFailed = false;
            try {
              const tenderBridge = createWorkerCoreBridge({
                env, senderLock,
                senderPhoneNumber: normalizeVerifiedWhatsAppSender(sender),
                executionService: null, capabilityAdapters: {}, modalityAdapters: {},
                previewOnly: false
              });
              tenderIdentity = await tenderBridge.resolveActor({
                provider: providerType, eventId: inboundMessageId,
                workerClaimToken: inboundEventClaim.token, senderAddress: sender
              });
              if (!tenderIdentity?.ok) throw new Error(tenderIdentity?.code || 'TENDER_DOCUMENT_ACTOR_RESOLUTION_FAILED');
              const lookup = await tenderBridge.runtime.findActiveTenderDocumentTask({
                actorId: tenderIdentity.actorId
              });
              if (lookup.ok) tenderDocumentTask = lookup.task;
              else if (lookup.code !== 'TENDER_DOCUMENT_TASK_NOT_FOUND') throw new Error(lookup.code);
            } catch (_) {
              tenderLookupFailed = true;
            }
            if (tenderDocumentTask || tenderLookupFailed) {
              const mediaUrl = typeof inboundFile.url === 'string' ? inboundFile.url : '';
              const vaultKey = env.VAULT_DATA_ENCRYPTION_KEY;
              if (!tenderDocumentTask || providerType !== 'GREEN_API' || !mediaUrl ||
                  !env.USERS_KV?.put || !env.USERS_KV?.delete ||
                  typeof vaultKey !== 'string' || vaultKey.length < 32) {
                await transportAdapter.sendMessage(sender, { text: 'I could not securely prepare this tender document for approval. Nothing has been saved. Please try again after the secure upload route is available.' });
                return await inboundResponse(JSON.stringify({
                  success: true, handled: 'core-tender-document-upload-held',
                  reason: tenderLookupFailed ? 'TENDER_DOCUMENT_TASK_LOOKUP_UNAVAILABLE' : 'TENDER_DOCUMENT_MEDIA_OR_ENCRYPTION_UNAVAILABLE',
                  sideEffects: false
                }), { headers: { 'Content-Type': 'application/json' } });
              }
              const mediaEventId = inboundMessageId;
              const validator = createGreenApiMediaReferenceRegistry({ maxBytes: 10 * 1024 * 1024, timeoutMs: 12000 });
              const validatedRef = validator.register({
                provider: 'GREEN_API', eventId: mediaEventId, url: mediaUrl, fileName
              });
              validator.clear();
              if (!validatedRef) {
                await transportAdapter.sendMessage(sender, { text: 'This file came from an untrusted media address. Nothing has been saved.' });
                return await inboundResponse(JSON.stringify({ success: true, handled: 'core-tender-document-media-rejected' }), { headers: { 'Content-Type': 'application/json' } });
              }
              const token = Array.from(crypto.getRandomValues(new Uint8Array(16)))
                .map((byte) => byte.toString(16).padStart(2, '0')).join('');
              const pending = {
                schemaVersion: 1, token, status: 'AWAITING_EXACT_BUTTON',
                actorId: tenderIdentity.actorId, senderPhone: normalizeVerifiedWhatsAppSender(sender),
                taskId: tenderDocumentTask.taskId, provider: 'GREEN_API',
                mediaEventId, mediaUrl, mediaRef: 'tender-media:' + token, mimeType: mediaMime, fileName,
                expiresAt: Date.now() + 10 * 60 * 1000
              };
              const encryptedPending = await encryptInboundPayload(pending, vaultKey);
              if (!encryptedPending) {
                await transportAdapter.sendMessage(sender, { text: 'Secure document approval is unavailable. Nothing has been saved.' });
                return await inboundResponse(JSON.stringify({ success: true, handled: 'core-tender-document-encryption-unavailable' }), { headers: { 'Content-Type': 'application/json' } });
              }
              const pendingKey = 'core-tender-document:' + token;
              await env.USERS_KV.put(pendingKey, encryptedPending, { expirationTtl: 600 });
              try {
                await transportAdapter.sendInteractiveButtonsReply(sender, {
                  text: 'I found your active tender preparation task. Do you authorise mrAI to download this exact file and save it in your encrypted Vault, linked to that task? It will not be submitted to the tender authority.',
                  buttons: [
                    { buttonId: 'core:v1:tender-doc:save:' + token, buttonText: 'Save to tender' },
                    { buttonId: 'core:v1:tender-doc:discard:' + token, buttonText: 'Do not save' }
                  ]
                });
              } catch (_) {
                await env.USERS_KV.delete(pendingKey);
                await transportAdapter.sendMessage(sender, { text: 'I could not deliver the secure approval buttons. Nothing has been downloaded or saved.' });
                return await inboundResponse(JSON.stringify({ success: true, handled: 'core-tender-document-approval-delivery-failed' }), { headers: { 'Content-Type': 'application/json' } });
              }
              return await inboundResponse(JSON.stringify({
                success: true, handled: 'core-tender-document-awaiting-exact-approval',
                taskId: tenderDocumentTask.taskId, expiresInSeconds: 600
              }), { headers: { 'Content-Type': 'application/json' } });
            }
          }
          if (env.CORE_V2_WHATSAPP_ENABLED === 'true') {
            const clientPhone = normalizeVerifiedWhatsAppSender(sender);
            if (!clientPhone || !senderLock || !inboundEventClaim?.token || !inboundMessageId ||
                env.APP_ENV === 'preview' || env.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true' ||
                !env.CORE_DB || !executionService ||
                typeof env.MRAI_CLIENT_PHONE_HASH_SECRET !== 'string' ||
                env.MRAI_CLIENT_PHONE_HASH_SECRET.length < 32) {
              await transportAdapter.sendMessage(sender,{text:'Secure client document submission is not available right now. I have not saved this file.'});
              return await inboundResponse(JSON.stringify({success:true,handled:'client-document-upload-blocked',reason:'CLIENT_DOCUMENT_ROUTE_NOT_CONFIGURED'}),{headers:{'Content-Type':'application/json'}});
            }
            let clientBridge;
            let relationships;
            try {
              clientBridge = createWorkerCoreBridge({
                env,senderLock,senderPhoneNumber:clientPhone,executionService,
                capabilityAdapters:{},modalityAdapters:{},previewOnly:false,
                sendResponseMessage:(to,payload)=>transportAdapter.sendMessage(to,payload),
                sendInteractiveApproval:(to,payload)=>transportAdapter.sendInteractiveButtonsReply(to,payload)
              });
              relationships = await clientBridge.resolveProfessionalClientWhatsAppRelationships({
                provider:providerType,eventId:inboundMessageId,
                workerClaimToken:inboundEventClaim.token,senderAddress:sender
              });
            } catch (_) {
              relationships = {ok:false,code:'CLIENT_RELATIONSHIP_LOOKUP_UNAVAILABLE'};
            }
            if (!relationships?.ok) {
              await transportAdapter.sendMessage(sender,{text:'I could not verify the client engagement securely. I have not saved this file. Please try again.'});
              return await inboundResponse(JSON.stringify({success:true,handled:'client-document-upload-blocked',reason:relationships?.code || 'CLIENT_RELATIONSHIP_LOOKUP_UNAVAILABLE'}),{headers:{'Content-Type':'application/json'}});
            }
            if (relationships.relationships.length > 1) {
              await transportAdapter.sendMessage(sender,{text:'This WhatsApp number is linked to more than one client engagement. I have not saved the file. Please open the correct engagement room or ask your professional which engagement to use.'});
              return await inboundResponse(JSON.stringify({success:true,handled:'client-document-engagement-ambiguous'}),{headers:{'Content-Type':'application/json'}});
            }
            if (relationships.relationships.length === 1) {
              const relationship = relationships.relationships[0];
              const authorised = await clientBridge.authorizeProfessionalClientWhatsAppAction({
                actorId:relationship.actor_id,workTaskId:relationship.work_task_id,
                clientRef:relationship.client_ref,engagementId:relationship.engagement_id,
                permission:'UPLOAD_DOCUMENTS',provider:providerType,
                eventId:inboundMessageId,workerClaimToken:inboundEventClaim.token
              });
              if (!authorised?.ok) {
                await transportAdapter.sendMessage(sender,{text:'Your current client-team role does not allow document uploads. The file has not been saved.'});
                return await inboundResponse(JSON.stringify({success:true,handled:'client-document-upload-denied',reason:authorised?.code}),{headers:{'Content-Type':'application/json'}});
              }
              const professionalVaultOwner = await clientBridge.resolveProfessionalVaultOwnerForClientSubmission({actorId:relationship.actor_id});
              if (!professionalVaultOwner?.ok) {
                await transportAdapter.sendMessage(sender,{text:'I could not verify the professional’s secure Vault destination. I have not saved this file.'});
                return await inboundResponse(JSON.stringify({success:true,handled:'client-document-upload-blocked',reason:professionalVaultOwner?.code || 'PROFESSIONAL_VAULT_OWNER_NOT_RESOLVED'}),{headers:{'Content-Type':'application/json'}});
              }
              if (!env?.MRAI_VAULT_BUCKET?.put || !env?.DB?.prepare || !env?.VAULT_DATA_ENCRYPTION_KEY) {
                await transportAdapter.sendMessage(sender,{text:'The encrypted professional document Vault is unavailable. I have not saved this file.'});
                return await inboundResponse(JSON.stringify({success:true,handled:'client-document-upload-blocked',reason:'VAULT_NOT_CONFIGURED'}),{headers:{'Content-Type':'application/json'}});
              }
              await markWhatsAppInboundEventPhase(env.DB,providerType,inboundMessageId,inboundEventClaim.token,'SIDE_EFFECT');
              inboundPhase = 'SIDE_EFFECT';
              const clientSubmissionVault = createEncryptedVaultStore({
                db:env.DB,bucket:env.MRAI_VAULT_BUCKET,
                encryptionSecret:env.VAULT_DATA_ENCRYPTION_KEY
              });
              const uploaded = await saveWhatsAppDocumentToVault({
                vaultStore:clientSubmissionVault,actorId:professionalVaultOwner.vaultOwnerId,
                media:{...inboundFile,fileName},eventId:inboundMessageId,
                provider:providerType,
                metaAccessToken:providerType === 'META_WEBHOOK' ? env?.META_WHATSAPP_ACCESS_TOKEN : null,
                metaGraphApiVersion:providerType === 'META_WEBHOOK' ? env?.META_GRAPH_API_VERSION : null
              });
              if (!uploaded?.ok) {
                const uploadMessage = uploaded?.code === 'VAULT_DOCUMENT_TOO_LARGE'
                  ? 'That document is larger than 10 MB. Nothing was saved.'
                  : 'I could not safely store that document. Nothing was added to the professional inbox.';
                await transportAdapter.sendMessage(sender,{text:uploadMessage});
                return await inboundResponse(JSON.stringify({success:true,handled:'client-document-upload-failed',reason:uploaded?.code}),{headers:{'Content-Type':'application/json'}});
              }
              const recorded = await clientBridge.recordProfessionalClientDocumentSubmission({
                provider:providerType,eventId:inboundMessageId,
                workerClaimToken:inboundEventClaim.token,senderAddress:sender,
                vaultOwnerId:professionalVaultOwner.vaultOwnerId,
                vaultItemId:uploaded.item.itemId,fileName:uploaded.item.fileName,
                contentType:uploaded.item.contentType,size:uploaded.item.size
              });
              if (!recorded?.ok) {
                try { await clientSubmissionVault.delete(professionalVaultOwner.vaultOwnerId,uploaded.item.itemId); } catch (_) {}
                await transportAdapter.sendMessage(sender,{text:'I could not attach the file to the correct engagement. I have removed the unlinked upload; nothing was added to the professional inbox.'});
                return await inboundResponse(JSON.stringify({success:true,handled:'client-document-record-failed',reason:recorded?.code}),{headers:{'Content-Type':'application/json'}});
              }
              let confirmationDelivery = 'UNCERTAIN';
              try {
                const receipt = await transportAdapter.sendMessage(sender,{
                  text:'Your document has been securely added to the professional’s encrypted Vault and the correct engagement inbox. It has not yet been reviewed.'
                });
                if (receipt?.success === true) confirmationDelivery = 'SENT';
              } catch (_) {}
              return await inboundResponse(JSON.stringify({
                success:true,handled:'client-document-submitted',
                submissionId:recorded.entry?.submissionId || null,
                documentReference:uploaded.item.itemId,
                confirmationDelivery
              }),{headers:{'Content-Type':'application/json'}});
            }
          }
          const vaultCvCoordinator = getEmploymentCoreRuntime().jobSeekerOnboarding;
          const vaultCvState = await vaultCvCoordinator.getOnboardingState(sender);
          const awaitingExistingCv = greenMessage.media.kind !== 'image' && vaultCvState.step === 'AWAITING_CV_UPLOAD';
          if (!awaitingExistingCv) {
            const pinGuard = sessionEngine.vaultPinGuard;
            if (!pinGuard || !env?.MRAI_VAULT_BUCKET?.put || !env?.DB?.prepare || !env?.VAULT_DATA_ENCRYPTION_KEY) {
              await transportAdapter.sendMessage(sender, { text: 'Your encrypted document Vault is not available right now. I have not saved the file. Please try again later.' });
              return await inboundResponse(JSON.stringify({ success: true, handled: 'vault-upload-blocked', reason: 'VAULT_NOT_CONFIGURED' }), { headers: { 'Content-Type': 'application/json' } });
            }
            if (!(await pinGuard.isUnlocked(sender))) {
              const configured = await pinGuard.isConfigured(sender);
              const purpose = configured ? 'UNLOCK' : 'SETUP';
              const challenge = await pinGuard.issueChallenge(sender, purpose);
              if (!challenge.ok) {
                await transportAdapter.sendMessage(sender, { text: 'I have not saved your document. Secure PIN access could not be started. Please try again later.' });
                return await inboundResponse(JSON.stringify({ success: true, handled: 'vault-upload-blocked', reason: challenge.code || 'PIN_CHALLENGE_UNAVAILABLE' }), { headers: { 'Content-Type': 'application/json' } });
              }
              const base = env?.MRAI_PUBLIC_URL || 'https://mr-everything.busanigama.workers.dev';
              const link = new URL('/vault/pin', base);
              link.searchParams.set('purpose', purpose);
              link.hash = challenge.token;
              await transportAdapter.sendMessage(sender, { text: (purpose === 'SETUP'
                ? 'Before I can save your private document, set a six-digit Vault PIN on this secure page.'
                : 'Before I can save your private document, unlock your Vault on this secure page.') +
                '\n' + link.toString() + '\nThen send the document again.' });
              return await inboundResponse(JSON.stringify({ success: true, handled: 'vault-upload-requires-pin', purpose }), { headers: { 'Content-Type': 'application/json' } });
            }
            const vaultStore = createEncryptedVaultStore({
              db: env.DB, bucket: env.MRAI_VAULT_BUCKET,
              encryptionSecret: env.VAULT_DATA_ENCRYPTION_KEY
            });
            const uploaded = await saveWhatsAppDocumentToVault({
              vaultStore, actorId: sender, media: greenMessage.media
            });
            if (!uploaded.ok) {
              const message = uploaded.code === 'VAULT_DOCUMENT_TOO_LARGE'
                ? 'That document is larger than 10 MB. I have not saved it.'
                : uploaded.code === 'VAULT_DOCUMENT_FORMAT_UNSUPPORTED'
                  ? 'I can securely store PDF, DOC, DOCX, JPG, JPEG and PNG files.'
                  : 'I could not safely save that document to your encrypted Vault. Nothing was added.';
              await transportAdapter.sendMessage(sender, { text: message });
              return await inboundResponse(JSON.stringify({ success: true, handled: 'vault-upload-failed', reason: uploaded.code }), { headers: { 'Content-Type': 'application/json' } });
            }
            const profile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
            const pendingDocuments = Array.isArray(profile.pendingDocuments) ? profile.pendingDocuments : [];
            pendingDocuments.push({
              vaultItemId: uploaded.item.itemId,
              storage: 'ENCRYPTED_MRAI_VAULT',
              classification: 'UNCLASSIFIED_BY_USER'
            });
            await sessionEngine.onboardingEngine.saveUserProfile(sender, { pendingDocuments });
            const intakeSession = await sessionEngine.getSession(sender);
            intakeSession.pendingDocumentIntake = { vaultItemId: uploaded.item.itemId, recordedAt: Date.now() };
            await sessionEngine.saveSession(sender, intakeSession);
            messageText = [
              'The user uploaded a private document and it has been stored in their encrypted, owner-scoped mrAI Vault.',
              'Document reference: ' + uploaded.item.itemId,
              'The file name and descriptive metadata remain encrypted in the Vault.',
              'No document content has been extracted or interpreted.',
              'Ask what the user wants to do with this document and what type of document it is.',
              'Do not share, submit, or send it anywhere without a separate explicit approval.'
            ].join(' ');
          } else {
          if (employmentOwnerState.owner !== 'LEGACY') {
            await transportAdapter.sendMessage(sender, { text: 'I can’t safely accept this document into the existing CV workflow while its saved-state owner is unavailable or being transferred. The file has not been saved to that workflow.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-owner-not-legacy', status: employmentOwnerState.owner }), { headers: { 'Content-Type': 'application/json' } });
          }
          const cvPinGuard = sessionEngine.vaultPinGuard;
          if (!cvPinGuard || !(await cvPinGuard.isUnlocked(sender))) {
            if (!cvPinGuard) {
              await transportAdapter.sendMessage(sender, { text: 'Secure document access is unavailable. I have not saved your CV. Please try again later.' });
              return await inboundResponse(JSON.stringify({ success: true, handled: 'cv-upload-blocked', reason: 'VAULT_PIN_UNAVAILABLE' }), { headers: { 'Content-Type': 'application/json' } });
            }
            const configured = await cvPinGuard.isConfigured(sender);
            const purpose = configured ? 'UNLOCK' : 'SETUP';
            const challenge = await cvPinGuard.issueChallenge(sender, purpose);
            if (!challenge.ok) {
              await transportAdapter.sendMessage(sender, { text: 'I have not saved your CV. Secure PIN access could not be started. Please try again later.' });
              return await inboundResponse(JSON.stringify({ success: true, handled: 'cv-upload-blocked', reason: challenge.code || 'PIN_CHALLENGE_UNAVAILABLE' }), { headers: { 'Content-Type': 'application/json' } });
            }
            const base = env?.MRAI_PUBLIC_URL || 'https://mr-everything.busanigama.workers.dev';
            const link = new URL('/vault/pin', base);
            link.searchParams.set('purpose', purpose);
            link.hash = challenge.token;
            await transportAdapter.sendMessage(sender, { text: (purpose === 'SETUP'
              ? 'Before I can receive your CV, set a six-digit Vault PIN on this secure page.'
              : 'Before I can receive your CV, unlock your Vault on this secure page.') +
              '\\n' + link.toString() + '\nThen send your CV again.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'cv-upload-requires-pin', purpose }), { headers: { 'Content-Type': 'application/json' } });
          }
          const cvVaultStore = getEncryptedUserVault(env);
          if (!cvVaultStore) {
            await transportAdapter.sendMessage(sender, { text: 'Your encrypted CV Vault is unavailable. I have not saved the CV. Please try again later.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'cv-upload-blocked', reason: 'VAULT_NOT_CONFIGURED' }), { headers: { 'Content-Type': 'application/json' } });
          }
          const stored = await saveJobResume(env, greenMessage.media, sender, globalThis.fetch, cvVaultStore, inboundMessageId);
          if (!stored.success) {
            const reason = stored.status === 'RESUME_TOO_LARGE'
              ? 'That document is too large. Please send a file smaller than 10 MB.'
              : stored.status === 'RESUME_PASSWORD_PROTECTED'
                ? 'This Word document appears to be encrypted or password-protected. Please remove the password protection and resend it. I have not tried to bypass its protection.'
                : stored.status === 'RESUME_FILE_INVALID'
                  ? 'I could not validate the file. Please export it again as a genuine PDF, DOC or DOCX and resend.'
                  : 'I could not safely save that document. Please try again.';
            await transportAdapter.sendMessage(sender, { text: reason });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'document-upload-failed', reason: stored.status }), { headers: { 'Content-Type': 'application/json' } });
          }
          const profile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
          const pendingDocuments = Array.isArray(profile.pendingDocuments) ? profile.pendingDocuments : [];
          pendingDocuments.push({
            objectKey: stored.key, fileName: stored.fileName, contentType: stored.contentType,
            size: stored.size, receivedAt: Date.now(), extractedText: stored.extractedText || '',
            suggestedClassification: stored.classification || null, classificationConfidence: stored.confidence || 'none',
            classificationReason: stored.reason || '', extractionMethod: stored.extractionMethod || 'none'
          });
          await sessionEngine.onboardingEngine.saveUserProfile(sender, { pendingDocuments });
          const intakeSession = await sessionEngine.getSession(sender);
          intakeSession.pendingDocumentIntake = { objectKey: stored.key, fileName: stored.fileName, contentType: stored.contentType };
          if (profile.name) intakeSession.onboardingStep = 'ONBOARDING_COMPLETED';
          await sessionEngine.saveSession(sender, intakeSession);
          const jobCvCoordinator = getEmploymentCoreRuntime().jobSeekerOnboarding;
          const jobCvState = await jobCvCoordinator.getOnboardingState(sender);
          const awaitingExistingCv = jobCvState.step === 'AWAITING_CV_UPLOAD';
          const awaitingCvReplacement = awaitingExistingCv && jobCvState.data?.cvReplacementPending === true;
          if (awaitingExistingCv) {
            jobCvState.step = 'AWAITING_CV_CONFIRMATION';
            jobCvState.data ||= {};
            jobCvState.data.pendingCvDocument = {
              objectKey: stored.key, fileName: stored.fileName,
              classificationSuggestion: stored.classification || null,
              extractedTextAvailable: !!stored.extractedText,
              replacement: awaitingCvReplacement
            };
            await jobCvCoordinator.saveOnboardingState(sender, jobCvState);
          }
          // The attachment is stored privately as an inbound payload, but it is
          // not a structured approval or provider callback. Route its meaning
          // through the same AI front door as every other user request.
          messageText = [
            'The user uploaded a private document.',
            'File name: ' + stored.fileName,
            'Detected document type: ' + (stored.classification || 'unknown'),
            'Detection confidence: ' + (stored.confidence || 'none'),
            'Readable text extracted: ' + (stored.extractedText ? 'yes' : 'no'),
            awaitingExistingCv ? 'A saved CV-upload journey is awaiting document confirmation.' : 'Ask the user to classify the document before importing or sharing any extracted details.'
          ].join(' ');
          }
        }
        if (greenMessage?.media) {
          const ownerSession = await sessionEngine.getSession(sender);
          if (ownerSession.restaurantMenuStep !== 'ITEMS') {
            messageText = 'The user uploaded an image. It was not uploaded during an active restaurant-menu setup. Ask what they want help doing with the image. Do not extract, publish, order, or change anything.';
          } else {
            const extracted = await extractRestaurantMenuFromImage(env, { ...greenMessage.media, eventId: inboundMessageId });
            if (!extracted.ok) {
              messageText = 'The user uploaded an image during restaurant-menu setup, but menu extraction failed: ' +
                String(extracted.reason || 'image could not be read') +
                '. Explain that nothing was added and ask whether they want to retry with a clearer image.';
            } else {
              messageText = 'The user uploaded a restaurant menu image during the active menu-items step. Extracted menu text for review: ' + extracted.text +
                '. Treat this as an unconfirmed draft. Do not publish or change the live menu without the exact menu-review approval.';
            }
          }
        }
        // Every natural-language message is interpreted by the same AI front door.
        // No phrase recogniser may select, suppress, or authorise a destination.
        const incomingForIntent = String(messageText || '').trim();
        let frontDoorInterpretation = null;
        let frontDoorAiFailure = null;
        let hasDurableEmploymentCandidate = false;
        const savedEmploymentCoordinator = env?.USERS_KV
          ? getEmploymentCoreRuntime().jobSeekerOnboarding
          : null;
        const savedEmploymentState = savedEmploymentCoordinator && sender && employmentOwnerState.owner === 'LEGACY'
          ? await savedEmploymentCoordinator.getOnboardingState(sender)
          : null;
        // Expose every active WhatsApp journey to the same intent front door.
        // This context is descriptive only; it never authorises a write or approval.
        const savedWhatsAppSession = sender ? await sessionEngine.getSession(sender) : {};

        // Employer follow-up questions live in the candidate's durable D1 profile,
        // not necessarily in the short-lived WhatsApp session. Load the exact
        // outstanding question before intent classification so unrelated requests
        // cannot be mistaken for its answer.
        let pendingEmployerQuestionContext = null;
        if (env?.DB?.prepare && sender) {
          try {
            const pendingResult = await getEmploymentCoreRuntime().getPendingEmploymentApplicationQuestions(sender);
            if (pendingResult.pending) {
              const question = pendingResult.pending.questions[pendingResult.pending.index];
              pendingEmployerQuestionContext = {
                applicationId: pendingResult.pending.applicationId,
                vacancy: pendingResult.pending.title || null,
                currentQuestion: question?.label || question?.text || question?.fieldName || 'Employer question',
                step: pendingResult.pending.index || 0
              };
            }
          } catch (error) {
            console.warn('[employment-screening] pending question context unavailable:', error?.message || 'unknown error');
          }
        }

        // Application-pack screening answers are stored in KV, independently
        // from the D1 Lever follow-up queue. Load the exact pending question
        // before classification so a new request cannot be mistaken for an answer.
        let pendingApplicationPackQuestionContext = null;
        if (env?.USERS_KV?.get && sender) {
          try {
            const phoneKey = String(sender).replace(/[^0-9]/g, '');
            const activeRef = await env.USERS_KV.get(`employment_application_pack_active:${phoneKey}`);
            if (activeRef) {
              const raw = await env.USERS_KV.get(`employment_application_pack:${phoneKey}:${String(activeRef).toUpperCase()}`);
              const record = raw ? JSON.parse(raw) : null;
              pendingApplicationPackQuestionContext = getPendingApplicationPackQuestionContext(record, activeRef);
            }
          } catch (error) {
            console.warn('[employment-application-pack] pending question context unavailable:', error?.message || 'unknown error');
          }
        }

        // Build a registry of every active journey, not a first-match chain.
        // A completed employment profile can still have an open CV review queue,
        // and durable employer/application questions can coexist with session work.
        const s = savedWhatsAppSession || {};
        let coreActiveEmploymentJourneyContext = null;
        if (['TRANSFER_PENDING','CORE'].includes(employmentOwnerState.owner) &&
            !buttonPayload && !locationObj) {
          employmentOwnerState = {owner:'UNAVAILABLE'};
          try {
            if (env?.CORE_V2_WHATSAPP_ENABLED !== 'true' || env?.APP_ENV === 'preview' ||
                env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true' || !env?.CORE_DB?.prepare ||
                !senderLock || !inboundEventClaim?.token || !inboundMessageId) {
              throw new Error('CORE_EMPLOYMENT_CONTEXT_CONFIGURATION_UNAVAILABLE');
            }
            const coreContextBridge = createWorkerCoreBridge({
              env,senderLock,senderPhoneNumber:normalizeVerifiedWhatsAppSender(sender),
              executionService:null,capabilityAdapters:{},modalityAdapters:{},previewOnly:false
            });
            const recovered = await coreContextBridge.recoverEmploymentOwnerState(Date.now());
            if (!recovered?.ok) throw new Error(recovered?.code || 'EMPLOYMENT_HANDOVER_RECOVERY_PENDING');
            const ownerResponse = await senderLock.stub.fetch('https://user-passport-do/employment-owner/status',{
              method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({lockToken:senderLock.token,lockFence:senderLock.fence})
            });
            const ownerResult = ownerResponse.ok ? await ownerResponse.json() : null;
            if (ownerResult?.ok !== true || !['LEGACY','CORE'].includes(ownerResult.owner) ||
                !Number.isSafeInteger(ownerResult.version)) {
              throw new Error('EMPLOYMENT_OWNER_STATUS_UNAVAILABLE');
            }
            employmentOwnerState = ownerResult;
            if (ownerResult.owner !== 'CORE') {
              frontDoorAiFailure = 'EMPLOYMENT_HANDOVER_RECOVERED_TO_LEGACY_RETRY_NEXT_MESSAGE';
            } else {
              const identity = await coreContextBridge.resolveActor({
                provider:providerType,eventId:inboundMessageId,
                workerClaimToken:inboundEventClaim.token,senderAddress:sender
              });
              if (!identity?.ok) throw new Error(identity?.code || 'CORE_EMPLOYMENT_IDENTITY_UNAVAILABLE');
              const activeContext = await coreContextBridge.getActiveEmploymentJourneyContext({
                actorId:identity.actorId
              });
              if (!activeContext?.ok) throw new Error(activeContext?.code || 'CORE_EMPLOYMENT_CONTEXT_UNAVAILABLE');
              coreActiveEmploymentJourneyContext = activeContext.context || null;
            }
          } catch (error) {
            employmentOwnerState = {owner:'UNAVAILABLE'};
            frontDoorAiFailure = 'CORE_EMPLOYMENT_JOURNEY_CONTEXT_UNAVAILABLE';
            console.warn('[employment-owner] Core journey context or handover recovery unavailable; free text will fail closed:',
              error?.message || 'unknown');
          }
        }
        const activeJourneyContexts = [];
        if (coreActiveEmploymentJourneyContext) activeJourneyContexts.push(coreActiveEmploymentJourneyContext);
        if (s.pendingDocumentIntake?.vaultItemId && Number.isFinite(Number(s.pendingDocumentIntake.recordedAt)) && Date.now() - Number(s.pendingDocumentIntake.recordedAt) <= 24 * 60 * 60 * 1000) {
          activeJourneyContexts.push({
            type: 'private-encrypted-vault-document',
            journeyLabel: 'Recently uploaded private Vault document',
            currentQuestion: 'The user has a document stored in their encrypted personal Vault. Exact Vault item reference: ' +
              String(s.pendingDocumentIntake.vaultItemId).slice(0, 180) +
              '. The file contents have not been read. If the user asks to link this document to professional work, use this exact vault item reference. Linking does not share or submit the file.'
          });
        }
        if (s.onboardingStep && s.onboardingStep !== 'ONBOARDING_COMPLETED') {
          const onboardingQuestions = {
            ONBOARDING_AWAITING_NAME: 'What name should mrAI use for the user profile?',
            ONBOARDING_AWAITING_LOCATION: 'What suburb and city should be saved as the user profile location? A WhatsApp location pin is also accepted.',
            ONBOARDING_OPTIONAL_PREFS: 'Share optional profile preferences, or explicitly skip.',
            ONBOARDING_AWAITING_PREF_TEXT: 'Share optional profile preferences, or explicitly skip.'
          };
          activeJourneyContexts.push({
            type: 'user-onboarding',
            journeyLabel: 'mrAI profile setup',
            currentQuestion: onboardingQuestions[s.onboardingStep] || 'Complete the current mrAI profile-setup question.',
            answerContract: { type: 'free_text' },
            step: s.onboardingStep
          });
        }
        if (Array.isArray(s.lastOptions) && s.lastOptions.length) {
          const count = Math.min(s.lastOptions.length, 9);
          activeJourneyContexts.push({
            type: 'whatsapp-last-options-selection',
            journeyLabel: 'Previously displayed WhatsApp options',
            currentQuestion: 'The previous mrAI message displayed a numbered list of selectable options. A reply containing exactly one displayed number selects that option; any other message may be a new request.',
            answerContract: { type: 'choice', values: Array.from({ length: count }, (_, index) => String(index + 1)) },
            step: 'SELECT_DISPLAYED_OPTION'
          });
        }
        // Business-operation clarification is short-lived. Expire it before it
        // can compete with a later checkout or approval response.
        if (s.pendingBusinessOperationClarification) {
          if (!isPendingBusinessOperationClarificationFresh(s.pendingBusinessOperationClarification)) {
            delete s.pendingBusinessOperationClarification;
            await sessionEngine.saveSession(sender, s);
          }
        }
        if (savedEmploymentState && savedEmploymentState.step !== 'COMPLETED' && !savedEmploymentState.isPaused) {
          activeJourneyContexts.push({
            type: 'employment', step: savedEmploymentState.step,
            journeyLabel: savedEmploymentState.data?.targetRole
              ? String(savedEmploymentState.data.targetRole) + ' interview'
              : 'Job-seeker interview',
            currentQuestion: getActiveEmploymentQuestion(savedEmploymentState),
            answerContract: getJobSeekerAnswerContract(savedEmploymentState.step),
            knownFields: Object.keys(savedEmploymentState.data || {})
          });
        }
        const cvReviewQueue = savedEmploymentState?.data?.cvReviewQueue;
        if (cvReviewQueue?.status === 'ACTIVE') {
          const code = cvReviewQueue.items?.[Number(cvReviewQueue.index || 0)];
          activeJourneyContexts.push({
            type: cvReviewQueue.awaitingEdit ? 'cv-review-correction' : 'cv-review-clarification',
            currentQuestion: code ? getCvClarificationQuestion(code) : 'CV review clarification',
            step: Number(cvReviewQueue.index || 0)
          });
        }
        if (pendingApplicationPackQuestionContext) activeJourneyContexts.push({
          type: pendingApplicationPackQuestionContext.mode === 'correction'
            ? 'application-pack-answer-correction' : 'application-pack-screening-questions',
          applicationRef: pendingApplicationPackQuestionContext.applicationRef,
          journeyLabel: pendingApplicationPackQuestionContext.journeyLabel || 'application pack',
          currentQuestion: pendingApplicationPackQuestionContext.currentQuestion,
          answerContract: { type: 'free_text' },
          step: pendingApplicationPackQuestionContext.step
        });
        if (s.pendingCompositeText) activeJourneyContexts.push({
          type: 'age-verification',
          journeyLabel: 'Age verification',
          currentQuestion: 'The user must provide their own 13-digit South African identity number to complete the pending age check. Do not treat any other message as this answer.',
          answerContract: { type: 'free_text' },
          step: 'AWAITING_RSA_ID'
        });
        if (s.pendingCvDeletion?.objectKey) activeJourneyContexts.push({
          type: 'cv-deletion-approval',
          journeyLabel: 'Saved CV deletion approval',
          currentQuestion: 'The user is reviewing deletion of the exact saved CV named ' + String(s.pendingCvDeletion.fileName || 'saved CV') + '. Delete only if the user explicitly chooses DELETE CV; CANCEL keeps the file.',
          answerContract: { type: 'choice', values: ['DELETE CV', 'CANCEL'] },
          step: 'AWAITING_EXACT_DELETE_APPROVAL'
        });
        if (s.cvAwaiting === true) activeJourneyContexts.push({
          type: 'cv-work-history-follow-up',
          journeyLabel: 'CV work-history follow-up',
          currentQuestion: 'Tell me your work history and practical skills in your own words, or say skip.',
          answerContract: { type: 'free_text' },
          step: 'AWAITING_WORK_HISTORY_AND_SKILLS'
        });
        if (s.pendingDocumentIntake && s.onboardingStep === 'ONBOARDING_COMPLETED') activeJourneyContexts.push({
          type: 'document-intake-classification',
          journeyLabel: 'Private document classification',
          currentQuestion: s.pendingCvProfileDraft
            ? 'A CV was uploaded and extracted details are awaiting confirmation. The user must explicitly confirm adding details or choose to attach the CV only.'
            : 'A private document was uploaded and needs classification as CV, qualification, reference, or other.',
          answerContract: { type: 'choice', values: s.pendingCvProfileDraft
            ? ['CONFIRM CV DETAILS', 'CV ONLY']
            : ['CV', 'QUALIFICATION', 'REFERENCE', 'OTHER'] },
          step: s.pendingCvProfileDraft ? 'CONFIRM_CV_DETAILS' : 'CLASSIFY_DOCUMENT'
        });
        if (s.pendingApplicationPack?.screeningAnswers?.some(item => !item.answer) &&
            !pendingApplicationPackQuestionContext) {
          const pendingQuestion = s.pendingApplicationPack.screeningAnswers.find(item => !item.answer);
          activeJourneyContexts.push({
            type: 'application-pack-screening-questions',
            applicationRef: String(s.pendingApplicationPack.vacancySnapshot?.applicationRef ||
              s.pendingApplicationPack.vacancySnapshot?.vacancyId || '').toUpperCase(),
            journeyLabel: 'application pack',
            currentQuestion: 'Saved application pack. To answer an employer screening question, explicitly name its question number and provide the answer. A bare yes/no is not an answer to this pack. First unanswered question: ' + String(pendingQuestion?.question || 'not supplied'),
            step: Number(pendingQuestion?.index || 0)
          });
        }
        if (s.pendingApplicationPack &&
            !s.pendingApplicationPack.screeningAnswers?.some(item => !item.answer) &&
            !pendingApplicationPackQuestionContext) activeJourneyContexts.push({
          type: 'application-pack-management',
          journeyLabel: 'Saved application pack',
          currentQuestion: 'A saved application pack is available for review. The user may ask to show its questions or explicitly discard the pack.',
          answerContract: { type: 'choice', values: ['SHOW APPLICATION QUESTIONS', 'CANCEL PACK', 'DISCARD APPLICATION PACK'] },
          step: 'PACK_REVIEW'
        });
        if (pendingEmployerQuestionContext) activeJourneyContexts.push({
          type: 'employer-screening-questions',
          journeyLabel: 'Employer screening questions',
          vacancy: pendingEmployerQuestionContext.vacancy,
          currentQuestion: pendingEmployerQuestionContext.currentQuestion,
          answerContract: { type: 'free_text' },
          step: pendingEmployerQuestionContext.step
        });
        if ((Array.isArray(s.cart) && s.cart.length > 0) || s.deliveryQuote || s.transactionId ||
            /^STATE_(?:CART|AWAITING|CHECKOUT)/i.test(String(s.step || ''))) {
          activeJourneyContexts.push({
            type: 'food-order-checkout',
            currentQuestion: `The food order is currently at checkout step ${String(s.step || 'unknown')}. Determine whether the latest message answers that step or starts a separate request; do not alter the saved basket or payment state for a separate request.`,
            answerContract: { type: 'free_text' },
            step: s.step || null,
            itemCount: Array.isArray(s.cart) ? s.cart.length : 0,
            transactionPending: !!s.transactionId
          });
        }
        if (s.heavyweightJourney?.destinationId) activeJourneyContexts.push({
          type: 'rulebook-preparation',
          journeyLabel: s.heavyweightJourney.destinationLabel || s.heavyweightJourney.destinationId,
          currentQuestion: 'A guided preparation journey is active. Answer only the current preparation question, ask for help with that question, or explicitly pause it. A separate request must not be consumed as an answer.',
          answerContract: { type: 'free_text' },
          destination: s.heavyweightJourney.destinationLabel || s.heavyweightJourney.destinationId,
          step: s.heavyweightJourney.stepIndex || 0, knownFields: Object.keys(s.heavyweightJourney.answers || {})
        });
        if (s.parkedHeavyweightJourney?.destinationId) activeJourneyContexts.push({
          type: 'rulebook-preparation',
          journeyLabel: s.parkedHeavyweightJourney.destinationLabel || s.parkedHeavyweightJourney.destinationId,
          currentQuestion: 'A guided preparation journey is paused. The user may explicitly resume it or leave it paused.',
          answerContract: { type: 'choice', values: ['continue', 'resume', 'cancel', 'stop'] },
          destination: s.parkedHeavyweightJourney.destinationLabel || s.parkedHeavyweightJourney.destinationId,
          step: 'PAUSED'
        });
        if (s.flow?.rb) activeJourneyContexts.push({
          type: 'rulebook-flow',
          journeyLabel: String(s.flow.rb || 'Rule Book') + ' preparation',
          currentQuestion: 'A Rule Book preparation journey is active. Treat the message as an answer only when it supplies the current question; a separate request must not be consumed as an answer.',
          answerContract: { type: 'free_text' },
          ruleBook: s.flow.rb, step: s.flow.step || 0,
          problem: s.flow.problem || null, knownFields: Object.keys(s.flow.answers || {})
        });
        if (s.pendingLeverQuestions?.applicationId && !pendingEmployerQuestionContext) {
          const q = s.pendingLeverQuestions.questions?.[s.pendingLeverQuestions.index || 0];
          activeJourneyContexts.push({
            type: 'employer-screening-questions',
            journeyLabel: 'Employer screening questions',
            vacancy: s.pendingLeverQuestions.title || null,
            currentQuestion: q?.label || q?.text || null,
            answerContract: { type: 'free_text' },
            step: s.pendingLeverQuestions.index || 0
          });
        }
        if (s.workspaceDraft) activeJourneyContexts.push({ type: 'google-workspace-draft', journeyLabel: 'Google Workspace draft', currentQuestion: `Your Google Workspace ${String(s.workspaceDraft.kind || 'task')} draft is at the ${String(s.workspaceDraft.step || 'current')} step. Treat this message as an answer only if it supplies that step's requested information; otherwise it may be a new request.`, answerContract: { type: 'free_text' }, service: s.workspaceDraft.kind || null, step: s.workspaceDraft.step || null });
        if (s.universalEmailDraft) activeJourneyContexts.push({ type: 'google-email-draft', journeyLabel: 'Google email draft', currentQuestion: `Your Google email draft is at the ${String(s.universalEmailDraft.step || 'current')} step. Treat this message as an answer only if it supplies that step's requested information; otherwise it may be a new request.`, answerContract: { type: 'free_text' }, step: s.universalEmailDraft.step || null });
        if (s.driveManagementDraft?.step === 'folderSelect' && Array.isArray(s.driveManagementDraft.folders)) {
          const count = Math.min(s.driveManagementDraft.folders.length, 10);
          activeJourneyContexts.push({
            type: 'google-drive-management-folder-selection',
            journeyLabel: 'Google Drive destination folder selection',
            currentQuestion: 'You were shown a numbered list of destination folders for the selected Drive file. A reply containing exactly one displayed number selects that folder.',
            answerContract: { type: 'choice', values: Array.from({ length: count }, (_, index) => String(index + 1)) },
            step: 'SELECT_DESTINATION_FOLDER'
          });
        } else if (s.driveManagementDraft) {
          activeJourneyContexts.push({ type: 'google-drive-management', journeyLabel: 'Google Drive management draft', currentQuestion: `Your Google Drive ${String(s.driveManagementDraft.mode || 'management')} task is at the ${String(s.driveManagementDraft.step || 'current')} step. Treat this message as an answer only if it supplies that step's requested information; otherwise it may be a new request.`, answerContract: { type: 'free_text' }, action: s.driveManagementDraft.mode || null, step: s.driveManagementDraft.step || null });
        }
        if (s.driveBrowseDraft?.step === 'folderSelect' && Array.isArray(s.driveBrowseDraft.folders)) {
          const count = Math.min(s.driveBrowseDraft.folders.length, 10);
          activeJourneyContexts.push({
            type: 'google-drive-browse-folder-selection',
            journeyLabel: 'Google Drive folder selection',
            currentQuestion: 'You were shown a numbered list of Google Drive folders. A reply containing exactly one displayed number selects that folder.',
            answerContract: { type: 'choice', values: Array.from({ length: count }, (_, index) => String(index + 1)) },
            step: 'SELECT_FOLDER'
          });
        } else if (s.driveBrowseDraft) {
          activeJourneyContexts.push({ type: 'google-drive-browse', journeyLabel: 'Google Drive browse task', currentQuestion: `Your Google Drive browse task is at the ${String(s.driveBrowseDraft.step || 'current')} step. Treat this message as an answer only if it supplies that step's requested information; otherwise it may be a new request.`, answerContract: { type: 'free_text' }, step: s.driveBrowseDraft.step || null });
        }
        if (s.driveManagementDraft?.step !== 'folderSelect' &&
            s.driveBrowseDraft?.step !== 'folderSelect' &&
            Array.isArray(s.driveFileResults?.files) && s.driveFileResults.files.length) {
          const count = Math.min(s.driveFileResults.files.length, 10);
          activeJourneyContexts.push({
            type: 'google-drive-file-selection',
            journeyLabel: 'Google Drive file selection',
            currentQuestion: 'You were shown a numbered list of Google Drive files. A reply containing exactly one displayed number selects that file; any other message may be a new request.',
            answerContract: { type: 'choice', values: Array.from({ length: count }, (_, index) => String(index + 1)) },
            step: 'SELECT_FILE'
          });
        }
        if (Array.isArray(s.gmailInboxResults?.messages) && s.gmailInboxResults.messages.length) {
          const count = Math.min(s.gmailInboxResults.messages.length, 10);
          activeJourneyContexts.push({
            type: 'google-gmail-message-selection',
            journeyLabel: 'Gmail message selection',
            currentQuestion: 'You were shown a numbered list of Gmail messages. A reply containing exactly one displayed number selects that message; any other message may be a new request.',
            answerContract: { type: 'choice', values: Array.from({ length: count }, (_, index) => String(index + 1)) },
            step: 'SELECT_MESSAGE'
          });
        }
        if (s.driveFolderDraft) activeJourneyContexts.push({ type: 'google-drive-folder-create', journeyLabel: 'Google Drive folder creation', currentQuestion: `Your Google Drive folder creation is at the ${String(s.driveFolderDraft.step || 'name')} step. Supply the requested folder detail, or start a new request.`, answerContract: { type: 'free_text' }, step: s.driveFolderDraft.step || null });
        if (s.driveWriteDraft) activeJourneyContexts.push({ type: 'google-drive-file-create', journeyLabel: 'Google Drive file creation', currentQuestion: `Your Google Drive file creation is at the ${String(s.driveWriteDraft.step || 'current')} step. Supply the requested file detail, or start a new request.`, answerContract: { type: 'free_text' }, step: s.driveWriteDraft.step || null });
        if (s.employerRegistrationDraft) activeJourneyContexts.push({ type: 'employer-registration', journeyLabel: 'Employer registration', currentQuestion: `Your employer registration is at the ${String(s.employerRegistrationDraft.step || 'current')} step. Supply the requested registration detail, or start a new request.`, answerContract: { type: 'free_text' }, step: s.employerRegistrationDraft.step || null });
        if (s.googleDocDraft) activeJourneyContexts.push({ type: 'google-doc-draft', journeyLabel: 'Google Docs draft', currentQuestion: `Your Google Docs draft is awaiting ${String(s.googleDocDraft.step || 'the next detail')}. Treat this message as an answer only if it supplies that detail; otherwise it may be a new request.`, answerContract: { type: 'free_text' }, step: s.googleDocDraft.step || null });
        if (s.pendingUniversalExecution) activeJourneyContexts.push({
          type: 'google-workspace-approval',
          journeyLabel: 'Google Workspace action approval',
          currentQuestion: `A prepared ${String(s.pendingUniversalExecution.service || 'Google Workspace')} action (${String(s.pendingUniversalExecution.action || 'prepared action')}) is awaiting approval. Reply YES to approve this exact preview, NO to cancel, or RETRY only if mrAI has marked its outcome uncertain.`,
          answerContract: { type: 'choice', values: ['YES', 'NO', 'RETRY'] },
          step: 'EXACT_ACTION_APPROVAL'
        });
        if (s.pendingAgentExecution) activeJourneyContexts.push({
          type: 'submission-approval',
          journeyLabel: 'Prepared submission approval',
          currentQuestion: `A prepared ${String(s.pendingAgentExecution.destinationId || 'service')} submission is awaiting your explicit instruction. Reply SUBMIT to approve this exact prepared pack, CANCEL to cancel, or STATUS to check its state.`,
          answerContract: { type: 'choice', values: ['SUBMIT', 'CANCEL', 'STATUS'] },
          step: 'EXACT_SUBMISSION_APPROVAL'
        });
        if (s.employerRegistrationDraft) activeJourneyContexts.push({ type: 'employer-registration', step: s.employerRegistrationDraft.step || null });
        if (s.pendingOrchestration?.tasks?.length) activeJourneyContexts.push({
          type: 'multi-task-orchestration',
          journeyLabel: 'Saved mrAI task list',
          currentQuestion: 'You have a saved mrAI task list. Treat a task number or an explicit task-list control such as pause, restart, or cancel as an answer to this task-list question only. A separate service request must start a new request and must not be consumed as a task selection.',
          answerContract: { type: 'free_text' },
          step: s.pendingOrchestration.step || 'TASK_SELECTION'
        });
        if (s.pendingDestinationClarification) activeJourneyContexts.push({
          type: 'destination-clarification',
          journeyLabel: 'Saved task destination selection',
          currentQuestion: 'Choose one of the displayed verified destinations for this saved task, or cancel. A different request must be treated as a new request.',
          answerContract: {
            type: 'choice',
            values: (s.pendingDestinationClarification.candidates || []).flatMap((candidate, index) =>
              [String(index + 1), String(candidate.label || '')].filter(Boolean)
            ).concat(['cancel', 'stop', 'never mind'])
          },
          step: 'SELECT_DESTINATION'
        });
        const savedBlockedOperations = Array.isArray(s.blockedOperations)
          ? s.blockedOperations.filter(operation =>
              operation?.status === 'BLOCKED' ||
              (operation?.status === 'CLAIMED' && Number(operation.leaseUntil || 0) <= Date.now()))
          : [];
        for (const operation of savedBlockedOperations) {
          if (operation.stage === 'SELECT_BRANCH' &&
              s.pendingPublicBranchSelection?.operationId === operation.id) {
            const candidates = Array.isArray(s.pendingPublicBranchSelection.candidates)
              ? s.pendingPublicBranchSelection.candidates : [];
            activeJourneyContexts.push({
              type: 'public-restaurant-branch-selection',
              selector: operation.brandName || operation.label || operation.id,
              journeyLabel: operation.label || operation.brandName || 'restaurant branch selection',
              currentQuestion: 'The customer must choose one of the listed verified ordering-page candidates. Accept only one of the displayed candidate numbers.',
              step: 'SELECT_BRANCH',
              answerContract: {
                type: 'choice',
                values: candidates.slice(0, 5).map((_candidate, index) => String(index + 1))
              }
            });
            continue;
          }
          const expired = Number(operation.expiresAt || 0) > 0 && Number(operation.expiresAt) <= Date.now();
          activeJourneyContexts.push({
            type: expired ? 'blocked-operation-expiry-confirmation' : 'blocked-operation-recovery',
            selector: operation.brandName || operation.label || operation.id,
            journeyLabel: operation.label || operation.brandName || operation.kind || 'saved operation',
            currentQuestion: expired
              ? 'This saved operation has expired. Ask the user whether they still want to retry this exact saved operation. Do not execute unless the user explicitly confirms yes.'
              : 'A previously blocked operation is saved. The user may ask to retry or continue it. Resume only this exact saved operation; do not treat the message as a new task.',
            step: operation.stage || (expired ? 'EXPIRED' : 'BLOCKED'),
            answerContract: expired
              ? { type: 'choice', values: ['yes', 'no'], aliases: { yes: ['retry', 'try again', 'continue'] } }
              : { type: 'control', values: ['retry', 'try again', 'continue'] }
          });
        }
        if (s.pendingBusinessOperationClarification) activeJourneyContexts.push({
          type: 'business-operation-clarification',
          journeyLabel: 'business document preparation',
          currentQuestion: 'What would you like to prepare: a general quote, a trades quote, an invoice, or something else?',
          step: 'BUSINESS_OPERATION',
          answerContract: { type: 'choice', values: ['quote', 'trades_quote', 'invoice', 'other', 'cancel'] }
        });
        if (s.restaurantMenuStep) {
          const menuStep = String(s.restaurantMenuStep);
          const menuChoices = menuStep === 'AUTH' ? ['YES', 'NO', 'CANCEL']
            : menuStep === 'REVIEW' ? ['YES', 'UPDATE', 'CANCEL'] : ['CANCEL'];
          activeJourneyContexts.push({
            type: 'restaurant-menu-setup',
            journeyLabel: 'Restaurant menu owner setup',
            currentQuestion: menuStep === 'AUTH'
              ? 'Confirm whether the user is the owner or authorised manager of the named restaurant.'
              : menuStep === 'REVIEW'
                ? 'A restaurant menu preview is awaiting explicit publication confirmation or a correction request.'
                : menuStep === 'ADDRESS' || menuStep === 'ADDRESS_ONLY'
                  ? 'Provide the full restaurant pickup address requested in the current setup step.'
                  : menuStep === 'ITEMS'
                    ? 'Provide the menu items and their prices, one per line, for review.'
                    : 'Provide the restaurant name requested for setup.',
            answerContract: ['AUTH', 'REVIEW'].includes(menuStep)
              ? { type: 'choice', values: menuChoices }
              : { type: 'free_text' },
            step: menuStep
          });
        }
        if (s.pendingPublicRestaurantBrand) activeJourneyContexts.push({
          type: 'restaurant-area-selection',
          brand: s.pendingPublicRestaurantBrand,
          journeyLabel: 'restaurant branch location',
          currentQuestion: 'The assistant has just asked which suburb and city to use for the pending restaurant request. Treat a plain location as the answer only when the message contains no separate request.',
          answerContract: { type: 'free_text' }
        });
        if (s.foodRecommendationPending || s.foodRecommendationAwaitingFoodType) activeJourneyContexts.push({
          type: 'food-recommendation',
          journeyLabel: 'Food recommendation',
          currentQuestion: s.foodRecommendationAwaitingFoodType
            ? 'Tell me the type of food you want within the saved budget.'
            : 'Tell me your budget in rand for this food recommendation.',
          answerContract: { type: 'free_text' },
          step: s.foodRecommendationAwaitingFoodType ? 'food-type' : 'budget'
        });
        if (s.businessStep && ['AWAITING_BIZ_NAME', 'AWAITING_BIZ_SERVICES', 'AWAITING_BIZ_REVIEW'].includes(s.businessStep)) {
          activeJourneyContexts.push({
            type: 'business-agent-setup',
            journeyLabel: 'Business profile setup',
            currentQuestion: s.businessStep === 'AWAITING_BIZ_NAME'
              ? 'Provide the official business name for the business profile.'
              : s.businessStep === 'AWAITING_BIZ_SERVICES'
                ? 'Describe the business products or services and prices.'
                : 'Review the business name and services. Explicitly reply PUBLISH to publish this profile, or CANCEL to discard it.',
            answerContract: s.businessStep === 'AWAITING_BIZ_REVIEW'
              ? { type: 'choice', values: ['PUBLISH', 'CANCEL'] }
              : { type: 'free_text' },
            step: s.businessStep
          });
        }
        const activeJourneyContext = activeJourneyContexts.length === 1
          ? activeJourneyContexts[0]
          : activeJourneyContexts.length > 1
            ? { type: 'multiple-active-journeys', currentQuestion: 'There are multiple unfinished tasks. Do not treat the message as an answer to any one task; identify a new request or ask which task the user wants to continue.' }
            : null;
        // On a fresh job-search request, hydrate any missing WhatsApp onboarding
        // fields from the durable D1 candidate record. KV is the active journey
        // state; D1 is the durable profile source. Existing KV answers win.
        if (savedEmploymentState && env?.DB?.prepare && sender &&
            /\b(job|jobs|work|employment|career|vacanc|cv|resume)\b/i.test(incomingForIntent)) {
          try {
            const phoneNumber = String(sender).replace(/[^0-9]/g, '');
            const candidate = await env.DB.prepare(
              'SELECT profile_json, target_role, location, application_mandate, employer_outreach_consent, consent_version, consent_at FROM employment_candidates WHERE phone_number = ?'
            ).bind(phoneNumber).first();
            if (candidate) {
              hasDurableEmploymentCandidate = true;
              let durableProfile = {};
              try {
                const parsed = JSON.parse(candidate.profile_json || '{}');
                if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) durableProfile = parsed;
              } catch {}
              if (!durableProfile.targetRole && candidate.target_role) durableProfile.targetRole = candidate.target_role;
              if (!durableProfile.locationAndTransport && candidate.location) durableProfile.locationAndTransport = candidate.location;
              durableProfile.applicationMandate = Number(candidate.application_mandate) === 1;
              durableProfile.employerOutreachConsent = Number(candidate.employer_outreach_consent) === 1;
              if (candidate.consent_version) durableProfile.consentVersion = candidate.consent_version;
              if (candidate.consent_at) durableProfile.consentAt = Number(candidate.consent_at);
              savedEmploymentState.data = {
                ...durableProfile,
                ...(savedEmploymentState.data || {})
              };
              const hasStoredKvState = !!(await env.USERS_KV.get(`job_onboard:${sender}`));
              if (!hasStoredKvState) {
                savedEmploymentState.step = savedEmploymentState.data.targetRole
                  ? (savedEmploymentState.data.experienceAndSkills ? 'COMPLETED' : 'EXPERIENCE_SKILLS')
                  : 'TARGET_ROLE';
                savedEmploymentState.isPaused = false;
              }
              await getEmploymentCoreRuntime().jobSeekerOnboarding.saveOnboardingState(sender, savedEmploymentState);
              console.log('[employment-profile] restored durable candidate fields into WhatsApp onboarding state');
            }
          } catch (error) {
            console.warn('[employment-profile] durable profile restore unavailable:', error?.message || 'unknown error');
          }
        }
        // Every typed message, including a numeric reply to a saved result list,
        // passes through the same AI interpretation gate. The saved list is supplied
        // as a state-bound journey so the interpreter can identify the exact owner.
        // Only structured button/list callbacks and provider webhooks bypass this gate.
        if (!buttonPayload && !locationObj && incomingForIntent.length > 0) {
          const intentStartedAt = Date.now();
          if (env?.AI) {
            try {
              frontDoorInterpretation = await classifyMessage(env, incomingForIntent, {
                activeJourney: activeJourneyContext,
                activeJourneys: activeJourneyContexts
              });
              try { await logInterpretation(env?.SESSIONS_KV, sender, incomingForIntent, frontDoorInterpretation); } catch (_) {}
              if (!frontDoorInterpretation?.ok) frontDoorAiFailure = frontDoorInterpretation?.reason || 'AI intent classification unavailable';
            } catch (error) {
              frontDoorAiFailure = error?.message || 'AI intent classification failed';
            }
          } else {
            frontDoorAiFailure = 'AI binding not configured';
          }
          console.log(`[whatsapp-timing] stage=intent provider=${providerType} duration_ms=${Date.now() - intentStartedAt} model_ms=${Number.isFinite(frontDoorInterpretation?.ms) ? frontDoorInterpretation.ms : 'na'} model=${frontDoorInterpretation?.model || 'none'} outcome=${frontDoorInterpretation?.ok ? 'ok' : 'failed'}`);
        }
        const frontDoorRawTasks = frontDoorInterpretation?.ok
          ? frontDoorInterpretation.interpretation.tasks
          : [];
        const frontDoorTasks = frontDoorRawTasks.filter(task => task.confidence >= 0.6);
        // Explicit preview-only Core cutover probe. Production cannot enter this
        // branch: the preview environment, handoff opt-in and no-side-effects
        // markers are mandatory; any failure stops without legacy fallback.
        if (env?.APP_ENV === 'preview' &&
            env?.CORE_V2_PREVIEW_HANDOFF === 'true' &&
            !buttonPayload && !locationObj && incomingForIntent.length > 0) {
          const previewSafe = env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true';
          if (!previewSafe) {
            if (inboundEventClaim?.token && inboundMessageId) {
              await failWhatsAppInboundEvent(env?.DB, providerType, inboundMessageId,
                inboundEventClaim.token, false, 'CORE_PREVIEW_HANDOFF_ENVIRONMENT_GUARD_FAILED');
            }
            return new Response(JSON.stringify({
              success: false, error: 'CORE_PREVIEW_HANDOFF_ENVIRONMENT_GUARD_FAILED'
            }), { status: 503, headers: { 'Content-Type': 'application/json' } });
          }
          if (!frontDoorInterpretation?.ok || !senderLock || !inboundEventClaim?.token ||
              !inboundMessageId || !env?.CORE_DB) {
            const reason = !frontDoorInterpretation?.ok
              ? 'CORE_FRONT_DOOR_INTERPRETATION_UNAVAILABLE'
              : !env?.CORE_DB ? 'CORE_DB_NOT_CONFIGURED'
              : 'CORE_PREVIEW_HANDOFF_TRANSPORT_PROOF_MISSING';
            if (inboundEventClaim?.token && inboundMessageId) {
              await failWhatsAppInboundEvent(env?.DB, providerType, inboundMessageId,
                inboundEventClaim.token, true, reason);
            }
            return new Response(JSON.stringify({ success: false, retry: true, error: reason }), {
              status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' }
            });
          }
          let coreResult;
          try {
            const coreBridge = createWorkerCoreBridge({
              env,
              senderLock,
              senderPhoneNumber: normalizeVerifiedWhatsAppSender(sender),
              executionService: null,
              capabilityAdapters: {},
              modalityAdapters: {},
              previewOnly: true
            });
            coreResult = await coreBridge.handleFrontDoor({
              frontDoorInterpretation,
              messageText: incomingForIntent,
              inputModality: voiceHeard ? 'VOICE_TRANSCRIPT' : 'TEXT',
              provider: providerType,
              eventId: inboundMessageId,
              senderAddress: sender,
              workerClaimToken: inboundEventClaim.token,
              receivedAt: Date.now(),
              now: () => Date.now()
            });
          } catch (error) {
            coreResult = {
              ok: false,
              code: 'CORE_PREVIEW_HANDOFF_UNAVAILABLE',
              retrySafe: true,
              reason: String(error?.message || 'unknown').slice(0, 160)
            };
          }
          if (!coreResult?.ok) {
            const retryable = coreResult?.retrySafe === true;
            const failureRecorded = await failWhatsAppInboundEvent(env?.DB, providerType, inboundMessageId,
              inboundEventClaim.token, retryable, coreResult?.code || 'CORE_PREVIEW_HANDOFF_FAILED');
            if (!failureRecorded) {
              console.error('[whatsapp-inbound] failure outcome not recorded under processing token');
              return new Response(JSON.stringify({
                success: false, retry: true, error: 'INBOUND_EVENT_FAILURE_NOT_CONFIRMED',
                coreHandoff: coreResult
              }), {
                status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' }
              });
            }
            return new Response(JSON.stringify({
              success: false, retry: retryable, coreHandoff: coreResult
            }), {
              status: retryable ? 503 : 200,
              headers: { 'Content-Type': 'application/json', ...(retryable ? { 'Retry-After': '30' } : {}) }
            });
          }
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'core-v2-preview-handoff', coreHandoff: coreResult
          }), { headers: { 'Content-Type': 'application/json' } });
        }

        // Employment ownership is per sender. Existing LEGACY-owned employment
        // journeys must stay on their current writer until a verified handover;
        // CORE-owned employment may enter Core only after the production gate.
        const deliverCoreApplicationPack = async ({
          actorId, idempotencyKey, applicationRef, vacancy, generatedArtifacts, resumesStore
        } = {}) => {
          const assertDeliveryOwnership = async () => {
            if (!senderLock || senderLock.lost) throw new Error('SENDER_LOCK_LOST');
            const verified = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/verify',{
              method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({token:senderLock.token})
            });
            if (!verified.ok) throw new Error('SENDER_LOCK_OWNERSHIP_INVALID');
            const proof = await verified.json();
            if (proof?.fence !== senderLock.fence) {
              senderLock.lost = true;
              throw new Error('SENDER_LOCK_FENCE_MISMATCH');
            }
          };
          if (providerType !== 'GREEN_API' || !senderLock || !env?.USERS_KV?.get ||
              typeof env.USERS_KV.put !== 'function' || typeof resumesStore?.get !== 'function' ||
              typeof actorId !== 'string' || !actorId.trim() ||
              typeof applicationRef !== 'string' || !applicationRef.trim() ||
              typeof idempotencyKey !== 'string' || !idempotencyKey.trim() ||
              !Array.isArray(generatedArtifacts) || !generatedArtifacts.length || generatedArtifacts.length > 4) {
            return { success:false, status:'SECURE_APPLICATION_PACK_DELIVERY_UNAVAILABLE' };
          }
          const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(idempotencyKey));
          const deliveryKey = 'core_application_pack_delivery:' +
            [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
          let state = null;
          const priorRaw = await env.USERS_KV.get(deliveryKey);
          if (priorRaw) {
            try { state = JSON.parse(priorRaw); } catch { return { success:false, status:'DELIVERY_STATE_CORRUPT' }; }
          }
          if (!state) state = { schemaVersion:1, actorId, applicationRef, status:'DELIVERING', artifacts:{} };
          if (state.schemaVersion !== 1 || state.actorId !== actorId ||
              state.applicationRef !== applicationRef || !state.artifacts || typeof state.artifacts !== 'object') {
            return { success:false, status:'DELIVERY_STATE_IDENTITY_MISMATCH' };
          }
          if (state.status === 'DELIVERED' && typeof state.receiptId === 'string') {
            const exactArtifacts = Object.keys(state.artifacts).length === generatedArtifacts.length &&
              generatedArtifacts.every(artifact => {
                const saved = state.artifacts?.[String(artifact?.objectKey || '')];
                return saved?.status === 'SENT' && saved.sha256 === artifact.sha256;
              });
            if (!exactArtifacts) return {success:false,status:'APPLICATION_PACK_ARTIFACT_VERSION_CONFLICT'};
            return { success:true, receiptId:state.receiptId, replay:true };
          }
          const messageIds = [];
          for (const artifact of generatedArtifacts) {
            const objectKey = String(artifact?.objectKey || '');
            const fileName = String(artifact?.fileName || '');
            if (!objectKey.startsWith('employment/application-packs/') ||
                !/^[A-Za-z0-9._-]{1,120}\.pdf$/i.test(fileName) ||
                artifact?.contentType !== 'application/pdf' ||
                !/^[a-f0-9]{64}$/.test(artifact?.sha256 || '') ||
                !Number.isSafeInteger(artifact?.sizeBytes) || artifact.sizeBytes <= 0) {
              return { success:false, status:'APPLICATION_ARTIFACT_INVALID' };
            }
            const prior = state.artifacts[objectKey];
            if (prior && prior.sha256 !== artifact.sha256) {
              return {success:false,status:'APPLICATION_PACK_ARTIFACT_VERSION_CONFLICT'};
            }
            if (prior?.status === 'SENT') {
              if (typeof prior.messageId !== 'string' || !prior.messageId) {
                return {success:false,status:'DELIVERY_STATE_CORRUPT'};
              }
              messageIds.push(prior.messageId);
              continue;
            }
            if (prior?.status === 'SENDING' || prior?.status === 'UNCERTAIN') {
              state.status = 'DELIVERY_UNCERTAIN';
              await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:7*24*60*60});
              return { success:false, status:'DELIVERY_UNCERTAIN' };
            }
            const encoded = await resumesStore.get(objectKey);
            if (typeof encoded !== 'string' || !encoded) {
              return { success:false, status:'APPLICATION_ARTIFACT_NOT_FOUND' };
            }
            let fileBytes;
            try {
              const binary = atob(encoded);
              fileBytes = new Uint8Array(binary.length);
              for (let i=0;i<binary.length;i++) fileBytes[i]=binary.charCodeAt(i);
            } catch (_) { return {success:false,status:'APPLICATION_ARTIFACT_INVALID_BASE64'}; }
            if (fileBytes.length !== artifact.sizeBytes) return {success:false,status:'APPLICATION_ARTIFACT_SIZE_MISMATCH'};
            const fileDigest = await crypto.subtle.digest('SHA-256',fileBytes);
            const actualSha256 = [...new Uint8Array(fileDigest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
            if (actualSha256 !== artifact.sha256) return {success:false,status:'APPLICATION_ARTIFACT_HASH_MISMATCH'};
            const token = [...crypto.getRandomValues(new Uint8Array(32))]
              .map(byte=>byte.toString(16).padStart(2,'0')).join('');
            const downloadRecord = {
              actorId, objectKey, fileName, contentType:'application/pdf',
              sha256:artifact.sha256,sizeBytes:artifact.sizeBytes,
              expiresAt:Date.now()+10*60*1000
            };
            await assertDeliveryOwnership();
            await env.USERS_KV.put('core-application-pack-download:'+token,
              JSON.stringify(downloadRecord),{expirationTtl:10*60});
            state.artifacts[objectKey] = { status:'SENDING', token, fileName, sha256:artifact.sha256 };
            await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:7*24*60*60});
            try {
              await assertDeliveryOwnership();
              const downloadUrl = new URL('/employment/application-pack-download/'+token,request.url).toString();
              const caption = fileName.toLowerCase().includes('cover')
                ? 'Your vacancy-specific cover letter. Review every detail; nothing has been sent to the employer.'
                : 'Your vacancy-specific CV draft. Review every detail; nothing has been sent to the employer.';
              const receipt = await transportAdapter.sendGreenApiFile(sender,downloadUrl,fileName,caption);
              await assertDeliveryOwnership();
              if (receipt?.success !== true || typeof receipt.messageId !== 'string' || !receipt.messageId) {
                state.artifacts[objectKey] = { status:'UNCERTAIN', token, fileName, sha256:artifact.sha256 };
                state.status = 'DELIVERY_UNCERTAIN';
                await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:7*24*60*60});
                return { success:false, status:'DELIVERY_UNCERTAIN' };
              }
              state.artifacts[objectKey] = { status:'SENT', token, fileName, sha256:artifact.sha256, messageId:receipt.messageId };
              await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:7*24*60*60});
              messageIds.push(receipt.messageId);
            } catch (_) {
              try {
                await assertDeliveryOwnership();
                state.artifacts[objectKey] = { status:'UNCERTAIN', token, fileName };
                state.status = 'DELIVERY_UNCERTAIN';
                await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:7*24*60*60});
              } catch {}
              return { success:false, status:'DELIVERY_UNCERTAIN' };
            }
          }
          if (!messageIds.length) return { success:false, status:'APPLICATION_PACK_DELIVERY_EMPTY' };
          state.status = 'DELIVERED';
          state.receiptId = messageIds.join(',');
          state.deliveredAt = Date.now();
          await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:7*24*60*60});
          return { success:true, receiptId:state.receiptId };
        };

        const deliverCoreCandidateCv = async ({ actorId, taskId, cv, cvSha256 } = {}) => {
          if (providerType !== 'GREEN_API' || !senderLock || !env?.USERS_KV?.get ||
              typeof env.USERS_KV.put !== 'function' || typeof taskId !== 'string' ||
              !taskId.trim() || typeof actorId !== 'string' || !actorId.trim() ||
              typeof cv?.text !== 'string' || !cv.text.trim() ||
              !/^[a-f0-9]{64}$/.test(cvSha256 || '')) {
            return { ok:false, code:'CANDIDATE_CV_DELIVERY_UNAVAILABLE' };
          }
          const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(actorId+':'+taskId));
          const deliveryKey = 'core_candidate_cv_delivery:' +
            [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
          let state = null;
          const priorRaw = await env.USERS_KV.get(deliveryKey);
          if (priorRaw) {
            try { state = JSON.parse(priorRaw); } catch { return { ok:false, code:'CANDIDATE_CV_DELIVERY_STATE_CORRUPT' }; }
          }
          if (state && state.cvSha256 !== cvSha256) {
            return { ok:false, code:'CANDIDATE_CV_CONTENT_VERSION_CONFLICT', retrySafe:false };
          }
          if (state?.status === 'DELIVERED' && state.receiptId) {
            return { ok:true, receiptId:state.receiptId, objectKey:state.objectKey, cvSha256, replay:true };
          }
          if (state?.status === 'SENDING' || state?.status === 'UNCERTAIN') {
            return { ok:false, code:'CANDIDATE_CV_DELIVERY_UNCERTAIN', retrySafe:false };
          }
          const resumeStore = getCvStorage(env);
          if (!resumeStore?.put) return { ok:false, code:'CANDIDATE_CV_STORAGE_UNAVAILABLE' };
          let pdfBytes, docxBytes;
          try {
            pdfBytes = renderCvPdf(cv.text);
            docxBytes = renderCvDocx(cv.text);
          } catch (_) {
            return { ok:false, code:'CANDIDATE_CV_RENDER_FAILED' };
          }
          const pdfToken = [...crypto.getRandomValues(new Uint8Array(32))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
          const docxToken = [...crypto.getRandomValues(new Uint8Array(32))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
          const encodeBinary = bytes => {
            let binary = '';
            for (let offset=0;offset<bytes.length;offset+=0x8000) {
              binary += String.fromCharCode(...bytes.subarray(offset,offset+0x8000));
            }
            return btoa(binary);
          };
          const pdfBinary = encodeBinary(pdfBytes);
          const docxBinary = encodeBinary(docxBytes);
          const pdfKey = 'generated-cv/' + pdfToken;
          const docxKey = 'generated-cv-docx/' + docxToken;
          const assertDeliveryOwnership = async () => {
            if (!senderLock || senderLock.lost) throw new Error('SENDER_LOCK_LOST');
            const verified = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/verify',{
              method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({token:senderLock.token})
            });
            if (!verified.ok) throw new Error('SENDER_LOCK_OWNERSHIP_INVALID');
            const proof = await verified.json();
            if (proof?.fence !== senderLock.fence) {
              senderLock.lost = true;
              throw new Error('SENDER_LOCK_FENCE_MISMATCH');
            }
          };
          await assertDeliveryOwnership();
          await resumeStore.put(pdfKey,pdfBinary,{expirationTtl:15552000});
          await resumeStore.put(docxKey,docxBinary,{expirationTtl:15552000});
          state = {schemaVersion:1,actorId,taskId,cvSha256,status:'SENDING',pdfKey,docxKey,pdfToken,docxToken};
          await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:15552000});
          try {
            await assertDeliveryOwnership();
            const pdfReceipt = await transportAdapter.sendGreenApiFile(
              sender,new URL('/employment/cv-download/'+pdfToken,request.url).toString(),
              'mrAI-CV.pdf','Your CV draft is attached for review. It is not approved, shared or submitted.'
            );
            await assertDeliveryOwnership();
            if (pdfReceipt?.success !== true || typeof pdfReceipt.messageId !== 'string' || !pdfReceipt.messageId) {
              throw new Error('CANDIDATE_CV_PDF_RECEIPT_UNCONFIRMED');
            }
            state.pdfMessageId = pdfReceipt.messageId;
            state.pdfSent = true;
            await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:15552000});
            const docxReceipt = await transportAdapter.sendGreenApiFile(
              sender,new URL('/employment/cv-download-docx/'+docxToken,request.url).toString(),
              'mrAI-CV.docx','Editable Word copy of the same CV draft. Review every detail before using it.'
            );
            await assertDeliveryOwnership();
            if (docxReceipt?.success !== true || typeof docxReceipt.messageId !== 'string' || !docxReceipt.messageId) {
              throw new Error('CANDIDATE_CV_DOCX_RECEIPT_UNCONFIRMED');
            }
            state.docxMessageId = docxReceipt.messageId;
            state.status = 'DELIVERED';
            state.receiptId = pdfReceipt.messageId+','+docxReceipt.messageId;
            await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:15552000});
            return {ok:true,receiptId:state.receiptId,objectKey:pdfKey,cvSha256};
          } catch (_) {
            try {
              await assertDeliveryOwnership();
              state.status = 'UNCERTAIN';
              await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:15552000});
            } catch {}
            return {ok:false,code:'CANDIDATE_CV_DELIVERY_UNCERTAIN',retrySafe:false};
          }
        };

        const deliverCoreCandidateCvReviewButton = async ({
          actorId,taskId,cvSha256,approvalButtonId
        } = {}) => {
          if (providerType !== 'GREEN_API' || !senderLock || !env?.USERS_KV?.get ||
              typeof env.USERS_KV.put !== 'function' || typeof actorId !== 'string' ||
              !actorId.trim() || typeof taskId !== 'string' || !taskId.trim() ||
              !/^[a-f0-9]{64}$/.test(cvSha256 || '') ||
              typeof approvalButtonId !== 'string' ||
              !/^core:v1:candidate-cv-approve:[A-Za-z0-9_-]{16,128}$/.test(approvalButtonId)) {
            return {ok:false,code:'CANDIDATE_CV_REVIEW_BUTTON_INPUT_INVALID'};
          }
          const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(actorId+':'+taskId));
          const deliveryKey = 'core_candidate_cv_delivery:' +
            [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('');
          let state;
          try {
            const raw = await env.USERS_KV.get(deliveryKey);
            state = raw ? JSON.parse(raw) : null;
          } catch (_) {
            return {ok:false,code:'CANDIDATE_CV_DELIVERY_STATE_UNAVAILABLE',retrySafe:true};
          }
          if (!state || state.actorId !== actorId || state.taskId !== taskId ||
              state.cvSha256 !== cvSha256 || state.status !== 'DELIVERED') {
            return {ok:false,code:'CANDIDATE_CV_DRAFT_DELIVERY_NOT_CONFIRMED'};
          }
          if (state.reviewButtonId && state.reviewButtonId !== approvalButtonId) {
            return {ok:false,code:'CANDIDATE_CV_REVIEW_BUTTON_VERSION_CONFLICT'};
          }
          if (state.reviewButtonStatus === 'SENT' && state.reviewButtonMessageId) {
            return {ok:true,receiptId:state.reviewButtonMessageId,replay:true};
          }
          if (['SENDING','UNCERTAIN'].includes(state.reviewButtonStatus)) {
            return {ok:false,code:'CANDIDATE_CV_REVIEW_BUTTON_DELIVERY_UNCERTAIN',retrySafe:false};
          }
          const assertReviewDeliveryOwnership = async () => {
            if (!senderLock || senderLock.lost) throw new Error('SENDER_LOCK_LOST');
            const verified = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/verify',{
              method:'POST',headers:{'Content-Type':'application/json'},
              body:JSON.stringify({token:senderLock.token})
            });
            if (!verified.ok) throw new Error('SENDER_LOCK_OWNERSHIP_INVALID');
            const proof = await verified.json();
            if (proof?.fence !== senderLock.fence) {
              senderLock.lost = true;
              throw new Error('SENDER_LOCK_FENCE_MISMATCH');
            }
          };
          state.reviewButtonId = approvalButtonId;
          state.reviewButtonStatus = 'SENDING';
          await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:15552000});
          try {
            await assertReviewDeliveryOwnership();
            const sent = await transportAdapter.sendInteractiveButtonsReply(sender,{
              text:'Please review the CV draft sent above. Approving confirms only this exact version as your approved CV; it does not share or submit it.',
              buttons:[{buttonId:approvalButtonId,buttonText:'Approve this CV'}]
            });
            await assertReviewDeliveryOwnership();
            if (sent?.success !== true || typeof sent.messageId !== 'string' || !sent.messageId) {
              throw new Error('CANDIDATE_CV_REVIEW_BUTTON_RECEIPT_UNCONFIRMED');
            }
            state.reviewButtonStatus = 'SENT';
            state.reviewButtonMessageId = sent.messageId;
            await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:15552000});
            return {ok:true,receiptId:sent.messageId};
          } catch (_) {
            try {
              await assertReviewDeliveryOwnership();
              state.reviewButtonStatus = 'UNCERTAIN';
              await env.USERS_KV.put(deliveryKey,JSON.stringify(state),{expirationTtl:15552000});
            } catch {}
            return {ok:false,code:'CANDIDATE_CV_REVIEW_BUTTON_DELIVERY_UNCERTAIN',retrySafe:false};
          }
        };

        const coreHandoffEmploymentTask = frontDoorTasks.some(task =>
          ['JOB_SEEKING','CV_REQUEST','APPLICATION_PACK_ANSWER','APPLICATION_ANSWER_CORRECTION'].includes(task.intent)
        ) || ['employment','employer-screening-questions'].includes(
          String(frontDoorInterpretation?.interpretation?.active_journey_response?.journey_type || '')
        ) || String(frontDoorInterpretation?.interpretation?.active_journey_response?.journey_type || '').startsWith('cv-') ||
          String(frontDoorInterpretation?.interpretation?.active_journey_response?.journey_type || '').startsWith('application-pack-');

        // A clean account may enter Core without a data migration only
        // after every legacy employment checkpoint has been checked under
        // this sender lock. Any active or uncertain state stays LEGACY.
        const coreEmploymentActivationReady = env?.CORE_V2_WHATSAPP_ENABLED === 'true' &&
          env?.APP_ENV !== 'preview' && env?.DISABLE_EXTERNAL_SIDE_EFFECTS !== 'true' &&
          env?.CORE_DB?.prepare && env?.DB?.prepare && env?.USERS_KV?.get &&
          providerType === 'GREEN_API';
        if (coreHandoffEmploymentTask && employmentOwnerState.owner === 'LEGACY' &&
            coreEmploymentActivationReady && senderLock && inboundEventClaim?.token && inboundMessageId) {
          try {
            const phoneNumber = normalizeVerifiedWhatsAppSender(sender);
            const phoneKey = String(phoneNumber || '').replace(/[^0-9]/g,'');
            const rawOnboarding = await env.USERS_KV.get('job_onboard:' + sender);
            let onboardingRecord = null;
            let onboardingRecordValid = rawOnboarding === null || rawOnboarding === undefined;
            if (rawOnboarding) {
              try {
                onboardingRecord = JSON.parse(rawOnboarding);
                onboardingRecordValid = !!onboardingRecord && typeof onboardingRecord === 'object' &&
                  !Array.isArray(onboardingRecord) && typeof onboardingRecord.step === 'string' &&
                  onboardingRecord.data && typeof onboardingRecord.data === 'object' &&
                  !Array.isArray(onboardingRecord.data);
              } catch { onboardingRecordValid = false; }
            }
            const activePackRef = await env.USERS_KV.get('employment_application_pack_active:' + phoneKey);
            const pendingEmployerState = await getEmploymentCoreRuntime()
              .getPendingEmploymentApplicationQuestions(sender);
            const candidateRecord = await env.DB.prepare(
              "SELECT candidate_id FROM employment_candidates WHERE phone_number = ? AND status = 'ACTIVE' LIMIT 1"
            ).bind(phoneKey).first();
            // The old KV pointer is not authoritative for every application:
            // Core/legacy application rows can remain awaiting approval after
            // that pointer is cleared or expires. Check the candidate's durable
            // application ledger before allowing a clean ownership activation.
            const pendingApplicationRecord = candidateRecord ? await env.DB.prepare(`
              SELECT application_id FROM employment_applications
              WHERE candidate_id = ?
                AND UPPER(COALESCE(status,'')) NOT IN (
                  'SUBMITTED','DECLINED','EXPIRED','CANCELLED'
                )
              LIMIT 1
            `).bind(candidateRecord.candidate_id).first() : null;
            const noActiveOnboarding = onboardingRecordValid &&
              (!onboardingRecord || (onboardingRecord.step === 'COMPLETED' && onboardingRecord.isPaused !== true)) &&
              savedWhatsAppSession?.jobOnboardingActive !== true &&
              savedWhatsAppSession?.parkedJobOnboarding !== true;
            const noPendingApplicationPack = !activePackRef &&
              !pendingApplicationPackQuestionContext && !pendingApplicationRecord;
            const noPendingEmployerQuestions =
              (pendingEmployerState?.success === true && pendingEmployerState.pending === null) ||
              pendingEmployerState?.status === 'CANDIDATE_NOT_FOUND';
            const noPendingCvDocuments = savedWhatsAppSession?.cvAwaiting !== true &&
              !savedWhatsAppSession?.pendingDocumentIntake &&
              onboardingRecord?.data?.cvApproval !== 'PENDING_REVIEW' &&
              onboardingRecord?.data?.pendingCvApproval !== 'PENDING_REVIEW' &&
              !onboardingRecord?.data?.pendingCvObjectKey;
            if (phoneNumber && onboardingRecordValid && noActiveOnboarding &&
                noPendingApplicationPack && noPendingEmployerQuestions && noPendingCvDocuments) {
              const activationBridge = createWorkerCoreBridge({
                env, senderLock, senderPhoneNumber:phoneNumber,
                executionService:null, capabilityAdapters:{}, modalityAdapters:{},
                previewOnly:false
              });
              const identity = await activationBridge.resolveActor({
                provider:providerType,eventId:inboundMessageId,
                workerClaimToken:inboundEventClaim.token,senderAddress:sender
              });
              if (identity?.ok) {
                // The activation response can be lost after the Durable Object
                // commits. Stop legacy routing until its authoritative owner is
                // re-read, regardless of the activation call's immediate result.
                employmentOwnerState = { owner:'UNAVAILABLE' };
                await activationBridge.activateCoreForCleanEmploymentState({
                  actorId:identity.actorId,
                  proof:{
                    schemaVersion:1,senderPhoneNumber:phoneNumber,eventId:inboundMessageId,
                    legacyOnboardingLookupCompleted:true,
                    noActiveOnboarding:true,
                    noPendingApplicationPack:true,
                    noPendingEmployerQuestions:true,
                    noPendingCvDocuments:true,
                    candidateProfileLookupCompleted:true,
                    candidateProfileExists:!!candidateRecord
                  }
                });
                const ownerResponse = await senderLock.stub.fetch('https://user-passport-do/employment-owner/status', {
                  method:'POST',headers:{'Content-Type':'application/json'},
                  body:JSON.stringify({lockToken:senderLock.token,lockFence:senderLock.fence})
                });
                const ownerResult = ownerResponse.ok ? await ownerResponse.json() : null;
                if (ownerResult?.ok === true &&
                    ['LEGACY','CORE','TRANSFER_PENDING'].includes(ownerResult.owner) &&
                    Number.isSafeInteger(ownerResult.version)) employmentOwnerState = ownerResult;
              }
            }
          } catch (activationError) {
            console.warn('[employment-owner] clean Core activation not permitted; retaining legacy owner:',
              activationError?.message || 'unknown');
          }
        }

        // Transfer a narrowly supported active onboarding snapshot only after
        // the domain converter and all separate application/CV state checks pass.
        // Unsupported or mixed checkpoints remain LEGACY and continue through the
        // existing owner; TRANSFER_PENDING never falls back to legacy writes.
        if (env?.CORE_V2_WHATSAPP_ENABLED === 'true' &&
            env?.APP_ENV !== 'preview' && env?.DISABLE_EXTERNAL_SIDE_EFFECTS !== 'true' &&
            env?.CORE_DB?.prepare && env?.USERS_KV?.get &&
            employmentOwnerState.owner === 'LEGACY' && coreHandoffEmploymentTask &&
            providerType === 'GREEN_API' && senderLock && inboundEventClaim?.token && inboundMessageId) {
          try {
            const handoverBridge = createWorkerCoreBridge({
              env,senderLock,senderPhoneNumber:normalizeVerifiedWhatsAppSender(sender),
              executionService:null,capabilityAdapters:{},modalityAdapters:{},previewOnly:false
            });
            const identity = await handoverBridge.resolveActor({
              provider:providerType,eventId:inboundMessageId,
              workerClaimToken:inboundEventClaim.token,senderAddress:sender
            });
            if (identity?.ok) {
              const rawOnboarding = await env.USERS_KV.get('job_onboard:' + identity.address);
              const checkpoint = await handoverBridge.readLegacyJourneyCheckpoint();
              if (typeof rawOnboarding === 'string' && rawOnboarding &&
                  checkpoint?.ok === true && checkpoint.owner === 'LEGACY' &&
                  checkpoint.state?.jobOnboardingActive === true) {
                const onboardingDigest = await crypto.subtle.digest(
                  'SHA-256',new TextEncoder().encode(rawOnboarding)
                );
                const onboardingHash = [...new Uint8Array(onboardingDigest)]
                  .map(byte=>byte.toString(16).padStart(2,'0')).join('');
                const taskId = 'employment-import-' + onboardingHash.slice(0,32);
                const imported = await inspectLegacyEmploymentOnboardingState({
                  snapshot:{ok:true,source:'job_onboard_kv',rawValue:rawOnboarding,key:'job_onboard:'+identity.address},
                  identity:{...identity,senderAddress:identity.address},
                  taskId
                });
                if (imported?.ok) {
                  const phone = normalizeVerifiedWhatsAppSender(sender);
                  const activePackRef = await env.USERS_KV.get('employment_application_pack_active:' + phone);
                  const pendingEmployerState = await getEmploymentCoreRuntime()
                    .getPendingEmploymentApplicationQuestions(sender);
                  const candidateRecord = await env.DB.prepare(
                    "SELECT candidate_id FROM employment_candidates WHERE phone_number=? AND status='ACTIVE' LIMIT 1"
                  ).bind(phone).first();
                  const pendingApplicationRecord = candidateRecord ? await env.DB.prepare(`
                    SELECT application_id FROM employment_applications
                    WHERE candidate_id=? AND (
                      UPPER(COALESCE(status,'')) IN ('PENDING','AWAITING_APPROVAL','SUBMISSION_PENDING')
                      OR UPPER(COALESCE(approval_status,'')) IN ('PENDING','AWAITING_APPROVAL')
                    ) LIMIT 1
                  `).bind(candidateRecord.candidate_id).first() : null;
                  const noPendingEmployerQuestions =
                    (pendingEmployerState?.success === true && pendingEmployerState.pending === null) ||
                    pendingEmployerState?.status === 'CANDIDATE_NOT_FOUND';
                  let onboardingRecord;
                  try { onboardingRecord = JSON.parse(rawOnboarding); } catch (_) { onboardingRecord = null; }
                  const noPendingCvDocuments = savedWhatsAppSession?.cvAwaiting !== true &&
                    !savedWhatsAppSession?.pendingDocumentIntake &&
                    onboardingRecord?.data?.cvApproval !== 'PENDING_REVIEW' &&
                    onboardingRecord?.data?.pendingCvApproval !== 'PENDING_REVIEW' &&
                    !onboardingRecord?.data?.pendingCvObjectKey &&
                    onboardingRecord?.step !== 'AWAITING_CV_UPLOAD' &&
                    onboardingRecord?.step !== 'AWAITING_CV_CONFIRMATION';
                  if (!activePackRef && !pendingApplicationPackQuestionContext &&
                      !pendingApplicationRecord && noPendingEmployerQuestions && noPendingCvDocuments) {
                    const now = Date.now();
                    const coreJourney = {
                      ...imported.journeyInput,schemaVersion:1,status:'ACTIVE',version:imported.journeyInput.version,
                      createdAt:now,updatedAt:now
                    };
                    const coreMessageText = String(incomingForIntent || messageText || '').trim();
                    const coreMessagePayload = {
                      schemaVersion:'2.0',
                      content:{type:'TEXT',text:coreMessageText},
                      correlationId:null
                    };
                    const messageDigest = await crypto.subtle.digest(
                      'SHA-256',new TextEncoder().encode(JSON.stringify({
                        message:coreMessageText,payload:coreMessagePayload
                      }))
                    );
                    const messageHash = [...new Uint8Array(messageDigest)]
                      .map(byte=>byte.toString(16).padStart(2,'0')).join('');
                    employmentOwnerState = {owner:'UNAVAILABLE'};
                    const transferred = await handoverBridge.handoverEmploymentJourney({
                      legacyPhoneNumber:phone,
                      identity,
                      inboundClaim:{
                        claimed:true,provider:providerType,messageId:inboundMessageId,
                        token:inboundEventClaim.token
                      },
                      sourcePayload:checkpoint.sourcePayload,
                      sourceVersion:checkpoint.sourceVersion,
                      coreJourney,
                      employmentOnboarding:{source:'job_onboard_kv',sourceHash:imported.sourceHash},
                      messageHash,now
                    });
                    if (transferred?.ok && transferred.status === 'COMPLETED') {
                      const ownerResponse = await senderLock.stub.fetch('https://user-passport-do/employment-owner/status',{
                        method:'POST',headers:{'Content-Type':'application/json'},
                        body:JSON.stringify({lockToken:senderLock.token,lockFence:senderLock.fence})
                      });
                      const ownerResult = ownerResponse.ok ? await ownerResponse.json() : null;
                      if (ownerResult?.ok === true && ownerResult.owner === 'CORE' &&
                          Number.isSafeInteger(ownerResult.version)) employmentOwnerState = ownerResult;
                    } else {
                      const ownerResponse = await senderLock.stub.fetch('https://user-passport-do/employment-owner/status',{
                        method:'POST',headers:{'Content-Type':'application/json'},
                        body:JSON.stringify({lockToken:senderLock.token,lockFence:senderLock.fence})
                      });
                      const ownerResult = ownerResponse.ok ? await ownerResponse.json() : null;
                      if (ownerResult?.ok === true &&
                          ['LEGACY','TRANSFER_PENDING','CORE'].includes(ownerResult.owner) &&
                          Number.isSafeInteger(ownerResult.version)) employmentOwnerState = ownerResult;
                    }
                  }
                }
              }
            }
          } catch (handoverError) {
            console.warn('[employment-owner] active onboarding transfer not completed; ownership remains guarded:',
              handoverError?.message || 'unknown');
          }
        }

        // A later inbound employment message is the recovery trigger for an
        // interrupted cross-database handover. Recovery is fenced by this
        // sender's current Durable Object lock and never guesses the owner.
        if (coreHandoffEmploymentTask && ['TRANSFER_PENDING','CORE'].includes(employmentOwnerState.owner) &&
            env?.CORE_DB?.prepare && senderLock && inboundEventClaim?.token && inboundMessageId) {
          employmentOwnerState = {owner:'UNAVAILABLE'};
          try {
            const recoveryBridge = createWorkerCoreBridge({
              env, senderLock,
              senderPhoneNumber:normalizeVerifiedWhatsAppSender(sender),
              executionService:null, capabilityAdapters:{}, modalityAdapters:{},
              previewOnly:false
            });
            const recovered = await recoveryBridge.recoverEmploymentOwnerState(Date.now());
            if (!recovered?.ok) throw new Error(recovered?.code || 'EMPLOYMENT_HANDOVER_RECOVERY_PENDING');
            {
              const ownerResponse = await senderLock.stub.fetch('https://user-passport-do/employment-owner/status', {
                method:'POST',
                headers:{'Content-Type':'application/json'},
                body:JSON.stringify({lockToken:senderLock.token,lockFence:senderLock.fence})
              });
              const ownerResult = ownerResponse.ok ? await ownerResponse.json() : null;
              if (ownerResult?.ok === true &&
                  ['LEGACY','TRANSFER_PENDING','CORE'].includes(ownerResult.owner) &&
                  Number.isSafeInteger(ownerResult.version) && ownerResult.version >= 0) {
                employmentOwnerState = ownerResult;
              }
            }
          } catch (recoveryError) {
            console.warn('[employment-owner] interrupted handover recovery remains pending:',
              recoveryError?.message || 'unknown');
          }
        }
        // Production Core handoff is opt-in and requires its separately provisioned
        // database. The existing AI front door remains the sole interpreter.
        if (env?.CORE_V2_WHATSAPP_ENABLED === 'true' &&
            (!coreHandoffEmploymentTask || employmentOwnerState.owner === 'CORE') &&
            !buttonPayload && !locationObj && incomingForIntent.length > 0) {
          const reason = !frontDoorInterpretation?.ok
            ? 'CORE_FRONT_DOOR_INTERPRETATION_UNAVAILABLE'
            : !senderLock || !inboundEventClaim?.token || !inboundMessageId
              ? 'CORE_WHATSAPP_TRANSPORT_PROOF_MISSING'
              : !env?.CORE_DB ? 'CORE_DB_NOT_CONFIGURED'
              : providerType !== 'GREEN_API' ? 'CORE_WHATSAPP_PROVIDER_NOT_CONFIGURED'
              : null;
          if (reason) {
            if (inboundEventClaim?.token && inboundMessageId) {
              await failWhatsAppInboundEvent(env?.DB, providerType, inboundMessageId,
                inboundEventClaim.token, true, reason);
            }
            return new Response(JSON.stringify({ success: false, retry: true, error: reason }), {
              status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '30' }
            });
          }
          let coreBridge;
          let coreResult;
          try {
            coreBridge = createWorkerCoreBridge({
              env, senderLock,
              senderPhoneNumber: normalizeVerifiedWhatsAppSender(sender),
              deliverApplicationPack:deliverCoreApplicationPack,
              deliverCandidateCv:deliverCoreCandidateCv,
              deliverCandidateCvReviewButton,
              executionService: sessionEngine.universalExecution?.service || null,
              capabilityAdapters: {}, modalityAdapters: {},
              previewOnly: false,
              sendResponseMessage: (to, payload) => transportAdapter.sendMessage(to, payload),
              sendInteractiveApproval: (to, payload) => transportAdapter.sendInteractiveButtonsReply(to, payload)
            });
            coreResult = await coreBridge.handleFrontDoor({
              frontDoorInterpretation, messageText: incomingForIntent,
              inputModality: voiceHeard ? 'VOICE_TRANSCRIPT' : 'TEXT',
              provider: providerType, eventId: inboundMessageId,
              senderAddress: sender, workerClaimToken: inboundEventClaim.token,
              receivedAt: Date.now(), now: () => Date.now()
            });
          } catch (error) {
            coreResult = {
              ok: false, code: 'CORE_WHATSAPP_HANDOFF_UNAVAILABLE', retrySafe: true,
              reason: String(error?.message || 'unknown').slice(0, 120)
            };
          }
          if (!coreResult?.ok) {
            const retryable = coreResult?.retrySafe === true;
            await failWhatsAppInboundEvent(env?.DB, providerType, inboundMessageId,
              inboundEventClaim.token, retryable, coreResult?.code || 'CORE_WHATSAPP_HANDOFF_FAILED');
            return new Response(JSON.stringify({ success: false, retry: retryable, coreHandoff: coreResult }), {
              status: retryable ? 503 : 200,
              headers: { 'Content-Type': 'application/json', ...(retryable ? { 'Retry-After': '30' } : {}) }
            });
          }
          let delivery = { ok: false, code: 'CORE_RESPONSE_DELIVERY_PENDING', retrySafe: true };
          try {
            const identity = await coreBridge.resolveActor({
              provider: providerType, eventId: inboundMessageId,
              workerClaimToken: inboundEventClaim.token, senderAddress: sender
            });
            if (identity?.ok) delivery = await coreBridge.deliverPendingResponses(identity.actorId);
          } catch (_) {}
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'core-v2-whatsapp-handoff',
            coreHandoff: coreResult, responseDelivery: delivery
          }), { headers: { 'Content-Type': 'application/json' } });
        }

        // Diagnostics must remain available even when unrelated journeys are parked.
        // The message itself has already passed through Core 2.0; show prior records,
        // not the diagnostic command's own SMALL_TALK/OTHER interpretation.
        if (!buttonPayload && !locationObj && isAiDebugCommand(messageText)) {
          const entries = (await readInterpretations(env?.SESSIONS_KV, sender))
            .filter(entry => String(entry.text || '').trim() !== String(messageText || '').trim());
          const dbg = { text: formatInterpretations(entries) };
          const dbgDispatch = await transportAdapter.sendMessage(sender, dbg);
          return await inboundResponse(JSON.stringify({ success: true, screenResponse: dbg, outboundDispatch: dbgDispatch }), { headers: { 'Content-Type': 'application/json' } });
        }
        // Resume a paused work-history interview only when Core explicitly
        // identifies the state-bound resume operation; no raw phrase route.
        const isWorkHistoryContinue = frontDoorTasks.some(task =>
          task.intent === 'JOB_SEEKING' && task.entities?.operation === 'RESUME_WORK_HISTORY'
        );
        if (isWorkHistoryContinue && !buttonPayload && !locationObj &&
            !savedWhatsAppSession.flow && !savedWhatsAppSession.parkedFlow &&
            savedEmploymentState?.data?.workHistoryInterviewPausedAt &&
            savedEmploymentState.data.workHistoryInterview &&
            typeof savedEmploymentState.data.workHistoryInterview === 'object' &&
            !Array.isArray(savedEmploymentState.data.workHistoryInterview)) {
          const interview = savedEmploymentState.data.workHistoryInterview;
          interview.questions ||= getWorkHistoryQuestions(savedEmploymentState);
          savedEmploymentState.step = 'WORK_HISTORY_INTERVIEW';
          savedEmploymentState.isPaused = false;
          delete savedEmploymentState.data.workHistoryInterviewPausedAt;
          await savedEmploymentCoordinator.saveOnboardingState(sender, savedEmploymentState);
          savedWhatsAppSession.parkedJobOnboarding = false;
          savedWhatsAppSession.jobOnboardingActive = true;
          await sessionEngine.saveSession(sender, savedWhatsAppSession);
          await transportAdapter.sendMessage(sender, { text: getWorkHistoryInterviewQuestion(savedEmploymentState) });
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'work-history-interview-resume', status: 'RESTORED'
          }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (isWorkHistoryContinue && !buttonPayload && !locationObj &&
            !savedWhatsAppSession.flow && !savedWhatsAppSession.parkedFlow &&
            savedEmploymentState?.step === 'WORK_HISTORY_INTERVIEW' &&
            !savedEmploymentState?.data?.workHistoryInterviewPausedAt) {
          await transportAdapter.sendMessage(sender, { text: getWorkHistoryInterviewQuestion(savedEmploymentState) });
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'work-history-interview-continue', status: 'UNCHANGED'
          }), { headers: { 'Content-Type': 'application/json' } });
        }
        const replaySafeIntents = new Set(['GOOGLE_ACCOUNT_STATUS','SMALL_TALK_GREETING']);
        const hasPotentialSideEffectTask = frontDoorTasks.some(task => {
          if (replaySafeIntents.has(task.intent)) return false;
          if (task.intent === 'JOB_SEEKING' && task.entities?.operation === 'RESUME_WORK_HISTORY') return false;
          if (task.intent === 'GOOGLE_DRIVE') return !['LIST','SEARCH','READ'].includes(String(task.entities?.operation || '').toUpperCase());
          if (task.intent === 'GOOGLE_GMAIL_READ') return !['LIST','SEARCH','READ'].includes(String(task.entities?.operation || '').toUpperCase());
          if (task.intent === 'GOOGLE_CALENDAR') return String(task.entities?.operation || '').toUpperCase() !== 'LIST';
          return true;
        });
        if (hasPotentialSideEffectTask) {
          inboundPhase = 'SIDE_EFFECT';
          if (inboundEventClaim?.token && inboundMessageId) {
            await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT');
          }
        }


        const metaRequest = frontDoorInterpretation?.interpretation?.meta_request;
        if (!buttonPayload && !locationObj && metaRequest === 'CAPABILITIES') {
          await transportAdapter.sendMessage(sender, { text:
            'I can help you get started with food and shopping, jobs and CVs, accommodation and travel, trades and home services, government-service guidance, legal and health referrals, and Google Workspace tasks. What would you like to do? Availability depends on the service and its connected provider.'
          });
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'read-only-capability-overview', status: 'UNCHANGED'
          }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (!buttonPayload && !locationObj && metaRequest === 'UNFINISHED_TASKS') {
          const taskLabels = [...new Set(activeJourneyContexts.map(journey =>
            String(journey?.journeyLabel || journey?.title || journey?.selector ||
              journey?.vacancy || journey?.destination ||
              ({ employment: 'Job-seeker interview/profile',
                'restaurant-area-selection': 'Restaurant branch location',
                'food-order-checkout': 'Food order checkout',
                'google-workspace-draft': 'Google Workspace draft',
                'google-email-draft': 'Google email draft',
                'google-drive-management': 'Google Drive task',
                'google-drive-browse': 'Google Drive browsing',
                'google-drive-file-selection': 'Google Drive file selection',
                'google-workspace-approval': 'Google Workspace approval',
                'submission-approval': 'Pending submission approval' }[journey?.type] ||
                String(journey?.type || 'Saved task').replace(/[-_]+/g, ' ')))
              .trim()
          ).filter(Boolean))];
          const taskText = taskLabels.length
            ? 'Your unfinished tasks I can currently identify are:\n' + taskLabels.map((label, index) => `${index + 1}. ${label}`).join('\n') + '\nNothing has been resumed or changed.'
            : 'I cannot currently identify an unfinished task in your active session. Nothing has been changed.';
          await transportAdapter.sendMessage(sender, { text: taskText });
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'read-only-unfinished-task-summary', status: 'UNCHANGED'
          }), { headers: { 'Content-Type': 'application/json' } });
        }

        // A classifier clarification is a real response, not an empty route.
        // Return it before any journey handler can consume the message as an answer.
        // This preserves every active journey exactly as it was.
        const incompleteFrontDoorTask = frontDoorTasks.find(task => Array.isArray(task.missing) && task.missing.length > 0);
        const frontDoorClarification = frontDoorInterpretation?.ok
          ? (String(frontDoorInterpretation.interpretation.clarifying_question || '').trim() ||
            (incompleteFrontDoorTask
              ? 'I can help with that. Could you clarify: ' + incompleteFrontDoorTask.missing.slice(0, 3).join(', ') + '?'
              : ''))
          : '';
        const activeJourneyAnswer = frontDoorInterpretation?.interpretation?.active_journey_response || {};
        const answerOwnerMatches = activeJourneyContexts.filter(journey =>
          journey?.type && journey.type === activeJourneyAnswer.journey_type
        );
        const answerOwner = answerOwnerMatches.length === 1 ? answerOwnerMatches[0] : null;
        const compactQuestion = value => String(value || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
        const pendingQuestionMatches = !!answerOwner?.currentQuestion &&
          compactQuestion(activeJourneyAnswer.current_question) === compactQuestion(answerOwner.currentQuestion);
        const verifiedJourneyAnswer = activeJourneyAnswer.is_answer === true &&
          !!answerOwner &&
          (answerOwner.answerContract?.type === 'free_text'
            ? pendingQuestionMatches
            : activeJourneyContexts.length === 1 ||
              (['choice', 'control'].includes(answerOwner.answerContract?.type) && !!activeJourneyAnswer.journey_type));
        if (!buttonPayload && !locationObj && frontDoorClarification && !verifiedJourneyAnswer) {
          await transportAdapter.sendMessage(sender, { text: frontDoorClarification });
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'intent-clarification', status: 'CLARIFICATION_REQUIRED'
          }), { headers: { 'Content-Type': 'application/json' } });
        }

        // A valid OTHER classification is not permission to fall through to
        // legacy phrase routes. Unknown or unsupported requests must clarify.
        const hasGroundedActionableTask = frontDoorTasks.some(task =>
          !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent) &&
          typeof task.evidence === 'string' && task.evidence.trim()
        );
        const hasUnresolvedIntent = frontDoorInterpretation?.ok === true &&
          !hasGroundedActionableTask &&
          frontDoorInterpretation.interpretation.active_journey_response?.is_answer !== true &&
          frontDoorInterpretation.interpretation.active_journey_response?.is_help_request !== true &&
          (frontDoorRawTasks.length === 0 || frontDoorRawTasks.some(task => task.intent === 'OTHER'));
        if (!buttonPayload && !locationObj && !isWorkHistoryContinue && hasUnresolvedIntent && !frontDoorClarification) {
          await transportAdapter.sendMessage(sender, { text: 'I understand you are asking me to do something, but I cannot identify the request reliably. What would you like me to do? Nothing has been started or changed.' });
          return await inboundResponse(JSON.stringify({
            success: true, handled: 'unresolved-intent', status: 'CLARIFICATION_REQUIRED'
          }), { headers: { 'Content-Type': 'application/json' } });
        }

        // Park any active WhatsApp session journey before the worker routes a
        // newly classified task (including employment, which can return before
        // the session engine runs). The original state is preserved verbatim.
        const interruptibleFields = INTERRUPTIBLE_SESSION_JOURNEY_FIELDS;
        const hasActiveSessionField = (session, field) => {
          const value = session?.[field];
          if (value === null || value === undefined || value === false) return false;
          if (field === 'cart') return Array.isArray(value) && value.length > 0;
          if (field === 'step') return /^STATE_(?:CART|AWAITING|CHECKOUT)/i.test(String(value || ''));
          if (field === 'deliveryQuote' || field === 'pricing') return !!value && typeof value === 'object';
          if (['transactionId', 'restaurantOrderId', 'activeAddress'].includes(field)) return !!String(value || '').trim();
          return Object.prototype.hasOwnProperty.call(session || {}, field);
        };
        const isApprovalControlText = /^(?:yes|y|approve|send it|no|n|decline|cancel|stop|cancel task)[.! ]*$/i.test(incomingForIntent);
        const hasClassifiedNewTask = frontDoorTasks.some(task => !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent));
        const hasSessionJourney = interruptibleFields.some(field =>
          hasActiveSessionField(savedWhatsAppSession, field)
        );
        const isSelectedGmailAction = !!savedWhatsAppSession?.selectedGmailMessage && frontDoorTasks.length === 1 &&
          ['GOOGLE_GMAIL_REPLY', 'GOOGLE_GMAIL_ARCHIVE', 'GOOGLE_GMAIL_TRASH'].includes(frontDoorTasks[0].intent);
        if (!buttonPayload && !locationObj && !isApprovalControlText && hasClassifiedNewTask && !isSelectedGmailAction &&
            hasSessionJourney && frontDoorInterpretation?.interpretation?.active_journey_response?.is_answer !== true) {
          const fields = {};
          for (const field of interruptibleFields) {
            if (hasActiveSessionField(savedWhatsAppSession, field)) {
              fields[field] = savedWhatsAppSession[field];
              delete savedWhatsAppSession[field];
            }
          }
          savedWhatsAppSession.parkedSessionJourneys = appendParkedSessionJourney(savedWhatsAppSession, {
            fields, pausedAt: Date.now(),
            taskSummary: frontDoorTasks.map(task => task.summary || task.intent).join('; ').slice(0, 300)
          });
          await sessionEngine.saveSession(sender, savedWhatsAppSession);
        }



        // Google account operations are dispatched only from a grounded universal-gate task.
        // They cannot bypass classification or consume an unrelated active-journey answer.
        const googleAccountTask = frontDoorTasks.length === 1 ? frontDoorTasks[0] : null;
        const googleAccountEvidenceMatches = googleAccountTask?.evidence === incomingForIntent &&
          frontDoorInterpretation?.interpretation?.active_journey_response?.is_answer !== true &&
          frontDoorInterpretation?.interpretation?.active_journey_response?.is_help_request !== true;
        if (!buttonPayload && !locationObj && googleAccountEvidenceMatches &&
            googleAccountTask.intent === 'GOOGLE_ACCOUNT_STATUS') {
            try {
            const oauth = sessionEngine.universalExecution?.googleOAuth;
            if (!oauth) {
              await transportAdapter.sendMessage(sender, { text: 'Google account linking is not configured yet.' });
            } else {
              const accounts = await oauth.listAccounts(sender);
              await transportAdapter.sendMessage(sender, {
                text: accounts.length
                  ? '🔗 *Your connected Google account(s)*\n' + accounts.map((a, i) => `${i + 1}. ${a.email}`).join('\n') + '\n\nYou control access and can revoke it from your Google Account security settings.'
                  : 'No Google account is connected yet. Send *CONNECT GOOGLE* to link one.'
              });
            }
          } catch (error) {
            console.error('[google-oauth] status failed:', error?.message || 'unknown');
            await transportAdapter.sendMessage(sender, { text: 'I could not check Google account status right now.' });
          }
          return await inboundResponse(JSON.stringify({ success: true, handled: 'google-status' }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (!buttonPayload && !locationObj && googleAccountEvidenceMatches &&
            googleAccountTask.intent === 'GOOGLE_ACCOUNT_CONNECT') {
          // OAuth consent happens at Google; no password or token is requested in chat.
          inboundPhase = 'SIDE_EFFECT';
            if (inboundEventClaim?.token && inboundMessageId) await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT');
          try {
            const oauth = sessionEngine.universalExecution?.googleOAuth;
            if (!oauth) {
              await transportAdapter.sendMessage(sender, { text: 'Google connection is not configured yet. The Google OAuth client, encryption secret and D1 setup must be completed first. No account access has been requested.' });
            } else {
              console.log('[google-oauth] whatsapp-connect-request', JSON.stringify({
                userFingerprint: await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(sender))).then(bytes =>
                  Array.from(new Uint8Array(bytes).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('')),
                providerType, dbBindingPresent: !!env?.DB?.prepare,
                runtimeOAuthPresent: !!oauth,
                timestamp: Math.floor(Date.now() / 1000)
              }));
              const authorizationUrl = await oauth.createAuthorizationUrl({ userId: sender, returnTo: providerType });
              await transportAdapter.sendMessage(sender, {
                text: `🔐 *Connect your Google account*\n\nOpen this secure Google sign-in link and choose the account you want mrAI to use:\n${authorizationUrl}\n\nGoogle handles your password and consent. Never send your password or verification codes to mrAI.`
              });
            }
          } catch (error) {
            console.error('[google-oauth] connect start failed:', error?.message || 'unknown');
            await transportAdapter.sendMessage(sender, { text: 'I could not start Google account linking yet. The connection setup may still need its database migration or Google credentials. Nothing has been connected.' });
          }
          return await inboundResponse(JSON.stringify({ success: true, handled: 'google-connect' }), { headers: { 'Content-Type': 'application/json' } });
        }

        const isCoreAuthorizedSavedTaskResume = frontDoorTasks.some(task =>
          task.intent === 'RESUME_SAVED_TASK' && task.evidence === incomingForIntent
        ) && frontDoorInterpretation?.interpretation?.active_journey_response?.is_answer !== true &&
          frontDoorInterpretation?.interpretation?.active_journey_response?.is_help_request !== true;
        if (!buttonPayload && !locationObj && isCoreAuthorizedSavedTaskResume &&
            Array.isArray(savedWhatsAppSession?.parkedSessionJourneys) && savedWhatsAppSession.parkedSessionJourneys.length) {
          if (frontDoorInterpretation?.ok) {
            sessionEngine._lastAiInterpretation = { text: incomingForIntent, result: frontDoorInterpretation };
          }
          const resumed = await sessionEngine.handleIncomingMessage(sender, messageText, buttonPayload, locationObj);
          await transportAdapter.sendMessage(sender, { text: resumed?.text || 'Your saved task has been restored.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'session-journey-resume', status: 'RESTORED' }), { headers: { 'Content-Type': 'application/json' } });
        }

        // During any active journey, only the universal AI gate may classify a new job-search task.
        // Deterministic phrase shortcuts remain available only when no journey is active;
        // they must never override an ANSWER, UNCLEAR, or failed classification.
        const isJobSearchRequest = frontDoorTasks.some(task => task.intent === 'JOB_SEEKING');
        const employmentJourneyResponse = frontDoorInterpretation?.interpretation?.active_journey_response || {};
        const employmentJourneyOwner = String(employmentJourneyResponse.journey_type || '');
        const employmentJourneyOwned = (employmentJourneyResponse.is_answer === true ||
          employmentJourneyResponse.is_help_request === true) &&
          (employmentJourneyOwner === 'employment' ||
            employmentJourneyOwner === 'employer-screening-questions' ||
            employmentJourneyOwner.startsWith('cv-') ||
            employmentJourneyOwner.startsWith('application-pack-'));
        const employmentCoreTask = frontDoorTasks.some(task =>
          ['JOB_SEEKING', 'CV_REQUEST', 'APPLICATION_PACK_ANSWER', 'APPLICATION_ANSWER_CORRECTION'].includes(task.intent)
        );
        const employmentGateAuthorized = employmentCoreTask || employmentJourneyOwned;
        const coreEmploymentIngressEnabled = employmentOwnerState.owner === 'CORE' &&
          env?.CORE_V2_WHATSAPP_ENABLED === 'true' && env?.APP_ENV !== 'preview' &&
          env?.DISABLE_EXTERNAL_SIDE_EFFECTS !== 'true' && env?.CORE_DB?.prepare;
        if (employmentGateAuthorized && employmentOwnerState.owner !== 'LEGACY' &&
            !coreEmploymentIngressEnabled && !buttonPayload && !locationObj) {
          const ownerMessage = employmentOwnerState.owner === 'TRANSFER_PENDING'
            ? 'Your employment journey is in a protected handover state and needs recovery before it can continue.'
            : employmentOwnerState.owner === 'CORE'
              ? 'Your employment journey is owned by the new Core service, but its live execution path is not yet enabled here.'
              : 'I can’t verify the saved-state owner for your employment journey right now.';
          await transportAdapter.sendMessage(sender, { text: ownerMessage + ' Nothing has been changed or submitted. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-owner-not-legacy', status: employmentOwnerState.owner }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (frontDoorAiFailure && !buttonPayload && !locationObj && incomingForIntent.length > 0) {
          console.error('[intent-gate] classification failed; no destination was executed:', frontDoorAiFailure);
          await transportAdapter.sendMessage(sender, { text: 'I’m not fully sure I understood that yet. Could you rephrase it or share a little more detail? I’ll pick it up from there. Nothing has been started or changed.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'intent-gate-unavailable', status: 'SAFE_FAILURE' }), { headers: { 'Content-Type': 'application/json' } });
        }
        // Employment-mandate replies are handled only by the owning onboarding journey
        // after the universal gate has established answer ownership. Never intercept a
        // bare YES here: another active journey or approval may own that response.
        if (isJobSearchRequest && !env?.DB?.prepare) {
          console.error('[employment-whatsapp] job search unavailable: D1 binding missing');
          await transportAdapter.sendMessage(sender, { text: 'I received your job-search request, but the job-search service is temporarily unavailable. Your saved profile and permission have not been changed. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-unavailable', status: 'DB_BINDING_MISSING' }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (employmentGateAuthorized && employmentOwnerState.owner === 'LEGACY' &&
            env?.DB?.prepare && sender && !buttonPayload && !locationObj &&
            String(messageText || '').trim()) {
          let employmentStage = 'create-employment-engine';
          try {
          const employmentCoreRuntime = getEmploymentCoreRuntime();
          const employment = employmentCoreRuntime.employmentCandidateJourney;
          if (!employment) throw new Error('CORE_EMPLOYMENT_CANDIDATE_JOURNEY_UNAVAILABLE');
          const deliverApplicationPack = async (application, currentProfile = {}) => {
            const phoneKey = String(sender || '').replace(/[^0-9]/g, '');
            const ref = String(application.application_ref || '').toUpperCase();
            const packKey = `employment_application_pack:${phoneKey}:${ref}`;
            const priorRaw = await env?.USERS_KV?.get?.(packKey);
            let priorRecord = null;
            if (priorRaw) {
              try {
                priorRecord = JSON.parse(priorRaw);
                if (priorRecord?.deliveredAt && priorRecord?.pack?.readyForSubmission === true) {
                  return { delivered: false, alreadyDelivered: true };
                }
              } catch {}
            }
            if (providerType !== 'GREEN_API' || !env?.USERS_KV?.put || !getCvStorage(env)?.put) {
              return { delivered: false, reason: 'SECURE_FILE_DELIVERY_UNAVAILABLE' };
            }
            let savedProfile = {};
            try {
              savedProfile = JSON.parse(application.profile_json || '{}');
              if (!savedProfile || typeof savedProfile !== 'object' || Array.isArray(savedProfile)) savedProfile = {};
            } catch {}
            const candidateProfile = {
              ...savedProfile, ...(currentProfile || {}),
              fullName: currentProfile?.fullName || currentProfile?.name || application.full_name || savedProfile.fullName || savedProfile.name,
              phone: sender, email: currentProfile?.email || savedProfile.email
            };
            candidateProfile.leverAnswers = {
              ...(candidateProfile.leverAnswers || {}),
              ...Object.fromEntries((priorRecord?.pack?.screeningAnswers || [])
                .filter(item => item?.question && item?.answer)
                .map(item => [item.question, item.answer]))
            };
            const vacancyRaw = application.raw_json ? (() => {
              try { return JSON.parse(application.raw_json); } catch { return {}; }
            })() : {};
            const dpsaApplicationInstructions = vacancyRaw.source === 'OFFICIAL_DPSA'
              ? String(vacancyRaw.applicationInstructions || '').slice(0, 3000)
              : '';
            const dpsaApplicationPortalUrl = vacancyRaw.source === 'OFFICIAL_DPSA'
              ? String(vacancyRaw.applicationPortalUrl || '').slice(0, 500)
              : '';
            const pack = buildApplicationPack(candidateProfile, {
              vacancy_id: application.vacancy_id, title: application.title,
              company_name: application.company_name, location: application.location,
              source_name: application.source_name, source_reference: application.source_reference,
              application_url: application.application_url, description: application.description,
              raw_json: application.raw_json
            }, { candidateId: application.candidate_id || '', vacancyId: application.vacancy_id || '', version: ref });
            if (!pack.readyForCandidateReview) return { delivered: false, reason: 'PROFILE_DETAILS_INCOMPLETE', missing: pack.missingCandidateInput };
            // AI adds semantic evidence discovery only. It receives no candidate contact details and cannot change hard eligibility or approve/submit.
            const aiFit = await analyseEmploymentFitWithAI(env, candidateProfile, {
              title: application.title, description: application.description,
              requirements: application.raw_json ? (() => { try { const raw = JSON.parse(application.raw_json); return raw.requirements || raw.qualifications || ''; } catch { return ''; } })() : ''
            });
            pack.aiFit = aiFit.success ? aiFit : null;
            const aiNarrative = await draftEmploymentNarrativeWithAI(env, candidateProfile, {
              title: application.title, company_name: application.company_name, description: application.description
            });
            if (aiNarrative.success) {
              if (!candidateProfile.professionalSummary && !candidateProfile.summary && !candidateProfile.story) {
                const cvLines = pack.cv.text.split('\n');
                const contactIndex = cvLines.indexOf('CONTACT');
                cvLines.splice(contactIndex >= 0 ? contactIndex : Math.min(3, cvLines.length), 0, '', 'PROFESSIONAL SUMMARY', aiNarrative.professionalSummary);
                pack.cv.text = cvLines.join('\n');
              }
              pack.coverLetter = aiNarrative.coverLetter;
              pack.aiNarrativeDraft = true;
            }
            const cvText = pack.cv.text.replace(/^CURRICULUM VITAE\n([^\n]+)\n?/, '$1\n');
            const pdfBytes = renderCvPdf(cvText), docxBytes = renderCvDocx(cvText);
            let pdfBinary = '', docxBinary = '';
            for (let offset = 0; offset < pdfBytes.length; offset += 0x8000) pdfBinary += String.fromCharCode(...pdfBytes.subarray(offset, offset + 0x8000));
            for (let offset = 0; offset < docxBytes.length; offset += 0x8000) docxBinary += String.fromCharCode(...docxBytes.subarray(offset, offset + 0x8000));
            const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
            const resumeStore = getCvStorage(env);
            await resumeStore.put(`generated-cv/${token}`, btoa(pdfBinary), { expirationTtl: 7 * 24 * 60 * 60 });
            await resumeStore.put(`generated-cv-docx/${token}`, btoa(docxBinary), { expirationTtl: 7 * 24 * 60 * 60 });
            await transportAdapter.sendGreenApiFile(sender, new URL(`/employment/cv-download/${token}`, request.url).toString(),
              `mrAI-${ref}-CV.pdf`, `Private tailored CV for ${application.title} at ${application.company_name}. Review draft only; not shared or submitted.`);
            await transportAdapter.sendGreenApiFile(sender, new URL(`/employment/cv-download-docx/${token}`, request.url).toString(),
              `mrAI-${ref}-CV.docx`, 'Editable Word copy of the same tailored application CV.');
            const questions = pack.screeningAnswers.length
              ? pack.screeningAnswers.map((item, index) => `${index + 1}. ${item.question}\n${item.answer ? 'Candidate-supplied answer: ' + item.answer + ' — please check it carefully.' : 'YOUR ANSWER REQUIRED — no answer has been invented.'}`).join('\n\n')
              : 'No employer screening questions were supplied with this vacancy.';
            const documents = pack.documentChecklist.length
              ? pack.documentChecklist.map(item => `${item.requirement}: ${item.status === 'AVAILABLE_CANDIDATE_DOCUMENT' ? 'available — confirmation still required' : 'not found in saved documents'}`).join('\n')
              : 'No supporting documents were specified by the vacancy.';
            const dpsaAdvertInstructions = dpsaApplicationInstructions
              ? `\n\n*ORIGINAL DPSA ADVERT AND APPLICATION DESTINATION*\nOfficial department annexure: ${application.application_url}\nReference number: ${application.source_reference}${dpsaApplicationPortalUrl ? '\nApplication portal: ' + dpsaApplicationPortalUrl : ''}\nInstructions copied from the advert:\n${dpsaApplicationInstructions}\n\nThe advert PDF is the original source. Follow the destination and method above. mrAI has not emailed or submitted anything.`
              : '';
            const z83Instructions = pack.z83Support
              ? `\n\n*SOUTH AFRICAN PUBLIC-SERVICE FORM (Z83)*\nOfficial editable form: ${pack.z83Support.formUrl}\nThis is the current Z83 form effective 1 January 2021. I will not ask you to send identity, demographic, disability or criminal-history details in WhatsApp. Complete those sections privately in the official form.\n\n${pack.z83Support.submissionInstruction}\n\nI will ask you to confirm that you have completed and signed the form before this pack can pass its review.`
              : '';
            const missingInput = pack.missingCandidateInput.length
              ? pack.missingCandidateInput.map(item => '• ' + item).join('\n')
              : 'None';
            await transportAdapter.sendMessage(sender, { text:
              `*APPLICATION PACK — PRIVATE REVIEW*\nVacancy: *${application.title}* at *${application.company_name}* (${ref})\n\n*Vacancy-specific cover letter*\n${pack.coverLetter}\n\n*Employer questions*\n${questions}\n\n*Required documents*\n${documents}${dpsaAdvertInstructions}${z83Instructions}\n\n*Still needed before an application can be approved*\n${missingInput}\n\n*Fit check:* ${pack.fit.score}% keyword overlap. This is not a hiring probability.\n` +
              (pack.aiFit?.requirementMatches?.length ? `\n*AI evidence insights — please check these:*\n${pack.aiFit.requirementMatches.slice(0, 4).map(item => `• ${item.requirement}: ${item.reason}\n  Your evidence: ${item.evidence.map(entry => entry.text).join(' / ')}`).join('\n')}\n` : '') +
              (pack.aiFit?.transferableSkills?.length ? `\n*Possible transferable strengths:*\n${pack.aiFit.transferableSkills.slice(0, 3).map(item => `• ${item.skill} — ${item.evidence.map(entry => entry.text).join(' / ')}`).join('\n')}\n` : '') +
              (pack.aiNarrativeDraft ? '\n\nAI-assisted professional wording has been prepared from your supplied information. Please check every statement.' : '') +
              `\nInspect the attached tailored CV. If every detail is accurate, reply *CV APPROVED ${ref}*. Then review the cover letter and answers and reply *PACK REVIEWED ${ref}*. Nothing has been shared or submitted. If required answers or documents are missing, approval will be blocked. You must separately approve this individual application with *APPROVE ${ref}*.`
            });
            await env.USERS_KV.put(packKey, JSON.stringify({
              applicationRef: ref, vacancyId: application.vacancy_id,
              cvStorageKey: `generated-cv/${token}`,
              vacancyRawJson: application.raw_json || '{}', candidateProfile,
              deliveredAt: Date.now(), reviewedAt: null, pack
            }), { expirationTtl: 7 * 24 * 60 * 60 });
            return { delivered: true, applicationRef: ref };
          };
          const jobSeekerOnboarding = getEmploymentCoreRuntime().jobSeekerOnboarding;
          const incoming = String(messageText).trim();
          employmentStage = 'read-job-onboarding-state';
          const onboardingState = await jobSeekerOnboarding.getOnboardingState(sender);
          employmentStage = 'check-saved-job-state';
          const hasSavedJobState = !!(await env?.USERS_KV?.get(`job_onboard:${sender}`));
          // The previous live test may already have persisted the new-user CV
          // question. If this is actually a returning candidate, restore their
          // saved profile step before routing the new job-search request.
          if (isJobSearchRequest && hasSavedJobState &&
              ['AWAITING_CV', 'AWAITING_CV_UPLOAD'].includes(onboardingState.step) &&
              !shouldAskForExistingCv({ hasDurableCandidate: hasDurableEmploymentCandidate, state: onboardingState })) {
            onboardingState.step = getReturningCandidateStep(onboardingState);
            onboardingState.isPaused = false;
            await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
          }
          const onboardingActive = hasSavedJobState && onboardingState.step !== 'COMPLETED' && !onboardingState.isPaused;
          // Only a grounded AI-confirmed answer to the exact current question may advance onboarding.
          const activeJourneyDisposition = frontDoorInterpretation?.ok === true
            ? classifyActiveJourneyMessage(frontDoorInterpretation.interpretation)
            : 'UNCLASSIFIED';
          // A shared disposition cannot safely advance one of several concurrent journeys.
          // Until the classifier returns an exact journey owner, only a sole active journey
          // may consume an answer or help response. New classified tasks remain routable.
          const hasSingleActiveJourney = activeJourneyContexts.length === 1;
          const activeJourneyAnswerOwner = frontDoorInterpretation?.interpretation?.active_journey_response?.journey_type ||
            (hasSingleActiveJourney ? activeJourneyContexts[0].type : null);
          const isActiveJourneyAnswer = activeJourneyDisposition === 'ANSWER' && !!activeJourneyAnswerOwner;
          const isEmploymentJourneyAnswer = isActiveJourneyAnswer && activeJourneyAnswerOwner === 'employment';
          const isCvReviewJourneyAnswer = isActiveJourneyAnswer && /^cv-review-/.test(activeJourneyAnswerOwner);
          const isApplicationPackJourneyAnswer = isActiveJourneyAnswer && /^application-pack-/.test(activeJourneyAnswerOwner);
          const isEmployerJourneyAnswer = isActiveJourneyAnswer && activeJourneyAnswerOwner === 'employer-screening-questions';
          const isEmployerJourneyHelp = activeJourneyDisposition === 'HELP' && activeJourneyAnswerOwner === 'employer-screening-questions';
          const activeJourneyHelpRequested = activeJourneyDisposition === 'HELP' && !!activeJourneyAnswerOwner;
          const isEmploymentJourneyHelp = activeJourneyHelpRequested && activeJourneyAnswerOwner === 'employment';
          const isCvReviewJourneyHelp = activeJourneyHelpRequested && /^cv-review-/.test(activeJourneyAnswerOwner);
          const startJobSearch = isJobSearchRequest;
          // Park the legacy work-history interview as one atomic journey transition.
          // Keep its exact question bank, index and answers; clear the session flag so
          // the next unrelated message cannot fall back into the old interview handler.
          const parkActiveWorkHistoryInterview = async () => {
            if (onboardingState.step !== 'WORK_HISTORY_INTERVIEW') return false;
            onboardingState.data.workHistoryInterview ||= { index: 0, answers: {} };
            onboardingState.data.workHistoryInterview.questions ||= getWorkHistoryQuestions(onboardingState);
            onboardingState.data.workHistoryInterviewPausedAt ||= Date.now();
            onboardingState.step = 'COMPLETED';
            onboardingState.isPaused = false;
            await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            const activeSession = await sessionEngine.getSession(sender);
            if (activeSession.jobOnboardingActive || activeSession.parkedJobOnboarding) {
              activeSession.jobOnboardingActive = false;
              activeSession.parkedJobOnboarding = false;
              await sessionEngine.saveSession(sender, activeSession);
            }
            return true;
          };
          // CV destination and operation come from the universal AI task, not
          // from a second phrase matcher after classification.
          const cvRequestTasks = frontDoorTasks.filter(task => task.intent === 'CV_REQUEST');
          // CV routing consumes constrained AI enums only; no synonym matching.
          const cvOperations = cvRequestTasks.map(task => task.entities?.operation);
          const checkCvCommand = cvOperations.includes('CHECK_SAVED');
          const regenerateCvCommand = cvOperations.includes('REGENERATE_DRAFT') || cvOperations.includes('CREATE_DRAFT');
          const sendCvCommand = cvOperations.includes('SEND_APPROVED');
          const replaceCvCommand = cvOperations.includes('REPLACE_DOCUMENT');
          const updateAcademicCvCommand = cvRequestTasks.some(task =>
            task.entities?.section === 'EDUCATION' && task.entities?.operation === 'UPDATE_SECTION'
          );
          const workHistoryUpdateCommand = cvRequestTasks.some(task =>
            task.entities?.section === 'WORK_EXPERIENCE' && task.entities?.operation === 'UPDATE_SECTION'
          );
          const educationUpdateCommand = updateAcademicCvCommand;
          const savedCvReviewQueue = onboardingState.data?.cvReviewQueue;
          const cvReviewQueueActive = savedCvReviewQueue?.status === 'ACTIVE' &&
            Array.isArray(savedCvReviewQueue.items) &&
            Number(savedCvReviewQueue.index || 0) < savedCvReviewQueue.items.length;
          // Resume is an idempotent control command. It must never become an answer
          // to the current profile question, even if a previous resume already cleared isPaused.
          const resumeJobSearch = hasSavedJobState && /^(resume|continue) job search$/i.test(incoming);
          const cancelJobSearch = /^(cancel|pause|stop|exit)( my)? job search$/i.test(incoming) || /^(cancel|pause|stop|exit) jobs$/i.test(incoming);
          const YES_JOB_CONSENT = /^(yes|y|yeah|yep|i do|i have)$/i;
          let employmentReply = null;

          const savedJobTitleQuery = /\b(?:what|wat|which)\b.*\b(?:job title|job titles|role|position)\b.*\b(?:saved|stored|profile|have you got)\b|\b(?:what|wat|which)\b.*\b(?:saved|stored)\b.*\b(?:job title|role|position)\b|\b(?:job title|role|position)\b.*\b(?:in|on) my profile\b/i.test(incoming);
          // Repair profile-lookup / RESUME commands that earlier versions accidentally
          // saved as answers. Inspect every stored answer field, not only education.
          const contaminatedAnswer = value =>
            typeof value === 'string' &&
            (/\b(?:what|wat|which)\b.*\b(?:job title|job titles|profile|saved role)\b/i.test(value) ||
             /^resume(?: job search)?$/i.test(value.trim()));
          const contaminatedFieldSteps = {
            highestEducation: 'EDUCATION',
            languages: 'LANGUAGES',
            targetRole: 'TARGET_ROLE',
            experienceAndSkills: 'EXPERIENCE_SKILLS',
            email: 'EMAIL'
          };
          if (resumeJobSearch) {
            const badField = Object.keys(contaminatedFieldSteps)
              .find(field => contaminatedAnswer(onboardingState.data?.[field]));
            if (badField) {
              delete onboardingState.data[badField];
              onboardingState.step = contaminatedFieldSteps[badField];
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            }
          }
          const cvJourneyAnswer = String(isEmploymentJourneyAnswer
            ? frontDoorInterpretation.interpretation.active_journey_response.answer_value || incoming
            : incoming).trim();
          const isCvDocumentConfirmation = /^(?:cv|resume|yes(?:,? this is my cv)?|yes it is my cv)$/i.test(cvJourneyAnswer);
          const isNotCvDocument = /^(?:other|no(?:,? this is not my cv)?|not my cv)$/i.test(cvJourneyAnswer);
          const isCvDetailsApproval = /^(?:yes|y|yeah|yep|correct|looks right|add (?:them|these details)|confirm)$/i.test(cvJourneyAnswer);
          const isCvDetailsDecline = /^(?:no|n|nope|cv only|attach (?:the )?cv only|do not add|don't add|leave them out)$/i.test(cvJourneyAnswer);
          if (checkCvCommand) {
            const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
            const profile = baseProfile.jobProfile && typeof baseProfile.jobProfile === 'object'
              ? baseProfile.jobProfile : {};
            const cvKey = String(
              onboardingState.data?.cvObjectKey ||
              profile.cvObjectKey ||
              onboardingState.data?.pendingCvDocument?.objectKey ||
              profile.pendingCvDocument?.objectKey || ''
            ).trim();
            if (!cvKey) {
              employmentReply = 'I cannot currently verify a saved CV file in your profile. Your profile and any existing documents have not been changed. If you still have the original CV, you can upload it again.';
            } else {
              let storedCv = null;
              try {
                storedCv = cvKey.startsWith('mrai-vault:')
                  ? await readVaultCv(env, sender, cvKey, false)
                  : await getCvStorage(env)?.get?.(cvKey);
              } catch {}
              if (!storedCv) {
                employmentReply = 'Your profile contains a CV record, but I could not verify that its private file is currently available. I have not sent, replaced or changed anything.';
              } else {
                const approval = String(onboardingState.data?.cvApproval || profile.cvApproval || 'NOT_RECORDED');
                const status = approval === 'APPROVED' ? 'approved' :
                  approval === 'PENDING_REVIEW' ? 'waiting for your review' : 'saved, but not marked approved';
                const fileName = String(onboardingState.data?.cvFileName || profile.cvFileName || 'your CV').slice(0, 100);
                employmentReply = 'Yes. I can verify a privately saved CV file (' + fileName + '). Its status is: ' + status + '. I have not sent, edited or shared it.';
              }
            }
          } else if (isEmploymentJourneyHelp && onboardingActive) {
            // Help is not an answer. Preserve the exact saved step and repeat
            // its current deterministic guidance; never advance or save the request.
            const currentQuestion = getJobSeekerCurrentQuestion(onboardingState.step);
            employmentReply = currentQuestion
              ? `No problem. I will keep this question open. ${currentQuestion}`
              : 'No problem. Your progress is saved. Please tell me which part of the current question you would like explained.';
          } else if (onboardingState.step === 'AWAITING_CV_CONFIRMATION' &&
              onboardingState.data?.cvReplacementPending !== true &&
              isEmploymentJourneyAnswer &&
              (isCvDocumentConfirmation || isNotCvDocument)) {
            if (isNotCvDocument) {
              const stepResult = await jobSeekerOnboarding.handleJobSeekerMessage(sender, 'OTHER');
              employmentReply = stepResult.text;
            } else {
              const pending = onboardingState.data?.pendingCvDocument || {};
              const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
              const pendingDocuments = Array.isArray(baseProfile.pendingDocuments) ? baseProfile.pendingDocuments : [];
              const document = pendingDocuments.find(item => item.objectKey === pending.objectKey);
              if (!document?.objectKey) {
                employmentReply = 'I could not find the privately stored CV record. Nothing has been imported or shared. Please upload the CV again.';
              } else {
                const draft = extractCandidateProfileDraft(document.extractedText || '');
                if (Object.keys(draft.fields || {}).length) {
                  onboardingState.data.pendingCvProfileDraft = {
                    fields: draft.fields,
                    objectKey: document.objectKey,
                    fileName: document.fileName,
                    contentType: document.contentType,
                    receivedAt: document.receivedAt
                  };
                  onboardingState.step = 'AWAITING_CV_PROFILE_CONFIRMATION';
                  await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                  const fields = draft.fields;
                  const preview = [
                    fields.email ? 'Email address found' : null,
                    fields.summary ? 'Professional summary found' : null,
                    fields.experience ? 'Work experience found' : null,
                    fields.education ? 'Education details found' : null,
                    fields.skills ? 'Skills found' : null,
                    fields.certifications ? 'Certifications found' : null,
                    fields.languages ? 'Languages found' : null
                  ].filter(Boolean);
                  employmentReply = 'I have read your CV and prepared a draft from its readable text.\n\n' +
                    preview.join('\n') +
                    (draft.warnings?.length ? '\n\n' + draft.warnings.join(' ') : '') +
                    '\n\nWould you like me to add these extracted details to your private job profile? Reply *yes* to add them, or *no* to attach the original CV only. Nothing is shared with an employer.';
                } else {
                  const jobProfile = mergeConfirmedCvFields({
                    ...(baseProfile.jobProfile || {}), ...(onboardingState.data || {})
                  }, {}, {
                    objectKey: document.objectKey, fileName: document.fileName,
                    contentType: document.contentType, receivedAt: document.receivedAt
                  });
                  delete jobProfile.pendingCvDocument;
                  delete jobProfile.pendingCvProfileDraft;
                  onboardingState.data = jobProfile;
                  const remainingDocuments = pendingDocuments.filter(item => item.objectKey !== document.objectKey);
                  await sessionEngine.onboardingEngine.saveUserProfile(sender, {
                    jobProfile, pendingDocuments: remainingDocuments
                  });
                  await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                  const stepResult = await jobSeekerOnboarding.handleJobSeekerMessage(sender, 'CV');
                  employmentReply = 'I could not reliably extract structured details, so I have not guessed or added any. Your original CV is attached privately. ' + stepResult.text;
                }
              }
            }
          } else if (onboardingState.step === 'AWAITING_CV_PROFILE_CONFIRMATION' && isEmploymentJourneyAnswer) {
            if (isCvDetailsApproval || isCvDetailsDecline) {
              const draft = onboardingState.data?.pendingCvProfileDraft || {};
              const pending = onboardingState.data?.pendingCvDocument || {};
              const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
              const pendingDocuments = Array.isArray(baseProfile.pendingDocuments) ? baseProfile.pendingDocuments : [];
              const document = pendingDocuments.find(item => item.objectKey === draft.objectKey) || {
                objectKey: draft.objectKey, fileName: draft.fileName, contentType: draft.contentType,
                receivedAt: draft.receivedAt
              };
              if (!draft.objectKey || !document.objectKey) {
                employmentReply = 'I could not retrieve the CV review details safely. Nothing has been imported or shared. Please upload the CV again.';
              } else {
                const jobProfile = mergeConfirmedCvFields({
                  ...(baseProfile.jobProfile || {}), ...(onboardingState.data || {})
                }, isCvDetailsApproval ? draft.fields || {} : {}, document);
                delete jobProfile.pendingCvProfileDraft;
                delete jobProfile.pendingCvDocument;
                onboardingState.data = { ...jobProfile, hasExistingCv: true, cvDocumentConfirmed: true };
                onboardingState.step = 'AWAITING_CV_CONFIRMATION';
                const remainingDocuments = pendingDocuments.filter(item => item.objectKey !== document.objectKey);
                await sessionEngine.onboardingEngine.saveUserProfile(sender, {
                  jobProfile: onboardingState.data, pendingDocuments: remainingDocuments
                });
                await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                const stepResult = await jobSeekerOnboarding.handleJobSeekerMessage(sender, 'CV');
                employmentReply = (isCvDetailsApproval
                  ? '✅ I have added the details you confirmed to your private job profile and attached the original CV. '
                  : 'The original CV is attached privately. I have not imported its extracted details. ') +
                  stepResult.text + ' Nothing has been shared with an employer.';
              }
            } else {
              employmentReply = getJobSeekerCurrentQuestion('AWAITING_CV_PROFILE_CONFIRMATION');
            }
          } else if (cvReviewQueueActive && regenerateCvCommand) {
            employmentReply = 'One clarification is still open. Please answer it or say *SKIP*. I will then prepare the new review draft.';
          } else if (cvReviewQueueActive && (isCvReviewJourneyAnswer || isCvReviewJourneyHelp) && !isCvRejectionCommand(incoming) && !/^CV APPROVED$/i.test(incoming)) {
            const queue = { ...savedCvReviewQueue };
            const currentCode = queue.items[Number(queue.index || 0)];
            const currentPrompt = getCvClarificationQuestion(currentCode);
            const isHelp = isCvReviewJourneyHelp || /^(help|options|explain|what do you mean|i don't understand|i do not understand|give me options)$/i.test(incoming);
            if (isHelp) {
              employmentReply = queue.awaitingEdit
                ? 'No problem. Please type the exact correction you want included, or say *SKIP* to leave this item unchanged.'
                : currentPrompt;
            } else {
              const profileSnapshot = getCvProfileWithInterviewAnswers(onboardingState.data || {});
              const result = applyCvClarification(profileSnapshot, currentCode, incoming);
              if (result.action === 'EDIT') {
                queue.awaitingEdit = true;
                onboardingState.data.cvReviewQueue = queue;
                await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                employmentReply = 'Please type the exact wording or correction you want included. I will not guess what you mean. You can say *SKIP* instead.';
              } else if (!result.resolved) {
                employmentReply = 'I could not match that response to this CV question. ' + (queue.awaitingEdit
                  ? 'Please type the exact correction, or say *SKIP*.'
                  : currentPrompt);
              } else {
                const updated = result.jobProfile;
                onboardingState.data.qualification = updated.qualification;
                onboardingState.data.experienceAndSkills = updated.experienceAndSkills;
                onboardingState.data.employmentHistory = updated.employmentHistory || {};
                const fieldByCode = {
                  GROSS_MARGIN_SCOPE_CLARIFICATION: 'grossMargin',
                  TURNOVER_SCOPE_CLARIFICATION: 'commercialTurnover',
                  SALES_TARGET_SCOPE_CLARIFICATION: 'salesTargets',
                  TARGET_PERFORMANCE_CONTEXT: 'targetPerformance',
                  HR_SCOPE_CLARIFICATION: 'hrWorkforceScope'
                };
                const interviewField = fieldByCode[currentCode];
                if (interviewField && onboardingState.data.workHistoryInterview?.answers) {
                  const nextValue = onboardingState.data.employmentHistory[interviewField];
                  if (nextValue === undefined) delete onboardingState.data.workHistoryInterview.answers[interviewField];
                  else onboardingState.data.workHistoryInterview.answers[interviewField] = nextValue;
                }
                queue.resolvedCodes = [...new Set([...(queue.resolvedCodes || []), currentCode])];
                queue.index = Number(queue.index || 0) + 1;
                queue.awaitingEdit = false;
                if (queue.index < queue.items.length) {
                  onboardingState.data.cvReviewQueue = queue;
                  employmentReply = 'Thanks. ' + getCvClarificationQuestion(queue.items[queue.index]);
                } else {
                  onboardingState.data.cvReviewQueue = { ...queue, status: 'COMPLETE', completedAt: Date.now() };
                  onboardingState.data.cvReviewClarificationsComplete = true;
                  employmentReply = 'Thanks. I have saved your clarifications. Send *regenerate my CV* and I will prepare a fresh review draft. Your existing CV remains unchanged until you approve the new draft.';
                }
                await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
              }
            }
          } else if (replaceCvCommand && hasSavedJobState && onboardingState.step === 'COMPLETED' && onboardingState.data?.cvObjectKey) {
            onboardingState.step = 'AWAITING_CV_UPLOAD';
            onboardingState.isPaused = false;
            onboardingState.data.cvReplacementPending = true;
            delete onboardingState.data.pendingCvDocument;
            await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            employmentReply = 'I will replace your saved CV only after you upload the new PDF and confirm it. Your current CV remains available, and its approval status will not change unless the replacement is confirmed. Please upload the improved CV as a PDF now.';
          } else if (replaceCvCommand) {
            employmentReply = 'I could not find a completed saved CV to replace. Nothing has been changed. Send *find jobs* to continue your job profile.';
          } else if (updateAcademicCvCommand) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'Please complete your current job-seeker profile first. Once it is saved, send *update my academic CV* to add your research, teaching and scholarly record.';
            } else {
              onboardingState.step = 'ACADEMIC_RESEARCH_PROFILE';
              onboardingState.isPaused = false;
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = getJobSeekerCurrentQuestion('ACADEMIC_RESEARCH_PROFILE');
            }


          } else if (educationUpdateCommand) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'Please complete your job-seeker profile first. Your current CV and approval status have not been changed.';
            } else {
              onboardingState.step = 'EDUCATION_UPDATE';
              onboardingState.isPaused = false;
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = EDUCATION_UPDATE_QUESTION;
            }
          } else if (onboardingState.step === 'EDUCATION_UPDATE' && isEmploymentJourneyAnswer) {
            const stepResult = await jobSeekerOnboarding.handleJobSeekerMessage(sender, incoming);
            if (stepResult.educationUpdateCompleted) {
              const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
              const savedProfile = await employment.upsertCandidate({
                phone: sender, name: baseProfile.name, profile: stepResult.candidateProfile || {}
              });
              employmentReply = savedProfile.success
                ? '✅ Your education details have been saved to your mrAI job profile. Your existing CV has not been replaced. Send *regenerate my CV* when you are ready for a new review draft.'
                : 'Your education answer is saved in your WhatsApp job-profile progress, but I could not sync it to your candidate record yet. Your existing CV is unchanged. Please send *find jobs* to retry.';
            } else {
              employmentReply = stepResult.text;
            }
          } else if (workHistoryUpdateCommand) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'Please complete your job-seeker profile first. Your current CV and approval status have not been changed.';
            } else {
              onboardingState.step = 'WORK_HISTORY_INTERVIEW';
              onboardingState.isPaused = false;
              if (onboardingState.data.workHistoryInterview && onboardingState.data.workHistoryInterviewPausedAt) {
                // Resume the exact paused interview, including its saved question bank,
                // current index and answers. Never rebuild it from a changed target role.
                onboardingState.data.workHistoryInterview.questions ||= getWorkHistoryQuestions(onboardingState);
                delete onboardingState.data.workHistoryInterviewPausedAt;
              } else {
                onboardingState.data.workHistoryInterview = {
                  index: 0, answers: {}, questions: getWorkHistoryQuestions(onboardingState)
                };
              }
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = getWorkHistoryInterviewQuestion(onboardingState);
            }
          } else if (startJobSearch && onboardingState.step === 'WORK_HISTORY_INTERVIEW') {
            // Snapshot a legacy interview's role-specific question bank BEFORE
            // changing the target role, so resume cannot silently rebuild it.
            // The new request is not an answer to the old interview. Preserve its
            // full state, update only an explicitly stated target role, and search.
            await parkActiveWorkHistoryInterview();
            const jobSearchTask = frontDoorTasks.find(task => task.intent === 'JOB_SEEKING');
            const requestedRole = String(
              jobSearchTask?.entities?.target_role || jobSearchTask?.entities?.role || ''
            ).trim();
            if (requestedRole) onboardingState.data.targetRole = requestedRole;
            await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
            const saved = await employment.upsertCandidate({
              phone: sender, name: baseProfile.name, profile: onboardingState.data || {}
            });
            if (!saved.success) {
              employmentReply = `I saved your new job-search request and preserved your previous interview progress, but could not refresh your job profile yet (${saved.status}). Please try again shortly.`;
            } else {
              const matches = await employment.findMatchingVacancies(onboardingState.data || {}, { limit: 5 });
              employmentReply = matches.vacancies.length
                ? '*Current verified job matches:*\n' + matches.vacancies.map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\n${item.application_url || 'Apply link not supplied by source'}`).join('\n\n')
                : 'I could not find a current verified vacancy matching that role and your area yet. Your previous work-history interview is saved and can be resumed later.';
            }
          } else if (onboardingState.step === 'WORK_HISTORY_INTERVIEW' && !regenerateCvCommand && !startJobSearch &&
              frontDoorTasks.length > 0) {
            // Snapshot legacy question banks before any other task can alter the
            // profile context used to generate role-specific questions.
            // A separate request interrupts this interview. Preserve its exact
            // question index and answers, then let the normal task router handle it.
            await parkActiveWorkHistoryInterview();
          } else if (onboardingState.step === 'WORK_HISTORY_INTERVIEW' && !regenerateCvCommand && !startJobSearch &&
              isEmploymentJourneyHelp) {
            employmentReply = 'No problem. I will keep this question open. ' + getWorkHistoryInterviewQuestion(onboardingState);
          } else if (onboardingState.step === 'WORK_HISTORY_INTERVIEW' && !regenerateCvCommand && !startJobSearch &&
              isEmploymentJourneyAnswer) {
            const interviewAnswer = frontDoorInterpretation.interpretation.active_journey_response.answer_value || incoming;
            const stepResult = await jobSeekerOnboarding.handleJobSeekerMessage(sender, interviewAnswer);
            if (stepResult.profileUpdateCompleted) {
              const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
              const savedProfile = await employment.upsertCandidate({
                phone: sender, name: baseProfile.name, profile: stepResult.candidateProfile || {}
              });
              if (savedProfile.success) {
                employmentReply = '✅ Your work-history answers have been saved to your mrAI job profile. Your existing CV has not been replaced. Send *regenerate my CV* when you are ready for a new review draft.';
              } else {
                employmentReply = 'Your answers are saved in your WhatsApp job-profile progress, but I could not sync them to your candidate record yet. Your existing CV is unchanged. Please send *find jobs* to retry the profile sync.';
              }
            } else {
              employmentReply = stepResult.text;
            }
          } else if (onboardingState.step === 'WORK_HISTORY_INTERVIEW' && !regenerateCvCommand && !startJobSearch &&
              !isActiveJourneyAnswer && !activeJourneyHelpRequested) {
            // An uncertain message is neither a CV answer nor a confirmed new task.
            // Keep the interview untouched and ask the user to clarify.
            employmentReply = frontDoorInterpretation?.interpretation?.clarifying_question ||
              'I could not confidently match that to your current work-history question or another request. Your interview answer has not been saved. Please clarify what you meant.';
          } else if (onboardingState.step === 'AWAITING_CV_CONFIRMATION' &&
              onboardingState.data?.cvReplacementPending === true &&
              isEmploymentJourneyAnswer && /^cv$/i.test(incoming.trim())) {
            const pending = onboardingState.data?.pendingCvDocument || {};
            const pendingKey = String(pending.objectKey || '');
            const resumeStore = getCvStorage(env);
            let uploadedCv = null;
            if (pendingKey.startsWith('mrai-vault:')) {
              const privateCv = await readVaultCv(env, sender, pendingKey, true);
              if (privateCv?.bytes instanceof Uint8Array) uploadedCv = encodeBase64(privateCv.bytes);
            } else if (pendingKey.startsWith('job-resumes/')) {
              uploadedCv = await resumeStore?.get?.(pendingKey);
            }
            if (!uploadedCv || !pending.replacement) {
              employmentReply = 'I could not retrieve the uploaded replacement CV safely. Your existing CV and its approval status are unchanged. Please send *replace my CV* to try again.';
            } else {
              const raw = atob(uploadedCv);
              const signature = raw.slice(0, 5);
              if (signature !== '%PDF-') {
                employmentReply = 'The replacement must be a valid PDF. Your existing CV and approval status are unchanged. Please send *replace my CV* and upload the improved PDF.';
              } else {
                const token = [...crypto.getRandomValues(new Uint8Array(32))]
                  .map(byte => byte.toString(16).padStart(2, '0')).join('');
                const newCvKey = `candidate-cv/${token}`;
                const savedAt = Date.now();
                await resumeStore.put(newCvKey, uploadedCv);
                const identityId = await findEmploymentCandidateIdentityId(env.DB, sender);
                const registered = identityId ? await registerCandidateCvDraft({
                  db: env.DB, identityId, documentObjectKey: newCvKey, documentVersion: String(savedAt)
                }) : { success: false, status: 'CANDIDATE_IDENTITY_NOT_FOUND' };
                if (!registered.success) {
                  employmentReply = 'I received the replacement PDF, but could not register its review record safely. Your current CV remains unchanged. Please try again later.';
                } else {
                const dbUpdate = await employment.updateCandidateProfile(sender, {
                  cvObjectKey: newCvKey, cvFileName: String(pending.fileName || 'Busani_Improved_CV.pdf').slice(0, 120),
                  cvGeneratedAt: savedAt, cvApproval: 'PENDING_REVIEW', cvApprovedAt: null
                });
                if (!dbUpdate.success) {
                  employmentReply = 'I received the replacement PDF, but could not update your saved job profile. Your current CV remains active and its approval status is unchanged. Please try again later.';
                } else {
                  onboardingState.data.cvObjectKey = newCvKey;
                  onboardingState.data.cvFileName = String(pending.fileName || 'Busani_Improved_CV.pdf').slice(0, 120);
                  onboardingState.data.cvGeneratedAt = savedAt;
                  onboardingState.data.cvApproval = 'PENDING_REVIEW';
                  onboardingState.data.cvApprovedAt = null;
                  delete onboardingState.data.cvReplacementPending;
                  delete onboardingState.data.pendingCvDocument;
                  onboardingState.step = 'COMPLETED';
                  await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                  onboardingState.data.cvDocumentId = registered.documentId;
                  employmentReply = '✅ Your improved CV has replaced the saved draft. Please review the PDF before using it. Its status is *NOT APPROVED* until you explicitly approve it. Nothing has been shared with an employer.';
                }
                }
              }
            }
          } else if (savedJobTitleQuery && hasSavedJobState) {
            // A profile question previously swallowed as an education answer is not valid profile data.
            const savedEducation = String(onboardingState.data?.highestEducation || '');
            if (/\b(?:what|wat)\b.*\b(job title|profile)\b/i.test(savedEducation)) {
              delete onboardingState.data.highestEducation;
              if (onboardingState.step === 'LANGUAGES') onboardingState.step = 'EDUCATION';
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            }
            const savedTitle = onboardingState.data?.targetRole;
            employmentReply = savedTitle
              ? `Your saved job title is: *${String(savedTitle).slice(0, 300)}*.`
              : 'I do not have a job title saved in your profile yet.';
          } else if (regenerateCvCommand && hasSavedJobState) {
            // CV generation is a separate task: checkpoint an active interview before
            // building the draft, while retaining its exact question bank and answers.
            await parkActiveWorkHistoryInterview();
            // Explicit CV regeneration interrupts (but does not complete or erase) an active
            // interview. Include captured answers in a read-only CV profile snapshot.
            // Build a separate pending review draft; never overwrite the saved/approved CV.
            const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
            const jobProfile = getCvProfileWithInterviewAnswers(onboardingState.data || {});
            const cvNarrative = await draftEmploymentNarrativeWithAI(env, jobProfile, { title: jobProfile.targetRole || jobProfile.intent });
            const cvProfile = cvNarrative.success && !jobProfile.professionalProfile && !jobProfile.researchProfile
              ? { ...jobProfile, professionalProfile: cvNarrative.professionalSummary } : jobProfile;
            const cvText = buildCv({ name: baseProfile.name, phone: sender, address: baseProfile.address, jobProfile: cvProfile, seekerType: cvProfile.seekerType });
            const audit = auditCvQuality({ cvText, jobProfile, name: baseProfile.name || '', phone: sender });
            onboardingState.data ||= {};
            const clarificationItems = onboardingState.data?.cvReviewClarificationsComplete
              ? [] : getCvClarificationQueue(audit);
            if (audit.passed && clarificationItems.length) {
              onboardingState.data.cvReviewQueue = {
                status: 'ACTIVE', items: clarificationItems, index: 0,
                resolvedCodes: [], awaitingEdit: false, startedAt: Date.now()
              };
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = 'Before I build the CV, I need to clarify a few important details. I will ask no more than four questions, one at a time. ' + getCvClarificationQuestion(clarificationItems[0]);
            } else if (!audit.passed) {
              employmentReply = 'I cannot create a reliable replacement CV yet. Your existing saved CV has not been changed. Please complete these missing essentials first: ' + audit.issues.filter(issue => issue.severity === 'blocker').map(issue => issue.message).join(' ');
            } else if (providerType !== 'GREEN_API' || !getCvStorage(env)?.put) {
              employmentReply = 'Your saved profile is ready, but secure PDF and Word delivery is not configured for this WhatsApp connection. Your existing CV remains unchanged.';
            } else {
              try {
                const pdfBytes = renderCvPdf(cvText);
                const docxBytes = renderCvDocx(cvText);
                let binary = '', docxBinary = '';
                for (let offset = 0; offset < docxBytes.length; offset += 0x8000) docxBinary += String.fromCharCode(...docxBytes.subarray(offset, offset + 0x8000));
                for (let offset = 0; offset < pdfBytes.length; offset += 0x8000) binary += String.fromCharCode(...pdfBytes.subarray(offset, offset + 0x8000));
                const token = [...crypto.getRandomValues(new Uint8Array(32))].map(byte => byte.toString(16).padStart(2, '0')).join('');
                const resumeStore = getCvStorage(env), pendingKey = `candidate-cv/${token}`;
                await resumeStore.put(pendingKey, btoa(binary));
                await resumeStore.put(`generated-cv/${token}`, btoa(binary), { expirationTtl: 600 });
                await resumeStore.put(`generated-cv-docx/${token}`, btoa(docxBinary), { expirationTtl: 600 });
                const pendingAt = Date.now();
                const identityId = await findEmploymentCandidateIdentityId(env.DB, sender);
                const registered = identityId ? await registerCandidateCvDraft({
                  db: env.DB, identityId, documentObjectKey: pendingKey, documentVersion: String(pendingAt)
                }) : { success: false, status: 'CANDIDATE_IDENTITY_NOT_FOUND' };
                if (!registered.success) throw new Error('CV draft could not be registered for candidate approval');
                await jobSeekerOnboarding.saveOnboardingState(sender, { ...onboardingState, data: { ...(onboardingState.data || {}), pendingCvObjectKey: pendingKey, pendingCvDocumentId: registered.documentId, pendingCvFileName: 'mrAI-CV.pdf', pendingCvGeneratedAt: pendingAt, pendingCvApproval: 'PENDING_REVIEW' } });
                await employment.updateCandidateProfile(sender, { pendingCvObjectKey: pendingKey, pendingCvFileName: 'mrAI-CV.pdf', pendingCvGeneratedAt: pendingAt, pendingCvApproval: 'PENDING_REVIEW' });
                const pdfUrl = new URL(`/employment/cv-download/${token}`, request.url).toString();
                await transportAdapter.sendGreenApiFile(sender, pdfUrl, 'mrAI-CV.pdf', 'This is a NEW CV review draft made from your saved profile. Your previous CV has not been replaced. Check every detail, then reply *CV APPROVED* to make this the active CV, or *CV NOT APPROVED* to reject it. Nothing is shared with an employer.');
                const docxUrl = new URL(`/employment/cv-download-docx/${token}`, request.url).toString();
                await transportAdapter.sendGreenApiFile(sender, docxUrl, 'mrAI-CV.docx', 'Editable Word copy of the new review draft.');
                const warnings = audit.issues.filter(issue => issue.severity !== 'blocker');
                employmentReply = warnings.length ? 'Please also check these items in the draft: ' + warnings.map(issue => issue.message).join(' ') : '';
              } catch (error) {
                console.error('[employment-cv] regeneration failed:', error?.message || 'unknown error');
                employmentReply = 'I could not generate and deliver the new CV draft. Your existing saved CV has not been changed.';
              }
            }
          } else if (regenerateCvCommand) {
            employmentReply = 'I could not find a completed saved job profile to rebuild your CV from. Your existing files have not been changed. Send *find jobs* to complete your profile first.';
          } else if (sendCvCommand && hasSavedJobState && onboardingState.step === 'COMPLETED') {
            // A resend is retrieval only. Never silently regenerate a replacement
            // CV or reset its review status when the original artifact is missing.
            // Only an explicitly approved active CV may be resent; pending review
            // drafts (including legacy raw intake exports) are never delivered here.
            if (onboardingState.data?.cvApproval !== 'APPROVED') {
              employmentReply = 'Your current CV is not approved for use yet, so I will not resend it. Send *regenerate my CV* to prepare a clean review draft, then approve it before requesting a copy.';
            } else {
            const savedCvKey = String(onboardingState.data?.cvObjectKey || '');
            const resumeStore = getCvStorage(env);
            const savedCv = savedCvKey.startsWith('candidate-cv/')
              ? await resumeStore?.get?.(savedCvKey)
              : null;
            if (!savedCv) {
              employmentReply = 'I can still access your saved job profile, but the original CV PDF is not available in secure storage. I have not generated a replacement or changed its review status. Your existing draft remains NOT APPROVED until you explicitly review a new draft.';
            } else if (providerType !== 'GREEN_API' || !resumeStore?.put) {
              employmentReply = 'Your saved CV is available, but PDF delivery is not configured for this WhatsApp connection. I have not changed the file or its review status.';
            } else {
              try {
                const token = [...crypto.getRandomValues(new Uint8Array(32))]
                  .map(byte => byte.toString(16).padStart(2, '0')).join('');
                await resumeStore.put(`generated-cv/${token}`, savedCv, { expirationTtl: 600 });
                const downloadUrl = new URL(`/employment/cv-download/${token}`, request.url).toString();
                await transportAdapter.sendGreenApiFile(sender, downloadUrl,
                  String(onboardingState.data?.cvFileName || 'mrAI-CV.pdf'),
                  'Here is your previously saved CV draft. Its existing review status has not been changed. Nothing has been shared with an employer.');
                // The file caption is the sole confirmation; do not send a second text.
                employmentReply = '';
              } catch (error) {
                console.error('[employment-cv] saved CV resend failed:', error?.message || 'unknown error');
                employmentReply = 'I could not resend your saved CV PDF just now. Your saved profile and CV review status have not been changed.';
              }
            }
            }
          } else if (sendCvCommand) {
            employmentReply = 'First complete your job-seeker profile by sending *find jobs*. Once it is complete, send *send my CV* to receive your PDF.';
          } else if (
            hasSavedJobState &&
            onboardingState.step === 'COMPLETED' &&
            YES_JOB_CONSENT.test(incoming) &&
            onboardingState.data?.applicationMandate === true
          ) {
            // A repeated YES after consent was saved is an idempotent confirmation,
            // never a fresh general-assistant intent (which could switch journeys).
            const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
            if (!baseProfile.name) {
              employmentReply = 'Your job-search permission is already saved. Complete your basic mrAI profile with your name, then send *find jobs* to continue.';
            } else {
              const saved = await employment.upsertCandidate({
                phone: sender, name: baseProfile.name, profile: onboardingState.data || {}
              });
              if (!saved.success) {
                employmentReply = 'Your YES permission is saved, but I could not refresh your job profile yet. Your answers are safe. Send *find jobs* to retry.';
              } else if (saved.authorised === true) {
                const queued = await employment.queueMatchingApplications(saved.candidateId, onboardingState.data || {});
                const pending = await employment.getPendingApplications(sender, { limit: 5 });
                for (const item of pending.applications || []) await deliverApplicationPack(item, onboardingState.data || {});
                employmentReply = (pending.applications || []).length
                  ? 'Your job-search permission is already saved. These application packs are ready for your review:\n' +
                    pending.applications.map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\nReference: *${item.application_ref}*\nReply *APPROVE ${item.application_ref}* or *DECLINE ${item.application_ref}*.`).join('\n\n')
                  : queued.status === 'NO_MATCHING_VACANCIES'
                    ? 'Your job-search permission is already saved. I could not find a current verified vacancy matching your profile yet. Send *find jobs* later to check again.'
                    : 'Your job-search permission is already saved. No applications are waiting for approval.';
              } else {
                employmentStage = 'find-matching-vacancies';
                const matches = await employment.findMatchingVacancies(onboardingState.data || {}, { limit: 5 });
                employmentReply = matches.vacancies.length
                  ? 'Your job-search permission is already saved. Current verified opportunities:\n' + matches.vacancies.map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\n${item.application_url || 'Apply link not supplied by source'}`).join('\n\n')
                  : 'Your job-search permission is already saved. I could not find a current verified vacancy matching your profile yet. Send *find jobs* later to check again.';
              }
            }
          } else if (cancelJobSearch && hasSavedJobState && onboardingState.step !== 'COMPLETED') {
            onboardingState.isPaused = true;
            await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            employmentReply = '⏸️ Job search paused. Your answers are saved. You can ask me about anything else; I will not continue job questions. Send RESUME JOB SEARCH whenever you want to continue.';
          } else if (startJobSearch && hasSavedJobState && onboardingState.step === 'COMPLETED') {
            // A new Core-authorised job request must refresh the saved role before
            // the completed-profile path upserts or searches the candidate.
            const jobSearchTask = frontDoorTasks.find(task => task.intent === 'JOB_SEEKING');
            const requestedRole = String(
              jobSearchTask?.entities?.target_role || jobSearchTask?.entities?.role || ''
            ).trim();
            if (requestedRole) {
              onboardingState.data = { ...(onboardingState.data || {}), targetRole: requestedRole };
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            }
            employmentStage = 'read-basic-user-profile';
            const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
            employmentStage = 'upsert-candidate';
            const saved = await employment.upsertCandidate({
              phone: sender, name: baseProfile.name, profile: onboardingState.data || {}
            });
            if (!saved.success) {
              employmentReply = `I could not refresh your job profile yet (${saved.status}). Please check that your name, target role and town/suburb are saved, then try again.`;
            } else if (saved.authorised === true) {
              employmentStage = 'queue-matching-applications';
              const queued = await employment.queueMatchingApplications(saved.candidateId, onboardingState.data);
              employmentStage = 'read-pending-applications';
              const pending = await employment.getPendingApplications(sender, { limit: 5 });
              employmentReply = (pending.applications || []).length
                ? '*Current verified job matches — review the application pack before deciding:*\n' +
                  pending.applications.map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\nReference: *${item.application_ref}*\nReply *APPROVE ${item.application_ref}* or *DECLINE ${item.application_ref}*.`).join('\n\n')
                : queued.status === 'NO_MATCHING_VACANCIES'
                  ? 'I could not find a current verified vacancy matching your role and area. I will not invent opportunities. What location or area would you prefer, or would you like to broaden the role keywords?'
                  : 'Your job search is refreshed. No new applications are waiting for your approval.';
            } else {
              const matches = await employment.findMatchingVacancies(onboardingState.data || {}, { limit: 5 });
              employmentReply = matches.vacancies.length
                ? '*Current verified job matches:*\n' + matches.vacancies.map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\n${item.application_url || 'Apply link not supplied by source'}`).join('\n\n') + '\n\nYou have not authorised applications. Send *ENABLE JOB APPLICATIONS* if you want mrAI to prepare applications for your separate approval.'
                : 'I could not find a current verified vacancy matching your role and area. Try again later.';
            }
          } else if (startJobSearch || (onboardingActive && isEmploymentJourneyAnswer) || resumeJobSearch) {
            if (resumeJobSearch) {
              onboardingState.isPaused = false;
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            }
            if (startJobSearch && hasSavedJobState && onboardingState.isPaused) {
              onboardingState.isPaused = false;
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            }
            if (startJobSearch && !hasSavedJobState) {
              await jobSeekerOnboarding.saveOnboardingState(sender, {
                step: 'AWAITING_CV', seekerType: 'GENERAL',
                data: { intent: incoming }
              });
            } else if (startJobSearch && hasSavedJobState &&
                onboardingState.step !== 'COMPLETED' &&
                !Object.prototype.hasOwnProperty.call(onboardingState.data || {}, 'hasExistingCv') &&
                shouldAskForExistingCv({ hasDurableCandidate: hasDurableEmploymentCandidate, state: onboardingState })) {
              // Upgrade an in-progress legacy onboarding journey without discarding
              // existing answers. Ask about the user's CV before collecting more facts.
              onboardingState.step = 'AWAITING_CV';
              onboardingState.isPaused = false;
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
            }
            // RESUME is a control command, never an answer to the current profile question.
          const stepResult = await jobSeekerOnboarding.handleJobSeekerMessage(sender, (startJobSearch || resumeJobSearch) ? '' : (isEmploymentJourneyAnswer && frontDoorInterpretation.interpretation.active_journey_response.answer_value ? frontDoorInterpretation.interpretation.active_journey_response.answer_value : incoming));
            if (stepResult.completed) {
              employmentStage = 'read-basic-user-profile';
              const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
              if (!baseProfile.name) {
                employmentReply = 'Your job-seeker answers are saved. First complete your basic mrAI setup by sending *hello*, so your verified profile has your name. Then send *find jobs* to finish registration.';
              } else {
                employmentStage = 'upsert-candidate';
                const saved = await employment.upsertCandidate({
                  phone: sender, name: baseProfile.name, profile: stepResult.candidateProfile
                });
                if (!saved.success) {
                  employmentReply = `I saved your answers, but could not register your job profile yet (${saved.status}). Please check that your target role and town/suburb are complete, then send *find jobs* again.`;
                } else if (getCvMissingFields(stepResult.candidateProfile || {}).length) {
                  const missing = getCvMissingFields(stepResult.candidateProfile || {});
                  const first = missing[0];
                  const repairState = await jobSeekerOnboarding.getOnboardingState(sender);
                  repairState.step = first === 'targetRole' ? 'CV_REPAIR_TARGET_ROLE' : 'CV_REPAIR_EXPERIENCE_SKILLS';
                  repairState.cvRepairNeedsExperience = missing.includes('experienceAndSkills');
                  repairState.isPaused = false;
                  if (first === 'targetRole') delete repairState.data.targetRole;
                  if (first === 'experienceAndSkills') delete repairState.data.experienceAndSkills;
                  await jobSeekerOnboarding.saveOnboardingState(sender, repairState);
                  employmentReply = first === 'targetRole'
                    ? 'Your job profile is saved, but I am holding the CV because the work-seeking title is missing or invalid. What specific job title or roles should appear under WORK SOUGHT?'
                    : 'Your job profile is saved, but I am holding the CV because the work history and skills answer is missing or invalid. Please describe your actual experience and practical skills. If you have never worked, say so and describe relevant projects, volunteering or training.';
                } else {
                  const candidateCvProfile = stepResult.candidateProfile || {};
                  const cvNarrative = await draftEmploymentNarrativeWithAI(env, candidateCvProfile, {
                    title: candidateCvProfile.targetRole || candidateCvProfile.intent
                  });
                  const cvProfileForDocument = cvNarrative.success && !candidateCvProfile.professionalProfile && !candidateCvProfile.researchProfile
                    ? { ...candidateCvProfile, professionalProfile: cvNarrative.professionalSummary } : candidateCvProfile;
                  const cvText = buildCv({
                    name: baseProfile.name,
                    phone: sender,
                    address: baseProfile.address,
                    jobProfile: cvProfileForDocument,
                    seekerType: cvProfileForDocument.seekerType
                  });
                  let cvDelivered = false;
                  if (providerType === 'GREEN_API' && getCvStorage(env)?.put) {
                    try {
                      const pdfBytes = renderCvPdf(cvText);
                      const docxBytes = renderCvDocx(cvText);
                      let binary = '';
                      let docxBinary = '';
                      for (let offset = 0; offset < docxBytes.length; offset += 0x8000) {
                        docxBinary += String.fromCharCode(...docxBytes.subarray(offset, offset + 0x8000));
                      }
                      for (let offset = 0; offset < pdfBytes.length; offset += 0x8000) {
                        binary += String.fromCharCode(...pdfBytes.subarray(offset, offset + 0x8000));
                      }
                      const token = [...crypto.getRandomValues(new Uint8Array(32))]
                        .map(byte => byte.toString(16).padStart(2, '0')).join('');
                      const resumeStore = getCvStorage(env);
                      const cvBytesBase64 = btoa(binary);
                      const durableCvKey = `candidate-cv/${token}`;
                      await resumeStore.put(durableCvKey, cvBytesBase64);
                      const identityId = await findEmploymentCandidateIdentityId(env.DB, sender);
                      const registered = identityId ? await registerCandidateCvDraft({
                        db: env.DB, identityId, documentObjectKey: durableCvKey, documentVersion: String(Date.now())
                      }) : { success: false, status: 'CANDIDATE_IDENTITY_NOT_FOUND' };
                      if (!registered.success) throw new Error('CV draft could not be registered for candidate approval');
                      await resumeStore.put(`generated-cv/${token}`, cvBytesBase64, { expirationTtl: 600 });
                      await resumeStore.put(`generated-cv-docx/${token}`, btoa(docxBinary), { expirationTtl: 600 });
                      stepResult.candidateProfile.cvObjectKey = durableCvKey;
                      stepResult.candidateProfile.cvFileName = 'mrAI-CV.pdf';
                      stepResult.candidateProfile.cvGeneratedAt = Date.now();
                      stepResult.candidateProfile.cvApproval = 'PENDING_REVIEW';
                      stepResult.candidateProfile.cvApprovedAt = null;
                      stepResult.candidateProfile.cvDocumentId = registered.documentId;
                      await jobSeekerOnboarding.saveOnboardingState(sender, {
                        ...onboardingState, data: { ...(onboardingState.data || {}), ...stepResult.candidateProfile }
                      });
                      await employment.updateCandidateProfile(sender, {
                        cvObjectKey: durableCvKey, cvFileName: 'mrAI-CV.pdf',
                        cvGeneratedAt: stepResult.candidateProfile.cvGeneratedAt,
                        cvApproval: 'PENDING_REVIEW', cvApprovedAt: null
                      });
                      const downloadUrl = new URL(`/employment/cv-download/${token}`, request.url).toString();
                      await transportAdapter.sendGreenApiFile(sender, downloadUrl, 'mrAI-CV.pdf',
                        'Your CV PDF draft is attached. An editable Word copy follows. Check every detail. Reply *CV APPROVED* only if it is accurate, or *CV NOT APPROVED* if it is not. Nothing is shared with an employer without your separate approval.');
                      const docxDownloadUrl = new URL(`/employment/cv-download-docx/${token}`, request.url).toString();
                      await transportAdapter.sendGreenApiFile(sender, docxDownloadUrl, 'mrAI-CV.docx',
                        'Editable Word version of your CV. It contains the same draft information as the PDF.');
                      cvDelivered = true;
                    } catch (error) {
                      console.error('[employment-cv] delivery failed:', error?.message || 'unknown error');
                    }
                  }
                  // The PDF caption already confirms delivery and explains CV review.
                  // Keep this follow-up focused on vacancy results to avoid duplicate confirmations.
                  employmentReply = cvDelivered
                    ? ''
                    : 'Your job profile is registered. I could not securely deliver the PDF in this chat yet, so I will not claim it was sent. Your answers remain saved.';
                  if (saved.authorised === true) {
                    const queued = await employment.queueMatchingApplications(saved.candidateId, stepResult.candidateProfile);
                    const pending = await employment.getPendingApplications(sender, { limit: 5 });
                    employmentReply += queued.status === 'NO_MATCHING_VACANCIES'
                      ? `${employmentReply ? ' ' : ''}I could not find a verified, current vacancy matching your role and area yet.`
                      : `${employmentReply ? '\n\n' : ''}Current verified matches (nothing is submitted until you approve each one):\n` +
                        (pending.applications || []).map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\nReference: *${item.application_ref}*\nReply *APPROVE ${item.application_ref}* or *DECLINE ${item.application_ref}*.`).join('\n\n');
                  } else {
                    const matches = await employment.findMatchingVacancies(stepResult.candidateProfile, { limit: 5 });
                    employmentReply += matches.vacancies.length
                      ? `${employmentReply ? '\n\n' : ''}Verified vacancies matching your details:\n` + matches.vacancies.map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\n${item.application_url || 'Apply link not supplied by source'}`).join('\n\n') + '\n\nYou have not authorised applications. Send *ENABLE JOB APPLICATIONS* if you want mrAI to prepare applications for your separate approval.'
                      : `${employmentReply ? '\n\n' : ''}I could not find a current verified vacancy matching your role and area yet. Send *find jobs* later to check again.`;
                  }
                }
              }
            } else {
              employmentReply = stepResult.text;
            }
          } else if (/^cv approved$/i.test(incoming)) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'I cannot find a completed job profile to attach this CV approval to.';
            } else {
              onboardingState.data ||= {};
              const candidateIdentityId = await findEmploymentCandidateIdentityId(env.DB, sender);
              let reviewDocumentId = onboardingState.data.pendingCvDocumentId || onboardingState.data.cvDocumentId || null;
              const reviewObjectKey = onboardingState.data.pendingCvObjectKey || onboardingState.data.cvObjectKey || null;
              const reviewVersion = onboardingState.data.pendingCvGeneratedAt || onboardingState.data.cvGeneratedAt || null;
              if (!reviewDocumentId && candidateIdentityId && reviewObjectKey && reviewVersion) {
                const registered = await registerCandidateCvDraft({
                  db: env.DB, identityId: candidateIdentityId,
                  documentObjectKey: reviewObjectKey, documentVersion: String(reviewVersion)
                });
                if (registered.success) {
                  reviewDocumentId = registered.documentId;
                  if (onboardingState.data.pendingCvObjectKey) onboardingState.data.pendingCvDocumentId = reviewDocumentId;
                  else onboardingState.data.cvDocumentId = reviewDocumentId;
                }
              }
              const hasPendingReplacement = !!onboardingState.data.pendingCvObjectKey &&
                onboardingState.data.pendingCvApproval === 'PENDING_REVIEW';
              const hasInitialReviewDraft = !!onboardingState.data.cvObjectKey &&
                onboardingState.data.cvApproval === 'PENDING_REVIEW';
              const registryApproval = hasPendingReplacement || hasInitialReviewDraft
                ? (candidateIdentityId && reviewDocumentId
                  ? await approveCandidateCvDraft({ db: env.DB, identityId: candidateIdentityId, documentId: reviewDocumentId, candidateConfirmed: true })
                  : { success: false, status: 'CV_DRAFT_NOT_REGISTERED' })
                : { success: false, status: 'NO_PENDING_REVIEW_DRAFT' };
              if (!hasPendingReplacement && !hasInitialReviewDraft) {
                employmentReply = 'There is no CV draft awaiting your approval. Your saved CV status has not changed. Send *regenerate my CV* if you want a new review draft.';
              } else if (!registryApproval.success) {
                employmentReply = 'I could not verify this exact CV draft in the candidate approval registry. Nothing has been approved or replaced. Please ask me to regenerate the CV draft.';
              } else {
                if (hasPendingReplacement) {
                  onboardingState.data.previousCvObjectKey = onboardingState.data.cvObjectKey || null;
                  onboardingState.data.previousCvFileName = onboardingState.data.cvFileName || null;
                  onboardingState.data.cvObjectKey = onboardingState.data.pendingCvObjectKey;
                  onboardingState.data.cvDocumentId = reviewDocumentId;
                  onboardingState.data.cvFileName = onboardingState.data.pendingCvFileName || 'mrAI-CV.pdf';
                  onboardingState.data.cvGeneratedAt = onboardingState.data.pendingCvGeneratedAt || Date.now();
                  onboardingState.data.pendingCvObjectKey = null;
                  onboardingState.data.pendingCvDocumentId = null;
                  onboardingState.data.pendingCvFileName = null;
                  onboardingState.data.pendingCvApproval = 'APPROVED';
                  onboardingState.data.pendingCvApprovedAt = Date.now();
                }
                onboardingState.data.cvApproval = 'APPROVED';
                onboardingState.data.cvApprovedAt = Date.now();
                await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                await employment.updateCandidateProfile(sender, {
                  cvObjectKey: onboardingState.data.cvObjectKey || null,
                  cvFileName: onboardingState.data.cvFileName || null,
                  cvGeneratedAt: onboardingState.data.cvGeneratedAt || null,
                  cvApproval: 'APPROVED', cvApprovedAt: onboardingState.data.cvApprovedAt,
                  pendingCvObjectKey: null, pendingCvFileName: null, pendingCvApproval: 'APPROVED'
                });
                employmentReply = 'Your CV approval is recorded. This does not submit or share your CV. I will still ask for your separate approval for each application.';
              }
            }
          } else if (/^(cv changes)$/i.test(incoming) || isCvRejectionCommand(incoming)) {
            if (hasSavedJobState) {
              onboardingState.data ||= {};
              const rejectingPendingDraft = !!onboardingState.data.pendingCvObjectKey;
              if (rejectingPendingDraft) {
                const candidateIdentityId = await findEmploymentCandidateIdentityId(env.DB, sender);
                const pendingDocumentId = onboardingState.data.pendingCvDocumentId;
                if (candidateIdentityId && pendingDocumentId) {
                  const rejected = await rejectCandidateCvDraft({
                    db: env.DB, identityId: candidateIdentityId,
                    documentId: pendingDocumentId, candidateConfirmed: true
                  });
                  if (!rejected.success) {
                    employmentReply = 'I could not update the CV review record safely. Your saved CV and its approval status are unchanged. Please try again.';
                  }
                }
                if (!employmentReply) {
                onboardingState.data.pendingCvObjectKey = null;
                onboardingState.data.pendingCvFileName = null;
                onboardingState.data.pendingCvGeneratedAt = null;
                onboardingState.data.pendingCvApproval = 'CHANGES_REQUESTED';
                await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                await employment.updateCandidateProfile(sender, {
                  pendingCvObjectKey: null, pendingCvFileName: null,
                  pendingCvGeneratedAt: null, pendingCvApproval: 'CHANGES_REQUESTED'
                });
                employmentReply = 'The new CV draft has been rejected. Your previous saved CV and its approval status are unchanged. Nothing has been shared with an employer.';
                }
              } else {
                onboardingState.data.cvApproval = 'CHANGES_REQUESTED';
                onboardingState.data.cvApprovedAt = null;
                await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
                await employment.updateCandidateProfile(sender, {
                  cvApproval: 'CHANGES_REQUESTED', cvApprovedAt: null
                });
                employmentReply = 'Your active CV is marked not approved and will not be used. Your job profile remains saved. Send *regenerate my CV* when you want a new review draft.';
              }
            } else {
              employmentReply = 'I could not find a saved job profile. Nothing has been changed.';
            }
          } else if (/^(stop|revoke|disable) job applications$/i.test(incoming)) {
            const revoked = await employment.revokeCandidateMandate(sender);
            if (revoked.success) {
              if (hasSavedJobState) {
                onboardingState.data ||= {};
                onboardingState.data.applicationMandate = false;
                onboardingState.data.consentAt = null;
                onboardingState.data.consentRevokedAt = Date.now();
                await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
              }
              employmentReply = 'Your job-application permission has been revoked. Any applications still waiting in the queue have been cancelled. An application already being submitted to an employer may not be recallable; check *MY JOB APPLICATIONS* for its recorded status.';
            } else {
              employmentReply = revoked.status === 'CANDIDATE_NOT_FOUND'
                ? 'I could not find a registered job profile to revoke.'
                : 'I could not confirm the permission change. Nothing has been reported as revoked; please try again or contact support.';
            }
          } else if (/^enable job applications$/i.test(incoming)) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'First send *find jobs* and complete your job-seeker profile. Then you can enable application preparation.';
            } else {
              onboardingState.step = 'EMPLOYMENT_MANDATE';
              onboardingState.isPaused = false;
              await jobSeekerOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = (await jobSeekerOnboarding.handleJobSeekerMessage(sender, '')).text;
            }
          } else {
            const approveMatch = incoming.match(/^(approve|yes approve)\s+(MR-[A-Z0-9-]+)$/i);
            const declineMatch = incoming.match(/^(decline|no)\s+(MR-[A-Z0-9-]+)$/i);
            const appliedMatch = incoming.match(/^(?:applied|i applied|done)\s+(MR-[A-Z0-9-]+)$/i);
            const outcomeMatch = incoming.match(/^(INTERVIEW|REJECTED|OFFER|WITHDRAWN)\s+(MR-[A-Z0-9-]+)$/i);
            if (/^pack reviewed\s+MR-[A-Z0-9-]+$/i.test(incoming)) {
              const ref = incoming.match(/^pack reviewed\s+(MR-[A-Z0-9-]+)$/i)[1].toUpperCase();
              const key = `employment_application_pack:${String(sender || '').replace(/[^0-9]/g, '')}:${ref}`;
              const raw = await env?.USERS_KV?.get?.(key);
              let record = null;
              try { record = raw ? JSON.parse(raw) : null; } catch {}
              if (!record?.deliveredAt || !record?.pack?.readyForCandidateReview) {
                employmentReply = 'I cannot confirm that a complete application pack was delivered for that reference. Nothing has been approved. Send *find jobs* to refresh your matches.';
              } else {
                const unansweredIndex = (record.pack.screeningAnswers || []).findIndex(item => !item.answer);
                if (unansweredIndex >= 0) {
                  record.awaitingQuestionIndex = unansweredIndex + 1;
                  record.reviewedAt = null;
                  await env.USERS_KV.put(key, JSON.stringify(record), { expirationTtl: 7 * 24 * 60 * 60 });
                  const activeKey = `employment_application_pack_active:${String(sender || '').replace(/[^0-9]/g, '')}`;
                  await env.USERS_KV.put(activeKey, ref, { expirationTtl: 7 * 24 * 60 * 60 });
                  const question = record.pack.screeningAnswers[unansweredIndex];
                  employmentReply = question.z83Confirmation
                    ? `Before this public-service application can be completed, please finish the official Z83 form privately: ${record.pack.z83Support?.formUrl || 'use the official DPSA Z83 form'}. Do not send sensitive declarations in WhatsApp.\n\n*${unansweredIndex + 1}. ${question.question}*`
                    : `Before this application can be completed, I need your answer to one employer question.\n\n*${unansweredIndex + 1}. ${question.question}*\nPlease answer in your own words. I will not invent an answer.`;
                } else {
                  record.reviewedAt = Date.now();
                  delete record.awaitingQuestionIndex;
                  await env.USERS_KV.put(key, JSON.stringify(record), { expirationTtl: 7 * 24 * 60 * 60 });
                  const missing = Array.isArray(record.pack.missingCandidateInput) ? record.pack.missingCandidateInput : [];
                  const z83Note = record.pack.z83CompletionReported
                    ? ' Your Z83 completion is recorded as your confirmation only; mrAI has not independently verified or submitted the form.'
                    : '';
                  employmentReply = missing.length || record.pack.readyForSubmission !== true
                    ? `Your pack for *${ref}* is reviewed, but the application is NOT complete. I will not accept approval yet. Still needed:\n${missing.length ? missing.map(item => '• ' + item).join('\n') : 'Please update the missing candidate details or documents, then ask me to refresh this pack.'}\nNothing has been submitted.`
                    : `Your complete application pack for *${ref}* is marked as reviewed.${z83Note} Nothing has been submitted. To authorise this one application, reply *APPROVE ${ref}*. Otherwise reply *DECLINE ${ref}*.`;
                }
              }
              } else if (/^cv approved MR-[A-Z0-9-]+$/i.test(incoming)) {
              const ref = incoming.match(/^cv approved (MR-[A-Z0-9-]+)$/i)[1].toUpperCase();
              const key = `employment_application_pack:${String(sender || '').replace(/[^0-9]/g, '')}:${ref}`;
              const raw = await env?.USERS_KV?.get?.(key);
              let record = null;
              try { record = raw ? JSON.parse(raw) : null; } catch {}
              if (!record?.deliveredAt || record?.pack?.readyForCandidateReview !== true || !record?.pack?.cv?.text) {
                employmentReply = `I cannot find a delivered tailored CV draft for *${ref}*. Nothing has been approved. Refresh the application pack first.`;
              } else {
                const cvStore = getCvStorage(env);
                let cvBytes = null;
                try { cvBytes = record.cvStorageKey ? await cvStore?.get?.(record.cvStorageKey) : null; } catch {}
                if (typeof cvBytes !== 'string' || !record.pack.candidateId) {
                  employmentReply = `I could not retrieve the exact tailored CV file for *${ref}*. Nothing has been approved. Please refresh the application pack and review it again.`;
                } else {
                  const durableCvKey = `candidate-application-cv/${record.pack.candidateId}/${ref}.pdf`;
                  let approvedCvSha256 = null;
                  try {
                    const binary = atob(cvBytes);
                    const fileBytes = new Uint8Array(binary.length);
                    for (let offset = 0; offset < binary.length; offset += 0x8000) {
                      const end = Math.min(binary.length, offset + 0x8000);
                      for (let i = offset; i < end; i++) fileBytes[i] = binary.charCodeAt(i);
                    }
                    const digest = await crypto.subtle.digest('SHA-256', fileBytes);
                    approvedCvSha256 = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
                    await cvStore.put(durableCvKey, cvBytes);
                    const savedCv = await employment.updateCandidateProfile(sender, {
                      applicationCvDocuments: {
                        [ref]: {
                          objectKey: durableCvKey, fileName: `mrAI-${ref}-CV.pdf`,
                          contentType: 'application/pdf', classification: 'CV',
                          approved: true, approvedAt: Date.now(), sha256: approvedCvSha256,
                          version: record.pack.packVersion || ref
                        }
                      }
                    });
                    if (!savedCv.success) throw new Error('Candidate CV approval record could not be saved');
                    record.cvApprovedAt = Date.now();
                    record.cvApprovedVersion = record.pack.packVersion || ref;
                    record.cvApprovedSha256 = approvedCvSha256;
                    record.approvedCvObjectKey = durableCvKey;
                    await env.USERS_KV.put(key, JSON.stringify(record), { expirationTtl: 7 * 24 * 60 * 60 });
                    employmentReply = `Your tailored CV for *${ref}* is explicitly approved and securely saved for this application only. Please review the rest of the pack and reply *PACK REVIEWED ${ref}*; the application itself still needs separate approval.`;
                  } catch {
                    employmentReply = `I could not securely save the approved CV for *${ref}*. Nothing has been approved for submission. Please try again.`;
                  }
                }
              }
                          } else if (approveMatch) {
              const ref = approveMatch[2].toUpperCase();
              const key = `employment_application_pack:${String(sender || '').replace(/[^0-9]/g, '')}:${ref}`;
              const raw = await env?.USERS_KV?.get?.(key);
              let record = null;
              try { record = raw ? JSON.parse(raw) : null; } catch {}
              if (!record?.deliveredAt || !record?.cvApprovedAt || !/^[a-f0-9]{64}$/.test(record.cvApprovedSha256 || '')) {
                employmentReply = `I have not recorded explicit approval of the tailored CV for *${ref}*. Nothing has been approved or submitted. Inspect it and reply *CV APPROVED ${ref}* only if accurate.`;
              } else if (!record?.reviewedAt) {
                employmentReply = `I have not recorded your review of the complete application pack for *${ref}*. Nothing has been submitted. Review the cover letter and answers, then reply *PACK REVIEWED ${ref}*.`;
              } else if (record.pack?.readyForSubmission !== true || (record.pack?.missingCandidateInput || []).length > 0) {
                const missing = Array.isArray(record.pack?.missingCandidateInput) ? record.pack.missingCandidateInput : [];
                employmentReply = `I cannot approve *${ref}* yet. Required candidate information is still missing:\n${missing.length ? missing.map(item => '• ' + item).join('\n') : 'The pack has not passed its completeness check.'}\nNothing has been approved or submitted.`;
              } else {
                if (!record.approvedCvObjectKey || !record.candidateProfile || !record.pack?.vacancySnapshot) {
                  employmentReply = `I cannot safely approve *${ref}* because the exact reviewed candidate snapshot or approved CV is missing. Nothing has been submitted. Please refresh and review the application pack again.`;
                } else {
                  const frozenCandidateProfile = {
                    ...record.candidateProfile,
                    applicationCoverLetter: record.pack.coverLetter || '',
                    leverAnswers: { ...(record.candidateProfile.leverAnswers || {}), ...Object.fromEntries((record.pack.screeningAnswers || []).filter(item => item?.question && item?.answer).map(item => [item.question, item.answer])) },
                    applicationCvDocuments: { ...(record.candidateProfile.applicationCvDocuments || {}), [ref]: { objectKey: record.approvedCvObjectKey, fileName: `mrAI-${ref}-CV.pdf`, contentType: 'application/pdf', classification: 'CV', approved: true, approvedAt: record.cvApprovedAt, sha256: record.cvApprovedSha256, version: record.cvApprovedVersion } }
                  };
                  const approvedSnapshot = { candidateId: record.pack.candidateId, applicationRef: ref, packVersion: record.pack.packVersion, candidateProfile: frozenCandidateProfile, vacancySnapshot: record.pack.vacancySnapshot, vacancyRawJson: record.vacancyRawJson || '{}', cvObjectKey: record.approvedCvObjectKey, cvSha256: record.cvApprovedSha256, coverLetter: record.pack.coverLetter || '', screeningAnswers: record.pack.screeningAnswers || [], approvedAt: Date.now() };
                  const result = await employment.approveApplication(sender, ref, approvedSnapshot);
                employmentReply = result.success
                  ? `✅ Your separate approval for *${result.title}* at *${result.companyName}* is recorded. The application is queued. I will report submission only after the employer system confirms receipt.`
                  : result.status === 'VACANCY_STALE'
                    ? 'That vacancy is no longer current and verified, so I did not approve or submit it. Send *find jobs* for fresh matches.'
                    : result.status === 'APPLICATION_NOT_FOUND'
                      ? 'I could not find that application reference on your account. Please check the reference and try again.'
                      : 'That application is no longer awaiting approval. Send *my job applications* to check its status.';
                }
              }
            } else if (outcomeMatch) {
              const result = await employment.recordCandidateReportedOutcome(sender, outcomeMatch[2], outcomeMatch[1]);
              const outcomeLabels = { INTERVIEW_INVITATION: 'an interview invitation', REJECTION: 'a rejection', OFFER_RECEIVED: 'a job offer', CANDIDATE_WITHDRAWAL: 'your withdrawal' };
              employmentReply = result.success
                ? `I have recorded your report of ${outcomeLabels[result.outcome] || 'an application update'} for *${result.title}* at *${result.companyName}*. This is your update; the employer has not independently confirmed it.`
                : result.status === 'APPLICATION_NOT_SUBMITTED'
                  ? 'I can only record an interview, rejection, offer or withdrawal after the application has been recorded as submitted.'
                  : 'I could not find a submitted application with that reference. Please check the reference and try again.';
            } else if (appliedMatch) {
              const result = await employment.recordCandidateReportedApplication(sender, appliedMatch[1]);
              employmentReply = result.success
                ? `Thanks. I have recorded that you reported completing the external application for *${result.title}* at *${result.companyName}*. The employer has not independently confirmed receipt.`
                : result.status === 'NOT_REPORTABLE'
                  ? 'I cannot record that application as externally submitted. It must first have your approval and be awaiting your external submission.'
                  : 'I could not find an approved application awaiting your external submission. Check the reference and try again.';
                          } else if (/^reapply\\s+(MR-[A-Z0-9-]+)$/i.test(incoming)) {
              const previousRef = incoming.match(/^reapply\\s+(MR-[A-Z0-9-]+)$/i)[1].toUpperCase();
              const result = await employment.reapplyToVacancy(sender, previousRef);
              if (result.success) {
                const pending = await employment.getPendingApplications(sender, { limit: 20 });
                const application = (pending.applications || []).find(item => item.application_ref === result.applicationRef);
                if (application) {
                  const delivered = await deliverApplicationPack(application, onboardingState.data || {});
                  employmentReply = delivered?.delivered
                    ? `A fresh application pack for *${result.title}* at *${result.companyName}* is ready. Reference: *${result.applicationRef}*. Review it from the beginning. Your previous decision and approval have not been reused.`
                    : 'I created a fresh application attempt, but could not deliver its pack. Send *find jobs* to refresh it.';
                } else {
                  employmentReply = 'I created a fresh application attempt, but could not retrieve its review pack. Nothing has been approved or submitted.';
                }
              } else {
                employmentReply = result.status === 'APPLICATION_ALREADY_IN_PROGRESS'
                  ? 'There is already an active application attempt for that vacancy. Continue with its existing reference; I will not create a duplicate.'
                  : result.status === 'VACANCY_STALE'
                    ? 'That vacancy is no longer current and verified, so I cannot prepare a new application for it.'
                    : result.status === 'JOB_SEARCH_PERMISSION_REQUIRED'
                      ? 'Please enable job-application permission first. No application has been created.'
                      : 'I could not find that previous application under your WhatsApp number.';
              }
                          } else if (declineMatch) {
              const result = await employment.declineApplication(sender, declineMatch[2]);
              employmentReply = result.success ? `Understood. That application has been declined and will not be submitted. If you change your mind later, send *REAPPLY ${declineMatch[2].toUpperCase()}* to start a completely fresh application.` : 'I could not find an application awaiting your decision with that reference.';
            } else if (/^what information did you send(?:\s+(MR-[A-Z0-9-]+))?$/i.test(incoming)) {
              const disclosureRef = incoming.match(/^what information did you send(?:\s+(MR-[A-Z0-9-]+))?$/i)?.[1] || null;
              const result = await employment.getApplicationDisclosure(sender, disclosureRef);
              employmentReply = result.success && result.disclosures.length
                ? '*Your application data-disclosure history*\n' + result.disclosures.map(item => {
                    const manifest = item.manifest;
                    if (!manifest) {
                      const external = item.status === 'AWAITING_CANDIDATE_EXTERNAL_SUBMISSION' ||
                        item.status === 'CANDIDATE_REPORTED_SUBMITTED';
                      return '• ' + (item.company || 'Employer') + ' — ' + (item.title || 'Vacancy') +
                        ' (Ref: ' + item.applicationRef + ')\n  Status: ' + item.status +
                        (external
                          ? '\n  mrAI handed you to the employer website. We cannot see or verify what you entered or uploaded there.'
                          : '\n  No detailed disclosure receipt is recorded for this application. This is not proof that no information was shared.');
                    }
                    const fields = manifest.fields || {};
                    const lines = [
                      '• ' + (item.company || 'Employer') + ' — ' + (item.title || 'Vacancy') + ' (Ref: ' + item.applicationRef + ')',
                      '  Status: ' + item.status,
                      '  Disclosure stage: ' + (manifest.disclosureStage || 'Not recorded'),
                      '  Receiving platform: ' + (manifest.provider || 'Not recorded'),
                      '  Destination: ' + (manifest.destination || 'Not recorded'),
                      '  Personal-information fields: ' + ((fields.personalInformation || []).join(', ') || 'None recorded'),
                      '  Screening questions: ' + ((fields.screeningQuestions || []).join('; ') || 'None recorded'),
                      '  Profile links: ' + ((fields.profileLinks || []).join(', ') || 'None recorded'),
                      '  Documents: ' + ((manifest.documents || []).map(doc => typeof doc === 'string' ? doc : ((doc.category || 'DOCUMENT') + ' — ' + (doc.name || 'unnamed') + (doc.transferStatus === 'UNKNOWN' ? ' (transfer outcome unknown)' : ''))).join(', ') || 'None recorded'),
                      '  Provider reference: ' + (item.providerReference || item.evidenceReference || 'Not available')
                    ];
                    return lines.join('\n');
                  }).join('\n\n') + '\n\nThese records list the fields and document categories recorded by the submission route. They do not reproduce private answers or file contents. Where a receipt is missing, mrAI will not guess what was shared.' + (result.hasMore ? '\n\nShowing the 20 most recent applications. Send *WHAT INFORMATION DID YOU SEND MR-...* with an application reference to inspect a specific older application.' : '')
                : result.success
                  ? 'You have no recorded job applications yet.'
                  : 'I could not retrieve your application disclosure history. No information has been changed.';
            } else if (/^my job applications$/i.test(incoming)) {
              const journey = await employment.getCandidateJourney(sender);
              const statusLabels = {
                AWAITING_APPROVAL: 'Waiting for your decision',
                QUEUED: 'Approved — waiting to be processed',
                SUBMITTING: 'Being submitted',
                SUBMITTED: 'Submitted — employer system confirmed receipt',
                CANDIDATE_REPORTED_SUBMITTED: 'You reported applying — not independently confirmed',
                AWAITING_CANDIDATE_EXTERNAL_SUBMISSION: 'Ready — finish on the employer website',
                AWAITING_CANDIDATE_ANSWERS: 'One answer needed from you',
                SUBMISSION_UNCERTAIN: 'Submission needs checking — do not apply again yet',
                SUBMISSION_FAILED: 'Not submitted — needs attention',
                EXPIRED: 'Vacancy closed or expired',
                DECLINED: 'You declined this application',
                CANCELLED: 'Cancelled'
              };
              const outcomeLabels = {
                INTERVIEW_INVITATION: 'You reported an interview invitation',
                REJECTION: 'You reported a rejection',
                OFFER_RECEIVED: 'You reported a job offer',
                CANDIDATE_WITHDRAWAL: 'You reported withdrawing'
              };
              employmentReply = journey.success && journey.applications.length
                ? '*Your job applications*\n' + journey.applications.map(item => {
                    const label = item.approval_status === 'INVALID'
                      ? 'Stopped — application pack needs a fresh review; nothing was sent'
                      : item.submissionDelayed
                        ? 'Submission confirmation delayed — being checked; do not apply again yet'
                        : (statusLabels[item.status] || 'Update available');
                    return '• ' + item.title + ' — ' + item.company_name + ': ' + label + (item.outcome ? ' — ' + (outcomeLabels[item.outcome] || 'Outcome updated') : '') + ' (Ref: ' + item.application_ref + ')';
                  }).join('\n')
                : 'You do not have any recorded job applications yet. Send *find jobs* to begin.';
            } else {
              const phoneKey = String(sender || '').replace(/[^0-9]/g, '');
              const activePackKey = `employment_application_pack_active:${phoneKey}`;
              const activePackRef = await env?.USERS_KV?.get?.(activePackKey);
              const activePackKeyForRef = activePackRef
                ? `employment_application_pack:${phoneKey}:${String(activePackRef).toUpperCase()}`
                : null;
              const activePackRaw = activePackKeyForRef ? await env?.USERS_KV?.get?.(activePackKeyForRef) : null;
              let activePackRecord = null;
              try { activePackRecord = activePackRaw ? JSON.parse(activePackRaw) : null; } catch {}
              const correctionTask = frontDoorTasks.find(task => task.intent === 'APPLICATION_ANSWER_CORRECTION' && task.confidence >= 0.6);
              if (activePackRecord?.awaitingCorrectionIndex && isApplicationPackJourneyAnswer) {
                const correctedQuestionNumber = activePackRecord.awaitingCorrectionIndex;
                const corrected = correctApplicationPackAnswer(activePackRecord.pack, correctedQuestionNumber, incoming);
                if (!corrected.success) {
                  employmentReply = 'I could not safely save that replacement answer. Please send the corrected answer in your own words.';
                } else {
                  activePackRecord.pack = corrected.pack;
                  delete activePackRecord.awaitingCorrectionIndex;
                  activePackRecord.reviewedAt = null;
                  await env.USERS_KV.put(activePackKeyForRef, JSON.stringify(activePackRecord), { expirationTtl: 7 * 24 * 60 * 60 });
                  employmentReply = `Your replacement answer has been saved exactly as supplied for *Question ${correctedQuestionNumber}*. The previous answer is retained in the private change history. Nothing has been submitted. Please review the updated pack and reply *PACK REVIEWED ${activePackRef}* before approval.`;
                }
              } else if (correctionTask && activePackRecord?.pack?.screeningAnswers?.length) {
                const target = correctionTask.entities?.question_number || correctionTask.entities?.question_target || '';
                const resolved = resolveApplicationPackQuestion(activePackRecord.pack, target);
                if (!resolved.success) {
                  employmentReply = resolved.choices?.length
                    ? 'Which employer question do you want to correct? Reply with its number:\n' + resolved.choices.map(item => `${item.questionNumber}. ${item.question}`).join('\n')
                    : `I could not identify the employer question. Please tell me its number or quote part of the question. Nothing has changed.`;
                } else {
                  activePackRecord.awaitingCorrectionIndex = resolved.questionNumber;
                  activePackRecord.reviewedAt = null;
                  await env.USERS_KV.put(activePackKeyForRef, JSON.stringify(activePackRecord), { expirationTtl: 7 * 24 * 60 * 60 });
                  employmentReply = `You want to correct this answer for application *${activePackRef}*:\n\n*${resolved.questionNumber}. ${resolved.question}*\n\nPlease send the replacement answer in your own words. I will replace only this answer. Nothing will be submitted.`;
                }
              } else if (activePackRecord?.awaitingQuestionIndex && isApplicationPackJourneyAnswer) {
                const savedAnswer = recordApplicationPackAnswer(activePackRecord.pack, activePackRecord.awaitingQuestionIndex, incoming);
                if (!savedAnswer.success) {
                  employmentReply = savedAnswer.reason === 'Z83_COMPLETION_REQUIRED'
                    ? `I have not marked the Z83 as complete. Please finish and sign the official form privately first: ${activePackRecord.pack.z83Support?.formUrl || 'use the official DPSA Z83 form'}. Then reply YES. Do not send sensitive details in WhatsApp.`
                    : 'I could not safely save that answer. Please answer the current employer question in your own words.';
                } else {
                  activePackRecord.pack = savedAnswer.pack;
                  const nextIndex = activePackRecord.pack.screeningAnswers.findIndex(item => !item.answer);
                  if (nextIndex >= 0) {
                    activePackRecord.awaitingQuestionIndex = nextIndex + 1;
                    await env.USERS_KV.put(activePackKeyForRef, JSON.stringify(activePackRecord), { expirationTtl: 7 * 24 * 60 * 60 });
                    const nextQuestion = activePackRecord.pack.screeningAnswers[nextIndex];
                    employmentReply = nextQuestion.z83Confirmation
                      ? `One final public-service form check:\n\n*${nextIndex + 1}. ${nextQuestion.question}*\nReply YES only after completing and signing the official form: ${activePackRecord.pack.z83Support?.formUrl || 'official DPSA Z83 form'}.`
                      : `Thank you. Next employer question:\n\n*${nextIndex + 1}. ${nextQuestion.question}*\nPlease answer in your own words.`;
                  } else {
                    delete activePackRecord.awaitingQuestionIndex;
                    activePackRecord.reviewedAt = null;
                    await env.USERS_KV.put(activePackKeyForRef, JSON.stringify(activePackRecord), { expirationTtl: 7 * 24 * 60 * 60 });
                    // Keep the application reference addressable so the candidate can correct an answer later.
                    const missing = activePackRecord.pack.missingCandidateInput || [];
                    const z83Note = activePackRecord.pack.z83CompletionReported
                      ? ' Your Z83 completion is recorded as your confirmation only; mrAI has not independently verified or submitted the form.'
                      : '';
                    employmentReply = `Thank you. Your answers have been saved exactly as supplied.${z83Note} Nothing has been submitted. Review the saved answers in your application pack and reply *PACK REVIEWED ${activePackRef}* again. ${missing.length ? 'The following items still need attention: ' + missing.join('; ') : 'The pack has passed its completeness check.'}`;
                  }
                }
              } else {
                const pending = await employment.getPendingLeverQuestions(sender);
              if (pending.pending) {
                const question = pending.pending.questions[pending.pending.index];
                if (isEmployerJourneyAnswer) {
                  const answerValue = frontDoorInterpretation.interpretation.active_journey_response.answer_value || incoming;
                  const saved = await employment.saveCandidateApplicationAnswer(sender, {
                    ...question, applicationId: pending.pending.applicationId
                  }, answerValue);
                  if (saved.status === 'APPLICATION_RESUMED') {
                    employmentReply = '✅ Thank you. All required employer-form answers are saved. Your previously approved application is back in the queue. No new approval was created.';
                  } else if (saved.status === 'ANSWERS_SAVED_MORE_REQUIRED') {
                    const nextIndex = Math.min(pending.pending.index + 1, pending.pending.questions.length - 1);
                    await employment.savePendingLeverQuestions(sender, { ...pending.pending, index: nextIndex });
                    const nextQuestion = pending.pending.questions[nextIndex];
                    employmentReply = `Thank you. Next required question: *${nextQuestion.label || nextQuestion.text || nextQuestion.fieldName || 'Employer question'}*\nPlease answer in your own words.`;
                  } else if (saved.success) {
                    employmentReply = 'I saved that answer, but the application could not be resumed yet. I have not submitted anything. Please contact support so we can check the application safely.';
                  } else {
                    employmentReply = 'I could not safely save that answer. Please try again.';
                  }
                } else if (isEmployerJourneyHelp) {
                  employmentReply = `Your application is waiting for one employer question. Your saved answers are unchanged. Please answer: *${question.label || question.text || question.fieldName || 'the current employer question'}*`;
                } else if (!frontDoorTasks.some(task => !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent))) {
                  const clarification = String(frontDoorInterpretation?.interpretation?.clarifying_question || '').trim();
                  employmentReply = clarification || 'I could not tell whether that was an answer to the employer question or a new request. Nothing was saved. Please clarify, or answer the current employer question.';
                }
                // A separately classified task deliberately leaves this pending
                // employer question untouched so the normal task router can run.
              }
              }
            }
          }
          // A successful CV resend sends its PDF and caption directly. An empty
          // employmentReply is intentional in that case, so return here rather than
          // falling through to the general assistant and generating a second text CV.
          if (sendCvCommand && hasSavedJobState && onboardingState.step === 'COMPLETED') {
            if (employmentReply) {
              await transportAdapter.sendMessage(sender, { text: employmentReply });
            }
            return await inboundResponse(JSON.stringify({
              success: true,
              handled: 'employment-cv-resend',
              status: employmentReply ? 'REPLIED' : 'FILE_SENT'
            }), { headers: { 'Content-Type': 'application/json' } });
          }
          if (shouldUseJobSearchFailureFallback(isJobSearchRequest, employmentReply, frontDoorTasks)) {
            employmentReply = 'I received your job-search request, but could not complete the search. Your saved profile and permission are unchanged. Please try again shortly.';
          }
          if (employmentReply) {
            await transportAdapter.sendMessage(sender, { text: employmentReply });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-whatsapp', status: 'REPLIED' }), { headers: { 'Content-Type': 'application/json' } });
          }
          } catch (employmentError) {
            console.error('[employment-whatsapp] job-search handler failed:', JSON.stringify({ stage: employmentStage, error: employmentError?.message || 'unknown error' }));
            await transportAdapter.sendMessage(sender, { text: 'I received your job-search request, but a technical problem stopped the search. Your saved profile and permission have not been changed, and no application was submitted. Please try again shortly.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-whatsapp-error', status: 'SAFE_FAILURE' }), { headers: { 'Content-Type': 'application/json' } });
          }
        }
        const innerHandle = sessionEngine.handleIncomingMessage.bind(sessionEngine);
        sessionEngine.handleIncomingMessage = async (id, text, btn, loc) => {
          // The Worker already loaded this exact KV+D1 snapshot for AI context.
          // Reuse it through routing and last-option persistence; do not re-read
          // a second, potentially different snapshot during the same webhook.
          sessionEngine._requestSessionSnapshot = {
            waId: id,
            session: id === sender ? savedWhatsAppSession : null
          };
          try {
            let incoming = text;
            if (!btn && verifiedJourneyAnswer &&
                frontDoorInterpretation?.interpretation?.active_journey_response?.journey_type === 'whatsapp-last-options-selection' &&
                /^[1-9]$/.test(String(text || '').trim())) {
              const s1 = await sessionEngine.getSession(id);
              const mapped = s1.lastOptions?.[Number(String(text).trim()) - 1];
              if (mapped) { btn = mapped; incoming = ''; }
            }
            const res = await innerHandle(id, incoming, btn, loc);
            const s2 = await sessionEngine.getSession(id);
            s2.lastOptions = (res?.buttons || []).map((b) => b?.reply?.id || b?.id).filter(Boolean);
            await sessionEngine.saveSession(id, s2);
            return res;
          } finally {
            sessionEngine._requestSessionSnapshot = null;
          }
        };
        // Reuse the front-door interpretation; never make a second, competing
        // classification for the same WhatsApp message.
        if (env?.AI && env?.USERS_KV) {
          sessionEngine.aiInterpreter = async (txt) => {
            // A single inbound WhatsApp message gets exactly one Core interpretation.
            // Internal session text or transformed copies cannot trigger a second gate.
            if (frontDoorInterpretation && String(txt) === incomingForIntent) return frontDoorInterpretation;
            return { ok: false, reason: 'CORE_FRONT_DOOR_CONTEXT_MISMATCH' };
          };
        }
        sessionEngine.lastInputWasVoice = !!voiceHeard;
        // Carry the already-computed front-door classification into the session engine.
        // Active onboarding must not hide a new, independently classified request.
        if (frontDoorInterpretation?.ok) {
          sessionEngine._lastAiInterpretation = { text: incomingForIntent, result: frontDoorInterpretation };
        }
        const sessionStartedAt = Date.now();
        let screenResponse = await sessionEngine.handleIncomingMessage(sender, messageText, buttonPayload, locationObj);
        console.log(`[whatsapp-timing] stage=session provider=${providerType} duration_ms=${Date.now() - sessionStartedAt}`);
        // Safety net: never go silent. An empty reply cannot be sent on WhatsApp.
        if (!screenResponse || typeof screenResponse.text !== 'string' || !screenResponse.text.trim()) {
          console.error(`[greenapi-webhook] empty reply for message; sending fallback`);
          screenResponse = { text: `Sorry, I couldn't work out how to answer that yet. Please try saying it another way, or tell me what you need in a few words.` };
        }
        if (voiceHeard) screenResponse = { ...screenResponse, text: `🎙️ I heard: “${voiceHeard.slice(0, 300)}”\n\n${screenResponse.text}` };
        // KrosAI is called only for a phoneCall object emitted after Sentinel
        // consumed a fresh, typed YES for this exact call request.
        if (screenResponse.phoneCall) {
          const callRequest = screenResponse.phoneCall;
          const callResult = await startKrosAiOutboundCall({
            env,
            userId: sender,
            toNumber: callRequest.toNumber,
            purpose: callRequest.purpose,
            actionId: callRequest.actionId,
            authorized: callRequest.authorized === true,
            metadata: { source: 'whatsapp' }
          });
          const callMessages = {
            KROSAI_NOT_CONFIGURED: 'Your approval is recorded, but phone calling is not configured yet. No call was placed.',
            DESTINATION_NOT_ALLOWED: 'Calls are currently restricted to approved South African numbers. This destination is not allowed; no call was placed.',
            CALL_LIMITER_UNAVAILABLE: 'Calling is temporarily unavailable because the safety limit could not be checked. No call was placed.',
            DAILY_CALL_LIMIT_REACHED: 'You have reached the daily outbound calling limit. No further call was placed today.',
            INVALID_PHONE_NUMBER: 'The call could not be placed because the phone number configuration is invalid.',
            KROSAI_OUTCOME_UNCERTAIN: 'I cannot confirm whether KrosAI accepted this call. I have locked this approval to prevent a duplicate. Support must reconcile the provider record before another attempt.',
            ACTION_LEDGER_UNAVAILABLE: 'Calling is paused because mrAI cannot securely record this approved action. No call was submitted.',
            ACTION_ALREADY_ACCEPTED: 'This approved call action was already accepted by KrosAI. I will not submit it again.',
            ACTION_ALREADY_CLAIMED: 'This approved call action has already been used or is awaiting reconciliation. I will not submit it again.',
            KROSAI_CALL_REJECTED: 'KrosAI rejected the call request. No call was confirmed.',
            KROSAI_UNCONFIRMED_RESPONSE: 'KrosAI did not return a call reference, so I cannot confirm that the request was accepted.'
          };
          screenResponse = callResult.success
            ? { text: `📞 KrosAI accepted the call request for +${callRequest.toNumber}. Reference: ${callResult.callId}. This confirms acceptance only, not that the person answered or the conversation took place.` }
            : { text: callMessages[callResult.status] || 'The call could not be confirmed. No success is being reported.' };
        }
        if (screenResponse.brand === 'MRAI_WELCOME') {
          screenResponse = {
            ...screenResponse,
            imageUrl: new URL('/assets/mrai-logo.jpg', request.url).href
          };
        }
        const outboundStartedAt = Date.now();
        const outboundDispatch = await transportAdapter.sendMessage(sender, screenResponse);
        console.log(`[whatsapp-timing] stage=send provider=${providerType} duration_ms=${Date.now() - outboundStartedAt} total_ms=${Date.now() - inboundStartedAt}`);
        // Messages released by the Sentinel gate (only ever after the owner typed YES)
        if (Array.isArray(screenResponse.outbound)) {
          for (const o of screenResponse.outbound.slice(0, 1)) {
            let note;
            try {
              if (o.foodOrderId) {
                if (!env?.CORE_DB?.prepare || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') {
                  throw new Error('CORE_FOOD_NOTIFICATION_OUTBOX_NOT_CONFIGURED');
                }
                const orderId = String(o.foodOrderId);
                const executionId = 'core-food-notice:'+orderId+':restaurant-order-request';
                const noticeClaimKey = 'food_outbound_notice_'+orderId+'_restaurant-order-request';
                const noticeLease = new IdempotencyManager(env.DB,env.SESSIONS_KV);
                const noticeClaim = await noticeLease.checkAndLock(noticeClaimKey);
                if (noticeClaim.isDuplicate) {
                  note = 'This restaurant notice is already queued or being processed. I will not create a duplicate.';
                  try { await transportAdapter.sendMessage(sender,{text:note}); } catch (_) {}
                  continue;
                }
                const assertNoticeOwnership = () => noticeLease.assertOwned(noticeClaimKey);
                try {
                  const guardedFoodDb = createOwnershipGuardedD1(env.DB,assertNoticeOwnership);
                  const foodRuntime = createFoodCoreRuntime(env,{assertWriteOwnership:assertNoticeOwnership});
                  const foodActorLinks = createD1WhatsAppActorLinkStore(guardedFoodDb);
                  const identity = await foodActorLinks.resolveActorForVerifiedSender({
                    provider:'GREEN_API',senderAddress:o.to,now:Date.now()
                  });
                  if (!identity?.ok || !foodRuntime.responseOutbox?.enqueue) {
                    throw new Error('FOOD_NOTIFICATION_RECIPIENT_NOT_VERIFIED');
                  }
                  const recipient = await foodActorLinks.resolveRecipient({actorId:identity.actorId,now:Date.now()});
                  const phone = recipient?.address?.replace(/@c\.us$/,'');
                  const expectedPhone = String(o.to || '').replace(/@c\.us$/,'').replace(/^\+/,'');
                  if (!recipient?.ok || recipient.verified !== true || recipient.active !== true ||
                      recipient.provider !== 'GREEN_API' || typeof phone !== 'string' ||
                      !/^\\d{7,15}$/.test(phone) || phone !== expectedPhone) {
                    throw new Error('FOOD_NOTIFICATION_RECIPIENT_IDENTITY_MISMATCH');
                  }
                  await assertNoticeOwnership();
                  const queued = await foodRuntime.responseOutbox.enqueue({
                    actorId:identity.actorId,provider:'GREEN_API',
                    inboundEventId:executionId,taskId:'food-notice-task:'+orderId,
                    executionId,recipient:phone,responseText:String(o.text || '').slice(0,4000)
                  },Date.now());
                  if (!queued?.ok) throw new Error(queued?.code || 'FOOD_NOTIFICATION_CORE_QUEUE_FAILED');
                  const recorded = await foodRuntime.recordLegacyFoodNotificationQueued({
                    orderId,outboxId:String(queued.outboxId),now:Date.now()
                  });
                  if (!recorded?.ok) throw new Error(recorded?.code || 'FOOD_NOTIFICATION_CORE_RECORD_FAILED');
                  await noticeLease.complete(noticeClaimKey,{orderId,executionId,outboxId:queued.outboxId});
                } catch (error) {
                  try { await noticeLease.abandon(noticeClaimKey); } catch (_) {}
                  throw error;
                }
                note = 'The restaurant order notice has been safely queued through mrAI Core. Delivery status is tracked in the Core outbox.';
                try { await transportAdapter.sendMessage(sender,{text:note}); } catch (_) {}
                continue;
              }
              const exists = typeof transportAdapter.checkWhatsapp === 'function' ? await transportAdapter.checkWhatsapp(o.to) : null;
              if (exists === false) {
                note = `⚠️ +${o.to} does not appear to have WhatsApp, so I did *not* send ${o.ref || 'the message'}. Please check the number.`;
              } else {
                const d = await transportAdapter.sendMessage(o.to, { text: o.text });
                note = `📤 WhatsApp accepted ${o.ref || 'the message'} for +${o.to}${d && d.messageId ? ` (message id ${d.messageId})` : ''}.${exists === null ? ' I could not confirm that the number has WhatsApp.' : ''} I cannot see if it was delivered or read, so please check with them.`;
              }
            } catch (e) {
              console.error('[gate] outbound failed', e && e.message);
              note = `⚠️ I could not confirm delivery of ${o.ref || 'that message'} to +${o.to}. The notification is locked against duplicate sending and needs reconciliation.`;
            }
            try { await transportAdapter.sendMessage(sender, { text: note }); } catch (_) { /* ignore */ }
          }
        }

        // No second shadow classifier: every natural-language interpretation is handled by Core at the front door.

        return await inboundResponse(JSON.stringify({ success: true, screenResponse, outboundDispatch }), {
          headers: { 'Content-Type': 'application/json' }
        })
          } catch (err) {
            console.error(`[greenapi-webhook] failed: ${err?.message || 'unknown'}`);
            if (inboundEventClaim?.token && inboundProvider && inboundMessageIdForOutcome) {
              const retryable = inboundPhase === 'SAFE_PREPARATION';
              try {
                await failWhatsAppInboundEvent(env?.DB, inboundProvider, inboundMessageIdForOutcome,
                  inboundEventClaim.token, retryable, err?.message || 'PROCESSING_FAILED');
              } catch (outcomeError) {
                console.error('[whatsapp-inbound-dedupe] outcome persistence failed:', outcomeError?.message || 'unknown');
              }
              if (retryable) return new Response(JSON.stringify({ success: false, retry: true, error: 'WHATSAPP_PREPARATION_FAILED' }), {
                status: 503, headers: { 'Retry-After': '30' }
              });
              return new Response(JSON.stringify({ success: false, error: 'Webhook processing outcome requires reconciliation' }), { status: 200 });
            }
            return new Response(JSON.stringify({ success: false, error: 'Webhook processing failed' }), { status: 500 });
          }
            })();
          } finally {
            if (senderLock) {
              if (senderLock.heartbeat) clearInterval(senderLock.heartbeat);
              if (!senderLock.externallyOwned) try {
                await senderLock.stub.fetch('https://user-passport-do/inbound-lock/release', {
                  method: 'POST', headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ token: senderLock.token })
                });
              } catch (releaseError) {
                console.error('[whatsapp-inbound-lock] release failed; lease will expire:', releaseError?.message || 'unknown');
              }
            }
          }
          if (messageResult?.status === 503) return messageResult;
          if (inboundMessageId && inboundEventClaim && !inboundEventClaim.claimed) duplicates++;
          else processed++;
        }
        return new Response(JSON.stringify({ success: true, processed, duplicates, rejected }), { headers: { 'Content-Type': 'application/json' } });
      } catch (err) {
        console.error(`[whatsapp-webhook] batch failed: ${err?.message || 'unknown'}`);
        return new Response(JSON.stringify({ success: false, error: 'Webhook batch could not be parsed safely' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }
    }

    if (path === '/api/v25/webhook/paystack' && method === 'POST') {
      // Payment-event deduplication must be atomic and durable across Worker isolates.
      // KV/in-memory fallbacks cannot safely arbitrate concurrent provider retries.
      if (!env?.DB?.prepare) {
        return new Response(JSON.stringify({ status: 'temporarily_unavailable', paymentRecorded: false, message: 'Durable payment processing is unavailable. Paystack should retry this event.' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' }
        });
      }
      const paystack = new PaystackPaymentGateway(env?.PAYSTACK_SECRET_KEY);
      const rawPaymentBody = await readTextBodyLimited(request, 256 * 1024);
      if (!rawPaymentBody.ok) return new Response(rawPaymentBody.code, { status: rawPaymentBody.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      const rawBody = rawPaymentBody.value;
      const sig = request.headers.get('x-paystack-signature');

      if (!await paystack.verifyWebhookSignature(rawBody, sig)) {
        return new Response('Invalid signature', { status: 400 });
      }

      let payload;
      try { payload = JSON.parse(rawBody); } catch (_) {
        return new Response('Invalid JSON payload', { status: 400 });
      }

      const eventType = payload?.event;
      const coreRefundReference = String(payload?.data?.refund_reference || payload?.data?.reference || '');
      const coreRefundEvent = ['refund.pending', 'refund.processing', 'refund.needs-attention', 'refund.failed', 'refund.processed'].includes(eventType);
      if (coreRefundEvent && /^MRAIR_[A-Za-z0-9_-]{16,56}$/.test(coreRefundReference)) {
        if (!env?.CORE_DB || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') {
          return new Response(JSON.stringify({
            status: 'core_refund_reconciliation_required',
            refundRecorded: false,
            message: 'The isolated Core refund ledger is not enabled.'
          }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
        }
        try {
          const refundRuntime = createCoreV2Runtime({
            env,
            merchantPaymentAdapter: createPaystackUniversalMerchantPaymentAdapter({
              secretKey: env.PAYSTACK_SECRET_KEY,
              callbackUrl: env.PAYSTACK_CALLBACK_URL
            })
          });
          const reconciled = await refundRuntime.settleUniversalMerchantRefund({
            provider: 'PAYSTACK', rawPayload: rawBody, signature: sig,
            refundReference: coreRefundReference
          });
          let customerNotice = 'NOT_QUEUED';
          if (reconciled?.ok && reconciled.refund?.actor_id && reconciled.refund?.order_id) {
            try {
              const order = await refundRuntime.universalMerchantOrders.getOwnedOrder(
                reconciled.refund.actor_id, reconciled.refund.order_id
              );
              const linked = await createD1WhatsAppActorLinkStore(env.DB).resolveRecipient({
                actorId: reconciled.refund.actor_id
              });
              if (order?.ok && linked?.ok && linked.provider === 'GREEN_API' &&
                  typeof linked.address === 'string') {
                const phone = linked.address.replace(/@c\.us$/,'');
                const status = reconciled.refund.status;
                const statusText = status === 'PROCESSED'
                  ? 'Paystack reports that your refund has been processed. Your bank may take up to 10 business days to credit the account.'
                  : status === 'FAILED'
                    ? 'Paystack reports that the refund failed. The refund is not complete; mrAI has recorded the provider result for review.'
                    : status === 'NEEDS_ATTENTION'
                      ? 'Paystack needs additional information before it can continue your refund. No bank details have been collected by mrAI; support review is required.'
                      : 'Your refund is being processed by Paystack. It is not complete yet; mrAI will update you when the provider confirms the next status.';
                if (/^\d{7,15}$/.test(phone)) {
                  const queued = await refundRuntime.responseOutbox.enqueue({
                    actorId: reconciled.refund.actor_id, provider: 'GREEN_API',
                    inboundEventId: 'paystack-refund:' + coreRefundReference + ':' + status,
                    taskId: order.order.task_id,
                    executionId: 'merchant-refund-status:' + reconciled.refund.refund_id + ':' + status,
                    recipient: phone, responseText: statusText
                  });
                  customerNotice = queued?.ok ? 'QUEUED' : 'QUEUE_REJECTED';
                }
              }
            } catch { customerNotice = 'QUEUE_FAILED'; }
          }
          return new Response(JSON.stringify({
            status: reconciled?.ok ? 'core_refund_status_reconciled' : 'core_refund_not_reconciled',
            refundRecorded: reconciled?.ok === true,
            customerNotice,
            reason: reconciled?.code || null
          }), {
            status: reconciled?.ok ? 200 : reconciled?.retrySafe ? 503 : 200,
            headers: { 'Content-Type': 'application/json', ...(reconciled?.retrySafe ? { 'Retry-After': '60' } : {}) }
          });
        } catch (error) {
          console.error('[core-paystack-refund] reconciliation unavailable:', error?.message || 'unknown');
          return new Response(JSON.stringify({
            status: 'core_refund_reconciliation_required', refundRecorded: false
          }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
        }
      }
      const coreMerchantPayment = payload?.data?.metadata?.source === 'mrai_core_universal_merchant';
      if (eventType === 'charge.success' && coreMerchantPayment) {
        if (!env?.CORE_DB || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') {
          return new Response(JSON.stringify({
            status: 'core_payment_reconciliation_required',
            paymentRecorded: false,
            message: 'The isolated Core payment ledger is not enabled. No order was marked paid.'
          }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
        }
        try {
          const paymentRuntime = createCoreV2Runtime({
            env,
            merchantPaymentAdapter: createPaystackUniversalMerchantPaymentAdapter({
              secretKey: env.PAYSTACK_SECRET_KEY,
              callbackUrl: env.PAYSTACK_CALLBACK_URL
            }),
            merchantCourierAdapter: createUniversalMerchantCourierAdapter({ env })
          });
          const paymentReference = String(payload?.data?.reference || '');
          const settled = await paymentRuntime.settleUniversalMerchantPayment({
            provider: 'PAYSTACK', reference: paymentReference,
            rawPayload: rawBody, signature: sig
          });
          let customerNotice = 'NOT_QUEUED';
          if (settled?.ok) {
            try {
              const foundOrder = await paymentRuntime.universalMerchantOrders.getByPaymentReference('PAYSTACK', paymentReference);
              if (foundOrder?.ok) {
                const linked = await createD1WhatsAppActorLinkStore(env.DB).resolveRecipient({
                  actorId: foundOrder.order.actor_id
                });
                if (linked?.ok && linked.provider === 'GREEN_API' && typeof linked.address === 'string') {
                  const phone = linked.address.replace(/@c\.us$/,'');
                  if (/^\d{7,15}$/.test(phone)) {
                    const queued = await paymentRuntime.responseOutbox.enqueue({
                      actorId: foundOrder.order.actor_id, provider: 'GREEN_API',
                      inboundEventId: 'paystack-payment:' + paymentReference,
                      taskId: foundOrder.order.task_id,
                      executionId: 'merchant-payment-confirmed:' + foundOrder.order.order_id,
                      recipient: phone,
                      responseText: 'Your payment of R' +
                        (Number(foundOrder.order.customer_total_cents) / 100).toFixed(2) +
                        ' has been verified directly with Paystack. Your order is now moving to merchant fulfilment.'
                    });
                    customerNotice = queued?.ok ? 'QUEUED' : 'QUEUE_REJECTED';
                  }
                }
              }
            } catch { customerNotice = 'QUEUE_FAILED'; }
          }
          return new Response(JSON.stringify({
            status: settled?.ok ? settled.outcome : 'core_payment_not_settled',
            paymentRecorded: settled?.ok === true,
            customerNotice,
            reason: settled?.code || null
          }), {
            status: settled?.ok ? 200 : settled?.retrySafe ? 503 : 200,
            headers: { 'Content-Type': 'application/json', ...(settled?.retrySafe ? { 'Retry-After': '60' } : {}) }
          });
        } catch (error) {
          console.error('[core-paystack-payment] settlement unavailable:', error?.message || 'unknown');
          return new Response(JSON.stringify({
            status: 'core_payment_reconciliation_required',
            paymentRecorded: false
          }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
        }
      }

      // Refund lifecycle events are authenticated with the same Paystack
      // signature. They update the one-shot refund ledger; they never trigger
      // another refund submission.
      if (['refund.pending', 'refund.processing', 'refund.needs-attention', 'refund.failed', 'refund.processed'].includes(eventType)) {
        const refundService = new FoodRefundService(env?.DB);
        const result = await refundService.applyWebhook({
          event: eventType,
          transactionReference: payload?.data?.transaction_reference || payload?.data?.transaction?.reference,
          refundReference: payload?.data?.refund_reference || payload?.data?.reference,
          refundId: payload?.data?.id,
          amountCents: Number(payload?.data?.amount),
          currency: payload?.data?.currency
        });
        return new Response(JSON.stringify({
          status: result.updated ? 'refund_status_updated' : 'refund_event_not_matched',
          updated: result.updated,
          reason: result.reason
        }), { status: result.updated ? 200 : 202, headers: { 'Content-Type': 'application/json' } });
      }

      // Never infer a successful payment from a missing event, reference or amount.
      // Paystack sends many event types; only charge.success is a payment signal.
      if (eventType !== 'charge.success') {
        return new Response(JSON.stringify({ status: 'ignored', eventProcessed: eventType || null }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (!isValidPaystackSuccessEvent(payload)) {
        return new Response('Invalid payment event data', { status: 400 });
      }

      const txId = payload.data.reference;
      const amountCents = payload.data.amount;
      // Paystack's data.id is the provider transaction ID, not a webhook event
      // ID. Derive a source-scoped delivery key so the two identifiers never
      // share a field or are mistaken for one another.
      const providerTransactionId = String(payload.data.id);
      if (!/^[1-9][0-9]{0,19}$/.test(providerTransactionId)) {
        return new Response('Missing or invalid Paystack transaction id', { status: 400 });
      }
      const eventId = `CHARGE_${providerTransactionId}`;

      const idempotency = new IdempotencyManager(env?.DB, env?.SESSIONS_KV);
      const lock = await idempotency.checkAndLock(`paystack_${eventId}`);
      if (lock.isDuplicate) {
        return getPaystackDuplicateWebhookResponse(lock);
      }

      try {
      // The Worker authenticates the provider event and owns its durable
      // delivery lease. Core owns order matching, payment-state decisions,
      // reconciliation and the complete paid-order fulfilment lifecycle.
      if (txId.includes('concierge')) {
        const sessionEngine = new WhatsAppSessionEngine(env?.SESSIONS_KV, env?.USERS_KV, env?.CATALOG_CACHE_KV, env?.DB);
        const flightScreen = await sessionEngine.processConciergePaymentWebhook({
          reference: txId,
          amountCents,
          gateway: 'PAYSTACK',
          isSuccess: true
        });
        await idempotency.complete(`paystack_${eventId}`, { processed: true, flightScreen });
        return new Response(JSON.stringify({ status: 'success', eventProcessed: eventType, flightScreen }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }

      const paymentClaimKey = `paystack_${eventId}`;
      const assertPaymentClaimOwnership = () => idempotency.assertOwned(paymentClaimKey);
      const guardedFoodDb = createOwnershipGuardedD1(env.DB,assertPaymentClaimOwnership);
      const guardedRestaurantOrders = new RestaurantMenuService(guardedFoodDb);
      const coreFoodRuntime = createFoodCoreRuntime(env,{assertWriteOwnership:assertPaymentClaimOwnership});
      const settlement = await coreFoodRuntime.processLegacyFoodPaymentWebhook({
        restaurantOrders:guardedRestaurantOrders,
        paymentData:{
          reference:txId,transactionId:providerTransactionId,amountCents,
          currency:payload.data.currency,split:payload.data.split,feeCents:payload.data.fees,
          paidAt:payload.data.paid_at ? Date.parse(payload.data.paid_at) : Date.now()
        },
        eventId:String(eventId)
      });
      if (!settlement?.ok) {
        // The Core settlement did not reach a durable handled outcome. Release
        // this exact webhook claim so the provider's 503 retry can re-enter
        // the transaction-ID-idempotent settlement path immediately.
        await idempotency.release(paymentClaimKey);
        return new Response(JSON.stringify({
          status:'reconciliation_unavailable',
          reason:settlement?.reason || 'CORE_FOOD_PAYMENT_PROCESSING_UNAVAILABLE'
        }),{status:503,headers:{'Content-Type':'application/json','Retry-After':'60'}});
      }
      if (settlement.outcome === 'RECONCILIATION_REQUIRED') {
        await idempotency.complete(`paystack_${eventId}`,{
          processed:false,reconciliationRequired:true,reason:settlement.reason
        });
        return new Response(JSON.stringify({
          status:'accepted',paymentRecorded:false,fulfillmentStarted:false,
          reconciliationRequired:true,reason:settlement.reason
        }),{status:202,headers:{'Content-Type':'application/json'}});
      }
      if (settlement.retryRequired) {
        await idempotency.release(`paystack_${eventId}`);
        return new Response(JSON.stringify({
          status:'retry_required',orderId:settlement.orderId || null,paymentRecorded:true,
          courierBooked:false,courierError:settlement.courierError
        }),{status:503,headers:{'Content-Type':'application/json','Retry-After':'60'}});
      }
      await idempotency.complete(`paystack_${eventId}`,{
        processed:true,paymentRecorded:settlement.paymentRecorded,
        courierBooked:settlement.courierBooked,
        reconciliationRequired:settlement.reconciliationRequired,
        courierError:settlement.courierError || null
      });
      const followUpRequired = !settlement.splitVerified ||
        settlement.reconciliationRequired || !settlement.courierBooked;
      return new Response(JSON.stringify({
        status:followUpRequired?'accepted':'success',
        orderId:settlement.orderId || null,
        paymentRecorded:settlement.paymentRecorded,
        courierBooked:settlement.courierBooked,
        reconciliationRequired:followUpRequired,
        courierError:settlement.courierError || null
      }),{status:followUpRequired?202:200,headers:{'Content-Type':'application/json'}});
      } catch (error) {
        console.error('[paystack-webhook] processing failed; releasing event for retry:', error?.message || 'unknown');
        try { await idempotency.release(`paystack_${eventId}`); } catch (releaseError) { console.error('[paystack-webhook] idempotency release failed:', releaseError?.message || 'unknown'); }
        return new Response('Payment event processing failed; retry required', { status: 500 });
      }
    }

    if (path === '/api/v25/payments/payfast/checkout' && method === 'GET') {
      if (!env?.CORE_DB || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') {
        return new Response('Secure Core payment is unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
      try {
        const adapter = createPayFastUniversalMerchantPaymentAdapter({ env });
        const runtime = createCoreV2Runtime({ env, merchantPaymentAdapter: adapter, merchantCourierAdapter: createUniversalMerchantCourierAdapter({ env }) });
        const token = new URL(request.url).searchParams.get('token') || '';
        const verified = await adapter.verifyHandoffToken(token);
        if (!verified) return new Response('This payment link is invalid or expired.', { status: 410, headers: { 'Cache-Control': 'no-store' } });
        const found = await runtime.universalMerchantOrders.getByPaymentReference('PAYFAST', verified.r);
        if (!found.ok) return new Response('This payment link is invalid or expired.', { status: 410, headers: { 'Cache-Control': 'no-store' } });
        return adapter.renderHostedCheckout({ token, order: found.order });
      } catch (error) {
        console.error('[core-payfast-checkout] handoff unavailable:', error?.message || 'unknown');
        return new Response('Secure payment is temporarily unavailable.', { status: 503, headers: { 'Cache-Control': 'no-store' } });
      }
    }

    if (path === '/api/v25/webhook/payfast' && method === 'POST') {
      const raw = await readTextBodyLimited(request, 64 * 1024);
      if (!raw.ok) return new Response(raw.code, { status: raw.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      if (!env?.CORE_DB || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') {
        return new Response(JSON.stringify({ status: 'core_payment_reconciliation_required', paymentRecorded: false }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
      }
      try {
        const adapter = createPayFastUniversalMerchantPaymentAdapter({ env });
        const runtime = createCoreV2Runtime({ env, merchantPaymentAdapter: adapter, merchantCourierAdapter: createUniversalMerchantCourierAdapter({ env }) });
        const params = new URLSearchParams(raw.value);
        const reference = String(params.get('m_payment_id') || '');
        const settled = await runtime.settleUniversalMerchantPayment({
          provider: 'PAYFAST', reference, rawPayload: raw.value, signature: params.get('signature') || ''
        });
        let customerNotice = 'NOT_QUEUED';
        if (settled?.ok) {
          try {
            const found = await runtime.universalMerchantOrders.getByPaymentReference('PAYFAST', reference);
            if (found.ok) {
              const linked = await createD1WhatsAppActorLinkStore(env.DB).resolveRecipient({ actorId: found.order.actor_id });
              if (linked?.ok && linked.provider === 'GREEN_API' && typeof linked.address === 'string') {
                const phone = linked.address.replace(/@c\.us$/,'');
                if (/^\d{7,15}$/.test(phone)) {
                  const queued = await runtime.responseOutbox.enqueue({
                    actorId: found.order.actor_id, provider: 'GREEN_API',
                    inboundEventId: 'payfast-payment:' + reference,
                    taskId: found.order.task_id,
                    executionId: 'merchant-payment-confirmed:' + found.order.order_id,
                    recipient: phone,
                    responseText: 'Your payment of R' + (Number(found.order.customer_total_cents)/100).toFixed(2) +
                      ' has been verified directly with PayFast. Your order is now moving to merchant fulfilment.'
                  });
                  customerNotice = queued?.ok ? 'QUEUED' : 'QUEUE_REJECTED';
                }
              }
            }
          } catch { customerNotice = 'QUEUE_FAILED'; }
        }
        return new Response(JSON.stringify({
          status: settled?.ok ? settled.outcome : 'core_payment_not_settled',
          paymentRecorded: settled?.ok === true, customerNotice, reason: settled?.code || null
        }), { status: settled?.ok ? 200 : settled?.retrySafe ? 503 : 200,
          headers: { 'Content-Type': 'application/json', ...(settled?.retrySafe ? { 'Retry-After': '60' } : {}) } });
      } catch (error) {
        console.error('[core-payfast-payment] settlement unavailable:', error?.message || 'unknown');
        return new Response(JSON.stringify({ status: 'core_payment_reconciliation_required', paymentRecorded: false }),
          { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
      }
    }

    if (path === '/api/v25/food/refunds/request' && method === 'POST') {
      const approverId = String(env?.FOOD_REFUNDS_APPROVER_ID || '').trim();
      if (approverId.length < 2) {
        return new Response(JSON.stringify({ error: 'Refund approver identity is not configured' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const authorization = request.headers.get('authorization') || '';
      const supplied = /^Bearer /i.test(authorization) ? authorization.slice(7).trim() : '';
      if (!await constantTimeSecretMatch(env?.FOOD_REFUNDS_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare) return new Response(JSON.stringify({ error: 'Durable refund ledger unavailable' }), { status: 503 });
      const parsed = await readJsonBodyLimited(request, 16 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), { status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      const body = parsed.value || {};
      const refunds = new FoodRefundService(env.DB);
      const result = await refunds.requestRefund({
        orderId: body.orderId,
        approvedBy: env?.FOOD_REFUNDS_APPROVER_ID,
        reason: body.reason,
        splitRecoveryReference: body.splitRecoveryReference
      });
      return new Response(JSON.stringify({
        status: result.requested ? 'awaiting_independent_review' :
          result.duplicate ? 'already_requested_no_execution' : 'not_requested',
        reason: result.reason || null,
        refundReference: result.refund?.refund_reference || null
      }), { status: result.requested || result.duplicate ? 202 : 409,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    if (path === '/api/v25/food/refunds/execute' && method === 'POST') {
      const approverId = String(env?.FOOD_REFUNDS_APPROVER_ID || '').trim();
      const reviewerId = String(env?.FOOD_REFUNDS_REVIEWER_ID || '').trim();
      if (approverId.length < 2 || reviewerId.length < 2) {
        return new Response(JSON.stringify({ error: 'Both refund operator identities must be configured' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (approverId.toLowerCase() === reviewerId.toLowerCase()) {
        return new Response(JSON.stringify({ error: 'Refund approver and reviewer must be different operators' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const reviewerToken = request.headers.get('x-mrai-refund-review-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_REFUNDS_REVIEW_TOKEN, reviewerToken)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare) return new Response(JSON.stringify({ error: 'Durable refund ledger unavailable' }), { status: 503 });
      const parsed = await readJsonBodyLimited(request, 16 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), { status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      const body = parsed.value || {};
      const refunds = new FoodRefundService(env.DB);
      const claim = await refunds.claimApprovedRefund({
        orderId: body.orderId,
        reviewedBy: env?.FOOD_REFUNDS_REVIEWER_ID
      });
      if (!claim.claimed) {
        return new Response(JSON.stringify({
          status: claim.duplicate ? 'already_claimed_no_resubmission' : 'not_submitted',
          reason: claim.reason || null,
          refund: claim.refund ? {
            status: claim.refund.status,
            refundReference: claim.refund.refund_reference,
            providerRefundReference: claim.refund.paystack_refund_reference || null
          } : undefined
        }), { status: claim.duplicate ? 200 : 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      const paystack = new PaystackPaymentGateway(env?.PAYSTACK_SECRET_KEY);
      try {
        const provider = await paystack.processRefund({
          transactionReference: claim.transactionReference,
          refundReference: claim.refund.refund_reference,
          amountCents: claim.amountCents,
          customerNote: 'Refund for an unfulfilled mrAI food order.',
          merchantNote: `Order ${body.orderId}; approved by ${String(claim.refund.approved_by).slice(0, 80)}; reviewed by ${String(claim.refund.reviewed_by).slice(0, 80)}; recovery evidence ${String(claim.refund.split_recovery_reference).slice(0, 100)}; reason: ${String(claim.refund.approval_reason).slice(0, 250)}`
        });
        const saved = await refunds.finishSubmission(body.orderId, provider);
        return new Response(JSON.stringify({
          status: saved ? 'refund_submitted' : 'refund_webhook_or_persistence_race',
          providerStatus: provider.status,
          refundReference: provider.refundReference,
          amountCents: provider.amountCents,
          confirmedRefund: provider.status === 'processed'
        }), { status: 202, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (error) {
        await refunds.markSubmissionUncertain(body.orderId);
        console.error('[food-refund] submission outcome uncertain:', error?.message || 'unknown');
        return new Response(JSON.stringify({
          status: 'refund_submission_uncertain',
          message: 'Do not resubmit. Reconcile the Paystack refund by transaction reference before taking further action.'
        }), { status: 202, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
    }

    if (path === '/api/v25/food/refunds/reconcile' && method === 'GET') {
      const reviewerToken = request.headers.get('x-mrai-refund-review-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_REFUNDS_REVIEW_TOKEN, reviewerToken)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare) return new Response(JSON.stringify({ error: 'Durable refund ledger unavailable' }), { status: 503 });
      const orderId = url.searchParams.get('orderId') || '';
      const refunds = new FoodRefundService(env.DB);
      const saved = await refunds.getRefundByOrder(orderId);
      if (!saved) return new Response(JSON.stringify({ status: 'not_found' }), { status: 404 });
      if (saved.status === 'PROCESSED') {
        return new Response(JSON.stringify({ status: 'already_processed', refundReference: saved.refund_reference }), {
          status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      try {
        const provider = await new PaystackPaymentGateway(env?.PAYSTACK_SECRET_KEY)
          .getRefundByReference(saved.refund_reference);
        if (!provider.found) {
          return new Response(JSON.stringify({
            status: 'not_found_at_provider',
            message: 'No refund was found for this unique reference. Do not submit another refund automatically.'
          }), { status: 202, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        const result = await refunds.reconcileSubmission(orderId, provider);
        return new Response(JSON.stringify({
          status: result.updated ? 'reconciled' : result.reason,
          providerStatus: provider.status,
          refundReference: provider.refundReference,
          amountCents: provider.amountCents
        }), { status: result.updated || result.duplicate ? 200 : 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (error) {
        console.error('[food-refund] read-only reconciliation failed:', error?.message || 'unknown');
        return new Response(JSON.stringify({ status: 'reconciliation_unavailable', message: 'No new refund was submitted.' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
    }

    // Read-only check for ambiguous Paystack initialization. Never changes order state.
    if (path === '/api/v25/food/payments/reconcile' && method === 'GET') {
      const supplied = request.headers.get('x-mrai-food-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_OPERATIONS_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare || !env?.PAYSTACK_SECRET_KEY) {
        return new Response(JSON.stringify({ error: 'Payment reconciliation is not configured' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const rate = await consumeApiRateLimit(env.DB, request, 'food-payment-reconcile', {
        limit: 6, windowMs: 60 * 1000, identity: supplied
      });
      if (!rate.allowed) return new Response(JSON.stringify({
        error: rate.reason === 'DATABASE_UNAVAILABLE' ? 'Rate limiting unavailable' : 'Too many reconciliation requests',
        retryAfterSeconds: rate.retryAfterSeconds || 60
      }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const orderId = String(url.searchParams.get('orderId') || '').trim();
      if (!orderId || orderId.length > 128) return new Response(JSON.stringify({
        error: 'A valid orderId is required'
      }), { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      const order = await env.DB.prepare(
        'SELECT order_id, status, payment_status, payment_initialization_state, payment_reference, customer_total_cents FROM restaurant_orders WHERE order_id=? LIMIT 1'
      ).bind(orderId).first();
      if (!order) return new Response(JSON.stringify({ status: 'not_found' }), {
        status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      if (!['UNCERTAIN', 'PROCESSING'].includes(String(order.payment_initialization_state || '').toUpperCase()) ||
          order.payment_status !== 'PENDING' || order.status !== 'PAYMENT_PENDING' ||
          !/^mrai-food-[A-Za-z0-9_-]{1,80}$/.test(String(order.payment_reference || '')) ||
          !Number.isSafeInteger(Number(order.customer_total_cents)) || Number(order.customer_total_cents) <= 0) {
        return new Response(JSON.stringify({
          status: 'not_eligible', reason: 'ORDER_NOT_IN_AMBIGUOUS_PAYMENT_INITIALIZATION_STATE'
        }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      try {
        const gateway = new PaystackPaymentGateway(env.PAYSTACK_SECRET_KEY);
        const verification = await gateway.verifyFoodPayment({
          reference: order.payment_reference,
          expectedAmountCents: Number(order.customer_total_cents)
        });
        const providerConfirmed = verification.verified === true;
        return new Response(JSON.stringify({
          status: providerConfirmed ? 'PAYMENT_CONFIRMED_AT_PROVIDER' : 'PAYMENT_NOT_CONFIRMED_OR_MISMATCHED',
          orderId: order.order_id, reference: order.payment_reference,
          providerStatus: verification.status, amountCents: verification.amountCents,
          currency: verification.currency, verified: providerConfirmed, paidAt: verification.paidAt,
          stateChanged: false,
          nextStep: providerConfirmed
            ? 'A verified charge exists. Keep fulfillment quarantined until the signed webhook or a separately audited operator process records it.'
            : 'Do not retry checkout. Check again later or escalate to support; this read-only check cannot prove that no payment session exists.'
        }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (error) {
        console.error('[food-payment-reconcile] provider lookup failed:', error?.message || 'unknown error');
        return new Response(JSON.stringify({
          status: 'provider_lookup_unavailable', orderId, stateChanged: false,
          message: 'Paystack could not be checked safely. Keep the order locked; do not create another payment session.'
        }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
    }

    // Audited operator recovery uses the same settlement and fulfillment
    // coordinator as the signed webhook after a fresh server-side Paystack verify.
    if (path === '/api/v25/food/payments/reconcile/evidence' && method === 'POST') {
      const supplied = request.headers.get('x-mrai-food-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_OPERATIONS_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare || !env?.PAYSTACK_SECRET_KEY) {
        return new Response(JSON.stringify({ error: 'Payment settlement recovery unavailable' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const rate = await consumeApiRateLimit(env.DB, request, 'food-payment-reconcile-evidence', {
        limit: 6, windowMs: 60 * 1000, identity: supplied
      });
      if (!rate.allowed) return new Response(JSON.stringify({
        error: rate.reason === 'DATABASE_UNAVAILABLE' ? 'Rate limiting unavailable' : 'Too many reconciliation requests',
        retryAfterSeconds: rate.retryAfterSeconds || 60
      }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const parsed = await readJsonBodyLimited(request, 8 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), {
        status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const body = parsed.value || {};
      const orderId = String(body.orderId || '').trim();
      const reviewer = String(body.reviewer || '').trim();
      const evidence = String(body.evidenceReference || '').trim();
      if (!orderId || orderId.length > 128 || reviewer.length < 2 || reviewer.length > 120 ||
          evidence.length < 8 || evidence.length > 500 || /[\\r\n<>]/.test(evidence)) {
        return new Response(JSON.stringify({ error: 'Valid orderId, reviewer and evidenceReference are required' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const order = await env.DB.prepare(
        'SELECT * FROM restaurant_orders WHERE order_id=? LIMIT 1'
      ).bind(orderId).first();
      if (!order) return new Response(JSON.stringify({ status: 'not_found' }), {
        status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const ambiguousPending = ['UNCERTAIN', 'PROCESSING'].includes(String(order.payment_initialization_state || '').toUpperCase()) &&
        order.payment_status === 'PENDING' && order.status === 'PAYMENT_PENDING';
      const previouslyVerified = order.payment_status === 'PAID' && order.status === 'PAID' &&
        order.payment_split_state === 'VERIFIED' &&
        /^[1-9][0-9]{0,19}$/.test(String(order.paystack_transaction_id || ''));
      if ((!ambiguousPending && !previouslyVerified) ||
          !/^mrai-food-[A-Za-z0-9_-]{1,80}$/.test(String(order.payment_reference || '')) ||
          !Number.isSafeInteger(Number(order.customer_total_cents)) || Number(order.customer_total_cents) <= 0) {
        return new Response(JSON.stringify({ status: 'not_eligible', reason: 'ORDER_NOT_IN_RECOVERABLE_PAYMENT_STATE' }), {
          status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      let recoveryIdempotency = null;
      let recoveryClaimKey = null;
      try {
        const verification = await new PaystackPaymentGateway(env.PAYSTACK_SECRET_KEY).verifyFoodPayment({
          reference: order.payment_reference, expectedAmountCents: Number(order.customer_total_cents)
        });
        const transactionId = String(verification.transactionId || '');
        if (verification.verified !== true || !/^[1-9][0-9]{0,19}$/.test(transactionId)) {
          return new Response(JSON.stringify({
            status: 'provider_payment_not_verified', stateChanged: false,
            reason: 'PAYSTACK_STATUS_AMOUNT_REFERENCE_CURRENCY_OR_TRANSACTION_MISMATCH'
          }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        if (previouslyVerified && String(order.paystack_transaction_id) !== transactionId) {
          return new Response(JSON.stringify({ status: 'provider_transaction_conflict', stateChanged: false }), {
            status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        }
        const eventId = `VERIFY_${transactionId}`;
        recoveryClaimKey = `food_operator_recovery_${orderId}_${transactionId}`;
        recoveryIdempotency = new IdempotencyManager(env.DB, env.SESSIONS_KV);
        const recoveryClaim = await recoveryIdempotency.checkAndLock(recoveryClaimKey);
        if (recoveryClaim.isDuplicate) {
          return new Response(JSON.stringify({
            status:'recovery_already_claimed_or_completed',stateChanged:false,
            reason:'A matching operator recovery is already processing or has completed.'
          }), {status:202,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
        }
        const assertRecoveryClaimOwnership = () => recoveryIdempotency.assertOwned(recoveryClaimKey);
        const guardedFoodDb = createOwnershipGuardedD1(env.DB,assertRecoveryClaimOwnership);
        const guardedRestaurantOrders = new RestaurantMenuService(guardedFoodDb);
        const coreFoodRuntime = createFoodCoreRuntime(env,{assertWriteOwnership:assertRecoveryClaimOwnership});
        const settlement = await coreFoodRuntime.settleLegacyFoodPayment({
          env, restaurantOrders:guardedRestaurantOrders, order,
          paymentData: {
            reference: order.payment_reference, transactionId,
            amountCents: Number(order.customer_total_cents), currency: verification.currency,
            split: verification.split, feeCents: verification.feeCents,
            paidAt: verification.paidAt ? Date.parse(verification.paidAt) : Date.now()
          },
          source: 'OPERATOR_RECOVERY', eventId, reviewer, evidenceReference: evidence,
        });
        if (settlement.ok && !settlement.retryRequired) {
          await recoveryIdempotency.complete(recoveryClaimKey,{
            orderId,transactionId,settlementRecorded:true,courierBooked:settlement.courierBooked===true
          });
        }
        if (!settlement.ok) {
          await recoveryIdempotency.abandon(recoveryClaimKey);
          return new Response(JSON.stringify({
          status: 'settlement_rejected', reason: settlement.reason,
          stateChanged: false, fulfillmentStarted: false
        }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        if (settlement.retryRequired) {
          await recoveryIdempotency.abandon(recoveryClaimKey);
          return new Response(JSON.stringify({
          status: 'payment_verified_courier_safe_retry_available',
          orderId, providerTransactionId: transactionId,
          paymentRecorded: true, courierBooked: false,
          retryRequired: true, courierError: settlement.courierError,
          evidenceRecorded: true
        }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '60' } });
        }
        return new Response(JSON.stringify({
          status: settlement.splitVerified
            ? settlement.courierBooked ? 'payment_and_courier_fulfilled' :
              settlement.reconciliationRequired ? 'payment_verified_courier_quarantined' : 'payment_verified_fulfillment_pending'
            : 'verified_payment_split_requires_reconciliation',
          orderId, providerTransactionId: transactionId,
          paymentRecorded: settlement.paymentRecorded,
          splitVerified: settlement.splitVerified,
          courierBooked: settlement.courierBooked,
          courierError: settlement.courierError || null,
          reconciliationRequired: settlement.reconciliationRequired,
          evidenceRecorded: true, fulfillmentStarted: settlement.fulfillmentStarted
        }), { status: settlement.reconciliationRequired || !settlement.splitVerified || !settlement.courierBooked ? 202 : 200,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (error) {
        if (recoveryIdempotency && recoveryClaimKey) {
          try { await recoveryIdempotency.abandon(recoveryClaimKey); } catch (_) {}
        }
        console.error('[food-payment-reconcile-evidence] shared settlement failed:', error?.message || 'unknown error');
        return new Response(JSON.stringify({
          status: 'settlement_recovery_unavailable',
          message: 'Payment remains locked to the verified provider reference. Retry this same recovery after checking the order; do not create another checkout.'
        }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
    }

    if (path === '/api/v25/food/settlements/reconcile' && method === 'GET') {
      const supplied = request.headers.get('x-mrai-settlement-review-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_SETTLEMENT_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare || !env?.PAYSTACK_SECRET_KEY) {
        return new Response(JSON.stringify({ error: 'Settlement reconciliation is not configured' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const rate = await consumeApiRateLimit(env.DB, request, 'food-settlement-reconcile', {
        limit: 6, windowMs: 60 * 1000, identity: supplied
      });
      if (!rate.allowed) return new Response(JSON.stringify({
        error: rate.reason === 'DATABASE_UNAVAILABLE' ? 'Rate limiting unavailable' : 'Too many reconciliation requests',
        retryAfterSeconds: rate.retryAfterSeconds || 60
      }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const orderId = String(url.searchParams.get('orderId') || '').trim();
      const accountRole = String(url.searchParams.get('account') || '').trim().toLowerCase();
      if (!orderId || orderId.length > 128 || !['restaurant', 'courier', 'platform'].includes(accountRole)) {
        return new Response(JSON.stringify({ error: 'A valid orderId and account (restaurant, courier or platform) are required' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const checkedAt = Date.now();
      const claimKey = 'food_settlement_reconcile_'+orderId+'_'+Math.floor(checkedAt/60000);
      const lease = new IdempotencyManager(env.DB,env.SESSIONS_KV);
      let claim;
      try { claim = await lease.checkAndLock(claimKey); }
      catch (_) { return new Response(JSON.stringify({error:'Settlement reconciliation ownership unavailable'}),{
        status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
      }); }
      if (claim.isDuplicate) return new Response(JSON.stringify({error:'Settlement reconciliation for this order is already processing or was completed in this time window'}),{
        status:409,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
      });
      const assertSettlementOwnership = () => lease.assertOwned(claimKey);
      try {
        const guardedFoodDb = createOwnershipGuardedD1(env.DB,assertSettlementOwnership);
        const order = await guardedFoodDb.prepare(
          'SELECT * FROM restaurant_orders WHERE order_id=? LIMIT 1'
        ).bind(orderId).first();
        if (!order) {
          await lease.abandon(claimKey);
          return new Response(JSON.stringify({status:'not_found'}),{
            status:404,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
          });
        }
        const accountCode = accountRole === 'platform' ? 'none' :
          accountRole === 'restaurant' ? order.paystack_restaurant_subaccount_code :
            order.paystack_courier_subaccount_code;
        if (order.payment_status !== 'PAID' || !accountCode) {
          await lease.abandon(claimKey);
          return new Response(JSON.stringify({status:'not_eligible',reason:'PAID_ORDER_AND_SAVED_ACCOUNT_REQUIRED'}),{
            status:409,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
          });
        }
        const evidence = await fetchFoodSettlementEvidence({
          secretKey:env.PAYSTACK_SECRET_KEY,order,accountRole,accountCode
        });
        const accountState = evidence.scanComplete ? evidence.state : 'UNKNOWN';
        const coreRuntime = createFoodCoreRuntime(env,{assertWriteOwnership:assertSettlementOwnership});
        const recorded = await coreRuntime.recordLegacyFoodSettlementReconciliation({
          orderId,accountRole,accountCode,accountState,scanComplete:evidence.scanComplete,
          matches:evidence.matches,checkedAt,reason:evidence.reason||null,
          transactionId:String(order.paystack_transaction_id||'')
        });
        if (!recorded?.ok) throw new Error(recorded?.code||'CORE_FOOD_SETTLEMENT_RECONCILIATION_FAILED');
        await lease.complete(claimKey,{orderId,accountRole,aggregateState:recorded.aggregateState,checkedAt});
        const aggregateState = recorded.aggregateState;
      return new Response(JSON.stringify({
        status: aggregateState,
        account: accountRole,
        accountStatus: accountState,
        scanComplete: evidence.scanComplete,
        reason: evidence.reason || null,
        matchedSettlements: evidence.matches.map(match => ({
          settlementId: match.settlementId,
          settlementStatus: match.settlementStatus,
          transactionStatus: match.transactionStatus,
          settlementDate: match.settlementDate
        })),
        checkedAt
      }), { status: evidence.scanComplete ? 200 : 202,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (error) {
        try { await lease.abandon(claimKey); } catch (_) {}
        console.error('[food-settlement-reconcile] Core write failed safely:',error?.message||'unknown');
        return new Response(JSON.stringify({status:'reconciliation_unavailable',reason:'CORE_FOOD_SETTLEMENT_RECONCILIATION_FAILED'}),{
          status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'60'}
        });
      }
    }

    if (path === '/api/v25/food/operations/review/resolve' && method === 'POST') {
      const supplied = request.headers.get('x-mrai-food-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_OPERATIONS_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare || typeof env.DB.batch !== 'function') {
        return new Response(JSON.stringify({ error: 'Reconciliation ledger unavailable' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const rate = await consumeApiRateLimit(env.DB, request, 'food-operations-reconcile', {
        limit: 10, windowMs: 60 * 1000, identity: supplied
      });
      if (!rate.allowed) return new Response(JSON.stringify({
        error: rate.reason === 'DATABASE_UNAVAILABLE' ? 'Rate limiting unavailable' : 'Too many reconciliation requests',
        retryAfterSeconds: rate.retryAfterSeconds || 60
      }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const parsed = await readJsonBodyLimited(request, 8 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), {
        status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const body = parsed.value || {};
      const subjectType = String(body.subjectType || '').trim().toUpperCase();
      const subjectId = String(body.subjectId || '').trim();
      const resolution = String(body.resolution || '').trim().toUpperCase();
      const reviewer = String(body.reviewer || '').trim();
      const evidence = String(body.evidenceReference || '').trim();
      if (!['FOOD_ORDER','WHATSAPP_INBOUND'].includes(subjectType) ||
          !subjectId || subjectId.length > 256 || reviewer.length < 2 || reviewer.length > 120 ||
          evidence.length < 8 || evidence.length > 500 ||
          (subjectType === 'FOOD_ORDER' && !['SENT','REJECTED'].includes(resolution)) ||
          (subjectType === 'WHATSAPP_INBOUND' && !['COMPLETED','RETRYABLE'].includes(resolution))) {
        return new Response(JSON.stringify({ error: 'Invalid reconciliation request or evidence' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const now = Date.now();
      const reconciliationId = crypto.randomUUID();
      let audit, update;
      if (subjectType === 'FOOD_ORDER') {
        const claimKey = 'food_notice_operator_resolution_' + reconciliationId;
        const lease = new IdempotencyManager(env.DB,env.SESSIONS_KV);
        let claim;
        try { claim = await lease.checkAndLock(claimKey); }
        catch (_) {
          return new Response(JSON.stringify({error:'Operator resolution ownership unavailable'}),{
            status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
          });
        }
        if (claim.isDuplicate) return new Response(JSON.stringify({error:'This notification resolution is already processing or completed'}),{
          status:409,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
        const assertResolutionOwnership = () => lease.assertOwned(claimKey);
        try {
          const coreRuntime = createFoodCoreRuntime(env,{assertWriteOwnership:assertResolutionOwnership});
          const resolved = await coreRuntime.resolveLegacyFoodRestaurantNotification({
            reconciliationId,orderId:subjectId,resolution,reviewer,evidenceReference:evidence,
            now,staleBefore:now-5*60*1000
          });
          if (!resolved?.ok || resolved.changes!==1 || resolved.auditChanges!==1) {
            await lease.abandon(claimKey);
            return new Response(JSON.stringify({error:resolved?.code || 'Notification is no longer unresolved'}),{
              status:resolved?.code==='LEGACY_FOOD_ORDER_COMPATIBILITY_STORE_NOT_CONFIGURED'?503:409,
              headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
            });
          }
          await lease.complete(claimKey,{orderId:subjectId,resolution,reconciliationId});
          return new Response(JSON.stringify({
            status:'resolved',subjectType,subjectId,resolution,reconciliationId,reviewer,evidenceRecorded:true,
            warning:resolution==='REJECTED'
              ? 'The notification is confirmed not sent. Contact the restaurant through an alternate channel; this endpoint does not resend it.'
              : null
          }),{status:200,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
        } catch (error) {
          try { await lease.abandon(claimKey); } catch (_) {}
          return new Response(JSON.stringify({error:'Core notification resolution failed safely'}),{
            status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
          });
        }
      } else {
        const parts = subjectId.split(':');
        if (parts.length !== 2 || !['GREEN_API','META_WEBHOOK'].includes(parts[0]) || !parts[1]) {
          return new Response(JSON.stringify({ error: 'Inbound subjectId must be PROVIDER:MESSAGE_ID' }), {
            status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        }
        if (resolution === 'RETRYABLE') {
          const existingActions = await env.DB.prepare(`SELECT COUNT(*) AS total
            FROM whatsapp_inbound_actions WHERE provider=? AND message_id=?`)
            .bind(parts[0],parts[1]).first();
          if (!isInboundEventReplaySafe(Number(existingActions?.total))) {
            return new Response(JSON.stringify({ error: 'Inbound event has recorded side effects. Resolve each action first; whole-event retry is blocked.' }), {
              status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
            });
          }
        }
        audit = env.DB.prepare(`INSERT INTO operations_reconciliation_audit
          (reconciliation_id, subject_type, subject_id, previous_state, resolved_state, reviewer, evidence_reference, created_at)
          SELECT ?, 'WHATSAPP_INBOUND', provider || ':' || message_id, status, ?, ?, ?, ?
          FROM whatsapp_inbound_events WHERE provider=? AND message_id=? AND (
            status='UNCERTAIN' OR (status='PROCESSING' AND updated_at<?))`)
          .bind(reconciliationId, resolution, reviewer, evidence, now, parts[0], parts[1], now - 5 * 60 * 1000);
        update = env.DB.prepare(`UPDATE whatsapp_inbound_events SET status=?,
          processing_token=NULL, updated_at=?, last_error=NULL
          WHERE provider=? AND message_id=? AND (status='UNCERTAIN' OR
            (status='PROCESSING' AND updated_at<?))`)
          .bind(resolution, now, parts[0], parts[1], now - 5 * 60 * 1000);
      }
      const results = await env.DB.batch([audit, update]);
      const changed = Number(results?.[1]?.meta?.changes || 0);
      if (changed !== 1 || Number(results?.[0]?.meta?.changes || 0) !== 1) {
        return new Response(JSON.stringify({ error: 'Record is no longer uncertain or does not exist; refresh the review queue.' }), {
          status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      return new Response(JSON.stringify({
        status: 'resolved', subjectType, subjectId, resolution,
        reconciliationId, reviewer, evidenceRecorded: true,
        warning: resolution === 'RETRYABLE'
          ? 'Only use this when the provider can still redeliver the original message and evidence confirms no side effect occurred.'
          : resolution === 'REJECTED'
            ? 'The notification is confirmed not sent. Contact the restaurant through an alternate channel; this endpoint does not resend it.'
            : null
      }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    if (path === '/api/v25/food/operations/review/action/resolve' && method === 'POST') {
      const supplied = request.headers.get('x-mrai-food-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_OPERATIONS_REVIEW_TOKEN, supplied)) return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      if (!env?.DB?.prepare || typeof env.DB.batch !== 'function') return new Response(JSON.stringify({ error: 'Action ledger unavailable' }), {
        status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const rate = await consumeApiRateLimit(env.DB, request, 'food-operations-action-resolve', {
        limit: 10, windowMs: 60 * 1000, identity: supplied
      });
      if (!rate.allowed) return new Response(JSON.stringify({ error: 'Reconciliation rate limit exceeded', retryAfterSeconds: rate.retryAfterSeconds || 60 }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const parsed = await readJsonBodyLimited(request, 8 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), {
        status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const body = parsed.value || {};
      const provider = String(body.provider || '').trim().toUpperCase();
      const messageId = String(body.messageId || '').trim();
      const actionKey = String(body.actionKey || '').trim();
      const resolution = String(body.resolution || '').trim().toUpperCase();
      const reviewer = String(body.reviewer || '').trim();
      const evidence = String(body.evidenceReference || '').trim();
      if (!['GREEN_API','META_WEBHOOK'].includes(provider) || !messageId || messageId.length > 256 ||
          !actionKey || actionKey.length > 180 || !['COMPLETED','REJECTED'].includes(resolution) ||
          reviewer.length < 2 || reviewer.length > 120 || evidence.length < 8 || evidence.length > 500) {
        return new Response(JSON.stringify({ error: 'Invalid action reconciliation request or evidence' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const now = Date.now();
      const reconciliationId = crypto.randomUUID();
      const audit = env.DB.prepare(`INSERT INTO whatsapp_action_reconciliation_audit
        (reconciliation_id,provider,message_id,action_key,previous_state,resolved_state,reviewer,evidence_reference,created_at)
        SELECT ?,provider,message_id,action_key,status,?,?,?,?
        FROM whatsapp_inbound_actions WHERE provider=? AND message_id=? AND action_key=?
          AND status IN ('PROCESSING','UNCERTAIN')`)
        .bind(reconciliationId,resolution,reviewer,evidence,now,provider,messageId,actionKey);
      const update = env.DB.prepare(`UPDATE whatsapp_inbound_actions SET status=?,processing_token=NULL,
        error_code=NULL,updated_at=?,completed_at=CASE WHEN ?='COMPLETED' THEN ? ELSE completed_at END
        WHERE provider=? AND message_id=? AND action_key=? AND status IN ('PROCESSING','UNCERTAIN')`)
        .bind(resolution,now,resolution,now,provider,messageId,actionKey);
      const results = await env.DB.batch([audit,update]);
      if (Number(results?.[0]?.meta?.changes || 0)!==1 || Number(results?.[1]?.meta?.changes || 0)!==1) {
        return new Response(JSON.stringify({ error: 'Action is no longer unresolved or does not exist; refresh the review queue.' }), {
          status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      return new Response(JSON.stringify({
        status: 'resolved', provider, messageId, actionKey, resolution, reconciliationId,
        reviewer, evidenceRecorded: true,
        warning: resolution === 'COMPLETED'
          ? 'This records provider evidence only. It does not resend the message.'
          : 'This records that the action was not completed. It does not retry or resend it.'
      }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    if (path === '/api/v25/food/operations/review' && method === 'GET') {
      const supplied = request.headers.get('x-mrai-food-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_OPERATIONS_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare) return new Response(JSON.stringify({ error: 'Operations ledger unavailable' }), {
        status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const rate = await consumeApiRateLimit(env.DB, request, 'food-operations-review', {
        limit: 6, windowMs: 60 * 1000, identity: supplied
      });
      if (!rate.allowed) return new Response(JSON.stringify({
        error: rate.reason === 'DATABASE_UNAVAILABLE' ? 'Rate limiting unavailable' : 'Too many review requests',
        retryAfterSeconds: rate.retryAfterSeconds || 60
      }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const staleBefore = Date.now() - 5 * 60 * 1000;
      const [orders, inbound, actions] = await Promise.all([
        env.DB.prepare(`SELECT order_id, status AS order_status, payment_status,
          courier_booking_state, restaurant_notification_state, restaurant_notification_error,
          courier_booking_customer_notice_state, courier_booking_customer_notice_error,
          courier_booking_owner_notice_state, courier_booking_owner_notice_error,
          courier_failure_customer_notice_state, courier_failure_customer_notice_error,
          courier_failure_owner_notice_state, courier_failure_owner_notice_error,
          food_expiry_customer_notice_state, food_expiry_customer_notice_error,
          food_expiry_owner_notice_state, food_expiry_owner_notice_error, updated_at
          FROM restaurant_orders
          WHERE restaurant_notification_state='UNCERTAIN'
            OR courier_booking_state='UNCERTAIN'
            OR courier_booking_customer_notice_state='UNCERTAIN'
            OR courier_booking_owner_notice_state='UNCERTAIN'
            OR courier_failure_customer_notice_state='UNCERTAIN'
            OR courier_failure_owner_notice_state='UNCERTAIN'
            OR food_expiry_customer_notice_state='UNCERTAIN'
            OR food_expiry_owner_notice_state='UNCERTAIN'
            OR (restaurant_notification_state='PROCESSING' AND restaurant_notification_attempted_at<?)
            OR (courier_booking_customer_notice_state='PROCESSING' AND updated_at<?)
            OR (courier_booking_owner_notice_state='PROCESSING' AND updated_at<?)
          ORDER BY updated_at ASC LIMIT 100`).bind(staleBefore, staleBefore, staleBefore).all(),
        env.DB.prepare(`SELECT provider, message_id, status, updated_at, last_error, payload_json
          FROM whatsapp_inbound_events
          WHERE status='UNCERTAIN'
            OR (status='PROCESSING' AND updated_at<?)
          ORDER BY updated_at ASC LIMIT 100`).bind(staleBefore).all(),
        env.DB.prepare(`SELECT a.provider,a.message_id,a.action_key,a.action_type,a.status,
          a.provider_reference,a.error_code,a.created_at,a.updated_at
          FROM whatsapp_inbound_actions a
          JOIN whatsapp_inbound_events e ON e.provider=a.provider AND e.message_id=a.message_id
          WHERE a.status='UNCERTAIN'
            OR (a.status='PROCESSING' AND a.updated_at<?)
            OR e.status='UNCERTAIN'
            OR (e.status='PROCESSING' AND e.updated_at<?)
          ORDER BY a.updated_at ASC LIMIT 500`).bind(staleBefore,staleBefore).all()
      ]);
      return new Response(JSON.stringify({
        status: 'read_only_review',
        generatedAt: Date.now(),
        automaticReplay: false,
        orders: orders.results || [],
        inboundEvents: inbound.results || [],
        message: 'This endpoint only lists unresolved work. It does not resend WhatsApp messages, replay inbound events, book couriers, or issue refunds.'
      }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    if (path === '/api/v25/webhook/picup' && method === 'POST') {
      const supplied = request.headers.get('x-mrai-courier-token') || '';
      if (!await constantTimeSecretMatch(env?.COURIER_WEBHOOK_TOKEN || '', supplied)) {
        return new Response('Unauthorised', { status: 401 });
      }
      if (!env?.CORE_DB?.prepare || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') {
        return Response.json({status:'core_courier_reconciliation_unavailable'},{status:503});
      }
      const parsed = await readJsonBodyLimited(request,64*1024);
      if (!parsed.ok) return new Response(parsed.code,{status:parsed.code === 'BODY_TOO_LARGE' ? 413 : 400});
      const body = parsed.value || {};
      const bookingId = String(body.bookingId || body.booking_id || body.waybill_number || '');
      if (!/^[A-Za-z0-9._:-]{6,160}$/.test(bookingId)) {
        return Response.json({status:'invalid_booking_reference'},{status:400});
      }
      try {
        const providerId = String(env?.COURIER_PROVIDER_ID || '').toUpperCase();
        if (!/^[A-Z0-9_-]{2,32}$/.test(providerId)) {
          return Response.json({status:'courier_provider_not_configured'},{status:503});
        }
        const order = await env.CORE_DB.prepare(`SELECT actor_id,order_id,task_id
          FROM core_v2_merchant_orders
          WHERE courier_booking_id=? AND courier_booking_provider=? LIMIT 1`)
          .bind(bookingId,providerId).first();
        if (!order) return Response.json({status:'booking_not_found_in_core'},{status:404});
        const runtime = createCoreV2Runtime({
          env,merchantCourierAdapter:createUniversalMerchantCourierAdapter({env})
        });
        // The callback is only a reconciliation hint. Core re-reads the
        // provider's authoritative booking record and ignores callback status.
        const reconciled = await runtime.reconcileUniversalMerchantDelivery({
          actorId:order.actor_id,orderId:order.order_id
        });
        if (!reconciled?.ok) {
          return Response.json({status:'provider_reconciliation_required',reason:reconciled?.code || null},
            {status:503,headers:{'Retry-After':'60'}});
        }
        const links = createD1WhatsAppActorLinkStore(env.DB);
        const recipient = await links.resolveRecipient({actorId:order.actor_id,now:Date.now()});
        if (recipient?.ok && recipient.verified === true && recipient.active === true &&
            ['GREEN_API','META_WEBHOOK'].includes(recipient.provider) &&
            typeof recipient.address === 'string') {
          const phone = recipient.address.replace(/@c\.us$|@s\.whatsapp\.net$/,'');
          if (/^\d{7,15}$/.test(phone)) {
            const status = String(reconciled.deliveryStatus || 'UPDATED').toUpperCase();
            const responseText = status === 'DELIVERED'
              ? 'Your order '+order.order_id+' has been delivered.'
              : status === 'FAILED'
                ? 'Your order '+order.order_id+' has a delivery issue. mrAI is checking the next step.'
                : 'Delivery update for order '+order.order_id+': '+status+'.';
            await runtime.responseOutbox.enqueue({
              actorId:order.actor_id,provider:recipient.provider,
              inboundEventId:'core-courier-webhook:'+bookingId+':'+status,
              taskId:order.task_id,
              executionId:'merchant-delivery-status:'+order.order_id+':'+status,
              recipient:phone,responseText
            },Date.now());
          }
        }
        return Response.json({status:'success',deliveryUpdated:true,orderId:order.order_id,
          deliveryStatus:reconciled.deliveryStatus || null});
      } catch (error) {
        console.error('[core-courier-webhook] authoritative reconciliation failed:',error?.message || 'unknown');
        return Response.json({status:'provider_reconciliation_required'},{status:503,headers:{'Retry-After':'60'}});
      }
    }

    return new Response('Not Found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    const scheduledAt = Number(event?.scheduledTime) || Date.now();
    const runId = String(scheduledAt);
    const tasks = [];
    const inboundDedupeCleanupTask = await runScheduledTask({
      db: env?.DB, runId, taskName: 'whatsapp_inbound_dedupe_cleanup', scheduledAt,
      work: async () => {
        if (!env?.DB?.prepare) throw new Error('D1_UNAVAILABLE');
        const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
        const result = await env.DB.prepare(
          'DELETE FROM whatsapp_inbound_events WHERE received_at < ?'
        ).bind(cutoff).run();
        return { deleted: Number(result?.meta?.changes || 0) };
      }
    });
    tasks.push(inboundDedupeCleanupTask);

    const inboundRecoveryTask = await runScheduledTask({
      db: env?.DB, runId, taskName: 'whatsapp_inbound_recovery', scheduledAt,
      work: async () => reconcileStaleWhatsAppInboundEvents(env?.DB, {
        encryptionSecret: env?.EXECUTION_DATA_ENCRYPTION_KEY,
        acquireSenderLock: async ({ sender }) => {
          const namespace = env?.USER_PASSPORT_DO;
          if (!namespace) return null;
          const id = namespace.idFromName('whatsapp:' + String(sender).replace(/[^0-9]/g, ''));
          const stub = namespace.get(id);
          const token = crypto.randomUUID();
          const response = await stub.fetch('https://user-passport-do/inbound-lock/acquire', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token })
          });
          if (!response.ok) return null;
          let grant;
          try { grant = await response.json(); } catch (_) { grant = null; }
          if (!Number.isSafeInteger(grant?.fence) || grant.fence < 1) {
            await stub.fetch('https://user-passport-do/inbound-lock/release', {
              method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token })
            });
            return null;
          }
          const lock = { stub, token, fence: grant.fence, lost: false };
          lock.heartbeat = setInterval(async () => {
            try {
              const renewed = await stub.fetch('https://user-passport-do/inbound-lock/renew', {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token })
              });
              if (!renewed.ok) { lock.lost = true; return; }
              const current = await renewed.json();
              if (current?.fence !== lock.fence) lock.lost = true;
            } catch (_) { lock.lost = true; }
          }, 30 * 1000);
          return lock;
        },
        releaseSenderLock: async lock => {
          if (lock.heartbeat) clearInterval(lock.heartbeat);
          const response = await lock.stub.fetch('https://user-passport-do/inbound-lock/release', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: lock.token })
          });
          if (!response.ok && response.status !== 409) throw new Error('SENDER_LOCK_RELEASE_FAILED');
        },
        replay: async ({ provider, messageId, token, payload, senderLock }) => {
          if (senderLock?.lost) throw new Error('SENDER_LOCK_LOST_BEFORE_REPLAY');
          let replayBody;
          let replayPath;
          const headers = new Headers({ 'Content-Type': 'application/json', 'x-mrai-inbound-replay-token': token,
            'x-mrai-sender-lock-token': senderLock.token, 'x-mrai-sender-lock-fence': String(senderLock.fence) });
          if (provider === 'GREEN_API') {
            // Green-API deployments created before webhookUrlToken was configured
            // legitimately run in the documented no-token mode. The normal webhook
            // verifier accepts an absent Authorization header only in that mode.
            replayPath = '/api/v25/webhook/greenapi';
            if (env?.GREEN_API_WEBHOOK_TOKEN) {
              headers.set('Authorization', `Bearer ${env.GREEN_API_WEBHOOK_TOKEN}`);
            }
            replayBody = {
              typeWebhook: 'incomingMessageReceived', idMessage: messageId,
              senderData: { chatId: `${payload.sender}@c.us` },
              messageData: { typeMessage: 'textMessage', textMessageData: { textMessage: payload.messageText } }
            };
          } else if (provider === 'META_WEBHOOK' && env?.META_APP_SECRET) {
            replayPath = '/api/v25/webhook/whatsapp';
            replayBody = { object: 'whatsapp_business_account', entry: [{ changes: [{ value: {
              messages: [{ id: messageId, from: payload.sender, type: 'text', text: { body: payload.messageText } }]
            } }] }] };
            const raw = JSON.stringify(replayBody);
            const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.META_APP_SECRET),
              { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
            const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)));
            const hex = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
            headers.set('x-hub-signature-256', `sha256=${hex}`);
          } else {
            throw new Error('PROVIDER_REPLAY_AUTH_NOT_CONFIGURED');
          }
          return await worker.fetch(new Request(`https://mrai.internal${replayPath}`, {
            method: 'POST', headers, body: JSON.stringify(replayBody)
          }), env, ctx);
        },
        notify: async ({ provider, messageId, sender, text, senderLock }) => {
          if (senderLock?.lost) throw new Error('SENDER_LOCK_LOST_BEFORE_NOTICE');
          const fingerprint = JSON.stringify({ recipient: sender, text });
          const actionKey = 'inbound-recovery-notice-v1';
          const action = await claimWhatsAppInboundAction(env.DB, provider, messageId,
            actionKey, 'WHATSAPP_RECOVERY_NOTICE', fingerprint);
          if (!action.claimed) return action.completed === true;
          try {
            const transport = new WhatsAppTransportAdapter(provider, env);
            const sent = await transport.sendMessage(sender, { text });
            await completeWhatsAppInboundAction(env.DB, provider, messageId, actionKey,
              action.token, sent?.messageId || sent?.idMessage || null);
            return true;
          } catch (sendError) {
            await markWhatsAppInboundActionUncertain(env.DB, provider, messageId, actionKey,
              action.token, sendError?.message || 'RECOVERY_NOTICE_OUTCOME_UNKNOWN');
            throw sendError;
          }
        }
      })
    });
    tasks.push(inboundRecoveryTask);
    // The five-minute cron runs inbound recovery and consented professional reminders.
    // It does not run the six-hour employment/feed maintenance jobs.
    if (event?.cron === '*/5 * * * *') {
      const professionalReminderTask = await runScheduledTask({
        db:env?.DB,runId,taskName:'professional_reminder_dispatch',scheduledAt,
        work:async()=>{
          if (env?.CORE_V2_WHATSAPP_ENABLED !== 'true' || !env?.CORE_DB?.prepare ||
              env?.APP_ENV === 'preview' || env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true') {
            return {ok:true,skipped:'CORE_REMINDERS_DISABLED_OR_PREVIEW'};
          }
          return dispatchProfessionalReminders({
            coreDb:env.CORE_DB,workerDb:env.DB,env,now:scheduledAt,
            sendMessage:(provider,address,payload)=>new WhatsAppTransportAdapter(provider,env).sendMessage(address,payload)
          });
        }
      });
      tasks.push(professionalReminderTask);

      const coreCourierReconciliationTask = await runScheduledTask({
        db:env?.DB,runId,taskName:'core_courier_delivery_reconciliation',scheduledAt,
        work:async()=>reconcileCoreCourierDeliveries({env,now:scheduledAt,limit:50})
      });
      tasks.push(coreCourierReconciliationTask);

      const coreResponseOutboxTask = await runScheduledTask({
        db:env?.DB,runId,taskName:'core_response_outbox_dispatch',scheduledAt,
        work:async()=>dispatchCoreResponseOutbox({env,now:scheduledAt,limit:100})
      });
      tasks.push(coreResponseOutboxTask);

      const governmentPortalSessionExpiryTask = await runScheduledTask({
        db:env?.DB,runId,taskName:'core_government_portal_session_expiry',scheduledAt,
        work:async()=>{
          if (env?.APP_ENV === 'preview' || env?.DISABLE_EXTERNAL_SIDE_EFFECTS === 'true' ||
              !env?.CORE_DB?.prepare ||
              typeof env?.GOV_PORTAL_SESSION_ENCRYPTION_KEY !== 'string' ||
              env.GOV_PORTAL_SESSION_ENCRYPTION_KEY.length < 32) {
            return {ok:true,skipped:'GOVERNMENT_PORTAL_SESSION_STORE_NOT_CONFIGURED'};
          }
          const store=createD1GovernmentPortalSessionStore({
            db:env.CORE_DB,encryptionSecret:env.GOV_PORTAL_SESSION_ENCRYPTION_KEY
          });
          const browserBridge = env?.BROWSER ? new CloudflareBrowserRunBridge(env) : null;
          return store.expire(scheduledAt, browserBridge
            ? async (sessionId) => browserBridge.browser.closeSession(sessionId)
            : null);
        }
      });
      tasks.push(governmentPortalSessionExpiryTask);

      console.log('[scheduled] WhatsApp recovery pass completed', JSON.stringify({
        runId,
        dedupeCleanupSuccess: inboundDedupeCleanupTask.success,
        recoverySuccess: inboundRecoveryTask.success
      }));
      return;
    }
    let draftResult = null;
    let govPostsResult = null;
    let seekerRoleTerms = [];
    let adzunaTerms = ['jobs'];
    const configuredAdzunaTerms = String(env?.ADZUNA_SEARCH_TERMS || '').split(',').map((term) => term.trim()).filter(Boolean);
    let adzunaResult = null;
    let leverResult = null;
    let greenhouseResult = null;
    let dispatchResult = null;
    let employmentNotifications = null;
    let healthReport = null;

    const draft_cleanupTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'draft_cleanup', scheduledAt, work: async () => {
      const factory = new AgentFactory(env?.DB);
          draftResult = await factory.cleanupExpiredDrafts();
    } });
    tasks.push(draft_cleanupTask);

    const govposts_feedTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'govposts_feed', scheduledAt, work: async () => {
      const feedCollector = new SouthAfricanVacancyFeed();
          govPostsResult = assertEmploymentFeedResult('GOVPOSTS', await feedCollector.collect(env?.DB, { commercialPermission: env?.GOVPOSTS_COMMERCIAL_PERMISSION === 'true' }));
    } });
    tasks.push(govposts_feedTask);

    const official_dpsa_documentsTask = await runScheduledTask({
      db: env?.DB, runId, taskName: 'official_dpsa_document_index', scheduledAt,
      work: async () => {
        const collector = new OfficialDpsaDocumentFeed();
        const result = await collector.collect(env?.SESSIONS_KV, { maxCirculars: 5, maxDocuments: 200 });
        const extraction = await extractOfficialDpsaDocuments(env?.SESSIONS_KV, env?.AI, fetch, {
          limit: 5, maxBytes: 12 * 1024 * 1024, maxTextChars: 400000
        });
        const promotion = await promoteDpsaVacancyDrafts(env?.DB, env?.SESSIONS_KV, { limit: 20 });
        assertEmploymentFeedResult('DPSA_DISCOVERY', result);
        assertEmploymentFeedResult('DPSA_EXTRACTION', extraction);
        assertEmploymentFeedResult('DPSA_PROMOTION', promotion);
        const combined = { discovery: result, extraction, promotion };
        console.log('[employment:dpsa-document-index]', JSON.stringify(combined));
        return combined;
      }
    });
    tasks.push(official_dpsa_documentsTask);

    const seeker_role_rotationTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'seeker_role_rotation', scheduledAt, work: async () => {
      // Rotate through distinct opted-in seeker roles. A fixed "latest 100"
          // sample would repeatedly search the same few roles and starve everyone else.
          seekerRoleTerms = [];
          if (env?.DB) {
              const roleCount = await env.DB.prepare(
                "SELECT COUNT(DISTINCT target_role) AS total FROM employment_candidates WHERE status='ACTIVE' AND application_mandate=1 AND target_role IS NOT NULL AND TRIM(target_role)<>''"
              ).first();
              const totalRoles = Math.max(0, Number(roleCount?.total) || 0);
              const cursorKey = 'employment:adzuna:role_cursor';
              let cursor = Number(await env?.SESSIONS_KV?.get(cursorKey)) || 0;
              if (cursor >= totalRoles) cursor = 0;
              if (totalRoles > 0) {
                const batch = await env.DB.prepare(
                  "SELECT DISTINCT target_role FROM employment_candidates WHERE status='ACTIVE' AND application_mandate=1 AND target_role IS NOT NULL AND TRIM(target_role)<>'' ORDER BY target_role LIMIT 5 OFFSET ?"
                ).bind(cursor).all();
                seekerRoleTerms = (batch.results || []).map((row) => String(row.target_role || '').trim()).filter(Boolean);
                if (seekerRoleTerms.length < 5 && cursor + seekerRoleTerms.length < totalRoles) {
                  const wrap = await env.DB.prepare(
                    "SELECT DISTINCT target_role FROM employment_candidates WHERE status='ACTIVE' AND application_mandate=1 AND target_role IS NOT NULL AND TRIM(target_role)<>'' ORDER BY target_role LIMIT ? OFFSET 0"
                  ).bind(5 - seekerRoleTerms.length).all();
                  seekerRoleTerms = [...new Set([...seekerRoleTerms, ...(wrap.results || []).map((row) => String(row.target_role || '').trim()).filter(Boolean)])];
                }
                const nextCursor = cursor + Math.min(5, totalRoles - cursor);
                await env?.SESSIONS_KV?.put(cursorKey, String(nextCursor >= totalRoles ? 0 : nextCursor));
              } else {
                await env?.SESSIONS_KV?.put(cursorKey, '0');
              }
          }
    } });
    tasks.push(seeker_role_rotationTask);

    const adzuna_feedTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'adzuna_feed', scheduledAt, work: async () => {
      const configuredCursorKey = 'employment:adzuna:configured_cursor';
          const configuredCursor = Number(await env?.SESSIONS_KV?.get(configuredCursorKey)) || 0;
          const selectedAdzunaTerms = selectAdzunaSearchTerms(
            seekerRoleTerms, configuredAdzunaTerms, configuredCursor
          );
          adzunaTerms = selectedAdzunaTerms.terms;
          if (configuredAdzunaTerms.length) {
            await env?.SESSIONS_KV?.put(configuredCursorKey, String(selectedAdzunaTerms.nextConfiguredCursor));
          }
          const adzunaCollector = new AdzunaSouthAfricaFeed();
          adzunaResult = assertEmploymentFeedResult('ADZUNA', await adzunaCollector.collect(env?.DB, {
            appId: env?.ADZUNA_APP_ID,
            appKey: env?.ADZUNA_APP_KEY,
            commercialPermission: env?.ADZUNA_COMMERCIAL_PERMISSION === 'true',
            searchTerms: adzunaTerms
          }));
    } });
    tasks.push(adzuna_feedTask);

    const lever_feedTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'lever_feed', scheduledAt, work: async () => {
      const leverSites = String(env?.LEVER_JOB_SITES || '').split(',').map((site) => site.trim()).filter(Boolean).slice(0, 50);
          const leverCollector = new LeverPublicVacancyFeed();
          leverResult = assertEmploymentFeedResult('LEVER', await leverCollector.collect(env?.DB, { sites: leverSites }));
          console.log(`Employment feeds: ${JSON.stringify({ govPosts: govPostsResult, adzuna: adzunaResult, lever: leverResult })}`);
    } });
    tasks.push(lever_feedTask);

    const greenhouse_feedTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'greenhouse_feed', scheduledAt, work: async () => {
      const greenhouseBoards = String(env?.GREENHOUSE_JOB_BOARDS || '').split(',').map((board) => board.trim()).filter(Boolean).slice(0, 50);
      const greenhouseCollector = new GreenhousePublicVacancyFeed();
      greenhouseResult = assertEmploymentFeedResult('GREENHOUSE', await greenhouseCollector.collect(env?.DB, { boards: greenhouseBoards }));
      console.log(`Employment feeds: ${JSON.stringify({ govPosts: govPostsResult, adzuna: adzunaResult, lever: leverResult, greenhouse: greenhouseResult })}`);
    } });
    tasks.push(greenhouse_feedTask);

    // Candidate vacancy matching remains a separate preparation-only task.
    // It creates AWAITING_APPROVAL records; it cannot submit applications.
    const employment_match_refreshTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'employment_match_refresh', scheduledAt, work: async () => {
      if (!env?.DB?.prepare || !env?.SESSIONS_KV?.get || !env?.SESSIONS_KV?.put) {
        throw new Error('EMPLOYMENT_MATCH_REFRESH_NOT_CONFIGURED');
      }
      const leaseKey = 'employment_match_refresh_' + String(runId);
      const lease = new IdempotencyManager(env.DB, env.SESSIONS_KV);
      const claimed = await lease.checkAndLock(leaseKey);
      if (claimed.isDuplicate) return { success: true, skipped: true, reason: 'EMPLOYMENT_MATCH_REFRESH_ALREADY_CLAIMED' };
      const assertLeaseOwnership = () => lease.assertOwned(leaseKey);
      try {
        const employmentCore = createCoreV2Runtime({env,assertWriteOwnership:assertLeaseOwnership});
        if (!employmentCore.employmentCandidateJourney) throw new Error('CORE_EMPLOYMENT_CANDIDATE_JOURNEY_UNAVAILABLE');
        const matchRefreshResult = await employmentCore.employmentCandidateJourney.refreshAuthorisedCampaigns();
        await lease.complete(leaseKey, {
          runId, candidates: matchRefreshResult.candidates || 0,
          applicationsQueued: matchRefreshResult.applicationsQueued || 0
        });
        console.log(`Employment candidate matching refresh: ${JSON.stringify(matchRefreshResult)}`);
        return matchRefreshResult;
      } catch (error) {
        try { await lease.abandon(leaseKey); } catch {}
        throw error;
      }
    } });
    tasks.push(employment_match_refreshTask);

    const employment_dispatchTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'employment_dispatch', scheduledAt, work: async () => {
      // The scheduled state machine and stale-submission recovery are Core-owned.
      // Existing Worker employment records remain in DB and every write is fenced
      // by this durable scheduler lease. Lever is only the provider connection.
      if (!env?.DB?.prepare || !env?.CORE_DB?.prepare ||
          env?.CORE_DB_ISOLATION_CONFIRMED !== 'true' || !env?.AI?.run ||
          !env?.SESSIONS_KV?.get || !env?.SESSIONS_KV?.put) {
        throw new Error('CORE_EMPLOYMENT_SUBMISSION_NOT_CONFIGURED');
      }
      const leaseKey = 'employment_scheduled_dispatch_' + String(runId);
      const lease = new IdempotencyManager(env.DB, env.SESSIONS_KV);
      const claimed = await lease.checkAndLock(leaseKey);
      if (claimed.isDuplicate) return { success: true, skipped: true, reason: 'EMPLOYMENT_DISPATCH_ALREADY_CLAIMED' };
      const assertLeaseOwnership = () => lease.assertOwned(leaseKey);
      try {
        const employmentCore = createCoreV2Runtime({
          env,
          assertWriteOwnership: assertLeaseOwnership,
          employmentApplicationProvider: new LeverApplicationAdapter(env)
        });
        dispatchResult = await employmentCore.dispatchEmploymentApplications({
          limit: 20, notifyCandidate: true
        });
        if (dispatchResult?.ok !== true) {
          throw new Error(dispatchResult?.code || 'CORE_EMPLOYMENT_DISPATCH_FAILED');
        }
        await lease.complete(leaseKey, {
          runId, applicationsSubmitted: dispatchResult.applicationsSubmitted || 0,
          staleSubmissionsReconciled: dispatchResult.staleSubmissionsReconciled || 0
        });
      } catch (error) {
        try { await lease.abandon(leaseKey); } catch {}
        throw error;
      }
      console.log(`Core employment dispatch: ${JSON.stringify(dispatchResult)}`);

      // WhatsApp delivery remains a transport/outbox concern; Core owns the
      // application lifecycle and queues candidate notifications durably.
      employmentNotifications = await dispatchCandidateEmploymentNotifications({
        db: env?.DB, env, limit: 20
      });
      console.log(`Employment candidate notifications: ${JSON.stringify(employmentNotifications)}`);
    } });
    tasks.push(employment_dispatchTask);

    const courier_retryTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'courier_retry', scheduledAt, work: async () => {
      // Paid orders receive one durable courier booking attempt. Ambiguous
      // provider outcomes are never replayed; expired quotes are escalated.
      if (!env?.DB?.prepare || !env?.CORE_DB?.prepare || env?.CORE_DB_ISOLATION_CONFIRMED !== 'true') throw new Error('FOOD_CORE_DATABASE_NOT_CONFIGURED');
      const now = Date.now();
      const noticeRecoveryKey = 'food_scheduled_notice_recovery_' + runId;
      const noticeRecoveryLease = new IdempotencyManager(env.DB,env.SESSIONS_KV);
      const noticeRecoveryClaim = await noticeRecoveryLease.checkAndLock(noticeRecoveryKey);
      if (noticeRecoveryClaim.isDuplicate) return {skipped:true,reason:'NOTICE_RECOVERY_ALREADY_CLAIMED'};
      const assertNoticeRecoveryOwnership = () => noticeRecoveryLease.assertOwned(noticeRecoveryKey);
      try {
      const guardedFoodDb = createOwnershipGuardedD1(env.DB,assertNoticeRecoveryOwnership);
      const foodCoreRuntime = createFoodCoreRuntime(env,{assertWriteOwnership:assertNoticeRecoveryOwnership});
      const staleBefore = now - 5 * 60 * 1000;
      const staleNotices = await foodCoreRuntime.quarantineLegacyFoodNoticeClaims({now,staleBefore});
      if (!staleNotices?.ok) throw new Error(staleNotices?.code || 'CORE_FOOD_NOTICE_RECOVERY_UNAVAILABLE');
      // A crash during Paystack session initialization is ambiguous. Quarantine
      // stale claims rather than creating a second checkout session.

      // Recover order requests that were persisted before the WhatsApp send path
      // ran. A stale PROCESSING claim is quarantined, never resent blindly.


      // All food-domain notices are queued through Core's durable response
      // outbox and sent only to freshly verified actor-linked recipients.
      const menuService = new RestaurantMenuService(guardedFoodDb);
      const coreFoodRuntime = createCoreV2Runtime({env});
      const coreFoodActorLinks = createD1WhatsAppActorLinkStore(guardedFoodDb);
      const queueFoodNotice = async ({orderId,kind,phone,text}) => {
        if (!phone || !coreFoodRuntime.responseOutbox?.enqueue) return false;
        const identity = await coreFoodActorLinks.resolveActorForVerifiedSender({
          provider:'GREEN_API',senderAddress:phone,now:Date.now()
        });
        if (!identity?.ok) return false;
        const recipient = await coreFoodActorLinks.resolveRecipient({actorId:identity.actorId,now:Date.now()});
        if (!recipient?.ok || recipient.verified !== true || recipient.active !== true ||
            recipient.provider !== 'GREEN_API' || typeof recipient.address !== 'string') return false;
        const actualPhone = recipient.address.replace(/@c\.us$/,'');
        const expectedPhone = String(phone).replace(/@c\.us$/,'');
        if (!/^\d{7,15}$/.test(actualPhone) || actualPhone !== expectedPhone) return false;
        const executionId = 'core-food-notice:'+String(orderId)+':'+String(kind);
        await assertNoticeRecoveryOwnership();
        const queued = await coreFoodRuntime.responseOutbox.enqueue({
          actorId:identity.actorId,provider:'GREEN_API',
          inboundEventId:executionId,taskId:'food-notice-task:'+String(orderId),
          executionId,recipient:actualPhone,responseText:text
        },Date.now());
        if (queued?.ok === true && kind === 'restaurant-order-request') {
          const recorded = await foodCoreRuntime.recordLegacyFoodNotificationQueued({
            orderId:String(orderId),outboxId:String(queued.outboxId),now:Date.now()
          });
          if (!recorded?.ok) throw new Error(recorded?.code || 'CORE_FOOD_NOTIFICATION_RECORD_FAILED');
        }
        return queued?.ok === true;
      };

      // Expire only unpaid orders for which no Paystack initialization is in
      // flight or uncertain. A possibly-created checkout is never invalidated
      // locally because the customer may still complete payment remotely.
      await menuService.expireUnpaidOrders(now);


      const expiredFoodOrders = await guardedFoodDb.prepare(`SELECT o.order_id, o.customer_phone,
        o.payment_status,o.food_expiry_customer_notice_state,o.food_expiry_owner_notice_state,m.owner_phone
        FROM restaurant_orders o LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE ((o.status='EXPIRED' AND o.payment_status='NOT_STARTED')
            OR (o.status='PAYMENT_PENDING' AND o.payment_status='PENDING' AND o.quote_expires_at<=?))
          AND (o.food_expiry_customer_notice_state='PENDING' OR o.food_expiry_owner_notice_state='PENDING')
        ORDER BY o.quote_expires_at ASC LIMIT 20`).bind(now).all();
      for (const order of expiredFoodOrders.results || []) {
        if (order.food_expiry_customer_notice_state === 'PENDING') {
          const message = order.payment_status === 'PENDING'
            ? 'Delivery quote expired — do not pay this link. Order '+order.order_id+
              '. The old Paystack link may still be active. If you already paid, do not pay again; wait for payment confirmation and contact support.'
            : 'Food order '+order.order_id+' expired before payment. No payment was collected. Please create a new order for a fresh courier quote.';
          await queueFoodNotice({orderId:order.order_id,kind:'expiry-customer',phone:order.customer_phone,text:message});
        }
        if (order.food_expiry_owner_notice_state === 'PENDING' && order.owner_phone) {
          const message = order.payment_status === 'PENDING'
            ? 'Delivery quote expired for order '+order.order_id+'. Payment is not confirmed. Do not prepare or hand over food; the old Paystack link may still be active.'
            : 'Food order '+order.order_id+' expired before payment. No payment was collected. Do not prepare or hand over this order.';
          await queueFoodNotice({orderId:order.order_id,kind:'expiry-owner',phone:order.owner_phone,text:message});
        }
      }

      const pendingRestaurantNotices = await guardedFoodDb.prepare(`SELECT o.order_id,o.customer_phone,
        o.item_name,o.delivery_address,o.customer_total_cents,o.quote_expires_at,m.owner_phone
        FROM restaurant_orders o JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.restaurant_notification_state='PENDING' AND o.status='PENDING_RESTAURANT'
          AND o.core_notification_queued_at IS NULL AND o.quote_expires_at>?
        ORDER BY o.created_at ASC LIMIT 20`).bind(now).all();
      for (const notice of pendingRestaurantNotices.results || []) {
        const message = 'New mrAI restaurant order request. Order: '+notice.order_id+
          '. Customer: '+notice.customer_phone+'. Items: '+notice.item_name+
          '. Delivery: '+notice.delivery_address+'. Customer total: R'+
          (Number(notice.customer_total_cents)/100).toFixed(2)+
          '. Quote expiry: '+new Date(Number(notice.quote_expires_at)).toISOString()+
          '. Reply ACCEPT ORDER '+notice.order_id+' or REJECT ORDER '+notice.order_id+
          '. Do not prepare until payment and courier booking are confirmed.';
        await queueFoodNotice({orderId:notice.order_id,kind:'restaurant-order-request',phone:notice.owner_phone,text:message});
      }

      const pendingCourierOrders = await guardedFoodDb.prepare(`SELECT order_id, customer_phone, restaurant_id,
        restaurant_name,item_name,item_price_cents,items_json,pickup_address,delivery_address,customer_email,
        customer_total_cents,payment_reference,paystack_transaction_id,paid_at,payment_split_state,
        paystack_restaurant_subaccount_code,paystack_courier_subaccount_code,
        expected_restaurant_share_cents,expected_courier_share_cents,expected_platform_share_cents,
        actual_restaurant_share_cents,actual_courier_share_cents,actual_integration_share_cents,
        actual_paystack_share_cents,paystack_fee_cents,
        courier_provider,courier_quote_id,quote_expires_at,courier_booking_id,courier_tracking_url,delivery_status,
        courier_booking_state,courier_booking_attempted_at,courier_booking_customer_notice_state,courier_booking_owner_notice_state,
        courier_failure_customer_notice_state,courier_failure_owner_notice_state
        FROM restaurant_orders WHERE status IN ('PAID','COURIER_BOOKED','DELIVERED') AND payment_status='PAID'
          AND payment_split_state='VERIFIED'
          AND ((courier_booking_id IS NULL AND (
              (courier_booking_state IN ('NOT_STARTED','REJECTED','UNCERTAIN')
                AND (quote_expires_at>? OR courier_failure_customer_notice_state='PENDING' OR courier_failure_owner_notice_state='PENDING'))
              OR (courier_booking_state='PROCESSING' AND courier_booking_attempted_at<?)))
            OR (courier_booking_id IS NOT NULL AND
              (courier_booking_customer_notice_state='PENDING' OR courier_booking_owner_notice_state='PENDING')))
        ORDER BY paid_at ASC LIMIT 20`).bind(now,now-5*60*1000).all();
      // A successful courier booking is persisted before WhatsApp confirmation.
      // Claims make each recipient notice one-attempt; stale sends become
      // UNCERTAIN instead of being duplicated after an ambiguous provider result.

      for (const order of pendingCourierOrders.results || []) {
        // A durable per-order lease fences every Core/legacy write. A failed or
        // ambiguous attempt is left PROCESSING; after lease expiry, Core's
        // provider-lookup-first recovery may safely reconcile it.
        const recoveryClaimKey = 'food_scheduled_courier_' + String(order.order_id);
        const recoveryIdempotency = new IdempotencyManager(env.DB,env.SESSIONS_KV);
        let recoveryClaim;
        try { recoveryClaim = await recoveryIdempotency.checkAndLock(recoveryClaimKey); }
        catch (_) { continue; }
        if (recoveryClaim.isDuplicate) continue;
        const assertRecoveryClaimOwnership = () => recoveryIdempotency.assertOwned(recoveryClaimKey);
        try {
          const guardedFoodDb = createOwnershipGuardedD1(env.DB,assertRecoveryClaimOwnership);
          const guardedRestaurantOrders = new RestaurantMenuService(guardedFoodDb);
          const coreFoodRuntime = createFoodCoreRuntime(env,{assertWriteOwnership:assertRecoveryClaimOwnership});
          const result = await coreFoodRuntime.fulfillLegacyFoodOrder({
            restaurantOrders:guardedRestaurantOrders,order,paymentReference:order.payment_reference
          });
          if (result?.booking?.success === true) {
            await recoveryIdempotency.complete(recoveryClaimKey,{
              orderId:String(order.order_id),bookingId:result.booking.bookingId || null,booked:true
            });
          } else {
            await recoveryIdempotency.abandon(recoveryClaimKey);
          }
          // Unresolved work remains PROCESSING but is no longer renewed. It can
          // only be reclaimed after the stale window and then provider lookup.
        } catch (_) {
          try { await recoveryIdempotency.abandon(recoveryClaimKey); } catch (_) {}
        }
      }
      await noticeRecoveryLease.complete(noticeRecoveryKey,{runId,staleNoticeClaimsQuarantined:staleNotices.updated});
      } catch (error) {
        try { await noticeRecoveryLease.abandon(noticeRecoveryKey); } catch (_) {}
        throw error;
      }
    } });
    tasks.push(courier_retryTask);

    const sentinel_healthTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'sentinel_health', scheduledAt, work: async () => {
      const sentinel = new SentinelSelfHealingMonitor(env?.DB, env?.SESSIONS_KV, env?.CATALOG_CACHE_KV);
          healthReport = await sentinel.runHealthCheckAndSelfHeal();
      
          console.log(`Sentinel Scheduled Job: Cleaned ${draftResult?.cleanedCount ?? 'unavailable'} drafts. Report: ${healthReport.ownerAlertMessage}`);
    } });
    tasks.push(sentinel_healthTask);

    console.log('[scheduled] run completed', JSON.stringify({
      runId,
      tasks: tasks.map((task, index) => ({ name: ['whatsapp_inbound_dedupe_cleanup','whatsapp_inbound_recovery','draft_cleanup','govposts_feed','official_dpsa_document_index','seeker_role_rotation','adzuna_feed','lever_feed','greenhouse_feed','employment_dispatch','courier_retry','sentinel_health'][index], success: task.success })),
      failed: tasks.filter(task => !task.success).length
    }));
  }
};

// Internal entry point for integration tests. Production Cloudflare requests
// continue through worker.fetch(request, env, ctx) with the real classifier.
export async function handleWebhookRequest(request, env, ctx, deps = {}) {
  return worker.handleWebhookRequest(request, env, ctx, deps);
}

export default worker;
