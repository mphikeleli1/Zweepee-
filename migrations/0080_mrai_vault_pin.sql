-- Six-digit PIN verifier and short-lived one-use challenge/session records
-- for the encrypted user-owned mrAI Vault. Never store raw PINs or actor IDs.
CREATE TABLE IF NOT EXISTS mrai_vault_pin (
  owner_key TEXT PRIMARY KEY,
  salt TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  iterations INTEGER NOT NULL CHECK (iterations >= 310000),
  failed_attempts INTEGER NOT NULL DEFAULT 0 CHECK (failed_attempts BETWEEN 0 AND 4),
  locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mrai_vault_pin_challenges (
  token_hash TEXT PRIMARY KEY,
  owner_key TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('SETUP','UNLOCK')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mrai_vault_pin_challenges_expiry
  ON mrai_vault_pin_challenges(expires_at);

CREATE TABLE IF NOT EXISTS mrai_vault_pin_sessions (
  owner_key TEXT PRIMARY KEY,
  unlocked_until INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
