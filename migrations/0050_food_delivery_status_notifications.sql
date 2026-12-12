-- Durable, idempotent courier status notifications. Each booking/status transition
-- creates one notification record in the same D1 transaction as the order update.
CREATE TABLE IF NOT EXISTS restaurant_delivery_status_notifications (
  event_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  booking_id TEXT NOT NULL,
  delivery_status TEXT NOT NULL CHECK (delivery_status IN ('PICKED_UP','IN_TRANSIT','DELIVERED','FAILED')),
  customer_phone TEXT NOT NULL,
  notification_state TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (notification_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED')),
  notification_error TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (booking_id, delivery_status)
);
CREATE INDEX IF NOT EXISTS idx_restaurant_delivery_status_notifications_pending
  ON restaurant_delivery_status_notifications(notification_state, created_at);
