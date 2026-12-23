CREATE TABLE IF NOT EXISTS mrai_vault_objects (
 object_id TEXT PRIMARY KEY, actor_id TEXT NOT NULL REFERENCES mrai_actors(actor_id),
 task_id TEXT REFERENCES mrai_tasks(task_id), object_key TEXT NOT NULL UNIQUE,
 key_version INTEGER NOT NULL, data_nonce TEXT NOT NULL, encrypted_metadata TEXT NOT NULL,
 metadata_nonce TEXT NOT NULL, ciphertext_digest TEXT NOT NULL, byte_length INTEGER NOT NULL,
 created_at INTEGER NOT NULL, deleted_at INTEGER
);
CREATE INDEX IF NOT EXISTS mrai_vault_actor_objects
 ON mrai_vault_objects(actor_id,created_at,deleted_at);
