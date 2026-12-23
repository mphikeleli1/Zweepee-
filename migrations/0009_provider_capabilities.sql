CREATE TABLE IF NOT EXISTS mrai_provider_capabilities (
 capability_key TEXT NOT NULL, action_key TEXT NOT NULL, provider_key TEXT NOT NULL,
 readiness TEXT NOT NULL CHECK(readiness IN
 ('CONFIGURED','VERIFIED','PREPARATION_ONLY','NOT_CONFIGURED','UNAVAILABLE','RETIRED')),
 integration_type TEXT NOT NULL CHECK(integration_type IN ('DIRECT_API','OFFICIAL_PORTAL','THIRD_PARTY','MANUAL')),
 authority_source TEXT NOT NULL, requires_human INTEGER NOT NULL DEFAULT 0,
 verified_at INTEGER, verification_expires_at INTEGER, configuration_version INTEGER NOT NULL DEFAULT 1,
 metadata_json TEXT NOT NULL DEFAULT '{}', updated_at INTEGER NOT NULL,
 PRIMARY KEY(capability_key,action_key,provider_key)
);
CREATE INDEX IF NOT EXISTS mrai_provider_capability_lookup
 ON mrai_provider_capabilities(capability_key,action_key,readiness);
