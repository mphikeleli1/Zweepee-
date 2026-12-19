/**
 * Durable marketplace transaction and temporary deal-chat store.
 * TradeSafe owns all escrow balances and fund movements; this module stores
 * only provider references, marketplace state, courier evidence and encrypted chat.
 */
import { encryptCoreRecord, decryptCoreRecord } from '../core/persistence/encryptedRecord.js';

const fail = (code) => ({ ok: false, code });
const validActor = (value) => typeof value === 'string' && value.trim().length >= 5 && value.length <= 160;
const validMoney = (value) => Number.isSafeInteger(value) && value > 0 && value <= 1000000000000;
const clean = (value, max) => typeof value === 'string'
  ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const TERMINAL = new Set(['COMPLETED','REFUNDED','CANCELLED','EXPIRED']);
const OPEN_CHAT_STATES = new Set([
  'AWAITING_ACCEPTANCE','ESCROW_SETUP','AWAITING_PAYMENT','FUNDS_RECEIVED',
  'COURIER_BOOKING','DISPATCHED','DELIVERED','INSPECTION','ACCEPTED','DISPUTED',
  'REFUND_PENDING'
]);

export function resolveTradeSafeMarketplaceState({ transactionState, allocationStates = [], localStatus } = {}) {
  const normalizedState = clean(transactionState,60).toUpperCase();
  const states = Array.isArray(allocationStates)
    ? allocationStates.slice(0,30).map(value => clean(value?.state ?? value,40).toUpperCase()) : [];
  const allocationState = states.includes('DISPUTED') ? 'DISPUTED'
    : states.includes('DELIVERED') ? 'DELIVERED'
    : states.includes('IN_TRANSIT') ? 'IN_TRANSIT'
    : states.includes('ACCEPTED') ? 'ACCEPTED'
    : states.includes('INITIATED') ? 'INITIATED' : null;

  // TradeSafe can report FUNDS_RECEIVED while its allocation is still INITIATED.
  // On the first cleared-funds callback, payment must win so the courier can be
  // booked. On later callbacks, allocation progress may advance the local deal.
  if (['FUNDS_RELEASED','REFUNDED','CANCELLED','DISPUTED'].includes(normalizedState)) {
    return normalizedState;
  }
  if (allocationState === 'DISPUTED') return allocationState;
  if (localStatus === 'AWAITING_PAYMENT' && normalizedState === 'FUNDS_RECEIVED') {
    return normalizedState;
  }
  return allocationState || normalizedState;
}

export function containsMarketplaceContactDetails(value) {
  const text = String(value || '');
  if (/@[a-z0-9_.-]{2,}/i.test(text) ||
      /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i.test(text) ||
      /\bhttps?:\/\/|\bwww\./i.test(text) ||
      /(?:\+?27|0)\s?(?:\(?\d{2,3}\)?[\s.-]?)\d{3}[\s.-]?\d{4}\b/.test(text) ||
      /\b(?:whatsapp|telegram|instagram|facebook|facebook\.com|wa\.me)\b/i.test(text)) return true;
  return false;
}

async function onboardingTokenHash(token, secret) {
  return actorHash('onboarding:' + token,secret);
}

async function actorHash(actorId, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key,
    new TextEncoder().encode('mrAI:marketplace-actor:v1:' + actorId));
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function seal(record, secret, context) {
  return await encryptCoreRecord(record, secret, context) || null;
}
async function unseal(value, secret, context) {
  return decryptCoreRecord(value, secret, context);
}
function safeTradeSafeUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' &&
      ['pay-sandbox.tradesafe.dev','pay.tradesafe.co.za','checkout.tradesafe.co.za'].includes(url.hostname) &&
      !url.username && !url.password ? url.toString() : null;
  } catch { return null; }
}

export function createMarketplaceTransactionStore(db, {
  encryptionSecret, now = () => Date.now(), chatRetentionMs = 30 * 86400000
} = {}) {
  if (!db?.prepare || typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('Marketplace transactions require D1 and EXECUTION_DATA_ENCRYPTION_KEY');
  }
  if (typeof now !== 'function' || !Number.isSafeInteger(chatRetentionMs) ||
      chatRetentionMs < 86400000 || chatRetentionMs > 365 * 86400000) {
    throw new TypeError('Marketplace transaction clock or chat retention is invalid');
  }

  async function appendEvent({ transactionId, eventType, source, sourceEventId = null, actorHashValue = null, details = {} }) {
    const eventId = 'MPEV-' + crypto.randomUUID();
    const eventJson = await seal(details, encryptionSecret, 'marketplace:event:' + eventId);
    if (!eventJson) return fail('MARKETPLACE_EVENT_ENCRYPTION_FAILED');
    try {
      const saved = await db.prepare(`INSERT OR IGNORE INTO marketplace_transaction_events
        (event_id,transaction_id,event_type,source,source_event_id,actor_hash,event_json,created_at)
        VALUES (?,?,?,?,?,?,?,?)`)
        .bind(eventId,transactionId,eventType,source,sourceEventId,actorHashValue,eventJson,now()).run();
      return { ok: true, eventId, replay:(saved.meta?.changes || 0) === 0 };
    } catch { return fail('MARKETPLACE_EVENT_SAVE_FAILED'); }
  }

  return Object.freeze({
    async createTradeSafeOnboardingSession({ actorId, role, ttlMs = 15 * 60 * 1000 } = {}) {
      if (!validActor(actorId) || !['BUYER','SELLER'].includes(role) ||
          !Number.isSafeInteger(ttlMs) || ttlMs < 5 * 60 * 1000 || ttlMs > 60 * 60 * 1000) {
        return fail('MARKETPLACE_TRADESAFE_ONBOARDING_INPUT_INVALID');
      }
      const bytes = crypto.getRandomValues(new Uint8Array(32));
      const token = [...bytes].map(value=>value.toString(16).padStart(2,'0')).join('');
      const tokenHash = await onboardingTokenHash(token,encryptionSecret);
      const actor = await actorHash(actorId,encryptionSecret);
      const createdAt = now();
      try {
        await db.prepare(`INSERT INTO marketplace_tradesafe_onboarding_sessions
          (token_hash,actor_hash,party_role,status,expires_at,created_at,updated_at)
          VALUES (?,?,?,'ACTIVE',?,?,?)`)
          .bind(tokenHash,actor,role,createdAt+ttlMs,createdAt,createdAt).run();
        return { ok:true, token, expiresAt:createdAt+ttlMs, role };
      } catch { return fail('MARKETPLACE_TRADESAFE_ONBOARDING_CREATE_FAILED'); }
    },

    async getTradeSafeOnboardingSession({ token } = {}) {
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return fail('MARKETPLACE_TRADESAFE_ONBOARDING_TOKEN_INVALID');
      const tokenHash = await onboardingTokenHash(token,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT o.party_role,o.status,o.expires_at,
          COALESCE(s.seller_type,'INDIVIDUAL') AS seller_type
          FROM marketplace_tradesafe_onboarding_sessions o
          LEFT JOIN marketplace_seller_profiles s ON s.seller_hash=o.actor_hash
          WHERE o.token_hash=? LIMIT 1`).bind(tokenHash).first();
        if (!row || row.status !== 'ACTIVE' || row.expires_at <= now()) {
          return fail('MARKETPLACE_TRADESAFE_ONBOARDING_EXPIRED');
        }
        return { ok:true,role:row.party_role,sellerType:row.seller_type,expiresAt:row.expires_at };
      } catch { return fail('MARKETPLACE_TRADESAFE_ONBOARDING_LOOKUP_FAILED'); }
    },

    async claimTradeSafeOnboardingSession({ token } = {}) {
      if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return fail('MARKETPLACE_TRADESAFE_ONBOARDING_TOKEN_INVALID');
      const tokenHash = await onboardingTokenHash(token,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT actor_hash,party_role,status,expires_at FROM marketplace_tradesafe_onboarding_sessions
          WHERE token_hash=? LIMIT 1`).bind(tokenHash).first();
        if (!row || row.status !== 'ACTIVE') return fail('MARKETPLACE_TRADESAFE_ONBOARDING_ALREADY_USED');
        if (row.expires_at <= now()) {
          await db.prepare(`UPDATE marketplace_tradesafe_onboarding_sessions SET status='EXPIRED',updated_at=?
            WHERE token_hash=? AND status='ACTIVE'`).bind(now(),tokenHash).run();
          return fail('MARKETPLACE_TRADESAFE_ONBOARDING_EXPIRED');
        }
        const claimed = await db.prepare(`UPDATE marketplace_tradesafe_onboarding_sessions
          SET status='PROCESSING',updated_at=? WHERE token_hash=? AND status='ACTIVE' AND expires_at>?`)
          .bind(now(),tokenHash,now()).run();
        if (!claimed.meta?.changes) return fail('MARKETPLACE_TRADESAFE_ONBOARDING_ALREADY_USED');
        return { ok:true,actorHash:row.actor_hash,role:row.party_role,tokenHash };
      } catch { return fail('MARKETPLACE_TRADESAFE_ONBOARDING_CLAIM_FAILED'); }
    },

    async completeTradeSafeOnboardingSession({ tokenHash, role, actorHashValue, providerTokenId } = {}) {
      if (typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(tokenHash) ||
          typeof actorHashValue !== 'string' || !['BUYER','SELLER'].includes(role) ||
          typeof providerTokenId !== 'string' || !/^[A-Za-z0-9_-]{12,100}$/.test(providerTokenId)) {
        return fail('MARKETPLACE_TRADESAFE_ONBOARDING_COMPLETION_INVALID');
      }
      try {
        const results = await db.batch([
          db.prepare(`UPDATE marketplace_tradesafe_onboarding_sessions SET status='COMPLETED',
            provider_token_id=?,completed_at=?,updated_at=? WHERE token_hash=? AND actor_hash=?
            AND party_role=? AND status='PROCESSING'`)
            .bind(providerTokenId,now(),now(),tokenHash,actorHashValue,role),
          db.prepare(`INSERT INTO marketplace_tradesafe_party_tokens
            (actor_hash,party_role,tradesafe_token_id,status,created_at,updated_at)
            SELECT ?,?,?,'ACTIVE',?,? WHERE EXISTS (
              SELECT 1 FROM marketplace_tradesafe_onboarding_sessions
              WHERE token_hash=? AND actor_hash=? AND party_role=? AND status='COMPLETED'
                AND provider_token_id=?
            )
            ON CONFLICT(actor_hash,party_role) DO UPDATE SET
              tradesafe_token_id=excluded.tradesafe_token_id,status='ACTIVE',updated_at=excluded.updated_at`)
            .bind(actorHashValue,role,providerTokenId,now(),now(),tokenHash,actorHashValue,role,providerTokenId)
        ]);
        if (Number(results?.[0]?.meta?.changes || 0) !== 1 ||
            Number(results?.[1]?.meta?.changes || 0) !== 1) return fail('MARKETPLACE_TRADESAFE_ONBOARDING_COMPLETION_CONFLICT');
        return { ok:true,role,completed:true };
      } catch { return fail('MARKETPLACE_TRADESAFE_ONBOARDING_COMPLETION_FAILED'); }
    },

    async failTradeSafeOnboardingSession({ tokenHash } = {}) {
      if (typeof tokenHash !== 'string' || !/^[a-f0-9]{64}$/.test(tokenHash)) return fail('MARKETPLACE_TRADESAFE_ONBOARDING_TOKEN_INVALID');
      try {
        await db.prepare(`UPDATE marketplace_tradesafe_onboarding_sessions SET status='FAILED',updated_at=?
          WHERE token_hash=? AND status='PROCESSING'`).bind(now(),tokenHash).run();
        return { ok:true };
      } catch { return fail('MARKETPLACE_TRADESAFE_ONBOARDING_FAILURE_SAVE_FAILED'); }
    },

    async saveTradeSafePartyToken({ actorId, role, tokenId } = {}) {
      if (!validActor(actorId) || !['BUYER','SELLER'].includes(role) ||
          typeof tokenId !== 'string' || !/^[A-Za-z0-9_-]{12,100}$/.test(tokenId)) {
        return fail('MARKETPLACE_TRADESAFE_PARTY_TOKEN_INVALID');
      }
      const actor = await actorHash(actorId,encryptionSecret);
      try {
        await db.prepare(`INSERT INTO marketplace_tradesafe_party_tokens
          (actor_hash,party_role,tradesafe_token_id,status,created_at,updated_at)
          VALUES (?,?,?,'ACTIVE',?,?)
          ON CONFLICT(actor_hash,party_role) DO UPDATE SET
            tradesafe_token_id=excluded.tradesafe_token_id,status='ACTIVE',updated_at=excluded.updated_at`)
          .bind(actor,role,tokenId,now(),now()).run();
        return { ok:true, role, saved:true };
      } catch { return fail('MARKETPLACE_TRADESAFE_PARTY_TOKEN_SAVE_FAILED'); }
    },

    async getTradeSafePartyToken({ actorId, role } = {}) {
      if (!validActor(actorId) || !['BUYER','SELLER'].includes(role)) {
        return fail('MARKETPLACE_TRADESAFE_PARTY_TOKEN_LOOKUP_INVALID');
      }
      const actor = await actorHash(actorId,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT tradesafe_token_id FROM marketplace_tradesafe_party_tokens
          WHERE actor_hash=? AND party_role=? AND status='ACTIVE' LIMIT 1`).bind(actor,role).first();
        return row?.tradesafe_token_id
          ? { ok:true, tokenId:row.tradesafe_token_id }
          : fail('MARKETPLACE_TRADESAFE_PARTY_TOKEN_NOT_REGISTERED');
      } catch { return fail('MARKETPLACE_TRADESAFE_PARTY_TOKEN_LOOKUP_FAILED'); }
    },

    async saveCourierQuote({ providerId, providerName, providerQuoteRef, basePriceCents, serviceLevel,
      etaMinutes = null, expiresAt, quoteDetails = {}, insuredValueCents = null } = {}) {
      const provider = clean(providerId,100), name = clean(providerName,120), ref = clean(providerQuoteRef,180);
      const service = clean(serviceLevel || 'STANDARD',60);
      if (!provider || !name || !ref || !validMoney(basePriceCents) ||
          !Number.isSafeInteger(expiresAt) || expiresAt <= now() ||
          (etaMinutes !== null && (!Number.isInteger(etaMinutes) || etaMinutes < 1)) ||
          quoteDetails?.insuranceIncluded !== true || !validMoney(insuredValueCents) ||
          !Number.isSafeInteger(quoteDetails?.insuranceCoverageCents) || quoteDetails.insuranceCoverageCents < insuredValueCents) {
        return fail('MARKETPLACE_COURIER_QUOTE_INVALID');
      }
      let courierMarkupRateBps;
      try {
        const pricingRow = await db.prepare('SELECT value FROM pricing_config WHERE key=? LIMIT 1')
          .bind('MARKETPLACE_COURIER_MARKUP_BPS').first();
        courierMarkupRateBps = Number(pricingRow?.value);
      } catch { return fail('MARKETPLACE_COURIER_PRICING_UNAVAILABLE'); }
      if (!Number.isInteger(courierMarkupRateBps) || courierMarkupRateBps < 0 || courierMarkupRateBps > 10000) {
        return fail('MARKETPLACE_COURIER_PRICING_NOT_CONFIGURED');
      }
      const markupCents = Math.round(basePriceCents * courierMarkupRateBps / 10000);
      const customerPriceCents = basePriceCents + markupCents;
      const quoteId = 'MPQ-' + crypto.randomUUID();
      const quoteJson = await seal({ ...quoteDetails, pricingRateBps:courierMarkupRateBps }, encryptionSecret, 'marketplace:quote:' + quoteId);
      if (!quoteJson) return fail('MARKETPLACE_QUOTE_ENCRYPTION_FAILED');
      try {
        await db.prepare(`INSERT INTO marketplace_courier_quotes
          (quote_id,provider_id,provider_name,provider_quote_ref,base_price_cents,markup_cents,
           customer_price_cents,currency,service_level,eta_minutes,expires_at,quote_json,created_at)
          VALUES (?,?,?,?,?,?,?,'ZAR',?,?,?,?,?)`)
          .bind(quoteId,provider,name,ref,basePriceCents,markupCents,customerPriceCents,
            service,etaMinutes,expiresAt,quoteJson,now()).run();
        return { ok: true, quote: { quoteId, providerId:provider, providerName:name,
          basePriceCents, markupCents, customerPriceCents, currency:'ZAR', serviceLevel:service,
          etaMinutes, expiresAt } };
      } catch { return fail('MARKETPLACE_COURIER_QUOTE_SAVE_FAILED'); }
    },

    async getDealByInboundEvent({ buyerActorId, inboundEventId } = {}) {
      if (!validActor(buyerActorId) || typeof inboundEventId !== 'string' ||
          !inboundEventId.trim() || inboundEventId.length > 200) {
        return fail('MARKETPLACE_DEAL_IDEMPOTENCY_KEY_INVALID');
      }
      const buyerHash = await actorHash(buyerActorId,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT transaction_id,status,tradesafe_payment_url,chat_expires_at,sale_price_cents,courier_total_cents
          FROM marketplace_transactions WHERE buyer_hash=? AND inbound_event_id=? LIMIT 1`)
          .bind(buyerHash,inboundEventId).first();
        if (!row) return fail('MARKETPLACE_DEAL_NOT_FOUND');
        const chat = await db.prepare('SELECT chat_id FROM marketplace_transaction_chats WHERE transaction_id=?')
          .bind(row.transaction_id).first();
        return {ok:true,transactionId:row.transaction_id,chatId:chat?.chat_id || null,
          status:row.status,paymentUrl:row.tradesafe_payment_url,chatExpiresAt:row.chat_expires_at,
          salePriceCents:row.sale_price_cents,courierTotalCents:row.courier_total_cents,replay:true};
      } catch { return fail('MARKETPLACE_DEAL_IDEMPOTENCY_LOOKUP_FAILED'); }
    },

    async getListingFulfilmentForBuyer({ listingId, buyerActorId } = {}) {
      if (!validActor(buyerActorId) || typeof listingId !== 'string') {
        return fail('MARKETPLACE_LISTING_LOOKUP_INVALID');
      }
      const buyerHash = await actorHash(buyerActorId,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT listing_id,seller_hash,title,category,condition_label,
          price_cents,suburb,description,seller_type,city,province,media_json,record_json
          FROM marketplace_listings WHERE listing_id=? AND status='ACTIVE' AND expires_at>? LIMIT 1`)
          .bind(listingId,now()).first();
        if (!row) return fail('MARKETPLACE_LISTING_NOT_AVAILABLE');
        if (row.seller_hash === buyerHash) return fail('MARKETPLACE_CANNOT_BUY_OWN_LISTING');
        const seller = await unseal(row.record_json,encryptionSecret,'marketplace:list:'+listingId);
        if (!validActor(seller?.actorId) || typeof seller.pickupAddress !== 'string' ||
            seller.pickupAddress.trim().length < 8) return fail('MARKETPLACE_SELLER_PICKUP_ADDRESS_UNAVAILABLE');
        return {ok:true,listing:{listingId:row.listing_id,title:row.title,category:row.category,
          condition:row.condition_label,priceCents:row.price_cents,suburb:row.suburb,
          city:row.city || '',province:row.province || '',description:row.description,
          sellerType:row.seller_type || 'INDIVIDUAL',media:(()=>{try{return JSON.parse(row.media_json||'[]')}catch{return[]}})()},
          sellerActorId:seller.actorId,pickupAddress:seller.pickupAddress}};
      } catch { return fail('MARKETPLACE_LISTING_LOOKUP_FAILED'); }
    },

    async getTradeSafeDealPreparation({ listingId, buyerActorId, salePriceCents, quoteId } = {}) {
      if (!validActor(buyerActorId) || typeof listingId !== 'string' ||
          !validMoney(salePriceCents) || typeof quoteId !== 'string') {
        return fail('MARKETPLACE_DEAL_PREPARATION_INPUT_INVALID');
      }
      const buyerHash = await actorHash(buyerActorId,encryptionSecret);
      try {
        const listing = await db.prepare(`SELECT listing_id,seller_hash,title,price_cents,record_json
          FROM marketplace_listings WHERE listing_id=? AND status='ACTIVE' AND expires_at>? LIMIT 1`)
          .bind(listingId,now()).first();
        if (!listing) return fail('MARKETPLACE_LISTING_NOT_AVAILABLE');
        if (listing.seller_hash === buyerHash) return fail('MARKETPLACE_CANNOT_BUY_OWN_LISTING');
        if (listing.price_cents !== salePriceCents) return fail('MARKETPLACE_PRICE_CHANGED');
        const quote = await db.prepare('SELECT * FROM marketplace_courier_quotes WHERE quote_id=? AND expires_at>? LIMIT 1')
          .bind(quoteId,now()).first();
        if (!quote) return fail('MARKETPLACE_COURIER_QUOTE_EXPIRED');
        const quoteDetails = await unseal(quote.quote_json,encryptionSecret,'marketplace:quote:'+quoteId);
        if (!quoteDetails || quoteDetails.insuranceIncluded !== true ||
            !Number.isSafeInteger(quoteDetails.insuranceCoverageCents) ||
            quoteDetails.insuranceCoverageCents < salePriceCents) {
          return fail('MARKETPLACE_COURIER_INSURANCE_INSUFFICIENT');
        }
        const buyerParty = await db.prepare(`SELECT tradesafe_token_id FROM marketplace_tradesafe_party_tokens
          WHERE actor_hash=? AND party_role='BUYER' AND status='ACTIVE' LIMIT 1`).bind(buyerHash).first();
        const sellerParty = await db.prepare(`SELECT tradesafe_token_id FROM marketplace_tradesafe_party_tokens
          WHERE actor_hash=? AND party_role='SELLER' AND status='ACTIVE' LIMIT 1`).bind(listing.seller_hash).first();
        if (!buyerParty?.tradesafe_token_id || !sellerParty?.tradesafe_token_id) {
          return fail('MARKETPLACE_TRADESAFE_PARTY_TOKEN_NOT_REGISTERED');
        }
        const sellerRecord = await unseal(listing.record_json,encryptionSecret,'marketplace:list:'+listingId);
        if (!validActor(sellerRecord?.actorId)) return fail('MARKETPLACE_SELLER_IDENTITY_UNAVAILABLE');
        const quotedMarkupRateBps = quoteDetails.pricingRateBps;
        if (!Number.isInteger(quotedMarkupRateBps) || quotedMarkupRateBps < 0 || quotedMarkupRateBps > 10000) {
          return fail('MARKETPLACE_COURIER_PRICE_INVALID');
        }
        const expectedMarkup = Math.round(quote.base_price_cents * quotedMarkupRateBps / 10000);
        if (quote.markup_cents !== expectedMarkup ||
            quote.customer_price_cents !== quote.base_price_cents + expectedMarkup) {
          return fail('MARKETPLACE_COURIER_PRICE_INVALID');
        }
        return { ok:true,listing:{listingId:listing.listing_id,title:listing.title,
          sellerActorId:sellerRecord.actorId,pickupAddress:sellerRecord.pickupAddress || null,salePriceCents:listing.price_cents},
          buyerTokenId:buyerParty.tradesafe_token_id,sellerTokenId:sellerParty.tradesafe_token_id,
          quote:{quoteId,providerId:quote.provider_id,providerName:quote.provider_name,
            providerQuoteRef:quote.provider_quote_ref,basePriceCents:quote.base_price_cents,
            markupCents:quote.markup_cents,customerPriceCents:quote.customer_price_cents,
            expiresAt:quote.expires_at,insuranceCoverageCents:quoteDetails.insuranceCoverageCents} };
      } catch { return fail('MARKETPLACE_DEAL_PREPARATION_FAILED'); }
    },

    async reserveListingForDeal({ listingId, buyerActorId, transactionId, ttlMs = 24 * 60 * 60 * 1000 } = {}) {
      if (!validActor(buyerActorId) || typeof listingId !== 'string' ||
          typeof transactionId !== 'string' || !/^MPT-[A-Za-z0-9-]{12,80}$/.test(transactionId) ||
          !Number.isSafeInteger(ttlMs) || ttlMs < 5 * 60 * 1000 || ttlMs > 7 * 86400000) {
        return fail('MARKETPLACE_LISTING_RESERVATION_INPUT_INVALID');
      }
      const buyerHash = await actorHash(buyerActorId,encryptionSecret);
      const timestamp = now();
      try {
        const listing = await db.prepare(`SELECT seller_hash FROM marketplace_listings
          WHERE listing_id=? AND status='ACTIVE' AND expires_at>? LIMIT 1`)
          .bind(listingId,timestamp).first();
        if (!listing) return fail('MARKETPLACE_LISTING_NOT_AVAILABLE');
        if (listing.seller_hash === buyerHash) return fail('MARKETPLACE_CANNOT_BUY_OWN_LISTING');
        const inserted = await db.prepare(`INSERT OR IGNORE INTO marketplace_listing_reservations
          (listing_id,transaction_id,buyer_hash,expires_at,created_at,updated_at)
          VALUES (?,?,?,?,?,?)`)
          .bind(listingId,transactionId,buyerHash,timestamp+ttlMs,timestamp,timestamp).run();
        if (!inserted.meta?.changes) {
          const existing = await db.prepare('SELECT transaction_id,buyer_hash,expires_at,tradesafe_transaction_id FROM marketplace_listing_reservations WHERE listing_id=?')
            .bind(listingId).first();
          if (existing?.transaction_id === transactionId && existing?.buyer_hash === buyerHash) {
            return { ok:true,transactionId,expiresAt:existing.expires_at,providerTransactionId:existing.tradesafe_transaction_id || null,replay:true };
          }
          if (existing?.expires_at <= timestamp) return fail('MARKETPLACE_LISTING_RESERVATION_REQUIRES_RECONCILIATION');
          return fail('MARKETPLACE_LISTING_RESERVED');
        }
        return { ok:true,transactionId,expiresAt:timestamp+ttlMs };
      } catch { return fail('MARKETPLACE_LISTING_RESERVATION_FAILED'); }
    },

    async recordTradeSafeReservation({ listingId, transactionId, providerTransactionId } = {}) {
      if (typeof listingId !== 'string' || typeof transactionId !== 'string' ||
          typeof providerTransactionId !== 'string' || !providerTransactionId.trim() ||
          providerTransactionId.length > 128) return fail('MARKETPLACE_TRADESAFE_RESERVATION_REFERENCE_INVALID');
      try {
        const result = await db.prepare(`UPDATE marketplace_listing_reservations
          SET tradesafe_transaction_id=?,updated_at=? WHERE listing_id=? AND transaction_id=?
          AND (tradesafe_transaction_id IS NULL OR tradesafe_transaction_id=?)`)
          .bind(providerTransactionId,now(),listingId,transactionId,providerTransactionId).run();
        return result.meta?.changes ? {ok:true} : fail('MARKETPLACE_TRADESAFE_RESERVATION_REFERENCE_CONFLICT');
      } catch { return fail('MARKETPLACE_TRADESAFE_RESERVATION_REFERENCE_SAVE_FAILED'); }
    },

    async releaseListingReservation({ listingId, transactionId } = {}) {
      if (typeof listingId !== 'string' || typeof transactionId !== 'string') {
        return fail('MARKETPLACE_LISTING_RESERVATION_INPUT_INVALID');
      }
      try {
        const result = await db.prepare('DELETE FROM marketplace_listing_reservations WHERE listing_id=? AND transaction_id=?')
          .bind(listingId,transactionId).run();
        return { ok:true,released:(result.meta?.changes || 0) > 0 };
      } catch { return fail('MARKETPLACE_LISTING_RESERVATION_RELEASE_FAILED'); }
    },

    async createDeal({ listingId, buyerActorId, salePriceCents, quoteId, inspectionDays = 3,
      tradesafeTransactionId, tradesafeAllocationId, tradesafeReference = null, paymentUrl,
      fulfilmentDetails = {}, inboundEventId = null, transactionId:requestedTransactionId = null } = {}) {
      if (!validActor(buyerActorId) || typeof listingId !== 'string' || !validMoney(salePriceCents) ||
          typeof quoteId !== 'string' || !Number.isInteger(inspectionDays) ||
          inspectionDays < 1 || inspectionDays > 30 ||
          typeof tradesafeTransactionId !== 'string' || !tradesafeTransactionId.trim() ||
          typeof tradesafeAllocationId !== 'string' || !tradesafeAllocationId.trim() ||
          !safeTradeSafeUrl(paymentUrl) || !fulfilmentDetails?.pickupLocation ||
          !fulfilmentDetails?.dropoffLocation || !Array.isArray(fulfilmentDetails?.items) || !fulfilmentDetails.items.length) return fail('MARKETPLACE_DEAL_INPUT_INVALID');
      const buyerHash = await actorHash(buyerActorId,encryptionSecret);
      if (inboundEventId !== null && (typeof inboundEventId !== 'string' || !inboundEventId.trim() || inboundEventId.length > 200)) {
        return fail('MARKETPLACE_DEAL_IDEMPOTENCY_KEY_INVALID');
      }
      if (inboundEventId) {
        const prior = await db.prepare(`SELECT transaction_id,status,tradesafe_payment_url,chat_expires_at
          FROM marketplace_transactions WHERE buyer_hash=? AND inbound_event_id=? LIMIT 1`)
          .bind(buyerHash,inboundEventId).first();
        if (prior) {
          const chat = await db.prepare('SELECT chat_id FROM marketplace_transaction_chats WHERE transaction_id=?')
            .bind(prior.transaction_id).first();
          return { ok:true, transactionId:prior.transaction_id, chatId:chat?.chat_id || null,
            status:prior.status, paymentUrl:prior.tradesafe_payment_url, chatExpiresAt:prior.chat_expires_at, replay:true };
        }
      }
      const transactionId = requestedTransactionId || ('MPT-' + crypto.randomUUID());
      if (typeof transactionId !== 'string' || !/^MPT-[A-Za-z0-9-]{12,80}$/.test(transactionId)) {
        return fail('MARKETPLACE_TRANSACTION_ID_INVALID');
      }
      const createdAt = now();
      const chatExpiresAt = createdAt + 30 * 86400000;
      try {
        const listing = await db.prepare(`SELECT listing_id,seller_hash,status,title,price_cents,record_json
          FROM marketplace_listings WHERE listing_id=? AND status='ACTIVE' AND expires_at>?`)
          .bind(listingId,createdAt).first();
        if (!listing) return fail('MARKETPLACE_LISTING_NOT_AVAILABLE');
        if (listing.seller_hash === buyerHash) return fail('MARKETPLACE_CANNOT_BUY_OWN_LISTING');
        if (listing.price_cents !== salePriceCents) return fail('MARKETPLACE_PRICE_CHANGED');
        const quote = await db.prepare(`SELECT * FROM marketplace_courier_quotes
          WHERE quote_id=? AND expires_at>?`).bind(quoteId,createdAt).first();
        if (!quote) return fail('MARKETPLACE_COURIER_QUOTE_EXPIRED');
        const quoteDetails = await unseal(quote.quote_json,encryptionSecret,'marketplace:quote:'+quoteId);
        if (!quoteDetails || quoteDetails.insuranceIncluded !== true ||
            !Number.isSafeInteger(quoteDetails.insuranceCoverageCents) ||
            quoteDetails.insuranceCoverageCents < salePriceCents) {
          return fail('MARKETPLACE_COURIER_INSURANCE_INSUFFICIENT');
        }
        const buyerParty = await db.prepare(`SELECT tradesafe_token_id FROM marketplace_tradesafe_party_tokens
          WHERE actor_hash=? AND party_role='BUYER' AND status='ACTIVE' LIMIT 1`).bind(buyerHash).first();
        const sellerParty = await db.prepare(`SELECT tradesafe_token_id FROM marketplace_tradesafe_party_tokens
          WHERE actor_hash=? AND party_role='SELLER' AND status='ACTIVE' LIMIT 1`).bind(listing.seller_hash).first();
        if (!buyerParty?.tradesafe_token_id || !sellerParty?.tradesafe_token_id) {
          return fail('MARKETPLACE_TRADESAFE_PARTY_TOKEN_NOT_REGISTERED');
        }
        const quotedMarkupRateBps = quoteDetails.pricingRateBps;
        if (!Number.isInteger(quotedMarkupRateBps) || quotedMarkupRateBps < 0 || quotedMarkupRateBps > 10000) {
          return fail('MARKETPLACE_COURIER_PRICE_INVALID');
        }
        const expectedMarkup = Math.round(quote.base_price_cents * quotedMarkupRateBps / 10000);
        if (quote.markup_cents !== expectedMarkup ||
            quote.customer_price_cents !== quote.base_price_cents + expectedMarkup) {
          return fail('MARKETPLACE_COURIER_PRICE_INVALID');
        }
        const sellerRecord = await unseal(listing.record_json,encryptionSecret,'marketplace:list:'+listingId);
        if (!validActor(sellerRecord?.actorId)) return fail('MARKETPLACE_SELLER_IDENTITY_UNAVAILABLE');
        if (typeof sellerRecord.pickupAddress !== 'string' || sellerRecord.pickupAddress.trim().length < 8 ||
            fulfilmentDetails.pickupLocation !== sellerRecord.pickupAddress) {
          return fail('MARKETPLACE_SELLER_PICKUP_ADDRESS_UNAVAILABLE');
        }
        const reservation = await this.reserveListingForDeal({
          listingId,buyerActorId,transactionId,ttlMs:7*86400000
        });
        if (!reservation.ok) return reservation;
        const record = await seal({
          buyerActorId, sellerActorId:sellerRecord.actorId, listingTitle:listing.title,
          paymentUrl, tradesafeReference, tradesafeAllocationId,
          fulfilmentDetails, courierProviderId:quote.provider_id,
          courierProviderName:quote.provider_name, courierProviderQuoteRef:quote.provider_quote_ref
        },encryptionSecret,'marketplace:transaction:'+transactionId);
        if (!record) {
          // TradeSafe already has a transaction at this point. Keep the listing
          // reserved until reconciliation proves cancellation/refund.
          return fail('MARKETPLACE_TRANSACTION_ENCRYPTION_FAILED');
        }
        const chatId = 'MPC-' + crypto.randomUUID();
        const eventId = 'MPEV-' + crypto.randomUUID();
        const eventJson = await seal({ listingId, salePriceCents, courierTotalCents:quote.customer_price_cents },
          encryptionSecret,'marketplace:event:'+eventId);
        const chatPurgeAt = chatExpiresAt + chatRetentionMs;
        const statements = [
          db.prepare(`INSERT INTO marketplace_transactions
            (transaction_id,listing_id,buyer_hash,seller_hash,status,tradesafe_transaction_id,tradesafe_reference,inbound_event_id,
             tradesafe_payment_url,courier_quote_id,sale_price_cents,courier_base_cents,courier_markup_cents,
             courier_total_cents,inspection_days,chat_expires_at,record_json,created_at,updated_at)
            VALUES (?,?,?,?,'AWAITING_PAYMENT',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
            .bind(transactionId,listingId,buyerHash,listing.seller_hash,tradesafeTransactionId,
              tradesafeReference,inboundEventId,paymentUrl,quoteId,salePriceCents,quote.base_price_cents,
              quote.markup_cents,quote.customer_price_cents,inspectionDays,chatExpiresAt,record,createdAt,createdAt),
          db.prepare(`INSERT INTO marketplace_transaction_chats
            (chat_id,transaction_id,status,expires_at,created_at,updated_at)
            VALUES (?,?,'OPEN',?,?,?)`).bind(chatId,transactionId,chatExpiresAt,createdAt,createdAt),
          db.prepare(`INSERT INTO marketplace_transaction_events
            (event_id,transaction_id,event_type,source,event_json,created_at)
            VALUES (?,?,?,'MRAI',?,?)`).bind(eventId,transactionId,'DEAL_CREATED',eventJson,createdAt)
        ];
        await db.batch(statements);
        return { ok:true, transactionId, chatId, status:'AWAITING_PAYMENT',
          salePriceCents, courierBaseCents:quote.base_price_cents,
          courierMarkupCents:quote.markup_cents, courierTotalCents:quote.customer_price_cents,
          inspectionDays, paymentUrl, chatExpiresAt, chatPurgeAt };
      } catch {
        // The provider escrow exists. Never free the listing on local persistence
        // uncertainty; a support reconciliation or TradeSafe terminal callback
        // must release the reservation.
        return fail('MARKETPLACE_DEAL_SAVE_FAILED');
      }
    },

    async getCourierQuote({ quoteId } = {}) {
      if (typeof quoteId !== 'string') return fail('MARKETPLACE_COURIER_QUOTE_ID_REQUIRED');
      try {
        const row = await db.prepare('SELECT * FROM marketplace_courier_quotes WHERE quote_id=? LIMIT 1')
          .bind(quoteId).first();
        if (!row) return fail('MARKETPLACE_COURIER_QUOTE_NOT_FOUND');
        const details = await unseal(row.quote_json,encryptionSecret,'marketplace:quote:'+quoteId);
        if (!details) return fail('MARKETPLACE_COURIER_QUOTE_DECRYPTION_FAILED');
        return { ok:true, quote:{ quoteId:row.quote_id, providerId:row.provider_id,
          providerName:row.provider_name, providerQuoteRef:row.provider_quote_ref,
          basePriceCents:row.base_price_cents, markupCents:row.markup_cents,
          customerPriceCents:row.customer_price_cents, expiresAt:row.expires_at,
          details, expired:row.expires_at<=now() } };
      } catch { return fail('MARKETPLACE_COURIER_QUOTE_READ_FAILED'); }
    },

    async getTransactionForActor({ transactionId, actorId } = {}) {
      if (typeof transactionId !== 'string' || !validActor(actorId)) return fail('MARKETPLACE_TRANSACTION_LOOKUP_INVALID');
      const actor = await actorHash(actorId,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT * FROM marketplace_transactions
          WHERE transaction_id=? AND (buyer_hash=? OR seller_hash=?) LIMIT 1`)
          .bind(transactionId,actor,actor).first();
        if (!row) return fail('MARKETPLACE_TRANSACTION_NOT_FOUND');
        const record = await unseal(row.record_json,encryptionSecret,'marketplace:transaction:'+transactionId);
        if (!record) return fail('MARKETPLACE_TRANSACTION_DECRYPTION_FAILED');
        return { ok:true, transaction:{ transactionId:row.transaction_id, listingId:row.listing_id,
          partyRole:row.buyer_hash===actor ? 'BUYER' : 'SELLER', status:row.status, salePriceCents:row.sale_price_cents,
          courierBaseCents:row.courier_base_cents, courierMarkupCents:row.courier_markup_cents,
          courierTotalCents:row.courier_total_cents, courierQuoteId:row.courier_quote_id,
          inspectionDays:row.inspection_days, tradesafeTransactionId:row.tradesafe_transaction_id, record } };
      } catch { return fail('MARKETPLACE_TRANSACTION_READ_FAILED'); }
    },

    async getTransactionForSystem({ transactionId } = {}) {
      if (typeof transactionId !== 'string') return fail('MARKETPLACE_TRANSACTION_ID_REQUIRED');
      try {
        const row = await db.prepare('SELECT * FROM marketplace_transactions WHERE transaction_id=? LIMIT 1')
          .bind(transactionId).first();
        if (!row) return fail('MARKETPLACE_TRANSACTION_NOT_FOUND');
        const record = await unseal(row.record_json,encryptionSecret,'marketplace:transaction:'+transactionId);
        if (!record) return fail('MARKETPLACE_TRANSACTION_DECRYPTION_FAILED');
        return { ok:true, transaction:{ transactionId:row.transaction_id,status:row.status,
          tradesafeTransactionId:row.tradesafe_transaction_id,courierQuoteId:row.courier_quote_id,
          salePriceCents:row.sale_price_cents,courierTotalCents:row.courier_total_cents,record } };
      } catch { return fail('MARKETPLACE_TRANSACTION_READ_FAILED'); }
    },

    async recordCourierBooking({ transactionId, bookingId, trackingUrl, etaMinutes } = {}) {
      if (typeof transactionId !== 'string' || typeof bookingId !== 'string' || !bookingId.trim() ||
          (trackingUrl && (() => { try { return new URL(trackingUrl).protocol !== 'https:'; } catch { return true; } })()) ||
          !Number.isInteger(etaMinutes) || etaMinutes < 1) return fail('MARKETPLACE_COURIER_BOOKING_INVALID');
      try {
        const row = await db.prepare('SELECT record_json,status FROM marketplace_transactions WHERE transaction_id=?')
          .bind(transactionId).first();
        if (!row) return fail('MARKETPLACE_TRANSACTION_NOT_FOUND');
        if (!['FUNDS_RECEIVED','COURIER_BOOKING'].includes(row.status)) return fail('MARKETPLACE_ESCROW_NOT_FUNDED');
        const record = await unseal(row.record_json,encryptionSecret,'marketplace:transaction:'+transactionId);
        if (!record) return fail('MARKETPLACE_TRANSACTION_DECRYPTION_FAILED');
        const next = await seal({ ...record, courierBookingId:bookingId,
          courierTrackingUrl:trackingUrl || null, courierEtaMinutes:etaMinutes },
          encryptionSecret,'marketplace:transaction:'+transactionId);
        if (!next) return fail('MARKETPLACE_TRANSACTION_ENCRYPTION_FAILED');
        await db.prepare(`UPDATE marketplace_transactions SET courier_booking_id=?,courier_tracking_url=?,
          status='COURIER_BOOKING',record_json=?,updated_at=? WHERE transaction_id=? AND status IN ('FUNDS_RECEIVED','COURIER_BOOKING')`)
          .bind(bookingId,trackingUrl || null,next,now(),transactionId).run();
        return appendEvent({ transactionId,eventType:'COURIER_BOOKED',source:'COURIER',
          sourceEventId:bookingId,details:{bookingId,trackingUrl:trackingUrl || null,etaMinutes} });
      } catch { return fail('MARKETPLACE_COURIER_BOOKING_SAVE_FAILED'); }
    },

    async recordCourierTrackingEvent({ transactionId, providerEventId, eventType, details = {} } = {}) {
      if (typeof transactionId !== 'string' || typeof providerEventId !== 'string' ||
          !/^(PICKED_UP|IN_TRANSIT|DELIVERED|DELIVERY_FAILED|LOST|DAMAGED)$/.test(String(eventType || ''))) {
        return fail('MARKETPLACE_COURIER_EVENT_INVALID');
      }
      const current = await db.prepare('SELECT status FROM marketplace_transactions WHERE transaction_id=? LIMIT 1')
        .bind(transactionId).first();
      if (!current) return fail('MARKETPLACE_TRANSACTION_NOT_FOUND');
      const event = await appendEvent({ transactionId,eventType,source:'COURIER',sourceEventId:providerEventId,details });
      if (!event.ok) return event;
      // Delivery evidence can open inspection locally. Loss/damage must not
      // mark a deal disputed until TradeSafe confirms the dispute transition.
      const nextStatus = eventType === 'DELIVERED' ? 'INSPECTION' : null;
      if (!nextStatus) return { ok:true,eventId:event.eventId,status:current.status,replay:event.replay===true };
      const allowed = {
        DISPATCHED:['INSPECTION','DISPUTED'],
        COURIER_BOOKING:['INSPECTION','DISPUTED'],
        DELIVERED:['INSPECTION','DISPUTED'],
        INSPECTION:['DISPUTED'],
        DISPUTED:[]
      };
      if (!(allowed[current.status] || []).includes(nextStatus)) {
        return { ok:true,eventId:event.eventId,status:current.status,statusUnchanged:true,replay:event.replay===true };
      }
      await db.prepare('UPDATE marketplace_transactions SET status=?,updated_at=? WHERE transaction_id=? AND status=?')
        .bind(nextStatus,now(),transactionId,current.status).run();
      return { ok:true,eventId:event.eventId,status:nextStatus,replay:event.replay===true };
    },

    async appendChatMessage({ transactionId, actorId, message, inboundEventId = null } = {}) {
      if (!validActor(actorId) || typeof transactionId !== 'string') return fail('MARKETPLACE_CHAT_INPUT_INVALID');
      const body = clean(message,2000);
      if (!body) return fail('MARKETPLACE_CHAT_MESSAGE_REQUIRED');
      if (containsMarketplaceContactDetails(body)) return fail('MARKETPLACE_CONTACT_DETAILS_BLOCKED');
      const senderHash = await actorHash(actorId,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT t.buyer_hash,t.seller_hash,t.status,t.chat_expires_at,
          c.chat_id,c.status AS chat_status,c.expires_at
          FROM marketplace_transactions t JOIN marketplace_transaction_chats c
          ON c.transaction_id=t.transaction_id WHERE t.transaction_id=? LIMIT 1`)
          .bind(transactionId).first();
        if (!row || ![row.buyer_hash,row.seller_hash].includes(senderHash)) return fail('MARKETPLACE_CHAT_NOT_FOUND');
        if (!OPEN_CHAT_STATES.has(row.status) || row.chat_status !== 'OPEN' ||
            row.expires_at <= now() || row.chat_expires_at <= now()) return fail('MARKETPLACE_CHAT_CLOSED');
        if (typeof inboundEventId === 'string' && inboundEventId.length > 0 && inboundEventId.length <= 200) {
          const prior = await db.prepare(`SELECT message_id FROM marketplace_chat_messages
            WHERE sender_hash=? AND inbound_event_id=? LIMIT 1`).bind(senderHash,inboundEventId).first();
          if (prior) return { ok:true, messageId:prior.message_id, replay:true };
        }
        const messageId = 'MPM-' + crypto.randomUUID();
        const messageJson = await seal({ body },encryptionSecret,'marketplace:chat:'+messageId);
        if (!messageJson) return fail('MARKETPLACE_CHAT_ENCRYPTION_FAILED');
        const createdAt = now();
        const newExpiresAt = createdAt + 30 * 86400000;
        await db.batch([
          db.prepare(`INSERT INTO marketplace_chat_messages
            (message_id,chat_id,sender_hash,inbound_event_id,message_json,created_at,purge_at)
            VALUES (?,?,?,?,?,?,?)`)
            .bind(messageId,row.chat_id,senderHash,inboundEventId,messageJson,createdAt,newExpiresAt+chatRetentionMs),
          db.prepare(`UPDATE marketplace_transaction_chats SET expires_at=?,updated_at=?
            WHERE chat_id=? AND status='OPEN'`).bind(newExpiresAt,createdAt,row.chat_id),
          db.prepare('UPDATE marketplace_transactions SET chat_expires_at=?,updated_at=? WHERE transaction_id=?')
            .bind(newExpiresAt,createdAt,transactionId)
        ]);
        return { ok:true, messageId, createdAt };
      } catch { return fail('MARKETPLACE_CHAT_MESSAGE_SAVE_FAILED'); }
    },

    async listChatMessages({ transactionId, actorId, limit = 50 } = {}) {
      if (!validActor(actorId) || typeof transactionId !== 'string') return fail('MARKETPLACE_CHAT_INPUT_INVALID');
      const actor = await actorHash(actorId,encryptionSecret);
      const safeLimit = Number.isInteger(limit) ? Math.min(100,Math.max(1,limit)) : 50;
      try {
        const row = await db.prepare(`SELECT t.buyer_hash,t.seller_hash,c.chat_id,c.status
          FROM marketplace_transactions t JOIN marketplace_transaction_chats c
          ON c.transaction_id=t.transaction_id WHERE t.transaction_id=? LIMIT 1`)
          .bind(transactionId).first();
        if (!row || ![row.buyer_hash,row.seller_hash].includes(actor)) return fail('MARKETPLACE_CHAT_NOT_FOUND');
        if (row.status === 'PURGED') return { ok:true, messages:[] };
        if (row.status !== 'OPEN') return { ok:true, messages:[], chatStatus:row.status };
        const rows = await db.prepare(`SELECT message_id,sender_hash,message_json,created_at
          FROM marketplace_chat_messages WHERE chat_id=? ORDER BY created_at DESC LIMIT ?`)
          .bind(row.chat_id,safeLimit).all();
        const messages = [];
        for (const item of (rows.results || []).reverse()) {
          const record = await unseal(item.message_json,encryptionSecret,'marketplace:chat:'+item.message_id);
          if (!record || typeof record.body !== 'string') return fail('MARKETPLACE_CHAT_DECRYPTION_FAILED');
          messages.push({ messageId:item.message_id, fromMe:item.sender_hash===actor, text:record.body, createdAt:item.created_at });
        }
        return { ok:true, messages, chatStatus:row.status };
      } catch { return fail('MARKETPLACE_CHAT_READ_FAILED'); }
    },

    async closeDealChat(transactionId, reason = 'TRANSACTION_CLOSED') {
      if (typeof transactionId !== 'string') return fail('MARKETPLACE_TRANSACTION_ID_REQUIRED');
      try {
        const closedAt = now();
        const result = await db.prepare(`UPDATE marketplace_transaction_chats SET status='CLOSED',
          expires_at=MIN(expires_at,?),closed_at=?,updated_at=? WHERE transaction_id=? AND status='OPEN'`)
          .bind(closedAt,closedAt,closedAt,transactionId).run();
        if (!result.meta?.changes) return { ok:true, alreadyClosed:true };
        const chat = await db.prepare('SELECT chat_id FROM marketplace_transaction_chats WHERE transaction_id=?')
          .bind(transactionId).first();
        if (chat?.chat_id) {
          await db.prepare('UPDATE marketplace_chat_messages SET purge_at=? WHERE chat_id=?')
            .bind(closedAt+chatRetentionMs,chat.chat_id).run();
        }
        return appendEvent({ transactionId,eventType:'CHAT_CLOSED',source:'SYSTEM',details:{reason} });
      } catch { return fail('MARKETPLACE_CHAT_CLOSE_FAILED'); }
    },

    async purgeExpiredChatMessages(limit = 500) {
      const safeLimit = Number.isInteger(limit) ? Math.min(2000,Math.max(1,limit)) : 500;
      try {
        await db.prepare(`UPDATE marketplace_transaction_chats SET status='CLOSED',closed_at=expires_at,updated_at=?
          WHERE status='OPEN' AND expires_at<=?`).bind(now(),now()).run();
        await db.prepare(`UPDATE marketplace_chat_messages SET purge_at=(
          SELECT c.expires_at + ? FROM marketplace_transaction_chats c WHERE c.chat_id=marketplace_chat_messages.chat_id
        ) WHERE chat_id IN (SELECT chat_id FROM marketplace_transaction_chats WHERE status='CLOSED' AND purged_at IS NULL)`)
          .bind(chatRetentionMs).run();
        const rows = await db.prepare(`SELECT chat_id,transaction_id FROM marketplace_transaction_chats
          WHERE status='CLOSED' AND purged_at IS NULL AND expires_at + ? <= ? LIMIT ?`)
          .bind(chatRetentionMs,now(),safeLimit).all();
        let purged = 0;
        for (const row of rows.results || []) {
          await db.prepare('DELETE FROM marketplace_chat_messages WHERE chat_id=?').bind(row.chat_id).run();
          await db.prepare(`UPDATE marketplace_transaction_chats SET status='PURGED',purged_at=?,updated_at=?
            WHERE chat_id=? AND status='CLOSED'`).bind(now(),now(),row.chat_id).run();
          purged += 1;
        }
        return { ok:true, purged };
      } catch { return fail('MARKETPLACE_CHAT_PURGE_FAILED'); }
    },

    async recordTradeSafeCallback({ providerTransactionId, reference = null, state, updatedAt = null, allocations = [] } = {}) {
      const providerId = clean(providerTransactionId,128);
      const providerReference = clean(reference,128);
      const normalizedState = clean(state,60).toUpperCase();
      if (!providerId || !/^[A-Z0-9_]{2,60}$/.test(normalizedState)) {
        return fail('MARKETPLACE_TRADESAFE_CALLBACK_INVALID');
      }
      try {
        const row = await db.prepare(`SELECT transaction_id,status FROM marketplace_transactions
          WHERE tradesafe_transaction_id=? OR (? <> '' AND tradesafe_reference=?)
          LIMIT 1`).bind(providerId,providerReference,providerReference).first();
        if (!row) return fail('MARKETPLACE_TRADESAFE_TRANSACTION_NOT_FOUND');
        const eventTime = clean(updatedAt,80) || 'unknown';
        const effectiveState = resolveTradeSafeMarketplaceState({
          transactionState:normalizedState,allocationStates:allocations,localStatus:row.status
        });
        const providerEventId = ('tradesafe:' + providerId + ':' + effectiveState + ':' + eventTime).slice(0,240);
        const recorded = await this.recordProviderEvent({
          transactionId:row.transaction_id,
          providerEventId,
          eventType:effectiveState,
          details:{ providerTransactionId:providerId, reference:providerReference || null,
            state:normalizedState, effectiveState, updatedAt:eventTime,
            allocations:Array.isArray(allocations) ? allocations.slice(0,30) : [] }
        });
        return recorded.ok ? { ...recorded,transactionId:row.transaction_id } : recorded;
      } catch { return fail('MARKETPLACE_TRADESAFE_CALLBACK_PROCESSING_FAILED'); }
    },

    async recordProviderEvent({ transactionId, providerEventId, eventType, details = {} } = {}) {
      if (typeof transactionId !== 'string' || typeof providerEventId !== 'string' ||
          !providerEventId.trim() || !/^[A-Z0-9_]{2,60}$/.test(String(eventType || ''))) {
        return fail('MARKETPLACE_PROVIDER_EVENT_INVALID');
      }
      const transaction = await db.prepare('SELECT status FROM marketplace_transactions WHERE transaction_id=?')
        .bind(transactionId).first();
      if (!transaction) return fail('MARKETPLACE_TRANSACTION_NOT_FOUND');
      const event = await appendEvent({ transactionId,eventType,source:'TRADESAFE',
        sourceEventId:providerEventId,details });
      if (!event.ok) return event;
      const statusMap = {
        FUNDS_RECEIVED:'FUNDS_RECEIVED',
        INITIATED:'COURIER_BOOKING',
        DELIVERY_STARTED:'DISPATCHED',
        IN_TRANSIT:'DISPATCHED',
        DELIVERED:'INSPECTION',
        ACCEPTED:'ACCEPTED',
        FUNDS_RELEASED:'COMPLETED',
        DISPUTED:'DISPUTED',
        REFUNDED:'REFUNDED',
        CANCELLED:'CANCELLED'
      };
      const nextStatus = statusMap[eventType];
      if (!nextStatus) return { ok:true, recorded:true, statusUnchanged:true };
      const allowed = {
        AWAITING_PAYMENT:['FUNDS_RECEIVED','CANCELLED','REFUNDED'],
        FUNDS_RECEIVED:['COURIER_BOOKING','DISPATCHED','CANCELLED','REFUNDED'],
        COURIER_BOOKING:['DISPATCHED','INSPECTION','COMPLETED','DISPUTED','CANCELLED','REFUNDED'],
        DISPATCHED:['DELIVERED','INSPECTION','COMPLETED','DISPUTED','CANCELLED','REFUNDED'],
        DELIVERED:['INSPECTION','ACCEPTED','COMPLETED','DISPUTED','REFUNDED'],
        ACCEPTED:['COMPLETED','DISPUTED','REFUNDED'],
        DISPUTED:['REFUNDED','COMPLETED'],
        INSPECTION:['ACCEPTED','COMPLETED','DISPUTED','REFUNDED'],
        REFUND_PENDING:['REFUNDED'],
        ESCROW_SETUP:['AWAITING_PAYMENT','CANCELLED'],
        AWAITING_ACCEPTANCE:['ESCROW_SETUP','CANCELLED']
      };
      if (!(allowed[transaction.status] || []).includes(nextStatus)) {
        return { ok:true, recorded:true, replay:event.replay===true,
          statusUnchanged:true, invalidTransition:true, status:transaction.status, statusChanged:false };
      }
      const transition = await db.prepare('UPDATE marketplace_transactions SET status=?,updated_at=? WHERE transaction_id=? AND status=?')
        .bind(nextStatus,now(),transactionId,transaction.status).run();
      const statusChanged = Number(transition.meta?.changes || 0) === 1;
      if (nextStatus === 'COMPLETED') {
        await db.prepare(`UPDATE marketplace_listings SET status='SOLD',updated_at=?
          WHERE listing_id=(SELECT listing_id FROM marketplace_transactions WHERE transaction_id=?) AND status='ACTIVE'`)
          .bind(now(),transactionId).run();
        await db.prepare('DELETE FROM marketplace_listing_reservations WHERE transaction_id=?')
          .bind(transactionId).run();
      } else if (['CANCELLED','REFUNDED','EXPIRED'].includes(nextStatus)) {
        await db.prepare('DELETE FROM marketplace_listing_reservations WHERE transaction_id=?')
          .bind(transactionId).run();
      } else if (nextStatus === 'FUNDS_RECEIVED') {
        await db.prepare('UPDATE marketplace_listing_reservations SET expires_at=?,updated_at=? WHERE transaction_id=?')
          .bind(now()+30*86400000,now(),transactionId).run();
      }
      if (TERMINAL.has(nextStatus)) await this.closeDealChat(transactionId,nextStatus);
      return { ok:true, recorded:true, replay:event.replay===true, status:nextStatus, statusChanged };
    }
  });
}
