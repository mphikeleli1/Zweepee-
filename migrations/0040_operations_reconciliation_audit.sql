-- Auditable, compare-and-set resolution of ambiguous food/WhatsApp operations.
CREATE TABLE IF NOT EXISTS operations_reconciliation_audit (
  reconciliation_id TEXT PRIMARY KEY,
  subject_type TEXT NOT NULL CHECK (subject_type IN ('FOOD_ORDER','WHATSAPP_INBOUND')),
  subject_id TEXT NOT NULL,
  previous_state TEXT NOT NULL,
  resolved_state TEXT NOT NULL,
  reviewer TEXT NOT NULL,
  evidence_reference TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_operations_reconciliation_subject
  ON operations_reconciliation_audit(subject_type, subject_id, created_at);
