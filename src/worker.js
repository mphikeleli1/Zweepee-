import { createPersonalMemoryStore } from './memory/personalMemoryStore.js';
import { createEconomicTrackRecord } from './memory/economicTrackRecord.js';
import { consumeApiRateLimit } from './security/apiRateLimit.js';
import { runScheduledTask } from './lib/scheduledJobs.js';
import { erasePersonalAccount } from './privacy/accountErasure.js';
import { createD1AccountErasureJobStore } from './privacy/accountErasureJobStore.js';
import { createAccountErasureJobProcessor } from './privacy/accountErasureJobProcessor.js';
import { createD1ProjectApplicationService } from './core/projects/d1ProjectApplicationService.js';
import { runProjectReminderReconciliationPage } from './core/projects/projectReminderScheduler.js';
import { runGreenApiProjectReminderDeliveryPage } from './core/projects/projectReminderDeliveryRunner.js';
import { createD1ProjectReminderStore } from './core/projects/d1ProjectReminderStore.js';
import { createD1WhatsAppActorLinkStore } from './core/identity/d1WhatsAppActorLinkStore.js';
import { getEmploymentSourceHealth } from './employment/sourceHealth.js';
import { AgentExecutionEngine } from './lib/executionEngine.js';
import { calculatePricing, getPricingConfig, updatePricingConfig } from './lib/pricing.js';
import { DoubleEntryLedger } from './lib/ledger.js';
import { TransactionStateMachine, TRANSACTION_STATES } from './lib/stateMachine.js';
import { IdempotencyManager } from './lib/idempotency.js';
import { PersonalAgent, UserPassportDO } from './agents/personalAgent.js';

export { UserPassportDO };
import { AgentFactory } from './agents/factory.js';
import { CommerceAggregator } from './commerce/aggregator.js';
import { TransportAggregator } from './transport/aggregator.js';
import { PaystackPaymentGateway } from './payments/paystack.js';
import { PayFastPaymentGateway } from './payments/payfast.js';
import { ScamPreventionEngine } from './trust/scamPrevention.js';
import { WhatsAppTransportAdapter, parseGreenApiIncoming } from './whatsapp/transport.js';
import { buildCoreInterpretationInput } from './core/transport/whatsappInteractionInput.js';
import { quarantineWhatsAppInboundEvent } from './whatsapp/inboundQuarantine.js';
import { claimWhatsAppInboundAction, completeWhatsAppInboundAction, markWhatsAppInboundActionUncertain, createInboundActionTrackedTransport, isInboundEventReplaySafe } from './whatsapp/inboundActionLedger.js';
import { reconcileStaleWhatsAppInboundEvents, wrapInboundExecutionService } from './whatsapp/inboundRecovery.js';
import { encryptInboundPayload } from './whatsapp/inboundPayloadCrypto.js';
import { markWhatsAppInboundIdentityVerified } from './core/projects/verifiedWhatsAppRecipient.js';
import { WhatsAppUIBuilder } from './whatsapp/uiBuilder.js';
import { WhatsAppSessionEngine, INTERRUPTIBLE_SESSION_JOURNEY_FIELDS, isPendingBusinessOperationClarificationFresh } from './whatsapp/sessionEngine.js';
import { appendParkedSessionJourney } from './whatsapp/journeyCheckpoint.js';
import { RestaurantMenuService } from './commerce/restaurantMenus.js';
import { FoodRefundService } from './core/payments/foodRefunds.js';
import { fetchFoodSettlementEvidence } from './core/payments/foodSettlementReconciliation.js';
import { settleVerifiedFoodOrder } from './core/payments/foodPaymentSettlement.js';
import { getFoodPaymentSettlementEvidence, isValidFoodSplitPayment, isValidPaystackSuccessEvent } from './core/payments/foodSplitEvidence.js';
export { getFoodPaymentSettlementEvidence, isValidFoodSplitPayment, isValidPaystackSuccessEvent } from './core/payments/foodSplitEvidence.js';
import { SentinelSelfHealingMonitor } from './sentinel/sentinel.js';
import { ExternalAgentInteropAdapter } from './network/interop.js';
import { AgentMatchingEngine } from './network/matching.js';
import { NetworkDiscovery } from './network/discovery.js';
import { MCPServerAdapter } from './network/mcpServer.js';
import { P2PCommerceEngine } from './trust/p2pFeatures.js';
import { createMarketplaceTransactionStore } from './commerce/marketplaceTransactionStore.js';
import { createMarketplaceStore } from './commerce/marketplaceStore.js';
import { createMarketplaceFulfillmentService } from './commerce/marketplaceFulfillmentService.js';
import { createTradeSafeClient } from './commerce/tradesafeMarketplaceAdapter.js';
import { renderTradeSafeOnboardingPage } from './commerce/tradesafeOnboardingPage.js';
import { verifyTradeSafeCallbackSecret } from './commerce/tradesafeMarketplaceAdapter.js';
import { A2ACommerceEngine } from './trust/a2aCommerce.js';
import { transcribeVoiceNote } from './voice.js';
import { startKrosAiOutboundCall } from './voiceCalling/krosai.js';
import { promoteDpsaVacancyDrafts } from './employment/dpsaVacancyParser.js';
import { SouthAfricanVacancyFeed, OfficialDpsaDocumentFeed, extractOfficialDpsaDocuments, AdzunaSouthAfricaFeed, LeverPublicVacancyFeed, GreenhousePublicVacancyFeed, selectAdzunaSearchTerms, assertEmploymentFeedResult } from './employment/vacancyFeeds.js';
import { EmploymentJourneyEngine } from './employment/journeyEngine.js';
import { JobSeekerOnboardingEngine, getJobSeekerCurrentQuestion, getJobSeekerAnswerContract, getWorkHistoryInterviewQuestion, getWorkHistoryQuestions, getActiveEmploymentQuestion, EDUCATION_UPDATE_QUESTION, shouldAskForExistingCv, getReturningCandidateStep } from './employment/jobOnboarding.js';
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
import { isCoreAuthorizedCvDocumentIntake } from './core/compatibility/documentIntakeGate.js';
import { classifyActiveJourneyMessage, getPendingApplicationPackQuestionContext, shouldUseJobSearchFailureFallback } from './employment/activeJourneyIntent.js';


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

export function buildGoogleConnectionResultMessage(linked = {}) {
  const requestedCapabilities = Array.isArray(linked.requestedCapabilities)
    ? linked.requestedCapabilities : linked.requestedCapabilities ? [linked.requestedCapabilities] : [];
  const grantedCapabilities = new Set(Array.isArray(linked.grantedCapabilities) ? linked.grantedCapabilities : []);
  const serviceLabels = {
    gmail: 'Gmail',
    calendar: 'Google Calendar',
    drive: 'Google Drive and Docs'
  };
  const grantedLabels = requestedCapabilities
    .filter(capability => grantedCapabilities.has(capability))
    .map(capability => serviceLabels[capability] || 'Google service');
  const missingLabels = requestedCapabilities
    .filter(capability => !grantedCapabilities.has(capability))
    .map(capability => serviceLabels[capability] || 'Google service');
  const requestedLabels = requestedCapabilities
    .map(capability => serviceLabels[capability] || 'Google service');
  if (requestedCapabilities.length > 0 && missingLabels.length === 0) {
    return `✅ ${requestedLabels.join(', ')} connected for *${linked.email}*. Only these services were requested. I will still show you each action and ask your approval before sending, editing or sharing anything.`;
  }
  if (requestedCapabilities.length > 0) {
    return `Your Google account identity was linked. Google granted: ${grantedLabels.join(', ') || 'none of the requested services'}. Not granted: ${missingLabels.join(', ')}. Services without permission are not ready to use. You can ask mrAI to connect the missing services later.`;
  }
  return `Your Google account identity was linked for *${linked.email}*. No Google service permissions were requested.`;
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
        replayableText: payload.replayableText === true
      }
    : null;
  // Recovery is optional. If the encryption secret is unavailable, retain no
  // message text, phone number, button payload or location in D1.
  const safePayload = await encryptInboundPayload(normalizedPayload, encryptionSecret);
  const actorId = typeof normalizedPayload?.sender === 'string' && normalizedPayload.sender
    ? normalizedPayload.sender : null;
  const inserted = await db.prepare(`INSERT OR IGNORE INTO whatsapp_inbound_events
    (provider, message_id, received_at, status, processing_token, updated_at, payload_json, actor_id)
    VALUES (?, ?, ?, 'PROCESSING', ?, ?, ?, ?)`)
    .bind(source, id, now, token, now, safePayload, actorId).run();
  if (Number(inserted?.meta?.changes || 0) === 1) return { claimed: true, deduplicated: true, duplicate: false, token };
  const reclaimed = await db.prepare(`UPDATE whatsapp_inbound_events
    SET status='PROCESSING', processing_token=?, updated_at=?, last_error=NULL,
        processing_phase='SAFE_PREPARATION'
    WHERE provider=? AND message_id=? AND status='RETRYABLE'`)
    .bind(token, now, source, id).run();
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
  if (!db?.prepare || !token) return { ok: false, code: 'INBOUND_EVENT_COMPLETION_IDENTITY_REQUIRED' };
  // Completion and the absence of unresolved outbound actions are checked in
  // one SQLite statement. Action claims independently require this event to
  // remain PROCESSING, so whichever write wins closes the other race.
  const updated = await db.prepare(`UPDATE whatsapp_inbound_events SET status='COMPLETED',
    processing_token=NULL, completed_at=?, updated_at=?
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?
      AND NOT EXISTS (
        SELECT 1 FROM whatsapp_inbound_actions
        WHERE provider=? AND message_id=? AND status IN ('PROCESSING','UNCERTAIN')
      )`)
    .bind(Date.now(), Date.now(), provider, messageId, token, provider, messageId).run();
  if (Number(updated?.meta?.changes || 0) === 1) return { ok: true };
  const row = await db.prepare(`SELECT status, processing_token FROM whatsapp_inbound_events
    WHERE provider=? AND message_id=? LIMIT 1`).bind(provider, messageId).first();
  if (row?.status === 'COMPLETED' && row.processing_token == null) {
    return { ok: true, alreadyCompleted: true };
  }
  const actions = await db.prepare(`SELECT COUNT(*) AS total FROM whatsapp_inbound_actions
    WHERE provider=? AND message_id=? AND status IN ('PROCESSING','UNCERTAIN')`)
    .bind(provider, messageId).first();
  if (Number(actions?.total || 0) > 0) {
    return { ok: false, code: 'INBOUND_ACTION_RECONCILIATION_REQUIRED' };
  }
  return { ok: false, code: 'INBOUND_EVENT_COMPLETION_NOT_RECORDED' };
}

export async function markWhatsAppInboundEventPhase(db, provider, messageId, token, phase) {
  if (!token || !['SAFE_PREPARATION', 'SESSION_MUTATION', 'SIDE_EFFECT'].includes(phase)) return;
  const updated = await db.prepare(`UPDATE whatsapp_inbound_events
    SET processing_phase=CASE WHEN processing_phase='SIDE_EFFECT' THEN 'SIDE_EFFECT' ELSE ? END,
        updated_at=?
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
    .bind(phase, Date.now(), provider, messageId, token).run();
  if (Number(updated?.meta?.changes || 0) !== 1) {
    throw new Error('WHATSAPP_INBOUND_PHASE_NOT_RECORDED');
  }
}

export async function failWhatsAppInboundEvent(db, provider, messageId, token, retryable, error) {
  if (!token) return;
  await db.prepare(`UPDATE whatsapp_inbound_events SET status=?,
    processing_token=NULL, updated_at=?, last_error=?
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
    .bind(retryable ? 'RETRYABLE' : 'UNCERTAIN', Date.now(),
      String(error || 'PROCESSING_FAILED').slice(0, 180), provider, messageId, token).run();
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

// Meta delivers media as typed messages, not the Green-API normalized shape.
// Until a Core-owned modality adapter can safely fetch and process the media,
// surface the type to Core and fail closed rather than silently dropping it.
export function getMetaUnsupportedMediaType(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) return null;
  const type = typeof message.type === 'string' ? message.type.trim().toLowerCase() : '';
  if (!type || ['text', 'interactive', 'location', 'button'].includes(type)) return null;
  return /^[a-z0-9_-]{1,40}$/.test(type) ? type : 'unknown';
}

export function isRetryableCourierBookingFailure(booking) {
  // Only an explicit provider response that guarantees no booking was created
  // may be retried. Timeouts, 5xx, malformed acknowledgements and persistence
  // failures are ambiguous and require reconciliation instead.
  return booking?.success !== true && booking?.errorCode === 'COURIER_BOOKING_SAFE_TO_RETRY';
}

export function getFoodOrderItems(order) {
  try {
    const parsed = JSON.parse(String(order?.items_json || '[]'));
    if (Array.isArray(parsed) && parsed.length > 0 && parsed.length <= 20 && parsed.every(item =>
      typeof item?.name === 'string' && item.name.trim() &&
      Number.isSafeInteger(item.priceCents) && item.priceCents > 0 && item.quantity === 1)) {
      return parsed.map(item => ({ name: item.name, quantity: 1, category: 'Food' }));
    }
  } catch {}
  if (typeof order?.item_name === 'string' && order.item_name.trim()) {
    return [{ name: order.item_name, quantity: 1, category: 'Food' }];
  }
  return [];
}

export function isSameVerifiedRestaurantPayment(order, amountCents, eventId, transactionId = null) {
  return !!order &&
    Number(order.customer_total_cents) === Number(amountCents) &&
    order.payment_status === 'PAID' &&
    order.payment_split_state === 'VERIFIED' &&
    ((transactionId && String(order.paystack_transaction_id || '') === String(transactionId)) ||
      String(order.payment_event_id || '') === String(eventId));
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
  let url;
  try { url = new URL(media.url); } catch { return { ok: false, reason: 'The media link is invalid.' }; }
  const host = url.hostname.toLowerCase();
  const trustedHost = host === 'greenapi.com' || host.endsWith('.greenapi.com') ||
    host === 'green-api.com' || host.endsWith('.green-api.com') ||
    host === 'greenapi.net' || host.endsWith('.greenapi.net') ||
    false;
  if (url.protocol !== 'https:' || !trustedHost) return { ok: false, reason: 'The media host is not trusted.' };
  try {
    const response = await fetchImpl(url.toString(), { redirect: 'error' });
    if (!response.ok) return { ok: false, reason: 'The menu photo could not be downloaded.' };
    const declaredSize = Number(response.headers.get('content-length') || 0);
    if (declaredSize > 5 * 1024 * 1024) return { ok: false, reason: 'Please send a menu photo smaller than 5 MB.' };
    const bytes = await readResponseBytesLimited(response, 5 * 1024 * 1024);
    if (!bytes?.length) return { ok: false, reason: 'Please send a menu photo smaller than 5 MB.' };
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

async function fulfillVerifiedFoodOrder({ env, restaurantOrders, order, paymentReference }) {
  let booking = null;
  // Payment is recorded before courier dispatch. A durable one-time claim
  // prevents concurrent webhooks or recovery workers from booking twice.
  // Ambiguous provider outcomes remain quarantined.
  if ((order.status === 'PAID' && order.payment_status === 'PAID') &&
      await restaurantOrders.claimCourierBooking(order.order_id)) {
    const courier = new TransportAggregator({ env });
    booking = Number(order.quote_expires_at) > Date.now()
      ? await courier.bookLiveDelivery({
        orderId: order.order_id,
        providerId: order.courier_provider,
        providerQuoteId: order.courier_quote_id,
        pickupLocation: order.pickup_address,
        dropoffLocation: order.delivery_address,
        items: getFoodOrderItems(order)
      })
      : { success: false, errorCode: 'COURIER_QUOTE_EXPIRED' };
    if (!booking?.success) {
      if (booking?.errorCode === 'COURIER_QUOTE_EXPIRED' || booking?.errorCode === 'COURIER_BOOKING_REJECTED') {
        await restaurantOrders.markCourierBookingRejected(order.order_id, booking.errorCode);
      } else {
        await restaurantOrders.markCourierBookingUncertain(order.order_id, booking?.errorCode || 'PROVIDER_OUTCOME_UNKNOWN');
      }
    }
    if (booking?.success) {
      const recorded = await restaurantOrders.recordCourierBooking({
        orderId: order.order_id, bookingId: booking.bookingId,
        trackingUrl: booking.trackingUrl, etaMinutes: booking.etaMinutes
      });
      if (!recorded.updated) {
        const latestOrder = await restaurantOrders.getOrderByPaymentReference(paymentReference);
        if (latestOrder?.courier_booking_id !== booking.bookingId) {
          booking = { success: false, errorCode: 'COURIER_BOOKING_PERSISTENCE_FAILED' };
        }
      }
    }
  }
  return { booking };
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

    // TradeSafe is the only marketplace escrow authority. This endpoint mirrors
    // signed-by-secret provider state into the marketplace transaction record;
    // it never receives, stores or moves customer funds.
    const tradeSafeCallbackPath = path.match(/^\/api\/v1\/marketplace\/tradesafe\/callback(?:\/([^/]+))?$/);
    if (tradeSafeCallbackPath && method === 'POST') {
      const suppliedSecret = request.headers.get('x-tradesafe-webhook-secret') || tradeSafeCallbackPath[1] || '';
      if (!verifyTradeSafeCallbackSecret(env?.TRADESAFE_WEBHOOK_SECRET, suppliedSecret)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare || typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string') {
        return new Response(JSON.stringify({ error: 'Marketplace transaction storage unavailable' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const body = await readJsonBodyLimited(request, 128 * 1024);
      const payload = body.ok && body.value && typeof body.value === 'object'
        ? (body.value.data && typeof body.value.data === 'object' ? body.value.data : body.value)
        : null;
      if (!payload || typeof payload.id !== 'string' || typeof payload.state !== 'string') {
        return new Response(JSON.stringify({ error: 'Invalid TradeSafe callback' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const store = createMarketplaceTransactionStore(env.DB, {
        encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY
      });
      let providerTransaction;
      try {
        providerTransaction = await createTradeSafeClient(env).getTransaction(payload.id);
      } catch {
        return new Response(JSON.stringify({ error:'TradeSafe state could not be reconciled yet.' }), {
          status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'30'}
        });
      }
      if (typeof providerTransaction?.state !== 'string' || !providerTransaction.state) {
        return new Response(JSON.stringify({ error:'TradeSafe authoritative transaction state is missing.' }), {
          status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'30'}
        });
      }
      const result = await store.recordTradeSafeCallback({
        providerTransactionId: payload.id,
        reference: payload.reference,
        state: providerTransaction.state,
        updatedAt: payload.updated_at,
        allocations: Array.isArray(providerTransaction.allocations) ? providerTransaction.allocations : []
      });
      if (!result.ok) {
        return new Response(JSON.stringify({ error:'TradeSafe callback is not reconciled yet.',code:result.code }), {
          status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'30'}
        });
      }
      // Once TradeSafe confirms cleared funds, book the already-approved insured
      // courier quote automatically. The courier adapter uses the transaction ID
      // as its idempotency key, and the persisted booking is reused on retries.
      if (result.transactionId) {
        const current = await store.getTransactionForSystem({transactionId:result.transactionId});
        if (current.ok && ['FUNDS_RECEIVED','COURIER_BOOKING'].includes(current.transaction.status)) {
          const fulfillment = createMarketplaceFulfillmentService({
            transport:new TransportAggregator({env}),
            marketplaceStore:createMarketplaceStore(env.DB,{encryptionSecret:env.EXECUTION_DATA_ENCRYPTION_KEY}),
            transactionStore:store,
            tradeSafe:createTradeSafeClient(env)
          });
          const booking = await fulfillment.bookDelivery({
            transactionId:result.transactionId,systemAuthorized:true
          });
          if (!booking.ok) {
            return new Response(JSON.stringify({error:'Escrow is funded, but courier booking is not yet reconciled.',code:booking.code}),{
              status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store','Retry-After':'60'}
            });
          }
          const bookedDeal=await store.getTransactionForSystem({transactionId:result.transactionId});
          const sellerActorId=bookedDeal.ok ? bookedDeal.transaction.record.sellerActorId : null;
          if (sellerActorId && booking.replay !== true) {
            try {
              const whatsapp=new WhatsAppTransportAdapter(env?.WHATSAPP_PROVIDER_TYPE || 'GREEN_API',env);
              await whatsapp.sendMessage(sellerActorId,{
                text:'*TradeSafe funds cleared — courier booked*\\nDeal: '+result.transactionId+
                  '\\nCourier booking: '+booking.bookingId+
                  (booking.trackingUrl ? '\\nTracking: '+booking.trackingUrl : '')+
                  '\\n\\nPlease have the item securely packaged and ready for the approved courier. Do not arrange personal collection or share contact details with the buyer.'
              });
            } catch {}
          }
        }
      }
      // Notify both parties only for a newly recorded authoritative provider
      // transition. Replayed callbacks must not send duplicate WhatsApp notices.
      if (result.statusChanged === true && result.status && result.transactionId &&
          ['COMPLETED','REFUNDED','CANCELLED','DISPUTED'].includes(result.status)) {
        const finalDeal=await store.getTransactionForSystem({transactionId:result.transactionId});
        if (finalDeal.ok) {
          const notices={
            COMPLETED:{
              buyer:'*Your mrAI Marketplace purchase is complete*\\nDeal: '+result.transactionId+
                '\\nTradeSafe has confirmed release of the escrow funds following acceptance. Thank you for using mrAI Marketplace.',
              seller:'*Your mrAI Marketplace sale is complete*\\nDeal: '+result.transactionId+
                '\\nTradeSafe has confirmed release of the escrow funds. The listing has been marked sold.'
            },
            REFUNDED:{
              buyer:'*TradeSafe has confirmed a refund state*\\nDeal: '+result.transactionId+
                '\\nTradeSafe and your payment provider control the return of any money. Check their payment status for the actual refund timing.',
              seller:'*This mrAI Marketplace deal was refunded*\\nDeal: '+result.transactionId+
                '\\nTradeSafe has confirmed the refund state. The listing reservation has been released; check your seller account for any further instructions.'
            },
            CANCELLED:{
              buyer:'*Your mrAI Marketplace deal was cancelled*\\nDeal: '+result.transactionId+
                '\\nTradeSafe has confirmed cancellation. If you paid, check TradeSafe and your payment provider for the refund status.',
              seller:'*Your mrAI Marketplace deal was cancelled*\\nDeal: '+result.transactionId+
                '\\nTradeSafe has confirmed cancellation. The listing reservation has been released.'
            },
            DISPUTED:{
              buyer:'*Your mrAI Marketplace deal is under dispute*\\nDeal: '+result.transactionId+
                '\\nTradeSafe retains control of the escrow funds. Follow its instructions to continue the dispute.',
              seller:'*A dispute has been recorded for your mrAI Marketplace deal*\\nDeal: '+result.transactionId+
                '\\nTradeSafe retains control of the escrow funds. Follow its instructions to respond.'
            }
          };
          const notice=notices[result.status];
          if (notice) {
            const whatsapp=new WhatsAppTransportAdapter(env?.WHATSAPP_PROVIDER_TYPE || 'GREEN_API',env);
            for (const [actorId,message] of [
              [finalDeal.transaction.record.buyerActorId,notice.buyer],
              [finalDeal.transaction.record.sellerActorId,notice.seller]
            ]) {
              if (!actorId || !message) continue;
              try { await whatsapp.sendMessage(actorId,{text:message}); } catch {}
            }
          }
        }
      }
      return new Response(JSON.stringify({ success:true,recorded:result.recorded === true }), {
        status:200,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
      });
    }

    // One-time, same-origin TradeSafe identity capture. Raw personal/banking
    // data is forwarded to TradeSafe and is never written to mrAI storage.
    const tradeSafeOnboardingMatch = path.match(/^\/marketplace\/tradesafe\/onboard\/([a-f0-9]{64})$/);
    if (tradeSafeOnboardingMatch && method === 'GET') {
      if (!env?.DB?.prepare || typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
          !env?.TRADESAFE_CLIENT_ID || !env?.TRADESAFE_CLIENT_SECRET) {
        return new Response('Secure TradeSafe onboarding is not configured.', {
          status:503,headers:{'Cache-Control':'no-store'}
        });
      }
      const onboardingStore = createMarketplaceTransactionStore(env.DB,{
        encryptionSecret:env.EXECUTION_DATA_ENCRYPTION_KEY
      });
      const onboarding = await onboardingStore.getTradeSafeOnboardingSession({token:tradeSafeOnboardingMatch[1]});
      if (!onboarding.ok) return new Response('This secure link has expired or has already been used.', {
        status:410,headers:{'Cache-Control':'no-store'}
      });
      const nonceBytes = crypto.getRandomValues(new Uint8Array(18));
      const nonce = btoa(String.fromCharCode(...nonceBytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
      const html = renderTradeSafeOnboardingPage({
        token:tradeSafeOnboardingMatch[1],role:onboarding.role,sellerType:onboarding.sellerType,nonce
      });
      return new Response(html,{status:200,headers:{
        'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store, max-age=0',
        'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
        'Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
      }});
    }

    if (path === '/api/v1/marketplace/tradesafe/onboard' && method === 'POST') {
      if (request.headers.get('origin') !== url.origin ||
          !String(request.headers.get('content-type') || '').toLowerCase().startsWith('application/json')) {
        return new Response(JSON.stringify({error:'Same-origin secure submission required.'}),{
          status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
      if (!env?.DB?.prepare || typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
          !env?.TRADESAFE_CLIENT_ID || !env?.TRADESAFE_CLIENT_SECRET) {
        return new Response(JSON.stringify({error:'TradeSafe onboarding is not configured.'}),{
          status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
      const body = await readJsonBodyLimited(request,32*1024);
      const payload = body.ok ? body.value : null;
      if (!payload || payload.consent !== true || typeof payload.token !== 'string' ||
          !/^[a-f0-9]{64}$/.test(payload.token) || !payload.user || typeof payload.user !== 'object') {
        return new Response(JSON.stringify({error:'Please complete all required fields and consent.'}),{
          status:400,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
      const onboardingStore = createMarketplaceTransactionStore(env.DB,{
        encryptionSecret:env.EXECUTION_DATA_ENCRYPTION_KEY
      });
      const sessionInfo = await onboardingStore.getTradeSafeOnboardingSession({token:payload.token});
      if (!sessionInfo.ok) return new Response(JSON.stringify({error:'This secure link has expired or has already been used.'}),{
        status:410,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
      });
      if (sessionInfo.role === 'SELLER' && (!payload.bankAccount ||
          (sessionInfo.sellerType === 'BUSINESS' && (!payload.organization ||
            !payload.organization.registrationNumber || !payload.organization.name)))) {
        return new Response(JSON.stringify({error:'Seller payout and business details are required.'}),{
          status:400,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
      const claimed = await onboardingStore.claimTradeSafeOnboardingSession({token:payload.token});
      if (!claimed.ok) return new Response(JSON.stringify({error:'This secure link has already been used.'}),{
        status:409,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
      });
      try {
        const provider = createTradeSafeClient(env);
        const user = {
          givenName:payload.user.givenName,familyName:payload.user.familyName,
          email:payload.user.email,mobile:payload.user.mobile,
          idNumber:payload.user.idNumber,idType:payload.user.idType,idCountry:payload.user.idCountry
        };
        const organization = sessionInfo.role === 'SELLER' && sessionInfo.sellerType === 'BUSINESS'
          ? { name:payload.organization.name,tradeName:payload.organization.tradeName || undefined,
              type:'PRIVATE',registrationNumber:payload.organization.registrationNumber,
              taxNumber:payload.organization.taxNumber || undefined }
          : undefined;
        const bankAccount = sessionInfo.role === 'SELLER'
          ? { bank:payload.bankAccount.bank,accountNumber:payload.bankAccount.accountNumber,
              accountType:payload.bankAccount.accountType }
          : undefined;
        const providerToken = sessionInfo.role === 'SELLER'
          ? await provider.createSellerToken(user,{organization,bankAccount})
          : await provider.createBuyerToken(user);
        const saved = await onboardingStore.completeTradeSafeOnboardingSession({
          tokenHash:claimed.tokenHash,actorHashValue:claimed.actorHash,role:claimed.role,providerTokenId:providerToken.id
        });
        if (!saved.ok) {
          return new Response(JSON.stringify({error:'TradeSafe created the token, but mrAI could not save its reference. Please contact support before retrying.'}),{
            status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
          });
        }
        return new Response(JSON.stringify({success:true}),{
          status:200,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      } catch {
        await onboardingStore.failTradeSafeOnboardingSession({tokenHash:claimed.tokenHash});
        return new Response(JSON.stringify({error:'TradeSafe could not complete setup. Return to WhatsApp and request a new secure link.'}),{
          status:422,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
    }

    // Authenticated courier lifecycle callback. The courier provider reports
    // pickup, transit and delivery; TradeSafe remains the authority for escrow state.
    if (path === '/api/v1/marketplace/courier/callback' && method === 'POST') {
      const supplied = request.headers.get('x-marketplace-courier-secret') || '';
      if (!await constantTimeSecretMatch(env?.MARKETPLACE_COURIER_WEBHOOK_SECRET, supplied)) {
        return new Response(JSON.stringify({ error:'Unauthorized' }), {
          status:401,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
      if (!env?.DB?.prepare || typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
          env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32) {
        return new Response(JSON.stringify({ error:'Marketplace storage unavailable' }), {
          status:503,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
      const body = await readJsonBodyLimited(request,128*1024);
      const payload = body.ok ? body.value : null;
      if (!payload || typeof payload.transactionId !== 'string' ||
          typeof payload.providerEventId !== 'string' || typeof payload.eventType !== 'string') {
        return new Response(JSON.stringify({ error:'Invalid courier callback' }), {
          status:400,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
        });
      }
      const transactionStore = createMarketplaceTransactionStore(env.DB,{
        encryptionSecret:env.EXECUTION_DATA_ENCRYPTION_KEY
      });
      const transport = new TransportAggregator({ env });
      const tradeSafe = createTradeSafeClient(env);
      const marketplaceStore = createMarketplaceStore(env.DB,{
        encryptionSecret:env.EXECUTION_DATA_ENCRYPTION_KEY
      });
      const fulfillment = createMarketplaceFulfillmentService({
        transport,marketplaceStore,transactionStore,tradeSafe
      });
      const result = await fulfillment.recordTracking({
        transactionId:payload.transactionId,
        providerEventId:payload.providerEventId,
        eventType:payload.eventType,
        details:payload.details && typeof payload.details === 'object' ? payload.details : {}
      });
      if (result.ok && result.replay !== true) {
        const eventType=String(payload.eventType).toUpperCase();
        const deal=await transactionStore.getTransactionForSystem({transactionId:payload.transactionId});
        if (deal.ok) {
          const buyerActorId=deal.transaction.record.buyerActorId;
          const sellerActorId=deal.transaction.record.sellerActorId;
          const messages={
            PICKED_UP:{
              buyer:'*Your mrAI Marketplace item has been collected by the courier*\\nDeal: '+payload.transactionId+'\\nYour parcel is on its way.',
              seller:'*The courier has collected your mrAI Marketplace parcel*\\nDeal: '+payload.transactionId+'\\nThe parcel is now in the courier network.'
            },
            IN_TRANSIT:{
              buyer:'*Your mrAI Marketplace parcel is in transit*\\nDeal: '+payload.transactionId+'\\nWe will notify you when delivery is confirmed.',
              seller:'*Your mrAI Marketplace parcel is in transit*\\nDeal: '+payload.transactionId
            },
            DELIVERED:{
              buyer:'*Your mrAI Marketplace delivery has arrived*\\nDeal: '+payload.transactionId+
                '\\n\\nPlease inspect the item against the listing and seller evidence. Reply *ACCEPT '+payload.transactionId+'* if it is correct, or *DISPUTE '+payload.transactionId+'* if there is a problem. You can also reply *CHAT '+payload.transactionId+'* to message the seller privately. TradeSafe continues to hold the sale funds until acceptance or its dispute process.',
              seller:'*The courier has marked your mrAI Marketplace parcel delivered*\\nDeal: '+payload.transactionId+'\\nThe buyer has been asked to inspect the item. TradeSafe still controls release of the sale funds.'
            },
            DELIVERY_FAILED:{
              buyer:'*Delivery needs attention*\\nDeal: '+payload.transactionId+'\\nThe courier could not complete delivery. mrAI is checking the next step; TradeSafe continues to control the funds.',
              seller:'*Courier delivery was unsuccessful*\\nDeal: '+payload.transactionId+'\\nPlease keep the item and deal records available while the delivery issue is resolved.'
            },
            LOST:{
              buyer:'*Courier reported a lost parcel*\\nDeal: '+payload.transactionId+'\\nmrAI has raised this with TradeSafe. Do not make any further payment.',
              seller:'*Courier reported a lost parcel*\\nDeal: '+payload.transactionId+'\\nThe issue has been referred to TradeSafe for dispute handling.'
            },
            DAMAGED:{
              buyer:'*Courier reported parcel damage*\\nDeal: '+payload.transactionId+'\\nmrAI has raised this with TradeSafe. Follow its dispute instructions.',
              seller:'*Courier reported parcel damage*\\nDeal: '+payload.transactionId+'\\nThe issue has been referred to TradeSafe for dispute handling.'
            }
          };
          const notice=messages[eventType];
          if (notice) {
            const whatsapp=new WhatsAppTransportAdapter(env?.WHATSAPP_PROVIDER_TYPE || 'GREEN_API',env);
            for (const [actorId,message] of [[buyerActorId,notice.buyer],[sellerActorId,notice.seller]]) {
              if (!actorId || !message) continue;
              try { await whatsapp.sendMessage(actorId,{text:message}); } catch {}
            }
          }
        }
      }
      return new Response(JSON.stringify({ success:result.ok === true, code:result.code || null }), {
        status:result.ok ? 200 : 503,
        headers:{'Content-Type':'application/json','Cache-Control':'no-store'}
      });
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
        const staleBefore = new Date(Date.now() - 5 * 60 * 1000).toISOString();
        const [universal, legacy] = await Promise.all([
          env.DB.prepare("SELECT id AS execution_id, user_id AS actor_id, provider, domain AS destination, action, state AS status, error_code, created_at, updated_at FROM mrai_executions WHERE state='UNKNOWN' ORDER BY updated_at ASC LIMIT 100").all(),
          env.DB.prepare("SELECT execution_id, actor_id, destination, action, status, provider_reference, created_at, updated_at FROM agent_executions WHERE status='EXECUTION_UNCERTAIN' OR (status='EXECUTING' AND updated_at<=?) ORDER BY updated_at ASC LIMIT 100").bind(staleBefore).all()
        ]);
        return new Response(JSON.stringify({ universal: universal.results || [], legacy: legacy.results || [], note: 'Encrypted payloads are never exposed. No item in this queue is automatically replayed.' }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      const parsed = await readJsonBodyLimited(request, 8 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), { status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      const body = parsed.value || {};
      const system = String(body.system || '').trim().toUpperCase();
      const executionId = String(body.executionId || '').trim();
      const resolution = String(body.resolution || '').trim().toUpperCase();
      const reviewer = String(body.reviewer || '').trim();
      const evidenceReference = String(body.evidenceReference || '').trim();
      if (!['UNIVERSAL','LEGACY'].includes(system) || !/^[A-Za-z0-9._:-]{8,160}$/.test(executionId) ||
          !['COMPLETED','REJECTED'].includes(resolution) || !reviewer || reviewer.length > 120 ||
          !evidenceReference || evidenceReference.length > 500 || /[\r\n<>]/.test(evidenceReference)) {
        return new Response(JSON.stringify({ error: 'Valid system, executionId, resolution, reviewer and evidenceReference are required.' }), { status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      let previousState = 'UNKNOWN';
      let update;
      const now = new Date().toISOString();
      if (system === 'LEGACY') {
        const legacy = await env.DB.prepare("SELECT status, updated_at FROM agent_executions WHERE execution_id=?").bind(executionId).first();
        const staleCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
        if (!legacy || (legacy.status !== 'EXECUTION_UNCERTAIN' && !(legacy.status === 'EXECUTING' && String(legacy.updated_at || '') <= staleCutoff))) {
          return new Response(JSON.stringify({ error: 'Execution is no longer eligible for reconciliation. Refresh the review queue.' }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        }
        previousState = legacy.status;
        update = env.DB.prepare("UPDATE agent_executions SET status=?, provider_reference=COALESCE(provider_reference, ?), proof_status='OPERATOR_RECONCILED', completed_at=?, updated_at=? WHERE execution_id=? AND status=? AND updated_at=?").bind(resolution === 'COMPLETED' ? 'COMPLETED' : 'FAILED', evidenceReference, now, now, executionId, legacy.status, legacy.updated_at);
      } else {
        update = env.DB.prepare("UPDATE mrai_executions SET state=?, error_code=NULL, verified_at=?, updated_at=? WHERE id=? AND state='UNKNOWN'").bind(resolution === 'COMPLETED' ? 'SUCCEEDED' : 'FAILED', now, now, executionId);
      }
      const targetState = system === 'UNIVERSAL' ? (resolution === 'COMPLETED' ? 'SUCCEEDED' : 'FAILED') : (resolution === 'COMPLETED' ? 'COMPLETED' : 'FAILED');
      const reconciliationId = crypto.randomUUID();
      const audit = env.DB.prepare("INSERT INTO execution_operations_reconciliation_audit (reconciliation_id, system, execution_id, previous_state, resolved_state, reviewer, evidence_reference, created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM mrai_executions WHERE ?='UNIVERSAL' AND id=? AND state=? AND updated_at=?) OR EXISTS (SELECT 1 FROM agent_executions WHERE ?='LEGACY' AND execution_id=? AND status=? AND updated_at=?)").bind(reconciliationId, system, executionId, previousState, targetState, reviewer, evidenceReference, now, system, executionId, targetState, now, system, executionId, targetState, now);
      const results = await env.DB.batch([update, audit]);
      if (Number(results?.[0]?.meta?.changes || 0) !== 1) {
        return new Response(JSON.stringify({ error: 'Execution was already changed or does not exist. Refresh the review queue.' }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      return new Response(JSON.stringify({ status: 'resolved', system, executionId, resolution: targetState, reconciliationId, reviewer, evidenceRecorded: true, warning: 'This records an operator decision only. It never replays or resubmits the external action.' }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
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
            text: buildGoogleConnectionResultMessage(linked)
          });
        }
        return new Response('Google account linking was processed. You can return to WhatsApp.', {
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

    if (path === '/api/v25/admin/pricing/config' && ['GET','PUT'].includes(method)) {
      if (!await constantTimeSecretMatch(env?.SENTINEL_ADMIN_TOKEN, (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''))) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare) return new Response(JSON.stringify({ error: 'PRICING_DATABASE_UNAVAILABLE' }), {
        status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      if (method === 'GET') {
        try {
          const config = await getPricingConfig(env.DB);
          return new Response(JSON.stringify({ config }), {
            headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        } catch {
          return new Response(JSON.stringify({ error: 'PRICING_CONFIG_NOT_INITIALIZED' }), {
            status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
          });
        }
      }
      const parsed = await readJsonBodyLimited(request, 8 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), {
        status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const result = await updatePricingConfig(env.DB, {
        updates: parsed.value?.updates,
        actorId: parsed.value?.actorId,
        reason: parsed.value?.reason
      });
      if (!result.ok) return new Response(JSON.stringify({ error: result.code, key: result.key || undefined }), {
        status: result.code === 'PRICING_DATABASE_UNAVAILABLE' ? 503 : 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      let config;
      try { config = await getPricingConfig(env.DB); }
      catch {
        return new Response(JSON.stringify({ error: 'PRICING_CONFIG_NOT_INITIALIZED' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      return new Response(JSON.stringify({ saved: true, auditId: result.auditId, config }), {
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

    // Route: Model Context Protocol (MCP) JSON-RPC 2.0 Endpoint
    if ((path === '/api/v25/mcp/rpc' || path === '/api/v25/mcp/tools') && method === 'POST') {
      const suppliedToken = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!await constantTimeSecretMatch(env?.MCP_API_TOKEN, suppliedToken)) return new Response('Unauthorized', { status: 401 });
      const rate = await consumeApiRateLimit(env?.DB, request, 'mcp-rpc', {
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
        const p2p = new P2PCommerceEngine(env?.DB);
        const a2a = new A2ACommerceEngine();
        const mcpServer = new MCPServerAdapter(matching, p2p, a2a);

        const rpcResponse = await mcpServer.handleJSONRPCRequest(body);
        return new Response(JSON.stringify(rpcResponse), {
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'Internal server error' } }), { status: 500 });
      }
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
          status: response?.status === 'INVALID_REQUEST' ? 400 : 200,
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
        const engine = new AgentExecutionEngine(env?.DB);
        const result = await engine.confirmProviderEvidence(body, env.PROVIDER_CALLBACK_SECRET);
        const status = result.success ? 200 : result.status === 'INVALID_CALLBACK_SIGNATURE' ? 401 : 409;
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
        // Green-API status callbacks are authenticated separately from inbound
        // chat messages and update only reminder rows carrying our provider ID.
        if (providerType === 'GREEN_API' && body?.typeWebhook === 'outgoingMessageStatus') {
          if (typeof env?.GREEN_API_WEBHOOK_TOKEN !== 'string' ||
              env.GREEN_API_WEBHOOK_TOKEN.length < 24 || body.sendByApi !== true ||
              !env?.DB?.prepare) {
            return new Response(JSON.stringify({ success: true, ignored: true }), {
              headers: { 'Content-Type': 'application/json' }
            });
          }
          const providerTimestamp = Number(body.timestamp) * 1000;
          const statusStore = createD1ProjectReminderStore(env.DB);
          const failureCodes = {
            failed: 'PROVIDER_SEND_FAILED',
            noAccount: 'WHATSAPP_ACCOUNT_NOT_FOUND',
            notInGroup: 'RECIPIENT_NOT_IN_CHAT',
            suspended: 'PROVIDER_SUSPENDED',
            yellowCard: 'PROVIDER_SUSPENDED',
            noActiveSession: 'SESSION_WINDOW_CLOSED'
          };
          const receipt = await statusStore.recordGreenApiDeliveryReceipt({
            providerMessageId: body.idMessage,
            status: body.status,
            providerTimestamp,
            receivedAt: Date.now(),
            failureCode: failureCodes[body.status] || null
          });
          if (receipt?.ok !== true) {
            return new Response(JSON.stringify({ success: false, retry: true, error: receipt?.code || 'REMINDER_RECEIPT_FAILED' }), {
              status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' }
            });
          }
          return new Response(JSON.stringify({
            success: true, handled: 'project-reminder-delivery-receipt',
            matched: receipt.matched === true, duplicate: receipt.duplicate === true,
            status: receipt.status || null
          }), { headers: { 'Content-Type': 'application/json' } });
        }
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
              const completion = await completeWhatsAppInboundEvent(
                env?.DB, inboundProvider, inboundMessageIdForOutcome, inboundEventClaim.token
              );
              if (!completion?.ok) {
                console.error('[whatsapp-inbound] refusing successful acknowledgement without durable completion:', completion?.code || 'UNKNOWN');
                return new Response(JSON.stringify({
                  success: false,
                  retry: true,
                  error: completion?.code || 'INBOUND_EVENT_COMPLETION_NOT_RECORDED'
                }), {
                  status: 503,
                  headers: { 'Content-Type': 'application/json', 'Retry-After': '60' }
                });
              }
            }
            return new Response(...args);
          };

          const trackInboundTransport = (adapter) => {
            if (!inboundEventClaim?.token || !inboundMessageId) return adapter;
            const tracked = createInboundActionTrackedTransport(adapter, env?.DB, providerType, inboundMessageId, inboundEventClaim.token);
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
          let unsupportedMedia;
          let inboundMessageId = null;
          if (greenMessage) {
            ({ sender, messageText, buttonPayload, locationObj, unsupportedMedia } = greenMessage);
            inboundMessageId = greenMessage.messageId || null;
          } else {
            inboundMessageId = typeof metaMessage?.id === 'string' ? metaMessage.id : null;
            sender = metaMessage?.from;
            messageText = metaMessage?.text?.body || '';
            buttonPayload = metaMessage?.interactive?.button_reply?.id || metaMessage?.interactive?.list_reply?.id || null;
            locationObj = metaMessage?.location || null;
            unsupportedMedia = getMetaUnsupportedMediaType(metaMessage);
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
              senderLock = { stub: lockStub, token: suppliedLockToken, fence: suppliedFence, lost: false, externallyOwned: true };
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
              senderLock = { stub: lockStub, token: lockToken, fence: lockGrant.fence, lost: false, externallyOwned: false };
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
            replayableText: !buttonPayload && !locationObj && !greenMessage?.media && !greenMessage?.audio && !greenMessage?.unsupportedMedia && (!metaMessage || metaMessage.type === 'text')
          }, request.headers.get('x-mrai-inbound-replay-token'), env?.EXECUTION_DATA_ENCRYPTION_KEY);
          if (!inboundEventClaim.claimed) {
            return getWhatsAppDuplicateInboundResponse(inboundEventClaim);
          }
          // A provider-authenticated inbound message is proof of control of its
          // sender address. Green-API identity proof is recorded only when the
          // dedicated webhook bearer secret is configured and validated above.
          const identityProofVerified = providerType === 'META_WEBHOOK' ||
            (providerType === 'GREEN_API' &&
             typeof env?.GREEN_API_WEBHOOK_TOKEN === 'string' &&
             env.GREEN_API_WEBHOOK_TOKEN.length >= 24);
          if (identityProofVerified) {
            const identityProof = await markWhatsAppInboundIdentityVerified(
              env?.DB, providerType, inboundMessageId, inboundEventClaim.token
            );
            if (!identityProof.ok) {
              console.warn('[whatsapp-identity] inbound proof was not recorded:', identityProof.code);
            }
          }
        }
        // Acknowledge receipt immediately with WhatsApp's native typing indicator.
        // Keep it off the critical path: a slow presence API must never delay the actual reply.
        if (sender && (String(messageText || '').trim() || buttonPayload || locationObj || greenMessage?.media)) {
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
        let voiceTranscriptionFailed = false;
        if (greenMessage && (greenMessage.audio || greenMessage.unsupportedMedia) && sender) {
          const earlyTransport = trackInboundTransport(new WhatsAppTransportAdapter(providerType, env));
          if (greenMessage.audio) {
            const heard = await transcribeVoiceNote(env, greenMessage.audio);
            if (heard.ok) {
              voiceHeard = heard.text;
              // Keep any WhatsApp caption as separate user evidence alongside the transcript.
              messageText = [String(messageText || '').trim(), heard.text].filter(Boolean).join('\n');
            } else {
              console.error(`[voice] transcription failed: ${heard.reason}`);
              try { await logInterpretation(env?.SESSIONS_KV, sender, '[voice note]', { ok: false, reason: `voice: ${heard.reason}` }); } catch (_) {}
              if (!String(messageText || '').trim()) {
                inboundPhase = 'SIDE_EFFECT';
                if (inboundEventClaim?.token && inboundMessageId) await markWhatsAppInboundEventPhase(env?.DB, providerType, inboundMessageId, inboundEventClaim.token, 'SIDE_EFFECT');
                await earlyTransport.sendMessage(sender, { text: `🎙️ I couldn't make out that voice note. Please send it again a bit closer to the phone, or type what you need.` });
                return await inboundResponse(JSON.stringify({ success: true, handled: 'voice-failed' }), { headers: { 'Content-Type': 'application/json' } });
              }
              // If a caption exists, let Core interpret the caption while explicitly marking
              // the audio transcript as unavailable. Do not discard the user's typed request.
              voiceTranscriptionFailed = true;
            }
          }
        }

        if (!sender || (!String(messageText).trim() && !buttonPayload && !locationObj && !greenMessage?.media && !greenMessage?.audio && !greenMessage?.unsupportedMedia)) {
          console.log(`[greenapi-webhook] ignored: no replyable message content (sender=${sender || 'none'})`);
          return await inboundResponse(JSON.stringify({ success: true, ignored: true }), {
            headers: { 'Content-Type': 'application/json' }
          });
        }

        const sessionEngine = new WhatsAppSessionEngine(env?.SESSIONS_KV, env?.USERS_KV, env?.CATALOG_CACHE_KV, env?.DB, { ...env, WHATSAPP_PROVIDER_TYPE: providerType });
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

        // Every person gets a Personal Vault before ordinary mrAI services begin.
        // PIN setup is handled before Core or legacy journeys so the PIN is never
        // sent to the intent model or written into session/debug history.
        const vaultNamespace = env?.USER_PASSPORT_DO;
        if (!vaultNamespace) {
          await transportAdapter.sendMessage(sender, { text: 'Your personal vault is not available right now. Nothing has been started. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: false, handled: 'personal-vault-unavailable' }), {
            status: 503, headers: { 'Content-Type': 'application/json' }
          });
        }
        const vaultId = vaultNamespace.idFromName('whatsapp:' + String(sender).replace(/[^0-9]/g, ''));
        const vaultStub = vaultNamespace.get(vaultId);
        let vaultStatusResponse;
        try {
          vaultStatusResponse = await vaultStub.fetch('https://user-passport-do/vault/status', { method: 'GET' });
        } catch {
          vaultStatusResponse = null;
        }
        if (!vaultStatusResponse?.ok) {
          await transportAdapter.sendMessage(sender, { text: 'I cannot safely open your personal vault right now. Nothing has been started or changed. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: false, handled: 'personal-vault-status-unavailable' }), {
            status: 503, headers: { 'Content-Type': 'application/json' }
          });
        }
        let vaultStatus;
        try { vaultStatus = await vaultStatusResponse.json(); } catch { vaultStatus = null; }
        if (vaultStatus?.setupRequired === true) {
          if (typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
              env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32) {
            await transportAdapter.sendMessage(sender, { text: 'Your personal vault is not securely configured yet. I will not store personal information until its protection is ready. Please try again later.' });
            return await inboundResponse(JSON.stringify({ success: false, handled: 'personal-vault-encryption-unavailable' }), {
              status: 503, headers: { 'Content-Type': 'application/json' }
            });
          }
          const typedPin = !greenMessage?.audio && !greenMessage?.unsupportedMedia && !buttonPayload && !locationObj
            ? String(messageText || '').trim() : '';
          const setupRequest = async (payload) => vaultStub.fetch('https://user-passport-do/vault/setup', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
          });
          if (!vaultStatus.setupStep) {
            const started = await setupRequest({ action: 'begin' });
            if (!started.ok) throw new Error('PERSONAL_VAULT_SETUP_COULD_NOT_START');
            await transportAdapter.sendMessage(sender, {
              text: 'Welcome to mrAI. Your private vault can remember useful details you choose to share and confirmed activity from services you use. This helps you avoid repeating yourself and lets mrAI spot relevant opportunities. Your records are private to you.\n\nDo you agree to mrAI saving these memories in your encrypted vault? Reply I AGREE or NOT NOW. If you choose NOT NOW, personal memory will stay off.'
            });
          } else if (vaultStatus.setupStep === 'CONSENT') {
            const choice = typedPin.toUpperCase();
            if (!['I AGREE', 'NOT NOW'].includes(choice)) {
              await transportAdapter.sendMessage(sender, { text: 'Please reply I AGREE to switch on personal memory, or NOT NOW to keep memory off. You can change this later.' });
            } else {
              const action = choice === 'I AGREE' ? 'accept_memory_consent' : 'decline_memory_consent';
              const decision = await setupRequest({ action });
              if (decision.ok) {
                await transportAdapter.sendMessage(sender, {
                  text: choice === 'I AGREE'
                    ? 'Thank you. Now choose a private 6-digit PIN to protect your vault. Do not use your bank card PIN.'
                    : 'No problem. I will keep personal memory off. You can still use mrAI. Choose a private 6-digit PIN to protect your vault settings.'
                });
              } else {
                await transportAdapter.sendMessage(sender, { text: 'I could not save that choice. Please try again.' });
              }
            }
          } else if (vaultStatus.setupStep === 'CREATE_PIN') {
            if (!/^\d{6}$/.test(typedPin)) {
              await transportAdapter.sendMessage(sender, { text: 'Please choose a private 6-digit PIN and send only the six digits. Do not use your bank card PIN.' });
            } else {
              const created = await setupRequest({ action: 'create_pin', pin: typedPin });
              const result = created.ok ? await created.json() : null;
              await transportAdapter.sendMessage(sender, {
                text: result?.success
                  ? 'Thanks. Now send the same 6-digit PIN again to confirm it.'
                  : 'That PIN could not be set. Please choose a six-digit PIN and send only the six digits.'
              });
            }
          } else if (vaultStatus.setupStep === 'CONFIRM_PIN') {
            if (!/^\d{6}$/.test(typedPin)) {
              await transportAdapter.sendMessage(sender, { text: 'Please send the same six digits again to confirm your PIN.' });
            } else {
              const confirmed = await setupRequest({ action: 'confirm_pin', pin: typedPin, ownerId: String(sender).replace(/[^0-9]/g, '') });
              const result = confirmed.ok ? await confirmed.json() : null;
              if (result?.success && result.enabled) {
                await transportAdapter.sendMessage(sender, {
                  text: result.enabled
                    ? '✅ Your private vault is ready. Personal memory is switched on. mrAI can now remember useful details and confirmed activity, and build on them over time. You remain in control.\n\nWhat would you like to do first?'
                    : '✅ Your PIN is set. Personal memory is off, as requested.\n\nWhat would you like to do first?'
                });
              } else if (confirmed.status === 503) {
                await transportAdapter.sendMessage(sender, {
                  text: 'I could not securely switch on your personal memory just now. Nothing has been saved. Please try again shortly.'
                });
              } else {
                await transportAdapter.sendMessage(sender, {
                  text: 'Those PINs did not match. Let’s start again. Choose a new private 6-digit PIN and send only the six digits.'
                });
              }
            }
          } else {
            await vaultStub.fetch('https://user-passport-do/vault/setup', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ action: 'begin' })
            });
            await transportAdapter.sendMessage(sender, { text: 'Let’s finish setting up your personal vault. Choose a private 6-digit PIN and send only the six digits.' });
          }
          return await inboundResponse(JSON.stringify({ success: true, handled: 'personal-vault-pin-setup' }), {
            headers: { 'Content-Type': 'application/json' }
          });
        }
        // A requested vault operation is held in the sender's session until
        // the person supplies their PIN. The PIN is handled here, before AI.
        const vaultSession = await sessionEngine.getSession(sender) || {};
        const pendingVaultAction = vaultSession.pendingVaultMemoryAction;
        const rawVaultPin = !greenMessage?.audio && !greenMessage?.unsupportedMedia && !buttonPayload && !locationObj
          ? String(messageText || '').trim() : '';
        if (pendingVaultAction && pendingVaultAction.stage !== 'CONFIRM' &&
            Number(pendingVaultAction.expiresAt || 0) > Date.now() && /^\d{6}$/.test(rawVaultPin)) {
          const result = await vaultStub.fetch('https://user-passport-do/vault/memory', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: pendingVaultAction.action,
              category: pendingVaultAction.category || undefined,
              memoryId: pendingVaultAction.memoryId || undefined,
              statement: pendingVaultAction.correction || undefined,
              confirm: ['export', 'forget', 'forget_all', 'correct'].includes(pendingVaultAction.action),
              ownerId: String(sender).replace(/[^0-9]/g, ''),
              pin: rawVaultPin,
              limit: 100
            })
          });
          let payload = null;
          try { payload = await result.json(); } catch {}
          if (result.ok && payload?.success) {
            delete vaultSession.pendingVaultMemoryAction;
            await sessionEngine.saveSession(sender, vaultSession);
            if (['list', 'export'].includes(pendingVaultAction.action)) {
              const records = Array.isArray(payload.records) ? payload.records : [];
              if (pendingVaultAction.action === 'list') {
                vaultSession.vaultMemoryReferences = {
                  expiresAt: Date.now() + 24 * 60 * 60 * 1000,
                  ids: Object.fromEntries(records.slice(0, 100).map((record, index) => [String(index + 1), record.memoryId]))
                };
                await sessionEngine.saveSession(sender, vaultSession);
              }
              const lines = records.map((record, index) =>
                `${index + 1}. ${String(record.category || 'memory').replace(/_/g, ' ')}: ${String(record.statement || '').slice(0, 240)} [${record.status === 'SYSTEM_VERIFIED' ? 'provider-confirmed' : 'provided by you'}]`
              );
              const header = pendingVaultAction.action === 'export'
                ? 'Your requested private record export:'
                : 'Your private records:';
              const content = records.length ? header + '\\n' + lines.join('\\n')
                : 'Your private vault is empty.';
              for (let offset = 0; offset < content.length; offset += 2800) {
                await transportAdapter.sendMessage(sender, { text: content.slice(offset, offset + 2800) });
              }
              if (pendingVaultAction.action === 'list' && records.length) {
                await transportAdapter.sendMessage(sender, {
                  text: 'You can refer to a record by its number, for example: “forget record 2”.'
                });
              }
            } else if (pendingVaultAction.action === 'forget') {
              await transportAdapter.sendMessage(sender, { text: 'That record has been deleted from your private vault.' });
            } else if (pendingVaultAction.action === 'correct') {
              await transportAdapter.sendMessage(sender, { text: 'I have updated that saved detail with your correction.' });
            } else if (pendingVaultAction.action === 'forget_all') {
              await transportAdapter.sendMessage(sender, { text: 'Your saved records have been deleted. Personal memory remains on, so new details can be saved. You can pause it whenever you choose.' });
            } else {
              await transportAdapter.sendMessage(sender, {
                text: payload.enabled === false
                  ? 'Done. I will stop saving this area in your private vault. Existing records are not deleted.'
                  : 'Done. I will remember this area again, as long as your overall memory consent remains on.'
              });
            }
          } else {
            const locked = result.status === 429;
            await transportAdapter.sendMessage(sender, {
              text: locked
                ? 'Your vault is temporarily locked after too many incorrect PIN attempts. Please wait before trying again.'
                : result.status === 401
                ? 'That PIN was not correct. Please try again, or wait if your vault becomes temporarily locked.'
                : 'I could not open your private vault. Nothing has been changed. Please try again.'
            });
          }
          return await inboundResponse(JSON.stringify({
            success: result.ok, handled: 'personal-vault-memory-control', status: result.status
          }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (pendingVaultAction && Number(pendingVaultAction.expiresAt || 0) <= Date.now()) {
          delete vaultSession.pendingVaultMemoryAction;
          await sessionEngine.saveSession(sender, vaultSession);
        }
        // Never send a bare six-digit PIN to the intent model.
        if (/^\d{6}$/.test(rawVaultPin)) {
          await transportAdapter.sendMessage(sender, {
            text: 'I have not asked for your PIN. Only send it when mrAI requests it to open your private vault.'
          });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'personal-vault-pin-not-requested' }), {
            headers: { 'Content-Type': 'application/json' }
          });
        }
        let menuImageExtractionFailure = null;
        if (greenMessage?.media && greenMessage.media.kind === 'image') {
          const ownerSession = await sessionEngine.getSession(sender);
          if (ownerSession.restaurantMenuStep === 'ITEMS') {
            const extracted = await extractRestaurantMenuFromImage(env, greenMessage.media);
            if (extracted.ok) {
              // Preserve the user's caption: it may contain a separate request or constraint.
              messageText = [String(messageText || '').trim(), extracted.text].filter(Boolean).join('\n');
            } else {
              menuImageExtractionFailure = extracted.reason || 'I could not read that menu image.';
            }
          }
          // Outside menu setup, the image and its caption still pass through Core.
          // A downstream capability may handle it; this branch must not choose a service.
        }
        // Every natural-language message is interpreted by the same AI front door.
        // No phrase recogniser may select, suppress, or authorise a destination.
        const incomingForIntent = String(messageText || '').trim();
        let frontDoorInterpretation = null;
        let frontDoorAiFailure = null;
        let hasDurableEmploymentCandidate = false;
        const savedEmploymentEngine = env?.USERS_KV
          ? new JobSeekerOnboardingEngine(env.USERS_KV)
          : null;
        const savedEmploymentState = savedEmploymentEngine && sender
          ? await savedEmploymentEngine.getOnboardingState(sender)
          : null;
        // Expose every active WhatsApp journey to the same intent front door.
        // This context is descriptive only; it never authorises a write or approval.
        const savedWhatsAppSession = sender ? await sessionEngine.getSession(sender) : {};
        const savedDocumentProfile = sender
          ? await sessionEngine.onboardingEngine.getUserProfile(sender).catch(() => ({})) || {}
          : {};

        // Employer follow-up questions live in the candidate's durable D1 profile,
        // not necessarily in the short-lived WhatsApp session. Load the exact
        // outstanding question before intent classification so unrelated requests
        // cannot be mistaken for its answer.
        let pendingEmployerQuestionContext = null;
        if (env?.DB?.prepare && sender) {
          try {
            const pendingEngine = new EmploymentJourneyEngine(env.DB);
            const pendingResult = await pendingEngine.getPendingLeverQuestions(sender);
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
        // Expire stale clarification context in memory before Core classifies
        // this message. Do not persist any session mutation before the universal
        // intent gate; a clarification or safe failure must leave stored state intact.
        const expiredBusinessOperationClarification = !!s.pendingBusinessOperationClarification &&
          !isPendingBusinessOperationClarificationFresh(s.pendingBusinessOperationClarification);
        if (expiredBusinessOperationClarification) {
          delete s.pendingBusinessOperationClarification;
        }
        const activeJourneyContexts = [];
        if (Array.isArray(s.pendingSessionJourneySelection?.choices) && s.pendingSessionJourneySelection.choices.length) {
          activeJourneyContexts.push({
            type: 'saved-session-resume-selection',
            journeyLabel: 'saved WhatsApp task selection',
            currentQuestion: 'The user was shown a numbered list of saved tasks and asked which one to restore. Treat the latest message as a selection only if it identifies exactly one listed number. Do not change any saved task until one exact choice is selected.',
            answerContract: {
              type: 'choice',
              values: s.pendingSessionJourneySelection.choices.map(choice => String(choice.value))
            }
          });
        }
        if (s.pendingGoogleCapabilitySelection === true) {
          activeJourneyContexts.push({
            type: 'google-workspace-capability-selection',
            journeyLabel: 'Google Workspace service selection',
            currentQuestion: 'The user was asked which Google services to connect. Interpret their latest natural-language reply as the service selection (Gmail, Drive/Docs, Calendar, or all supported services). Preserve the selection across turns. Do not start OAuth until the user has clearly selected at least one service.',
            answerContract: {
              allowedValues: ['gmail', 'drive', 'docs', 'calendar', 'workspace'],
              allowNaturalLanguage: true,
              allowMultiple: true,
              requireExplicitSelection: true
            }
          });
        }
        const savedPendingDocuments = Array.isArray(savedDocumentProfile.pendingDocuments)
          ? savedDocumentProfile.pendingDocuments : [];
        const pendingDocumentForCore = s.pendingDocumentIntake ||
          [...savedPendingDocuments].reverse().find(doc =>
            doc?.objectKey && !doc.classification && !doc.classificationConfirmed
          );
        if (pendingDocumentForCore) activeJourneyContexts.push({
          type: 'document-intake-classification',
          journeyLabel: 'private document classification',
          currentQuestion: s.pendingCvProfileDraft
            ? 'A private CV document has been saved and extracted details are awaiting the user’s choice to add those details to their career profile or keep only the CV. Do not update the profile until the user confirms.'
            : 'A private document has been saved. Ask the user to classify it as CV, RESUME, QUALIFICATION, CERTIFICATE, REFERENCE or OTHER. Do not share or add it to a profile until confirmed.',
          answerContract: {
            type: 'choice',
            values: s.pendingCvProfileDraft
              ? ['CONFIRM CV DETAILS', 'CONFIRM PROFILE', 'YES, ADD DETAILS', 'CV ONLY', 'KEEP CV ONLY', 'DO NOT ADD DETAILS']
              : ['CV', 'RESUME', 'QUALIFICATION', 'CERTIFICATE', 'REFERENCE', 'OTHER']
          }
        });
        if (s.pendingAccountErasure) activeJourneyContexts.push({
          type: 'account-erasure-confirmation',
          journeyLabel: 'mrAI personal account deletion',
          currentQuestion: 'The user has requested deletion of their mrAI personal account and personal data. Ask whether they confirm deletion or want to cancel. Do not delete unless the exact confirmation is supplied.',
          answerContract: { type: 'choice', values: ['CONFIRM DELETE MY ACCOUNT', 'CANCEL'] }
        });
        if (savedEmploymentState && savedEmploymentState.step !== 'COMPLETED' && !savedEmploymentState.isPaused) {
          activeJourneyContexts.push({
            type: 'employment', step: savedEmploymentState.step,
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
          step: pendingApplicationPackQuestionContext.step
        });
        if (s.cvAwaiting === true) activeJourneyContexts.push({
          type: 'cv-work-history-follow-up',
          journeyLabel: 'CV work-history follow-up',
          currentQuestion: 'Tell me your work history and practical skills in your own words, or say skip.',
          step: 'AWAITING_WORK_HISTORY_AND_SKILLS'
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
        if (pendingEmployerQuestionContext) activeJourneyContexts.push({
          type: 'employer-screening-questions',
          vacancy: pendingEmployerQuestionContext.vacancy,
          currentQuestion: pendingEmployerQuestionContext.currentQuestion,
          step: pendingEmployerQuestionContext.step
        });
        if ((Array.isArray(s.cart) && s.cart.length > 0) || s.deliveryQuote || s.transactionId ||
            /^STATE_(?:CART|AWAITING|CHECKOUT)/i.test(String(s.step || ''))) {
          activeJourneyContexts.push({
            type: 'food-order-checkout',
            currentQuestion: `The food order is currently at checkout step ${String(s.step || 'unknown')}. Determine whether the latest message answers that step or starts a separate request; do not alter the saved basket or payment state for a separate request.`,
            step: s.step || null,
            itemCount: Array.isArray(s.cart) ? s.cart.length : 0,
            transactionPending: !!s.transactionId
          });
        }
        if (s.heavyweightJourney?.destinationId) activeJourneyContexts.push({
          type: 'rulebook-preparation', destination: s.heavyweightJourney.destinationLabel || s.heavyweightJourney.destinationId,
          step: s.heavyweightJourney.stepIndex || 0, knownFields: Object.keys(s.heavyweightJourney.answers || {})
        });
        if (s.flow?.rb) activeJourneyContexts.push({
          type: 'rulebook-flow',
          ruleBook: s.flow.rb,
          step: s.flow.step || 0,
          problem: s.flow.problem || null,
          knownFields: Object.keys(s.flow.answers || {}),
          currentQuestion: 'The user is answering an active ' + String(s.flow.rb) + ' preparation flow at step ' + String(s.flow.step || 0) + '. Determine whether this message answers the current flow question or is a separate new request. Never treat a new request as an answer.',
          answerContract: { type: 'free_text' }
        });
        if (!s.flow && s.parkedFlow?.rb) activeJourneyContexts.push({
          type: 'parked-rulebook-flow',
          ruleBook: s.parkedFlow.rb,
          step: s.parkedFlow.step || 0,
          problem: s.parkedFlow.problem || null,
          currentQuestion: 'The user has a paused ' + String(s.parkedFlow.rb) + ' preparation flow. Resume it only if the user explicitly says continue, resume, carry on, go on or go back. Otherwise leave it paused.',
          answerContract: { type: 'choice', values: ['continue', 'resume', 'carry on', 'go on', 'go back'] }
        });
        if (s.pendingLeverQuestions?.applicationId && !pendingEmployerQuestionContext) {
          const q = s.pendingLeverQuestions.questions?.[s.pendingLeverQuestions.index || 0];
          activeJourneyContexts.push({
            type: 'employer-screening-questions', vacancy: s.pendingLeverQuestions.title || null,
            currentQuestion: q?.label || q?.text || null, step: s.pendingLeverQuestions.index || 0
          });
        }
        if (s.workspaceDraft) activeJourneyContexts.push({ type: 'google-workspace-draft', service: s.workspaceDraft.kind || null, step: s.workspaceDraft.step || null });
        if (s.universalEmailDraft) activeJourneyContexts.push({ type: 'google-email-draft', step: s.universalEmailDraft.step || null });
        if (s.driveManagementDraft) activeJourneyContexts.push({ type: 'google-drive-management', action: s.driveManagementDraft.mode || null, step: s.driveManagementDraft.step || null });
        if (s.driveBrowseDraft) activeJourneyContexts.push({ type: 'google-drive-browse', step: s.driveBrowseDraft.step || null });
        if (s.driveFileResults) activeJourneyContexts.push({ type: 'google-drive-file-selection', count: s.driveFileResults.files?.length || 0 });
        if (s.gmailInboxResults) activeJourneyContexts.push({ type: 'google-gmail-result-selection', count: s.gmailInboxResults.messages?.length || 0 });
        if (s.googleDocDraft) activeJourneyContexts.push({ type: 'google-doc-draft', step: s.googleDocDraft.step || null });
        if (s.pendingUniversalExecution) activeJourneyContexts.push({ type: 'google-workspace-approval', service: s.pendingUniversalExecution.service || null, action: s.pendingUniversalExecution.action || null });
        if (s.pendingAgentExecution) activeJourneyContexts.push({
          type: 'submission-approval',
          destination: s.pendingAgentExecution.destinationId || null,
          status: s.pendingAgentExecution.status || null,
          currentQuestion: 'A previously prepared submission is awaiting the user’s instruction. Interpret submit, cancel, status or a user-reported submission reference only as a response to this exact saved execution; do not submit a different task.',
          answerContract: { type: 'free_text' }
        });
        if (s.employerRegistrationDraft) activeJourneyContexts.push({
          type: 'employer-registration',
          step: s.employerRegistrationDraft.step || null,
          currentQuestion: 'The employer registration draft is waiting for the next field at step ' + String(s.employerRegistrationDraft.step || 'unknown') + '. Treat the message as an answer only if it supplies that field; a separate request must not advance the draft.',
          answerContract: { type: 'free_text' }
        });
        if (s.pendingOrchestration?.tasks?.length) activeJourneyContexts.push({
          type: 'multi-task-orchestration',
          step: s.pendingOrchestration.step || null,
          currentQuestion: 'The user has a saved multi-task plan. Interpret task-list, pause, cancel, completion, next-task and task-number commands only as controls for this exact saved plan. A separate request must not change the plan.',
          answerContract: { type: 'free_text' }
        });
        if (s.pendingDestinationClarification) activeJourneyContexts.push({ type: 'destination-clarification' });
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
        if (s.restaurantMenuStep) activeJourneyContexts.push({
          type: 'restaurant-menu-setup',
          step: s.restaurantMenuStep,
          currentQuestion: 'The restaurant menu setup is waiting at step ' + String(s.restaurantMenuStep) + '. Treat the message as an answer only if it answers that exact setup step; a separate request must not advance the setup.',
          answerContract: s.restaurantMenuStep === 'AUTH'
            ? { type: 'choice', values: ['YES', 'NO'] }
            : { type: 'free_text' }
        });
        if (s.pendingPublicRestaurantBrand) activeJourneyContexts.push({
          type: 'restaurant-area-selection',
          brand: s.pendingPublicRestaurantBrand,
          journeyLabel: 'restaurant branch location',
          currentQuestion: 'The assistant has just asked which suburb and city to use for the pending restaurant request. Treat a plain location as the answer only when the message contains no separate request.',
          answerContract: { type: 'free_text' }
        });
        if (s.foodRecommendationPending || s.foodRecommendationAwaitingFoodType) activeJourneyContexts.push({ type: 'food-recommendation', step: s.foodRecommendationAwaitingFoodType ? 'food-type' : 'budget' });
        const activeJourneyContext = activeJourneyContexts.length === 1
          ? activeJourneyContexts[0]
          : activeJourneyContexts.length > 1
            ? { type: 'multiple-active-journeys', currentQuestion: 'There are multiple unfinished tasks. Do not treat the message as an answer to any one task; identify a new request or ask which task the user wants to continue.' }
            : null;
        // On a fresh job-search request, hydrate any missing WhatsApp onboarding
        // fields from the durable D1 candidate record. KV is the active journey
        // state; D1 is the durable profile source. Existing KV answers win.
        if (savedEmploymentState && env?.DB?.prepare && sender) {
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
              // Hydrate the in-memory context for Core classification only.
              // Persistence is deferred until a Core-authorized downstream action.
              console.log('[employment-profile] restored durable candidate fields in memory for Core classification');
            }
          } catch (error) {
            console.warn('[employment-profile] durable profile restore unavailable:', error?.message || 'unknown error');
          }
        }
        // A numeric choice that resolves to an item in the sender's saved Google
        // results is a state-bound continuation, not a new natural-language task.
        // Let the session engine validate the index against those stored results;
        // do not ask the classifier to reinterpret "1" or "01" as a fresh request.
        const storedSelectionIndex = /^\d{1,2}$/.test(incomingForIntent)
          ? Number(incomingForIntent) - 1
          : -1;
        const isStoredDriveSelection = storedSelectionIndex >= 0 &&
          Array.isArray(savedWhatsAppSession?.driveFileResults?.files) &&
          storedSelectionIndex < savedWhatsAppSession.driveFileResults.files.length;
        const isStoredGmailSelection = storedSelectionIndex >= 0 &&
          Array.isArray(savedWhatsAppSession?.gmailInboxResults?.messages) &&
          storedSelectionIndex < savedWhatsAppSession.gmailInboxResults.messages.length;
        const isStoredGoogleSelection = !buttonPayload && !locationObj &&
          (isStoredDriveSelection || isStoredGmailSelection);
        const coreInterpretationInput = buildCoreInterpretationInput({
          messageText,
          buttonPayload,
          location: locationObj,
          media: greenMessage?.media ? {
            kind: greenMessage.media.kind || 'media',
            fileName: greenMessage.media.fileName || null,
            mimeType: greenMessage.media.mimeType || greenMessage.media.contentType || null
          } : unsupportedMedia ? {
            kind: String(unsupportedMedia).slice(0, 40)
          } : greenMessage?.audio ? {
            kind: 'audio',
            transcriptionFailed: voiceTranscriptionFailed
          } : null,
          storedSelection: isStoredGoogleSelection ? {
            index: storedSelectionIndex + 1,
            source: isStoredDriveSelection ? 'DRIVE' : 'GMAIL'
          } : null
        });
        const savedSelectionItems = isStoredDriveSelection
          ? savedWhatsAppSession.driveFileResults.files
          : isStoredGmailSelection
            ? savedWhatsAppSession.gmailInboxResults.messages
            : [];
        const savedSelectionLabels = savedSelectionItems.map((item, index) =>
          (index + 1) + '. ' + String(item?.name || item?.subject || item?.fileName || 'Saved result').slice(0, 160)
        ).join('; ').slice(0, 2400);
        const savedSelectionJourneyContext = isStoredGoogleSelection ? {
          type: isStoredDriveSelection ? 'google-drive-result-selection' : 'google-gmail-result-selection',
          journeyLabel: isStoredDriveSelection ? 'saved Google Drive results' : 'saved Gmail inbox results',
          currentQuestion: 'The user has already been shown these saved results: ' + savedSelectionLabels +
            '. Interpret the incoming number as a selection from this exact list. Do not start a new search or perform a write.',
          answerContract: {
            type: 'choice',
            values: savedSelectionItems.map((_item, index) => String(index + 1))
          }
        } : null;
        const existingSelectionContextIndex = isStoredDriveSelection
          ? activeJourneyContexts.findIndex(item => item.type === 'google-drive-file-selection')
          : isStoredGmailSelection
            ? activeJourneyContexts.findIndex(item => item.type === 'google-gmail-result-selection')
            : -1;
        const coreActiveJourneyContexts = !savedSelectionJourneyContext
          ? activeJourneyContexts
          : existingSelectionContextIndex >= 0
            ? activeJourneyContexts.map((item, index) =>
                index === existingSelectionContextIndex ? savedSelectionJourneyContext : item)
            : [...activeJourneyContexts, savedSelectionJourneyContext];
        const coreActiveJourneyContext = savedSelectionJourneyContext
          ? (coreActiveJourneyContexts.length === 1
              ? savedSelectionJourneyContext
              : { type: 'multiple-active-journeys', currentQuestion: 'There are multiple unfinished tasks. Do not treat the message as an answer to any one task; identify a new request or ask which task the user wants to continue.' })
          : activeJourneyContext;

        if (coreInterpretationInput.length > 0) {
          const intentStartedAt = Date.now();
          if (env?.AI) {
            try {
              frontDoorInterpretation = await classifyMessage(env, coreInterpretationInput, {
                activeJourney: coreActiveJourneyContext,
                activeJourneys: coreActiveJourneyContexts
              });
              // One-time WhatsApp account-link codes are credentials. Do not persist
              // their plaintext in the interpretation debug history.
              const containsLinkCredential = /\b[A-F0-9]{24}\b/i.test(coreInterpretationInput);
              if (!containsLinkCredential) {
                try { await logInterpretation(env?.SESSIONS_KV, sender, coreInterpretationInput, frontDoorInterpretation); } catch (_) {}
              }
              if (!frontDoorInterpretation?.ok) frontDoorAiFailure = frontDoorInterpretation?.reason || 'AI intent classification unavailable';
            } catch (error) {
              frontDoorAiFailure = error?.message || 'AI intent classification failed';
            }
          } else {
            frontDoorAiFailure = 'AI binding not configured';
          }
          console.log(`[whatsapp-timing] stage=intent provider=${providerType} duration_ms=${Date.now() - intentStartedAt} model_ms=${Number.isFinite(frontDoorInterpretation?.ms) ? frontDoorInterpretation.ms : 'na'} model=${frontDoorInterpretation?.model || 'none'} outcome=${frontDoorInterpretation?.ok ? 'ok' : 'failed'}`);
        }
        // Test-only composition seam: exercise the real Worker claim, sender lock,
        // same-isolate validated envelope and Core runtime together. Production does
        // not supply this dependency; normal legacy service routing remains unchanged.
        if (frontDoorInterpretation?.ok &&
            typeof internalDeps.coordinateCoreInboundForTest === 'function') {
          if (!inboundEventClaim?.token || !inboundMessageId) {
            throw new Error('CORE_HANDOFF_REQUIRES_WORKER_EVENT_CLAIM');
          }
          const coreHandoffResult = await internalDeps.coordinateCoreInboundForTest({
            env,
            message: coreInterpretationInput,
            validatedEnvelope: frontDoorInterpretation.validatedEnvelope,
            actorId: sender,
            provider: providerType,
            eventId: inboundMessageId,
            eventClaim: inboundEventClaim,
            legacyJourneyContextPresent: coreActiveJourneyContexts.length > 0,
            assertSenderLockOwnership: async () => {
              if (!senderLock || senderLock.lost) {
                throw new Error('CORE_HANDOFF_SENDER_LOCK_NOT_OWNED');
              }
              const verified = await senderLock.stub.fetch('https://user-passport-do/inbound-lock/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: senderLock.token })
              });
              if (!verified.ok) {
                senderLock.lost = true;
                throw new Error('CORE_HANDOFF_SENDER_LOCK_VERIFICATION_FAILED');
              }
              const ownership = await verified.json();
              if (ownership?.fence !== senderLock.fence) {
                senderLock.lost = true;
                throw new Error('CORE_HANDOFF_SENDER_LOCK_FENCE_MISMATCH');
              }
              return true;
            }
          });
          if (coreHandoffResult?.handoffToWorker !== true) {
            throw new Error('CORE_HANDOFF_TEST_DID_NOT_RETURN_TO_WORKER');
          }
        }

        // Persist stale-journey cleanup only after Core has successfully classified
        // this inbound request. A failed/ambiguous interpretation must not mutate
        // the user's saved journey state.
        if (frontDoorInterpretation?.ok && expiredBusinessOperationClarification) {
          await sessionEngine.saveSession(sender, s);
        }
        const frontDoorRawTasks = frontDoorInterpretation?.ok
          ? frontDoorInterpretation.interpretation.tasks
          : [];
        let frontDoorTasks = frontDoorRawTasks.filter(task => task.confidence >= 0.6);

        // Fail closed when the universal interpreter is unavailable or returns an
        // invalid result. Never let an older phrase/session handler consume a new
        // natural-language request merely because the AI front door failed.
        // No session or business state has been mutated at this point.
        if (coreInterpretationInput.length > 0 && frontDoorAiFailure) {
          await transportAdapter.sendMessage(sender, {
            text: 'I could not reliably understand that request just now. Nothing has been started or changed. Please try again in a moment.'
          });
          return await inboundResponse(JSON.stringify({
            success: true,
            handled: 'intent-gate-unavailable',
            status: 'SAFE_FAILURE'
          }), { headers: { 'Content-Type': 'application/json' } });
        }
        // Account deletion is a two-step, actor-specific operation. The exact
        // confirmation is persisted as a durable encrypted job before we acknowledge it.
        const accountManagementTasks = frontDoorTasks.filter(task => task.intent === 'ACCOUNT_MANAGEMENT');
        const pendingAccountErasure = vaultSession.pendingAccountErasure;
        const exactConfirmation = ['CONFIRM DELETE MY ACCOUNT', 'CONFIRM ACCOUNT DELETION']
          .includes(String(messageText || '').trim().toUpperCase());
        if ((accountManagementTasks.length || (pendingAccountErasure && Number(pendingAccountErasure.expiresAt || 0) > Date.now())) &&
            !buttonPayload && !locationObj) {
          const task = accountManagementTasks[0];
          const operation = String(Array.isArray(task?.entities)
            ? task.entities.find(entity => entity?.type === 'operation')?.value || ''
            : task?.entities?.operation || '').toLowerCase();
          const pending = pendingAccountErasure;
          if (pending && Number(pending.expiresAt || 0) > Date.now()) {
            if (String(messageText || '').trim().toUpperCase() === 'CANCEL') {
              delete vaultSession.pendingAccountErasure;
              await sessionEngine.saveSession(sender, vaultSession);
              await transportAdapter.sendMessage(sender, { text: 'Account deletion cancelled. No data has been deleted.' });
            } else if (exactConfirmation) {
              const jobStore = createD1AccountErasureJobStore(env?.DB, {
                encryptionSecret: env?.EXECUTION_DATA_ENCRYPTION_KEY
              });
              const digest = new Uint8Array(await crypto.subtle.digest(
                'SHA-256', new TextEncoder().encode(providerType + ':' + inboundMessageId)
              ));
              const jobId = 'acct-' + Array.from(digest.slice(0, 20), byte => byte.toString(16).padStart(2, '0')).join('');
              const queued = await jobStore.enqueue({
                actorId: sender, provider: providerType, jobId,
                confirmedAt: Date.now()
              });
              if (queued?.ok !== true) {
                await transportAdapter.sendMessage(sender, {
                  text: 'I could not safely queue your account deletion. Nothing has been deleted. Please try again later.'
                });
              } else {
                delete vaultSession.pendingAccountErasure;
                await sessionEngine.saveSession(sender, vaultSession);
                await transportAdapter.sendMessage(sender, {
                  text: 'Your account deletion is confirmed and securely queued. I will message you here when it has finished. Your account data is not deleted yet.'
                });
              }
            } else {
              await transportAdapter.sendMessage(sender, {
                text: 'Your account deletion request is waiting. To proceed, reply exactly: CONFIRM DELETE MY ACCOUNT. Any other reply will not delete anything.'
              });
            }
            frontDoorTasks = frontDoorTasks.filter(item => item.intent !== 'ACCOUNT_MANAGEMENT');
            const remaining = frontDoorTasks.filter(item => !['OTHER', 'SMALL_TALK_GREETING'].includes(item.intent));
            if (!remaining.length) {
              return await inboundResponse(JSON.stringify({ success: true, handled: 'account-erasure-confirmation' }), {
                headers: { 'Content-Type': 'application/json' }
              });
            }
          } else if (/delete|erase|close|remove/.test(operation)) {
            vaultSession.pendingAccountErasure = {
              stage: 'CONFIRM', createdAt: Date.now(),
              expiresAt: Date.now() + 10 * 60 * 1000
            };
            await sessionEngine.saveSession(sender, vaultSession);
            await transportAdapter.sendMessage(sender, {
              text: 'You asked to permanently delete your mrAI account and personal data. Financial records that must be retained by law may be anonymised and kept. This cannot be undone. To confirm, reply exactly: CONFIRM DELETE MY ACCOUNT. Nothing will be deleted before that exact confirmation.'
            });
            frontDoorTasks = frontDoorTasks.filter(item => item.intent !== 'ACCOUNT_MANAGEMENT');
            const remaining = frontDoorTasks.filter(item => !['OTHER', 'SMALL_TALK_GREETING'].includes(item.intent));
            if (!remaining.length) {
              return await inboundResponse(JSON.stringify({ success: true, handled: 'account-erasure-confirmation-requested' }), {
                headers: { 'Content-Type': 'application/json' }
              });
            }
          }
        }
        // Memory controls are first-class intent-gated requests. The model only
        // identifies the requested operation and any named area; the Worker maps
        // those values to a small allowlist and requires the vault PIN.
        const memoryControlTasks = frontDoorTasks.filter(task => task.intent === 'PERSONAL_MEMORY_MANAGEMENT');
        if (memoryControlTasks.length && !buttonPayload && !locationObj) {
          const task = memoryControlTasks[0];
          const entityValue = type => Array.isArray(task.entities)
            ? task.entities.find(entity => entity?.type === type)?.value
            : task.entities?.[type];
          const operationText = String(entityValue('operation') || '').toLowerCase();
          const pendingConfirmation = vaultSession.pendingVaultMemoryAction;
          if (pendingConfirmation?.stage === 'CONFIRM') {
            const expected = pendingConfirmation.action === 'export' ? /confirm.*export|export.*confirm/
              : pendingConfirmation.action === 'forget_all' ? /confirm.*delete all|confirm.*forget all|delete all my memories/
              : pendingConfirmation.action === 'correct' ? /confirm.*correction|confirm.*change|confirm.*update/
              : /confirm.*delete|confirm.*forget|confirm.*remove/;
            if (expected.test(operationText)) {
              pendingConfirmation.stage = 'PIN';
              pendingConfirmation.expiresAt = Date.now() + 10 * 60 * 1000;
              await sessionEngine.saveSession(sender, vaultSession);
              await transportAdapter.sendMessage(sender, {
                text: 'Confirmed. To complete this exact request, please send your 6-digit vault PIN. Do not use your bank card PIN.'
              });
            } else {
              await transportAdapter.sendMessage(sender, {
                text: pendingConfirmation.action === 'export'
                  ? 'Your export is waiting. Reply “confirm export” to continue.'
                  : 'Your deletion is waiting. Reply “confirm delete” to continue.'
              });
            }
            frontDoorTasks = frontDoorTasks.filter(item => item.intent !== 'PERSONAL_MEMORY_MANAGEMENT');
            const remaining = frontDoorTasks.filter(item => !['OTHER', 'SMALL_TALK_GREETING'].includes(item.intent));
            if (!remaining.length) {
              return await inboundResponse(JSON.stringify({ success: true, handled: 'personal-vault-confirmation' }), {
                headers: { 'Content-Type': 'application/json' }
              });
            }
          } else {
          const categoryText = String(entityValue('category') || '').toLowerCase();
          const recordReference = String(entityValue('record_reference') || '').trim();
          const correction = String(entityValue('correction') || '').trim();
          const action = /export|download/.test(operationText) ? 'export'
            : /correct|change|update|fix/.test(operationText) && recordReference ? 'correct'
            : /delete|forget|erase|remove/.test(operationText) && /all|everything/.test(operationText) ? 'forget_all'
            : /delete|forget|erase|remove/.test(operationText) && recordReference ? 'forget'
            : /pause|stop|switch off|turn off|disable/.test(operationText) ? 'pause'
            : /resume|restart|switch on|turn on|enable/.test(operationText) ? 'resume'
            : /show|list|view|see|check/.test(operationText) ? 'list' : null;
          const categoryAliases = [
            ['economic_activity', /economic|airtime|data|income|rent|utility|utilities|payment|payments|stokvel/],
            ['home_and_property', /home|house|property|apartment/],
            ['purchases_and_orders', /purchase|purchases|order|orders|shopping/],
            ['work_and_career', /work|career|job|employment/],
            ['education_and_skills', /education|study|studies|school|skills/],
            ['business', /business/],
            ['travel', /travel|trip|holiday/],
            ['preferences', /preference/],
            ['goals_and_opportunities', /goal|goals|opportunit/],
            ['family_and_household', /family|household/]
          ];
          const category = categoryText
            ? categoryAliases.find(([, pattern]) => pattern.test(categoryText))?.[0] || null
            : null;
          if (!action || (['pause', 'resume'].includes(action) && !category) ||
              (['forget', 'correct'].includes(action) && !recordReference) ||
              (action === 'correct' && !correction)) {
            await transportAdapter.sendMessage(sender, {
              text: !action
                ? 'I can show your saved records, export them, delete a numbered record, delete all records, or pause or resume one area. Which would you like?'
                : ['forget', 'correct'].includes(action)
                ? 'Which numbered record should I change or delete? Please use the number shown in your private record list, and include the corrected wording if you want to change it.'
                : 'Which area should I pause or resume: purchases, work, home, education, business, travel, family, preferences, goals or economic activity?'
            });
          } else if (['export', 'forget', 'forget_all', 'correct'].includes(action)) {
            const memoryId = ['forget', 'correct'].includes(action)
              ? (Number(vaultSession.vaultMemoryReferences?.expiresAt || 0) > Date.now()
                ? vaultSession.vaultMemoryReferences?.ids?.[recordReference] : null)
              : null;
            const selectedCategory = vaultSession.vaultMemoryReferences?.categories?.[recordReference];
            if (action === 'correct' && selectedCategory === 'economic_activity') {
              await transportAdapter.sendMessage(sender, {
                text: 'I cannot safely rewrite an economic activity entry as ordinary text because that could distort its evidence. Tell me the corrected event details and I will record them separately as information you supplied.'
              });
            } else if (['forget', 'correct'].includes(action) && !memoryId) {
              await transportAdapter.sendMessage(sender, {
                text: 'I cannot match that record number to your recent private list. Please ask me to show your records again first.'
              });
            } else {
              vaultSession.pendingVaultMemoryAction = {
                action, ...(category ? { category } : {}),
                ...(memoryId ? { memoryId } : {}),
                ...(action === 'correct' ? { correction } : {}),
                stage: 'CONFIRM', expiresAt: Date.now() + 10 * 60 * 1000
              };
              await sessionEngine.saveSession(sender, vaultSession);
              await transportAdapter.sendMessage(sender, {
                text: action === 'export'
                  ? 'I can export your saved records into this WhatsApp chat. Reply “confirm export” to continue.'
                  : action === 'correct'
                  ? 'I will replace that saved detail with: ' + correction + '. Reply “confirm correction” to continue.'
                  : action === 'forget_all'
                  ? 'This will delete all saved records and switch off personal memory. Reply “confirm delete all” to continue.'
                  : 'This will permanently delete the selected record from your private vault. Reply “confirm delete” to continue.'
              });
            }
          } else {
            vaultSession.pendingVaultMemoryAction = {
              action, ...(category ? { category } : {}),
              stage: 'PIN', expiresAt: Date.now() + 10 * 60 * 1000
            };
            await sessionEngine.saveSession(sender, vaultSession);
            await transportAdapter.sendMessage(sender, {
              text: 'To protect your private records, please send your 6-digit vault PIN. Do not use your bank card PIN.'
            });
          }
          frontDoorTasks = frontDoorTasks.filter(item => item.intent !== 'PERSONAL_MEMORY_MANAGEMENT');
          const remaining = frontDoorTasks.filter(item => !['OTHER', 'SMALL_TALK_GREETING'].includes(item.intent));
          if (!remaining.length) {
            return await inboundResponse(JSON.stringify({
              success: true, handled: 'personal-vault-memory-control-requested'
            }), { headers: { 'Content-Type': 'application/json' } });
          }
          }
        }
        // Save only high-confidence, user-grounded, non-sensitive facts that the
        // classifier identifies as being about the user themselves. The model
        // classifies; the encrypted memory store validates consent and owns storage.
        const personalMemoryTasks = frontDoorTasks.filter(task => task.intent === 'PERSONAL_MEMORY');
        if (personalMemoryTasks.length && !buttonPayload && !locationObj) {
          let savedMemoryCount = 0;
          let savedEconomicCount = 0;
          let pausedMemoryCount = 0;
          const vaultCategoryByIntent = {
            HOME: 'home_and_property', PURCHASE: 'purchases_and_orders', CAREER: 'work_and_career',
            EDUCATION: 'education_and_skills', BUSINESS: 'business', TRAVEL: 'travel',
            PREFERENCE: 'preferences', GOAL: 'goals_and_opportunities',
            FAMILY: 'family_and_household', ECONOMIC_ACTIVITY: 'economic_activity'
          };
          const allowedMemoryCategories = new Set(Object.keys(vaultCategoryByIntent));
          for (const task of personalMemoryTasks) {
            const entityValue = (type) => Array.isArray(task.entities)
              ? task.entities.find(entity => entity?.type === type)?.value
              : task.entities?.[type];
            const evidence = Array.isArray(task.evidence)
              ? task.evidence.map(span => String(span?.text || '')).join(' ').trim()
              : String(task.evidence || '').trim();
            const category = String(entityValue('category') || '');
            const subject = String(entityValue('subject') || '').trim().toUpperCase();
            const isSelf = subject === 'SELF' || ['I', 'ME', 'MY', 'MYSELF', 'WE', 'US', 'OUR'].includes(subject);
            const owner = String(sender || '').replace(/[^0-9]/g, '');
            if (task.confidence < 0.85 || !isSelf ||
                !allowedMemoryCategories.has(category) || !evidence || evidence.length > 500 ||
                !owner || !inboundMessageId) continue;
            const vaultCategory = vaultCategoryByIntent[category];
            if (vaultStatus?.enabled !== true || vaultStatus?.categories?.[vaultCategory] !== true) {
              pausedMemoryCount += 1;
              continue;
            }
            try {
              const memoryStore = createPersonalMemoryStore({
                db: env?.DB,
                encryptionSecret: env?.EXECUTION_DATA_ENCRYPTION_KEY
              });
              let remembered;
              if (category === 'ECONOMIC_ACTIVITY') {
                const rawType = String(entityValue('event_type') || '').trim().toUpperCase();
                const eventTypeAliases = {
                  AIRTIME: 'AIRTIME_PURCHASE', 'AIRTIME PURCHASE': 'AIRTIME_PURCHASE',
                  DATA: 'DATA_PURCHASE', 'DATA PURCHASE': 'DATA_PURCHASE',
                  RENT: 'RENT_PAYMENT', 'RENT PAYMENT': 'RENT_PAYMENT',
                  ELECTRICITY: 'UTILITY_PAYMENT', WATER: 'UTILITY_PAYMENT', UTILITIES: 'UTILITY_PAYMENT',
                  INCOME: 'INCOME_RECEIVED', SALARY: 'INCOME_RECEIVED',
                  INVOICE: 'INVOICE_PAYMENT', 'INVOICE PAYMENT': 'INVOICE_PAYMENT',
                  STOKVEL: 'STOKVEL_CONTRIBUTION', 'WORK COMPLETED': 'WORK_COMPLETED',
                  SALE: 'BUSINESS_SALE', 'BUSINESS SALE': 'BUSINESS_SALE',
                  PURCHASE: 'OTHER_PURCHASE'
                };
                const eventType = eventTypeAliases[rawType] || rawType;
                const amountText = String(entityValue('amount') || '');
                const amountMatch = amountText.match(/(?:R|ZAR)?\s*([0-9][0-9\s,]*(?:[.,][0-9]{1,2})?)/i);
                let amountMinor = null;
                if (amountMatch) {
                  let numeric = amountMatch[1].replace(/\s/g, '');
                  if (/,[0-9]{2}$/.test(numeric) && !numeric.includes('.')) numeric = numeric.replace(',', '.');
                  else numeric = numeric.replace(/,/g, '');
                  const amount = Number(numeric);
                  if (Number.isFinite(amount) && amount >= 0 && amount <= 90000000000) amountMinor = Math.round(amount * 100);
                }
                const dateText = String(entityValue('date') || '');
                const dueText = String(entityValue('due_date') || '');
                const parsedDate = dateText ? Date.parse(dateText) : NaN;
                const parsedDueDate = dueText ? Date.parse(dueText) : NaN;
                // An unknown event date stays unknown; the capture date is not
                // evidence that the purchase, payment or income happened today.
                const occurredAt = Number.isFinite(parsedDate) ? parsedDate : null;
                const currencyText = String(entityValue('currency') || '').trim().toUpperCase();
                const currency = currencyText === 'R' || currencyText === 'RAND' ? 'ZAR' : currencyText || 'ZAR';
                const economicTrack = createEconomicTrackRecord({ memoryStore });
                remembered = await economicTrack.record(owner, {
                  eventType, amountMinor, currency, occurredAt,
                  dueAt: Number.isFinite(parsedDueDate) ? parsedDueDate : null,
                  // A due date does not prove that a payment was made.
                  paidAt: null,
                  counterparty: String(entityValue('counterparty') || '').slice(0, 120)
                }, { sourceRef: inboundMessageId });
              } else {
                remembered = await memoryStore.remember(owner, {
                  category,
                  statement: evidence,
                  sourceType: 'WHATSAPP_MESSAGE',
                  sourceRef: inboundMessageId,
                  status: 'USER_PROVIDED'
                });
              }
              if (remembered?.ok) {
                savedMemoryCount += 1;
                if (category === 'ECONOMIC_ACTIVITY') savedEconomicCount += 1;
              } else console.warn('[personal-memory] user fact was not saved:', remembered?.code || 'UNKNOWN');
            } catch (memoryError) {
              console.warn('[personal-memory] user fact capture failed:', memoryError?.message || 'unknown');
            }
          }
          frontDoorTasks = frontDoorTasks.filter(task => task.intent !== 'PERSONAL_MEMORY');
          const remainingActionTasks = frontDoorTasks.filter(task =>
            !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent)
          );
          if (!remainingActionTasks.length) {
            await transportAdapter.sendMessage(sender, {
              text: savedEconomicCount
                ? 'I’ve added that to your economic activity record as information you told me. It has not been independently verified.'
                : savedMemoryCount
                ? 'I’ll remember that and use it to make future help more relevant.'
                : pausedMemoryCount
                ? 'I haven’t saved that because memory for this area is switched off in your private vault. You can switch it back on whenever you choose.'
                : 'I couldn’t safely save that detail just now, so I haven’t stored it. You can tell me again later.'
            });
            return await inboundResponse(JSON.stringify({
              success: true,
              handled: savedMemoryCount ? 'personal-memory-saved' : 'personal-memory-not-saved',
              savedCount: savedMemoryCount
            }), { headers: { 'Content-Type': 'application/json' } });
          }
          if (savedMemoryCount) {
            await transportAdapter.sendMessage(sender, {
              text: savedEconomicCount
                ? 'I’ve added that to your economic activity record as information you told me. It has not been independently verified.'
                : 'I’ll remember that and use it to make future help more relevant.'
            });
          }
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
          await savedEmploymentEngine.saveOnboardingState(sender, savedEmploymentState);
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
        const replaySafeIntents = new Set(['GOOGLE_ACCOUNT_STATUS','SMALL_TALK_GREETING','PROJECT_REMINDER_STATUS']);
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
        const whatsappLinkTask = frontDoorTasks.length === 1 &&
          frontDoorTasks[0].intent === 'WHATSAPP_ACCOUNT_LINK' ? frontDoorTasks[0] : null;
        const whatsappUnlinkTask = frontDoorTasks.length === 1 &&
          frontDoorTasks[0].intent === 'WHATSAPP_ACCOUNT_UNLINK' ? frontDoorTasks[0] : null;
        const reminderStatusTask = frontDoorTasks.length === 1 &&
          frontDoorTasks[0].intent === 'PROJECT_REMINDER_STATUS' ? frontDoorTasks[0] : null;
        if (whatsappLinkTask || whatsappUnlinkTask || reminderStatusTask) {
          const reply = async (text) => {
            await transportAdapter.sendMessage(sender, { text });
            return inboundResponse(JSON.stringify({
              success: true,
              handled: whatsappLinkTask ? 'whatsapp-account-link' :
                whatsappUnlinkTask ? 'whatsapp-account-unlink' : 'project-reminder-status'
            }), { headers: { 'Content-Type': 'application/json' } });
          };
          if (providerType !== 'GREEN_API' || !env?.DB?.prepare ||
              typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
              env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32 ||
              !inboundEventClaim?.token || !inboundMessageId) {
            return await reply('This WhatsApp account operation is not available on this connection yet. No account or project settings were changed.');
          }
          const systemActorId = 'mrai-project-reminder-system';
          const actorLinks = createD1WhatsAppActorLinkStore(env.DB);
          const actorResolution = await actorLinks.resolveActorForInbound({
            provider: providerType, messageId: inboundMessageId,
            processingToken: inboundEventClaim.token, senderAddress: sender, now: Date.now()
          });
          if (whatsappLinkTask) {
            const code = String(whatsappLinkTask.entities?.invitation_code || '').trim().toUpperCase();
            const projectId = String(whatsappLinkTask.entities?.project_id || '').trim();
            const targetActorId = String(whatsappLinkTask.entities?.actor_id || '').trim();
            const projectService = createD1ProjectApplicationService({
              db: env.DB, encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY,
              resolveWorkspaceAuthorityContext: async () => null,
              systemActorId, now: () => Date.now()
            });
            if (/^[A-F0-9]{24}$/.test(code)) {
              const redeemed = await projectService.redeemProjectWhatsAppLinkInvitation({
                actorId: systemActorId, code, provider: providerType,
                messageId: inboundMessageId, processingToken: inboundEventClaim.token
              });
              return await reply(redeemed.ok
                ? '✅ Your WhatsApp account is now linked to your mrAI project identity. You can receive project reminders only where you have separately opted in.'
                : redeemed.code === 'WHATSAPP_LINK_CODE_INVALID' || redeemed.code === 'WHATSAPP_LINK_INVITATION_EXPIRED'
                  ? 'That linking code is invalid or has expired. Ask the project owner to issue a new one. No account was linked.'
                  : 'I could not complete that account link safely. The code may already have been used or this WhatsApp identity may not be verified. No reminder has been sent.');
            }
            if (actorResolution?.ok !== true) {
              return await reply('I could not verify your WhatsApp identity for this project action. Check that the Green-API webhook verification token is configured, then try again. Nothing was changed.');
            }
            if (!projectId || !targetActorId) {
              return await reply('To invite a project member, send the project ID and that member’s exact internal actor ID. I will create a one-time code for you to share privately with them.');
            }
            const invitation = await projectService.createProjectWhatsAppLinkInvitation({
              actorId: actorResolution.actorId, projectId, targetActorId
            });
            if (!invitation.ok) {
              return await reply(invitation.code === 'WHATSAPP_LINK_TARGET_NOT_ON_PROJECT'
                ? 'That actor is not the project owner or an assigned work-item owner. No invitation was created.'
                : invitation.code === 'PROJECT_REMINDER_MANAGEMENT_NOT_AUTHORIZED'
                  ? 'You do not have permission to invite this project member.'
                  : 'I could not create that invitation. Check the project ID, member actor ID and your project permissions. Nothing was linked.');
            }
            return await reply('🔐 One-time WhatsApp link code: *' + invitation.code +
              '*\nExpires: ' + new Date(invitation.expiresAt).toISOString() +
              '\nShare this code privately with the intended project member. They must send the code to mrAI from their own Green-API WhatsApp chat. The code is single-use; do not post it in a group.');
          }
          if (whatsappUnlinkTask) {
            if (actorResolution?.ok !== true) {
              return await reply('I could not verify a linked WhatsApp account for this sender. No account link was changed.');
            }
            const projectService = createD1ProjectApplicationService({
              db: env.DB, encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY,
              resolveWorkspaceAuthorityContext: async () => null,
              systemActorId, now: () => Date.now()
            });
            const revoked = await projectService.revokeProjectWhatsAppActorLink({
              actorId: actorResolution.actorId
            });
            return await reply(revoked.ok
              ? 'Your WhatsApp account link has been revoked. mrAI will no longer send project reminders to this account.'
              : 'No active WhatsApp account link was found to revoke. No other project data was changed.');
          }
          if (reminderStatusTask) {
            const projectId = String(reminderStatusTask.entities?.project_id || '').trim();
            if (!projectId) return await reply('Which project ID should I check?');
            if (actorResolution?.ok !== true) {
              return await reply('I could not verify your WhatsApp identity for this project status request. No project data was changed.');
            }
            const projectService = createD1ProjectApplicationService({
              db: env.DB, encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY,
              resolveWorkspaceAuthorityContext: async () => null,
              systemActorId, now: () => Date.now()
            });
            const status = await projectService.readProjectReminderDeliveryStatus({
              actorId: actorResolution.actorId, projectId
            });
            if (!status.ok) {
              return await reply(status.code === 'PROJECT_ACCESS_NOT_AUTHORIZED'
                ? 'You do not have permission to view reminder status for that project.'
                : 'I could not retrieve reminder status. Check the project ID and try again.');
            }
            const totals = new Map();
            for (const item of status.counts) {
              const key = item.deliveryStatus || item.state;
              totals.set(key, (totals.get(key) || 0) + item.count);
            }
            const lines = [...totals.entries()].map(([key, count]) => '• ' + key + ': ' + count);
            const latest = status.recent.slice(0, 5).map(item =>
              '• ' + item.reminderKind + ' — ' + item.state + ' / ' + item.deliveryStatus
            );
            return await reply('📊 *Project reminder status*\n' +
              (lines.length ? lines.join('\n') : 'No reminders recorded yet.') +
              (latest.length ? '\n\n*Latest activity*\n' + latest.join('\n') : '') +
              '\n\nSENT means the provider accepted the message; DELIVERED means it reached WhatsApp; READ means WhatsApp reported it read. Read receipts may be unavailable when the recipient disables them.');
          }
        }

        if (!buttonPayload && !locationObj && frontDoorClarification &&
            frontDoorInterpretation?.interpretation?.active_journey_response?.is_answer !== true) {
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
            const capabilityEntity = Array.isArray(googleAccountTask.entities)
              ? googleAccountTask.entities.find(entity => entity?.type === 'capability')?.value
              : googleAccountTask.entities?.capability;
            const capabilityText = String(capabilityEntity || '').toLowerCase();
            const requestedCapabilities = [];
            const requestsAllWorkspace = /\b(all|everything|workspace|all services)\b/.test(capabilityText);
            if (requestsAllWorkspace) {
              requestedCapabilities.push('workspace');
            } else {
              if (capabilityText.includes('gmail') || capabilityText.includes('mail')) requestedCapabilities.push('gmail');
              if (capabilityText.includes('calendar')) requestedCapabilities.push('calendar');
              if (capabilityText.includes('drive')) requestedCapabilities.push('drive');
              if (capabilityText.includes('docs') || capabilityText.includes('document')) requestedCapabilities.push('docs');
            }
            const capability = requestedCapabilities.length === 0 ? null
              : requestedCapabilities.length === 1 ? requestedCapabilities[0]
              : [...new Set(requestedCapabilities)];
            if (capability && s.pendingGoogleCapabilitySelection) {
              delete s.pendingGoogleCapabilitySelection;
              await sessionEngine.saveSession(sender, s);
            }
            if (!capability) {
              s.pendingGoogleCapabilitySelection = true;
              await sessionEngine.saveSession(sender, s);
              await transportAdapter.sendMessage(sender, {
                text: 'Which Google services would you like to connect: Gmail, Drive/Docs, Calendar, or all supported Google Workspace services? You can choose more than one, and add services later. mrAI will request only the permissions for your choices.'
              });
            } else if (!oauth) {
              await transportAdapter.sendMessage(sender, { text: 'Google connection is not configured yet. The Google OAuth client, encryption secret and D1 setup must be completed first. No account access has been requested.' });
            } else {
              console.log('[google-oauth] whatsapp-connect-request', JSON.stringify({
                userFingerprint: await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(sender))).then(bytes =>
                  Array.from(new Uint8Array(bytes).slice(0, 8), b => b.toString(16).padStart(2, '0')).join('')),
                providerType, dbBindingPresent: !!env?.DB?.prepare,
                runtimeOAuthPresent: !!oauth,
                timestamp: Math.floor(Date.now() / 1000)
              }));
              const authorizationUrl = await oauth.createAuthorizationUrl({ userId: sender, returnTo: providerType, capability });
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

        const resumeJourneyResponse = frontDoorInterpretation?.interpretation?.active_journey_response || {};
        const isCoreAuthorizedSavedTaskResume = (frontDoorTasks.some(task =>
          task.intent === 'RESUME_SAVED_TASK' && task.evidence === incomingForIntent
        ) && resumeJourneyResponse.is_answer !== true && resumeJourneyResponse.is_help_request !== true) ||
          (resumeJourneyResponse.is_answer === true &&
            resumeJourneyResponse.journey_type === 'saved-session-resume-selection');
        if (!buttonPayload && !locationObj && isCoreAuthorizedSavedTaskResume &&
            Array.isArray(savedWhatsAppSession?.parkedSessionJourneys) && savedWhatsAppSession.parkedSessionJourneys.length) {
          if (frontDoorInterpretation?.ok) {
            sessionEngine._lastAiInterpretation = { text: incomingForIntent, result: frontDoorInterpretation };
          }
          const resumed = await sessionEngine.handleIncomingMessage(sender, messageText, buttonPayload, locationObj, null, inboundMessageId);
          await transportAdapter.sendMessage(sender, { text: resumed?.text || 'Your saved task has been restored.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'session-journey-resume', status: 'RESTORED' }), { headers: { 'Content-Type': 'application/json' } });
        }

        // During any active journey, only the universal AI gate may classify a new job-search task.
        // Deterministic phrase shortcuts remain available only when no journey is active;
        // they must never override an ANSWER, UNCLEAR, or failed classification.
        const isJobSearchRequest = frontDoorTasks.some(task => task.intent === 'JOB_SEEKING');
        if (frontDoorAiFailure && coreInterpretationInput.length > 0) {
          console.error('[intent-gate] classification failed; no destination was executed:', frontDoorAiFailure);
          await transportAdapter.sendMessage(sender, { text: 'I could not reliably understand that request just now, so I have not started or changed anything. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'intent-gate-unavailable', status: 'SAFE_FAILURE' }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (menuImageExtractionFailure) {
          await transportAdapter.sendMessage(sender, { text: menuImageExtractionFailure });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'menu-photo-unreadable' }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (unsupportedMedia) {
          await transportAdapter.sendMessage(sender, { text: `I received your ${String(unsupportedMedia).slice(0, 40)} attachment, but I can't process that attachment yet. I have not acted on its contents. Please send the request as text or use a supported document/voice route. 🙏` });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'unsupported-media' }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (greenMessage?.media?.kind === 'document') {
          // A document event is not an authorization signal. The legacy intake
          // path currently stores candidate documents, so require Core to have
          // identified a CV/job request before touching resume storage or state.
          if (!isCoreAuthorizedCvDocumentIntake(frontDoorInterpretation)) {
            await transportAdapter.sendMessage(sender, { text: 'I received the document, but I have not stored it as a CV. Tell me you are uploading your CV, or explain what you want done with this document.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'document-intake-not-authorized-by-core', status: 'NO_STORAGE' }), { headers: { 'Content-Type': 'application/json' } });
          }
          const fileName = String(greenMessage.media.fileName || 'document').slice(0, 120);
          if (!/\.(pdf|doc|docx)$/i.test(fileName)) {
            await transportAdapter.sendMessage(sender, { text: 'I can securely receive PDF, DOC and DOCX documents for now. Please send one of those formats.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'unsupported-document-format' }), { headers: { 'Content-Type': 'application/json' } });
          }
          const stored = await saveJobResume(env, greenMessage.media, sender);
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
          const jobCvEngine = new JobSeekerOnboardingEngine(env.USERS_KV);
          const jobCvState = await jobCvEngine.getOnboardingState(sender);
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
            await jobCvEngine.saveOnboardingState(sender, jobCvState);
          }
          const suggestionText = awaitingExistingCv
            ? 'Does this document contain your CV? Reply *CV* to confirm or *OTHER* if it is another document.'
            : stored.classification
              ? `The extracted text suggests this may be a *${stored.classification.toLowerCase()}* (${stored.confidence} confidence). Please confirm by replying *${stored.classification}*, or reply *OTHER* if that is incorrect.`
              : `I could not reliably identify the document type from its text. Please tell me what it is: *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`;
          const reply = `I received *${stored.fileName}* and saved it privately. ${stored.extractedText ? `I extracted its text for matching (${stored.extractionMethod || 'document text'}).` : 'I could not extract readable text; it may be scanned, image-only, or an unsupported Word structure.'}\n\n${suggestionText}`;
          await transportAdapter.sendMessage(sender, { text: reply });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'document-saved-pending-classification' }), { headers: { 'Content-Type': 'application/json' } });
        }
        // Employment-mandate replies are handled only by the owning onboarding journey
        // after the universal gate has established answer ownership. Never intercept a
        // bare YES here: another active journey or approval may own that response.
        if (isJobSearchRequest && !env?.DB?.prepare) {
          console.error('[employment-whatsapp] job search unavailable: D1 binding missing');
          await transportAdapter.sendMessage(sender, { text: 'I received your job-search request, but the job-search service is temporarily unavailable. Your saved profile and permission have not been changed. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-unavailable', status: 'DB_BINDING_MISSING' }), { headers: { 'Content-Type': 'application/json' } });
        }
        const activeJourneyResponseForPrehandler = frontDoorInterpretation?.ok === true
          ? frontDoorInterpretation.interpretation?.active_journey_response : null;
        const activeJourneyOwnerForPrehandler = String(activeJourneyResponseForPrehandler?.journey_type || '');
        const foreignActiveJourneyOwnsAnswer = activeJourneyResponseForPrehandler?.is_answer === true &&
          activeJourneyOwnerForPrehandler !== 'employment' &&
          !/^(?:cv-review-|application-pack-|employer-screening-questions$)/.test(activeJourneyOwnerForPrehandler);
        // A pending business-operation clarification is itself durable ownership
        // evidence. Do not let the employment pre-handler consume its answer when
        // the legacy session context has not yet been projected into Core's journey
        // contract. A separately classified new job-search task may still proceed.
        const pendingBusinessClarificationOwnsMessage =
          !!s?.pendingBusinessOperationClarification &&
          (activeJourneyResponseForPrehandler?.is_answer === true || !isJobSearchRequest);
        if (env?.DB?.prepare && sender && !buttonPayload && !locationObj &&
            String(messageText || '').trim() && !foreignActiveJourneyOwnsAnswer &&
            !pendingBusinessClarificationOwnsMessage) {
          let employmentStage = 'create-employment-engine';
          try {
          const employment = new EmploymentJourneyEngine(env.DB, { application: new LeverApplicationAdapter(env), aiEnv: env });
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
          const jobOnboarding = new JobSeekerOnboardingEngine(env?.USERS_KV);
          const incoming = String(messageText).trim();
          employmentStage = 'read-job-onboarding-state';
          const onboardingState = await jobOnboarding.getOnboardingState(sender);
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
            await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
            await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
            }
          }
          const cvJourneyAnswer = String(isEmploymentJourneyAnswer
            ? frontDoorInterpretation.interpretation.active_journey_response.answer_value || incoming
            : incoming).trim();
          const isCvDocumentConfirmation = /^(?:cv|resume|yes(?:,? this is my cv)?|yes it is my cv)$/i.test(cvJourneyAnswer);
          const isNotCvDocument = /^(?:other|no(?:,? this is not my cv)?|not my cv)$/i.test(cvJourneyAnswer);
          const isCvDetailsApproval = /^(?:yes|y|yeah|yep|correct|looks right|add (?:them|these details)|confirm)$/i.test(cvJourneyAnswer);
          const isCvDetailsDecline = /^(?:no|n|nope|cv only|attach (?:the )?cv only|do not add|don't add|leave them out)$/i.test(cvJourneyAnswer);
          if (isEmploymentJourneyHelp && onboardingActive) {
            // Help is not an answer. Preserve the exact saved step and repeat
            // its current deterministic guidance; never advance or save the request.
            const currentQuestion = getJobSeekerCurrentQuestion(onboardingState.step);
            employmentReply = currentQuestion
              ? `No problem. I will keep this question open. ${currentQuestion}`
              : 'No problem. Your progress is saved. Please tell me which part of the current question you would like explained.';
          } else if (onboardingState.step === 'AWAITING_CV_CONFIRMATION' &&
              onboardingState.data?.cvReplacementPending !== true &&
              (isCvDocumentConfirmation || isNotCvDocument)) {
            if (isNotCvDocument) {
              const stepResult = await jobOnboarding.handleJobSeekerMessage(sender, 'OTHER');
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
                  await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
                  await jobOnboarding.saveOnboardingState(sender, onboardingState);
                  const stepResult = await jobOnboarding.handleJobSeekerMessage(sender, 'CV');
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
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
                const stepResult = await jobOnboarding.handleJobSeekerMessage(sender, 'CV');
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
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
              }
            }
          } else if (replaceCvCommand && hasSavedJobState && onboardingState.step === 'COMPLETED' && onboardingState.data?.cvObjectKey) {
            onboardingState.step = 'AWAITING_CV_UPLOAD';
            onboardingState.isPaused = false;
            onboardingState.data.cvReplacementPending = true;
            delete onboardingState.data.pendingCvDocument;
            await jobOnboarding.saveOnboardingState(sender, onboardingState);
            employmentReply = 'I will replace your saved CV only after you upload the new PDF and confirm it. Your current CV remains available, and its approval status will not change unless the replacement is confirmed. Please upload the improved CV as a PDF now.';
          } else if (replaceCvCommand) {
            employmentReply = 'I could not find a completed saved CV to replace. Nothing has been changed. Send *find jobs* to continue your job profile.';
          } else if (updateAcademicCvCommand) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'Please complete your current job-seeker profile first. Once it is saved, send *update my academic CV* to add your research, teaching and scholarly record.';
            } else {
              onboardingState.step = 'ACADEMIC_RESEARCH_PROFILE';
              onboardingState.isPaused = false;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = getJobSeekerCurrentQuestion('ACADEMIC_RESEARCH_PROFILE');
            }


          } else if (educationUpdateCommand) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'Please complete your job-seeker profile first. Your current CV and approval status have not been changed.';
            } else {
              onboardingState.step = 'EDUCATION_UPDATE';
              onboardingState.isPaused = false;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = EDUCATION_UPDATE_QUESTION;
            }
          } else if (onboardingState.step === 'EDUCATION_UPDATE' && isEmploymentJourneyAnswer) {
            const stepResult = await jobOnboarding.handleJobSeekerMessage(sender, incoming);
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
            await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
            const stepResult = await jobOnboarding.handleJobSeekerMessage(sender, interviewAnswer);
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
          } else if (onboardingState.step === 'AWAITING_CV_CONFIRMATION' && onboardingState.data?.cvReplacementPending === true && /^cv$/i.test(incoming.trim())) {
            const pending = onboardingState.data?.pendingCvDocument || {};
            const pendingKey = String(pending.objectKey || '');
            const resumeStore = getCvStorage(env);
            const uploadedCv = pendingKey.startsWith('job-resumes/') ? await resumeStore?.get?.(pendingKey) : null;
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
                  await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
                await jobOnboarding.saveOnboardingState(sender, { ...onboardingState, data: { ...(onboardingState.data || {}), pendingCvObjectKey: pendingKey, pendingCvDocumentId: registered.documentId, pendingCvFileName: 'mrAI-CV.pdf', pendingCvGeneratedAt: pendingAt, pendingCvApproval: 'PENDING_REVIEW' } });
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
            await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
                  ? 'I could not find a current verified vacancy matching your role and area. I will not invent opportunities. Try again later.'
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
            }
            if (startJobSearch && hasSavedJobState && onboardingState.isPaused) {
              onboardingState.isPaused = false;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
            }
            if (startJobSearch && !hasSavedJobState) {
              await jobOnboarding.saveOnboardingState(sender, {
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
            }
            // RESUME is a control command, never an answer to the current profile question.
          const stepResult = await jobOnboarding.handleJobSeekerMessage(sender, (startJobSearch || resumeJobSearch) ? '' : (isEmploymentJourneyAnswer && frontDoorInterpretation.interpretation.active_journey_response.answer_value ? frontDoorInterpretation.interpretation.active_journey_response.answer_value : incoming));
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
                  const repairState = await jobOnboarding.getOnboardingState(sender);
                  repairState.step = first === 'targetRole' ? 'CV_REPAIR_TARGET_ROLE' : 'CV_REPAIR_EXPERIENCE_SKILLS';
                  repairState.cvRepairNeedsExperience = missing.includes('experienceAndSkills');
                  repairState.isPaused = false;
                  if (first === 'targetRole') delete repairState.data.targetRole;
                  if (first === 'experienceAndSkills') delete repairState.data.experienceAndSkills;
                  await jobOnboarding.saveOnboardingState(sender, repairState);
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
                      await jobOnboarding.saveOnboardingState(sender, {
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
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
                await employment.updateCandidateProfile(sender, {
                  pendingCvObjectKey: null, pendingCvFileName: null,
                  pendingCvGeneratedAt: null, pendingCvApproval: 'CHANGES_REQUESTED'
                });
                employmentReply = 'The new CV draft has been rejected. Your previous saved CV and its approval status are unchanged. Nothing has been shared with an employer.';
                }
              } else {
                onboardingState.data.cvApproval = 'CHANGES_REQUESTED';
                onboardingState.data.cvApprovedAt = null;
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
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
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = (await jobOnboarding.handleJobSeekerMessage(sender, '')).text;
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
                  try {
                    await cvStore.put(durableCvKey, cvBytes);
                    const savedCv = await employment.updateCandidateProfile(sender, {
                      applicationCvDocuments: {
                        [ref]: {
                          objectKey: durableCvKey, fileName: `mrAI-${ref}-CV.pdf`,
                          contentType: 'application/pdf', classification: 'CV',
                          approved: true, approvedAt: Date.now(),
                          version: record.pack.packVersion || ref
                        }
                      }
                    });
                    if (!savedCv.success) throw new Error('Candidate CV approval record could not be saved');
                    record.cvApprovedAt = Date.now();
                    record.cvApprovedVersion = record.pack.packVersion || ref;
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
              if (!record?.deliveredAt || !record?.cvApprovedAt) {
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
                    applicationCvDocuments: { ...(record.candidateProfile.applicationCvDocuments || {}), [ref]: { objectKey: record.approvedCvObjectKey, fileName: `mrAI-${ref}-CV.pdf`, contentType: 'application/pdf', classification: 'CV', approved: true, approvedAt: record.cvApprovedAt, version: record.cvApprovedVersion } }
                  };
                  const approvedSnapshot = { candidateId: record.pack.candidateId, applicationRef: ref, packVersion: record.pack.packVersion, candidateProfile: frozenCandidateProfile, vacancySnapshot: record.pack.vacancySnapshot, vacancyRawJson: record.vacancyRawJson || '{}', cvObjectKey: record.approvedCvObjectKey, coverLetter: record.pack.coverLetter || '', screeningAnswers: record.pack.screeningAnswers || [], approvedAt: Date.now() };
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
                          } else if (/^reapply\s+(MR-[A-Z0-9-]+)$/i.test(incoming)) {
              const previousRef = incoming.match(/^reapply\s+(MR-[A-Z0-9-]+)$/i)[1].toUpperCase();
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
          let incoming = text;
          if (!btn && /^[1-9]$/.test(String(text || '').trim())) {
            const s1 = await sessionEngine.getSession(id);
            const mapped = s1.lastOptions?.[Number(String(text).trim()) - 1];
            if (mapped) { btn = mapped; incoming = ''; }
          }
          const res = await innerHandle(id, incoming, btn, loc);
          const s2 = await sessionEngine.getSession(id);
          s2.lastOptions = (res?.buttons || []).map((b) => b?.reply?.id || b?.id).filter(Boolean);
          await sessionEngine.saveSession(id, s2);
          return res;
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
        let screenResponse = await sessionEngine.handleIncomingMessage(sender, messageText, buttonPayload, locationObj, null, inboundMessageId);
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
            let foodNotificationClaimed = false;
            try {
              if (o.foodOrderId && env?.DB?.prepare) {
                const claim = await env.DB.prepare(`UPDATE restaurant_orders
                  SET restaurant_notification_state='PROCESSING', restaurant_notification_attempted_at=?, updated_at=?
                  WHERE order_id=? AND restaurant_notification_state='PENDING'`)
                  .bind(Date.now(), Date.now(), String(o.foodOrderId)).run();
                foodNotificationClaimed = Number(claim?.meta?.changes || 0) === 1;
                if (!foodNotificationClaimed) {
                  note = 'The restaurant notification is already being processed or needs reconciliation. I will not send it twice.';
                  try { await transportAdapter.sendMessage(sender, { text: note }); } catch (_) {}
                  continue;
                }
              }
              const exists = typeof transportAdapter.checkWhatsapp === 'function' ? await transportAdapter.checkWhatsapp(o.to) : null;
              if (exists === false) {
                if (foodNotificationClaimed) await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='REJECTED', restaurant_notification_error='OWNER_NUMBER_NOT_ON_WHATSAPP', updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
                  .bind(Date.now(), String(o.foodOrderId)).run();
                note = `⚠️ +${o.to} does not appear to have WhatsApp, so I did *not* send ${o.ref || 'the message'}. Please check the number.`;
              } else {
                const d = await transportAdapter.sendMessage(o.to, { text: o.text });
                if (foodNotificationClaimed) await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='SENT', restaurant_notification_error=NULL, updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
                  .bind(Date.now(), String(o.foodOrderId)).run();
                note = `📤 WhatsApp accepted ${o.ref || 'the message'} for +${o.to}${d && d.messageId ? ` (message id ${d.messageId})` : ''}.${exists === null ? ' I could not confirm that the number has WhatsApp.' : ''} I cannot see if it was delivered or read, so please check with them.`;
              }
            } catch (e) {
              if (foodNotificationClaimed) {
                try { await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='UNCERTAIN', restaurant_notification_error='WHATSAPP_SEND_OUTCOME_UNKNOWN', updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
                  .bind(Date.now(), String(o.foodOrderId)).run(); } catch (_) {}
              }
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

      // Refund lifecycle events are authenticated with the same Paystack
      // signature. They update the one-shot refund ledger; they never trigger
      // another refund submission.
      const eventType = payload?.event;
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
      // Marketplace promotion activation uses the same verified Paystack
      // signature and idempotency lock. No browser or WhatsApp claim can activate it.
      if (typeof env?.EXECUTION_DATA_ENCRYPTION_KEY === 'string' &&
          env.EXECUTION_DATA_ENCRYPTION_KEY.length >= 32 && String(payload.data.currency).toUpperCase() === 'ZAR') {
        const marketplacePromotions = createMarketplaceStore(env.DB,{
          encryptionSecret:env.EXECUTION_DATA_ENCRYPTION_KEY
        });
        const promotionResult = await marketplacePromotions.activatePromotionFromVerifiedPayment({
          provider:'PAYSTACK',paymentEventId:String(eventId),paymentReference:String(txId),amountCents
        });
        if (promotionResult.ok) {
          await idempotency.complete(`paystack_${eventId}`,{
            processed:true,marketplacePromotionActivated:true,promotionId:promotionResult.promotionId
          });
          return new Response(JSON.stringify({
            status:'marketplace_promotion_activated',promotionId:promotionResult.promotionId
          }),{status:200,headers:{'Content-Type':'application/json'}});
        }
        if (promotionResult.code !== 'MARKETPLACE_PROMOTION_NOT_FOUND') {
          await env.DB.prepare(`INSERT INTO payment_reconciliation_events
            (provider,provider_event_id,payment_reference,amount_cents,currency,status,received_at,resolution_note)
            VALUES ('PAYSTACK',?,?,?,'ZAR','NEEDS_RECONCILIATION',?,?)
            ON CONFLICT(provider,provider_event_id) DO NOTHING`)
            .bind(String(eventId),String(txId),amountCents,Date.now(),
              'Marketplace promotion payment could not be activated: '+String(promotionResult.code || 'unknown')).run();
          await idempotency.complete(`paystack_${eventId}`,{
            processed:false,reconciliationRequired:true,reason:promotionResult.code
          });
          return new Response(JSON.stringify({
            status:'accepted',paymentRecorded:false,reconciliationRequired:true,reason:promotionResult.code
          }),{status:202,headers:{'Content-Type':'application/json'}});
        }
      }

      // Restaurant payments are matched to the persisted order and exact total.
      // Paystack's signed charge.success event is the payment evidence; no
      // generic ledger split or caller-supplied amount is trusted.
      const restaurantOrders = new RestaurantMenuService(env?.DB);
      const foodOrder = await restaurantOrders.getOrderByPaymentReference(txId);
      if (foodOrder) {
        const sameVerifiedPayment = isSameVerifiedRestaurantPayment(foodOrder, amountCents, eventId, providerTransactionId);
        if (Number(foodOrder.customer_total_cents) !== amountCents ||
            (!sameVerifiedPayment && (foodOrder.payment_status !== 'PENDING' || foodOrder.status !== 'PAYMENT_PENDING'))) {
          await env.DB.prepare(`INSERT INTO payment_reconciliation_events
            (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
            VALUES ('PAYSTACK', ?, ?, ?, ?, 'NEEDS_RECONCILIATION', ?, ?)
            ON CONFLICT(provider, provider_event_id) DO NOTHING`)
            .bind(String(eventId), String(txId), amountCents, String(payload.data.currency).toUpperCase(), Date.now(),
              'Verified charge did not match the pending order amount, transaction or state')
            .run();
          await idempotency.complete(`paystack_${eventId}`, { processed: false, reconciliationRequired: true, reason: 'ORDER_AMOUNT_OR_STATE_MISMATCH' });
          return new Response(JSON.stringify({ status: 'accepted', paymentRecorded: false, reconciliationRequired: true, reason: 'ORDER_AMOUNT_OR_STATE_MISMATCH' }), { status: 202, headers: { 'Content-Type': 'application/json' } });
        }
        const settlement = await settleVerifiedFoodOrder({
          env, restaurantOrders, order: foodOrder,
          paymentData: {
            reference: txId, transactionId: providerTransactionId,
            amountCents, currency: payload.data.currency,
            split: payload.data.split, feeCents: payload.data.fees,
            paidAt: payload.data.paid_at ? Date.parse(payload.data.paid_at) : Date.now()
          },
          source: 'PAYSTACK_WEBHOOK', eventId: String(eventId),
          getSettlementEvidence: getFoodPaymentSettlementEvidence,
          fulfillOrder: (order, paymentReference) =>
            fulfillVerifiedFoodOrder({ env, restaurantOrders, order, paymentReference }),
          isRetryableCourierBookingFailure
        });
        if (!settlement.ok) {
          await env.DB.prepare(`INSERT INTO payment_reconciliation_events
            (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
            VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?)
            ON CONFLICT(provider, provider_event_id) DO NOTHING`)
            .bind(String(eventId), String(txId), amountCents, Date.now(),
              `Shared settlement coordinator rejected payment: ${String(settlement.reason || 'unknown').slice(0,300)}`).run();
          await idempotency.complete(`paystack_${eventId}`, {
            processed: false, reconciliationRequired: true, reason: settlement.reason
          });
          return new Response(JSON.stringify({ status: 'accepted', paymentRecorded: false,
            fulfillmentStarted: false, reconciliationRequired: true, reason: settlement.reason }),
            { status: 202, headers: { 'Content-Type': 'application/json' } });
        }
        if (settlement.retryRequired) {
          await idempotency.release(`paystack_${eventId}`);
          return new Response(JSON.stringify({
            status: 'retry_required', orderId: foodOrder.order_id, paymentRecorded: true,
            courierBooked: false, courierError: settlement.courierError
          }), { status: 503, headers: { 'Content-Type': 'application/json', 'Retry-After': '60' } });
        }
        await idempotency.complete(`paystack_${eventId}`, {
          processed: true, orderId: foodOrder.order_id,
          paymentRecorded: settlement.paymentRecorded,
          courierBooked: settlement.courierBooked,
          reconciliationRequired: settlement.reconciliationRequired,
          courierError: settlement.courierError || null
        });
        const followUpRequired = !settlement.splitVerified ||
          settlement.reconciliationRequired || !settlement.courierBooked;
        return new Response(JSON.stringify({
          status: followUpRequired ? 'accepted' : 'success',
          orderId: foodOrder.order_id,
          paymentRecorded: settlement.paymentRecorded,
          courierBooked: settlement.courierBooked,
          reconciliationRequired: followUpRequired,
          courierError: settlement.courierError || null
        }), { status: followUpRequired ? 202 : 200,
          headers: { 'Content-Type': 'application/json' } });
      }

      // Do not create generic ledger entries here: the old 70/30 split was
      // unrelated to actual order terms and could fabricate settlement records.
      if (txId.includes('concierge')) {
        const sessionEngine = new WhatsAppSessionEngine(env?.SESSIONS_KV, env?.USERS_KV, env?.CATALOG_CACHE_KV, env?.DB);
        const flightScreen = await sessionEngine.processConciergePaymentWebhook({
          reference: txId,
          amountCents,
          gateway: 'PAYSTACK',
          isSuccess: true
        });

        await idempotency.complete(`paystack_${eventId}`, { processed: true, flightScreen });
        return new Response(JSON.stringify({ status: 'success', eventProcessed: eventType, flightScreen }), { headers: { 'Content-Type': 'application/json' } });
      }

      // A genuine successful charge with no matching internal order is not
      // silently discarded. Persist a minimal reconciliation record before
      // acknowledging Paystack; never call it an internally recorded payment.
      await env.DB.prepare(`INSERT INTO payment_reconciliation_events
        (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at)
        VALUES ('PAYSTACK', ?, ?, ?, ?, 'NEEDS_RECONCILIATION', ?)
        ON CONFLICT(provider, provider_event_id) DO NOTHING`)
        .bind(String(eventId), String(txId), amountCents, String(payload.data.currency).toUpperCase(), Date.now()).run();
      await idempotency.complete(`paystack_${eventId}`, {
        processed: true, paymentRecorded: false, reconciliationRequired: true
      });
      return new Response(JSON.stringify({
        status: 'accepted',
        eventProcessed: eventType,
        paymentRecorded: false,
        reconciliationRequired: true,
        message: 'Verified Paystack payment received but no matching internal order was found. It has been recorded for reconciliation.'
      }), { status: 202, headers: { 'Content-Type': 'application/json' } });
      } catch (error) {
        console.error('[paystack-webhook] processing failed; releasing event for retry:', error?.message || 'unknown');
        try { await idempotency.release(`paystack_${eventId}`); } catch (releaseError) { console.error('[paystack-webhook] idempotency release failed:', releaseError?.message || 'unknown'); }
        return new Response('Payment event processing failed; retry required', { status: 500 });
      }
    }

    if (path === '/api/v25/webhook/payfast' && method === 'POST') {
      const rawPayFastBody = await readTextBodyLimited(request, 64 * 1024);
      if (!rawPayFastBody.ok) return new Response(rawPayFastBody.code, { status: rawPayFastBody.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      const rawText = rawPayFastBody.value;
      const params = Object.fromEntries(new URLSearchParams(rawText));
      const payfast = new PayFastPaymentGateway(env?.PAYFAST_MERCHANT_ID, env?.PAYFAST_MERCHANT_KEY, env?.PAYFAST_PASSPHRASE);

      if (!payfast.verifyWebhookSignature(params)) {
        return new Response('Invalid PayFast Signature', { status: 400 });
      }

      // PayFast notifications are not accepted as proof of a food-order payment
      // until server-side ITN validation, order/reference matching, and amount
      // verification are implemented. Never create a fallback reference or ledger
      // entry from an untrusted notification.
      return new Response(JSON.stringify({
        status: 'not_processed',
        paymentRecorded: false,
        message: 'PayFast order notifications are not enabled for restaurant checkout.'
      }), { status: 503, headers: { 'Content-Type': 'application/json' } });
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
        const settlement = await settleVerifiedFoodOrder({
          env, restaurantOrders: new RestaurantMenuService(env.DB), order,
          paymentData: {
            reference: order.payment_reference, transactionId,
            amountCents: Number(order.customer_total_cents), currency: verification.currency,
            split: verification.split, feeCents: verification.feeCents,
            paidAt: verification.paidAt ? Date.parse(verification.paidAt) : Date.now()
          },
          source: 'OPERATOR_RECOVERY', eventId, reviewer, evidenceReference: evidence,
          getSettlementEvidence: getFoodPaymentSettlementEvidence,
          fulfillOrder: (verifiedOrder, paymentReference) =>
            fulfillVerifiedFoodOrder({ env, restaurantOrders: new RestaurantMenuService(env.DB), order: verifiedOrder, paymentReference }),
          isRetryableCourierBookingFailure
        });
        if (!settlement.ok) return new Response(JSON.stringify({
          status: 'settlement_rejected', reason: settlement.reason,
          stateChanged: false, fulfillmentStarted: false
        }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
        if (settlement.retryRequired) return new Response(JSON.stringify({
          status: 'payment_verified_courier_safe_retry_available',
          orderId, providerTransactionId: transactionId,
          paymentRecorded: true, courierBooked: false,
          retryRequired: true, courierError: settlement.courierError,
          evidenceRecorded: true
        }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Retry-After': '60' } });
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
      const order = await env.DB.prepare(
        'SELECT * FROM restaurant_orders WHERE order_id=? LIMIT 1'
      ).bind(orderId).first();
      if (!order) return new Response(JSON.stringify({ status: 'not_found' }), {
        status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const accountCode = accountRole === 'platform' ? 'none' :
        accountRole === 'restaurant' ? order.paystack_restaurant_subaccount_code :
          order.paystack_courier_subaccount_code;
      if (order.payment_status !== 'PAID' || !accountCode) {
        return new Response(JSON.stringify({ status: 'not_eligible', reason: 'PAID_ORDER_AND_SAVED_ACCOUNT_REQUIRED' }), {
          status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const checkedAt = Date.now();
      const evidence = await fetchFoodSettlementEvidence({
        secretKey: env.PAYSTACK_SECRET_KEY, order, accountRole, accountCode
      });
      const accountState = evidence.scanComplete ? evidence.state : 'UNKNOWN';
      for (const match of evidence.matches) {
        await env.DB.prepare(`INSERT INTO food_order_settlement_evidence
          (order_id, account_role, settlement_id, settlement_status, transaction_status,
           transaction_id, transaction_reference, settlement_date, currency, checked_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(order_id, account_role, settlement_id) DO UPDATE SET
            settlement_status=excluded.settlement_status,
            transaction_status=excluded.transaction_status,
            transaction_id=excluded.transaction_id,
            transaction_reference=excluded.transaction_reference,
            settlement_date=excluded.settlement_date,
            currency=excluded.currency,
            checked_at=excluded.checked_at`)
          .bind(orderId, accountRole, match.settlementId, match.settlementStatus,
            match.transactionStatus, match.transactionId, match.transactionReference,
            match.settlementDate, match.currency, checkedAt).run();
      }
      await env.DB.prepare(`INSERT INTO food_order_settlement_checks
        (order_id, account_role, account_code, state, scan_complete, match_count, checked_at, reason)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(order_id, account_role) DO UPDATE SET
          account_code=excluded.account_code, state=excluded.state,
          scan_complete=excluded.scan_complete, match_count=excluded.match_count,
          checked_at=excluded.checked_at, reason=excluded.reason`)
        .bind(orderId, accountRole, accountCode, accountState, evidence.scanComplete ? 1 : 0,
          evidence.matches.length, checkedAt, evidence.reason || null).run();

      const stored = await env.DB.prepare(
        'SELECT account_role, state, scan_complete, match_count FROM food_order_settlement_checks WHERE order_id=?'
      ).bind(orderId).all();
      const checks = stored.results || [];
      const byRole = new Map(checks.map(item => [item.account_role, item]));
      const roles = ['restaurant', 'courier', 'platform'];
      const allSettled = roles.every(role => {
        const item = byRole.get(role);
        return item && item.state === 'SETTLED' && Number(item.scan_complete) === 1 &&
          Number(item.match_count) === 1;
      });
      const anyUnknown = checks.some(item => item.state === 'UNKNOWN' || Number(item.scan_complete) !== 1);
      const anySettled = checks.some(item => item.state === 'SETTLED');
      const anyFailed = checks.some(item => item.state === 'FAILED');
      const aggregateState = allSettled ? 'SETTLED' :
        anyUnknown ? 'UNKNOWN' :
          anySettled ? 'PARTIALLY_SETTLED' :
            anyFailed ? 'FAILED' :
              checks.length ? 'PENDING' : 'NOT_CHECKED';
      const reasons = checks.filter(item => item.state === 'UNKNOWN').map(item => item.account_role);
      await env.DB.prepare(`UPDATE restaurant_orders
        SET settlement_reconciliation_state=?, settlement_reconciliation_checked_at=?,
            settlement_reconciliation_error=?
        WHERE order_id=? AND payment_status='PAID' AND paystack_transaction_id=?`)
        .bind(aggregateState, checkedAt, reasons.length ? `REVIEW_REQUIRED:${reasons.join(',')}` : null,
          orderId, order.paystack_transaction_id).run();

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
        audit = env.DB.prepare(`INSERT INTO operations_reconciliation_audit
          (reconciliation_id, subject_type, subject_id, previous_state, resolved_state, reviewer, evidence_reference, created_at)
          SELECT ?, 'FOOD_ORDER', order_id, restaurant_notification_state, ?, ?, ?, ?
          FROM restaurant_orders WHERE order_id=? AND (
            restaurant_notification_state='UNCERTAIN' OR
            (restaurant_notification_state='PROCESSING' AND restaurant_notification_attempted_at<?))`)
          .bind(reconciliationId, resolution, reviewer, evidence, now, subjectId, now - 5 * 60 * 1000);
        update = env.DB.prepare(`UPDATE restaurant_orders SET restaurant_notification_state=?,
          restaurant_notification_error=NULL, updated_at=?
          WHERE order_id=? AND (restaurant_notification_state='UNCERTAIN' OR
            (restaurant_notification_state='PROCESSING' AND restaurant_notification_attempted_at<?))`)
          .bind(resolution, now, subjectId, now - 5 * 60 * 1000);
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
      const expected = env?.COURIER_WEBHOOK_TOKEN || '';
      if (!await constantTimeSecretMatch(expected, supplied)) return new Response('Unauthorised', { status: 401 });
      const parsed = await readJsonBodyLimited(request, 64 * 1024);
      if (!parsed.ok) return new Response(parsed.code, { status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      const body = parsed.value;
      const orders = new RestaurantMenuService(env?.DB);
      const result = await orders.updateCourierStatus({
        bookingId: body?.bookingId || body?.booking_id || body?.waybill_number,
        status: body?.status
      });
      if (!result.updated) return new Response(JSON.stringify({ status: 'not_updated', reason: result.reason }), { status: 409, headers: { 'Content-Type': 'application/json' } });
      const order = await env.DB.prepare('SELECT customer_phone, order_id FROM restaurant_orders WHERE order_id=? LIMIT 1')
        .bind(result.orderId).first();
      if (order) {
        try {
          const whatsapp = new WhatsAppTransportAdapter('GREEN_API', env);
          await whatsapp.sendMessage(order.customer_phone, { text: body.status === 'DELIVERED'
            ? `🎉 *Order delivered*\n\nYour restaurant order *${order.order_id}* has been marked delivered by the courier.`
            : `🚚 *Delivery update*\n\nYour order *${order.order_id}* status: *${String(body.status).toUpperCase()}*.` });
        } catch (error) {
          console.error('[courier-status-notification] WhatsApp send failed:', error?.message || 'unknown');
        }
      }
      return new Response(JSON.stringify({ status: 'success', deliveryUpdated: true, orderId: result.orderId }), { headers: { 'Content-Type': 'application/json' } });
    }

    return new Response('Not Found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    const scheduledAt = Number(event?.scheduledTime) || Date.now();
    const runId = String(scheduledAt);
    const tasks = [];

    const marketplaceChatPurgeTask = await runScheduledTask({
      db: env?.DB, runId, taskName: 'marketplace_temporary_chat_retention_purge', scheduledAt,
      work: async () => {
        if (!env?.DB?.prepare || typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
            env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32) throw new Error('MARKETPLACE_CHAT_STORAGE_UNAVAILABLE');
        const marketplaceTransactions = createMarketplaceTransactionStore(env.DB, {
          encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY
        });
        return marketplaceTransactions.purgeExpiredChatMessages(500);
      }
    });
    tasks.push(marketplaceChatPurgeTask);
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
        notify: async ({ provider, messageId, sender, text, senderLock, token }) => {
          if (senderLock?.lost) throw new Error('SENDER_LOCK_LOST_BEFORE_NOTICE');
          const fingerprint = JSON.stringify({ recipient: sender, text });
          const actionKey = 'inbound-recovery-notice-v1';
          const action = await claimWhatsAppInboundAction(env.DB, provider, messageId,
            actionKey, 'WHATSAPP_RECOVERY_NOTICE', fingerprint, token);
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
    // The five-minute cron also reconciles durable, consent-scoped project
    // reminder intents. It does not send WhatsApp messages.
    if (event?.cron === '*/5 * * * *') {
      const projectReminderTask = await runScheduledTask({
        db: env?.DB, runId, taskName: 'project_reminder_reconciliation', scheduledAt,
        work: async () => {
          if (!env?.DB?.prepare || typeof env.DB.batch !== 'function') {
            throw new Error('PROJECT_REMINDER_D1_UNAVAILABLE');
          }
          if (typeof env?.EXECUTION_DATA_ENCRYPTION_KEY !== 'string' ||
              env.EXECUTION_DATA_ENCRYPTION_KEY.length < 32) {
            throw new Error('PROJECT_REMINDER_ENCRYPTION_KEY_UNAVAILABLE');
          }
          const systemActorId = 'mrai-project-reminder-system';
          const projectService = createD1ProjectApplicationService({
            db: env.DB,
            encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY,
            resolveWorkspaceAuthorityContext: async () => null,
            systemActorId,
            now: () => Date.now()
          });
          const result = await runProjectReminderReconciliationPage({
            db: env.DB, service: projectService, systemActorId,
            now: Date.now(), pageSize: 50
          });
          if (result?.ok !== true) {
            const error = new Error(result?.code || 'PROJECT_REMINDER_RECONCILIATION_FAILED');
            error.code = result?.code || 'PROJECT_REMINDER_RECONCILIATION_FAILED';
            error.resultSummary = result;
            throw error;
          }
          return result;
        }
      });
      tasks.push(projectReminderTask);
      let projectReminderDeliveryTask = null;
      const deliveryConfigured = projectReminderTask.success === true &&
        typeof env?.GREEN_API_INSTANCE_ID === 'string' && !!env.GREEN_API_INSTANCE_ID &&
        typeof env?.GREEN_API_TOKEN === 'string' && !!env.GREEN_API_TOKEN &&
        typeof env?.GREEN_API_URL === 'string' && !!env.GREEN_API_URL &&
        typeof env?.GREEN_API_WEBHOOK_TOKEN === 'string' &&
        env.GREEN_API_WEBHOOK_TOKEN.length >= 24;
      if (deliveryConfigured) {
        projectReminderDeliveryTask = await runScheduledTask({
          db: env?.DB, runId, taskName: 'project_reminder_delivery', scheduledAt,
          work: async () => {
            const systemActorId = 'mrai-project-reminder-system';
            const projectService = createD1ProjectApplicationService({
              db: env.DB,
              encryptionSecret: env.EXECUTION_DATA_ENCRYPTION_KEY,
              resolveWorkspaceAuthorityContext: async () => null,
              systemActorId,
              now: () => Date.now()
            });
            const result = await runGreenApiProjectReminderDeliveryPage({
              db: env.DB, env, service: projectService, systemActorId,
              now: () => Date.now(), maxMessages: 10
            });
            if (result?.ok !== true) {
              const error = new Error(result?.code || 'PROJECT_REMINDER_DELIVERY_FAILED');
              error.code = result?.code || 'PROJECT_REMINDER_DELIVERY_FAILED';
              error.resultSummary = result;
              throw error;
            }
            return result;
          }
        });
        tasks.push(projectReminderDeliveryTask);
      }
      const accountErasureTask = await runScheduledTask({
        db: env?.DB, runId, taskName: 'privacy_account_erasure', scheduledAt,
        work: async () => {
          if (!env?.DB?.prepare || typeof env.DB.batch !== 'function') throw new Error('D1_UNAVAILABLE');
          const jobStore = createD1AccountErasureJobStore(env.DB, {
            encryptionSecret: env?.EXECUTION_DATA_ENCRYPTION_KEY
          });
          const processor = createAccountErasureJobProcessor({
            jobStore,
            eraseAccount: async ({ actorId }) => {
              const executionRuntime = createUniversalExecutionRuntime(env);
              return erasePersonalAccount({
                env, waId: actorId, googleOAuth: executionRuntime.googleOAuth || null
              });
            },
            notify: async ({ actorId, provider, outcome }) => {
              const transport = new WhatsAppTransportAdapter(provider, env);
              const text = outcome === 'ERASED'
                ? 'Your mrAI account and personal data have been deleted. Some financial records may remain in anonymised form where legally required.'
                : outcome === 'ERASED_GOOGLE_REVOCATION_UNCONFIRMED'
                  ? 'Your mrAI account data has been deleted, but Google did not confirm every access revocation. Please also remove mrAI from your Google Account security settings.'
                  : 'Your account deletion was only partially completed and needs a secure review. Please contact mrAI support; do not resend your request.';
              const sent = await transport.sendMessage(actorId, { text });
              return sent ? { ok: true } : { ok: false };
            }
          });
          const result = await processor.runOne({ now: Date.now() });
          if (result?.ok !== true && result?.code !== 'ERASURE_NOTIFICATION_PENDING') {
            throw new Error(result?.code || 'ACCOUNT_ERASURE_PROCESSING_FAILED');
          }
          return result;
        }
      });
      tasks.push(accountErasureTask);
      console.log('[scheduled] five-minute recovery and project reminder processing completed', JSON.stringify({
        runId,
        dedupeCleanupSuccess: inboundDedupeCleanupTask.success,
        recoverySuccess: inboundRecoveryTask.success,
        projectReminderReconciliationSuccess: projectReminderTask.success,
        projectReminderReconciliation: projectReminderTask.result?.result || null,
        projectReminderDeliveryConfigured: deliveryConfigured,
        projectReminderDeliverySuccess: projectReminderDeliveryTask?.success ?? null,
        projectReminderDelivery: projectReminderDeliveryTask?.result?.result || null
      }));
      return;
    }
    // The longer maintenance cron runs employment/feed tasks separately.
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

    const employment_dispatchTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'employment_dispatch', scheduledAt, work: async () => {
      // Applications remain individually approved. No adapter means no false
          // submission claim; candidates still receive the original verified apply link.
          const employment = new EmploymentJourneyEngine(env?.DB, { application: new LeverApplicationAdapter(env), aiEnv: env });
          dispatchResult = await employment.dispatchQueuedWork({ limit: 20, notifyCandidate: true });
          console.log(`Employment dispatch: ${JSON.stringify(dispatchResult)}`);
      
          employmentNotifications = await dispatchCandidateEmploymentNotifications({ db: env?.DB, env, limit: 20 });
          console.log(`Employment candidate notifications: ${JSON.stringify(employmentNotifications)}`);
    } });
    tasks.push(employment_dispatchTask);

    const courier_retryTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'courier_retry', scheduledAt, work: async () => {
      // Paid orders receive one durable courier booking attempt. Ambiguous
      // provider outcomes are never replayed; expired quotes are escalated.
      if (!env?.DB) throw new Error('D1_UNAVAILABLE');
      const now = Date.now();
      // A crash during Paystack session initialization is ambiguous. Quarantine
      // stale claims rather than creating a second checkout session.
      await env.DB.prepare(`UPDATE restaurant_orders
        SET payment_initialization_state='UNCERTAIN',
            payment_initialization_error='STALE_PAYSTACK_INITIALIZATION_CLAIM',
            updated_at=?
        WHERE payment_initialization_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      // Recover order requests that were persisted before the WhatsApp send path
      // ran. A stale PROCESSING claim is quarantined, never resent blindly.
      await env.DB.prepare(`UPDATE restaurant_orders
        SET restaurant_notification_state='UNCERTAIN',
            restaurant_notification_error='STALE_NOTIFICATION_CLAIM',
            updated_at=?
        WHERE restaurant_notification_state='PROCESSING'
          AND restaurant_notification_attempted_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();

      // Shared adapters must exist before any notification loop uses them.
      const menuService = new RestaurantMenuService(env.DB);
      const courier = new TransportAggregator({ env });
      const whatsapp = new WhatsAppTransportAdapter('GREEN_API', env);

      // Expire only unpaid orders for which no Paystack initialization is in
      // flight or uncertain. A possibly-created checkout is never invalidated
      // locally because the customer may still complete payment remotely.
      await menuService.expireUnpaidOrders(now);
      await env.DB.prepare(`UPDATE restaurant_orders
        SET food_expiry_customer_notice_state='UNCERTAIN',
            food_expiry_customer_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE food_expiry_customer_notice_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET food_expiry_owner_notice_state='UNCERTAIN',
            food_expiry_owner_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE food_expiry_owner_notice_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();

      const expiredFoodOrders = await env.DB.prepare(`SELECT o.order_id, o.customer_phone,
        o.food_expiry_customer_notice_state, o.food_expiry_owner_notice_state, m.owner_phone
        FROM restaurant_orders o LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE ((o.status='EXPIRED' AND o.payment_status='NOT_STARTED')
            OR (o.status='PAYMENT_PENDING' AND o.payment_status='PENDING' AND o.quote_expires_at<=?))
          AND (o.food_expiry_customer_notice_state='PENDING' OR o.food_expiry_owner_notice_state='PENDING')
        ORDER BY o.quote_expires_at ASC LIMIT 20`).bind(now).all();
      for (const order of expiredFoodOrders.results || []) {
        if (order.food_expiry_customer_notice_state === 'PENDING' &&
            await menuService.claimFoodExpiryNotice(order.order_id, 'customer')) {
          try {
            const message = order.payment_status === 'PENDING'
              ? `⚠️ *Delivery quote expired — do not pay this link*\n\nOrder: *${order.order_id}*\nThe courier quote expired after the Paystack link was created. The old link may still be active; mrAI cannot cancel a checkout already created at Paystack. Do not pay using it. If you already paid, do not pay again — wait for payment confirmation and contact support.`
              : `⌛ *Food order expired — no payment taken*\n\nOrder: *${order.order_id}*\nThe delivery quote expired before payment was started. This order is closed. No payment was collected. Please create a new order for a fresh courier quote.`;
            await whatsapp.sendMessage(order.customer_phone, { text: message });
            await menuService.finishFoodExpiryNotice(order.order_id, 'customer', 'SENT');
          } catch (error) {
            await menuService.finishFoodExpiryNotice(order.order_id, 'customer', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
            console.error('[food-order-expiry] customer notice uncertain:', error?.message || 'unknown');
          }
        }
        if (order.food_expiry_owner_notice_state === 'PENDING' &&
            await menuService.claimFoodExpiryNotice(order.order_id, 'owner')) {
          if (!order.owner_phone) {
            await menuService.finishFoodExpiryNotice(order.order_id, 'owner', 'REJECTED', 'OWNER_CONTACT_MISSING');
          } else {
            try {
              const message = order.payment_status === 'PENDING'
                ? `⚠️ *Delivery quote expired — hold this order*\n\nOrder: *${order.order_id}*\nThe courier quote expired after a Paystack link was created. Payment is not yet confirmed. The old link may still be active. Do not prepare or hand over food. If payment arrives, the courier booking will need support intervention.`
                : `⌛ *Food order expired — do not prepare*\n\nOrder: *${order.order_id}*\nThe courier quote expired before payment was started. The order is closed and no payment was collected. Do not prepare or hand over food for this order.`;
              await whatsapp.sendMessage(order.owner_phone, { text: message });
              await menuService.finishFoodExpiryNotice(order.order_id, 'owner', 'SENT');
            } catch (error) {
              await menuService.finishFoodExpiryNotice(order.order_id, 'owner', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
              console.error('[food-order-expiry] restaurant notice uncertain:', error?.message || 'unknown');
            }
          }
        }
      }

      const pendingRestaurantNotices = await env.DB.prepare(`SELECT o.order_id, o.customer_phone,
        o.item_name, o.delivery_address, o.customer_total_cents, o.quote_expires_at,
        m.owner_phone
        FROM restaurant_orders o JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.restaurant_notification_state='PENDING' AND o.status='PENDING_RESTAURANT'
          AND o.quote_expires_at>?
        ORDER BY o.created_at ASC LIMIT 20`).bind(now).all();
      for (const notice of pendingRestaurantNotices.results || []) {
        const claim = await env.DB.prepare(`UPDATE restaurant_orders
          SET restaurant_notification_state='PROCESSING', restaurant_notification_attempted_at=?, updated_at=?
          WHERE order_id=? AND restaurant_notification_state='PENDING' AND quote_expires_at>?`)
          .bind(Date.now(), Date.now(), notice.order_id, Date.now()).run();
        if (Number(claim?.meta?.changes || 0) !== 1) continue;
        try {
          const exists = typeof whatsapp.checkWhatsapp === 'function' ? await whatsapp.checkWhatsapp(notice.owner_phone) : null;
          if (exists === false) {
            await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='REJECTED', restaurant_notification_error='OWNER_NUMBER_NOT_ON_WHATSAPP', updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
              .bind(Date.now(), notice.order_id).run();
            continue;
          }
          await whatsapp.sendMessage(notice.owner_phone, { text: `🍽️ *New mrAI restaurant order request*\n\nOrder: *${notice.order_id}*\nCustomer: ${notice.customer_phone}\nItems: ${notice.item_name}\nDelivery: ${notice.delivery_address}\nCustomer total: R${(Number(notice.customer_total_cents) / 100).toFixed(2)}\n\nCourier quote expiry: ${new Date(Number(notice.quote_expires_at)).toLocaleString('en-ZA')}\n\nReply *ACCEPT ORDER ${notice.order_id}* or *REJECT ORDER ${notice.order_id}*. Do not prepare the order until payment and courier booking are confirmed.` });
          await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='SENT', restaurant_notification_error=NULL, updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
            .bind(Date.now(), notice.order_id).run();
        } catch (error) {
          await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='UNCERTAIN', restaurant_notification_error='WHATSAPP_SEND_OUTCOME_UNKNOWN', updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
            .bind(Date.now(), notice.order_id).run();
          console.error('[food-order-notification] scheduled send uncertain:', error?.message || 'unknown');
        }
      }
      await env.DB.prepare(`UPDATE restaurant_orders
        SET courier_booking_state='UNCERTAIN', courier_booking_error='STALE_COURIER_BOOKING_CLAIM', updated_at=?
        WHERE status='PAID' AND courier_booking_state='PROCESSING'
          AND courier_booking_attempted_at<? AND courier_booking_id IS NULL`)
        .bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET courier_failure_customer_notice_state='UNCERTAIN', courier_failure_customer_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE courier_failure_customer_notice_state='PROCESSING' AND updated_at<?
          AND courier_booking_state IN ('REJECTED','UNCERTAIN')`).bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET courier_failure_owner_notice_state='UNCERTAIN', courier_failure_owner_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE courier_failure_owner_notice_state='PROCESSING' AND updated_at<?
          AND courier_booking_state IN ('REJECTED','UNCERTAIN')`).bind(now, now - 5 * 60 * 1000).run();
      const pendingCourierOrders = await env.DB.prepare(`SELECT order_id, customer_phone, restaurant_id,
        item_name, items_json, pickup_address, delivery_address, courier_provider, courier_quote_id, quote_expires_at,
        courier_booking_state, courier_failure_customer_notice_state, courier_failure_owner_notice_state
        FROM restaurant_orders WHERE status='PAID' AND payment_status='PAID'
          AND courier_booking_id IS NULL AND courier_booking_state IN ('NOT_STARTED','REJECTED','UNCERTAIN')
          AND (quote_expires_at>? OR courier_failure_customer_notice_state='PENDING' OR courier_failure_owner_notice_state='PENDING')
        ORDER BY paid_at ASC LIMIT 20`).bind(now).all();
      // A successful courier booking is persisted before WhatsApp confirmation.
      // Claims make each recipient notice one-attempt; stale sends become
      // UNCERTAIN instead of being duplicated after an ambiguous provider result.
      await env.DB.prepare(`UPDATE restaurant_orders
        SET courier_booking_customer_notice_state='UNCERTAIN', courier_booking_customer_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE courier_booking_customer_notice_state='PROCESSING' AND updated_at<?
          AND courier_booking_id IS NOT NULL`).bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET courier_booking_owner_notice_state='UNCERTAIN', courier_booking_owner_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE courier_booking_owner_notice_state='PROCESSING' AND updated_at<?
          AND courier_booking_id IS NOT NULL`).bind(now, now - 5 * 60 * 1000).run();
      const pendingBookingNotices = await env.DB.prepare(`SELECT o.order_id, o.customer_phone,
        o.courier_booking_id, o.courier_tracking_url, o.courier_eta_minutes,
        o.courier_booking_customer_notice_state, o.courier_booking_owner_notice_state,
        m.owner_phone
        FROM restaurant_orders o JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.courier_booking_id IS NOT NULL
          AND (o.courier_booking_customer_notice_state='PENDING'
            OR o.courier_booking_owner_notice_state='PENDING')
        ORDER BY o.updated_at ASC LIMIT 20`).all();
      for (const notice of pendingBookingNotices.results || []) {
        const tracking = notice.courier_tracking_url ? `\nTrack: ${notice.courier_tracking_url}` : '';
        if (notice.courier_booking_customer_notice_state === 'PENDING' &&
            await menuService.claimCourierBookingNotice(notice.order_id, 'customer')) {
          try {
            await whatsapp.sendMessage(notice.customer_phone, { text: `🚚 *Courier booked for your paid order*\n\nOrder: *${notice.order_id}*\nETA: ${notice.courier_eta_minutes} minutes.${tracking}` });
            await menuService.finishCourierBookingNotice(notice.order_id, 'customer', 'SENT');
          } catch (error) {
            await menuService.finishCourierBookingNotice(notice.order_id, 'customer', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
            console.error('[food-order-booking-notice] customer outcome uncertain:', error?.message || 'unknown');
          }
        }
        if (notice.courier_booking_owner_notice_state === 'PENDING' &&
            await menuService.claimCourierBookingNotice(notice.order_id, 'owner')) {
          if (!notice.owner_phone) {
            await menuService.finishCourierBookingNotice(notice.order_id, 'owner', 'REJECTED', 'OWNER_CONTACT_MISSING');
            continue;
          }
          try {
            await whatsapp.sendMessage(notice.owner_phone, { text: `💳 Payment verified and courier booked for order *${notice.order_id}*. ETA: ${notice.courier_eta_minutes} minutes. Do not hand over the order until courier collection.` });
            await menuService.finishCourierBookingNotice(notice.order_id, 'owner', 'SENT');
          } catch (error) {
            await menuService.finishCourierBookingNotice(notice.order_id, 'owner', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
            console.error('[food-order-booking-notice] restaurant outcome uncertain:', error?.message || 'unknown');
          }
        }
      }
      for (const order of pendingCourierOrders.results || []) {
        const quoteExpired = Number(order.quote_expires_at) <= now;
        if (order.courier_booking_state === 'NOT_STARTED' && quoteExpired) {
          if (!await menuService.claimCourierBooking(order.order_id)) continue;
          await menuService.markCourierBookingRejected(order.order_id, 'COURIER_QUOTE_EXPIRED');
          order.courier_booking_state = 'REJECTED';
        }
        if (['REJECTED','UNCERTAIN'].includes(order.courier_booking_state) || quoteExpired) {
          const owner = await env.DB.prepare('SELECT owner_phone FROM restaurant_menus WHERE restaurant_id=? LIMIT 1')
            .bind(order.restaurant_id).first();
          const customerMessage = quoteExpired
            ? `⚠️ *Delivery needs attention — payment received*\n\nOrder: *${order.order_id}*\nYour payment is confirmed, but the courier quote expired before a booking could be confirmed. No courier has been booked. A new delivery arrangement is required.`
            : `⚠️ *Courier booking needs reconciliation*\n\nOrder: *${order.order_id}*\nYour payment is confirmed, but mrAI cannot confirm whether the courier accepted the booking. We have locked this attempt to prevent duplicates. Support must reconcile it before another booking is attempted.`;
          if (order.courier_failure_customer_notice_state === 'PENDING' &&
              await menuService.claimCourierFailureNotice(order.order_id, 'customer')) {
            try {
              await whatsapp.sendMessage(order.customer_phone, { text: customerMessage });
              await menuService.finishCourierFailureNotice(order.order_id, 'customer', 'SENT');
            } catch (error) {
              await menuService.finishCourierFailureNotice(order.order_id, 'customer', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
              console.error('[food-order-courier-alert] customer outcome uncertain:', error?.message || 'unknown');
            }
          }
          if (order.courier_failure_owner_notice_state === 'PENDING' &&
              await menuService.claimCourierFailureNotice(order.order_id, 'owner')) {
            if (!owner?.owner_phone) {
              await menuService.finishCourierFailureNotice(order.order_id, 'owner', 'REJECTED', 'OWNER_CONTACT_MISSING');
            } else {
              try {
                await whatsapp.sendMessage(owner.owner_phone, { text: quoteExpired
                  ? `⚠️ Paid order *${order.order_id}* has no courier booking because its quote expired. Do not prepare or hand over the order until a new delivery arrangement is confirmed.`
                  : `⚠️ Paid order *${order.order_id}* has an uncertain courier booking outcome. Do not prepare or hand over the order until support reconciles the courier record.` });
                await menuService.finishCourierFailureNotice(order.order_id, 'owner', 'SENT');
              } catch (error) {
                await menuService.finishCourierFailureNotice(order.order_id, 'owner', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
                console.error('[food-order-courier-alert] restaurant outcome uncertain:', error?.message || 'unknown');
              }
            }
          }
          continue;
        }
        if (order.courier_booking_state !== 'NOT_STARTED' || !await menuService.claimCourierBooking(order.order_id)) continue;
        const booking = await courier.bookLiveDelivery({
          orderId: order.order_id, providerId: order.courier_provider,
          providerQuoteId: order.courier_quote_id, pickupLocation: order.pickup_address,
          dropoffLocation: order.delivery_address,
          items: getFoodOrderItems(order)
        });
        if (!booking?.success) {
          if (isRetryableCourierBookingFailure(booking)) {
            const reset = await menuService.releaseCourierBookingForSafeRetry(order.order_id);
            if (!reset) {
              const attempts = await menuService.getCourierBookingAttemptCount(order.order_id);
              if (attempts === 3) await menuService.markCourierBookingRetryExhausted(order.order_id);
              else await menuService.markCourierBookingUncertain(order.order_id, 'SAFE_RETRY_STATE_RESET_FAILED');
            }
          } else if (booking?.errorCode === 'COURIER_BOOKING_REJECTED') {
            await menuService.markCourierBookingRejected(order.order_id, booking.errorCode);
          } else {
            await menuService.markCourierBookingUncertain(order.order_id, booking?.errorCode || 'PROVIDER_OUTCOME_UNKNOWN');
          }
          continue;
        }
        const saved = await menuService.recordCourierBooking({
          orderId: order.order_id, bookingId: booking.bookingId,
          trackingUrl: booking.trackingUrl, etaMinutes: booking.etaMinutes
        });
        if (!saved.updated) {
          // The provider may already have booked the courier. Leave PROCESSING locked
          // for reconciliation; never submit the same delivery again automatically.
          continue;
        }
        // Confirmation delivery is handled only by the durable notice outbox
        // on the next scheduled pass. Sending inline here would leave the outbox
        // PENDING and cause duplicate WhatsApp confirmations.
      }
    } });
    tasks.push(courier_retryTask);

    const sentinel_healthTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'sentinel_health', scheduledAt, work: async () => {
      const sentinel = new SentinelSelfHealingMonitor(env?.DB, env?.SESSIONS_KV, env?.CATALOG_CACHE_KV);
          healthReport = await sentinel.runHealthCheckAndSelfHeal();
      
          console.log(`Sentinel Scheduled Job: Cleaned ${draftResult.cleanedCount} drafts. Report: ${healthReport.ownerAlertMessage}`);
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
