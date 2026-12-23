-- Core-owned, immutable Paystack split evidence for imported paid food orders.
-- Legacy restaurant columns remain compatibility projections only.
CREATE TABLE IF NOT EXISTS core_v2_food_payment_split_evidence (
  order_id TEXT PRIMARY KEY REFERENCES core_v2_merchant_orders(order_id),
  payment_provider TEXT NOT NULL CHECK (payment_provider = 'PAYSTACK'),
  payment_reference TEXT NOT NULL UNIQUE,
  payment_transaction_id TEXT NOT NULL UNIQUE,
  currency TEXT NOT NULL CHECK (currency = 'ZAR'),
  restaurant_subaccount_code TEXT NOT NULL,
  courier_subaccount_code TEXT NOT NULL,
  expected_restaurant_share_cents INTEGER NOT NULL CHECK (expected_restaurant_share_cents > 0),
  expected_courier_share_cents INTEGER NOT NULL CHECK (expected_courier_share_cents > 0),
  expected_platform_share_cents INTEGER NOT NULL CHECK (expected_platform_share_cents >= 0),
  actual_restaurant_share_cents INTEGER NOT NULL CHECK (actual_restaurant_share_cents > 0),
  actual_courier_share_cents INTEGER NOT NULL CHECK (actual_courier_share_cents > 0),
  actual_integration_share_cents INTEGER NOT NULL CHECK (actual_integration_share_cents >= 0),
  actual_paystack_share_cents INTEGER NOT NULL CHECK (actual_paystack_share_cents >= 0),
  paystack_fee_cents INTEGER CHECK (paystack_fee_cents IS NULL OR paystack_fee_cents >= 0),
  split_state TEXT NOT NULL CHECK (split_state IN ('VERIFIED','MISMATCH')),
  recorded_at INTEGER NOT NULL,
  CHECK (restaurant_subaccount_code <> courier_subaccount_code),
  CHECK (expected_restaurant_share_cents + expected_courier_share_cents + expected_platform_share_cents =
         actual_restaurant_share_cents + actual_courier_share_cents + actual_integration_share_cents + actual_paystack_share_cents)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_food_split_state
  ON core_v2_food_payment_split_evidence(split_state,recorded_at);
