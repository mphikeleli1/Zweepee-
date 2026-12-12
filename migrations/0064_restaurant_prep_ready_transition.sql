-- Bind the FOOD_READY outbox event to the exact successful READY transition.
ALTER TABLE restaurant_orders ADD COLUMN prep_ready_at INTEGER;
