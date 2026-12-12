-- One durable, cross-capability approval reservation per WhatsApp actor.
-- Each capability must still validate its own exact preview/resource and consume
-- this matching reservation before execution.
-- Old Sentinel rows predate action IDs and cannot be safely bound to this ledger;
-- invalidate them so the user must request a fresh, explicitly previewed approval.
DELETE FROM sentinel_approvals;
CREATE TABLE IF NOT EXISTS mrai_action_approval_locks (
  user_id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL CHECK (domain IN ('SENTINEL', 'UNIVERSAL_EXECUTION', 'EMPLOYMENT_APPLICATION', 'OFFICIAL_SUBMISSION', 'RESTAURANT_MENU')),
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
