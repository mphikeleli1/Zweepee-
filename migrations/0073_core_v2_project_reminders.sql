-- Explicit, actor-scoped consent and durable idempotent project reminder outbox.
-- No phone numbers or message bodies are stored here; delivery remains adapter-owned.
CREATE TABLE IF NOT EXISTS core_v2_project_reminder_preferences (
  project_id TEXT NOT NULL REFERENCES core_v2_projects(project_id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
  receive_escalations INTEGER NOT NULL DEFAULT 0 CHECK (receive_escalations IN (0, 1)),
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP')),
  time_zone TEXT NOT NULL,
  lead_times_json TEXT NOT NULL,
  consented_at INTEGER,
  revoked_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (project_id, actor_id),
  CHECK ((enabled = 0) OR (consented_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_reminder_preferences_actor
  ON core_v2_project_reminder_preferences (actor_id, enabled, updated_at DESC);

CREATE TABLE IF NOT EXISTS core_v2_project_reminder_outbox (
  dedupe_key TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES core_v2_projects(project_id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL,
  work_item_id TEXT NOT NULL,
  recipient_actor_id TEXT NOT NULL,
  reminder_kind TEXT NOT NULL CHECK (reminder_kind IN ('LEAD_TIME', 'AT_DUE', 'ESCALATION')),
  due_at INTEGER NOT NULL,
  scheduled_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('PENDING', 'CLAIMED', 'SENT', 'UNCERTAIN', 'FAILED', 'CANCELLED')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  lease_until INTEGER,
  claimed_at INTEGER,
  sent_at INTEGER,
  provider_message_id TEXT,
  last_error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK ((state = 'CLAIMED' AND lease_until IS NOT NULL AND claimed_at IS NOT NULL) OR
         (state <> 'CLAIMED' AND lease_until IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_reminder_due
  ON core_v2_project_reminder_outbox (state, scheduled_at, created_at);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_reminder_project
  ON core_v2_project_reminder_outbox (project_id, work_item_id, state);

-- Bounded, resumable cursor for scheduled reminder reconciliation.
CREATE TABLE IF NOT EXISTS core_v2_project_reminder_reconcile_cursor (
  cursor_name TEXT PRIMARY KEY,
  last_project_id TEXT,
  updated_at INTEGER NOT NULL
);
INSERT OR IGNORE INTO core_v2_project_reminder_reconcile_cursor
  (cursor_name, last_project_id, updated_at)
VALUES ('ACTIVE_PROJECTS', NULL, 0);
