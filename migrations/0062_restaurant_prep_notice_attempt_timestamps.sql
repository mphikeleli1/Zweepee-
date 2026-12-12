-- Track each preparation notification claim independently.
-- A different order update must not extend a notification's five-minute lease.
ALTER TABLE restaurant_orders ADD COLUMN prep_start_owner_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_delay_customer_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_customer_20_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_20_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_customer_30_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_30_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_40_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_customer_45_notice_attempted_at INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN prep_owner_45_notice_attempted_at INTEGER;

-- Preserve the age of any in-flight legacy claim during rollout.
UPDATE restaurant_orders SET prep_start_owner_notice_attempted_at=updated_at
  WHERE prep_start_owner_notice_state='PROCESSING' AND prep_start_owner_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_delay_customer_notice_attempted_at=updated_at
  WHERE prep_delay_customer_notice_state='PROCESSING' AND prep_delay_customer_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_customer_20_notice_attempted_at=updated_at
  WHERE prep_customer_20_notice_state='PROCESSING' AND prep_customer_20_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_owner_20_notice_attempted_at=updated_at
  WHERE prep_owner_20_notice_state='PROCESSING' AND prep_owner_20_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_customer_30_notice_attempted_at=updated_at
  WHERE prep_customer_30_notice_state='PROCESSING' AND prep_customer_30_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_owner_30_notice_attempted_at=updated_at
  WHERE prep_owner_30_notice_state='PROCESSING' AND prep_owner_30_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_owner_40_notice_attempted_at=updated_at
  WHERE prep_owner_40_notice_state='PROCESSING' AND prep_owner_40_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_customer_45_notice_attempted_at=updated_at
  WHERE prep_customer_45_notice_state='PROCESSING' AND prep_customer_45_notice_attempted_at IS NULL;
UPDATE restaurant_orders SET prep_owner_45_notice_attempted_at=updated_at
  WHERE prep_owner_45_notice_state='PROCESSING' AND prep_owner_45_notice_attempted_at IS NULL;
