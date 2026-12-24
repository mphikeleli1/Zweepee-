ALTER TABLE mrai_provider_capabilities ADD COLUMN execution_mode TEXT NOT NULL DEFAULT 'CONSEQUENTIAL'
  CHECK(execution_mode IN ('READ_ONLY','CONSEQUENTIAL'));
