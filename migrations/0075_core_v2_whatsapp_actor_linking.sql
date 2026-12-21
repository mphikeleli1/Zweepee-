-- Explicit one-time invitations bind an existing internal actor to a verified
-- WhatsApp direct-chat identity. No phone number is duplicated in this table.
CREATE TABLE IF NOT EXISTS core_v2_whatsapp_actor_link_invitations (
  invitation_id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL,
  workspace_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  code_hash TEXT NOT NULL UNIQUE CHECK (length(code_hash) = 64),
  status TEXT NOT NULL CHECK (status IN ('OPEN','REDEEMED','REVOKED','EXPIRED')),
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created_by_actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  redeemed_provider TEXT,
  redeemed_message_id TEXT,
  redeemed_at INTEGER,
  CHECK ((status = 'REDEEMED' AND redeemed_provider IS NOT NULL AND
          redeemed_message_id IS NOT NULL AND redeemed_at IS NOT NULL) OR
         (status <> 'REDEEMED' AND redeemed_provider IS NULL AND
          redeemed_message_id IS NULL AND redeemed_at IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_core_v2_whatsapp_link_invites_actor
  ON core_v2_whatsapp_actor_link_invitations(actor_id, status, expires_at);

CREATE TABLE IF NOT EXISTS core_v2_whatsapp_actor_links (
  actor_id TEXT PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider = 'GREEN_API'),
  inbound_message_id TEXT NOT NULL,
  verified_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','REVOKED')),
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoked_by_actor_id TEXT,
  CHECK ((status = 'ACTIVE' AND revoked_at IS NULL) OR
         (status = 'REVOKED' AND revoked_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_core_v2_whatsapp_actor_link_event
  ON core_v2_whatsapp_actor_links(provider, inbound_message_id);
CREATE INDEX IF NOT EXISTS idx_core_v2_whatsapp_actor_link_status
  ON core_v2_whatsapp_actor_links(status, verified_at);
