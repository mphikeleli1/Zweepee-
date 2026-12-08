ALTER TABLE employment_employers ADD COLUMN integration_verified_at INTEGER;
ALTER TABLE employment_employers ADD COLUMN integration_verification_method TEXT;
ALTER TABLE employment_employers ADD COLUMN integration_verification_reference TEXT;
ALTER TABLE employment_employers ADD COLUMN integration_verified_by TEXT;

CREATE TABLE IF NOT EXISTS employment_employer_verification_audit (
  audit_id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  action TEXT NOT NULL,
  verification_method TEXT,
  evidence_reference TEXT,
  reviewer TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id)
);

CREATE INDEX IF NOT EXISTS idx_employer_integration_verified
  ON employment_employers(active, integration_verified_at);
