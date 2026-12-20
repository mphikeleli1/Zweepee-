-- Full mrAI Marketplace transaction foundation.
-- TradeSafe remains the sole escrow/payment custodian; these tables mirror references and lifecycle evidence only.
ALTER TABLE marketplace_listings ADD COLUMN seller_type TEXT NOT NULL DEFAULT 'INDIVIDUAL'
  CHECK (seller_type IN ('INDIVIDUAL','BUSINESS'));
ALTER TABLE marketplace_listings ADD COLUMN province TEXT NOT NULL DEFAULT '';
ALTER TABLE marketplace_listings ADD COLUMN city TEXT NOT NULL DEFAULT '';
ALTER TABLE marketplace_listings ADD COLUMN country TEXT NOT NULL DEFAULT 'South Africa';
ALTER TABLE marketplace_listings ADD COLUMN media_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS marketplace_seller_profiles (
  seller_hash TEXT PRIMARY KEY,
  seller_type TEXT NOT NULL CHECK (seller_type IN ('INDIVIDUAL','BUSINESS')),
  display_name TEXT NOT NULL,
  tradesafe_token_id TEXT,
  profile_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED','CLOSED')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_seller_tradesafe_token
  ON marketplace_seller_profiles(tradesafe_token_id) WHERE tradesafe_token_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS marketplace_courier_quotes (
  quote_id TEXT PRIMARY KEY,
  transaction_id TEXT,
  provider_id TEXT NOT NULL,
  provider_name TEXT NOT NULL,
  provider_quote_ref TEXT NOT NULL,
  base_price_cents INTEGER NOT NULL CHECK (base_price_cents > 0),
  markup_cents INTEGER NOT NULL CHECK (markup_cents >= 0),
  customer_price_cents INTEGER NOT NULL CHECK (customer_price_cents = base_price_cents + markup_cents),
  currency TEXT NOT NULL DEFAULT 'ZAR' CHECK (currency = 'ZAR'),
  service_level TEXT NOT NULL,
  eta_minutes INTEGER,
  expires_at INTEGER NOT NULL,
  quote_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketplace_courier_quotes_expiry
  ON marketplace_courier_quotes(expires_at);

CREATE TABLE IF NOT EXISTS marketplace_transactions (
  transaction_id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES marketplace_listings(listing_id),
  buyer_hash TEXT NOT NULL,
  seller_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN (
    'AWAITING_ACCEPTANCE','ESCROW_SETUP','AWAITING_PAYMENT','FUNDS_RECEIVED',
    'COURIER_BOOKING','DISPATCHED','DELIVERED','INSPECTION','ACCEPTED',
    'DISPUTED','REFUND_PENDING','REFUNDED','COMPLETED','CANCELLED','EXPIRED'
  )),
  tradesafe_transaction_id TEXT UNIQUE,
  tradesafe_reference TEXT,
  tradesafe_payment_url TEXT,
  courier_quote_id TEXT REFERENCES marketplace_courier_quotes(quote_id),
  courier_booking_id TEXT,
  courier_tracking_url TEXT,
  sale_price_cents INTEGER NOT NULL CHECK (sale_price_cents > 0),
  courier_base_cents INTEGER NOT NULL CHECK (courier_base_cents > 0),
  courier_markup_cents INTEGER NOT NULL CHECK (courier_markup_cents >= 0),
  courier_total_cents INTEGER NOT NULL CHECK (courier_total_cents = courier_base_cents + courier_markup_cents),
  inspection_days INTEGER NOT NULL CHECK (inspection_days BETWEEN 1 AND 30),
  chat_expires_at INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (buyer_hash <> seller_hash)
);
CREATE INDEX IF NOT EXISTS idx_marketplace_transactions_buyer
  ON marketplace_transactions(buyer_hash, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_transactions_seller
  ON marketplace_transactions(seller_hash, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_transactions_status
  ON marketplace_transactions(status, updated_at);

CREATE TABLE IF NOT EXISTS marketplace_transaction_events (
  event_id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL REFERENCES marketplace_transactions(transaction_id),
  event_type TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('MRAI','TRADESAFE','COURIER','BUYER','SELLER','SYSTEM')),
  source_event_id TEXT,
  actor_hash TEXT,
  event_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_transaction_provider_event
  ON marketplace_transaction_events(source, source_event_id)
  WHERE source_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_marketplace_transaction_events
  ON marketplace_transaction_events(transaction_id, created_at);

CREATE TABLE IF NOT EXISTS marketplace_transaction_chats (
  chat_id TEXT PRIMARY KEY,
  transaction_id TEXT NOT NULL UNIQUE REFERENCES marketplace_transactions(transaction_id),
  status TEXT NOT NULL CHECK (status IN ('OPEN','CLOSED','PURGED')),
  expires_at INTEGER NOT NULL,
  closed_at INTEGER,
  purged_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS marketplace_chat_messages (
  message_id TEXT PRIMARY KEY,
  chat_id TEXT NOT NULL REFERENCES marketplace_transaction_chats(chat_id),
  sender_hash TEXT NOT NULL,
  inbound_event_id TEXT,
  message_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  purge_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_chat_inbound_event
  ON marketplace_chat_messages(sender_hash, inbound_event_id)
  WHERE inbound_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_marketplace_chat_messages_expiry
  ON marketplace_chat_messages(purge_at);
CREATE INDEX IF NOT EXISTS idx_marketplace_chat_messages_chat
  ON marketplace_chat_messages(chat_id, created_at);

CREATE TABLE IF NOT EXISTS marketplace_promotions (
  promotion_id TEXT PRIMARY KEY,
  listing_id TEXT REFERENCES marketplace_listings(listing_id),
  seller_hash TEXT NOT NULL,
  promotion_type TEXT NOT NULL CHECK (promotion_type IN ('BOOST','FEATURED','LOCAL','CATEGORY','BUSINESS')),
  status TEXT NOT NULL CHECK (status IN ('PENDING_PAYMENT','SCHEDULED','ACTIVE','COMPLETED','CANCELLED','REFUNDED')),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payment_reference TEXT,
  promotion_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS idx_marketplace_promotions_active
  ON marketplace_promotions(status, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS idx_marketplace_promotions_seller
  ON marketplace_promotions(seller_hash, created_at DESC);
