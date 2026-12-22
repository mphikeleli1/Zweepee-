-- Dedicated education D1 database. Sensitive profile/application payloads are
-- AES-GCM ciphertext; only routing and lifecycle metadata remain plaintext.
CREATE TABLE IF NOT EXISTS education_profiles (
  owner_actor_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  profile_type TEXT NOT NULL CHECK (profile_type IN ('PARENT_GUARDIAN','LEARNER','TERTIARY_STUDENT','ADULT_LEARNER')),
  guardian_profile_id TEXT,
  record_ciphertext TEXT NOT NULL CHECK (record_ciphertext LIKE 'enc:v1:%'),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_actor_id, profile_id)
);
CREATE INDEX IF NOT EXISTS idx_education_profiles_owner
  ON education_profiles(owner_actor_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS education_applications (
  owner_actor_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  subject_profile_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('DRAFT','READY_FOR_REVIEW','APPROVED','SUBMISSION_PENDING','SUBMISSION_UNKNOWN','PROVIDER_CONFIRMED','REJECTED','WAITLISTED','WITHDRAWN')),
  record_ciphertext TEXT NOT NULL CHECK (record_ciphertext LIKE 'enc:v1:%'),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_actor_id, application_id),
  FOREIGN KEY (owner_actor_id, subject_profile_id)
    REFERENCES education_profiles(owner_actor_id, profile_id)
);
CREATE INDEX IF NOT EXISTS idx_education_applications_owner
  ON education_applications(owner_actor_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_education_applications_subject
  ON education_applications(owner_actor_id, subject_profile_id, updated_at DESC);
