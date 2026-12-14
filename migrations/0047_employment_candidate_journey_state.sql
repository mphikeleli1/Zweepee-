-- Identity-owned onboarding state. It is independent of any phone/email contact.
CREATE TABLE IF NOT EXISTS employment_candidate_journey_states (
  identity_id TEXT PRIMARY KEY,
  state_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_candidate_journey_states_updated
  ON employment_candidate_journey_states(updated_at);
