CREATE TABLE IF NOT EXISTS employment_candidate_notifications (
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
  FOREIGN KEY (application_id) REFERENCES employment_applications(application_id),
  FOREIGN KEY (candidate_id) REFERENCES employment_candidates(candidate_id)
);
CREATE INDEX IF NOT EXISTS idx_employment_notifications_queue
  ON employment_candidate_notifications(status, updated_at, created_at);
