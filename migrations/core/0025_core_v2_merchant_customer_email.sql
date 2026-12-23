-- Customer email required by payment providers for universal merchant checkout.
-- New Core orders collect and validate this value before approval/payment.
ALTER TABLE core_v2_merchant_orders ADD COLUMN customer_email TEXT;
