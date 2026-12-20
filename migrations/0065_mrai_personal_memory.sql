CREATE TABLE IF NOT EXISTS mrai_memory_consents (owner_key TEXT NOT NULL, purpose TEXT NOT NULL, granted_at INTEGER NOT NULL, revoked_at INTEGER, PRIMARY KEY(owner_key,purpose));
CREATE TABLE IF NOT EXISTS mrai_personal_memories (owner_key TEXT NOT NULL, memory_id TEXT NOT NULL, payload_ciphertext TEXT NOT NULL CHECK(payload_ciphertext LIKE 'mem:v1:%'), created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, PRIMARY KEY(owner_key,memory_id));
CREATE INDEX IF NOT EXISTS idx_mrai_personal_memories_owner_updated ON mrai_personal_memories(owner_key,updated_at DESC);
