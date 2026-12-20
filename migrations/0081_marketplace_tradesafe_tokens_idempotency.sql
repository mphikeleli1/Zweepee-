-- TradeSafe party-token references and checkout idempotency for the marketplace.
-- Personal and banking data remain with TradeSafe; mrAI stores opaque provider tokens only.
CREATE TABLE IF NOT EXISTS marketplace_tradesafe_party_tokens (
  actor_hash TEXT NOT NULL,
  party_role TEXT NOT NULL CHECK (party_role IN ('BUYER','SELLER')),
  tradesafe_token_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REPLACED','REVOKED')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (actor_hash, party_role)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_tradesafe_party_token
  ON marketplace_tradesafe_party_tokens(tradesafe_token_id);

ALTER TABLE marketplace_transactions ADD COLUMN inbound_event_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_transaction_inbound_event
  ON marketplace_transactions(buyer_hash, inbound_event_id)
  WHERE inbound_event_id IS NOT NULL;
