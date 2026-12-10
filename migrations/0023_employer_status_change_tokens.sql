-- Unique ownership marker for employer status changes.
-- Follow-on audit and notification inserts must be tied to the exact winning CAS.
ALTER TABLE employment_applications ADD COLUMN status_change_token TEXT;
