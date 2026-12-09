-- Cross-isolate per-sender message serialization.
CREATE TABLE IF NOT EXISTS whatsapp_session_locks (
  sender_id TEXT PRIMARY KEY,
  lock_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  acquired_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_whatsapp_session_locks_expiry
  ON whatsapp_session_locks(expires_at);
