CREATE TABLE IF NOT EXISTS employment_employer_access_tokens (
  token_id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  token_label TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  last_used_at INTEGER,
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id)
);
CREATE INDEX IF NOT EXISTS idx_employer_access_tokens_active
  ON employment_employer_access_tokens(token_hash, revoked_at, expires_at);

CREATE TABLE IF NOT EXISTS employment_recruitment_audit (
  audit_id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  actor TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id),
  FOREIGN KEY (application_id) REFERENCES employment_applications(application_id)
);
CREATE INDEX IF NOT EXISTS idx_recruitment_audit_application
  ON employment_recruitment_audit(application_id, occurred_at);
