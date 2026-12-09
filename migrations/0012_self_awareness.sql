CREATE TABLE IF NOT EXISTS mrai_self_model (
  actor_id TEXT PRIMARY KEY,
  model_json TEXT NOT NULL DEFAULT '{}',
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_mrai_self_model_updated
  ON mrai_self_model(updated_at);
