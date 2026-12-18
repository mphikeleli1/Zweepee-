-- Record whether an inbound WhatsApp identity came through a verified provider webhook.
-- Legacy inbound rows remain unverified and cannot be used for outbound recipient resolution.
ALTER TABLE whatsapp_inbound_events ADD COLUMN identity_verified INTEGER NOT NULL DEFAULT 0
  CHECK (identity_verified IN (0, 1));

CREATE INDEX IF NOT EXISTS idx_whatsapp_inbound_verified_actor
  ON whatsapp_inbound_events(provider, actor_id, identity_verified, status, updated_at DESC);
