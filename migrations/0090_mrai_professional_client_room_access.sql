-- Short-lived, member-specific browser access for the shared professional/client engagement room.
-- Worker-owned D1 only. Store hashes, never bearer tokens or raw phone numbers.
CREATE TABLE IF NOT EXISTS mrai_professional_client_room_access (
  grant_hash TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  work_task_id TEXT NOT NULL,
  client_ref TEXT NOT NULL,
  engagement_id TEXT NOT NULL,
  member_phone_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  session_hash TEXT UNIQUE,
  session_expires_at INTEGER,
  revoked_at INTEGER,
  CHECK (length(grant_hash)=64),
  CHECK (length(member_phone_hash)=64),
  CHECK (length(client_ref) BETWEEN 1 AND 180),
  CHECK (length(engagement_id) BETWEEN 1 AND 180),
  CHECK (expires_at > created_at),
  CHECK (session_hash IS NULL OR length(session_hash)=64)
);
CREATE INDEX IF NOT EXISTS idx_mrai_client_room_member
  ON mrai_professional_client_room_access(actor_id,client_ref,engagement_id,member_phone_hash,revoked_at);
CREATE INDEX IF NOT EXISTS idx_mrai_client_room_expiry
  ON mrai_professional_client_room_access(expires_at,session_expires_at);
