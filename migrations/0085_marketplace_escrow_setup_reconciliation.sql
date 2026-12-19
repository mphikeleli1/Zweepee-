-- Keep TradeSafe setup references recoverable if checkout or local persistence has an uncertain outcome.
ALTER TABLE marketplace_listing_reservations ADD COLUMN tradesafe_transaction_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_marketplace_listing_reservation_tradesafe
  ON marketplace_listing_reservations(tradesafe_transaction_id)
  WHERE tradesafe_transaction_id IS NOT NULL;
