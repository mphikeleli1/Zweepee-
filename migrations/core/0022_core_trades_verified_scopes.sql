-- Store the exact trade/specialisation scope independently confirmed by
-- the authority or contracted verification partner. Self-declared scopes alone
-- must never make a provider eligible for customer discovery.
ALTER TABLE core_trades_providers
  ADD COLUMN verification_scopes_json TEXT NOT NULL DEFAULT '[]';

ALTER TABLE core_trades_provider_verification_audit
  ADD COLUMN verification_scopes_json TEXT NOT NULL DEFAULT '[]';
