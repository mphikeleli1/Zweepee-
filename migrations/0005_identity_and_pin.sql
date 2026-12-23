CREATE TABLE IF NOT EXISTS mrai_channel_identities (
 identity_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 channel TEXT NOT NULL, provider_account_id TEXT NOT NULL, external_id_hash TEXT NOT NULL,
 created_at INTEGER NOT NULL, UNIQUE(channel,provider_account_id,external_id_hash)
);
CREATE INDEX IF NOT EXISTS mrai_channel_actor ON mrai_channel_identities(actor_id,channel);
CREATE TABLE IF NOT EXISTS mrai_channel_sessions (
 identity_id TEXT PRIMARY KEY REFERENCES mrai_channel_identities(identity_id),
 actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id), auth_expires_at INTEGER NOT NULL,
 last_verified_at INTEGER NOT NULL, revoked_at INTEGER
);
CREATE INDEX IF NOT EXISTS mrai_channel_session_expiry ON mrai_channel_sessions(auth_expires_at,revoked_at);
CREATE TABLE IF NOT EXISTS mrai_actor_security (
 actor_id TEXT PRIMARY KEY REFERENCES mrai_actors(actor_id), pin_salt TEXT NOT NULL,
 pin_hash TEXT NOT NULL, pin_iterations INTEGER NOT NULL, pin_version INTEGER NOT NULL,
 failed_attempts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER, pin_set_at INTEGER NOT NULL
);
