-- Standalone schema for a separately provisioned Core 2.0 D1 database.
-- Apply ONLY to the dedicated CORE_DB database.
-- This file intentionally excludes all ALTER statements against Worker-owned
-- tables such as whatsapp_inbound_events. The Worker event ledger remains in
-- the existing Worker DB and is accessed only through workerInboundEventBinding.

CREATE TABLE IF NOT EXISTS core_v2_journeys (
  journey_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'PARKED', 'COMPLETED', 'CANCELLED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (actor_id, journey_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_journeys_actor_status_updated
  ON core_v2_journeys (actor_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_v2_journeys_task
  ON core_v2_journeys (actor_id, task_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_core_v2_one_active_journey_per_actor
  ON core_v2_journeys (actor_id) WHERE status = 'ACTIVE';

CREATE TABLE IF NOT EXISTS core_v2_approvals (
  approval_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  action_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONSUMED', 'REVOKED', 'EXPIRED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  expires_at INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  consumed_at INTEGER,
  PRIMARY KEY (actor_id, approval_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_approvals_actor_status_expiry
  ON core_v2_approvals (actor_id, status, expires_at);
CREATE INDEX IF NOT EXISTS idx_core_v2_approvals_task_action
  ON core_v2_approvals (actor_id, task_id, action_id);

CREATE TABLE IF NOT EXISTS core_v2_tasks (
  task_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  interpretation_id TEXT NOT NULL,
  inbound_event_id TEXT,
  inbound_message_hash TEXT,
  interrupted_journey_id TEXT,
  interrupted_journey_version INTEGER,
  journey_disposition TEXT NOT NULL DEFAULT 'NONE',
  capability_id TEXT NOT NULL,
  intent TEXT NOT NULL,
  task_order INTEGER NOT NULL CHECK (task_order >= 0),
  status TEXT NOT NULL CHECK (status IN (
    'PLANNED', 'NEEDS_CLARIFICATION', 'WAITING_FOR_USER_INPUT', 'PREPARED',
    'AWAITING_APPROVAL', 'EXECUTING', 'COMPLETED', 'FAILED', 'UNCERTAIN', 'CANCELLED'
  )),
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (actor_id, task_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_tasks_actor_interpretation_order
  ON core_v2_tasks (actor_id, interpretation_id, task_order);
CREATE INDEX IF NOT EXISTS idx_core_v2_tasks_actor_status_updated
  ON core_v2_tasks (actor_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_v2_tasks_actor_inbound_event_order
  ON core_v2_tasks (actor_id, inbound_event_id, task_order);

-- This table is for isolated-runtime tests and standalone use only. In the
-- eventual Worker integration, inject createWorkerInboundEventBinding(env.DB)
-- so the Worker's existing inbound ledger remains authoritative.
CREATE TABLE IF NOT EXISTS core_v2_inbound_events (
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API', 'META_WEBHOOK')),
  event_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  message_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING', 'COMPLETED', 'RECOVERY_REQUIRED')),
  claim_token TEXT,
  lease_expires_at INTEGER,
  result_json TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  message_text TEXT,
  event_timestamp INTEGER,
  PRIMARY KEY (provider, event_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_inbound_events_actor_updated
  ON core_v2_inbound_events(actor_id, updated_at DESC);
