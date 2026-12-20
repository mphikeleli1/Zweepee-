-- One-time TradeSafe token onboarding sessions. No personal or banking data is stored here.
CREATE TABLE IF NOT EXISTS marketplace_tradesafe_onboarding_sessions (
  token_hash TEXT PRIMARY KEY,
  actor_hash TEXT NOT NULL,
  party_role TEXT NOT NULL CHECK (party_role IN ('BUYER','SELLER')),
  status TEXT NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE','PROCESSING','COMPLETED','FAILED','EXPIRED')),
  expires_at INTEGER NOT NULL,
  provider_token_id TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  completed_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_marketplace_tradesafe_onboarding_expiry
  ON marketplace_tradesafe_onboarding_sessions(status,expires_at);
