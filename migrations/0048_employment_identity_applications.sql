-- Identity-owned application records for candidates who do not have a phone number.
-- Legacy employment_applications remain untouched; existing candidates keep their history.
CREATE TABLE IF NOT EXISTS employment_identity_applications (
  application_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  vacancy_id TEXT NOT NULL,
  application_ref TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'PREPARED'
    CHECK (status IN ('PREPARED','AWAITING_APPROVAL','APPROVED','QUEUED','SUBMITTED','AWAITING_CANDIDATE_ANSWERS','WITHDRAWN','REJECTED','FAILED')),
  approval_status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (approval_status IN ('PENDING','APPROVED','REVOKED','EXPIRED')),
  application_pack_json TEXT NOT NULL,
  payload_sha256 TEXT NOT NULL,
  submission_channel TEXT,
  provider_reference TEXT,
  submitted_at INTEGER,
  last_checked_at INTEGER,
  outcome TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(identity_id, vacancy_id),
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id),
  FOREIGN KEY (vacancy_id) REFERENCES employment_vacancies(vacancy_id)
);
CREATE INDEX IF NOT EXISTS idx_identity_applications_owner
  ON employment_identity_applications(identity_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_identity_applications_queue
  ON employment_identity_applications(status, created_at);

-- An approval is bound to one candidate, one vacancy, one immutable pack hash,
-- one action, and one short-lived single-use challenge token.
CREATE TABLE IF NOT EXISTS employment_identity_application_approvals (
  approval_id TEXT PRIMARY KEY,
  identity_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  vacancy_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action = 'SUBMIT_APPLICATION'),
  payload_sha256 TEXT NOT NULL,
  challenge_token_sha256 TEXT NOT NULL UNIQUE,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  revoked_at INTEGER,
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id),
  FOREIGN KEY (application_id) REFERENCES employment_identity_applications(application_id),
  FOREIGN KEY (vacancy_id) REFERENCES employment_vacancies(vacancy_id)
);
CREATE INDEX IF NOT EXISTS idx_identity_application_approvals_pending
  ON employment_identity_application_approvals(identity_id, application_id, expires_at, consumed_at);

CREATE TABLE IF NOT EXISTS employment_identity_application_events (
  event_id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  identity_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_detail TEXT,
  evidence_reference TEXT,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (application_id) REFERENCES employment_identity_applications(application_id),
  FOREIGN KEY (identity_id) REFERENCES employment_candidate_identities(identity_id)
);
CREATE INDEX IF NOT EXISTS idx_identity_application_events_owner
  ON employment_identity_application_events(identity_id, application_id, occurred_at);
