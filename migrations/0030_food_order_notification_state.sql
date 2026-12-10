-- Durable, single-attempt notification state for high-value restaurant order requests.
ALTER TABLE restaurant_orders ADD COLUMN restaurant_notification_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (restaurant_notification_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN restaurant_notification_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN restaurant_notification_error TEXT;
-- Existing orders predate the outbox state and were already handled by the old path.
-- Do not replay notifications for historical rows during rollout.
UPDATE restaurant_orders SET restaurant_notification_state='SENT';
CREATE INDEX IF NOT EXISTS idx_restaurant_orders_notification_work
  ON restaurant_orders(restaurant_notification_state, created_at);
