-- Provider delivery receipts are distinct from the initial API acceptance.
ALTER TABLE core_v2_project_reminder_outbox
  ADD COLUMN delivery_status TEXT NOT NULL DEFAULT 'ACCEPTED'
  CHECK (delivery_status IN ('ACCEPTED','SENT','DELIVERED','READ','FAILED','UNDELIVERABLE','SUSPENDED'));
ALTER TABLE core_v2_project_reminder_outbox ADD COLUMN delivered_at INTEGER;
ALTER TABLE core_v2_project_reminder_outbox ADD COLUMN read_at INTEGER;
ALTER TABLE core_v2_project_reminder_outbox ADD COLUMN delivery_failure_code TEXT;

CREATE TABLE IF NOT EXISTS core_v2_project_reminder_delivery_receipts (
  receipt_key TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider = 'GREEN_API'),
  provider_message_id TEXT NOT NULL,
  outbox_dedupe_key TEXT NOT NULL REFERENCES core_v2_project_reminder_outbox(dedupe_key) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('SENT','DELIVERED','READ','FAILED','UNDELIVERABLE','SUSPENDED')),
  provider_timestamp INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  failure_code TEXT
);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_reminder_receipts_message
  ON core_v2_project_reminder_delivery_receipts(provider, provider_message_id, provider_timestamp);
