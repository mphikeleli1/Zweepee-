-- Business operational state belongs to a business, never directly to a WhatsApp actor.
-- The prior actor-keyed aggregate is retained for compatibility and is not used for new multi-business state.
CREATE TABLE IF NOT EXISTS core_v2_business_ledger_state (
  business_id TEXT NOT NULL PRIMARY KEY REFERENCES core_v2_businesses(business_id),
  organization_id TEXT NOT NULL REFERENCES core_v2_organizations(organization_id),
  status TEXT NOT NULL CHECK (status IN ('ACTIVE')),
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_v2_business_ledger_org_updated
  ON core_v2_business_ledger_state (organization_id, status, updated_at DESC);
