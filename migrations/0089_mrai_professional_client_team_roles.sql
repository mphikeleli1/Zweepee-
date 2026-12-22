-- Add per-person roles to professional-client WhatsApp membership.
-- Existing links default to CONTRIBUTOR to preserve their current access.
ALTER TABLE mrai_professional_client_whatsapp_invitations
  ADD COLUMN member_role TEXT NOT NULL DEFAULT 'CONTRIBUTOR'
  CHECK (member_role IN ('CLIENT_LEAD','CONTRIBUTOR','VIEWER','CLIENT_DECISION_MAKER'));

ALTER TABLE mrai_professional_client_whatsapp_links
  ADD COLUMN member_role TEXT NOT NULL DEFAULT 'CONTRIBUTOR'
  CHECK (member_role IN ('CLIENT_LEAD','CONTRIBUTOR','VIEWER','CLIENT_DECISION_MAKER'));

CREATE INDEX IF NOT EXISTS idx_mrai_prof_client_team_roles
  ON mrai_professional_client_whatsapp_links(actor_id,client_ref,engagement_id,status,member_role);
