-- Structured authority registration references; never store personal ID numbers here.
ALTER TABLE core_trades_providers ADD COLUMN authority_credentials_json TEXT NOT NULL DEFAULT '[]';
