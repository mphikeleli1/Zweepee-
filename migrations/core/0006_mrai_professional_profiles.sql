-- Core D1: durable actor-owned professional profiles.
CREATE TABLE IF NOT EXISTS mrai_professional_profiles (
  owner_id TEXT NOT NULL CHECK (length(owner_id) BETWEEN 1 AND 128),
  profile_id TEXT NOT NULL CHECK (length(profile_id) BETWEEN 3 AND 96),
  profile_json TEXT NOT NULL,
  selected INTEGER NOT NULL DEFAULT 0 CHECK (selected IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_id, profile_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_mrai_professional_profiles_one_selected
  ON mrai_professional_profiles(owner_id) WHERE selected = 1;
CREATE INDEX IF NOT EXISTS idx_mrai_professional_profiles_owner_updated
  ON mrai_professional_profiles(owner_id, updated_at DESC);
