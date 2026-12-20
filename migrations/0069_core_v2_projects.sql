-- Universal project workspace records. Domain payloads are encrypted by Core.
-- Project/work item detail stays provider-neutral and is shared across all professions.
CREATE TABLE IF NOT EXISTS core_v2_projects (
  project_id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL,
  owner_actor_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PROPOSED','ACTIVE','PAUSED','CLOSING','COMPLETED','CANCELLED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_v2_projects_owner_status_updated
  ON core_v2_projects (owner_actor_id, status, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_v2_projects_workspace_status_updated
  ON core_v2_projects (workspace_id, status, updated_at DESC);
