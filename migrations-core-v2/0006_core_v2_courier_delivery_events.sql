-- Append-only verified courier lifecycle facts for reliability reporting.
CREATE TABLE IF NOT EXISTS core_v2_courier_delivery_events (
  provider_id TEXT NOT NULL,
  booking_id TEXT NOT NULL,
  order_id TEXT NOT NULL,
  event_status TEXT NOT NULL CHECK (event_status IN ('BOOKED','PICKED_UP','IN_TRANSIT','DELIVERED','FAILED')),
  booked_at INTEGER NOT NULL,
  delivered_at INTEGER,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(provider_id, booking_id, event_status)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_courier_events_provider_time
  ON core_v2_courier_delivery_events(provider_id, created_at);
