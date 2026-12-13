import { consumeApiRateLimit } from './security/apiRateLimit.js';
import { runScheduledTask } from './lib/scheduledJobs.js';
import { AgentExecutionEngine } from './lib/executionEngine.js';
import { calculatePricing, getPricingConfig } from './lib/pricing.js';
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
import { WhatsAppSessionEngine } from './whatsapp/sessionEngine.js';
import { RestaurantMenuService } from './commerce/restaurantMenus.js';
import { calculateFoodDeliveryPrice } from './commerce/foodPricing.js';
import { buildFoodDeliveryRecoveryApprovalPayload } from './commerce/restaurantMenus.js';
import { hashApprovalPayload } from './lib/approvalLedger.js';
import { FoodRefundService } from './commerce/foodRefunds.js';
import { FoodDeliveryRecoveryRefundService } from './commerce/foodDeliveryRecoveryRefunds.js';
import { fetchFoodSettlementEvidence } from './commerce/foodSettlementReconciliation.js';
import { settleVerifiedFoodOrder } from './commerce/foodPaymentSettlement.js';
import { SentinelSelfHealingMonitor } from './sentinel/sentinel.js';
import { ExternalAgentInteropAdapter } from './network/interop.js';
import { AgentMatchingEngine } from './network/matching.js';
import { NetworkDiscovery } from './network/discovery.js';
import { MCPServerAdapter } from './network/mcpServer.js';
import { P2PCommerceEngine } from './trust/p2pFeatures.js';
import { A2ACommerceEngine } from './trust/a2aCommerce.js';
import { RecruitmentContractEngine } from './employment/msaContract.js';
import { transcribeVoiceNote } from './voice.js';
import { startKrosAiOutboundCall } from './voiceCalling/krosai.js';
import { SouthAfricanVacancyFeed, AdzunaSouthAfricaFeed, LeverPublicVacancyFeed } from './employment/vacancyFeeds.js';
import { EmploymentJourneyEngine } from './employment/journeyEngine.js';
import { JobSeekerOnboardingEngine, getJobSeekerCurrentQuestion, getJobSeekerAnswerContract } from './employment/jobOnboarding.js';
import { createUniversalExecutionRuntime } from './execution/runtime.js';
import { LeverApplicationAdapter } from './employment/leverApplicationAdapter.js';
import { provisionLeverEmployerCredential, reviewLeverEmployerVerification, listPendingEmployerIntegrations, submitEmployerRegistration, listPendingEmployerRegistrations, reviewEmployerRegistration, linkEmployerVacancySource } from './employment/leverCredentials.js';
import { issueEmployerRecruitmentToken, revokeEmployerRecruitmentToken, listEmployerApplicants, updateEmployerApplicationStatus, dispatchCandidateEmploymentNotifications } from './employment/employerRecruitment.js';
import { saveJobResume } from './employment/resumeStorage.js';

import { buildCv, getCvMissingFields, isCvRejectionCommand, getCvStorage } from './employment/cvBuilder.js';
import { renderCvPdf } from './employment/cvPdf.js';
import { interpretMessage, logInterpretation, readInterpretations, formatInterpretations, isAiDebugCommand } from './intentLayer.js';
import { INTENT_WHITELIST } from './intentLayer.js';
import { createInterpretationEnvelope } from './lib/interpretationEnvelope.js';
import { isProfessionalAdviceRequest, PROFESSIONAL_ADVICE_BLOCK_MESSAGE } from './lib/professionalAdvicePolicy.js';
import { getRuleBookFlow } from './lib/ruleBookRegistry.js';
import { getHeavyweightGuide } from './lib/heavyweightGuides.js';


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

export async function claimWhatsAppInboundEvent(db, provider, messageId, payload = null) {
  const source = String(provider || '');
  const id = String(messageId || '').trim();
  if (!id) return { claimed: false, deduplicated: true, reason: 'MISSING_EVENT_ID' };
  if (!['GREEN_API', 'META_WEBHOOK'].includes(source) || id.length > 256) {
    return { claimed: false, deduplicated: true, reason: 'INVALID_EVENT_ID' };
  }
  if (!db?.prepare) throw new Error('DURABLE_INBOUND_DEDUPLICATION_UNAVAILABLE');
  const now = Date.now();
  const token = crypto.randomUUID();
  const safePayload = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? JSON.stringify({
        sender: String(payload.sender || '').slice(0, 128),
        messageText: String(payload.messageText || '').slice(0, 12000),
        buttonPayload: payload.buttonPayload ? String(payload.buttonPayload).slice(0, 500) : null,
        location: payload.location && typeof payload.location === 'object'
          ? { latitude: Number(payload.location.latitude), longitude: Number(payload.location.longitude) }
          : null,
        receivedAt: now
      })
    : null;
  const inserted = await db.prepare(`INSERT OR IGNORE INTO whatsapp_inbound_events
    (provider, message_id, received_at, status, processing_token, updated_at, payload_json)
    VALUES (?, ?, ?, 'PROCESSING', ?, ?, ?)`)
    .bind(source, id, now, token, now, safePayload).run();
  if (Number(inserted?.meta?.changes || 0) === 1) return { claimed: true, deduplicated: true, duplicate: false, token };
  const reclaimed = await db.prepare(`UPDATE whatsapp_inbound_events
    SET status='PROCESSING', processing_token=?, updated_at=?, last_error=NULL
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
  if (lock?.reason === 'MISSING_EVENT_ID' || lock?.reason === 'INVALID_EVENT_ID') {
    return new Response(JSON.stringify({
      success: false, retry: false, duplicate: false,
      error: 'INBOUND_EVENT_ID_REQUIRED'
    }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' }
    });
  }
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
  if (!token) return;
  await db.prepare(`UPDATE whatsapp_inbound_events SET status='COMPLETED',
    processing_token=NULL, completed_at=?, updated_at=?
    WHERE provider=? AND message_id=? AND status='PROCESSING' AND processing_token=?`)
    .bind(Date.now(), Date.now(), provider, messageId, token).run();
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

export function isRetryableCourierBookingFailure(booking) {
  // Only an explicit provider response that guarantees no booking was created
  // may be retried. Timeouts, 5xx, malformed acknowledgements and persistence
  // failures are ambiguous and require reconciliation instead.
  return booking?.success !== true && booking?.errorCode === 'COURIER_BOOKING_SAFE_TO_RETRY';
}

export function getFoodOrderItems(order) {
  const rawItems = String(order?.items_json || '').trim();
  if (rawItems) {
    let parsed;
    try { parsed = JSON.parse(rawItems); } catch { return []; }
    if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 20 || !parsed.every(item =>
      typeof item?.name === 'string' && item.name.trim() &&
      Number.isSafeInteger(item.priceCents) && item.priceCents > 0 &&
      (item.quantity === undefined || (Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 20)))) {
      return [];
    }
    return parsed.map(item => ({
      name: item.name, quantity: item.quantity === undefined ? 1 : item.quantity, category: 'Food'
    }));
  }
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

export function getFoodPaymentSettlementEvidence(order, paymentData) {
  const restaurantCode = String(order?.paystack_restaurant_subaccount_code || '');
  const courierCode = String(order?.paystack_courier_subaccount_code || '');
  const shares = paymentData?.split?.shares;
  const subaccounts = Array.isArray(shares?.subaccounts) ? shares.subaccounts : [];
  const credits = new Map(subaccounts.map(item =>
    [String(item?.subaccount_code || ''), Number(item?.amount)]));
  const fee = Number.isSafeInteger(paymentData?.fees) && paymentData.fees >= 0
    ? paymentData.fees : null;
  return {
    splitVerified: isValidFoodSplitPayment(order, paymentData),
    actualRestaurantShareCents: credits.get(restaurantCode),
    actualCourierShareCents: credits.get(courierCode),
    actualIntegrationShareCents: shares?.integration,
    actualPaystackShareCents: shares?.paystack,
    paystackFeeCents: fee
  };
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

export function getFoodDeliveryRecoveryPaymentEvidence(offer, paymentData) {
  const courierCode = String(offer?.paystack_courier_subaccount_code || '');
  const expectedCourier = Number(offer?.expected_courier_share_cents);
  const expectedPlatform = Number(offer?.expected_platform_share_cents);
  const split = paymentData?.split;
  const metadata = paymentData?.metadata;
  const formula = split?.formula;
  const actual = split?.shares;
  const formulaAccounts = Array.isArray(formula?.subaccounts) ? formula.subaccounts : [];
  const actualAccounts = Array.isArray(actual?.subaccounts) ? actual.subaccounts : [];
  const formulaEntry = formulaAccounts.length === 1 ? formulaAccounts[0] : null;
  const actualEntry = actualAccounts.length === 1 ? actualAccounts[0] : null;
  const integration = Number(actual?.integration);
  const paystack = Number(actual?.paystack);
  const fee = Number.isSafeInteger(paymentData?.fees) && paymentData.fees >= 0
    ? paymentData.fees : null;
  const valid = /^ACCT_[A-Za-z0-9]{6,}$/.test(courierCode) &&
    Number.isSafeInteger(expectedCourier) && expectedCourier > 0 &&
    Number.isSafeInteger(expectedPlatform) && expectedPlatform >= 0 &&
    Number(paymentData?.amount) === expectedCourier + expectedPlatform &&
    metadata?.order_type === 'FOOD_DELIVERY_RECOVERY' &&
    String(metadata?.order_id || '') === String(offer?.order_id || '') &&
    String(metadata?.approval_id || '') === String(offer?.approval_id || '') &&
    String(metadata?.reference || '') === String(offer?.payment_reference || '') &&
    formula?.type === 'flat' && formula?.bearer_type === 'account' &&
    actualAccounts.length === 1 && formulaAccounts.length === 1 &&
    String(formulaEntry?.subaccount_code || '') === courierCode &&
    Number(formulaEntry?.share) === expectedCourier &&
    String(actualEntry?.subaccount_code || '') === courierCode &&
    Number(actualEntry?.amount) === expectedCourier &&
    Number.isSafeInteger(integration) && integration >= 0 &&
    Number.isSafeInteger(paystack) && paystack >= 0 &&
    integration + paystack === expectedPlatform;
  return {
    splitVerified: valid,
    actualCourierShareCents: Number.isSafeInteger(Number(actualEntry?.amount)) ? Number(actualEntry.amount) : null,
    actualIntegrationShareCents: Number.isSafeInteger(integration) ? integration : null,
    actualPaystackShareCents: Number.isSafeInteger(paystack) ? paystack : null,
    paystackFeeCents: fee
  };
}

export function isValidFoodSplitPayment(order, paymentData) {
  const restaurantCode = String(order?.paystack_restaurant_subaccount_code || '');
  const courierCode = String(order?.paystack_courier_subaccount_code || '');
  const restaurantShare = Number(order?.expected_restaurant_share_cents);
  const courierShare = Number(order?.expected_courier_share_cents);
  const platformShare = Number(order?.expected_platform_share_cents);
  const split = paymentData?.split;
  const formula = split?.formula;
  const actual = split?.shares;
  if (!/^ACCT_[A-Za-z0-9]{6,}$/.test(restaurantCode) ||
      !/^ACCT_[A-Za-z0-9]{6,}$/.test(courierCode) || restaurantCode === courierCode ||
      !Number.isSafeInteger(restaurantShare) || restaurantShare <= 0 ||
      !Number.isSafeInteger(courierShare) || courierShare <= 0 ||
      !Number.isSafeInteger(platformShare) || platformShare < 0 ||
      restaurantShare + courierShare + platformShare !== Number(paymentData?.amount) ||
      formula?.type !== 'flat' || formula?.bearer_type !== 'account' ||
      !Array.isArray(formula?.subaccounts) || formula.subaccounts.length !== 2 ||
      !Array.isArray(actual?.subaccounts) || actual.subaccounts.length !== 2 ||
      !Number.isSafeInteger(actual?.integration) || actual.integration < 0 ||
      !Number.isSafeInteger(actual?.paystack) || actual.paystack < 0 ||
      actual.integration + actual.paystack !== platformShare) return false;

  const formulaShares = new Map(formula.subaccounts.map(item =>
    [String(item?.subaccount_code || ''), Number(item?.share)]));
  const actualShares = new Map(actual.subaccounts.map(item =>
    [String(item?.subaccount_code || ''), Number(item?.amount)]));
  return formulaShares.size === 2 && actualShares.size === 2 &&
    formulaShares.get(restaurantCode) === restaurantShare &&
    formulaShares.get(courierCode) === courierShare &&
    actualShares.get(restaurantCode) === restaurantShare &&
    actualShares.get(courierCode) === courierShare;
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

export function isFoodCourierQuoteExpiredWhenReady(order, now = Date.now()) {
  const expiresAt = Number(order?.quote_expires_at);
  return order?.prep_status === 'READY' &&
    Number.isSafeInteger(expiresAt) && expiresAt > 0 &&
    Number.isFinite(now) && now >= expiresAt;
}

export function isFoodCourierQuoteValidForBooking(order, now = Date.now()) {
  const paidAt = Number(order?.paid_at);
  const quoteExpiresAt = Number(order?.quote_expires_at);
  return Number.isSafeInteger(paidAt) && paidAt > 0 &&
    Number.isSafeInteger(quoteExpiresAt) && quoteExpiresAt > 0 &&
    paidAt < quoteExpiresAt && Number.isFinite(now) && now < quoteExpiresAt;
}

async function fulfillVerifiedFoodOrder({ order }) {
  // A payment webhook proves payment only. Restaurant preparation and the
  // courier handover are separate lifecycle steps. The scheduled dispatcher
  // is the sole path that may book Picup, after prep_status='READY' is
  // durably confirmed and the atomic courier claim succeeds.
  if (order?.status !== 'PAID' || order?.payment_status !== 'PAID' ||
      order?.payment_split_state !== 'VERIFIED') {
    return { booking: null, deferred: true, reason: 'PAYMENT_NOT_DURABLY_VERIFIED' };
  }
  return { booking: null, deferred: true, reason: 'AWAITING_RESTAURANT_READY' };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method;

    // Short-lived bearer URL for a generated candidate CV; PDF bytes remain in private KV.
    const cvDownloadMatch = path.match(/^\/employment\/cv-download\/([a-f0-9]{64})$/);
    if (cvDownloadMatch && method === 'GET') {
      const resumeStore = getCvStorage(env);
      const encoded = await resumeStore?.get?.(`generated-cv/${cvDownloadMatch[1]}`);
      if (!encoded) return new Response('This CV link has expired.', { status: 404, headers: { 'Cache-Control': 'no-store' } });
      try {
        const raw = atob(encoded);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return new Response(bytes, { headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': 'attachment; filename="mrAI-CV.pdf"',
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
        for (const inboundItem of inboundItems) {
          const greenMessage = inboundItem.greenMessage;
          const metaMessage = inboundItem.metaMessage;
          let inboundEventClaim = null;
          let inboundPhase = 'SAFE_PREPARATION';
          let inboundProvider = providerType;
          let inboundMessageIdForOutcome = null;
          const inboundResponse = async (...args) => {
            if (inboundEventClaim?.token && inboundProvider && inboundMessageIdForOutcome) {
              await completeWhatsAppInboundEvent(env?.DB, inboundProvider, inboundMessageIdForOutcome, inboundEventClaim.token);
            }
            return new Response(...args);
          };
          let sender;
          let messageText;
          let buttonPayload;
          let locationObj;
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
          }
          const messageResult = await (async () => {
            try {
        // Claim the provider's stable message ID before transcription, state changes,
        // or outbound sends. This is one atomic D1 insert, not a sender/session lock.
        if (sender) {
          // Stable provider identity is mandatory for every replyable event.
          // Missing IDs must never fall through to a fresh random nonce and execution.
          inboundProvider = providerType;
          inboundMessageIdForOutcome = inboundMessageId;
          inboundEventClaim = await claimWhatsAppInboundEvent(env?.DB, providerType, inboundMessageId, {
            sender, messageText, buttonPayload, location: locationObj
          });
          if (!inboundEventClaim.claimed) {
            return getWhatsAppDuplicateInboundResponse(inboundEventClaim);
          }
        }
        // Voice notes: transcribe, then handle exactly like typed text. Always show what was heard.
        // Voice notes: transcribe, then handle exactly like typed text. Always show what was heard.
        let voiceHeard = null;
        if (greenMessage && (greenMessage.audio || greenMessage.unsupportedMedia) && sender) {
          const earlyTransport = new WhatsAppTransportAdapter(providerType, env);
          if (greenMessage.unsupportedMedia && !String(messageText).trim()) {
            inboundPhase = 'SIDE_EFFECT';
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
              await earlyTransport.sendMessage(sender, { text: `🎙️ I couldn't make out that voice note. Please send it again a bit closer to the phone, or type what you need.` });
              return await inboundResponse(JSON.stringify({ success: true, handled: 'voice-failed' }), { headers: { 'Content-Type': 'application/json' } });
            }
          }
        }

        if (!sender || (!String(messageText).trim() && !buttonPayload && !locationObj && !greenMessage?.media)) {
          console.log(`[greenapi-webhook] ignored: no replyable message content (sender=${sender || 'none'})`);
          return await inboundResponse(JSON.stringify({ success: true, ignored: true }), {
            headers: { 'Content-Type': 'application/json' }
          });
        }

        const sessionEngine = new WhatsAppSessionEngine(env?.SESSIONS_KV, env?.USERS_KV, env?.CATALOG_CACHE_KV, env?.DB, env);
        const transportAdapter = new WhatsAppTransportAdapter(providerType, env);
        if (greenMessage?.media?.kind === 'document') {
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
          intakeSession.pendingDocumentIntake = { objectKey: stored.key, fileName: stored.fileName, contentType: stored.contentType, stateVersion: 1 };
          if (profile.name) intakeSession.onboardingStep = 'ONBOARDING_COMPLETED';
          await sessionEngine.saveSession(sender, intakeSession);
          const onboardingReply = !profile.name
            ? await sessionEngine.handleIncomingMessage(sender, 'hello')
            : null;
          const suggestionText = stored.classification
            ? `Automated document classification result: *${stored.classification.toLowerCase()}* (${stored.confidence} confidence). Please confirm whether this label is correct by replying *${stored.classification}*, or reply *OTHER* if it is not.`
            : `I could not reliably identify the document type from its text. Please tell me what it is: *CV*, *QUALIFICATION*, *REFERENCE*, or *OTHER*.`;
          const reply = onboardingReply?.text
            ? `I received *${stored.fileName}* and saved it privately. ${stored.extractedText ? `I extracted readable text (${stored.extractionMethod || 'document text'}).` : 'I could not extract readable text; it may be scanned, image-only, or an unsupported Word structure.'}\n\n${onboardingReply.text}`
            : `I received *${stored.fileName}* and saved it privately. ${stored.extractedText ? `I extracted its text for matching (${stored.extractionMethod || 'document text'}).` : 'I could not extract readable text; it may be scanned, image-only, or an unsupported Word structure.'}\n\n${suggestionText}`;
          await transportAdapter.sendMessage(sender, { text: reply });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'document-saved-pending-classification' }), { headers: { 'Content-Type': 'application/json' } });
        }
        inboundPhase = 'SIDE_EFFECT';
        if (greenMessage?.media) {
          const ownerSession = await sessionEngine.getSession(sender);
          if (ownerSession.restaurantMenuStep !== 'ITEMS') {
            await transportAdapter.sendMessage(sender, { text: 'To add a restaurant menu photo, first send *add my restaurant* or *update my menu* and follow the WhatsApp steps. I only process menu photos during menu setup.' });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'menu-photo-outside-setup' }), { headers: { 'Content-Type': 'application/json' } });
          }
          const extracted = await extractRestaurantMenuFromImage(env, greenMessage.media);
          if (!extracted.ok) {
            await transportAdapter.sendMessage(sender, { text: extracted.reason });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'menu-photo-unreadable' }), { headers: { 'Content-Type': 'application/json' } });
          }
          messageText = extracted.text;
        }
        // Every free-form WhatsApp text message must pass through AI interpretation.
        // AI receives the current journey context, but that context is data, not authority.
        const incomingForIntent = String(messageText || '').trim();
        let frontDoorInterpretation = null;
        let frontDoorAiFailure = null;
        const savedEmploymentState = env?.USERS_KV && sender
          ? await new JobSeekerOnboardingEngine(env.USERS_KV).getOnboardingState(sender)
          : null;
        // Supply the AI with the exact active WhatsApp journey, not just the
        // employment onboarding state. This makes approvals and multi-step
        // Google Workspace drafts answerable only when the whole message
        // genuinely answers the currently displayed question.
        const savedWhatsAppSession = sender ? await sessionEngine.getSession(sender) : {};
        const savedWhatsAppProfile = sender ? await sessionEngine.onboardingEngine.getUserProfile(sender) : {};
        if (sender && !savedWhatsAppSession.pendingLeverQuestions?.applicationId && sessionEngine.employmentJourney?.getPendingLeverQuestions) {
          try {
            const durableQuestions = await sessionEngine.employmentJourney.getPendingLeverQuestions(sender);
            if (durableQuestions?.success && durableQuestions.pending) {
              savedWhatsAppSession.pendingLeverQuestions = {
                ...durableQuestions.pending,
                stateVersion: Number(durableQuestions.pending.stateVersion) || 1
              };
              await sessionEngine.saveSession(sender, savedWhatsAppSession);
            }
          } catch (restoreError) {
            console.error('[intent-gate] employer question context restore failed:', restoreError?.message || 'unknown');
          }
        }
        let restoredDocumentState = false;
        if (!savedWhatsAppSession.pendingDocumentIntake && savedWhatsAppProfile?.pendingDocumentIntake?.objectKey) {
          savedWhatsAppSession.pendingDocumentIntake = { ...savedWhatsAppProfile.pendingDocumentIntake };
          restoredDocumentState = true;
        }
        if (!savedWhatsAppSession.pendingDocumentIntake && Array.isArray(savedWhatsAppProfile?.pendingDocuments)) {
          const resumableDocument = [...savedWhatsAppProfile.pendingDocuments].reverse().find(doc =>
            doc?.objectKey && !doc.classification && !doc.classificationConfirmed
          );
          if (resumableDocument) {
            savedWhatsAppSession.pendingDocumentIntake = {
              objectKey: resumableDocument.objectKey,
              fileName: resumableDocument.fileName,
              contentType: resumableDocument.contentType,
              stateVersion: 1
            };
            restoredDocumentState = true;
          }
        }
        if (savedWhatsAppSession.pendingDocumentIntake && !savedWhatsAppSession.pendingCvProfileDraft &&
            savedWhatsAppProfile?.pendingCvProfileDraft) {
          savedWhatsAppSession.pendingCvProfileDraft = savedWhatsAppProfile.pendingCvProfileDraft;
          restoredDocumentState = true;
        }
        if (restoredDocumentState) await sessionEngine.saveSession(sender, savedWhatsAppSession);
        let pendingSentinelApproval = null;
        if (env?.DB?.prepare && sender) {
          try {
            const row = await env.DB.prepare(
              'SELECT payload_json, payload_hash, expires_at FROM sentinel_approvals WHERE user_id = ?'
            ).bind(String(sender)).first();
            if (row?.payload_json) {
              const payload = JSON.parse(row.payload_json);
              pendingSentinelApproval = {
                action: String(payload.action || ''),
                ref: String(payload.ref || ''),
                to: String(payload.to || ''),
                payloadHash: String(row.payload_hash || ''),
                expiresAt: Number(row.expires_at) || null
              };
            }
          } catch (error) {
            console.error('[intent-gate] pending approval context unavailable:', error?.message || error);
          }
        }
        const whatsappJourney = (() => {
          if (pendingSentinelApproval) return {
            type: 'sentinel-action-approval',
            step: 'AWAITING_APPROVAL',
            stateVersion: Number(pendingSentinelApproval.stateVersion) || 1,
            currentQuestion: pendingSentinelApproval.action === 'PLACE_PHONE_CALL'
              ? 'A specific phone call is awaiting approval. Reply YES to place only that exact call, or NO to cancel.'
              : 'A specific outbound document/message is awaiting approval. Reply YES to send only that exact item, or NO to cancel.',
            answerContract: { type: 'choice', values: ['yes', 'no'] },
            knownFields: [pendingSentinelApproval.action, pendingSentinelApproval.ref, pendingSentinelApproval.to, pendingSentinelApproval.payloadHash].filter(Boolean)
          };
          const pendingOffer = savedWhatsAppSession?.offer;
          if (pendingOffer?.command && Number(pendingOffer.at) > 0 &&
              Date.now() - Number(pendingOffer.at) < 15 * 60 * 1000) return {
            type: 'conversational-offer',
            step: 'AWAITING_OFFER_CONFIRMATION',
            stateVersion: 1,
            currentQuestion: 'mrAI has offered this exact preparation action: ' + String(pendingOffer.command).slice(0, 120) + '. The user may accept only this offer with YES or decline with NO. A different request must be classified as a new task.',
            answerContract: { type: 'choice', values: ['yes', 'no'] },
            knownFields: [String(pendingOffer.command).slice(0, 120)]
          };
          const pending = savedWhatsAppSession?.pendingUniversalExecution;
          if (pending) return {
            type: 'google-workspace-action-approval',
            step: 'AWAITING_APPROVAL',
            stateVersion: Number(pending.previewVersion) || 1,
            currentQuestion: `The exact ${pending.service || 'Google Workspace'} action preview is awaiting approval. Reply YES to perform only that exact preview, or NO to cancel it.`,
            answerContract: { type: 'choice', values: ['yes', 'no'] },
            knownFields: [pending.id, pending.previewVersion, pending.service, pending.action].filter(Boolean)
          };
          const stockApproval = savedWhatsAppSession?.restaurantStockApproval;
          if (stockApproval) return {
            type: 'restaurant-stock-approval',
            step: 'AWAITING_APPROVAL',
            stateVersion: Number(stockApproval.stateVersion) || 1,
            currentQuestion: 'This exact restaurant stock change is awaiting approval: ' +
              String(stockApproval.available ? 'MARK AVAILABLE' : 'MARK SOLD OUT') +
              ' for ' + String(stockApproval.itemName || 'the selected menu item') +
              '. Reply YES to approve only this change, or NO to cancel it.',
            answerContract: { type: 'choice', values: ['yes', 'no'] },
            knownFields: [stockApproval.restaurantId, stockApproval.itemId, stockApproval.itemName,
              stockApproval.approvalId, stockApproval.payloadHash].filter(Boolean)
          };
          const submission = savedWhatsAppSession?.pendingAgentExecution;
          if (submission) return {
            type: 'official-submission-approval',
            step: 'AWAITING_APPROVAL',
            stateVersion: Number(submission.previewVersion) || 1,
            currentQuestion: 'The prepared official submission pack is awaiting your explicit approval. Reply SUBMIT to approve this exact pack, or CANCEL to cancel it.',
            answerContract: { type: 'choice', values: ['submit', 'cancel'] },
            knownFields: [submission.executionId, submission.destinationId, submission.payloadHash].filter(Boolean)
          };
          if (savedWhatsAppSession?.pendingAccountErasure) return {
            type: 'account-erasure-confirmation',
            step: 'AWAITING_CONFIRMATION',
            currentQuestion: 'Account deletion is pending. Reply CONFIRM DELETE MY ACCOUNT to proceed, or CANCEL to keep the account.',
            answerContract: { type: 'choice', values: ['confirm delete my account', 'cancel'] },
            knownFields: ['personal account erasure']
          };
          if (savedWhatsAppSession?.pendingPublicRestaurantBrand) return {
            type: 'public-restaurant-location',
            step: 'AWAITING_AREA',
            stateVersion: Number(savedWhatsAppSession.pendingPublicRestaurantBrandVersion) || 1,
            currentQuestion: 'Which suburb and city should I check for the nearest branch of the restaurant chain already selected?',
            answerContract: { type: 'free_text', maxLength: 120 },
            knownFields: [savedWhatsAppSession.pendingPublicRestaurantBrand]
          };
          if (savedWhatsAppSession?.cvAwaiting) return {
            type: 'cv-experience-and-skills',
            step: 'AWAITING_WORK_HISTORY',
            stateVersion: Number(savedWhatsAppSession.cvAwaitingVersion) || 1,
            currentQuestion: 'The CV is awaiting the user’s own work history and practical skills. They may provide those facts or say SKIP; do not invent experience.',
            answerContract: { type: 'free_text', maxLength: 1500, sensitiveDataForbidden: true },
            knownFields: ['CV draft exists']
          };
          if (savedWhatsAppSession?.pendingDocumentIntake) {
            const hasProfileDraft = Boolean(savedWhatsAppSession.pendingCvProfileDraft);
            return {
              type: hasProfileDraft ? 'document-profile-confirmation' : 'document-classification',
              step: hasProfileDraft ? 'AWAITING_CV_PROFILE_DECISION' : 'AWAITING_DOCUMENT_TYPE',
              stateVersion: Number(savedWhatsAppSession.pendingDocumentIntake.stateVersion) || 1,
              currentQuestion: hasProfileDraft
                ? 'The extracted CV details are shown for review. Choose whether to add those exact extracted details to the private career profile, or attach the original CV only without importing details.'
                : 'A document has been received and stored privately. Identify its type so it can be filed correctly.',
              answerContract: hasProfileDraft
                ? { type: 'choice', values: ['CONFIRM CV DETAILS', 'CONFIRM PROFILE', 'YES, ADD DETAILS', 'CV ONLY', 'KEEP CV ONLY', 'DO NOT ADD DETAILS'] }
                : { type: 'choice', values: ['CV', 'RESUME', 'QUALIFICATION', 'CERTIFICATE', 'REFERENCE', 'OTHER'] },
              knownFields: [savedWhatsAppSession.pendingDocumentIntake.fileName].filter(Boolean)
            };
          }
          if (savedWhatsAppSession?.pendingLeverQuestions?.applicationId) {
            const pending = savedWhatsAppSession.pendingLeverQuestions;
            const question = pending.questions?.[pending.index || 0];
            if (question) return {
              type: 'employer-application-questions',
              step: String(pending.index || 0),
              stateVersion: Number(pending.stateVersion) || 1,
              currentQuestion: question.label,
              answerContract: { type: 'free_text', maxLength: 1000, sensitiveDataForbidden: true },
              knownFields: [pending.title, pending.companyName, pending.applicationRef].filter(Boolean)
            };
          }
          if (savedWhatsAppSession?.pendingLeverQuestions?.applicationId) {
            const pending = savedWhatsAppSession.pendingLeverQuestions;
            const question = pending.questions?.[pending.index || 0];
            if (question) return {
              type: 'employer-application-questions',
              step: String(pending.index || 0),
              stateVersion: Number(pending.stateVersion) || 1,
              currentQuestion: question.label,
              answerContract: { type: 'free_text', maxLength: 1000, sensitiveDataForbidden: true },
              knownFields: [pending.title, pending.companyName, pending.applicationRef].filter(Boolean)
            };
          }
          if (savedWhatsAppSession?.pendingDestinationClarification) {
            const candidates = savedWhatsAppSession.pendingDestinationClarification.candidates || [];
            return {
              type: 'destination-clarification',
              step: 'AWAITING_DESTINATION_CHOICE',
              stateVersion: Number(savedWhatsAppSession.pendingDestinationClarification.stateVersion) || 1,
              currentQuestion: 'Choose one of these destinations by number or exact service name: ' + candidates.map((item, index) => (index + 1) + '. ' + item.label).join('; '),
              answerContract: { type: 'choice', values: candidates.flatMap((item, index) => [String(index + 1), String(item.label || '').toLowerCase()]).filter(Boolean) },
              knownFields: candidates.map((item) => item.label).filter(Boolean)
            };
          }
          if (savedWhatsAppSession?.heavyweightJourney?.destinationId) {
            const journey = savedWhatsAppSession.heavyweightJourney;
            const guide = getHeavyweightGuide(journey.destinationId);
            const currentStep = guide?.steps?.[Number(journey.stepIndex) || 0];
            if (currentStep) return {
              type: journey.status === 'PAUSED' ? 'paused-heavyweight-guide' : 'heavyweight-guide',
              step: String(journey.stepIndex || 0),
              stateVersion: Number(journey.stateVersion) || null,
              currentQuestion: journey.status === 'PAUSED'
                ? 'This preparation journey is paused. The user may resume this exact journey, or choose another saved task. Do not treat a new request as an answer to the paused question.'
                : currentStep.question,
              answerContract: journey.status === 'PAUSED'
                ? { type: 'choice', values: ['resume', 'my tasks', ...(savedWhatsAppSession.pendingOrchestration?.tasks || []).filter(item => !['USER_CONFIRMED_COMPLETE', 'CANCELLED'].includes(item.status)).map(item => String(item.id))] }
                : { type: 'free_text', maxLength: 600, sensitiveDataForbidden: true },
              knownFields: Object.keys(journey.answers || {})
            };
          }
          if (savedWhatsAppSession?.pendingOrchestration?.tasks?.some(item => !['USER_CONFIRMED_COMPLETE', 'CANCELLED'].includes(item.status))) {
            const tasks = savedWhatsAppSession.pendingOrchestration.tasks;
            const waiting = tasks.filter((item) => !['USER_CONFIRMED_COMPLETE', 'CANCELLED'].includes(item.status));
            return {
              type: 'universal-task-plan',
              step: 'AWAITING_TASK_SELECTION',
              stateVersion: Number(savedWhatsAppSession.pendingOrchestration.version) || 1,
              currentQuestion: 'Choose a saved task by number, or say my tasks, cancel plan, pause task, next task, restart task plus its number, or mark a task done. Tasks: ' + waiting.map((item) => item.id + '. ' + item.summary).join('; '),
              answerContract: { type: 'choice', values: [...waiting.flatMap((item) => [String(item.id), 'restart task ' + item.id, 'mark task ' + item.id + ' done']), 'my tasks', 'cancel plan', 'pause task', 'next task'] },
              knownFields: waiting.map((item) => item.summary).filter(Boolean)
            };
          }
          if (savedWhatsAppSession?.pausedStep?.step) return {
            type: 'paused-session-step',
            step: savedWhatsAppSession.pausedStep.step,
            stateVersion: Number(savedWhatsAppSession.stepVersion) || 1,
            currentQuestion: 'A previous WhatsApp task is paused. The user may say RESUME to continue that exact step or CANCEL to abandon it. Do not treat unrelated text as an answer to the paused step.',
            answerContract: { type: 'choice', values: ['resume', 'cancel'] },
            knownFields: [savedWhatsAppSession.pausedStep.step]
          };
          if (savedWhatsAppSession?.flow) {
            const flow = savedWhatsAppSession.flow;
            const ruleBook = getRuleBookFlow(flow.rb);
            const problem = ruleBook?.problems?.find((item) => item.id === flow.problem);
            const currentQuestion = !flow.problem
              ? ruleBook?.clarifyQuestion || flow.currentQuestion || flow.question || 'Describe what is happening in your saved guided task.'
              : problem?.questions?.[Number(flow.stepIndex ?? flow.i) || 0]?.prompt || flow.currentQuestion || flow.question ||
                'Answer the current question in your saved guided task, or say CANCEL to stop.';
            return {
              type: 'guided-rulebook-flow',
              step: String(flow.stepIndex ?? flow.i ?? 'IN_PROGRESS'),
              stateVersion: Number(flow.stateVersion) || 1,
              currentQuestion: String(currentQuestion),
              answerContract: !flow.problem
                ? { type: 'choice', values: (ruleBook?.problems || []).map(item => item.id.toLowerCase()) }
                : { type: 'free_text', maxLength: 1000, sensitiveDataForbidden: true },
              knownFields: Object.keys(flow.answers || {})
            };
          }
          if (savedWhatsAppSession?.employerRegistrationDraft) {
            const draft = savedWhatsAppSession.employerRegistrationDraft;
            const prompts = {
              companyName: 'What is your company’s registered name?',
              registrationNumber: 'What is your CIPC registration number? Reply SKIP if unavailable.',
              contactName: 'What is your full name and position at the company?',
              contactEmail: 'What is your business email address?',
              contactPhone: 'What is your business contact number, including country code?',
              websiteUrl: 'What is your company website? Reply SKIP if you do not have one.',
              companyDescription: 'Briefly describe what your company does.'
            };
            return {
              type: 'employer-registration',
              step: String(draft.step || 'IN_PROGRESS'),
              stateVersion: Number(draft.stateVersion) || 1,
              currentQuestion: draft.step === 'REVIEW'
                ? 'The employer registration details have been collected and are shown for review. Reply SUBMIT EMPLOYER REGISTRATION to submit these exact details, or CANCEL to stop.'
                : prompts[draft.step] || 'Answer the current employer registration question, or say CANCEL to stop.',
              answerContract: draft.step === 'REVIEW' ? { type: 'choice', values: ['submit employer registration', 'cancel'] } : { type: 'free_text', maxLength: 1000 },
              knownFields: Object.keys(draft.data || {})
            };
          }
          if (savedWhatsAppSession?.businessStep) return {
            type: 'business-agent-draft',
            step: String(savedWhatsAppSession.businessStep),
            stateVersion: Number(savedWhatsAppSession.businessStepVersion) || 1,
            currentQuestion: savedWhatsAppSession.businessStep === 'AWAITING_BIZ_NAME'
              ? 'What is the official name of your business or shop?'
              : 'List the products or services your business offers. Include prices only where you have confirmed them.',
            answerContract: { type: 'free_text', maxLength: 3000 },
            knownFields: [savedWhatsAppSession.businessName].filter(Boolean)
          };
          if (savedWhatsAppSession?.foodRecommendationPending) return {
            type: 'food-discovery-budget',
            step: 'AWAITING_BUDGET',
            currentQuestion: 'What is your food budget?',
            answerContract: { type: 'free_text', maxLength: 32 },
            knownFields: []
          };
          if (savedWhatsAppSession?.foodRecommendationAwaitingFoodType) return {
            type: 'food-discovery-type',
            step: 'AWAITING_FOOD_TYPE',
            currentQuestion: 'What kind of food are you in the mood for?',
            answerContract: { type: 'free_text', maxLength: 80 },
            knownFields: [savedWhatsAppSession.foodRecommendationBudgetCents].filter(Boolean)
          };
          if (savedWhatsAppSession?.restaurantMenuStep) return {
            type: 'restaurant-menu-journey',
            step: String(savedWhatsAppSession.restaurantMenuStep),
            stateVersion: Number(savedWhatsAppSession.restaurantMenuStateVersion) || 1,
            currentQuestion: 'Continue the current restaurant menu setup or correction step. Reply with the requested menu details, or CANCEL to stop.',
            answerContract: { type: 'free_text', maxLength: 3000 },
            knownFields: Object.keys(savedWhatsAppSession.restaurantMenuDraft || {})
          };
          if (savedWhatsAppSession?.cvAwaiting) return {
            type: 'cv-profile-intake',
            step: 'AWAITING_WORK_HISTORY_AND_SKILLS',
            currentQuestion: 'Describe your actual work history and practical skills. If you have never worked, say so.',
            knownFields: []
          };
          if (savedWhatsAppSession?.step === 'AWAITING_NEW_ADDRESS') return {
            type: 'delivery-address-intake',
            step: 'AWAITING_NEW_ADDRESS',
            stateVersion: Number(savedWhatsAppSession.stepVersion) || 1,
            currentQuestion: 'What is the full delivery address, including street or building, suburb and city?',
            answerContract: { type: 'free_text', maxLength: 240, sensitiveDataForbidden: true },
            knownFields: [savedWhatsAppSession.activeAddress].filter(Boolean)
          };
          if (savedWhatsAppSession?.step === 'AWAITING_P2P_LISTING_DETAILS') return {
            type: 'p2p-listing-intake',
            step: 'AWAITING_P2P_LISTING_DETAILS',
            stateVersion: Number(savedWhatsAppSession.stepVersion) || 1,
            currentQuestion: 'Describe the item you are selling, its exact asking price in rand, and its category. Do not omit the price.',
            answerContract: { type: 'free_text', maxLength: 500 },
            knownFields: []
          };
          if (savedWhatsAppSession?.step === 'AWAITING_PROACTIVE_CLARIFICATION') return {
            type: 'product-clarification',
            step: 'AWAITING_PROACTIVE_CLARIFICATION',
            stateVersion: Number(savedWhatsAppSession.stepVersion) || 1,
            currentQuestion: 'Provide the missing product details needed to identify the exact item, such as model, brand, size or intended use.',
            answerContract: { type: 'free_text', maxLength: 300 },
            knownFields: [savedWhatsAppSession.vagueQuery].filter(Boolean)
          };
          if (savedWhatsAppSession?.step === 'STATE_CART_REVIEW') return {
            type: 'cart-review',
            step: 'STATE_CART_REVIEW',
            stateVersion: Number(savedWhatsAppSession.stepVersion) || 1,
            currentQuestion: 'Your basket is ready for review. Reply CHECKOUT BASKET to continue to delivery, or use the available buttons.',
            answerContract: { type: 'choice', values: ['checkout basket'] },
            knownFields: (savedWhatsAppSession.cart || []).map(item => item.name).filter(Boolean)
          };
          if (savedWhatsAppSession?.driveBrowseDraft || savedWhatsAppSession?.driveFileResults ||
              savedWhatsAppSession?.driveManagementDraft || savedWhatsAppSession?.driveFolderDraft ||
              savedWhatsAppSession?.driveWriteDraft || savedWhatsAppSession?.googleDocDraft ||
              savedWhatsAppSession?.gmailInboxResults || savedWhatsAppSession?.universalEmailDraft ||
              savedWhatsAppSession?.workspaceDraft) return {
            type: 'google-workspace-journey',
            step: 'IN_PROGRESS',
            stateVersion: String(savedWhatsAppSession.workspaceStateVersion || 1),
            currentQuestion: 'Answer the current Google Workspace question or preview. If you are asking for a different task, say so clearly; do not force it into this draft.',
            knownFields: ['Google Workspace draft or selection']
          };
          return null;
        })();
        const activeJourneyContext = whatsappJourney ||
          (savedEmploymentState && savedEmploymentState.step !== 'COMPLETED' && !savedEmploymentState.isPaused
            ? { type: 'employment', step: savedEmploymentState.step, stateVersion: Number(savedEmploymentState.stateVersion) || 1, currentQuestion: getJobSeekerCurrentQuestion(savedEmploymentState.step), answerContract: getJobSeekerAnswerContract(savedEmploymentState.step), knownFields: Object.keys(savedEmploymentState.data || {}) }
            : null);
        if (incomingForIntent.length > 0) {
          if (env?.AI) {
            try {
              frontDoorInterpretation = await interpretMessage(env, incomingForIntent, {
                activeJourney: activeJourneyContext
              });
              try { await logInterpretation(env?.SESSIONS_KV, sender, incomingForIntent, frontDoorInterpretation); } catch (_) {}
              if (!frontDoorInterpretation?.ok) frontDoorAiFailure = frontDoorInterpretation?.reason || 'AI intent classification unavailable';
            } catch (error) {
              frontDoorAiFailure = error?.message || 'AI intent classification failed';
            }
          } else {
            frontDoorAiFailure = 'AI binding not configured';
          }
        }
        // Convert raw model output into the one bounded contract accepted by routing.
        // Provider message IDs bind the envelope to the deduplicated inbound event;
        // a per-delivery nonce is used only for providers that supply no message ID.
        const interpretationMessageId = inboundMessageId || crypto.randomUUID();
        const interpretationEnvelopeResult = createInterpretationEnvelope({
          interpretationResult: frontDoorInterpretation,
          messageId: interpretationMessageId,
          actorId: sender,
          rawText: incomingForIntent,
          stateVersion: activeJourneyContext?.stateVersion ?? null,
          allowedIntents: INTENT_WHITELIST
        });
        const interpretationEnvelope = interpretationEnvelopeResult.ok
          ? interpretationEnvelopeResult.envelope
          : null;
        const frontDoorTasks = interpretationEnvelope?.tasks || [];
        const isJobSearchRequest = frontDoorTasks.length === 1 && frontDoorTasks[0].intent === 'JOB_SEEKING';
        if (frontDoorAiFailure && incomingForIntent.length > 0) {
          console.error('[intent-gate] classification failed; no destination was executed:', frontDoorAiFailure);
          await transportAdapter.sendMessage(sender, { text: 'I could not reliably understand that request just now, so I have not started or changed anything. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'intent-gate-unavailable', status: 'SAFE_FAILURE' }), { headers: { 'Content-Type': 'application/json' } });
        }
        // Enforce the foundational no-professional-advice rule before ANY
        // worker-level Google, employment, provider or session side effect.
        // The session engine repeats this gate as defence in depth.
        if (isProfessionalAdviceRequest(frontDoorInterpretation)) {
          await transportAdapter.sendMessage(sender, { text: PROFESSIONAL_ADVICE_BLOCK_MESSAGE });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'professional-advice-routed', status: 'SAFE_REFERRAL_ONLY' }), { headers: { 'Content-Type': 'application/json' } });
        }
        // Google account actions are dispatched only after AI has classified the
        // user's message into a dedicated capability intent. Natural-language
        // wording is interpreted by AI; these branches do not parse user phrases.
        inboundPhase = 'SIDE_EFFECT';
        if (!buttonPayload && frontDoorTasks.some(task => task.intent === 'GOOGLE_STATUS')) {
          try {
            const oauth = sessionEngine.universalExecution?.googleOAuth;
            if (!oauth) {
              await transportAdapter.sendMessage(sender, { text: 'Google account status is not available because the connection is not configured yet.' });
            } else {
              const accounts = await oauth.listAccounts(sender);
              await transportAdapter.sendMessage(sender, {
                text: accounts.length
                  ? '🔗 *Your connected Google account(s)*\n' + accounts.map((a, i) => `${i + 1}. ${a.email}`).join('\n') + '\n\nYou control access and can revoke it from your Google Account security settings.'
                  : 'No Google account is connected yet. Ask me to connect your Google account when you are ready.'
              });
            }
          } catch (error) {
            console.error('[google-oauth] status failed:', error?.message || 'unknown');
            await transportAdapter.sendMessage(sender, { text: 'I could not check Google account status right now.' });
          }
          return await inboundResponse(JSON.stringify({ success: true, handled: 'google-status' }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (!buttonPayload && frontDoorTasks.some(task => task.intent === 'GOOGLE_CONNECT')) {
          try {
            const oauth = sessionEngine.universalExecution?.googleOAuth;
            if (!oauth) {
              await transportAdapter.sendMessage(sender, { text: 'Google connection is not configured yet. No account access has been requested.' });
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
            await transportAdapter.sendMessage(sender, { text: 'I could not start Google account linking yet. Nothing has been connected.' });
          }
          return await inboundResponse(JSON.stringify({ success: true, handled: 'google-connect' }), { headers: { 'Content-Type': 'application/json' } });
        }
        // Consent is a deterministic WhatsApp control, not a general-assistant intent.
        // Handle it from KV before database-dependent job matching so YES cannot be
        // reclassified as an unrelated request when the employment DB is unavailable.
        if (env?.USERS_KV && sender && !buttonPayload && !locationObj && String(messageText || '').trim()) {
          const consentIncoming = String(messageText).trim();
          const consentEngine = new JobSeekerOnboardingEngine(env.USERS_KV);
          const consentState = await consentEngine.getOnboardingState(sender);
          const affirmativeConsent = /^(yes|y|yeah|yep|i do|i have)$/i.test(consentIncoming);
          if (affirmativeConsent && interpretationEnvelope?.activeJourneyResponse?.isAnswer === true && Number(interpretationEnvelope?.stateVersion) === (Number(consentState.stateVersion) || 1) && consentState.step === 'EMPLOYMENT_MANDATE') {
            const consentResult = await consentEngine.handleJobSeekerMessage(sender, consentIncoming);
            await transportAdapter.sendMessage(sender, { text: consentResult.text });
            return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-consent', status: 'SAVED' }), { headers: { 'Content-Type': 'application/json' } });
          }
        }
        if (isJobSearchRequest && !env?.DB?.prepare) {
          console.error('[employment-whatsapp] job search unavailable: D1 binding missing');
          await transportAdapter.sendMessage(sender, { text: 'I received your job-search request, but the job-search service is temporarily unavailable. Your saved profile and permission have not been changed. Please try again shortly.' });
          return await inboundResponse(JSON.stringify({ success: true, handled: 'employment-unavailable', status: 'DB_BINDING_MISSING' }), { headers: { 'Content-Type': 'application/json' } });
        }
        const hasOfficialPortalReport = frontDoorTasks.some(task => task.intent === 'JOB_APPLICATIONS_STATUS' && task.entities?.action === 'REPORT_SUBMITTED' && task.entities?.reference);
        const hasOfficialPortalStatus = Boolean(savedWhatsAppSession?.pendingAgentExecution) && frontDoorTasks.some(task => task.intent === 'JOB_APPLICATIONS_STATUS' && !task.entities?.applicationRef && task.entities?.action !== 'REPORT_SUBMITTED');
        if (env?.DB?.prepare && sender && !buttonPayload && !locationObj && String(messageText || '').trim() && !hasOfficialPortalReport && !hasOfficialPortalStatus && (frontDoorTasks.some(task => ['JOB_SEEKING', 'CV_REQUEST', 'CV_DELIVERY', 'CV_REVIEW', 'JOB_SEARCH_CONTROL', 'JOB_APPLICATION_DECISION', 'JOB_APPLICATIONS_STATUS', 'JOB_APPLICATION_MANDATE'].includes(task.intent)) || interpretationEnvelope?.activeJourneyResponse?.isAnswer === true)) {
          let employmentStage = 'create-employment-engine';
          try {
          const employment = new EmploymentJourneyEngine(env.DB, { application: new LeverApplicationAdapter(env) });
          const jobOnboarding = new JobSeekerOnboardingEngine(env?.USERS_KV);
          const incoming = String(messageText).trim();
          employmentStage = 'read-job-onboarding-state';
          
          const onboardingState = await jobOnboarding.getOnboardingState(sender);
          employmentStage = 'check-saved-job-state';
          const hasSavedJobState = !!(await env?.USERS_KV?.get(`job_onboard:${sender}`));
          const onboardingActive = hasSavedJobState && onboardingState.step !== 'COMPLETED' && !onboardingState.isPaused;
          // Only a grounded AI-confirmed answer to the exact current question may advance onboarding.
          const isActiveJourneyAnswer = interpretationEnvelope?.activeJourneyResponse?.isAnswer === true &&
            Number(interpretationEnvelope?.stateVersion) === (Number(onboardingState.stateVersion) || 1);
          const startJobSearch = isJobSearchRequest;
          const sendCvCommand = frontDoorTasks.some(task => task.intent === 'CV_DELIVERY');
          // Resume is an idempotent control command. It must never become an answer
          // to the current profile question, even if a previous resume already cleared isPaused.
          const jobSearchControl = frontDoorTasks.find(task => task.intent === 'JOB_SEARCH_CONTROL');
          const jobSearchControlAction = String(jobSearchControl?.entities?.action || '').toUpperCase();
          const resumeJobSearch = hasSavedJobState && jobSearchControlAction === 'RESUME';
          const cancelJobSearch = hasSavedJobState && ['CANCEL', 'PAUSE'].includes(jobSearchControlAction);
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
          if (savedJobTitleQuery && hasSavedJobState) {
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
          } else if (sendCvCommand && hasSavedJobState && onboardingState.step === 'COMPLETED') {
            const baseProfile = await sessionEngine.onboardingEngine.getUserProfile(sender) || {};
            if (!baseProfile.name) {
              employmentReply = 'Your saved job profile is missing your name. Complete your basic mrAI profile, then send *send my CV* again.';
            } else if (getCvMissingFields(onboardingState.data || {}).length) {
              const missing = getCvMissingFields(onboardingState.data || {});
              const first = missing[0];
              onboardingState.step = first === 'targetRole' ? 'CV_REPAIR_TARGET_ROLE' : 'CV_REPAIR_EXPERIENCE_SKILLS';
              onboardingState.cvRepairNeedsExperience = missing.includes('experienceAndSkills');
              onboardingState.isPaused = false;
              if (first === 'targetRole') delete onboardingState.data.targetRole;
              if (first === 'experienceAndSkills') delete onboardingState.data.experienceAndSkills;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = first === 'targetRole'
                ? 'I am holding your CV because your saved work-seeking title is missing or invalid. What specific job title or roles should appear under WORK SOUGHT?'
                : 'I am holding your CV because your saved work history and skills answer is missing or invalid. Please describe your actual experience and practical skills. If you have never worked, say so and describe relevant projects, volunteering or training.';
            } else if (providerType !== 'GREEN_API' || !getCvStorage(env)?.put) {
              employmentReply = 'Your job profile is saved, but PDF delivery is not configured for this WhatsApp connection yet. I will not claim the CV was sent.';
            } else {
              try {
                const cvText = buildCv({
                  name: baseProfile.name,
                  phone: sender,
                  address: baseProfile.address,
                  jobProfile: onboardingState.data || {},
                  seekerType: onboardingState.data?.seekerType
                });
                const pdfBytes = renderCvPdf(cvText);
                let binary = '';
                for (let offset = 0; offset < pdfBytes.length; offset += 0x8000) {
                  binary += String.fromCharCode(...pdfBytes.subarray(offset, offset + 0x8000));
                }
                const token = [...crypto.getRandomValues(new Uint8Array(32))]
                  .map(byte => byte.toString(16).padStart(2, '0')).join('');
                const resumeStore = getCvStorage(env);
                await resumeStore.put(`generated-cv/${token}`, btoa(binary), { expirationTtl: 600 });
                const downloadUrl = new URL(`/employment/cv-download/${token}`, request.url).toString();
                await transportAdapter.sendGreenApiFile(sender, downloadUrl, 'mrAI-CV.pdf',
                  'Your updated CV draft is attached. Review it carefully. Reply *CV APPROVED* only if accurate, or *CV NOT APPROVED* if anything is wrong.');
                onboardingState.data ||= {};
                onboardingState.data.cvApproval = 'PENDING_REVIEW';
                onboardingState.data.cvApprovedAt = null;
                await jobOnboarding.saveOnboardingState(sender, onboardingState);
                employmentReply = 'Your CV PDF has been sent. Please review it and reply *CV APPROVED* or *CV NOT APPROVED*. This does not submit or share a job application.';
              } catch (error) {
                console.error('[employment-cv] resend failed:', error?.message || 'unknown error');
                employmentReply = 'I could not send your CV PDF just now. Your saved job profile has not been changed. Please try again shortly.';
              }
            }
          } else if (sendCvCommand) {
            employmentReply = 'First complete your job-seeker profile by sending *find jobs*. Once it is complete, send *send my CV* to receive your PDF.';
          } else if (cancelJobSearch && hasSavedJobState && onboardingState.step !== 'COMPLETED') {
            onboardingState.isPaused = true;
            await jobOnboarding.saveOnboardingState(sender, onboardingState);
            employmentReply = '⏸️ Job search paused. Your answers are saved. You can ask me about anything else; I will not continue job questions. Send RESUME JOB SEARCH whenever you want to continue.';
          } else if (startJobSearch && hasSavedJobState && onboardingState.step === 'COMPLETED') {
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
                ? '*Current verified job matches — your decision is required for each one:*\n' +
                  pending.applications.map((item, index) => {
                    let profile = {};
                    try { profile = JSON.parse(item.profile_json || '{}'); } catch (_) { profile = {}; }
                    const documents = [
                      ...(Array.isArray(profile.pendingDocuments) ? profile.pendingDocuments : []),
                      ...(Array.isArray(profile.documents) ? profile.documents : [])
                    ];
                    const cv = profile.resumeFileName ||
                      documents.find((doc) => String(doc.classification || '').toUpperCase() === 'CV')?.fileName ||
                      (profile.leverResumeUri ? 'Previously uploaded CV' : 'No CV attached');
                    const otherDocuments = [...new Set(documents
                      .filter((doc) => String(doc.classification || '').toUpperCase() !== 'CV')
                      .map((doc) => String(doc.fileName || doc.name || '').trim()).filter(Boolean))];
                    const leverPreview = Array.isArray(profile.approvedLeverPreview)
                      ? profile.approvedLeverPreview.map((field) =>
                        field.section + ' — ' + field.label + ': ' + field.value +
                        (field.required ? ' (required)' : ''))
                      : [];
                    return (index + 1) + '. *' + item.title + '* — ' + item.company_name + ', ' + item.location +
                      '\nCandidate: ' + item.full_name +
                      '\nEmail: ' + (profile.email || 'not supplied') +
                      '\nPhone: ' + item.phone_number +
                      '\nCV: ' + cv +
                      '\nOther documents: ' + (otherDocuments.join(', ') || 'none') +
                      '\nEmployer application fields (full preview):\n' +
                      (leverPreview.join('\n') || 'No additional employer form fields') +
                      '\nReference: *' + item.application_ref + '*' +
                      '\nReply *APPROVE ' + item.application_ref + '* or *DECLINE ' + item.application_ref + '*.';
                  }).join('\n\n')
                : pending.previewUnavailable > 0
                  ? (pending.previewUnavailableStatuses?.some((status) =>
                    String(status).startsWith('LEVER_APPROVAL_FORM') ||
                    status === 'LEVER_APPROVAL_PREVIEW_TOO_LARGE' ||
                    status === 'LEVER_EEO_FIELDS_REQUIRE_EMPLOYER_PORTAL')
                    ? 'I found a potential job, but its application form cannot be safely completed or displayed for approval in WhatsApp. Nothing was approved or submitted. Please use the employer’s own application portal for this vacancy.'
                    : 'I found a potential job application, but I could not verify the saved CV or supporting documents for a safe approval preview. Nothing was approved or submitted. Please check or re-upload the documents, then send *find jobs* again.')
                  : queued.status === 'NO_MATCHING_VACANCIES'
                    ? 'I could not find a current verified vacancy matching your role and area. I will not invent opportunities. Try again later.'
                    : 'Your job search is refreshed. No new applications are waiting for your approval.';
            } else {
              const matches = await employment.findMatchingVacancies(onboardingState.data || {}, { limit: 5 });
              employmentReply = matches.vacancies.length
                ? '*Current verified job matches:*\n' + matches.vacancies.map((item, index) => `${index + 1}. *${item.title}* — ${item.company_name}, ${item.location}\n${item.application_url || 'Apply link not supplied by source'}`).join('\n\n') + '\n\nYou have not authorised applications. Send *ENABLE JOB APPLICATIONS* if you want mrAI to prepare applications for your separate approval.'
                : 'I could not find a current verified vacancy matching your role and area. Try again later.';
            }
          } else if (startJobSearch || (onboardingActive && isActiveJourneyAnswer) || resumeJobSearch) {
            if (resumeJobSearch) {
              onboardingState.isPaused = false;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
            }
            if (startJobSearch && hasSavedJobState && onboardingState.isPaused) {
              onboardingState.isPaused = false;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
            }
            if (startJobSearch && !hasSavedJobState) {
              await jobOnboarding.saveOnboardingState(sender, { step: 'AWAITING_INTENT', data: {} });
            }
            // RESUME is a control command, never an answer to the current profile question.
          const stepResult = await jobOnboarding.handleJobSeekerMessage(sender, (startJobSearch || resumeJobSearch) ? '' : (isActiveJourneyAnswer && interpretationEnvelope.activeJourneyResponse.answerValue ? interpretationEnvelope.activeJourneyResponse.answerValue : incoming));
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
                  const cvText = buildCv({
                    name: baseProfile.name,
                    phone: sender,
                    address: baseProfile.address,
                    jobProfile: stepResult.candidateProfile || {},
                    seekerType: stepResult.candidateProfile?.seekerType
                  });
                  let cvDelivered = false;
                  if (providerType === 'GREEN_API' && getCvStorage(env)?.put) {
                    try {
                      const pdfBytes = renderCvPdf(cvText);
                      let binary = '';
                      for (let offset = 0; offset < pdfBytes.length; offset += 0x8000) {
                        binary += String.fromCharCode(...pdfBytes.subarray(offset, offset + 0x8000));
                      }
                      const token = [...crypto.getRandomValues(new Uint8Array(32))]
                        .map(byte => byte.toString(16).padStart(2, '0')).join('');
                      const resumeStore = getCvStorage(env);
                      await resumeStore.put(`generated-cv/${token}`, btoa(binary), { expirationTtl: 600 });
                      const downloadUrl = new URL(`/employment/cv-download/${token}`, request.url).toString();
                      await transportAdapter.sendGreenApiFile(sender, downloadUrl, 'mrAI-CV.pdf',
                        'Your CV draft is attached. Check every detail. Reply *CV APPROVED* only if it is accurate, or *CV NOT APPROVED* if it is not. Nothing is shared with an employer without your separate approval.');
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
          } else if (frontDoorTasks.some(task => task.intent === 'CV_REVIEW' && String(task.entities?.action || '').toUpperCase() === 'APPROVE')) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'I cannot find a completed job profile to attach this CV approval to.';
            } else if (onboardingState.data?.cvApproval !== 'PENDING_REVIEW' ||
                !/^[a-f0-9]{64}$/i.test(String(onboardingState.data?.cvDraftHash || ''))) {
              employmentReply = 'There is no current CV draft awaiting your review. Nothing has been approved. Send *send my CV* to generate a fresh draft.';
            } else {
              onboardingState.data ||= {};
              onboardingState.data.cvApproval = 'APPROVED';
              onboardingState.data.cvApprovedHash = onboardingState.data.cvDraftHash;
              onboardingState.data.cvApprovedAt = Date.now();
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = 'Your exact current CV draft is approved. This does not submit or share your CV. I will still ask for your separate approval for each application.';
            }
          } else if (frontDoorTasks.some(task => task.intent === 'CV_REVIEW' && String(task.entities?.action || '').toUpperCase() === 'REJECT')) {
            if (hasSavedJobState && onboardingState.data?.cvApproval === 'PENDING_REVIEW' &&
                /^[a-f0-9]{64}$/i.test(String(onboardingState.data?.cvDraftHash || ''))) {
              onboardingState.data ||= {};
              onboardingState.data.cvApproval = 'CHANGES_REQUESTED';
              onboardingState.data.cvApprovedHash = null;
              onboardingState.data.cvApprovedAt = null;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = 'Your current CV draft is marked not approved and will not be shared. Your job profile remains saved. CV editing and replacement-PDF generation are not available yet.';
            } else {
              employmentReply = 'There is no current CV draft awaiting review. Nothing has been changed. Send *send my CV* to generate a fresh draft.';
            }
          } else if (frontDoorTasks.some(task => task.intent === 'JOB_APPLICATION_MANDATE' && String(task.entities?.action || '').toUpperCase() === 'REVOKE')) {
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
          } else if (frontDoorTasks.some(task => task.intent === 'JOB_APPLICATION_MANDATE' && String(task.entities?.action || '').toUpperCase() === 'ENABLE')) {
            if (!hasSavedJobState || onboardingState.step !== 'COMPLETED') {
              employmentReply = 'First send *find jobs* and complete your job-seeker profile. Then you can enable application preparation.';
            } else {
              onboardingState.step = 'EMPLOYMENT_MANDATE';
              onboardingState.isPaused = false;
              await jobOnboarding.saveOnboardingState(sender, onboardingState);
              employmentReply = (await jobOnboarding.handleJobSeekerMessage(sender, '')).text;
            }
          } else {
            const applicationDecision = frontDoorTasks.find(task => task.intent === 'JOB_APPLICATION_DECISION');
            const applicationAction = String(applicationDecision?.entities?.action || '').toUpperCase();
            const applicationRef = String(applicationDecision?.entities?.applicationRef || '').trim();
            if (applicationAction === 'APPROVE' && /^MR-[A-Z0-9-]+$/i.test(applicationRef)) {
              const result = await employment.approveApplication(sender, applicationRef);
              employmentReply = result.success
                ? `✅ Your approval for *${result.title}* at *${result.companyName}* is recorded. The application is queued. I will report submission only after the employer system confirms receipt.`
                : result.status === 'VACANCY_STALE'
                  ? 'That vacancy is no longer current and verified, so I did not approve or submit it. Send *find jobs* for fresh matches.'
                  : result.status === 'APPROVAL_PREVIEW_STALE'
                  ? 'Your saved profile, CV, documents or vacancy details changed after the preview. Nothing was submitted. Send *find jobs* to refresh the preview and review it again.'
                  : result.status === 'APPROVAL_PREVIEW_REQUIRED'
                    ? 'I cannot verify the approval preview for that application. Nothing was submitted. Send *find jobs* to refresh and review it again.'
                    : result.status === 'APPLICATION_NOT_FOUND'
                      ? 'I could not find that application reference on your account. Please check the reference and try again.'
                      : 'That application is no longer awaiting approval. Send *my job applications* to check its status.';
            } else if (applicationAction === 'DECLINE' && /^MR-[A-Z0-9-]+$/i.test(applicationRef)) {
              const result = await employment.declineApplication(sender, applicationRef);
              employmentReply = result.success ? 'Understood. That individual application has been declined and will not be submitted.' : 'I could not find an application awaiting your decision with that reference.';
            } else if (frontDoorTasks.some(task => task.intent === 'JOB_APPLICATIONS_STATUS' && task.entities?.action !== 'REPORT_SUBMITTED' && (!savedWhatsAppSession?.pendingAgentExecution || task.entities?.applicationRef))) {
              const journey = await employment.getCandidateJourney(sender);
              employmentReply = journey.success && journey.applications.length
                ? '*Your job applications*\n' + journey.applications.map(item => `• ${item.title} — ${item.company_name}: ${item.status} (${item.application_ref})`).join('\n')
                : 'You do not have any recorded job applications yet. Send *find jobs* to begin.';
            } else if (isActiveJourneyAnswer) {
              const pending = await employment.getPendingLeverQuestions(sender);
              if (pending.pending && Number(interpretationEnvelope?.stateVersion) === (Number(savedWhatsAppSession?.pendingLeverQuestions?.stateVersion) || 1) &&
                  pending.pending.applicationId === savedWhatsAppSession?.pendingLeverQuestions?.applicationId &&
                  Number(pending.pending.index) === Number(savedWhatsAppSession?.pendingLeverQuestions?.index)) {
                const question = pending.pending.questions[pending.pending.index];
                const saved = await employment.saveCandidateApplicationAnswer(sender, {
                  ...question, applicationId: pending.pending.applicationId
                }, incoming);
                if (saved.status === 'APPLICATION_RESUMED') {
                  const currentSession = await sessionEngine.getSession(sender);
                  delete currentSession.pendingLeverQuestions;
                  await sessionEngine.saveSession(sender, currentSession);
                  employmentReply = '✅ Thank you. All required employer-form answers are saved. Your previously approved application is back in the queue. No new approval was created.';
                } else if (saved.status === 'ANSWERS_SAVED_MORE_REQUIRED') {
                  const nextIndex = Math.min(pending.pending.index + 1, pending.pending.questions.length - 1);
                  await employment.savePendingLeverQuestions(sender, { ...pending.pending, index: nextIndex });
                  const updatedPending = await employment.getPendingLeverQuestions(sender);
                  if (updatedPending.pending) {
                    const currentSession = await sessionEngine.getSession(sender);
                    currentSession.pendingLeverQuestions = { ...updatedPending.pending, stateVersion: Number(updatedPending.pending.stateVersion) || 1 };
                    await sessionEngine.saveSession(sender, currentSession);
                  }
                  const nextQuestion = pending.pending.questions[nextIndex];
                  employmentReply = `Thank you. Next required question: *${nextQuestion.label || nextQuestion.text || nextQuestion.fieldName || 'Employer question'}*\nPlease answer in your own words.`;
                } else if (saved.success) {
                  employmentReply = 'I saved that answer, but the application could not be resumed yet. I have not submitted anything. Please contact support so we can check the application safely.';
                } else {
                  employmentReply = 'I could not safely save that answer. Please try again.';
                }
              } else {
                employmentReply = 'I could not find an active employer question to attach that answer to. Nothing was saved.';
              }
            } else if (applicationDecision || frontDoorTasks.some(task => task.intent === 'JOB_APPLICATION_DECISION')) {
              employmentReply = 'I could not verify the exact application reference and decision. Nothing was approved or declined.';
            }
          }
          if (isJobSearchRequest && !employmentReply) {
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
        sessionEngine.handleIncomingMessage = async (id, text, btn, loc, envelope, expectedMessageId) => {
          let incoming = text;
          if (!btn && /^[1-9]$/.test(String(text || '').trim())) {
            const s1 = await sessionEngine.getSession(id);
            const mapped = s1.lastOptions?.[Number(String(text).trim()) - 1];
            if (mapped) { btn = mapped; incoming = ''; }
          }
          const res = await innerHandle(id, incoming, btn, loc, envelope, expectedMessageId);
          const s2 = await sessionEngine.getSession(id);
          s2.lastOptions = (res?.buttons || []).map((b) => b?.reply?.id || b?.id).filter(Boolean);
          await sessionEngine.saveSession(id, s2);
          return res;
        };
        // Reuse the front-door interpretation; never make a second, competing
        // classification for the same WhatsApp message.
        let aiUsedForReply = false;
        // This safety classifier is available whenever the AI binding exists;
        // it does not depend on the user-profile KV being configured.
        if (env?.AI) {
          sessionEngine.aiStandaloneInterpreter = async (txt) => {
            aiUsedForReply = true;
            const result = await interpretMessage(env, txt);
            try { await logInterpretation(env?.SESSIONS_KV, sender, txt, result); } catch (_) {}
            return result;
          };
        }
        inboundPhase = 'SIDE_EFFECT';
        if (!buttonPayload && !locationObj && isAiDebugCommand(messageText)) {
          const entries = await readInterpretations(env?.SESSIONS_KV, sender);
          const dbg = { text: formatInterpretations(entries) };
          const dbgDispatch = await transportAdapter.sendMessage(sender, dbg);
          return await inboundResponse(JSON.stringify({ success: true, screenResponse: dbg, outboundDispatch: dbgDispatch }), { headers: { 'Content-Type': 'application/json' } });
        }
        inboundPhase = 'SIDE_EFFECT';
        sessionEngine.lastInputWasVoice = !!voiceHeard;
        let screenResponse = await sessionEngine.handleIncomingMessage(sender, messageText, buttonPayload, locationObj, interpretationEnvelope, interpretationMessageId);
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
        const outboundDispatch = await transportAdapter.sendMessage(sender, screenResponse);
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

        // AI intent layer: SHADOW MODE. Runs after the reply is sent and changes nothing the user sees.
        if (!aiUsedForReply && !buttonPayload && !locationObj && String(messageText).trim().length > 3 && env?.AI && !/^(hi|hello|hey|hallo|howzit|menu|start|help)[\s!.?]*$/i.test(String(messageText).trim())) {
          const shadow = (async () => {
            try {
              // Only read messages from people who finished setup (never name/address answers).
              if (env?.USERS_KV && !(await env.USERS_KV.get(`users:${sender}`))) return;
              const result = await interpretMessage(env, messageText);
              await logInterpretation(env?.SESSIONS_KV, sender, messageText, result);
            } catch (_) { /* never let shadow mode affect the reply */ }
          })();
          if (ctx && typeof ctx.waitUntil === 'function') ctx.waitUntil(shadow);
        }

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
          if (messageResult?.status === 503) return messageResult;
          if (inboundMessageId && inboundEventClaim && !inboundEventClaim.claimed) duplicates++;
          else processed++;
        }
        return new Response(JSON.stringify({ success: true, processed, duplicates }), { headers: { 'Content-Type': 'application/json' } });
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
        const webhookData = {
          event: eventType,
          transactionReference: payload?.data?.transaction_reference || payload?.data?.transaction?.reference,
          refundReference: payload?.data?.refund_reference || payload?.data?.reference,
          refundId: payload?.data?.id,
          amountCents: Number(payload?.data?.amount),
          currency: payload?.data?.currency
        };
        const refundService = new FoodRefundService(env?.DB);
        const recoveryRefundService = new FoodDeliveryRecoveryRefundService(env?.DB);
        const [result, recoveryResult] = await Promise.all([
          refundService.applyWebhook(webhookData),
          recoveryRefundService.applyWebhook(webhookData)
        ]);
        const updated = result.updated || recoveryResult.updated;
        return new Response(JSON.stringify({
          status: updated ? 'refund_status_updated' : 'refund_event_not_matched',
          updated,
          originalFoodRefundUpdated: result.updated,
          replacementDeliveryRefundUpdated: recoveryResult.updated
        }), { status: updated ? 200 : 202, headers: { 'Content-Type': 'application/json' } });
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
      // Restaurant payments are matched to the persisted order and exact total.
      // Paystack's signed charge.success event is the payment evidence; no
      // generic ledger split or caller-supplied amount is trusted.
      const restaurantOrders = new RestaurantMenuService(env?.DB);
      const recoveryOffer = await restaurantOrders.getFoodDeliveryRecoveryByPaymentReference(txId);
      if (recoveryOffer) {
        const recoveryEvidence = getFoodDeliveryRecoveryPaymentEvidence(recoveryOffer, {
          amount: amountCents, split: payload.data.split, fees: payload.data.fees,
          metadata: payload.data.metadata
        });
        const paidAt = typeof payload.data.paid_at === 'string' && payload.data.paid_at.trim()
          ? Date.parse(payload.data.paid_at) : NaN;
        const recorded = await restaurantOrders.markFoodDeliveryRecoveryPaymentVerified({
          paymentReference: txId, transactionId: providerTransactionId, eventId: String(eventId),
          amountCents, paidAt, currency: payload.data.currency,
          splitVerified: recoveryEvidence.splitVerified,
          actualCourierShareCents: recoveryEvidence.actualCourierShareCents,
          actualIntegrationShareCents: recoveryEvidence.actualIntegrationShareCents,
          actualPaystackShareCents: recoveryEvidence.actualPaystackShareCents,
          paystackFeeCents: recoveryEvidence.paystackFeeCents
        });
        if (!recorded.updated && !recorded.duplicate) {
          await env.DB.prepare(`INSERT INTO payment_reconciliation_events
            (provider, provider_event_id, payment_reference, amount_cents, currency, status,
             received_at, resolution_note, recovery_approval_id, provider_transaction_id,
             exception_type, resolution_evidence_json)
            VALUES ('PAYSTACK', ?, ?, ?, ?, 'NEEDS_RECONCILIATION', ?, ?, ?, ?, ?, ?)
            ON CONFLICT(provider, provider_event_id) DO UPDATE SET
              status='NEEDS_RECONCILIATION', resolution_note=excluded.resolution_note,
              recovery_approval_id=excluded.recovery_approval_id,
              provider_transaction_id=excluded.provider_transaction_id,
              exception_type=excluded.exception_type,
              resolution_evidence_json=excluded.resolution_evidence_json`)
            .bind(String(eventId), String(txId), amountCents, String(payload.data.currency || '').toUpperCase(), Date.now(),
              `Recovery payment evidence could not be committed: ${String(recorded.reason || 'unknown').slice(0,240)}`,
              String(recoveryOffer.approval_id), String(providerTransactionId),
              recorded.quarantined ? 'RECOVERY_PAYMENT_EVIDENCE_MISMATCH' : 'RECOVERY_PAYMENT_STATE_CONFLICT',
              JSON.stringify({ source: 'PAYSTACK_SIGNED_WEBHOOK', splitVerified: recoveryEvidence.splitVerified,
                currency: String(payload.data.currency || '').toUpperCase(), paidAt: Number.isFinite(paidAt) ? paidAt : null,
                amountCents }))
            .run();
          await idempotency.complete(`paystack_${eventId}`, {
            processed: false, recoveryPaymentRecorded: false, reconciliationRequired: true,
            reason: recorded.reason || 'RECOVERY_PAYMENT_RECORD_FAILED'
          });
          return new Response(JSON.stringify({
            status: 'accepted', paymentRecorded: false, courierBooked: false,
            reconciliationRequired: true, reason: recorded.reason || 'RECOVERY_PAYMENT_RECORD_FAILED'
          }), { status: 202, headers: { 'Content-Type': 'application/json' } });
        }
        if (recorded.quoteStillValid === false || recorded.offer?.offer_state === 'UNCERTAIN') {
          await env.DB.prepare(`INSERT INTO payment_reconciliation_events
            (provider, provider_event_id, payment_reference, amount_cents, currency, status,
             received_at, resolution_note, recovery_approval_id, provider_transaction_id,
             exception_type, resolution_evidence_json)
            VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?, ?, ?, ?, ?)
            ON CONFLICT(provider, provider_event_id) DO UPDATE SET
              status='NEEDS_RECONCILIATION', resolution_note=excluded.resolution_note,
              recovery_approval_id=excluded.recovery_approval_id,
              provider_transaction_id=excluded.provider_transaction_id,
              exception_type=excluded.exception_type,
              resolution_evidence_json=excluded.resolution_evidence_json`)
            .bind(String(eventId), String(txId), amountCents, Date.now(),
              'Delivery-only recovery payment was verified but the approved Picup quote was no longer live; no courier booking was attempted.',
              String(recoveryOffer.approval_id), String(providerTransactionId),
              'RECOVERY_PAYMENT_QUOTE_EXPIRED',
              JSON.stringify({ source: 'PAYSTACK_SIGNED_WEBHOOK', splitVerified: true,
                currency: String(payload.data.currency || '').toUpperCase(), paidAt, amountCents }))
            .run();
        }
        await idempotency.complete(`paystack_${eventId}`, {
          processed: true, recoveryPaymentRecorded: true, courierBooked: false,
          reconciliationRequired: recorded.quoteStillValid === false
        });
        return new Response(JSON.stringify({
          status: recorded.quoteStillValid === false ? 'accepted' : 'payment_verified',
          orderId: recoveryOffer.order_id, approvalId: recoveryOffer.approval_id,
          paymentRecorded: true, courierBooked: false,
          reconciliationRequired: recorded.quoteStillValid === false
        }), { status: recorded.quoteStillValid === false ? 202 : 200,
          headers: { 'Content-Type': 'application/json' } });
      }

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
          settlement.reconciliationRequired ||
          (!settlement.courierBooked && !settlement.courierBookingDeferred);
        return new Response(JSON.stringify({
          status: followUpRequired ? 'accepted' : 'success',
          orderId: foodOrder.order_id,
          paymentRecorded: settlement.paymentRecorded,
          courierBooked: settlement.courierBooked,
          courierBookingDeferred: !!settlement.courierBookingDeferred,
          reconciliationRequired: !!settlement.reconciliationRequired,
          courierError: settlement.courierError || null
        }), { status: followUpRequired ? 202 : 200,
          headers: { 'Content-Type': 'application/json' } });
      }

      // Do not create generic ledger entries here: the old 70/30 split was
      // unrelated to actual order terms and could fabricate settlement records.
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

    if (path === '/api/v25/food/recovery-payments/reconcile' && method === 'POST') {
      const supplied = request.headers.get('x-mrai-food-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_OPERATIONS_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare || !env?.PAYSTACK_SECRET_KEY) return new Response(JSON.stringify({
        error: 'Recovery payment reconciliation unavailable'
      }), { status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      const rate = await consumeApiRateLimit(env.DB, request, 'food-recovery-payment-reconcile', {
        limit: 6, windowMs: 60 * 1000, identity: supplied
      });
      if (!rate.allowed) return new Response(JSON.stringify({
        error: 'Reconciliation rate limit exceeded', retryAfterSeconds: rate.retryAfterSeconds || 60
      }), {
        status: rate.reason === 'DATABASE_UNAVAILABLE' ? 503 : 429,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const parsed = await readJsonBodyLimited(request, 8 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), {
        status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
      const approvalId = String(parsed.value?.approvalId || '').trim();
      const reviewer = String(parsed.value?.reviewer || '').trim();
      const configuredReviewer = String(env.FOOD_OPERATIONS_REVIEWER_ID || '').trim();
      if (!/^[A-Za-z0-9_-]{16,128}$/.test(approvalId) || reviewer.length < 2 || reviewer.length > 120) {
        return new Response(JSON.stringify({ error: 'Valid approvalId and reviewer are required' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!configuredReviewer || reviewer !== configuredReviewer) {
        return new Response(JSON.stringify({ error: 'Configured operations reviewer identity is required' }), {
          status: 403, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const offer = await env.DB.prepare(`SELECT r.*, o.paystack_courier_subaccount_code
        FROM restaurant_food_delivery_recovery_quotes r
        JOIN restaurant_orders o ON o.order_id=r.order_id
        WHERE r.approval_id=? LIMIT 1`).bind(approvalId).first();
      if (!offer?.payment_reference ||
          !['PENDING','UNCERTAIN'].includes(offer.payment_state) ||
          !['PAYMENT_PENDING','UNCERTAIN'].includes(offer.offer_state) ||
          !['READY','UNCERTAIN'].includes(offer.payment_initialization_state)) {
        return new Response(JSON.stringify({ status: 'not_reconcilable', reason: 'RECOVERY_PAYMENT_NOT_AWAITING_EVIDENCE' }), {
          status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const expectedAmountCents = Number(offer.expected_courier_share_cents) + Number(offer.expected_platform_share_cents);
      if (!Number.isSafeInteger(expectedAmountCents) || expectedAmountCents <= 0) {
        return new Response(JSON.stringify({ status: 'quarantined', reason: 'INVALID_DURABLE_EXPECTED_AMOUNT' }), {
          status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      let providerEvidence;
      try {
        providerEvidence = await new PaystackPaymentGateway(env.PAYSTACK_SECRET_KEY)
          .verifyFoodPayment({ reference: offer.payment_reference, expectedAmountCents });
      } catch (error) {
        console.error('[food-recovery-payment-reconcile] Paystack lookup failed:', error?.message || 'unknown');
        return new Response(JSON.stringify({ status: 'provider_lookup_unavailable', retryAllowed: true }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (String(providerEvidence?.reference || '') !== String(offer.payment_reference) ||
          String(providerEvidence?.status || '').toLowerCase() !== 'success' ||
          !providerEvidence?.transactionId) {
        return new Response(JSON.stringify({
          status: 'provider_has_no_matching_successful_charge',
          paymentState: providerEvidence?.status || 'UNKNOWN',
          automaticRetry: false
        }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      const split = getFoodDeliveryRecoveryPaymentEvidence(offer, {
        amount: providerEvidence.amountCents,
        metadata: providerEvidence.metadata,
        split: providerEvidence.split,
        fees: providerEvidence.feeCents
      });
      const paidAt = typeof providerEvidence.paidAt === 'string'
        ? Date.parse(providerEvidence.paidAt) : Number(providerEvidence.paidAt);
      const service = new RestaurantMenuService(env.DB);
      const recorded = await service.markFoodDeliveryRecoveryPaymentVerified({
        paymentReference: offer.payment_reference,
        transactionId: String(providerEvidence.transactionId),
        eventId: 'CHARGE_' + String(providerEvidence.transactionId),
        amountCents: providerEvidence.amountCents,
        paidAt,
        currency: providerEvidence.currency,
        splitVerified: split.splitVerified,
        actualCourierShareCents: split.actualCourierShareCents,
        actualIntegrationShareCents: split.actualIntegrationShareCents,
        actualPaystackShareCents: split.actualPaystackShareCents,
        paystackFeeCents: split.paystackFeeCents
      });
      if (recorded.updated || recorded.duplicate) {
        await env.DB.prepare(`UPDATE payment_reconciliation_events
          SET status='RECONCILED', resolved_at=?, resolution_note=?,
              resolution_evidence_json=?, reviewed_by=?, provider_transaction_id=?,
              recovery_approval_id=?
          WHERE (payment_reference=? OR recovery_approval_id=?)
            AND status='NEEDS_RECONCILIATION'`)
          .bind(Date.now(), 'Paystack transaction verification completed by reviewer ' + reviewer +
            '; exact reference, amount, currency, metadata and split were checked. No refund or booking was initiated by this endpoint.',
            JSON.stringify({ source: 'PAYSTACK_VERIFY_API', reference: offer.payment_reference,
              transactionId: String(providerEvidence.transactionId), amountCents: providerEvidence.amountCents,
              currency: String(providerEvidence.currency || '').toUpperCase(),
              status: providerEvidence.status, paidAt, splitVerified: split.splitVerified, reviewer }),
            reviewer, String(providerEvidence.transactionId), approvalId,
            offer.payment_reference, approvalId).run();
        return new Response(JSON.stringify({
          status: recorded.quoteStillValid === false || recorded.offer?.offer_state === 'UNCERTAIN'
            ? 'payment_verified_quote_expired_refund_review_required'
            : 'payment_verified_booking_eligible',
          evidenceVerified: true,
          bookingSubmitted: false,
          refundSubmitted: false,
          reviewer
        }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      return new Response(JSON.stringify({
        status: recorded.quarantined ? 'payment_evidence_mismatch_quarantined' : 'payment_not_reconciled',
        reason: recorded.reason || 'RECOVERY_PAYMENT_RECONCILIATION_FAILED',
        evidenceVerified: false,
        bookingSubmitted: false,
        refundSubmitted: false
      }), { status: 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    if (path === '/api/v25/food/recovery-refunds/request' && method === 'POST') {
      const approverId = String(env?.FOOD_REFUNDS_APPROVER_ID || '').trim();
      if (approverId.length < 2) return new Response(JSON.stringify({ error: 'Refund approver identity is not configured' }), { status: 503 });
      const authorization = request.headers.get('authorization') || '';
      const supplied = /^Bearer /i.test(authorization) ? authorization.slice(7).trim() : '';
      if (!await constantTimeSecretMatch(env?.FOOD_REFUNDS_TOKEN, supplied)) return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      if (!env?.DB?.prepare) return new Response(JSON.stringify({ error: 'Durable refund ledger unavailable' }), { status: 503 });
      const parsed = await readJsonBodyLimited(request, 16 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), { status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      const body = parsed.value || {};
      const service = new FoodDeliveryRecoveryRefundService(env.DB);
      const result = await service.requestRefund({ approvalId: body.approvalId, approvedBy: approverId, reason: body.reason, evidenceReference: body.evidenceReference });
      return new Response(JSON.stringify({ status: result.requested ? 'awaiting_independent_review' : result.duplicate ? 'already_requested_no_execution' : 'not_requested', reason: result.reason || null, refundReference: result.refund?.refund_reference || null }), {
        status: result.requested || result.duplicate ? 202 : 409,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
      });
    }

    if (path === '/api/v25/food/recovery-refunds/execute' && method === 'POST') {
      const approverId = String(env?.FOOD_REFUNDS_APPROVER_ID || '').trim();
      const reviewerId = String(env?.FOOD_REFUNDS_REVIEWER_ID || '').trim();
      if (approverId.length < 2 || reviewerId.length < 2 || approverId.toLowerCase() === reviewerId.toLowerCase())
        return new Response(JSON.stringify({ error: 'Distinct refund approver and reviewer identities must be configured' }), { status: 503 });
      if (!await constantTimeSecretMatch(env?.FOOD_REFUNDS_REVIEW_TOKEN, request.headers.get('x-mrai-refund-review-token') || ''))
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      if (!env?.DB?.prepare || !env?.PAYSTACK_SECRET_KEY) return new Response(JSON.stringify({ error: 'Refund execution unavailable' }), { status: 503 });
      const parsed = await readJsonBodyLimited(request, 16 * 1024);
      if (!parsed.ok) return new Response(JSON.stringify({ error: parsed.code }), { status: parsed.code === 'BODY_TOO_LARGE' ? 413 : 400 });
      const body = parsed.value || {};
      const service = new FoodDeliveryRecoveryRefundService(env.DB);
      const claim = await service.claimApprovedRefund({ approvalId: body.approvalId, reviewedBy: reviewerId });
      if (!claim.claimed) return new Response(JSON.stringify({ status: claim.duplicate ? 'already_claimed_no_resubmission' : 'not_submitted', reason: claim.reason || null }), { status: claim.duplicate ? 200 : 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      try {
        const provider = await new PaystackPaymentGateway(env.PAYSTACK_SECRET_KEY).processRefund({
          transactionReference: claim.transactionReference,
          refundReference: claim.refund.refund_reference,
          amountCents: claim.amountCents,
          customerNote: 'Refund for an unfulfilled replacement delivery.',
          merchantNote: `Replacement delivery ${body.approvalId}; order ${claim.refund.order_id}; approved by ${claim.refund.approved_by}; reviewed by ${claim.refund.reviewed_by}; evidence ${claim.refund.evidence_reference}`
        });
        const saved = await service.finishSubmission(body.approvalId, provider);
        return new Response(JSON.stringify({ status: saved ? 'refund_submitted' : 'refund_webhook_or_persistence_race', providerStatus: provider.status, refundReference: provider.refundReference, amountCents: provider.amountCents, confirmedRefund: provider.status === 'processed' }), { status: 202, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (error) {
        await service.markSubmissionUncertain(body.approvalId);
        console.error('[food-recovery-refund] submission outcome uncertain:', error?.message || 'unknown');
        return new Response(JSON.stringify({ status: 'refund_submission_uncertain', message: 'Do not resubmit. Reconcile this delivery-only refund first.' }), { status: 202, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
    }

    if (path === '/api/v25/food/recovery-refunds/reconcile' && method === 'GET') {
      if (!await constantTimeSecretMatch(env?.FOOD_REFUNDS_REVIEW_TOKEN, request.headers.get('x-mrai-refund-review-token') || ''))
        return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 });
      if (!env?.DB?.prepare || !env?.PAYSTACK_SECRET_KEY) return new Response(JSON.stringify({ error: 'Refund reconciliation unavailable' }), { status: 503 });
      const approvalId = String(url.searchParams.get('approvalId') || '').trim();
      if (approvalId.length < 8 || approvalId.length > 128) return new Response(JSON.stringify({ error: 'Valid approvalId required' }), { status: 400 });
      const service = new FoodDeliveryRecoveryRefundService(env.DB);
      const saved = await service.getByApproval(approvalId);
      if (!saved) return new Response(JSON.stringify({ status: 'not_found' }), { status: 404 });
      if (saved.status === 'PROCESSED') return new Response(JSON.stringify({ status: 'already_processed', refundReference: saved.refund_reference }), { status: 200 });
      try {
        const provider = await new PaystackPaymentGateway(env.PAYSTACK_SECRET_KEY).getRefundByReference(saved.refund_reference);
        if (!provider.found) return new Response(JSON.stringify({ status: 'not_found_at_provider', message: 'No refund was found. Do not submit another automatically.' }), { status: 202 });
        const result = await service.reconcileSubmission(approvalId, provider);
        return new Response(JSON.stringify({ status: result.updated ? 'reconciled' : result.reason, providerStatus: provider.status, refundReference: provider.refundReference, amountCents: provider.amountCents }), { status: result.updated ? 200 : 409, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      } catch (error) {
        console.error('[food-recovery-refund] reconciliation unavailable:', error?.message || 'unknown');
        return new Response(JSON.stringify({ status: 'reconciliation_unavailable', message: 'No new refund was submitted.' }), { status: 503 });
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
      const [orders, inbound, actions, recoveryRefunds, recoveryPaymentReview, deliveryStatusNotifications, recoveryOfferNotifications, foodRefunds, restaurantOrderCustomerNotifications, restaurantOrderCancellationNotifications] = await Promise.all([
        env.DB.prepare(`SELECT o.order_id, o.status AS order_status, o.delivery_status,
          o.payment_status, o.payment_split_state, o.payment_initialization_state,
          o.payment_initialization_error, o.paid_at, o.payment_reference,
          o.restaurant_id, o.restaurant_name,
          o.courier_provider, o.courier_quote_id, o.courier_amount_cents,
          o.customer_total_cents, o.quote_expires_at,
          o.courier_booking_state, o.courier_booking_error, o.courier_booking_id,
          o.courier_booking_attempt_count, o.courier_booking_attempted_at,
          o.recovery_quote_state, o.recovery_quote_attempted_at, o.recovery_quote_error,
          o.prep_status, o.prep_started_at, o.prep_deadline_at, o.prep_revised_deadline_at,
          o.customer_cancel_requested_at,
          CASE WHEN o.customer_cancel_requested_at>0
            AND (m.owner_phone IS NULL OR TRIM(m.owner_phone)='')
            THEN 'RESTAURANT_CONTACT_MISSING' ELSE NULL END AS cancellation_notification_error,
          rq.approval_id AS recovery_approval_id,
          rq.provider_id AS recovery_provider_id,
          rq.provider_name AS recovery_provider_name,
          rq.provider_quote_id AS recovery_provider_quote_id,
          rq.courier_cost_cents AS recovery_courier_cost_cents,
          rq.customer_total_cents AS recovery_customer_total_cents,
          rq.eta_minutes AS recovery_quote_eta_minutes,
          rq.quote_expires_at AS recovery_quote_expires_at,
          rq.offer_state AS recovery_offer_state,
          rq.payment_state AS recovery_payment_state,
          rq.payment_reference AS recovery_payment_reference,
          rq.paid_at AS recovery_paid_at,
          rq.courier_booking_id AS recovery_courier_booking_id,
          o.restaurant_notification_state, o.restaurant_notification_error,
          o.courier_booking_customer_notice_state, o.courier_booking_customer_notice_error,
          o.courier_booking_owner_notice_state, o.courier_booking_owner_notice_error,
          o.courier_failure_customer_notice_state, o.courier_failure_customer_notice_error,
          o.courier_failure_owner_notice_state, o.courier_failure_owner_notice_error,
          o.food_expiry_customer_notice_state, o.food_expiry_customer_notice_error,
          o.food_expiry_owner_notice_state, o.food_expiry_owner_notice_error,
          o.prep_start_owner_notice_state, o.prep_start_owner_notice_error,
          o.prep_delay_customer_notice_state, o.prep_delay_customer_notice_error,
          o.prep_customer_20_notice_state, o.prep_owner_20_notice_state,
          o.prep_customer_30_notice_state, o.prep_owner_30_notice_state,
          o.prep_owner_40_notice_state, o.prep_customer_45_notice_state,
          o.prep_owner_45_notice_state, o.updated_at
          FROM restaurant_orders o
          LEFT JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
          LEFT JOIN restaurant_food_delivery_recovery_quotes rq
            ON rq.approval_id=(
              SELECT latest.approval_id
              FROM restaurant_food_delivery_recovery_quotes latest
              WHERE latest.order_id=o.order_id
                AND latest.offer_state IN ('UNCERTAIN','BOOKED','REJECTED')
              ORDER BY latest.created_at DESC LIMIT 1
            )
          WHERE (o.status='PAID' AND o.prep_status='UNRESOLVED'
              AND o.customer_cancel_requested_at>0
              AND o.courier_booking_state='NOT_STARTED' AND o.courier_booking_id IS NULL)
            OR (o.status='PAID' AND o.payment_status='PAID' AND o.courier_booking_id IS NULL
              AND o.courier_booking_state='REJECTED')
            OR (o.status='DELIVERY_FAILED' AND o.delivery_status='FAILED'
              AND o.payment_status='PAID' AND o.payment_split_state='VERIFIED'
              AND (
                NOT EXISTS (SELECT 1 FROM food_refunds fr
                  WHERE fr.order_id=o.order_id AND fr.status='PROCESSED')
                OR EXISTS (
                  SELECT 1 FROM restaurant_food_delivery_recovery_quotes failed_recovery
                  WHERE failed_recovery.order_id=o.order_id
                    AND failed_recovery.offer_state IN ('BOOKED','REJECTED')
                    AND failed_recovery.payment_state='VERIFIED'
                    AND NOT EXISTS (SELECT 1 FROM food_delivery_recovery_refunds rr
                      WHERE rr.approval_id=failed_recovery.approval_id AND rr.status='PROCESSED')
                )
              ))
            OR o.restaurant_notification_state='UNCERTAIN'
            OR o.payment_initialization_state='UNCERTAIN'
            OR o.courier_booking_state='UNCERTAIN'
            OR o.courier_booking_customer_notice_state='UNCERTAIN'
            OR o.courier_booking_owner_notice_state='UNCERTAIN'
            OR o.courier_failure_customer_notice_state='UNCERTAIN'
            OR o.courier_failure_owner_notice_state='UNCERTAIN'
            OR o.food_expiry_customer_notice_state='UNCERTAIN'
            OR o.food_expiry_owner_notice_state='UNCERTAIN'
            OR (o.restaurant_notification_state='PROCESSING' AND o.restaurant_notification_attempted_at<?)
            OR (o.courier_booking_customer_notice_state='PROCESSING' AND o.updated_at<?)
            OR (o.courier_booking_owner_notice_state='PROCESSING' AND o.updated_at<?)
            OR (o.courier_failure_customer_notice_state='PROCESSING' AND o.updated_at<?)
            OR (o.courier_failure_owner_notice_state='PROCESSING' AND o.updated_at<?)
            OR o.prep_start_owner_notice_state='UNCERTAIN'
            OR o.prep_delay_customer_notice_state='UNCERTAIN'
            OR o.prep_customer_20_notice_state='UNCERTAIN' OR o.prep_owner_20_notice_state='UNCERTAIN'
            OR o.prep_customer_30_notice_state='UNCERTAIN' OR o.prep_owner_30_notice_state='UNCERTAIN'
            OR o.prep_owner_40_notice_state='UNCERTAIN'
            OR o.prep_customer_45_notice_state='UNCERTAIN' OR o.prep_owner_45_notice_state='UNCERTAIN'
            OR (o.prep_start_owner_notice_state='PROCESSING' AND o.prep_start_owner_notice_attempted_at<?)
            OR (o.prep_delay_customer_notice_state='PROCESSING' AND o.prep_delay_customer_notice_attempted_at<?)
            OR (o.prep_customer_20_notice_state='PROCESSING' AND o.prep_customer_20_notice_attempted_at<?)
            OR (o.prep_owner_20_notice_state='PROCESSING' AND o.prep_owner_20_notice_attempted_at<?)
            OR (o.prep_customer_30_notice_state='PROCESSING' AND o.prep_customer_30_notice_attempted_at<?)
            OR (o.prep_owner_30_notice_state='PROCESSING' AND o.prep_owner_30_notice_attempted_at<?)
            OR (o.prep_owner_40_notice_state='PROCESSING' AND o.prep_owner_40_notice_attempted_at<?)
            OR (o.prep_customer_45_notice_state='PROCESSING' AND o.prep_customer_45_notice_attempted_at<?)
            OR (o.prep_owner_45_notice_state='PROCESSING' AND o.prep_owner_45_notice_attempted_at<?)
          ORDER BY o.updated_at ASC LIMIT 100`).bind(staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore, staleBefore).all(),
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
          ORDER BY a.updated_at ASC LIMIT 500`).bind(staleBefore,staleBefore).all(),
        env.DB.prepare(`SELECT f.approval_id, f.order_id, f.payment_reference,
          f.refund_reference, f.amount_cents, f.currency, f.status,
          f.approved_by, f.reviewed_by, f.approval_reason, f.evidence_reference,
          f.paystack_refund_id, f.error_code, f.created_at, f.updated_at,
          r.offer_state AS recovery_offer_state, r.payment_state AS recovery_payment_state
          FROM food_delivery_recovery_refunds f
          JOIN restaurant_food_delivery_recovery_quotes r ON r.approval_id=f.approval_id
          WHERE f.status IN ('AWAITING_REVIEW','PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION','FAILED')
          ORDER BY f.updated_at ASC LIMIT 100`).all(),
        env.DB.prepare(`SELECT r.approval_id, r.order_id, r.offer_state, r.payment_state,
          r.payment_initialization_state, r.payment_initialization_error, r.payment_reference,
          r.expected_courier_share_cents, r.expected_platform_share_cents, r.customer_total_cents,
          r.paid_at, r.updated_at, o.courier_booking_state, o.courier_booking_error,
          e.provider_event_id, e.provider_transaction_id, e.exception_type,
          e.resolution_evidence_json, e.reviewed_by,
          e.amount_cents AS event_amount_cents, e.currency AS event_currency,
          e.status AS event_status, e.received_at AS event_received_at,
          e.resolution_note AS event_resolution_note
          FROM restaurant_food_delivery_recovery_quotes r
          JOIN restaurant_orders o ON o.order_id=r.order_id
          LEFT JOIN payment_reconciliation_events e
            ON (e.payment_reference=r.payment_reference OR e.recovery_approval_id=r.approval_id)
            AND e.status='NEEDS_RECONCILIATION'
          WHERE r.payment_initialization_state='UNCERTAIN'
            OR r.payment_state='UNCERTAIN' OR r.offer_state='UNCERTAIN'
            OR e.provider_event_id IS NOT NULL
          ORDER BY COALESCE(e.received_at,r.updated_at) ASC LIMIT 100`).all(),
        env.DB.prepare(`SELECT event_id, order_id, booking_id, delivery_status,
          notification_state, notification_error,
          owner_notification_state, owner_notification_error, created_at, updated_at
          FROM restaurant_delivery_status_notifications
          WHERE notification_state IN ('PENDING','UNCERTAIN','REJECTED')
            OR (notification_state='PROCESSING' AND updated_at<?)
            OR owner_notification_state IN ('PENDING','UNCERTAIN','REJECTED')
            OR (owner_notification_state='PROCESSING' AND updated_at<?)
          ORDER BY created_at ASC LIMIT 100`).bind(staleBefore, staleBefore).all(),
        env.DB.prepare(`SELECT approval_id, order_id, customer_phone, offer_state,
          customer_notice_state, customer_notice_error,
          owner_notice_state, owner_notice_error, created_at, updated_at
          FROM restaurant_food_delivery_recovery_quotes
          WHERE customer_notice_state IN ('PENDING','UNCERTAIN','REJECTED')
            OR owner_notice_state IN ('PENDING','UNCERTAIN','REJECTED')
            OR (customer_notice_state='PROCESSING' AND updated_at<?)
            OR (owner_notice_state='PROCESSING' AND updated_at<?)
          ORDER BY updated_at ASC LIMIT 100`).bind(staleBefore, staleBefore).all(),
        env.DB.prepare(`SELECT order_id, payment_reference, refund_reference, amount_cents,
          currency, status, approved_by, reviewed_by, approval_reason,
          split_recovery_reference, paystack_refund_id, error_code, created_at, updated_at
          FROM food_refunds
          WHERE status IN ('AWAITING_REVIEW','PROCESSING','UNCERTAIN','PENDING','NEEDS_ATTENTION','FAILED')
          ORDER BY updated_at ASC LIMIT 100`).all(),
        env.DB.prepare(`SELECT event_id, order_id, recipient_phone, notification_type,
          notification_state, notification_error, created_at, updated_at
          FROM restaurant_order_customer_notifications
          WHERE notification_state IN ('PENDING','UNCERTAIN','REJECTED')
            OR (notification_state='PROCESSING' AND updated_at<?)
          ORDER BY created_at ASC LIMIT 100`).bind(staleBefore).all(),
        env.DB.prepare(`SELECT event_id, order_id, recipient_phone, notification_state,
          notification_error, created_at, updated_at
          FROM restaurant_order_cancellation_notifications
          WHERE notification_state IN ('PENDING','UNCERTAIN','REJECTED')
            OR (notification_state='PROCESSING' AND updated_at<?)
          ORDER BY created_at ASC LIMIT 100`).bind(staleBefore).all()
      ]);
      return new Response(JSON.stringify({
        status: 'read_only_review',
        generatedAt: Date.now(),
        automaticReplay: false,
        configuredCourierProviderId: String(env?.COURIER_EXPECTED_PROVIDER_ID || '') || null,
        orders: orders.results || [],
        inboundEvents: inbound.results || [],
        recoveryDeliveryRefunds: recoveryRefunds.results || [],
        recoveryPaymentReview: recoveryPaymentReview.results || [],
        deliveryStatusNotifications: deliveryStatusNotifications.results || [],
        recoveryOfferNotifications: recoveryOfferNotifications.results || [],
        foodRefunds: foodRefunds.results || [],
        restaurantOrderCustomerNotifications: restaurantOrderCustomerNotifications.results || [],
        restaurantOrderCancellationNotifications: restaurantOrderCancellationNotifications.results || [],
        failedDeliveryReviewWorkflow: {
          failedPaidOrdersRemainVisibleWhileAnyPaymentLegNeedsReview: true,
          originalFoodPaymentRequestEndpoint: '/api/v25/food/refunds/request',
          replacementDeliveryPaymentRequestEndpoint: '/api/v25/food/recovery-refunds/request',
          automaticRefunds: false,
          requiresIndependentHumanReview: true
        },
        recoveryDeliveryRefundWorkflow: {
          requestEndpoint: '/api/v25/food/recovery-refunds/request',
          independentReviewEndpoint: '/api/v25/food/recovery-refunds/execute',
          reconciliationEndpoint: '/api/v25/food/recovery-refunds/reconcile',
          separateFromOriginalFoodPayment: true,
          automaticRefunds: false,
          requiresDistinctApproverAndReviewer: true,
          uncertainSubmissionMayNotBeResubmitted: true
        },
        recoveryPaymentReconciliation: {
          endpoint: '/api/v25/food/recovery-payments/reconcile',
          requiresProviderVerifiedReferenceAmountCurrencyMetadataAndSplit: true,
          automaticBookingOnlyAfterExistingCustomerApprovalAndLiveQuote: true,
          automaticRefunds: false
        },
        courierReconciliation: {
          endpoint: '/api/v25/food/courier-bookings/reconcile',
          requiredEvidence: ['provider booking ID', 'provider-confirmed ETA', 'independent provider record reference'],
          requiresConfiguredProviderMatch: true,
          performsBookingOrRetry: false
        },
        message: 'This endpoint only lists unresolved work, including separately tracked replacement-delivery refunds. It does not resend WhatsApp messages, replay inbound events, book couriers, or issue refunds. Courier reconciliation requires independent provider evidence and an authenticated operator POST. Refund execution requires separate approval and review; uncertain submissions must be reconciled, never blindly resubmitted.'
      }), { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    // Operator records independently verified provider evidence. This is not
    // a provider lookup and never submits or retries a courier booking.
    if (path === '/api/v25/food/courier-bookings/reconcile' && method === 'POST') {
      const supplied = request.headers.get('x-mrai-food-operations-token') || '';
      if (!await constantTimeSecretMatch(env?.FOOD_OPERATIONS_REVIEW_TOKEN, supplied)) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      if (!env?.DB?.prepare || typeof env.DB.batch !== 'function') {
        return new Response(JSON.stringify({ error: 'Courier reconciliation ledger unavailable' }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      const rate = await consumeApiRateLimit(env.DB, request, 'food-courier-booking-reconcile', {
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
      const evidenceReference = String(body.evidenceReference || '').trim();
      const providerId = String(env?.COURIER_EXPECTED_PROVIDER_ID || '').trim();
      if (!providerId || String(body.providerId || '') !== providerId ||
          !orderId || orderId.length > 128 || reviewer.length < 2 || reviewer.length > 120 ||
          evidenceReference.length < 8 || evidenceReference.length > 500 ||
          !/^[A-Za-z0-9._:-]{1,160}$/.test(String(body.bookingId || '').trim()) ||
          !Number.isSafeInteger(Number(body.etaMinutes)) || Number(body.etaMinutes) <= 0 ||
          Number(body.etaMinutes) > 10080) {
        return new Response(JSON.stringify({ error: 'Valid order, configured provider, booking ID, ETA, reviewer and provider evidence reference are required' }), {
          status: 400, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
      try {
        const service = new RestaurantMenuService(env.DB);
        const result = await service.reconcileCourierBookingEvidence({
          orderId, bookingId: body.bookingId, providerId,
          trackingUrl: body.trackingUrl, etaMinutes: Number(body.etaMinutes),
          reviewer, evidenceReference
        });
        return new Response(JSON.stringify({
          status: result.updated ? 'reconciled' : result.reason,
          ...result,
          providerEvidenceMustBeIndependentlyVerified: true,
          bookingSubmissionPerformed: false
        }), {
          status: result.updated ? 200 : 409,
          headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      } catch (error) {
        console.error('[food-courier-reconcile] evidence recording failed:', error?.message || 'unknown');
        return new Response(JSON.stringify({ status: 'reconciliation_unavailable', bookingSubmissionPerformed: false }), {
          status: 503, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
        });
      }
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
      if (!result.updated) {
        // A repeated or out-of-order callback is already safely represented
        // by the persisted booking state. Acknowledge it so the provider does
        // not keep retrying an event that must not be replayed.
        const ignored = ['DUPLICATE_STATUS', 'STATUS_REGRESSION'].includes(result.reason);
        const status = result.reason === 'BOOKING_NOT_FOUND' ? 404
          : ignored ? 200 : result.reason === 'INVALID_STATUS' ? 400 : 409;
        return new Response(JSON.stringify({
          status: ignored ? 'ignored' : 'not_updated',
          deliveryUpdated: false, notificationQueued: false,
          duplicateOrStaleCallback: ignored, reason: result.reason
        }), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      return new Response(JSON.stringify({
        status: 'success', deliveryUpdated: true, notificationQueued: true,
        orderId: result.orderId, eventId: result.eventId
      }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }

    return new Response('Not Found', { status: 404 });
  },

  async scheduled(event, env, ctx) {
    const scheduledAt = Number(event?.scheduledTime) || Date.now();
    const isFoodDeliveryTick = event?.cron === '* * * * *';
    const runId = String(scheduledAt);
    const courierRunId = String(Math.floor(scheduledAt / 60_000));
    const tasks = [];
    if (!isFoodDeliveryTick) {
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
    let draftResult = null;
    let govPostsResult = null;
    let seekerRoleTerms = [];
    let adzunaTerms = ['jobs'];
    const configuredAdzunaTerms = String(env?.ADZUNA_SEARCH_TERMS || '').split(',').map((term) => term.trim()).filter(Boolean);
    let adzunaResult = null;
    let leverResult = null;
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
          govPostsResult = await feedCollector.collect(env?.DB, { commercialPermission: env?.GOVPOSTS_COMMERCIAL_PERMISSION === 'true' });
    } });
    tasks.push(govposts_feedTask);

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
      adzunaTerms = [...new Set([...seekerRoleTerms, ...configuredAdzunaTerms])]
            .slice(0, 5);
          if (!adzunaTerms.length) adzunaTerms.push('jobs');
          const adzunaCollector = new AdzunaSouthAfricaFeed();
          adzunaResult = await adzunaCollector.collect(env?.DB, {
            appId: env?.ADZUNA_APP_ID,
            appKey: env?.ADZUNA_APP_KEY,
            commercialPermission: env?.ADZUNA_COMMERCIAL_PERMISSION === 'true',
            searchTerms: adzunaTerms
          });
    } });
    tasks.push(adzuna_feedTask);

    const lever_feedTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'lever_feed', scheduledAt, work: async () => {
      const leverSites = String(env?.LEVER_JOB_SITES || '').split(',').map((site) => site.trim()).filter(Boolean).slice(0, 50);
          const leverCollector = new LeverPublicVacancyFeed();
          leverResult = await leverCollector.collect(env?.DB, { sites: leverSites });
          console.log(`Employment feeds: ${JSON.stringify({ govPosts: govPostsResult, adzuna: adzunaResult, lever: leverResult })}`);
    } });
    tasks.push(lever_feedTask);

    const employment_dispatchTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'employment_dispatch', scheduledAt, work: async () => {
      // Applications remain individually approved. No adapter means no false
          // submission claim; candidates still receive the original verified apply link.
          const employment = new EmploymentJourneyEngine(env?.DB, { application: new LeverApplicationAdapter(env) });
          dispatchResult = await employment.dispatchQueuedWork({ limit: 20, notifyCandidate: true });
          console.log(`Employment dispatch: ${JSON.stringify(dispatchResult)}`);
      
          employmentNotifications = await dispatchCandidateEmploymentNotifications({ db: env?.DB, env, limit: 20 });
          console.log(`Employment candidate notifications: ${JSON.stringify(employmentNotifications)}`);
    } });
    tasks.push(employment_dispatchTask);

    }

    const courier_retryTask = await runScheduledTask({ db: env?.DB, runId: courierRunId, taskName: 'courier_retry', scheduledAt, work: async () => {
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

      // Courier webhook state changes are acknowledged only after their
      // notification has been durably queued. Send once; ambiguous outcomes
      // are quarantined instead of blindly duplicated.
      await env.DB.prepare(`UPDATE restaurant_delivery_status_notifications
        SET notification_state='UNCERTAIN', notification_error='STALE_NOTIFICATION_CLAIM', updated_at=?
        WHERE notification_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_delivery_status_notifications
        SET owner_notification_state='UNCERTAIN', owner_notification_error='STALE_NOTIFICATION_CLAIM', updated_at=?
        WHERE owner_notification_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      const pendingDeliveryStatusOwnerNotices = await env.DB.prepare(`SELECT event_id, order_id,
        owner_phone, delivery_status FROM restaurant_delivery_status_notifications
        WHERE owner_notification_state='PENDING' AND owner_phone IS NOT NULL AND TRIM(owner_phone)<>'' ORDER BY created_at ASC LIMIT 30`).all();
      for (const notice of pendingDeliveryStatusOwnerNotices.results || []) {
        if (!await menuService.claimDeliveryStatusOwnerNotification(notice.event_id)) continue;
        try {
          const message = notice.delivery_status === 'DELIVERED'
            ? `✅ *Courier marked delivered*\\n\\nOrder: *${notice.order_id}*\\nPicup has reported this delivery as delivered. This is a courier status report, not independently verified proof of delivery.`
            : notice.delivery_status === 'FAILED'
              ? `⚠️ *Courier delivery failed*\\n\\nOrder: *${notice.order_id}*\\nPicup reported a delivery failure. Please hold any further handover and await support/recovery instructions.`
              : `🚚 *Courier update*\\n\\nOrder: *${notice.order_id}*\\nDelivery status: *${notice.delivery_status}*.`;
          await whatsapp.sendMessage(notice.owner_phone, { text: message });
          await menuService.finishDeliveryStatusOwnerNotification(notice.event_id, 'SENT');
        } catch (error) {
          await menuService.finishDeliveryStatusOwnerNotification(notice.event_id, 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
          console.error('[courier-status-owner-notification] outcome uncertain:', error?.message || 'unknown');
        }
      }

      const pendingDeliveryStatusNotices = await env.DB.prepare(`SELECT event_id, order_id,
        customer_phone, delivery_status FROM restaurant_delivery_status_notifications
        WHERE notification_state='PENDING' ORDER BY created_at ASC LIMIT 30`).all();
      for (const notice of pendingDeliveryStatusNotices.results || []) {
        if (!await menuService.claimDeliveryStatusNotification(notice.event_id)) continue;
        if (!notice.customer_phone) {
          await menuService.finishDeliveryStatusNotification(notice.event_id, 'REJECTED', 'CUSTOMER_CONTACT_MISSING');
          continue;
        }
        try {
          const message = notice.delivery_status === 'DELIVERED'
            ? `🎉 *Order delivered*\n\nYour restaurant order *${notice.order_id}* has been marked delivered by the courier.`
            : notice.delivery_status === 'FAILED'
              ? `⚠️ *Delivery failed*\n\nThe courier has reported a delivery failure for order *${notice.order_id}*. Your payment and refund status require review; mrAI will not claim a refund has been issued.`
              : `🚚 *Delivery update*\n\nYour order *${notice.order_id}* status: *${notice.delivery_status}*.`;
          await whatsapp.sendMessage(notice.customer_phone, { text: message });
          await menuService.finishDeliveryStatusNotification(notice.event_id, 'SENT');
        } catch (error) {
          await menuService.finishDeliveryStatusNotification(notice.event_id, 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
          console.error('[courier-status-notification] outcome uncertain:', error?.message || 'unknown');
        }
      }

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

      // Payment is the trigger to begin preparation. Restaurant acceptance alone
      // must never start the kitchen timer or courier dispatch.
      await env.DB.prepare(`UPDATE restaurant_orders SET
        prep_start_owner_notice_state=CASE WHEN prep_start_owner_notice_state='PROCESSING' AND prep_start_owner_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_start_owner_notice_state END,
        prep_delay_customer_notice_state=CASE WHEN prep_delay_customer_notice_state='PROCESSING' AND prep_delay_customer_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_delay_customer_notice_state END,
        prep_customer_20_notice_state=CASE WHEN prep_customer_20_notice_state='PROCESSING' AND prep_customer_20_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_customer_20_notice_state END,
        prep_owner_20_notice_state=CASE WHEN prep_owner_20_notice_state='PROCESSING' AND prep_owner_20_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_owner_20_notice_state END,
        prep_customer_30_notice_state=CASE WHEN prep_customer_30_notice_state='PROCESSING' AND prep_customer_30_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_customer_30_notice_state END,
        prep_owner_30_notice_state=CASE WHEN prep_owner_30_notice_state='PROCESSING' AND prep_owner_30_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_owner_30_notice_state END,
        prep_owner_40_notice_state=CASE WHEN prep_owner_40_notice_state='PROCESSING' AND prep_owner_40_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_owner_40_notice_state END,
        prep_customer_45_notice_state=CASE WHEN prep_customer_45_notice_state='PROCESSING' AND prep_customer_45_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_customer_45_notice_state END,
        prep_owner_45_notice_state=CASE WHEN prep_owner_45_notice_state='PROCESSING' AND prep_owner_45_notice_attempted_at<? THEN 'UNCERTAIN' ELSE prep_owner_45_notice_state END,
        updated_at=?
        WHERE (prep_start_owner_notice_state='PROCESSING' AND prep_start_owner_notice_attempted_at<?)
          OR (prep_delay_customer_notice_state='PROCESSING' AND prep_delay_customer_notice_attempted_at<?)
          OR (prep_customer_20_notice_state='PROCESSING' AND prep_customer_20_notice_attempted_at<?)
          OR (prep_owner_20_notice_state='PROCESSING' AND prep_owner_20_notice_attempted_at<?)
          OR (prep_customer_30_notice_state='PROCESSING' AND prep_customer_30_notice_attempted_at<?)
          OR (prep_owner_30_notice_state='PROCESSING' AND prep_owner_30_notice_attempted_at<?)
          OR (prep_owner_40_notice_state='PROCESSING' AND prep_owner_40_notice_attempted_at<?)
          OR (prep_customer_45_notice_state='PROCESSING' AND prep_customer_45_notice_attempted_at<?)
          OR (prep_owner_45_notice_state='PROCESSING' AND prep_owner_45_notice_attempted_at<?)`)
        .bind(now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000, now - 5 * 60 * 1000).run();
      const delayedPrepOrders = await env.DB.prepare(`SELECT order_id, customer_phone, prep_revised_deadline_at
        FROM restaurant_orders
        WHERE status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_delay_customer_notice_state='PENDING'
        ORDER BY updated_at ASC LIMIT 20`).all();
      for (const order of delayedPrepOrders.results || []) {
        const claim = await env.DB.prepare(`UPDATE restaurant_orders
          SET prep_delay_customer_notice_state='PROCESSING', prep_delay_customer_notice_attempted_at=?, updated_at=?
          WHERE order_id=? AND prep_delay_customer_notice_state='PENDING'`)
          .bind(now, now, order.order_id).run();
        if (Number(claim?.meta?.changes || 0) !== 1) continue;
        try {
          const eta = new Date(Number(order.prep_revised_deadline_at)).toLocaleString('en-ZA');
          await whatsapp.sendMessage(order.customer_phone, { text: `⏱️ *Preparation update — order ${order.order_id}*\n\nThe restaurant has reported a delay. Its revised preparation ETA is ${eta}. This is an estimate from the restaurant, not a courier ETA. We will arrange collection only after the restaurant confirms the food is ready.` });
          await env.DB.prepare(`UPDATE restaurant_orders SET prep_delay_customer_notice_state='SENT',
            prep_delay_customer_notice_error=NULL, updated_at=?
            WHERE order_id=? AND prep_delay_customer_notice_state='PROCESSING'`)
            .bind(Date.now(), order.order_id).run();
        } catch (error) {
          await env.DB.prepare(`UPDATE restaurant_orders SET prep_delay_customer_notice_state='UNCERTAIN',
            prep_delay_customer_notice_error='WHATSAPP_SEND_OUTCOME_UNKNOWN', updated_at=?
            WHERE order_id=? AND prep_delay_customer_notice_state='PROCESSING'`)
            .bind(Date.now(), order.order_id).run();
          console.error('[food-preparation-delay-notice] outcome uncertain:', error?.message || 'unknown');
        }
      }

      const paidPrepStarts = await env.DB.prepare(`SELECT o.order_id, o.restaurant_id, o.prep_target_minutes,
        o.prep_start_owner_notice_state, m.owner_phone
        FROM restaurant_orders o JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.status='PAID' AND o.payment_status='PAID'
          AND o.payment_split_state='VERIFIED' AND o.prep_status='PREPARING'
          AND o.prep_start_owner_notice_state='PENDING'
        ORDER BY o.paid_at ASC LIMIT 20`).all();
      for (const order of paidPrepStarts.results || []) {
        const claim = await env.DB.prepare(`UPDATE restaurant_orders
          SET prep_start_owner_notice_state='PROCESSING', prep_start_owner_notice_attempted_at=?, updated_at=?
          WHERE order_id=? AND prep_start_owner_notice_state='PENDING'
            AND status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED'`)
          .bind(now, now, order.order_id).run();
        if (Number(claim?.meta?.changes || 0) !== 1) continue;
        if (!order.owner_phone) {
          await env.DB.prepare(`UPDATE restaurant_orders SET prep_start_owner_notice_state='REJECTED',
            prep_start_owner_notice_error='OWNER_CONTACT_MISSING' WHERE order_id=? AND prep_start_owner_notice_state='PROCESSING'`)
            .bind(order.order_id).run();
          continue;
        }
        try {
          const prepTarget = Math.max(10, Math.min(180, Number(order.prep_target_minutes) || 30));
          await whatsapp.sendMessage(order.owner_phone, { text: `💳 *Payment verified — begin preparing order ${order.order_id}*\n\nPayment is confirmed. Please start preparing the food now. Your preparation target is ${prepTarget} minutes. When the food is physically ready for collection, reply exactly:\n*READY ORDER ${order.order_id}*\n\nDo not hand the order to anyone until mrAI confirms the courier booking.` });
          await env.DB.prepare(`UPDATE restaurant_orders SET prep_start_owner_notice_state='SENT',
            prep_start_owner_notice_error=NULL, updated_at=? WHERE order_id=? AND prep_start_owner_notice_state='PROCESSING'`)
            .bind(Date.now(), order.order_id).run();
        } catch (error) {
          await env.DB.prepare(`UPDATE restaurant_orders SET prep_start_owner_notice_state='UNCERTAIN',
            prep_start_owner_notice_error='WHATSAPP_SEND_OUTCOME_UNKNOWN', updated_at=?
            WHERE order_id=? AND prep_start_owner_notice_state='PROCESSING'`)
            .bind(Date.now(), order.order_id).run();
          console.error('[food-preparation-start-notice] outcome uncertain:', error?.message || 'unknown');
        }
      }

      // Restaurant preparation SLA: reminders and escalation are notifications only.
      // No stage cancels a paid order, issues a refund, or dispatches a courier.
      await env.DB.prepare(`UPDATE restaurant_orders
        SET prep_status=CASE WHEN prep_status='PREPARING' THEN 'DELAYED' ELSE prep_status END,
            prep_customer_20_notice_state='PENDING',
            prep_owner_20_notice_state='PENDING',
            updated_at=?
        WHERE status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_status='PREPARING'
          AND prep_deadline_at<=?`)
        .bind(now, now + 10 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET prep_status=CASE WHEN prep_status IN ('PREPARING','DELAYED','OVERDUE') THEN 'OVERDUE' ELSE prep_status END,
            prep_customer_30_notice_state='PENDING',
            prep_owner_30_notice_state='PENDING',
            updated_at=?
        WHERE status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_status='DELAYED'
          AND prep_deadline_at<=?`)
        .bind(now, now).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET prep_status='ESCALATED', prep_owner_40_notice_state='PENDING', updated_at=?
        WHERE status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_status='OVERDUE'
          AND prep_deadline_at<=?`)
        .bind(now, now - 10 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET prep_status='UNRESOLVED',
            prep_customer_45_notice_state='PENDING',
            prep_owner_45_notice_state='PENDING',
            updated_at=?
        WHERE status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED'
          AND prep_status='ESCALATED'
          AND prep_deadline_at<=?`)
        .bind(now, now - 15 * 60 * 1000).run();

      const prepNotices = await env.DB.prepare(`SELECT o.order_id, o.customer_phone,
        o.prep_target_minutes, o.prep_customer_20_notice_state, o.prep_owner_20_notice_state,
        o.prep_customer_30_notice_state, o.prep_owner_30_notice_state,
        o.prep_owner_40_notice_state, o.prep_customer_45_notice_state,
        o.prep_owner_45_notice_state, o.prep_status, m.owner_phone
        FROM restaurant_orders o JOIN restaurant_menus m ON m.restaurant_id=o.restaurant_id
        WHERE o.status='PAID' AND o.payment_status='PAID' AND o.payment_split_state='VERIFIED'
          AND (
            (o.prep_status IN ('DELAYED','OVERDUE','ESCALATED','UNRESOLVED')
              AND (o.prep_customer_20_notice_state='PENDING' OR o.prep_owner_20_notice_state='PENDING'))
            OR (o.prep_status IN ('OVERDUE','ESCALATED','UNRESOLVED')
              AND (o.prep_customer_30_notice_state='PENDING' OR o.prep_owner_30_notice_state='PENDING'))
            OR (o.prep_status IN ('ESCALATED','UNRESOLVED') AND o.prep_owner_40_notice_state='PENDING')
            OR (o.prep_status='UNRESOLVED'
              AND (o.prep_customer_45_notice_state='PENDING' OR o.prep_owner_45_notice_state='PENDING'))
          )
        ORDER BY o.restaurant_accepted_at ASC LIMIT 20`).all();
      const prepStages = [
        ['prep_customer_20_notice_state','customer','20-minute preparation check-in'],
        ['prep_owner_20_notice_state','owner','20-minute preparation reminder'],
        ['prep_customer_30_notice_state','customer','Your restaurant order is taking longer than the 30-minute target. We have asked the restaurant for an update.'],
        ['prep_owner_30_notice_state','owner','The 30-minute preparation target has passed. Please update the customer with a realistic ETA.'],
        ['prep_owner_40_notice_state','owner','The order is 40 minutes old and has been escalated for human support intervention.'],
        ['prep_customer_45_notice_state','customer','Your agreed preparation window has passed and the delay has been escalated. You can keep waiting, or reply CANCEL ORDER followed by this order number to request cancellation. If you cancel, the full original-payment refund enters independent two-person review; it is not automatic or instant.'],
        ['prep_owner_45_notice_state','owner','The agreed preparation target and escalation window have passed. Human support must assess next steps. Do not dispatch a courier until food is confirmed ready.']
      ];
      const prepText = {
        prep_customer_20_notice_state: 'A quick update: your restaurant is preparing your order. We will keep you informed.',
        prep_owner_20_notice_state: 'Please confirm preparation progress and update the customer if delayed.',
        prep_customer_30_notice_state: null,
        prep_owner_30_notice_state: null,
        prep_owner_40_notice_state: null,
        prep_customer_45_notice_state: null,
        prep_owner_45_notice_state: null
      };
      for (const notice of prepNotices.results || []) {
        for (const [column, recipient, stageMessage] of prepStages) {
          if (notice[column] !== 'PENDING') continue;
          const phone = recipient === 'customer' ? notice.customer_phone : notice.owner_phone;
          const attemptedAtColumn = column.replace('_notice_state', '_notice_attempted_at');
          const claimed = await env.DB.prepare(`UPDATE restaurant_orders
            SET ${column}='PROCESSING', ${attemptedAtColumn}=?, updated_at=?
            WHERE order_id=? AND ${column}='PENDING'`)
            .bind(now, now, notice.order_id).run();
          if (Number(claimed?.meta?.changes || 0) !== 1) continue;
          if (!phone) {
            await env.DB.prepare(`UPDATE restaurant_orders SET ${column}='REJECTED' WHERE order_id=? AND ${column}='PROCESSING'`)
              .bind(notice.order_id).run();
            continue;
          }
          try {
            await whatsapp.sendMessage(phone, { text: `🍽️ *Order ${notice.order_id}*\n\n${stageMessage || prepText[column] || 'Please contact restaurant support for an update.'}` });
            await env.DB.prepare(`UPDATE restaurant_orders SET ${column}='SENT', updated_at=? WHERE order_id=? AND ${column}='PROCESSING'`)
              .bind(Date.now(), notice.order_id).run();
          } catch (error) {
            await env.DB.prepare(`UPDATE restaurant_orders SET ${column}='UNCERTAIN' WHERE order_id=? AND ${column}='PROCESSING'`)
              .bind(notice.order_id).run();
            console.error('[food-preparation-notice] send outcome uncertain:', error?.message || 'unknown');
          }
        }
      }

      // Customer-facing restaurant decision and food-ready messages use a durable
      // one-attempt outbox. Stale claims are quarantined, never resent automatically.
      await env.DB.prepare(`UPDATE restaurant_order_customer_notifications
        SET notification_state='UNCERTAIN', notification_error='STALE_NOTIFICATION_CLAIM', updated_at=?
        WHERE notification_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      const pendingRestaurantCustomerNotices = await env.DB.prepare(`SELECT event_id, order_id,
        recipient_phone, notification_type, message_text
        FROM restaurant_order_customer_notifications
        WHERE notification_state='PENDING'
        ORDER BY created_at ASC LIMIT 20`).all();
      for (const notice of pendingRestaurantCustomerNotices.results || []) {
        const claim = await env.DB.prepare(`UPDATE restaurant_order_customer_notifications
          SET notification_state='PROCESSING', notification_error=NULL, updated_at=?
          WHERE event_id=? AND notification_state='PENDING'`)
          .bind(Date.now(), notice.event_id).run();
        if (Number(claim?.meta?.changes || 0) !== 1) continue;
        try {
          const exists = typeof whatsapp.checkWhatsapp === 'function'
            ? await whatsapp.checkWhatsapp(notice.recipient_phone) : null;
          if (exists === false) {
            await env.DB.prepare(`UPDATE restaurant_order_customer_notifications
              SET notification_state='REJECTED', notification_error='CUSTOMER_NUMBER_NOT_ON_WHATSAPP', updated_at=?
              WHERE event_id=? AND notification_state='PROCESSING'`)
              .bind(Date.now(), notice.event_id).run();
            continue;
          }
          await whatsapp.sendMessage(notice.recipient_phone, { text: notice.message_text });
          await env.DB.prepare(`UPDATE restaurant_order_customer_notifications
            SET notification_state='SENT', notification_error=NULL, updated_at=?
            WHERE event_id=? AND notification_state='PROCESSING'`)
            .bind(Date.now(), notice.event_id).run();
        } catch (error) {
          await env.DB.prepare(`UPDATE restaurant_order_customer_notifications
            SET notification_state='UNCERTAIN', notification_error='WHATSAPP_SEND_OUTCOME_UNKNOWN', updated_at=?
            WHERE event_id=? AND notification_state='PROCESSING'`)
            .bind(Date.now(), notice.event_id).run();
          console.error('[food-customer-notification] send outcome uncertain:', error?.message || 'unknown');
        }
      }

      // Customer cancellation notices are a durable one-attempt outbox.
      // Never rely on the cancelled customer's live WhatsApp request to notify the restaurant.
      await env.DB.prepare(`UPDATE restaurant_order_cancellation_notifications
        SET notification_state='UNCERTAIN', notification_error='STALE_NOTIFICATION_CLAIM', updated_at=?
        WHERE notification_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      const pendingCancellationNotices = await env.DB.prepare(`SELECT event_id, order_id,
        recipient_phone, message_text FROM restaurant_order_cancellation_notifications
        WHERE notification_state='PENDING' ORDER BY created_at ASC LIMIT 20`).all();
      for (const notice of pendingCancellationNotices.results || []) {
        if (!await menuService.claimRestaurantOrderCancellationNotification(notice.event_id)) continue;
        try {
          const exists = typeof whatsapp.checkWhatsapp === 'function'
            ? await whatsapp.checkWhatsapp(notice.recipient_phone) : null;
          if (exists === false) {
            await menuService.finishRestaurantOrderCancellationNotification(
              notice.event_id, 'REJECTED', 'OWNER_NUMBER_NOT_ON_WHATSAPP'
            );
            continue;
          }
          await whatsapp.sendMessage(notice.recipient_phone, { text: notice.message_text });
          await menuService.finishRestaurantOrderCancellationNotification(notice.event_id, 'SENT');
        } catch (error) {
          await menuService.finishRestaurantOrderCancellationNotification(
            notice.event_id, 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN'
          );
          console.error('[food-order-cancellation-notice] send outcome uncertain:', error?.message || 'unknown');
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
          await whatsapp.sendMessage(notice.owner_phone, { text: `🍽️ *New mrAI restaurant order request*\n\nOrder: *${notice.order_id}*\nCustomer: ${notice.customer_phone}\nItems: ${notice.item_name}\nDelivery: ${notice.delivery_address}\nCustomer total: R${(Number(notice.customer_total_cents) / 100).toFixed(2)}\n\nCourier quote expiry: ${new Date(Number(notice.quote_expires_at)).toLocaleString('en-ZA')}\n\nReply *ACCEPT ORDER ${notice.order_id}* or *REJECT ORDER ${notice.order_id}*. Do not prepare until mrAI confirms payment. Once payment is verified, start preparation; when the food is ready, confirm READY. Do not hand over the food until mrAI confirms the courier booking.` });
          await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='SENT', restaurant_notification_error=NULL, updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
            .bind(Date.now(), notice.order_id).run();
        } catch (error) {
          await env.DB.prepare("UPDATE restaurant_orders SET restaurant_notification_state='UNCERTAIN', restaurant_notification_error='WHATSAPP_SEND_OUTCOME_UNKNOWN', updated_at=? WHERE order_id=? AND restaurant_notification_state='PROCESSING'")
            .bind(Date.now(), notice.order_id).run();
          console.error('[food-order-notification] scheduled send uncertain:', error?.message || 'unknown');
        }
      }
      // Recover abandoned recovery claims conservatively. A stale external
      // request may have reached its provider, so never reset it for blind retry.
      await env.DB.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET payment_initialization_state='UNCERTAIN',
            payment_initialization_error='STALE_RECOVERY_PAYMENT_INITIALIZATION',
            updated_at=?
        WHERE payment_initialization_state='PROCESSING' AND payment_state='PENDING'
          AND updated_at<?`).bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET customer_notice_state='UNCERTAIN', customer_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE customer_notice_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET owner_notice_state='UNCERTAIN', owner_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE owner_notice_state='PROCESSING' AND updated_at<?`)
        .bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_food_delivery_recovery_quotes
        SET offer_state='UNCERTAIN', updated_at=?
        WHERE offer_state='BOOKING_PROCESSING' AND EXISTS (
          SELECT 1 FROM restaurant_orders o
          WHERE o.order_id=restaurant_food_delivery_recovery_quotes.order_id
            AND o.courier_booking_state='PROCESSING'
            AND o.courier_booking_attempted_at<?
        )`).bind(now, now - 5 * 60 * 1000).run();
      // Repair the legacy crash window before quarantining stale claims:
      // a live pending customer offer is authoritative and must not be paired
      // with a contradictory "no quote obtained" failure notice.
      await env.DB.prepare(`UPDATE restaurant_orders
        SET recovery_quote_state='OFFERED', recovery_quote_error=NULL,
            courier_booking_error=CASE WHEN courier_booking_error='RECOVERY_QUOTE_UNCERTAIN'
              THEN NULL ELSE courier_booking_error END,
            courier_failure_customer_notice_state=CASE
              WHEN courier_booking_error='RECOVERY_QUOTE_UNCERTAIN'
                AND courier_failure_customer_notice_state='PENDING' THEN 'REJECTED'
              ELSE courier_failure_customer_notice_state END,
            courier_failure_owner_notice_state=CASE
              WHEN courier_booking_error='RECOVERY_QUOTE_UNCERTAIN'
                AND courier_failure_owner_notice_state='PENDING' THEN 'REJECTED'
              ELSE courier_failure_owner_notice_state END,
            updated_at=?
        WHERE recovery_quote_state='PROCESSING'
          AND recovery_quote_attempted_at<?
          AND EXISTS (
            SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
            WHERE r.order_id=restaurant_orders.order_id
              AND r.offer_state='PENDING_APPROVAL'
              AND r.quote_expires_at>? AND r.approval_expires_at>?
          )`)
        .bind(now, now - 5 * 60 * 1000, now, now).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET recovery_quote_state='UNCERTAIN',
            recovery_quote_error='STALE_RECOVERY_QUOTE_CLAIM',
            courier_booking_error='RECOVERY_QUOTE_UNCERTAIN',
            courier_failure_customer_notice_state='PENDING',
            courier_failure_owner_notice_state='PENDING', updated_at=?
        WHERE recovery_quote_state='PROCESSING'
          AND recovery_quote_attempted_at<?
          AND NOT EXISTS (
            SELECT 1 FROM restaurant_food_delivery_recovery_quotes r
            WHERE r.order_id=restaurant_orders.order_id
              AND r.offer_state='PENDING_APPROVAL'
              AND r.quote_expires_at>? AND r.approval_expires_at>?
          )`)
        .bind(now, now - 5 * 60 * 1000, now, now).run();
      await menuService.quarantineStaleCourierBookingClaims(now, 5 * 60 * 1000);
      await env.DB.prepare(`UPDATE restaurant_orders
        SET courier_failure_customer_notice_state='UNCERTAIN', courier_failure_customer_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE courier_failure_customer_notice_state='PROCESSING' AND updated_at<?
          AND courier_booking_state IN ('REJECTED','UNCERTAIN')`).bind(now, now - 5 * 60 * 1000).run();
      await env.DB.prepare(`UPDATE restaurant_orders
        SET courier_failure_owner_notice_state='UNCERTAIN', courier_failure_owner_notice_error='STALE_NOTICE_CLAIM', updated_at=?
        WHERE courier_failure_owner_notice_state='PROCESSING' AND updated_at<?
          AND courier_booking_state IN ('REJECTED','UNCERTAIN')`).bind(now, now - 5 * 60 * 1000).run();
      // Dispatch work is isolated from failure-notice work. Only READY,
      // paid, split-verified orders can consume this bounded booking batch.
      const pendingCourierOrders = await env.DB.prepare(`SELECT order_id, customer_phone, restaurant_id,
        item_name, items_json, pickup_address, delivery_address, courier_provider, courier_quote_id, quote_expires_at,
        paid_at, prep_status, courier_booking_state, courier_booking_error
        FROM restaurant_orders WHERE status='PAID' AND payment_status='PAID'
          AND payment_split_state='VERIFIED' AND prep_status='READY'
          AND courier_booking_id IS NULL AND courier_booking_state='NOT_STARTED'
        ORDER BY paid_at ASC LIMIT 20`).all();

      // Failure notices have their own bounded queue, so rejected/uncertain
      // orders never occupy slots needed by READY orders awaiting dispatch.
      const pendingCourierFailureNotices = await env.DB.prepare(`SELECT order_id, customer_phone,
        restaurant_id, courier_booking_state, courier_booking_error, quote_expires_at,
        paid_at, prep_status, courier_failure_customer_notice_state,
        courier_failure_owner_notice_state
        FROM restaurant_orders WHERE status='PAID' AND payment_status='PAID'
          AND payment_split_state='VERIFIED' AND courier_booking_id IS NULL
          AND courier_booking_state IN ('REJECTED','UNCERTAIN')
          AND (courier_failure_customer_notice_state='PENDING'
            OR courier_failure_owner_notice_state='PENDING')
        ORDER BY updated_at ASC LIMIT 20`).all();
      
      // Request one fresh Picup quote only after the restaurant has confirmed
      // READY and the paid order's original courier quote has expired. The
      // expected provider ID is an explicit deployment setting; no alternate
      // courier is silently accepted.
      const expectedCourierProviderId = String(env.COURIER_EXPECTED_PROVIDER_ID || '').trim();
      if (expectedCourierProviderId) {
        // Reclaim abandoned read-only quote lookups after a bounded lease.
      await menuService.reconcileFoodDeliveryRecoveryApprovalTombstones(now);
      await menuService.recoverStaleFoodDeliveryRecoveryQuoteClaims(now);
      const recoveryCandidates = await env.DB.prepare("SELECT order_id, customer_phone, restaurant_id, item_name, items_json, item_price_cents, pickup_address, delivery_address, quote_expires_at FROM restaurant_orders WHERE status='PAID' AND payment_status='PAID' AND payment_split_state='VERIFIED' AND prep_status='READY' AND courier_booking_id IS NULL AND courier_booking_state='REJECTED' AND quote_expires_at<=? AND recovery_quote_state IN ('NOT_STARTED','OFFERED') AND courier_booking_attempt_count<3 AND (SELECT COUNT(*) FROM restaurant_food_delivery_recovery_quotes attempts WHERE attempts.order_id=restaurant_orders.order_id)<2 AND NOT EXISTS (SELECT 1 FROM restaurant_food_delivery_recovery_quotes r WHERE r.order_id=restaurant_orders.order_id AND r.offer_state IN ('PENDING_APPROVAL','APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED','BOOKING_PROCESSING','UNCERTAIN')) ORDER BY quote_expires_at ASC LIMIT 10").bind(now).all();
        for (const order of recoveryCandidates.results || []) {
          if (!await menuService.claimFoodDeliveryRecoveryQuote(order.order_id, now)) continue;
          const goodsSubtotalCents = Number(order.item_price_cents);
          const items = getFoodOrderItems(order);
          if (!Number.isSafeInteger(goodsSubtotalCents) || goodsSubtotalCents <= 0 ||
              !items.length || !order.pickup_address || !order.delivery_address) {
            await menuService.finishFoodDeliveryRecoveryQuote(order.order_id, 'REJECTED', 'RECOVERY_ORDER_DATA_INVALID');
            continue;
          }
          // Use the same canonical load-classification path as the original
          // food checkout. Do not hard-code a vehicle class in recovery.
          const quoteResult = await courier.getQuotes({
            pickupLocation: order.pickup_address,
            dropoffLocation: order.delivery_address,
            items
          });
          const quote = quoteResult?.cheapestQuote;
          if (!quote || String(quote.providerId) !== expectedCourierProviderId) {
            await menuService.finishFoodDeliveryRecoveryQuote(order.order_id, 'REJECTED',
              quote ? 'UNEXPECTED_COURIER_PROVIDER' : (quoteResult?.errorCode || 'NO_FRESH_PICUP_QUOTE'));
            continue;
          }
          const quoteExpiresAt = Date.parse(quote.expiresAt);
          if (!Number.isSafeInteger(quoteExpiresAt) || quoteExpiresAt <= Date.now()) {
            await menuService.finishFoodDeliveryRecoveryQuote(order.order_id, 'REJECTED', 'FRESH_COURIER_QUOTE_INVALID');
            continue;
          }
          let pricing;
          try {
            pricing = calculateFoodDeliveryPrice({
              foodSubtotalCents: goodsSubtotalCents,
              courierQuoteCents: Number(quote.rawQuoteCents)
            });
          } catch {
            await menuService.finishFoodDeliveryRecoveryQuote(order.order_id, 'REJECTED', 'FRESH_COURIER_PRICE_INVALID');
            continue;
          }
          const approvalId = 'food_recovery_' + crypto.randomUUID().replace(/-/g, '');
          const offer = {
            approvalId, orderId: order.order_id, customerPhone: order.customer_phone,
            providerId: quote.providerId, providerQuoteId: quote.providerQuoteId,
            providerName: quote.providerName, goodsSubtotalCents,
            courierCostCents: pricing.courierCostCents,
            courierMarginCents: pricing.courierMarginCents,
            customerTotalCents: pricing.courierCostCents + pricing.courierMarginCents,
            currency: 'ZAR', etaMinutes: quote.etaMinutes, quoteExpiresAt
          };
          offer.payloadHash = await hashApprovalPayload(buildFoodDeliveryRecoveryApprovalPayload(offer));
          const created = await menuService.createFoodDeliveryRecoveryOffer(offer);
          if (!created.created) {
            await menuService.finishFoodDeliveryRecoveryQuote(order.order_id, 'REJECTED',
              created.reason || 'RECOVERY_OFFER_NOT_CREATED');
            continue;
          }
        }
      }

      await menuService.quarantineStaleFoodDeliveryRecoveryNotices(now);
      await menuService.expireFoodDeliveryRecoveryOffers(now);
      const pendingRecoveryNotices = await menuService.listPendingFoodDeliveryRecoveryNotices(20);
      for (const offer of pendingRecoveryNotices) {
        const expiry = new Date(Number(offer.quote_expires_at)).toLocaleString('en-ZA');
        const amount = (Number(offer.customer_total_cents) / 100).toFixed(2);
        if (offer.customer_notice_state === 'PENDING' &&
            await menuService.claimFoodDeliveryRecoveryNotice(offer.approval_id, 'customer')) {
          try {
            const customerText = offer.offer_state === 'EXPIRED'
              ? '⚠️ *The replacement delivery quote has expired*\n\nOrder: *' + offer.order_id +
                '*\nNo additional payment was taken and no courier was booked. Your original food payment remains recorded. Support must arrange the next step; please do not pay again.'
              : '🚚 *A new delivery quote is available for your paid food order*\n\nOrder: *' + offer.order_id +
                '*\nCourier: *' + offer.provider_name + '*\nAdditional delivery payment: *R' + amount +
                '*\nETA: *' + offer.eta_minutes + ' minutes*\nQuote expires: *' + expiry +
                '*\n\nYour food payment is already recorded. This is a separate delivery-only payment; your food will not be charged again. Nothing will be charged or booked unless you approve.\n\nReply exactly:\n*APPROVE DELIVERY ' +
                offer.approval_id + '*\nor\n*DECLINE DELIVERY ' + offer.approval_id + '*';
            await whatsapp.sendMessage(offer.customer_phone, { text: customerText });
            await menuService.finishFoodDeliveryRecoveryNotice(offer.approval_id, 'customer', 'SENT');
          } catch (error) {
            await menuService.finishFoodDeliveryRecoveryNotice(offer.approval_id, 'customer', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
            console.error('[food-recovery-notice] customer send uncertain:', error?.message || 'unknown');
          }
        }
        if (offer.owner_notice_state === 'PENDING' &&
            await menuService.claimFoodDeliveryRecoveryNotice(offer.approval_id, 'owner')) {
          if (!offer.owner_phone) {
            await menuService.finishFoodDeliveryRecoveryNotice(offer.approval_id, 'owner', 'REJECTED', 'OWNER_CONTACT_MISSING');
          } else {
            try {
              const ownerText = offer.offer_state === 'EXPIRED'
                ? '⚠️ Replacement delivery quote expired for paid order *' + offer.order_id +
                  '*. The customer was not charged again and no courier was booked. Support must arrange the next step. Do not hand over the food.'
                : '⚠️ *Replacement delivery quote awaiting customer approval*\n\nOrder: *' + offer.order_id +
                  '*\nA fresh ' + offer.provider_name + ' quote is available. The customer has been asked to approve the separate delivery payment. Do not hand over the food until mrAI confirms payment and courier booking.';
              await whatsapp.sendMessage(offer.owner_phone, { text: ownerText });
              await menuService.finishFoodDeliveryRecoveryNotice(offer.approval_id, 'owner', 'SENT');
            } catch (error) {
              await menuService.finishFoodDeliveryRecoveryNotice(offer.approval_id, 'owner', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
              console.error('[food-recovery-notice] owner send uncertain:', error?.message || 'unknown');
            }
          }
        }
      }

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
      // A replacement delivery is booked only after the separate Paystack
      // charge is verified and the exact approved Picup quote remains live.
      // Its idempotency key is distinct from the original failed quote.
      await menuService.quarantineStaleFoodDeliveryRecoveryBookingClaims(Date.now());
      const verifiedRecoveryBookings = await menuService.listFoodDeliveryRecoveryBookings(20, now);
      for (const candidate of verifiedRecoveryBookings) {
        const claimed = await menuService.claimFoodDeliveryRecoveryBooking(candidate.approval_id, Date.now());
        if (!claimed.claimed) continue;
        const offer = claimed.offer;
        if (!expectedCourierProviderId || String(offer.provider_id) !== expectedCourierProviderId) {
          await menuService.markFoodDeliveryRecoveryBookingUncertain(
            offer.approval_id, 'RECOVERY_COURIER_PROVIDER_CONFIGURATION_MISMATCH'
          );
          continue;
        }
        const items = getFoodOrderItems(offer);
        if (!items.length || !offer.pickup_address || !offer.delivery_address) {
          await menuService.markFoodDeliveryRecoveryBookingUncertain(
            offer.approval_id, 'RECOVERY_BOOKING_ORDER_DATA_INVALID'
          );
          continue;
        }
        const booking = await courier.bookLiveDelivery({
          orderId: offer.order_id,
          idempotencyKey: String(offer.order_id) + ':recovery:' + String(offer.approval_id),
          providerId: offer.provider_id,
          providerQuoteId: offer.provider_quote_id,
          quoteExpiresAt: offer.quote_expires_at,
          pickupLocation: offer.pickup_address,
          dropoffLocation: offer.delivery_address,
          items
        });
        if (booking?.success) {
          const recorded = await menuService.recordFoodDeliveryRecoveryBooking({
            approvalId: offer.approval_id, bookingId: booking.bookingId,
            trackingUrl: booking.trackingUrl, etaMinutes: booking.etaMinutes,
            bookedAt: Date.now()
          });
          if (!recorded.updated) {
            await menuService.markFoodDeliveryRecoveryBookingUncertain(
              offer.approval_id, 'RECOVERY_BOOKING_PERSISTENCE_FAILED'
            );
            await env.DB.prepare(`INSERT INTO payment_reconciliation_events
              (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
              VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?)
              ON CONFLICT(provider, provider_event_id) DO NOTHING`)
              .bind('RECOVERY_BOOKING_' + offer.approval_id, offer.payment_reference,
                Number(offer.expected_courier_share_cents) + Number(offer.expected_platform_share_cents),
                Date.now(), 'Picup confirmed a replacement booking but mrAI could not atomically persist the order and recovery evidence.')
              .run();
          }
        } else if (booking?.errorCode === 'COURIER_BOOKING_REJECTED' ||
                   booking?.errorCode === 'COURIER_QUOTE_EXPIRED') {
          await menuService.markFoodDeliveryRecoveryBookingRejected(
            offer.approval_id, booking.errorCode
          );
          await env.DB.prepare(`INSERT INTO payment_reconciliation_events
            (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
            VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?)
            ON CONFLICT(provider, provider_event_id) DO NOTHING`)
            .bind('RECOVERY_BOOKING_' + offer.approval_id, offer.payment_reference,
              Number(offer.expected_courier_share_cents) + Number(offer.expected_platform_share_cents),
              Date.now(), 'Delivery-only payment was verified but Picup explicitly rejected the replacement booking. Manual delivery/payment reconciliation is required.')
            .run();
        } else {
          await menuService.markFoodDeliveryRecoveryBookingUncertain(
            offer.approval_id, booking?.errorCode || 'RECOVERY_BOOKING_OUTCOME_UNKNOWN'
          );
          await env.DB.prepare(`INSERT INTO payment_reconciliation_events
            (provider, provider_event_id, payment_reference, amount_cents, currency, status, received_at, resolution_note)
            VALUES ('PAYSTACK', ?, ?, ?, 'ZAR', 'NEEDS_RECONCILIATION', ?, ?)
            ON CONFLICT(provider, provider_event_id) DO NOTHING`)
            .bind('RECOVERY_BOOKING_' + offer.approval_id, offer.payment_reference,
              Number(offer.expected_courier_share_cents) + Number(offer.expected_platform_share_cents),
              Date.now(), 'Replacement booking outcome is uncertain. No duplicate booking will be attempted.')
            .run();
        }
      }

      for (const order of pendingCourierFailureNotices.results || []) {
        const quoteExpired = String(order.courier_booking_error || '') === 'COURIER_QUOTE_EXPIRED' ||
          isFoodCourierQuoteExpiredWhenReady(order, now);
        const owner = await env.DB.prepare('SELECT owner_phone FROM restaurant_menus WHERE restaurant_id=? LIMIT 1')
          .bind(order.restaurant_id).first();
        const recoveryBookingFailed = String(order.courier_booking_error || '').startsWith('RECOVERY_BOOKING_') ||
          String(order.courier_booking_error || '') === 'RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY';
        const recoveryQuoteFailed = String(order.courier_booking_error || '').startsWith('RECOVERY_QUOTE_');
        const customerMessage = recoveryBookingFailed
          ? `⚠️ *Your replacement delivery needs support*\n\nOrder: *${order.order_id}*\nYour separate delivery payment was verified, but mrAI could not confirm a successful Picup booking. No further payment will be taken and no second booking will be attempted automatically. Support must reconcile the delivery payment and arrange the next step. Please do not pay again.`
          : recoveryQuoteFailed
            ? `⚠️ *A replacement delivery quote could not be obtained*\n\nOrder: *${order.order_id}*\nNo additional delivery payment was taken and no courier was booked. Your original food payment remains recorded. Support must arrange the next step; please do not pay again.`
            : quoteExpired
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
              await whatsapp.sendMessage(owner.owner_phone, { text: recoveryBookingFailed
                ? `⚠️ Paid order *${order.order_id}*: the customer's separate replacement delivery payment was verified, but mrAI could not confirm a successful Picup booking. Do not hand over the food. No automatic retry or further charge will occur; support must reconcile the delivery payment and courier outcome.`
                : recoveryQuoteFailed
                  ? `⚠️ Paid order *${order.order_id}*: mrAI could not obtain a valid replacement Picup quote. No additional delivery payment was taken. Do not hand over the food; support must arrange the next step.`
                  : quoteExpired
                    ? `⚠️ Paid order *${order.order_id}* has no courier booking because its quote expired. Do not prepare or hand over the order until a new delivery arrangement is confirmed.`
                    : `⚠️ Paid order *${order.order_id}* has an uncertain courier booking outcome. Do not prepare or hand over the order until support reconciles the courier record.` });
              await menuService.finishCourierFailureNotice(order.order_id, 'owner', 'SENT');
            } catch (error) {
              await menuService.finishCourierFailureNotice(order.order_id, 'owner', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN');
              console.error('[food-order-courier-alert] restaurant outcome uncertain:', error?.message || 'unknown');
            }
          }
        }
      }

      for (const order of pendingCourierOrders.results || []) {
        const quoteExpired = isFoodCourierQuoteExpiredWhenReady(order, now);
        if (order.courier_booking_state === 'NOT_STARTED' && quoteExpired) {
          if (!await menuService.claimCourierBooking(order.order_id)) continue;
          await menuService.markCourierBookingRejected(order.order_id, 'COURIER_QUOTE_EXPIRED');
          order.courier_booking_state = 'REJECTED';
        }
        if (order.courier_booking_state !== 'NOT_STARTED' || !await menuService.claimCourierBooking(order.order_id)) continue;
        // Recheck immediately before dispatch: a quote can expire between the
        // scheduled query and this booking attempt. Payment timing alone does
        // not make an expired courier quote bookable.
        if (!isFoodCourierQuoteValidForBooking(order, Date.now())) {
          await menuService.markCourierBookingRejected(order.order_id, 'COURIER_QUOTE_EXPIRED');
          continue;
        }
        const booking = await courier.bookLiveDelivery({
          orderId: order.order_id, providerId: order.courier_provider,
          providerQuoteId: order.courier_quote_id, quoteExpiresAt: order.quote_expires_at,
          pickupLocation: order.pickup_address,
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
          // The provider has confirmed a booking but the order row did not
          // record it. Quarantine immediately rather than waiting for the
          // stale-claim sweep; never submit the same delivery again.
          await menuService.markCourierBookingUncertain(
            order.order_id, 'COURIER_BOOKING_PERSISTENCE_FAILED'
          );
          continue;
        }
        // Confirmation delivery is handled only by the durable notice outbox
        // on the next scheduled pass. Sending inline here would leave the outbox
        // PENDING and cause duplicate WhatsApp confirmations.
      }
    } });
    tasks.push(courier_retryTask);

    if (!isFoodDeliveryTick) {
    const sentinel_healthTask = await runScheduledTask({ db: env?.DB, runId, taskName: 'sentinel_health', scheduledAt, work: async () => {
      const sentinel = new SentinelSelfHealingMonitor(env?.DB, env?.SESSIONS_KV, env?.CATALOG_CACHE_KV);
          healthReport = await sentinel.runHealthCheckAndSelfHeal();
      
          console.log(`Sentinel Scheduled Job: Cleaned ${draftResult.cleanedCount} drafts. Report: ${healthReport.ownerAlertMessage}`);
    } });
    tasks.push(sentinel_healthTask);
    }

    console.log('[scheduled] run completed', JSON.stringify({
      runId,
      tasks: tasks.map((task, index) => ({ name: (isFoodDeliveryTick ? ['courier_retry'] : ['whatsapp_inbound_dedupe_cleanup','draft_cleanup','govposts_feed','seeker_role_rotation','adzuna_feed','lever_feed','employment_dispatch','courier_retry','sentinel_health'])[index], success: task.success })),
      failed: tasks.filter(task => !task.success).length
    }));
  }};
