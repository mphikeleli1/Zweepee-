-- Prevent two buyers from purchasing the same listing while TradeSafe checkout is in progress.
-- Reservations are temporary until escrow completes, is cancelled, or is refunded.
CREATE TABLE IF NOT EXISTS marketplace_listing_reservations (
  listing_id TEXT PRIMARY KEY REFERENCES marketplace_listings(listing_id),
  transaction_id TEXT NOT NULL UNIQUE,
  buyer_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_marketplace_listing_reservations_expiry
  ON marketplace_listing_reservations(expires_at);
