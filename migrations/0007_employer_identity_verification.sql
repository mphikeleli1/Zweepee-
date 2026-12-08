ALTER TABLE employment_employers ADD COLUMN registration_number TEXT;
ALTER TABLE employment_employers ADD COLUMN company_verified_at INTEGER;
ALTER TABLE employment_employers ADD COLUMN company_verification_method TEXT;
ALTER TABLE employment_employers ADD COLUMN company_verification_reference TEXT;
ALTER TABLE employment_employers ADD COLUMN representative_verified_at INTEGER;
ALTER TABLE employment_employers ADD COLUMN representative_verification_method TEXT;
ALTER TABLE employment_employers ADD COLUMN representative_verification_reference TEXT;

CREATE TABLE IF NOT EXISTS employment_employer_registration_audit (
  audit_id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  employer_id TEXT,
  action TEXT NOT NULL,
  company_verification_method TEXT,
  company_evidence_reference TEXT,
  representative_verification_method TEXT,
  representative_evidence_reference TEXT,
  reviewer TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (request_id) REFERENCES employment_employer_registration_requests(request_id),
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id)
);

CREATE INDEX IF NOT EXISTS idx_employers_company_verified
  ON employment_employers(active, company_verified_at, representative_verified_at);
