-- Append-only project evidence lifecycle audit trail.
-- Event IDs are deterministic (evidence_id:version) for safe retry semantics.
CREATE TABLE IF NOT EXISTS core_v2_project_evidence_events (
  event_id TEXT PRIMARY KEY,
  evidence_id TEXT NOT NULL,
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL CHECK (to_status IN ('INITIATED','QUARANTINED','SCANNING','AVAILABLE','REJECTED','DELETE_PENDING','DELETED')),
  evidence_version INTEGER NOT NULL CHECK (evidence_version >= 1),
  reason_code TEXT,
  occurred_at INTEGER NOT NULL,
  FOREIGN KEY (evidence_id) REFERENCES core_v2_project_evidence(evidence_id),
  UNIQUE (evidence_id, evidence_version)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_evidence_events_scope
  ON core_v2_project_evidence_events (project_id, workspace_id, evidence_id, evidence_version);
