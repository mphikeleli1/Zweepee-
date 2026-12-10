-- Separate audit trail for operator resolution of individual WhatsApp side effects.
CREATE TABLE IF NOT EXISTS whatsapp_action_reconciliation_audit (
  reconciliation_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  message_id TEXT NOT NULL,
  action_key TEXT NOT NULL,
  previous_state TEXT NOT NULL,
  resolved_state TEXT NOT NULL CHECK (resolved_state IN ('COMPLETED','REJECTED')),
  reviewer TEXT NOT NULL,
  evidence_reference TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_action_reconciliation_subject
  ON whatsapp_action_reconciliation_audit(provider,message_id,action_key,created_at);
