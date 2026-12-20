-- Isolated encrypted business ledger/profile aggregate for Core 2.0.
-- No legacy USERS_KV data is copied or changed by this migration.
CREATE TABLE IF NOT EXISTS core_v2_business_state (
  actor_id TEXT NOT NULL PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE')),
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_core_v2_business_state_status_updated
  ON core_v2_business_state (status, updated_at DESC);
