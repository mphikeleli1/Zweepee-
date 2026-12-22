-- Bind one private Vault item to one authenticated inbound media event.
-- NULL keeps existing and manually uploaded Vault items unchanged.
ALTER TABLE mrai_vault_items ADD COLUMN source_event_key TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_mrai_vault_items_owner_source_event
  ON mrai_vault_items(owner_key, source_event_key)
  WHERE source_event_key IS NOT NULL;
