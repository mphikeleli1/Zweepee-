-- User-owned encrypted Vault metadata. File bytes and descriptive metadata are encrypted
-- separately; only opaque ownership/routing fields remain queryable.
CREATE TABLE IF NOT EXISTS mrai_vault_items (
  owner_actor_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE,
  metadata_ciphertext TEXT NOT NULL CHECK (metadata_ciphertext LIKE 'enc:v1:%'),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_actor_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_mrai_vault_items_owner_updated
  ON mrai_vault_items(owner_actor_id, updated_at DESC);
