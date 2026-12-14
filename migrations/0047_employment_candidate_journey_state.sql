-- Identity-owned onboarding state. It is independent of any phone/email contact.
CREATE TABLE IF NOT EXISTS employment_candidate_journey_states (
  identity_id TEXT PRIMARY KEY,
  state_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_candidate_journey_states_updated
  ON employment_candidate_journey_states(updated_at);

-- Candidates created after the initial identity backfill also receive an
-- identity automatically. The WhatsApp number remains a legacy contact key,
-- never the candidate's permanent identity.
CREATE TRIGGER IF NOT EXISTS trg_employment_candidate_identity_after_insert
AFTER INSERT ON employment_candidates
WHEN NOT EXISTS (
  SELECT 1 FROM employment_candidate_identities
  WHERE legacy_candidate_id = NEW.candidate_id
)
BEGIN
  INSERT INTO employment_candidate_identities
    (identity_id, legacy_candidate_id, full_name, profile_json, status, created_at, updated_at)
  VALUES (
    'identity_' || lower(hex(randomblob(16))),
    NEW.candidate_id, NEW.full_name, NEW.profile_json, NEW.status, NEW.created_at, NEW.updated_at
  );
END;
