-- Structured, queryable evidence for delivery-only recovery payment exceptions.
-- The generic event ledger remains shared; these nullable fields distinguish
-- recovery payment events without changing original food-payment handling.
ALTER TABLE payment_reconciliation_events ADD COLUMN recovery_approval_id TEXT;
ALTER TABLE payment_reconciliation_events ADD COLUMN provider_transaction_id TEXT;
ALTER TABLE payment_reconciliation_events ADD COLUMN exception_type TEXT;
ALTER TABLE payment_reconciliation_events ADD COLUMN resolution_evidence_json TEXT;
ALTER TABLE payment_reconciliation_events ADD COLUMN reviewed_by TEXT;

CREATE INDEX idx_recovery_payment_reconciliation
  ON payment_reconciliation_events(recovery_approval_id, status, received_at);
