-- Audited operator reconciliation for courier bookings accepted before a Worker crash.
-- One booking and one reconciliation per food order; no automatic provider resubmission.
CREATE TABLE IF NOT EXISTS food_courier_booking_reconciliation_audit (
  reconciliation_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL UNIQUE,
  provider_id TEXT NOT NULL,
  booking_id TEXT NOT NULL UNIQUE,
  reviewer TEXT NOT NULL,
  evidence_reference TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_food_courier_booking_reconciliation_created
  ON food_courier_booking_reconciliation_audit(created_at);
