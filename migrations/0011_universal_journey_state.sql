CREATE TABLE IF NOT EXISTS mrai_journey_state (
  phone_number TEXT PRIMARY KEY,
  state_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mrai_journey_state_updated
  ON mrai_journey_state(updated_at);
