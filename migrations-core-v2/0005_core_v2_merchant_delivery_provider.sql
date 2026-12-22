-- Persist the provider identity for each universal merchant courier booking.
ALTER TABLE core_v2_merchant_orders ADD COLUMN courier_booking_provider TEXT;
