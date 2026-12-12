-- One durable, cross-capability approval reservation per WhatsApp actor.
-- The row is a lock, not an approval by itself: each capability must still validate
-- its own exact preview/resource and consume this matching reservation before execution.
CREATE TABLE IF NOT EXISTS mrai_action_approval_locks (
  user_id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL CHECK (domain IN ('SENTINEL', 'UNIVERSAL_EXECUTION', 'EMPLOYMENT_APPLICATION')),
  action TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mrai_action_approval_expiry
  ON mrai_action_approval_locks(expires_at);
CREATE INDEX IF NOT EXISTS idx_mrai_action_approval_domain
  ON mrai_action_approval_locks(domain, resource_id);
