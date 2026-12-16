-- Bind the exact reviewed application pack and generated documents to one
-- application attempt. Legacy rows remain valid with NULL snapshot columns.
ALTER TABLE employment_applications ADD COLUMN application_pack_json TEXT;
ALTER TABLE employment_applications ADD COLUMN application_pack_version TEXT;
ALTER TABLE employment_applications ADD COLUMN application_pack_reviewed_at INTEGER;
ALTER TABLE employment_applications ADD COLUMN application_pack_sha256 TEXT;
