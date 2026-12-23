-- Handoff marker for restaurant order notices queued into the Core response outbox.
-- Delivery state is authoritative in core_v2_response_outbox; this legacy column
-- only prevents the compatibility recovery loop from enqueuing the same notice.
ALTER TABLE restaurant_orders ADD COLUMN core_notification_queued_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN core_notification_outbox_id TEXT;
