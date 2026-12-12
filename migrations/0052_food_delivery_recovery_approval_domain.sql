-- Add a dedicated approval domain for paid food-order courier recovery.
-- Rebuild both ledger tables because SQLite CHECK constraints cannot be
-- extended in place. Existing reservations and immutable tombstones are copied
-- byte-for-byte before the original tables are replaced.
CREATE TABLE mrai_action_approval_locks_v2 (
  user_id TEXT PRIMARY KEY,
  approval_id TEXT NOT NULL UNIQUE,
  domain TEXT NOT NULL CHECK (domain IN (
    'SENTINEL', 'UNIVERSAL_EXECUTION', 'EMPLOYMENT_APPLICATION',
    'OFFICIAL_SUBMISSION', 'RESTAURANT_MENU', 'FOOD_DELIVERY_RECOVERY'
  )),
  action TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

INSERT INTO mrai_action_approval_locks_v2
  (user_id, approval_id, domain, action, resource_id, payload_hash, expires_at, created_at)
SELECT user_id, approval_id, domain, action, resource_id, payload_hash, expires_at, created_at
FROM mrai_action_approval_locks;

CREATE TABLE mrai_action_approval_tombstones_v2 (
  approval_id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN (
    'SENTINEL', 'UNIVERSAL_EXECUTION', 'EMPLOYMENT_APPLICATION',
    'OFFICIAL_SUBMISSION', 'RESTAURANT_MENU', 'FOOD_DELIVERY_RECOVERY'
  )),
  action TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  payload_hash TEXT NOT NULL CHECK (length(payload_hash) = 64),
  expires_at INTEGER NOT NULL,
  terminal_state TEXT NOT NULL CHECK (terminal_state IN ('CONSUMED', 'RELEASED', 'EXPIRED')),
  terminal_at INTEGER NOT NULL
);

INSERT INTO mrai_action_approval_tombstones_v2
  (approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, terminal_state, terminal_at)
SELECT approval_id, user_id, domain, action, resource_id, payload_hash, expires_at, terminal_state, terminal_at
FROM mrai_action_approval_tombstones;

DROP TABLE mrai_action_approval_locks;
DROP TABLE mrai_action_approval_tombstones;

ALTER TABLE mrai_action_approval_locks_v2 RENAME TO mrai_action_approval_locks;
ALTER TABLE mrai_action_approval_tombstones_v2 RENAME TO mrai_action_approval_tombstones;

CREATE INDEX idx_mrai_action_approval_expiry
  ON mrai_action_approval_locks(expires_at);
CREATE INDEX idx_mrai_action_approval_domain
  ON mrai_action_approval_locks(domain, resource_id);
CREATE INDEX idx_mrai_action_approval_tombstones_user
  ON mrai_action_approval_tombstones(user_id, terminal_at);
