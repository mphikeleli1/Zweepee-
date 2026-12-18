-- Durable evidence lifecycle metadata. Object bytes remain encrypted in private R2;
-- this table records only trusted lifecycle state and opaque storage references.
CREATE TABLE IF NOT EXISTS core_v2_project_evidence (
  evidence_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  owner_actor_id TEXT NOT NULL,
  classification TEXT NOT NULL CHECK (classification IN ('INTERNAL','CONFIDENTIAL','RESTRICTED')),
  status TEXT NOT NULL CHECK (status IN ('INITIATED','QUARANTINED','SCANNING','AVAILABLE','REJECTED','DELETE_PENDING','DELETED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  quarantine_ref TEXT,
  storage_ref TEXT,
  sha256 TEXT,
  content_type TEXT,
  byte_length INTEGER,
  scan_provider TEXT,
  scan_result TEXT CHECK (scan_result IS NULL OR scan_result IN ('CLEAN','MALICIOUS','UNSCANNABLE')),
  rejection_code TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (project_id) REFERENCES core_v2_projects(project_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_evidence_project_status
  ON core_v2_project_evidence (project_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_evidence_workspace_owner
  ON core_v2_project_evidence (workspace_id, owner_actor_id, updated_at DESC);
