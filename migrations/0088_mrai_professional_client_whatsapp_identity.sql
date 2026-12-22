-- Separate professional-client WhatsApp identity and consent relationships.
-- Worker-owned D1 only. Phone numbers are represented by keyed HMAC digests.
CREATE TABLE IF NOT EXISTS mrai_professional_client_whatsapp_invitations (
  invitation_hash TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  work_task_id TEXT NOT NULL,
  client_ref TEXT NOT NULL,
  engagement_id TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','ACCEPTED','DECLINED','REVOKED','EXPIRED')),
  created_at INTEGER NOT NULL,
  responded_at INTEGER,
  provider TEXT,
  inbound_message_id TEXT,
  CHECK (length(actor_id) BETWEEN 1 AND 160),
  CHECK (length(work_task_id) BETWEEN 1 AND 180),
  CHECK (length(client_ref) BETWEEN 1 AND 180),
  CHECK (length(engagement_id) BETWEEN 1 AND 180),
  CHECK (length(phone_hash)=64),
  CHECK (length(consent_version) BETWEEN 1 AND 80)
);
CREATE INDEX IF NOT EXISTS idx_mrai_prof_client_invite_phone
  ON mrai_professional_client_whatsapp_invitations(phone_hash,status,expires_at);
CREATE INDEX IF NOT EXISTS idx_mrai_prof_client_invite_owner
  ON mrai_professional_client_whatsapp_invitations(actor_id,work_task_id,status);

CREATE TABLE IF NOT EXISTS mrai_professional_client_whatsapp_links (
  actor_id TEXT NOT NULL,
  client_ref TEXT NOT NULL,
  engagement_id TEXT NOT NULL,
  work_task_id TEXT NOT NULL,
  phone_hash TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  consented_at INTEGER NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('GREEN_API','META_WEBHOOK')),
  inbound_message_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','REVOKED')),
  revoked_at INTEGER,
  PRIMARY KEY(actor_id,client_ref,engagement_id,phone_hash),
  CHECK (length(phone_hash)=64)
);
CREATE INDEX IF NOT EXISTS idx_mrai_prof_client_links_phone
  ON mrai_professional_client_whatsapp_links(phone_hash,status);
CREATE INDEX IF NOT EXISTS idx_mrai_prof_client_links_owner
  ON mrai_professional_client_whatsapp_links(actor_id,client_ref,engagement_id,status);
