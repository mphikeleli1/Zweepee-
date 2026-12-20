-- First-party mrAI marketplace listings and private buyer/seller enquiries.
-- Public listing fields are searchable; personal contact details stay encrypted.
CREATE TABLE IF NOT EXISTS marketplace_listings (
  listing_id TEXT PRIMARY KEY,
  seller_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','SOLD','WITHDRAWN','REMOVED')),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  condition_label TEXT NOT NULL,
  price_cents INTEGER NOT NULL CHECK (price_cents >= 0),
  suburb TEXT NOT NULL,
  description TEXT NOT NULL,
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  CHECK (length(listing_id) BETWEEN 1 AND 128),
  CHECK (length(title) BETWEEN 1 AND 160),
  CHECK (length(category) BETWEEN 1 AND 80),
  CHECK (length(suburb) BETWEEN 1 AND 100)
);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_active_recent
  ON marketplace_listings(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_seller
  ON marketplace_listings(seller_hash, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_listings_category_price
  ON marketplace_listings(status, category, price_cents);

CREATE TABLE IF NOT EXISTS marketplace_enquiries (
  enquiry_id TEXT PRIMARY KEY,
  listing_id TEXT NOT NULL REFERENCES marketplace_listings(listing_id),
  seller_hash TEXT NOT NULL,
  buyer_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('NEW','RESPONDED','CLOSED')),
  inbound_event_id TEXT,
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (length(enquiry_id) BETWEEN 1 AND 128),
  CHECK (seller_hash <> buyer_hash)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_enquiry_event
  ON marketplace_enquiries(buyer_hash, inbound_event_id)
  WHERE inbound_event_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_marketplace_enquiries_seller
  ON marketplace_enquiries(seller_hash, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_marketplace_enquiries_buyer
  ON marketplace_enquiries(buyer_hash, created_at DESC);
