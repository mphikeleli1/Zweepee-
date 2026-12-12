-- One-shot claim for requesting a replacement courier quote after the
-- restaurant has confirmed READY and the original paid quote has expired.
ALTER TABLE restaurant_orders
  ADD COLUMN recovery_quote_state TEXT NOT NULL DEFAULT 'NOT_STARTED'
  CHECK (recovery_quote_state IN ('NOT_STARTED','PROCESSING','OFFERED','UNCERTAIN','REJECTED'));

ALTER TABLE restaurant_orders
  ADD COLUMN recovery_quote_attempted_at INTEGER;

ALTER TABLE restaurant_orders
  ADD COLUMN recovery_quote_error TEXT;

CREATE INDEX idx_restaurant_orders_recovery_quote
  ON restaurant_orders(recovery_quote_state, prep_status, quote_expires_at, status);
