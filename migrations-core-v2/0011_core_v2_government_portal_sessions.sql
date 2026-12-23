-- Encrypted, actor/task-bound short-lived Browser Run portal sessions.
-- Apply only to the dedicated CORE_DB, after the existing Core V2 chain.
CREATE TABLE IF NOT EXISTS core_v2_government_portal_sessions (
  session_record_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  destination TEXT NOT NULL,
  secret_ciphertext TEXT,
  expires_at INTEGER NOT NULL,
  live_view_expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','REVOKED','EXPIRED')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoke_reason TEXT
);
CREATE INDEX IF NOT EXISTS idx_core_v2_gov_portal_sessions_owner_task
  ON core_v2_government_portal_sessions(actor_id, task_id, status, expires_at);
