-- Immutable terminal records prevent any consumed, declined, released or
-- expired approval ID from ever being reserved again.
CREATE TABLE IF NOT EXISTS mrai_action_approval_tombstones (
  approval_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('SENTINEL', 'UNIVERSAL_EXECUTION', 'EMPLOYMENT_APPLICATION', 'OFFICIAL_SUBMISSION', 'RESTAURANT_MENU')),
  action TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  expires_at INTEGER NOT NULL,
  terminal_state TEXT NOT NULL CHECK (terminal_state IN ('CONSUMED', 'RELEASED', 'EXPIRED')),
  terminal_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mrai_action_approval_tombstones_user
  ON mrai_action_approval_tombstones(user_id, terminal_at);
