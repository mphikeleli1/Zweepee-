CREATE TABLE IF NOT EXISTS employment_employer_registration_requests (
  request_id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  registration_number TEXT,
  contact_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  website_url TEXT,
  company_description TEXT,
  status TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  review_notes TEXT,
  reviewed_by TEXT,
  reviewed_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_employer_registration_review
  ON employment_employer_registration_requests(status, created_at);
CREATE INDEX IF NOT EXISTS idx_employer_registration_email
  ON employment_employer_registration_requests(contact_email, created_at);
