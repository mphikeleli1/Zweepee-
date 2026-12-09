-- Persistent rate-limit state shared across Cloudflare Worker isolates.
CREATE TABLE IF NOT EXISTS abuse_message_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_abuse_message_events_user_time ON abuse_message_events(user_id, created_at);

CREATE TABLE IF NOT EXISTS abuse_cooldowns (
  user_id TEXT PRIMARY KEY,
  cooldown_until INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS abuse_daily_listings (
  user_id TEXT NOT NULL,
  day_key TEXT NOT NULL,
  listing_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, day_key)
);

CREATE TABLE IF NOT EXISTS idempotency_events (
  idempotency_key TEXT PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING', 'COMPLETED')),
  updated_at INTEGER NOT NULL,
  data_json TEXT
);

CREATE TABLE IF NOT EXISTS sentinel_approvals (
  user_id TEXT PRIMARY KEY,
  payload_json TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
