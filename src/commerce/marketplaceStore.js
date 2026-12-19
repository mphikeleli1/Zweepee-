/**
 * First-party mrAI marketplace store.
 * Public listing fields are searchable; actor identifiers and enquiry messages
 * are encrypted at rest and bound to their D1 row identity.
 */
import { encryptCoreRecord, decryptCoreRecord } from '../core/persistence/encryptedRecord.js';
import { containsMarketplaceContactDetails } from './marketplaceTransactionStore.js';

const clean = (value, max) => typeof value === 'string'
  ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const fail = (code) => ({ ok: false, code });
const validActor = (value) => typeof value === 'string' && value.trim().length >= 5 && value.length <= 160;
const validPrice = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 1000000000000;

async function actorHash(actorId, secret) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key,
    new TextEncoder().encode('mrAI:marketplace-actor:v1:' + actorId));
  return [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function seal(record, secret, context) {
  const encrypted = await encryptCoreRecord(record, secret, context);
  return encrypted || null;
}

async function unseal(value, secret, context) {
  return decryptCoreRecord(value, secret, context);
}

function publicListing(row) {
  return {
    listingId: row.listing_id,
    title: row.title,
    category: row.category,
    condition: row.condition_label,
    priceCents: row.price_cents,
    suburb: row.suburb,
    description: row.description,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    sellerType: row.seller_type || 'INDIVIDUAL',
    province: row.province || '',
    city: row.city || '',
    media: (() => { try { return JSON.parse(row.media_json || '[]'); } catch { return []; } })()
  };
}

export function createMarketplaceStore(db, { encryptionSecret, now = () => Date.now(), listingLifetimeMs = 30 * 86400000 } = {}) {
  if (!db?.prepare || typeof encryptionSecret !== 'string' || encryptionSecret.length < 32) {
    throw new TypeError('Marketplace requires D1 and EXECUTION_DATA_ENCRYPTION_KEY');
  }
  if (typeof now !== 'function' || !Number.isSafeInteger(listingLifetimeMs) ||
      listingLifetimeMs < 86400000 || listingLifetimeMs > 90 * 86400000) {
    throw new TypeError('Marketplace clock and listing lifetime are invalid');
  }

  return Object.freeze({
    async saveSellerProfile({ actorId, sellerType = 'INDIVIDUAL', displayName, profile = {} } = {}) {
      if (!validActor(actorId) || !['INDIVIDUAL','BUSINESS'].includes(sellerType)) {
        return fail('MARKETPLACE_SELLER_PROFILE_INVALID');
      }
      const name = clean(displayName,120);
      if (!name || containsMarketplaceContactDetails(name)) return fail('MARKETPLACE_SELLER_DISPLAY_NAME_INVALID');
      const hash = await actorHash(actorId,encryptionSecret);
      const profileJson = await seal({
        ...((profile && typeof profile === 'object' && !Array.isArray(profile)) ? profile : {}),
        declaredBySeller:true,
        verificationStatus:'SELLER_DECLARED'
      },encryptionSecret,'marketplace:seller-profile:'+hash);
      if (!profileJson) return fail('MARKETPLACE_SELLER_PROFILE_ENCRYPTION_FAILED');
      try {
        await db.prepare(`INSERT INTO marketplace_seller_profiles
          (seller_hash,seller_type,display_name,tradesafe_token_id,profile_json,status,created_at,updated_at)
          VALUES (?,?,?,NULL,?,'ACTIVE',?,?)
          ON CONFLICT(seller_hash) DO UPDATE SET seller_type=excluded.seller_type,
            display_name=excluded.display_name,profile_json=excluded.profile_json,
            status='ACTIVE',updated_at=excluded.updated_at`)
          .bind(hash,sellerType,name,profileJson,now(),now()).run();
        return { ok:true, sellerType, displayName:name, verificationStatus:'SELLER_DECLARED' };
      } catch { return fail('MARKETPLACE_SELLER_PROFILE_SAVE_FAILED'); }
    },

    async getSellerProfile({ actorId } = {}) {
      if (!validActor(actorId)) return fail('MARKETPLACE_ACTOR_INVALID');
      const hash = await actorHash(actorId,encryptionSecret);
      try {
        const row = await db.prepare(`SELECT seller_type,display_name,profile_json,status
          FROM marketplace_seller_profiles WHERE seller_hash=? LIMIT 1`).bind(hash).first();
        if (!row) return fail('MARKETPLACE_SELLER_PROFILE_NOT_FOUND');
        const profile = await unseal(row.profile_json,encryptionSecret,'marketplace:seller-profile:'+hash);
        if (!profile) return fail('MARKETPLACE_SELLER_PROFILE_DECRYPTION_FAILED');
        return { ok:true, sellerType:row.seller_type, displayName:row.display_name,
          status:row.status, profile };
      } catch { return fail('MARKETPLACE_SELLER_PROFILE_READ_FAILED'); }
    },

    async createPromotion({ actorId, listingId = null, promotionType, durationDays = 7, targeting = {} } = {}) {
      if (!validActor(actorId) || !['BOOST','FEATURED','LOCAL','CATEGORY','BUSINESS'].includes(promotionType) ||
          !Number.isInteger(durationDays) || durationDays < 1 || durationDays > 30) return fail('MARKETPLACE_PROMOTION_INPUT_INVALID');
      const priceKeys = {
        BOOST:'MARKETPLACE_PROMOTION_BOOST_CENTS',
        FEATURED:'MARKETPLACE_PROMOTION_FEATURED_CENTS',
        LOCAL:'MARKETPLACE_PROMOTION_LOCAL_CENTS',
        CATEGORY:'MARKETPLACE_PROMOTION_CATEGORY_CENTS',
        BUSINESS:'MARKETPLACE_PROMOTION_BUSINESS_CENTS'
      };
      let configuredBasePrice;
      try {
        const row = await db.prepare('SELECT value FROM pricing_config WHERE key=? LIMIT 1')
          .bind(priceKeys[promotionType]).first();
        configuredBasePrice = Number(row?.value);
      } catch { return fail('MARKETPLACE_PROMOTION_PRICING_UNAVAILABLE'); }
      if (!Number.isSafeInteger(configuredBasePrice) || configuredBasePrice <= 0) {
        return fail('MARKETPLACE_PROMOTION_NOT_CONFIGURED');
      }
      const amountCents = Math.ceil(configuredBasePrice * durationDays / 7);
      if (!Number.isSafeInteger(amountCents) || amountCents <= 0) return fail('MARKETPLACE_PROMOTION_PRICE_INVALID');
      const sellerHash = await actorHash(actorId,encryptionSecret);
      try {
        if (promotionType === 'BUSINESS') {
          const profile = await db.prepare(`SELECT status,seller_type FROM marketplace_seller_profiles WHERE seller_hash=? LIMIT 1`)
            .bind(sellerHash).first();
          if (profile?.status !== 'ACTIVE' || profile.seller_type !== 'BUSINESS') return fail('MARKETPLACE_BUSINESS_PROFILE_REQUIRED');
        } else {
          const listing = await db.prepare(`SELECT listing_id FROM marketplace_listings WHERE listing_id=? AND seller_hash=? AND status='ACTIVE' LIMIT 1`)
            .bind(listingId,sellerHash).first();
          if (!listing) return fail('MARKETPLACE_PROMOTION_LISTING_NOT_OWNED');
        }
        const promotionId = 'MPP-' + crypto.randomUUID();
        const createdAt = now();
        const promotionJson = await seal({ durationDays,targeting },encryptionSecret,'marketplace:promotion:'+promotionId);
        if (!promotionJson) return fail('MARKETPLACE_PROMOTION_ENCRYPTION_FAILED');
        await db.prepare(`INSERT INTO marketplace_promotions
          (promotion_id,listing_id,seller_hash,promotion_type,status,starts_at,ends_at,amount_cents,
           promotion_json,created_at,updated_at)
          VALUES (?,?,?,?,'PENDING_PAYMENT',?,?,?, ?,?,?)`)
          .bind(promotionId,listingId,sellerHash,promotionType,createdAt,createdAt+durationDays*86400000,
            amountCents,promotionJson,createdAt,createdAt).run();
        return { ok:true,promotionId,amountCents,currency:'ZAR',status:'PENDING_PAYMENT' };
      } catch { return fail('MARKETPLACE_PROMOTION_CREATE_FAILED'); }
    },

    async setPromotionPaymentReference({ actorId, promotionId, paymentReference } = {}) {
      if (!validActor(actorId) || typeof promotionId !== 'string' ||
          typeof paymentReference !== 'string' || !paymentReference.trim() || paymentReference.length > 180) {
        return fail('MARKETPLACE_PROMOTION_PAYMENT_REFERENCE_INVALID');
      }
      const sellerHash = await actorHash(actorId,encryptionSecret);
      try {
        const result = await db.prepare(`UPDATE marketplace_promotions SET payment_reference=?,updated_at=?
          WHERE promotion_id=? AND seller_hash=? AND status='PENDING_PAYMENT' AND payment_reference IS NULL`)
          .bind(paymentReference,now(),promotionId,sellerHash).run();
        return result.meta?.changes ? { ok:true } : fail('MARKETPLACE_PROMOTION_NOT_PENDING');
      } catch { return fail('MARKETPLACE_PROMOTION_PAYMENT_REFERENCE_SAVE_FAILED'); }
    },

    async activatePromotionFromVerifiedPayment({ provider, paymentEventId, paymentReference, amountCents } = {}) {
      if (provider !== 'PAYSTACK' || typeof paymentEventId !== 'string' || !paymentEventId.trim() ||
          typeof paymentReference !== 'string' || !paymentReference.trim() || !Number.isSafeInteger(amountCents)) {
        return fail('MARKETPLACE_PROMOTION_PAYMENT_EVIDENCE_INVALID');
      }
      try {
        const row = await db.prepare(`SELECT promotion_id,amount_cents,promotion_json,status
          FROM marketplace_promotions WHERE payment_reference=? LIMIT 1`).bind(paymentReference).first();
        if (!row) return fail('MARKETPLACE_PROMOTION_NOT_FOUND');
        if (row.status === 'ACTIVE') return { ok:true,replay:true,promotionId:row.promotion_id };
        if (row.status !== 'PENDING_PAYMENT' || row.amount_cents !== amountCents) {
          return fail('MARKETPLACE_PROMOTION_PAYMENT_MISMATCH');
        }
        const details = await unseal(row.promotion_json,encryptionSecret,'marketplace:promotion:'+row.promotion_id);
        if (!details || !Number.isInteger(details.durationDays)) return fail('MARKETPLACE_PROMOTION_RECORD_INVALID');
        const startedAt = now();
        const updated = await db.prepare(`UPDATE marketplace_promotions SET status='ACTIVE',starts_at=?,ends_at=?,
          payment_provider=?,payment_event_id=?,updated_at=?
          WHERE promotion_id=? AND status='PENDING_PAYMENT' AND payment_reference=? AND amount_cents=?`)
          .bind(startedAt,startedAt+details.durationDays*86400000,provider,paymentEventId,startedAt,
            row.promotion_id,paymentReference,amountCents).run();
        if (!updated.meta?.changes) return fail('MARKETPLACE_PROMOTION_ACTIVATION_CONFLICT');
        return { ok:true,promotionId:row.promotion_id,status:'ACTIVE' };
      } catch { return fail('MARKETPLACE_PROMOTION_ACTIVATION_FAILED'); }
    },

    async listSellerPromotions({ actorId, limit = 20 } = {}) {
      if (!validActor(actorId)) return fail('MARKETPLACE_ACTOR_INVALID');
      const sellerHash = await actorHash(actorId,encryptionSecret);
      const safeLimit = Number.isInteger(limit) ? Math.min(50,Math.max(1,limit)) : 20;
      try {
        const rows = await db.prepare(`SELECT promotion_id,listing_id,promotion_type,status,starts_at,ends_at,
          amount_cents,payment_reference FROM marketplace_promotions WHERE seller_hash=?
          ORDER BY created_at DESC LIMIT ?`).bind(sellerHash,safeLimit).all();
        return { ok:true,promotions:rows.results || [] };
      } catch { return fail('MARKETPLACE_PROMOTION_LIST_FAILED'); }
    },

    async createListing({ actorId, title, category, condition, priceCents, suburb, description, pickupAddress, sellerType = 'INDIVIDUAL', province = '', city = '', media = [] } = {}) {
      if (!validActor(actorId)) return fail('MARKETPLACE_ACTOR_INVALID');
      if (!['INDIVIDUAL','BUSINESS'].includes(sellerType)) return fail('MARKETPLACE_SELLER_TYPE_INVALID');
      const fields = {
        title: clean(title, 160), category: clean(category, 80),
        condition: clean(condition, 60), suburb: clean(suburb, 100),
        description: clean(description, 1000),
        sellerType: sellerType === 'BUSINESS' ? 'BUSINESS' : 'INDIVIDUAL',
        province: clean(province, 80), city: clean(city, 80)
      };
      const safeMedia = Array.isArray(media) ? media.slice(0,8).filter(id => typeof id === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(id)) : [];
      if (Array.isArray(media) && media.length > 8) return fail('MARKETPLACE_MEDIA_LIMIT_EXCEEDED');
      if ([fields.title,fields.category,fields.condition,fields.description,fields.suburb,fields.city,fields.province]
          .some(value => containsMarketplaceContactDetails(value))) return fail('MARKETPLACE_CONTACT_DETAILS_BLOCKED');
      if (fields.sellerType === 'BUSINESS') {
        const profile = await db.prepare("SELECT status FROM marketplace_seller_profiles WHERE seller_hash=? AND seller_type='BUSINESS'")
          .bind(await actorHash(actorId,encryptionSecret)).first();
        if (profile?.status !== 'ACTIVE') return fail('MARKETPLACE_BUSINESS_PROFILE_REQUIRED');
      }
      const privatePickupAddress = clean(pickupAddress,240);
      if (!fields.title || !fields.category || !fields.condition || !fields.suburb ||
          !fields.description || privatePickupAddress.length < 8 ||
          containsMarketplaceContactDetails(privatePickupAddress) || !validPrice(priceCents) || priceCents === 0) return fail('MARKETPLACE_LISTING_INVALID');
      const listingId = 'MPL-' + crypto.randomUUID();
      const createdAt = now();
      const sellerHash = await actorHash(actorId, encryptionSecret);
      const record = { actorId, pickupAddress:privatePickupAddress };
      const recordJson = await seal(record, encryptionSecret, 'marketplace:list:' + listingId);
      if (!recordJson) return fail('MARKETPLACE_ENCRYPTION_FAILED');
      try {
        await db.prepare(`INSERT INTO marketplace_listings
          (listing_id,seller_hash,status,title,category,condition_label,price_cents,suburb,description,record_json,created_at,updated_at,expires_at,seller_type,province,city,media_json)
          VALUES (?,?, 'ACTIVE', ?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .bind(listingId,sellerHash,fields.title,fields.category,fields.condition,priceCents,
            fields.suburb,fields.description,recordJson,createdAt,createdAt,createdAt+listingLifetimeMs,
            fields.sellerType,fields.province,fields.city,JSON.stringify(safeMedia)).run();
        return { ok: true, listing: { listingId, ...fields, priceCents, status: 'ACTIVE', createdAt, expiresAt: createdAt+listingLifetimeMs } };
      } catch {
        return fail('MARKETPLACE_LISTING_SAVE_FAILED');
      }
    },

    async searchListings({ query = '', suburb = '', city = '', province = '', category = '', maxPriceCents, limit = 8 } = {}) {
      const q = clean(query, 160).toLowerCase();
      const area = clean(suburb, 100).toLowerCase();
      const categoryFilter = clean(category, 80).toLowerCase();
      const cityFilter = clean(city,80).toLowerCase();
      const provinceFilter = clean(province,80).toLowerCase();
      if (maxPriceCents !== undefined && !validPrice(maxPriceCents)) return fail('MARKETPLACE_PRICE_FILTER_INVALID');
      const safeLimit = Number.isInteger(limit) ? Math.min(20, Math.max(1, limit)) : 8;
      const ignored = new Set(['looking','searching','find','buy','used','second','hand','me','for','a','an','the','please','want','need','get','show','some','any','item']);
      const tokens = q.split(/\s+/).filter((token) => token.length >= 2 && !ignored.has(token)).slice(0, 6);
      const clauses = [`status='ACTIVE'`, 'expires_at > ?'];
      const values = [now()];
      for (const token of tokens) {
        clauses.push(`(lower(title) LIKE ? OR lower(category) LIKE ? OR lower(description) LIKE ?)`);
        const like = '%' + token.replace(/[\\%_]/g, '') + '%';
        values.push(like, like, like);
      }
      if (area) { clauses.push('lower(suburb) LIKE ?'); values.push('%' + area.replace(/[\\%_]/g, '') + '%'); }
      if (categoryFilter) { clauses.push('lower(category) = ?'); values.push(categoryFilter); }
      if (cityFilter) { clauses.push('lower(city) LIKE ?'); values.push('%' + cityFilter.replace(/[\\%_]/g, '') + '%'); }
      if (provinceFilter) { clauses.push('lower(province) LIKE ?'); values.push('%' + provinceFilter.replace(/[\\%_]/g, '') + '%'); }
      if (maxPriceCents !== undefined) { clauses.push('price_cents <= ?'); values.push(maxPriceCents); }
      values.push(safeLimit);
      try {
        const result = await db.prepare(`SELECT listing_id,title,category,condition_label,price_cents,suburb,description,created_at,expires_at,seller_type,province,city,media_json
          FROM marketplace_listings WHERE ${clauses.join(' AND ')}
          ORDER BY CASE WHEN EXISTS (SELECT 1 FROM marketplace_promotions p WHERE p.listing_id=marketplace_listings.listing_id
            AND p.status='ACTIVE' AND p.starts_at<=? AND p.ends_at>?) THEN 0 ELSE 1 END,
          created_at DESC LIMIT ?`).bind(...values.slice(0,-1),now(),now(),safeLimit).all();
        return { ok: true, listings: (result.results || []).map(publicListing) };
      } catch {
        return fail('MARKETPLACE_SEARCH_UNAVAILABLE');
      }
    },

    async listSellerListings({ actorId, includeInactive = false } = {}) {
      if (!validActor(actorId)) return fail('MARKETPLACE_ACTOR_INVALID');
      const hash = await actorHash(actorId, encryptionSecret);
      try {
        const result = await db.prepare(`SELECT listing_id,title,category,condition_label,price_cents,suburb,description,status,created_at,expires_at,seller_type,province,city,media_json
          FROM marketplace_listings WHERE seller_hash=? ${includeInactive ? '' : "AND status='ACTIVE'"}
          ORDER BY updated_at DESC LIMIT 50`).bind(hash).all();
        return { ok: true, listings: (result.results || []).map(row => ({ ...publicListing(row), status: row.status })) };
      } catch {
        return fail('MARKETPLACE_SELLER_LISTINGS_UNAVAILABLE');
      }
    },

    async updateListingDetails({ actorId, listingId, field, value } = {}) {
      if (!validActor(actorId) || typeof listingId !== 'string' ||
          !['title','category','condition','priceCents','suburb','description','city','province'].includes(field)) {
        return fail('MARKETPLACE_LISTING_EDIT_INVALID');
      }
      const hash = await actorHash(actorId,encryptionSecret);
      let nextValue = value;
      if (field === 'priceCents') {
        if (!validPrice(value) || value === 0) return fail('MARKETPLACE_LISTING_PRICE_INVALID');
      } else {
        const limits = { title:160, category:80, condition:60, suburb:100, description:1000, city:80, province:80 };
        nextValue = clean(value,limits[field]);
        if (!nextValue) return fail('MARKETPLACE_LISTING_FIELD_REQUIRED');
        if (containsMarketplaceContactDetails(nextValue)) return fail('MARKETPLACE_CONTACT_DETAILS_BLOCKED');
      }
      const columns = { title:'title',category:'category',condition:'condition_label',
        priceCents:'price_cents',suburb:'suburb',description:'description',city:'city',province:'province' };
      try {
        const result = await db.prepare(`UPDATE marketplace_listings SET ${columns[field]}=?,updated_at=?
          WHERE listing_id=? AND seller_hash=? AND status IN ('ACTIVE','WITHDRAWN') AND expires_at>?`)
          .bind(nextValue,now(),listingId,hash,now()).run();
        if (!result.meta?.changes) return fail('MARKETPLACE_LISTING_NOT_FOUND_OR_NOT_EDITABLE');
        return { ok:true,listingId,field,value:nextValue };
      } catch { return fail('MARKETPLACE_LISTING_EDIT_FAILED'); }
    },

    async updateListingStatus({ actorId, listingId, status } = {}) {
      if (!validActor(actorId) || typeof listingId !== 'string' ||
          !['ACTIVE','SOLD','WITHDRAWN'].includes(status)) return fail('MARKETPLACE_STATUS_REQUEST_INVALID');
      const hash = await actorHash(actorId, encryptionSecret);
      try {
        const result = await db.prepare(`UPDATE marketplace_listings SET status=?,updated_at=?
          WHERE listing_id=? AND seller_hash=? AND status IN ('ACTIVE','SOLD','WITHDRAWN')`)
          .bind(status,now(),listingId,hash).run();
        if (!result.meta?.changes) return fail('MARKETPLACE_LISTING_NOT_FOUND_OR_NOT_OWNED');
        return { ok: true, listingId, status };
      } catch {
        return fail('MARKETPLACE_LISTING_UPDATE_FAILED');
      }
    },

    async createEnquiry({ actorId, listingId, message, inboundEventId = null } = {}) {
      if (!validActor(actorId) || typeof listingId !== 'string' || listingId.length > 128) return fail('MARKETPLACE_ENQUIRY_INVALID');
      const body = clean(message, 1000);
      if (!body) return fail('MARKETPLACE_ENQUIRY_MESSAGE_REQUIRED');
      if (containsMarketplaceContactDetails(body)) return fail('MARKETPLACE_CONTACT_DETAILS_BLOCKED');
      const buyerHash = await actorHash(actorId, encryptionSecret);
      try {
        if (typeof inboundEventId === 'string' && inboundEventId.length > 0 && inboundEventId.length <= 200) {
          const prior = await db.prepare(`SELECT enquiry_id,listing_id,status FROM marketplace_enquiries
            WHERE buyer_hash=? AND inbound_event_id=? LIMIT 1`).bind(buyerHash,inboundEventId).first();
          if (prior) return { ok: true, enquiryId: prior.enquiry_id, listingId: prior.listing_id, status: prior.status, replay: true };
        }
        const listing = await db.prepare(`SELECT listing_id,seller_hash,status,title,record_json FROM marketplace_listings
          WHERE listing_id=? AND status='ACTIVE' AND expires_at>?`).bind(listingId,now()).first();
        if (!listing) return fail('MARKETPLACE_LISTING_NOT_AVAILABLE');
        if (listing.seller_hash === buyerHash) return fail('MARKETPLACE_CANNOT_ENQUIRE_ON_OWN_LISTING');
        const sellerRecord = await unseal(listing.record_json,encryptionSecret,'marketplace:list:'+listingId);
        if (!sellerRecord || !validActor(sellerRecord.actorId)) return fail('MARKETPLACE_SELLER_IDENTITY_UNAVAILABLE');
        const enquiryId = 'MPE-' + crypto.randomUUID();
        const recordJson = await seal({ buyerActorId: actorId, message: body, listingTitle: listing.title, reply: null },
          encryptionSecret, 'marketplace:enquiry:' + enquiryId);
        if (!recordJson) return fail('MARKETPLACE_ENCRYPTION_FAILED');
        await db.prepare(`INSERT INTO marketplace_enquiries
          (enquiry_id,listing_id,seller_hash,buyer_hash,status,inbound_event_id,record_json,created_at,updated_at)
          VALUES (?,?,?,?,'NEW',?,?,?,?)`)
          .bind(enquiryId,listingId,listing.seller_hash,buyerHash,inboundEventId,recordJson,now(),now()).run();
        return { ok: true, enquiryId, listingId, status: 'NEW', sellerActorId: sellerRecord.actorId };
      } catch {
        return fail('MARKETPLACE_ENQUIRY_SAVE_FAILED');
      }
    },

    async listSellerEnquiries({ actorId } = {}) {
      if (!validActor(actorId)) return fail('MARKETPLACE_ACTOR_INVALID');
      const hash = await actorHash(actorId, encryptionSecret);
      try {
        const result = await db.prepare(`SELECT enquiry_id,listing_id,status,record_json,created_at
          FROM marketplace_enquiries WHERE seller_hash=? ORDER BY created_at DESC LIMIT 50`).bind(hash).all();
        const enquiries = [];
        for (const row of result.results || []) {
          const record = await unseal(row.record_json,encryptionSecret,'marketplace:enquiry:'+row.enquiry_id);
          if (!record) return fail('MARKETPLACE_ENQUIRY_DECRYPTION_FAILED');
          enquiries.push({ enquiryId:row.enquiry_id,listingId:row.listing_id,status:row.status,
            listingTitle:record.listingTitle,message:record.message,reply:record.reply,
            messages:Array.isArray(record.messages) ? record.messages : [
              ...(record.message ? [{ sender:'BUYER', text:record.message, createdAt:row.created_at }] : []),
              ...(record.reply ? [{ sender:'SELLER', text:record.reply, createdAt:row.updated_at }] : [])
            ],createdAt:row.created_at });
        }
        return { ok: true, enquiries };
      } catch {
        return fail('MARKETPLACE_SELLER_INBOX_UNAVAILABLE');
      }
    },

    async replyToEnquiry({ actorId, enquiryId, reply } = {}) {
      if (!validActor(actorId) || typeof enquiryId !== 'string') return fail('MARKETPLACE_REPLY_INVALID');
      const text = clean(reply,1000);
      if (!text) return fail('MARKETPLACE_REPLY_REQUIRED');
      if (containsMarketplaceContactDetails(text)) return fail('MARKETPLACE_CONTACT_DETAILS_BLOCKED');
      const hash = await actorHash(actorId, encryptionSecret);
      try {
        const row = await db.prepare(`SELECT record_json,status FROM marketplace_enquiries
          WHERE enquiry_id=? AND seller_hash=?`).bind(enquiryId,hash).first();
        if (!row) return fail('MARKETPLACE_ENQUIRY_NOT_FOUND_OR_NOT_OWNED');
        const record = await unseal(row.record_json,encryptionSecret,'marketplace:enquiry:'+enquiryId);
        if (!record || !validActor(record.buyerActorId)) return fail('MARKETPLACE_ENQUIRY_DECRYPTION_FAILED');
        const next = await seal({ ...record, reply:text },encryptionSecret,'marketplace:enquiry:'+enquiryId);
        if (!next) return fail('MARKETPLACE_ENCRYPTION_FAILED');
        await db.prepare(`UPDATE marketplace_enquiries SET status='RESPONDED',record_json=?,updated_at=?
          WHERE enquiry_id=? AND seller_hash=?`).bind(next,now(),enquiryId,hash).run();
        return { ok: true, enquiryId, status:'RESPONDED', buyerActorId: record.buyerActorId };
      } catch {
        return fail('MARKETPLACE_REPLY_SAVE_FAILED');
      }
    },

    async appendEnquiryMessage({ actorId, enquiryId, message } = {}) {
      if (!validActor(actorId) || typeof enquiryId !== 'string' || enquiryId.length > 128) return fail('MARKETPLACE_MESSAGE_INVALID');
      const body = clean(message, 1000);
      if (!body) return fail('MARKETPLACE_MESSAGE_REQUIRED');
      if (containsMarketplaceContactDetails(body)) return fail('MARKETPLACE_CONTACT_DETAILS_BLOCKED');
      const hash = await actorHash(actorId, encryptionSecret);
      try {
        const row = await db.prepare(`SELECT listing_id,seller_hash,buyer_hash,record_json,status
          FROM marketplace_enquiries WHERE enquiry_id=? LIMIT 1`).bind(enquiryId).first();
        if (!row || (row.seller_hash !== hash && row.buyer_hash !== hash)) return fail('MARKETPLACE_ENQUIRY_NOT_FOUND_OR_NOT_OWNED');
        const record = await unseal(row.record_json,encryptionSecret,'marketplace:enquiry:'+enquiryId);
        if (!record || !validActor(record.buyerActorId)) return fail('MARKETPLACE_ENQUIRY_DECRYPTION_FAILED');
        const messages = Array.isArray(record.messages) ? record.messages : [
          ...(record.message ? [{ sender:'BUYER', text:record.message, createdAt:row.created_at }] : []),
          ...(record.reply ? [{ sender:'SELLER', text:record.reply, createdAt:row.updated_at }] : [])
        ];
        const sender = row.buyer_hash === hash ? 'BUYER' : 'SELLER';
        const nextMessages = [...messages, { sender, text:body, createdAt:now() }].slice(-100);
        const next = await seal({ ...record, messages:nextMessages,
          message: record.message || (sender === 'BUYER' ? body : null),
          reply: sender === 'SELLER' ? body : record.reply },encryptionSecret,'marketplace:enquiry:'+enquiryId);
        if (!next) return fail('MARKETPLACE_ENCRYPTION_FAILED');
        const status = sender === 'SELLER' ? 'RESPONDED' : 'NEW';
        await db.prepare(`UPDATE marketplace_enquiries SET status=?,record_json=?,updated_at=?
          WHERE enquiry_id=? AND (seller_hash=? OR buyer_hash=?)`)
          .bind(status,next,now(),enquiryId,hash,hash).run();
        const otherActorId = sender === 'BUYER' ? null : record.buyerActorId;
        let recipientActorId = otherActorId;
        if (sender === 'BUYER') {
          const listing = await db.prepare(`SELECT record_json FROM marketplace_listings WHERE listing_id=?`).bind(row.listing_id).first();
          const seller = listing ? await unseal(listing.record_json,encryptionSecret,'marketplace:list:'+row.listing_id) : null;
          recipientActorId = seller?.actorId || null;
        }
        return { ok:true, enquiryId, sender, recipientActorId, status };
      } catch {
        return fail('MARKETPLACE_MESSAGE_SAVE_FAILED');
      }
    },

    async listBuyerEnquiries({ actorId } = {}) {
      if (!validActor(actorId)) return fail('MARKETPLACE_ACTOR_INVALID');
      const hash = await actorHash(actorId, encryptionSecret);
      try {
        const result = await db.prepare(`SELECT enquiry_id,listing_id,status,record_json,created_at
          FROM marketplace_enquiries WHERE buyer_hash=? ORDER BY created_at DESC LIMIT 50`).bind(hash).all();
        const enquiries = [];
        for (const row of result.results || []) {
          const record = await unseal(row.record_json,encryptionSecret,'marketplace:enquiry:'+row.enquiry_id);
          if (!record) return fail('MARKETPLACE_ENQUIRY_DECRYPTION_FAILED');
          enquiries.push({ enquiryId:row.enquiry_id,listingId:row.listing_id,status:row.status,
            listingTitle:record.listingTitle,message:record.message,reply:record.reply,createdAt:row.created_at });
        }
        return { ok: true, enquiries };
      } catch {
        return fail('MARKETPLACE_BUYER_INBOX_UNAVAILABLE');
      }
    }
  });
}
