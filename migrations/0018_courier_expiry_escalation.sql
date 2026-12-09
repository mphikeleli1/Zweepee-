-- Track each one-time escalation independently so a transient WhatsApp failure
-- does not silently suppress the alert to the other party.
ALTER TABLE restaurant_orders ADD COLUMN courier_customer_alerted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN courier_owner_alerted_at INTEGER;
