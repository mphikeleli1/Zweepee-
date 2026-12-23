-- Core D1: actor-owned Marketplace listings, buyer requests, enquiries and messages.
-- No payment custody or automatic contact disclosure is represented here.
CREATE TABLE IF NOT EXISTS core_v2_marketplace_listings (
  listing_id TEXT PRIMARY KEY,
  seller_actor_id TEXT NOT NULL,
  source_task_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  description TEXT NOT NULL,
  condition_label TEXT NOT NULL,
  asking_price_cents INTEGER NOT NULL CHECK (asking_price_cents > 0),
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  locality TEXT NOT NULL,
  locality_key TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFT','PUBLISHED','WITHDRAWN','SOLD')),
  seller_contact_consent INTEGER NOT NULL CHECK (seller_contact_consent IN (0,1)),
  publication_approval_id TEXT,
  publication_approval_action_id TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  published_at INTEGER,
  expires_at INTEGER,
  UNIQUE (seller_actor_id, source_task_id)
);
CREATE INDEX IF NOT EXISTS idx_core_marketplace_public_search
  ON core_v2_marketplace_listings(status, category, locality_key, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_marketplace_seller
  ON core_v2_marketplace_listings(seller_actor_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v2_marketplace_buyer_requests (
  request_id TEXT PRIMARY KEY,
  buyer_actor_id TEXT NOT NULL,
  source_task_id TEXT NOT NULL,
  item_query TEXT NOT NULL,
  acceptable_condition TEXT NOT NULL,
  max_budget_cents INTEGER NOT NULL CHECK (max_budget_cents > 0),
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  locality TEXT NOT NULL,
  locality_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('OPEN','CLOSED','CANCELLED')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (buyer_actor_id, source_task_id)
);
CREATE INDEX IF NOT EXISTS idx_core_marketplace_buyer_requests
  ON core_v2_marketplace_buyer_requests(status, locality_key, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v2_marketplace_enquiries (
  enquiry_id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL,
  buyer_actor_id TEXT NOT NULL,
  seller_actor_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('OPEN','ACCEPTED','DECLINED','CLOSED')),
  buyer_message TEXT NOT NULL,
  seller_contact_shared INTEGER NOT NULL DEFAULT 0 CHECK (seller_contact_shared IN (0,1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (listing_id) REFERENCES core_v2_marketplace_listings(listing_id),
  UNIQUE (listing_id, buyer_actor_id)
);
CREATE INDEX IF NOT EXISTS idx_core_marketplace_enquiries_seller
  ON core_v2_marketplace_enquiries(seller_actor_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_marketplace_enquiries_buyer
  ON core_v2_marketplace_enquiries(buyer_actor_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v2_marketplace_messages (
  message_id TEXT PRIMARY KEY,
  enquiry_id TEXT NOT NULL,
  sender_actor_id TEXT NOT NULL,
  body TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (enquiry_id) REFERENCES core_v2_marketplace_enquiries(enquiry_id),
  UNIQUE (sender_actor_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_core_marketplace_messages_enquiry
  ON core_v2_marketplace_messages(enquiry_id, created_at ASC);
