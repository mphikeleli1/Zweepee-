-- Core 3.0 durable orchestration and exact action approval.
-- Additive only: existing Core 2.0 and live WhatsApp records are preserved.
CREATE TABLE IF NOT EXISTS core_v3_inbound_events (
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API','META_WEBHOOK')),
  event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  message_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING','COMPLETED','RECOVERY_REQUIRED')),
  claim_token TEXT,
  lease_expires_at INTEGER,
  result_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v3_inbound_actor_updated
  ON core_v3_inbound_events(actor_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v3_plans (
  plan_id TEXT NOT NULL PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('RECORDED','IN_PROGRESS','COMPLETED','UNCERTAIN')),
  plan_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(provider, event_id),
  FOREIGN KEY(provider, event_id)
    REFERENCES core_v3_inbound_events(provider, event_id)
);

CREATE TABLE IF NOT EXISTS core_v3_approvals (
  approval_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','CONSUMED','REVOKED','EXPIRED')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  consumed_at INTEGER,
  PRIMARY KEY(actor_id, approval_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v3_approvals_pending
  ON core_v3_approvals(actor_id, status, expires_at);
