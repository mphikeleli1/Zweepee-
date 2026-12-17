-- Allow candidates to create a fresh, separately approved application for
-- the same vacancy again. Each attempt retains its own reference and audit trail.
-- Rebuild all dependent tables so their foreign keys follow the replacement
-- application table while preserving every existing record.
CREATE TABLE employment_applications_new (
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
  approved_snapshot_json TEXT,
  approved_snapshot_hash TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id),
  FOREIGN KEY (vacancy_id) REFERENCES employment_vacancies(vacancy_id)
);

INSERT INTO employment_applications_new (
  application_id, candidate_id, vacancy_id, application_ref, status,
  approval_status, approved_at, submission_channel, provider_reference,
  submitted_at, last_checked_at, outcome, approved_snapshot_json,
  approved_snapshot_hash, created_at, updated_at
)
SELECT
  application_id, candidate_id, vacancy_id, application_ref, status,
  approval_status, approved_at, submission_channel, provider_reference,
  submitted_at, last_checked_at, outcome, approved_snapshot_json,
  approved_snapshot_hash, created_at, updated_at
FROM employment_applications;

CREATE TABLE employment_application_events_new (
  event_id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  event_detail TEXT,
  evidence_reference TEXT,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (application_id) REFERENCES employment_applications_new(application_id)
);

INSERT INTO employment_application_events_new
SELECT event_id, application_id, event_type, event_detail, evidence_reference, occurred_at
FROM employment_application_events;

CREATE TABLE employment_recruitment_audit_new (
  audit_id TEXT PRIMARY KEY,
  employer_id TEXT NOT NULL,
  application_id TEXT NOT NULL,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  actor TEXT NOT NULL,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (employer_id) REFERENCES employment_employers(employer_id),
  FOREIGN KEY (application_id) REFERENCES employment_applications_new(application_id)
);

INSERT INTO employment_recruitment_audit_new
SELECT audit_id, employer_id, application_id, action, previous_status, new_status, actor, occurred_at
FROM employment_recruitment_audit;

CREATE TABLE employment_candidate_notifications_new (
  notification_id TEXT PRIMARY KEY,
  application_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  message_text TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  sent_at INTEGER,
  UNIQUE(application_id, notification_type, message_text),
  FOREIGN KEY (application_id) REFERENCES employment_applications_new(application_id),
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id)
);

INSERT INTO employment_candidate_notifications_new
SELECT notification_id, application_id, candidate_id, notification_type,
  message_text, status, attempts, last_error_code, created_at, updated_at, sent_at
FROM employment_candidate_notifications;

DROP TABLE employment_application_events;
DROP TABLE employment_recruitment_audit;
DROP TABLE employment_candidate_notifications;
DROP TABLE employment_applications;

ALTER TABLE employment_applications_new RENAME TO employment_applications;
ALTER TABLE employment_application_events_new RENAME TO employment_application_events;
ALTER TABLE employment_recruitment_audit_new RENAME TO employment_recruitment_audit;
ALTER TABLE employment_candidate_notifications_new RENAME TO employment_candidate_notifications;

CREATE INDEX IF NOT EXISTS idx_employment_applications_queue
  ON employment_applications(status, created_at);
CREATE INDEX IF NOT EXISTS idx_employment_applications_ref
  ON employment_applications(application_ref, approval_status);
CREATE INDEX IF NOT EXISTS idx_employment_applications_candidate_vacancy
  ON employment_applications(candidate_id, vacancy_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_recruitment_audit_application
  ON employment_recruitment_audit(application_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_employment_notifications_queue
  ON employment_candidate_notifications(status, updated_at, created_at);
