-- PIN verifier for the user-owned mrAI Vault. Never store the PIN itself.
-- The PIN is a six-digit convenience gate; it is not a replacement for WhatsApp
-- account security, device security, consent, or step-up approval for sharing.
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
