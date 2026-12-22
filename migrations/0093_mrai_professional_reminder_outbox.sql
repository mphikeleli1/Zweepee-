-- Durable, idempotent outbox for explicitly consented professional WhatsApp reminders.
CREATE TABLE IF NOT EXISTS mrai_professional_reminder_outbox (
  dedupe_key TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  reminder_kind TEXT NOT NULL CHECK (reminder_kind IN ('ACTION','ENGAGEMENT')),
  title TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  scheduled_at INTEGER NOT NULL,
  lead_time_ms INTEGER NOT NULL,
  time_zone TEXT NOT NULL,
  consented_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SCHEDULED','PENDING','CLAIMED','SENDING','SENT','UNCERTAIN','CANCELLED')),
  claim_token TEXT,
  claim_expires_at INTEGER,
  side_effect_started_at INTEGER,
  provider TEXT,
  provider_message_id TEXT,
  failure_code TEXT,
  sent_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mrai_professional_reminder_due
  ON mrai_professional_reminder_outbox(status,scheduled_at);
CREATE INDEX IF NOT EXISTS idx_mrai_professional_reminder_owner
  ON mrai_professional_reminder_outbox(actor_id,task_id,status);
