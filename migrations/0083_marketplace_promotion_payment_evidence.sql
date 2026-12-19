-- Promotion payment idempotency and verified activation evidence.
ALTER TABLE marketplace_promotions ADD COLUMN payment_provider TEXT;
ALTER TABLE marketplace_promotions ADD COLUMN payment_event_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_promotion_payment_reference
  ON marketplace_promotions(payment_reference) WHERE payment_reference IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_promotion_payment_event
  ON marketplace_promotions(payment_provider,payment_event_id)
  WHERE payment_provider IS NOT NULL AND payment_event_id IS NOT NULL;
