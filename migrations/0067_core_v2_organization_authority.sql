-- Universal organisation and delegated-authority foundation.
-- Supports businesses and other organisations without coupling membership to a single WhatsApp actor.
-- Role names are descriptive only: execution authority comes from explicit permission grants.
CREATE TABLE IF NOT EXISTS core_v2_organizations (
  organization_id TEXT PRIMARY KEY,
  organization_type TEXT NOT NULL CHECK (organization_type IN ('BUSINESS','HOUSEHOLD','SCHOOL','CHURCH','NGO','COMMUNITY','OTHER')),
  display_name TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','SUSPENDED','CLOSED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  created_by_actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS core_v2_businesses (
  business_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES core_v2_organizations(organization_id),
  display_name TEXT NOT NULL,
  branch_code TEXT,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','SUSPENDED','CLOSED')),
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_v2_businesses_org
  ON core_v2_businesses (organization_id, status);

CREATE TABLE IF NOT EXISTS core_v2_memberships (
  membership_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES core_v2_organizations(organization_id),
  actor_id TEXT NOT NULL,
  relationship TEXT NOT NULL CHECK (relationship IN ('OWNER','PARTNER','DIRECTOR','MANAGER','EMPLOYEE','CONTRACTOR','PROFESSIONAL','MEMBER','OTHER')),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','SUSPENDED','REVOKED')),
  granted_by_actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (organization_id, actor_id)
);
CREATE INDEX IF NOT EXISTS idx_core_v2_memberships_actor
  ON core_v2_memberships (actor_id, status);

CREATE TABLE IF NOT EXISTS core_v2_authority_grants (
  grant_id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL REFERENCES core_v2_memberships(membership_id),
  business_id TEXT REFERENCES core_v2_businesses(business_id),
  permission_key TEXT NOT NULL,
  max_amount_minor INTEGER CHECK (max_amount_minor IS NULL OR max_amount_minor >= 0),
  currency TEXT,
  valid_from INTEGER NOT NULL,
  valid_until INTEGER,
  status TEXT NOT NULL CHECK (status IN ('ACTIVE','REVOKED')),
  granted_by_actor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  CHECK (valid_until IS NULL OR valid_until > valid_from),
  CHECK ((max_amount_minor IS NULL AND currency IS NULL) OR
         (max_amount_minor IS NOT NULL AND currency IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_core_v2_authority_membership
  ON core_v2_authority_grants (membership_id, status, permission_key);
CREATE INDEX IF NOT EXISTS idx_core_v2_authority_business
  ON core_v2_authority_grants (business_id, status, permission_key);

CREATE TABLE IF NOT EXISTS core_v2_authority_audit (
  audit_id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES core_v2_organizations(organization_id),
  business_id TEXT REFERENCES core_v2_businesses(business_id),
  actor_id TEXT NOT NULL,
  action_key TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ALLOWED','DENIED','GRANTED','REVOKED','CHANGED')),
  details_hash TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_v2_authority_audit_org_time
  ON core_v2_authority_audit (organization_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_core_v2_authority_audit_actor_time
  ON core_v2_authority_audit (actor_id, created_at DESC);
