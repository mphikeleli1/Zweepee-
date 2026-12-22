-- Expire verification automatically; an expired credential cannot remain discoverable.
ALTER TABLE core_trades_providers ADD COLUMN verification_valid_until INTEGER;
ALTER TABLE core_trades_provider_verification_audit ADD COLUMN verification_valid_until INTEGER;
