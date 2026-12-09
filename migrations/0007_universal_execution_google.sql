-- mrAI universal execution and Google Workspace account storage.
-- Apply with: wrangler d1 execute myai-v25-db --remote --file=./migrations/0007_universal_execution_google.sql

CREATE TABLE IF NOT EXISTS mrai_executions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  domain TEXT NOT NULL,
  action TEXT NOT NULL,
  account_id TEXT,
  state TEXT NOT NULL CHECK (state IN ('PREPARED','APPROVED','SUBMITTED','SUCCEEDED','FAILED','UNKNOWN')),
  preview_version INTEGER NOT NULL DEFAULT 1,
  preview_json TEXT NOT NULL,
  operation_json TEXT NOT NULL,
  submission_json TEXT,
  evidence_json TEXT,
  error_code TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  approved_at TEXT,
  submitted_at TEXT,
  verified_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_mrai_executions_user_created
  ON mrai_executions(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS mrai_google_oauth_states (
  state TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  return_to TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mrai_google_oauth_expiry
  ON mrai_google_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS mrai_google_accounts (
  user_id TEXT NOT NULL,
  email TEXT NOT NULL,
  encrypted_tokens TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(user_id,email)
);
