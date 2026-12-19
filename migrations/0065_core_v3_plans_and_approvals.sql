-- Core 3.0 plan persistence builds on the production WhatsApp inbound claim.
-- It deliberately does not create a second inbound-event/idempotency authority.
CREATE TABLE IF NOT EXISTS core_v3_plans (
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  plan_hash TEXT NOT NULL CHECK (length(plan_hash) = 64),
  status TEXT NOT NULL CHECK (status IN (
    'PLANNED', 'AWAITING_APPROVAL', 'READY', 'EXECUTING',
    'COMPLETED', 'FAILED_FINAL', 'RECOVERY_REQUIRED'
  )),
  plan_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, message_id),
  FOREIGN KEY (provider, message_id)
    REFERENCES whatsapp_inbound_events(provider, message_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_plans_actor_status
  ON core_v3_plans(actor_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v3_plan_tasks (
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_order INTEGER NOT NULL CHECK (task_order >= 0),
  capability_id TEXT NOT NULL,
  capability_version TEXT NOT NULL,
  intent TEXT NOT NULL,
  task_hash TEXT NOT NULL CHECK (length(task_hash) = 64),
  status TEXT NOT NULL CHECK (status IN (
    'PLANNED', 'NEEDS_INPUT', 'AWAITING_APPROVAL', 'READY',
    'EXECUTING', 'COMPLETED', 'FAILED_FINAL', 'RECOVERY_REQUIRED', 'BLOCKED'
  )),
  task_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (provider, message_id, task_id),
  UNIQUE (provider, message_id, task_order),
  FOREIGN KEY (provider, message_id)
    REFERENCES core_v3_plans(provider, message_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_plan_tasks_actor_status
  ON core_v3_plan_tasks(actor_id, status, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v3_approvals (
  approval_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  task_hash TEXT NOT NULL CHECK (length(task_hash) = 64),
  status TEXT NOT NULL CHECK (status IN ('PENDING', 'CONSUMED', 'REVOKED', 'EXPIRED')),
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  consumed_at INTEGER,
  PRIMARY KEY (actor_id, approval_id),
  FOREIGN KEY (provider, message_id, task_id)
    REFERENCES core_v3_plan_tasks(provider, message_id, task_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_core_v3_approvals_pending
  ON core_v3_approvals(actor_id, status, expires_at);
