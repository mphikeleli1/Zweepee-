-- Close unpaid food orders when their live courier quote expires.
-- Existing expired orders are historical; do not emit new notices for them.
ALTER TABLE restaurant_orders ADD COLUMN food_expiry_customer_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (food_expiry_customer_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN food_expiry_customer_notice_error TEXT;
ALTER TABLE restaurant_orders ADD COLUMN food_expiry_owner_notice_state TEXT NOT NULL DEFAULT 'PENDING'
  CHECK (food_expiry_owner_notice_state IN ('PENDING','PROCESSING','SENT','UNCERTAIN','REJECTED'));
ALTER TABLE restaurant_orders ADD COLUMN food_expiry_owner_notice_error TEXT;

UPDATE restaurant_orders
SET food_expiry_customer_notice_state='SENT',
    food_expiry_owner_notice_state='SENT'
WHERE status='EXPIRED';

CREATE INDEX IF NOT EXISTS idx_restaurant_orders_food_expiry_notices
  ON restaurant_orders(status, food_expiry_customer_notice_state, food_expiry_owner_notice_state, quote_expires_at);
