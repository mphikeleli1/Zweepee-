-- Persist the exact flat split sent to Paystack so the signed charge webhook
-- can prove that restaurant and courier shares were actually applied.
ALTER TABLE restaurant_orders ADD COLUMN paystack_restaurant_subaccount_code TEXT;
ALTER TABLE restaurant_orders ADD COLUMN paystack_courier_subaccount_code TEXT;
ALTER TABLE restaurant_orders ADD COLUMN expected_restaurant_share_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN expected_courier_share_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN expected_platform_share_cents INTEGER;
ALTER TABLE restaurant_orders ADD COLUMN payment_split_state TEXT NOT NULL DEFAULT 'UNVERIFIED'
  CHECK (payment_split_state IN ('UNVERIFIED','VERIFIED','MISMATCH'));
