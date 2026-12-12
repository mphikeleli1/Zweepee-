-- Snapshot the restaurant contact when a courier status arrives so the
-- restaurant receives durable lifecycle updates alongside the customer.
ALTER TABLE restaurant_delivery_status_notifications ADD COLUMN owner_phone TEXT;
ALTER TABLE restaurant_delivery_status_notifications ADD COLUMN owner_notification_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (owner_notification_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_delivery_status_notifications ADD COLUMN owner_notification_error TEXT;
CREATE INDEX IF NOT EXISTS idx_restaurant_delivery_owner_notifications_pending
  ON restaurant_delivery_status_notifications(owner_notification_state, created_at);
