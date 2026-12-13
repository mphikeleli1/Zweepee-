-- Candidate-owned employment identity, independent of the WhatsApp endpoint.
-- Existing profiles are preserved and linked to opaque identities. No existing CV,
-- application, consent or candidate row is deleted or rewritten.
CREATE TABLE IF NOT EXISTS employment_candidate_identities (
  identity_id TEXT PRIMARY KEY,
  legacy_candidate_id TEXT UNIQUE,
  full_name TEXT NOT NULL,
  profile_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (legacy_candidate_id) REFERENCES employment_candidates(candidate_id)
);

INSERT OR IGNORE INTO employment_candidate_identities
  (identity_id, legacy_candidate_id, full_name, profile_json, status, created_at, updated_at)
SELECT
  'identity_' || lower(hex(randomblob(16))),
  candidate_id, full_name, profile_json, status, created_at, updated_at
FROM employment_candidates;

CREATE TABLE IF NOT EXISTS employment_candidate_contacts (
  contact_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('WHATSAPP', 'PHONE', 'EMAIL')),
  contact_value TEXT NOT NULL,
  verified_at INTEGER,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_candidate_contacts_identity
  ON employment_candidate_contacts(identity_id, channel, verified_at);

-- The helper's WhatsApp number is stored only as a hash in the grant.
CREATE TABLE IF NOT EXISTS employment_assisted_access_grants (
  grant_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  helper_contact_hash TEXT NOT NULL,
  scopes_json TEXT NOT NULL,
  consent_text TEXT NOT NULL,
  granted_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','REVOKED','EXPIRED')),
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_assisted_grants_identity
  ON employment_assisted_access_grants(identity_id, status, expires_at);

CREATE TABLE IF NOT EXISTS employment_assisted_sessions (
  session_id TEXT PRIMARY KEY,
  grant_id TEXT NOT NULL,
  identity_id TEXT NOT NULL,
  helper_contact_hash TEXT NOT NULL,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  ended_at INTEGER,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','ENDED','EXPIRED')),
  FOREIGN KEY (grant_id) REFERENCES employment_assisted_access_grants(grant_id),
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_assisted_sessions_helper
  ON employment_assisted_sessions(helper_contact_hash, status, expires_at);

CREATE TABLE IF NOT EXISTS employment_candidate_recovery_credentials (
  credential_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  secret_hash TEXT NOT NULL,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER,
  revoked_at INTEGER,
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_candidate_recovery_active
  ON employment_candidate_recovery_credentials(identity_id, revoked_at);

CREATE TABLE IF NOT EXISTS employment_cv_print_grants (
  print_grant_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  document_object_key TEXT NOT NULL,
  document_version TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  recovery_credential_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  revoked_at INTEGER,
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id),
  FOREIGN KEY (recovery_credential_id) REFERENCES employment_candidate_recovery_credentials(credential_id)
);
CREATE INDEX IF NOT EXISTS idx_cv_print_grants_identity
  ON employment_cv_print_grants(identity_id, expires_at, consumed_at);

CREATE TABLE IF NOT EXISTS employment_candidate_access_events (
  event_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  actor_type TEXT NOT NULL,
  event_type TEXT NOT NULL,
  grant_id TEXT,
  session_id TEXT,
  occurred_at INTEGER NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_candidate_access_events_identity
  ON employment_candidate_access_events(identity_id, occurred_at);
