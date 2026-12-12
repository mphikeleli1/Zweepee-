-- Give each candidate a bounded window to approve an individual vacancy.
-- Existing pending applications receive 24 hours from their original creation time.
ALTER TABLE employment_applications ADD COLUMN approval_expires_at INTEGER;

UPDATE employment_applications
SET approval_expires_at = created_at + 86400000
WHERE status = 'AWAITING_APPROVAL'
  AND approval_status = 'PENDING';

CREATE INDEX IF NOT EXISTS idx_employment_applications_approval_expiry
  ON employment_applications(status, approval_status, approval_expires_at);
