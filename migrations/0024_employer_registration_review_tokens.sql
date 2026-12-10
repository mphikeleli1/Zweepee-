-- Bind employer registration audit and provisioning to the exact winning review decision.
ALTER TABLE employment_employer_registration_requests ADD COLUMN review_token TEXT;
