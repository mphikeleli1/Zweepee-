-- Durable action identity and outcome ledger for KrosAI outbound calls.
-- A single approved action_id can be claimed once. Ambiguous provider outcomes
-- remain UNCERTAIN and must be reconciled; they are never automatically replayed.
CREATE TABLE IF NOT EXISTS outbound_call_actions (
  action_id TEXT PRIMARY KEY,
  user_key TEXT NOT NULL,
  destination_hash TEXT NOT NULL,
  purpose_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PROCESSING','ACCEPTED','REJECTED','UNCERTAIN')),
  provider_call_id TEXT,
  last_error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_outbound_call_actions_user_created
  ON outbound_call_actions(user_key, created_at);
