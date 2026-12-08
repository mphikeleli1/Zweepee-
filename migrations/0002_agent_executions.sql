CREATE TABLE IF NOT EXISTS agent_executions (
  execution_id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  destination TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  summary TEXT,
  expires_at TEXT NOT NULL,
  approved_at TEXT,
  provider_reference TEXT,
  evidence_json TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agent_executions_actor_status
  ON agent_executions(actor_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_agent_executions_destination_status
  ON agent_executions(destination, status, created_at);
