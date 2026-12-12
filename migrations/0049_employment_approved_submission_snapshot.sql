-- Freeze the exact candidate and vacancy payload authorised for each application.
-- Legacy queued approvals have no trustworthy snapshot and therefore fail closed.
ALTER TABLE employment_applications ADD COLUMN approved_submission_json TEXT;
ALTER TABLE employment_applications ADD COLUMN approved_submission_hash TEXT;
ALTER TABLE employment_applications ADD COLUMN approval_preview_json TEXT;
ALTER TABLE employment_applications ADD COLUMN approval_preview_hash TEXT;
