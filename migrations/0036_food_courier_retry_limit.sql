-- Cap automatic courier booking attempts. Every retry must still be backed by
-- explicit provider evidence that no booking was created.
ALTER TABLE restaurant_orders ADD COLUMN courier_booking_attempt_count INTEGER NOT NULL DEFAULT 0
  CHECK (courier_booking_attempt_count BETWEEN 0 AND 3);
