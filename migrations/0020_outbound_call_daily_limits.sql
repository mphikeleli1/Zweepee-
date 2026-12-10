CREATE TABLE IF NOT EXISTS outbound_call_daily_limits (
  user_key TEXT NOT NULL,
  day_key TEXT NOT NULL,
  calls_count INTEGER NOT NULL CHECK (calls_count BETWEEN 1 AND 5),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_key, day_key)
);
