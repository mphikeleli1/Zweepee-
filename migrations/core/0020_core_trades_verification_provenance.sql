-- Preserve which external authority or contracted verification partner
-- supplied the provider verification decision. mrAI is the record keeper,
-- not the verifying authority.
ALTER TABLE core_trades_providers ADD COLUMN verification_authority_id TEXT;
ALTER TABLE core_trades_providers ADD COLUMN verification_route TEXT;
ALTER TABLE core_trades_providers ADD COLUMN verification_authority_reference TEXT;
ALTER TABLE core_trades_providers ADD COLUMN verification_authority_checked_at INTEGER;

ALTER TABLE core_trades_provider_verification_audit ADD COLUMN authority_id TEXT;
ALTER TABLE core_trades_provider_verification_audit ADD COLUMN verification_route TEXT;
ALTER TABLE core_trades_provider_verification_audit ADD COLUMN authority_reference TEXT;
ALTER TABLE core_trades_provider_verification_audit ADD COLUMN authority_checked_at INTEGER;

CREATE INDEX IF NOT EXISTS idx_core_trades_provider_verification_route
  ON core_trades_providers(verification_route, verification_authority_id);
