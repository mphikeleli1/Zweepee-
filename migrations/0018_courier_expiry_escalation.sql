-- Record one-time escalation for paid orders whose courier quote expired before booking.
ALTER TABLE restaurant_orders ADD COLUMN courier_attention_notified_at INTEGER;
