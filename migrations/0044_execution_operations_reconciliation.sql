-- Auditable, evidence-backed manual reconciliation for generic external executions.
CREATE TABLE IF NOT EXISTS execution_operations_reconciliation_audit (
  reconciliation_id TEXT PRIMARY KEY,
  system TEXT NOT NULL CHECK (system IN ('UNIVERSAL','LEGACY')),
  execution_id TEXT NOT NULL,
  previous_state TEXT NOT NULL,
  resolved_state TEXT NOT NULL CHECK (resolved_state IN ('SUCCEEDED','FAILED','COMPLETED')),
  reviewer TEXT NOT NULL,
  evidence_reference TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_execution_operations_reconciliation_subject
  ON execution_operations_reconciliation_audit(system, execution_id, created_at);
