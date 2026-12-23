-- Shared Core 2.0 encrypted private-record payloads.
-- Existing rows remain explicitly marked as plaintext (crypto_version=0)
-- until the separately reviewed, resumable re-encryption job verifies them.
-- No application code may infer that this schema change alone makes old rows safe.
ALTER TABLE core_v2_tasks ADD COLUMN record_ciphertext TEXT;
ALTER TABLE core_v2_tasks ADD COLUMN record_key_version TEXT;
ALTER TABLE core_v2_tasks ADD COLUMN record_crypto_version INTEGER NOT NULL DEFAULT 0
  CHECK (record_crypto_version IN (0, 2));

ALTER TABLE core_v2_journeys ADD COLUMN record_ciphertext TEXT;
ALTER TABLE core_v2_journeys ADD COLUMN record_key_version TEXT;
ALTER TABLE core_v2_journeys ADD COLUMN record_crypto_version INTEGER NOT NULL DEFAULT 0
  CHECK (record_crypto_version IN (0, 2));

CREATE INDEX IF NOT EXISTS idx_core_v2_tasks_crypto_version
  ON core_v2_tasks (record_crypto_version, updated_at);
CREATE INDEX IF NOT EXISTS idx_core_v2_journeys_crypto_version
  ON core_v2_journeys (record_crypto_version, updated_at);
