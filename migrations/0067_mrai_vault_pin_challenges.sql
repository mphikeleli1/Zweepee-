-- Short-lived one-use tokens keep Vault PIN entry out of WhatsApp chat history.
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
