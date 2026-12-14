-- Allow a candidate to start a genuinely new application attempt for a vacancy.
-- Preserve every existing attempt, approval snapshot, and audit event.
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
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  approved_snapshot_json TEXT,
  approved_snapshot_hash TEXT,
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id),
  FOREIGN KEY (vacancy_id) REFERENCES employment_vacancies(vacancy_id)
);

INSERT INTO employment_applications_new (
  application_id, candidate_id, vacancy_id, application_ref, status, approval_status,
  approved_at, submission_channel, provider_reference, submitted_at, last_checked_at,
  outcome, created_at, updated_at, approved_snapshot_json, approved_snapshot_hash
)
SELECT
  application_id, candidate_id, vacancy_id, application_ref, status, approval_status,
  approved_at, submission_channel, provider_reference, submitted_at, last_checked_at,
  outcome, created_at, updated_at, approved_snapshot_json, approved_snapshot_hash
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
  (event_id, application_id, event_type, event_detail, evidence_reference, occurred_at)
SELECT event_id, application_id, event_type, event_detail, evidence_reference, occurred_at
FROM employment_application_events;

DROP TABLE employment_application_events;
DROP TABLE employment_applications;
ALTER TABLE employment_applications_new RENAME TO employment_applications;
ALTER TABLE employment_application_events_new RENAME TO employment_application_events;

CREATE INDEX IF NOT EXISTS idx_employment_applications_queue
  ON employment_applications(status, created_at);
CREATE INDEX IF NOT EXISTS idx_employment_applications_ref
  ON employment_applications(application_ref, approval_status);
CREATE INDEX IF NOT EXISTS idx_employment_applications_candidate_vacancy
  ON employment_applications(candidate_id, vacancy_id, created_at);
CREATE INDEX IF NOT EXISTS idx_employment_application_events_application
  ON employment_application_events(application_id, occurred_at);
