CREATE TABLE IF NOT EXISTS mrai_pin_flow_challenges (
 token_hash TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 identity_id TEXT NOT NULL REFERENCES mrai_channel_identities(identity_id),
 mode TEXT NOT NULL CHECK(mode IN ('ENROLL','VERIFY')),
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, consumed_at INTEGER
);
CREATE INDEX IF NOT EXISTS mrai_pin_challenge_expiry ON mrai_pin_flow_challenges(expires_at,consumed_at);
