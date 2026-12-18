-- Durable retry metadata for the gap between a clean evidence scan and project aggregate registration.
ALTER TABLE core_v2_project_evidence ADD COLUMN registration_status TEXT NOT NULL DEFAULT 'NOT_REQUIRED'
  CHECK (registration_status IN ('NOT_REQUIRED','PENDING','REGISTERED'));
ALTER TABLE core_v2_project_evidence ADD COLUMN registration_title TEXT;
ALTER TABLE core_v2_project_evidence ADD COLUMN registration_kind TEXT
  CHECK (registration_kind IS NULL OR registration_kind IN ('DOCUMENT','IMAGE','CERTIFICATE','INSPECTION','PHOTO','REPORT','RECEIPT','OTHER'));
ALTER TABLE core_v2_project_evidence ADD COLUMN registration_work_item_id TEXT;
CREATE INDEX IF NOT EXISTS idx_core_v2_project_evidence_registration
  ON core_v2_project_evidence (registration_status, status, updated_at ASC);
