-- Explicit, revocable binding between a project workspace and an organisation.
-- No WhatsApp message or project payload may create or alter this binding.
CREATE TABLE IF NOT EXISTS core_v2_project_workspace_authority (
  workspace_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES core_v2_organizations(organization_id),
  business_id TEXT REFERENCES core_v2_businesses(business_id),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','REVOKED')),
  created_by_actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (length(workspace_id) BETWEEN 1 AND 128)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_project_workspace_authority_org
  ON core_v2_project_workspace_authority (organization_id, status);
