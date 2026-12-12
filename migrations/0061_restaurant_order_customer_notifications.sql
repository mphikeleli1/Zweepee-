-- Durable, one-attempt customer notifications for restaurant decisions and food readiness.
CREATE TABLE IF NOT EXISTS restaurant_order_customer_notifications (
  event_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  notification_type TEXT NOT NULL CHECK (notification_type IN ('ORDER_ACCEPTED','ORDER_REJECTED','FOOD_READY')),
  message_text TEXT NOT NULL,
  notification_state TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (notification_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED')),
  notification_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_restaurant_order_customer_notifications_pending
  ON restaurant_order_customer_notifications(notification_state, created_at);
