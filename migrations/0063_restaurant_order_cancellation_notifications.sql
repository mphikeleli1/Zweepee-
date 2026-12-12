-- Durable one-attempt notice to the restaurant when a customer cancels
-- before acceptance. This is separate from the customer decision outbox.
CREATE TABLE IF NOT EXISTS restaurant_order_cancellation_notifications (
  event_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  recipient_phone TEXT NOT NULL,
  message_text TEXT NOT NULL,
  notification_state TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (notification_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED')),
  notification_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_restaurant_order_cancellation_notifications_pending
  ON restaurant_order_cancellation_notifications(notification_state, created_at);
