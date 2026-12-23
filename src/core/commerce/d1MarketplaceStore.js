import { normaliseLocality, locationComponents } from '../location/localityMatching.js';

const fail = (code) => ({ ok: false, code });
const validId = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{2,159}$/.test(v);
const clean = (v, max = 500) => typeof v === 'string' ? v.trim().replace(/\\s+/g, ' ').slice(0, max) : '';
const money = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return Math.round(v * 100);
  const s = String(v || '').replace(/,/g, '').match(/(?:R\\s*)?([0-9]+(?:\\.[0-9]{1,2})?)/i);
  return s ? Math.round(Number(s[1]) * 100) : NaN;
};
const tokens = (v) => [...new Set(normaliseLocality(v).split(' ').filter(x => x.length > 1))];
const publicEnquiry = (row, actorId) => row ? ({
  enquiryId: row.enquiry_id,
  listingId: row.listing_id,
  participantRole: row.buyer_actor_id === actorId ? 'BUYER' : 'SELLER',
  status: row.status,
  initialMessage: row.buyer_message,
  sellerContactShared: row.seller_contact_shared === 1,
  version: row.version,
  createdAt: row.created_at,
  updatedAt: row.updated_at
}) : null;

export function createD1MarketplaceStore(db, approvalStore) {
  if (!db || typeof db.prepare !== 'function' || typeof db.batch !== 'function') {
    throw new TypeError('Isolated Core D1 marketplace database is required');
  }
  return Object.freeze({
    async createSellerDraft({ actorId, taskId, item, description = '', condition, price, locality, category = 'general' }, now = Date.now()) {
      const amount = money(price);
      const title = clean(item, 180), place = clean(locality, 160);
      if (!validId(actorId) || !validId(taskId) || !title || !clean(condition, 120) ||
          !Number.isSafeInteger(amount) || amount <= 0 || !place || !Number.isSafeInteger(now)) return fail('MARKETPLACE_SELLER_DRAFT_INVALID');
      const listingId = 'mpl-' + crypto.randomUUID();
      try {
        await db.prepare(`INSERT OR IGNORE INTO core_v2_marketplace_listings
          (listing_id,seller_actor_id,source_task_id,item_name,description,condition_label,
           asking_price_cents,currency,locality,locality_key,category,status,seller_contact_consent,
           version,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,'ZAR',?,?,?,'DRAFT',0,1,?,?)`)
          .bind(listingId,actorId,taskId,title,clean(description,2000),clean(condition,120),
            amount,place,normaliseLocality(place),clean(category,80).toLowerCase() || 'general',now,now).run();
        const row = await db.prepare('SELECT * FROM core_v2_marketplace_listings WHERE seller_actor_id=? AND source_task_id=? LIMIT 1')
          .bind(actorId,taskId).first();
        if (!row) return fail('MARKETPLACE_SELLER_DRAFT_PERSISTENCE_FAILED');
        return { ok:true, listing:row, replay:row.listing_id !== listingId };
      } catch (_) { return fail('MARKETPLACE_SELLER_DRAFT_PERSISTENCE_FAILED'); }
    },

    async createBuyerRequest({ actorId, taskId, itemQuery, condition, budget, locality }, now = Date.now()) {
      const amount = money(budget), query = clean(itemQuery,300), place = clean(locality,160);
      if (!validId(actorId) || !validId(taskId) || !query || !clean(condition,120) ||
          !Number.isSafeInteger(amount) || amount <= 0 || !place || !Number.isSafeInteger(now)) return fail('MARKETPLACE_BUYER_REQUEST_INVALID');
      const requestId = 'mbr-' + crypto.randomUUID();
      try {
        await db.prepare(`INSERT OR IGNORE INTO core_v2_marketplace_buyer_requests
          (request_id,buyer_actor_id,source_task_id,item_query,acceptable_condition,max_budget_cents,
           currency,locality,locality_key,status,version,created_at,updated_at)
          VALUES (?,?,?,?,?,?,'ZAR',?,?,'OPEN',1,?,?)`)
          .bind(requestId,actorId,taskId,query,clean(condition,120),amount,place,normaliseLocality(place),now,now).run();
        const row = await db.prepare('SELECT * FROM core_v2_marketplace_buyer_requests WHERE buyer_actor_id=? AND source_task_id=? LIMIT 1')
          .bind(actorId,taskId).first();
        return row ? {ok:true,request:row,replay:row.request_id !== requestId} : fail('MARKETPLACE_BUYER_REQUEST_PERSISTENCE_FAILED');
      } catch (_) { return fail('MARKETPLACE_BUYER_REQUEST_PERSISTENCE_FAILED'); }
    },

    async publishListing({ actorId, listingId, expectedVersion, approvalId, sellerContactConsent }, now = Date.now()) {
      if (!validId(actorId) || !validId(listingId) || !Number.isSafeInteger(expectedVersion) ||
          !validId(approvalId) || sellerContactConsent !== false || !approvalStore ||
          typeof approvalStore.get !== 'function') return fail('MARKETPLACE_PUBLICATION_APPROVAL_REQUIRED');
      const current = await db.prepare('SELECT * FROM core_v2_marketplace_listings WHERE seller_actor_id=? AND listing_id=? LIMIT 1')
        .bind(actorId,listingId).first();
      if (!current) return fail('MARKETPLACE_LISTING_NOT_FOUND');
      if (current.status === 'PUBLISHED') return {ok:true,listing:current,replay:true};
      if (current.status !== 'DRAFT' || current.version !== expectedVersion) return fail('MARKETPLACE_LISTING_VERSION_CONFLICT');
      const approval = await approvalStore.get(actorId,approvalId);
      const expectedAction = 'MARKETPLACE:LISTING:PUBLISH';
      const expectedTarget = JSON.stringify({ provider: 'MARKETPLACE', domain: 'LISTING', accountId: listingId });
      if (!approval || approval.status !== 'CONSUMED' || approval.taskId !== current.source_task_id ||
          approval.actionId !== expectedAction || approval.targetRef !== expectedTarget ||
          approval.stateVersion !== current.version || !Number.isSafeInteger(approval.consumedAt) ||
          approval.consumedAt > now || approval.expiresAt <= now) return fail('MARKETPLACE_PUBLICATION_APPROVAL_MISMATCH');
      const saved = await db.prepare(`UPDATE core_v2_marketplace_listings
        SET status='PUBLISHED',seller_contact_consent=0,publication_approval_id=?,
          publication_approval_action_id=?,version=version+1,published_at=?,updated_at=?,
          expires_at=?
        WHERE listing_id=? AND seller_actor_id=? AND status='DRAFT' AND version=?`)
        .bind(approvalId,expectedAction,now,now,now + 90*24*60*60*1000,listingId,actorId,expectedVersion).run();
      if (Number(saved?.meta?.changes || 0) !== 1) return fail('MARKETPLACE_LISTING_VERSION_CONFLICT');
      return this.getOwnedListing(actorId,listingId);
    },

    async getOwnedListing(actorId, listingId) {
      if (!validId(actorId) || !validId(listingId)) return fail('MARKETPLACE_LISTING_IDENTITY_INVALID');
      const listing = await db.prepare('SELECT * FROM core_v2_marketplace_listings WHERE seller_actor_id=? AND listing_id=? LIMIT 1')
        .bind(actorId,listingId).first();
      return listing ? {ok:true,listing} : fail('MARKETPLACE_LISTING_NOT_FOUND');
    },

    async bindPublicationApproval({ actorId, listingId, expectedVersion, previousApprovalId = null, approvalId, actionId }) {
      if (!validId(actorId) || !validId(listingId) || !Number.isSafeInteger(expectedVersion) ||
          !validId(approvalId) || actionId !== 'MARKETPLACE:LISTING:PUBLISH' ||
          (previousApprovalId !== null && !validId(previousApprovalId))) return fail('MARKETPLACE_APPROVAL_BINDING_INVALID');
      const saved = await db.prepare(`UPDATE core_v2_marketplace_listings
        SET publication_approval_id=?,publication_approval_action_id=?
        WHERE seller_actor_id=? AND listing_id=? AND status='DRAFT' AND version=?
          AND COALESCE(publication_approval_id,'')=?`)
        .bind(approvalId,actionId,actorId,listingId,expectedVersion,previousApprovalId || '').run();
      return Number(saved?.meta?.changes || 0) === 1
        ? {ok:true,approvalId}
        : fail('MARKETPLACE_APPROVAL_BINDING_CONFLICT');
    },

    async setPublishedListingStatus({ actorId, listingId, status }, now = Date.now()) {
      if (!validId(actorId) || !validId(listingId) || !['WITHDRAWN','SOLD'].includes(status) ||
          !Number.isSafeInteger(now)) return fail('MARKETPLACE_LISTING_STATUS_INVALID');
      const result = await db.prepare(`UPDATE core_v2_marketplace_listings
        SET status=?,version=version+1,updated_at=?
        WHERE seller_actor_id=? AND listing_id=? AND status='PUBLISHED'`)
        .bind(status,now,actorId,listingId).run();
      if (Number(result?.meta?.changes || 0) !== 1) return fail('MARKETPLACE_LISTING_STATUS_CONFLICT');
      return this.getOwnedListing(actorId,listingId);
    },

    async withdrawListing({ actorId, listingId, expectedVersion }, now = Date.now()) {
      if (!validId(actorId) || !validId(listingId) || !Number.isSafeInteger(expectedVersion)) return fail('MARKETPLACE_LISTING_WITHDRAWAL_INVALID');
      const result = await db.prepare(`UPDATE core_v2_marketplace_listings
        SET status='WITHDRAWN',version=version+1,updated_at=?
        WHERE seller_actor_id=? AND listing_id=? AND status='PUBLISHED' AND version=?`)
        .bind(now,actorId,listingId,expectedVersion).run();
      if (Number(result?.meta?.changes || 0) !== 1) return fail('MARKETPLACE_LISTING_WITHDRAWAL_CONFLICT');
      return this.getOwnedListing(actorId,listingId);
    },

    async setEnquiryStatus({ actorId, enquiryId, expectedVersion, status }, now = Date.now()) {
      if (!validId(actorId) || !validId(enquiryId) || !Number.isSafeInteger(expectedVersion) ||
          !['ACCEPTED','DECLINED','CLOSED'].includes(status)) return fail('MARKETPLACE_ENQUIRY_TRANSITION_INVALID');
      const current = await db.prepare('SELECT * FROM core_v2_marketplace_enquiries WHERE enquiry_id=? LIMIT 1')
        .bind(enquiryId).first();
      if (!current || ![current.buyer_actor_id,current.seller_actor_id].includes(actorId)) return fail('MARKETPLACE_ENQUIRY_ACCESS_DENIED');
      if (current.version !== expectedVersion || current.status !== 'OPEN' ||
          (['ACCEPTED','DECLINED'].includes(status) && actorId !== current.seller_actor_id)) return fail('MARKETPLACE_ENQUIRY_TRANSITION_REJECTED');
      const result = await db.prepare(`UPDATE core_v2_marketplace_enquiries
        SET status=?,version=version+1,updated_at=?
        WHERE enquiry_id=? AND version=? AND status='OPEN'`)
        .bind(status,now,enquiryId,expectedVersion).run();
      if (Number(result?.meta?.changes || 0) !== 1) return fail('MARKETPLACE_ENQUIRY_VERSION_CONFLICT');
      const saved = await db.prepare('SELECT * FROM core_v2_marketplace_enquiries WHERE enquiry_id=? LIMIT 1').bind(enquiryId).first();
      return saved ? {ok:true,enquiry:publicEnquiry(saved,actorId)} : fail('MARKETPLACE_ENQUIRY_LOOKUP_FAILED');
    },

    async searchPublished({ query, locality, category = null, maxPrice = null, limit = 20, cursor = null } = {}, now = Date.now()) {
      const words = tokens(query);
      const place = normaliseLocality(locality);
      if (!words.length || !place || !Number.isSafeInteger(limit) || limit < 1 || limit > 50 ||
          (maxPrice !== null && (!Number.isSafeInteger(money(maxPrice)) || money(maxPrice) <= 0))) {
        return fail('MARKETPLACE_SEARCH_INPUT_INVALID');
      }
      const components = locationComponents(locality);
      if (!components.length) return fail('MARKETPLACE_SEARCH_LOCATION_REQUIRED');
      const clauses = ["status='PUBLISHED'","expires_at>?","locality_key LIKE ?"];
      const values = [now,'%' + components[0] + '%'];
      if (category) { clauses.push('category=?'); values.push(clean(category,80).toLowerCase()); }
      if (maxPrice !== null) { clauses.push('asking_price_cents<=?'); values.push(money(maxPrice)); }
      if (cursor) {
        if (!Number.isSafeInteger(cursor.updatedAt) || !validId(cursor.listingId)) return fail('MARKETPLACE_SEARCH_CURSOR_INVALID');
        clauses.push('(updated_at<? OR (updated_at=? AND listing_id>?))');
        values.push(cursor.updatedAt,cursor.updatedAt,cursor.listingId);
      }
      values.push(Math.min(250,limit*10));
      try {
        const rows = await db.prepare(`SELECT listing_id,item_name,description,condition_label,
          asking_price_cents,currency,locality,category,updated_at,expires_at
          FROM core_v2_marketplace_listings WHERE ${clauses.join(' AND ')}
          ORDER BY updated_at DESC,listing_id ASC LIMIT ?`).bind(...values).all();
        const ranked = (rows?.results || []).map(row => {
          const haystack = tokens(row.item_name + ' ' + row.description + ' ' + row.category);
          const hits = words.filter(word => haystack.some(token => token === word || token.startsWith(word) || word.startsWith(token))).length;
          return {...row, relevance: hits / words.length};
        }).filter(row => row.relevance > 0)
          .sort((a,b) => b.relevance-a.relevance || b.updated_at-a.updated_at || a.listing_id.localeCompare(b.listing_id))
          .slice(0,limit);
        const last = ranked[ranked.length-1];
        return {ok:true,results:ranked,nextCursor:ranked.length===limit && last ? {updatedAt:last.updated_at,listingId:last.listing_id} : null};
      } catch (_) { return fail('MARKETPLACE_SEARCH_UNAVAILABLE'); }
    },

    async createEnquiry({ buyerActorId, listingId, message }, now = Date.now()) {
      if (!validId(buyerActorId) || !validId(listingId) || clean(message,2000).length < 3) return fail('MARKETPLACE_ENQUIRY_INPUT_INVALID');
      const listing = await db.prepare(`SELECT listing_id,seller_actor_id,item_name,status,expires_at
        FROM core_v2_marketplace_listings WHERE listing_id=? LIMIT 1`).bind(listingId).first();
      if (!listing || listing.status !== 'PUBLISHED' || listing.expires_at <= now) return fail('MARKETPLACE_LISTING_NOT_AVAILABLE');
      if (listing.seller_actor_id === buyerActorId) return fail('MARKETPLACE_SELF_ENQUIRY_REJECTED');
      const enquiryId = 'men-' + crypto.randomUUID();
      try {
        await db.prepare(`INSERT OR IGNORE INTO core_v2_marketplace_enquiries
          (enquiry_id,listing_id,buyer_actor_id,seller_actor_id,status,buyer_message,created_at,updated_at)
          VALUES (?,?,?,?,'OPEN',?,?,?)`).bind(enquiryId,listingId,buyerActorId,listing.seller_actor_id,clean(message,2000),now,now).run();
        const row = await db.prepare('SELECT * FROM core_v2_marketplace_enquiries WHERE listing_id=? AND buyer_actor_id=? LIMIT 1')
          .bind(listingId,buyerActorId).first();
        return row ? {
          ok:true,enquiry:publicEnquiry(row,buyerActorId),replay:row.enquiry_id !== enquiryId,
          notificationRecipientActorId:listing.seller_actor_id,
          listingTitle:listing.item_name
        } : fail('MARKETPLACE_ENQUIRY_PERSISTENCE_FAILED');
      } catch (_) { return fail('MARKETPLACE_ENQUIRY_PERSISTENCE_FAILED'); }
    },

    async sendEnquiryMessage({ actorId, enquiryId, message, idempotencyKey, requiredRole = null }, now = Date.now()) {
      const body = clean(message,2000);
      if (!validId(actorId) || !validId(enquiryId) || body.length < 1 || !validId(idempotencyKey) ||
          (requiredRole !== null && !['BUYER','SELLER'].includes(requiredRole))) return fail('MARKETPLACE_MESSAGE_INPUT_INVALID');
      const enquiry = await db.prepare('SELECT * FROM core_v2_marketplace_enquiries WHERE enquiry_id=? LIMIT 1')
        .bind(enquiryId).first();
      if (!enquiry || ![enquiry.buyer_actor_id,enquiry.seller_actor_id].includes(actorId) || enquiry.status !== 'OPEN' ||
          (requiredRole === 'SELLER' && enquiry.seller_actor_id !== actorId) ||
          (requiredRole === 'BUYER' && enquiry.buyer_actor_id !== actorId)) {
        return fail('MARKETPLACE_ENQUIRY_ACCESS_DENIED');
      }
      const messageId = 'mem-' + crypto.randomUUID();
      try {
        await db.prepare(`INSERT OR IGNORE INTO core_v2_marketplace_messages
          (message_id,enquiry_id,sender_actor_id,body,idempotency_key,created_at)
          VALUES (?,?,?,?,?,?)`).bind(messageId,enquiryId,actorId,body,idempotencyKey,now).run();
        const saved = await db.prepare('SELECT * FROM core_v2_marketplace_messages WHERE sender_actor_id=? AND idempotency_key=? LIMIT 1')
          .bind(actorId,idempotencyKey).first();
        return saved ? {
          ok:true,message:{messageId:saved.message_id,enquiryId:saved.enquiry_id,senderRole:saved.sender_actor_id===enquiry.buyer_actor_id?'BUYER':'SELLER',body:saved.body,createdAt:saved.created_at},
          replay:saved.message_id !== messageId,
          notificationRecipientActorId:saved.sender_actor_id===enquiry.buyer_actor_id?enquiry.seller_actor_id:enquiry.buyer_actor_id,
          notificationRecipientRole:saved.sender_actor_id===enquiry.buyer_actor_id?'SELLER':'BUYER'
        } : fail('MARKETPLACE_MESSAGE_PERSISTENCE_FAILED');
      } catch (_) { return fail('MARKETPLACE_MESSAGE_PERSISTENCE_FAILED'); }
    },

    async listEnquiries(actorId, limit = 50) {
      if (!validId(actorId) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) return fail('MARKETPLACE_ENQUIRY_QUERY_INVALID');
      try {
        const rows = await db.prepare(`SELECT * FROM core_v2_marketplace_enquiries
          WHERE buyer_actor_id=? OR seller_actor_id=? ORDER BY updated_at DESC LIMIT ?`)
          .bind(actorId,actorId,limit).all();
        return {ok:true,enquiries:(rows?.results || []).map(row => publicEnquiry(row,actorId))};
      } catch (_) { return fail('MARKETPLACE_ENQUIRY_LOOKUP_FAILED'); }
    },

    async getEnquiryConversation(actorId, enquiryId, limit = 100) {
      if (!validId(actorId) || !validId(enquiryId) || !Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
        return fail('MARKETPLACE_CONVERSATION_QUERY_INVALID');
      }
      try {
        const enquiry = await db.prepare('SELECT * FROM core_v2_marketplace_enquiries WHERE enquiry_id=? LIMIT 1')
          .bind(enquiryId).first();
        if (!enquiry || ![enquiry.buyer_actor_id,enquiry.seller_actor_id].includes(actorId)) {
          return fail('MARKETPLACE_ENQUIRY_ACCESS_DENIED');
        }
        const rows = await db.prepare(`SELECT message_id,sender_actor_id,body,created_at
          FROM core_v2_marketplace_messages WHERE enquiry_id=?
          ORDER BY created_at ASC,message_id ASC LIMIT ?`)
          .bind(enquiryId,limit).all();
        return {
          ok:true,
          enquiry:publicEnquiry(enquiry,actorId),
          messages:(rows?.results || []).map(row => ({
            messageId:row.message_id,
            senderRole:row.sender_actor_id===enquiry.buyer_actor_id?'BUYER':'SELLER',
            body:row.body,
            createdAt:row.created_at
          }))
        };
      } catch (_) { return fail('MARKETPLACE_CONVERSATION_LOOKUP_FAILED'); }
    }
  });
}
