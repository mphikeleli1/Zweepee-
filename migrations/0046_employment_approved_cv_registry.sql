-- Candidate-owned CV document lifecycle. Printing is allowed only for the
-- exact document/version explicitly approved by the candidate.
CREATE TABLE IF NOT EXISTS employment_candidate_cv_documents (
  document_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  document_object_key TEXT NOT NULL,
  document_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING_REVIEW','APPROVED','SUPERSEDED','REJECTED')),
  created_at INTEGER NOT NULL,
  approved_at INTEGER,
  rejected_at INTEGER,
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_candidate_cv_documents_status
  ON employment_candidate_cv_documents(identity_id, status, created_at);

-- Legacy print grants are intentionally not reusable through the new registry.
ALTER TABLE employment_cv_print_grants ADD COLUMN document_id TEXT;
CREATE INDEX IF NOT EXISTS idx_cv_print_grants_document
  ON employment_cv_print_grants(identity_id, document_id, expires_at);
