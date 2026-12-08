CREATE TABLE IF NOT EXISTS employment_candidates (
  candidate_id TEXT PRIMARY KEY,
  phone_number TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  target_role TEXT NOT NULL,
  location TEXT NOT NULL,
  profile_json TEXT NOT NULL,
  employer_outreach_consent INTEGER NOT NULL DEFAULT 0,
  application_mandate INTEGER NOT NULL DEFAULT 0,
  consent_version TEXT,
  consent_at INTEGER,
  consent_revoked_at INTEGER,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS employment_employers (
  employer_id TEXT PRIMARY KEY,
  company_name TEXT NOT NULL,
  contact_name TEXT,
  contact_email TEXT,
  contact_phone TEXT,
  website_url TEXT,
  source_name TEXT NOT NULL,
  source_reference TEXT,
  verified_at INTEGER,
  roles_json TEXT NOT NULL DEFAULT '[]',
  locations_json TEXT NOT NULL DEFAULT '[]',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_employment_candidates_campaign
  ON employment_candidates(status, employer_outreach_consent, application_mandate);

CREATE INDEX IF NOT EXISTS idx_employment_employers_verified
  ON employment_employers(active, verified_at);

CREATE INDEX IF NOT EXISTS idx_employment_employers_contact_phone
  ON employment_employers(contact_phone);

CREATE TABLE IF NOT EXISTS employment_vacancies (
  vacancy_id TEXT PRIMARY KEY,
  employer_id TEXT,
  title TEXT NOT NULL,
  company_name TEXT NOT NULL,
  location TEXT NOT NULL,
  description TEXT,
  salary_min_cents INTEGER,
  salary_max_cents INTEGER,
  application_url TEXT,
  application_method TEXT,
  source_name TEXT NOT NULL,
  source_reference TEXT,
  source_verified INTEGER NOT NULL DEFAULT 0,
  posted_at INTEGER,
  expires_at INTEGER,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  raw_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id)
);

CREATE INDEX IF NOT EXISTS idx_employment_vacancies_search
  ON employment_vacancies(status, source_verified, expires_at, location);

CREATE TABLE IF NOT EXISTS employment_outreach (
  outreach_id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  employer_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  channel TEXT,
  provider_reference TEXT,
  sent_at INTEGER,
  response_at INTEGER,
  response_summary TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(candidate_id, employer_id),
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id),
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id)
);

CREATE TABLE IF NOT EXISTS employment_applications (
  application_id TEXT PRIMARY KEY,
  candidate_id TEXT NOT NULL,
  vacancy_id TEXT NOT NULL,
  application_ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'AWAITING_APPROVAL',
  approval_status TEXT NOT NULL DEFAULT 'PENDING',
  approved_at INTEGER,
  submission_channel TEXT,
  provider_reference TEXT,
  submitted_at INTEGER,
  last_checked_at INTEGER,
  outcome TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(candidate_id, vacancy_id),
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id),
  FOREIGN KEY (vacancy_id) REFERENCES employment_vacancies(vacancy_id)
);

CREATE INDEX IF NOT EXISTS idx_employment_outreach_queue
  ON employment_outreach(status, created_at);

CREATE INDEX IF NOT EXISTS idx_employment_applications_queue
  ON employment_applications(status, created_at);

CREATE TABLE IF NOT EXISTS employment_application_events (
  event_id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_detail TEXT,
  evidence_reference TEXT,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (application_id) REFERENCES employment_applications(application_id)
);

CREATE INDEX IF NOT EXISTS idx_employment_applications_ref ON employment_applications(application_ref, approval_status);
