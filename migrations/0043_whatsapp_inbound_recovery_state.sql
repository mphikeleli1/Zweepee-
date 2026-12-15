-- Track whether a stale inbound event changed session state or reached a side effect.
-- Automatic replay is allowed only for events proven to remain in safe preparation.
ALTER TABLE whatsapp_inbound_events ADD COLUMN processing_phase TEXT NOT NULL DEFAULT 'SAFE_PREPARATION'
  CHECK (processing_phase IN ('SAFE_PREPARATION','SESSION_MUTATION','SIDE_EFFECT'));
ALTER TABLE whatsapp_inbound_events ADD COLUMN recovery_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE whatsapp_inbound_events ADD COLUMN recovery_notified_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_recovery
  ON whatsapp_inbound_events(status, updated_at, recovery_attempts);
