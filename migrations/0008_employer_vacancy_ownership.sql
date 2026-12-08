CREATE TABLE IF NOT EXISTS employment_employer_source_links (
  source_link_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  source_account_id TEXT NOT NULL,
  employer_id TEXT NOT NULL,
  verification_method TEXT NOT NULL,
  evidence_reference TEXT NOT NULL,
  verified_by TEXT NOT NULL,
  verified_at INTEGER NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(provider, source_account_id),
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id)
);

CREATE TABLE IF NOT EXISTS employment_employer_source_link_audit (
  audit_id TEXT PRIMARY KEY,
  source_link_id TEXT NOT NULL,
  employer_id TEXT NOT NULL,
  action TEXT NOT NULL,
  evidence_reference TEXT,
  reviewer TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (source_link_id) REFERENCES employment_employer_source_links(source_link_id),
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id)
);

CREATE INDEX IF NOT EXISTS idx_employer_source_links_lookup
  ON employment_employer_source_links(provider, source_account_id, active);
