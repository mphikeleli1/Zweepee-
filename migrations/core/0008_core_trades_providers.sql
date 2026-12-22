-- Core D1: private tradesperson registration and consent-controlled public listing.
CREATE TABLE IF NOT EXISTS core_trades_providers (
  actor_id TEXT PRIMARY KEY NOT NULL CHECK (length(actor_id) BETWEEN 1 AND 128),
  business_name TEXT NOT NULL CHECK (length(business_name) BETWEEN 1 AND 160),
  trade TEXT NOT NULL CHECK (length(trade) BETWEEN 1 AND 120),
  specialisations_json TEXT NOT NULL,
  service_areas_json TEXT NOT NULL,
  experience_json TEXT NOT NULL,
  credential_claims_json TEXT NOT NULL,
  contact_method TEXT NOT NULL CHECK (contact_method IN ('WHATSAPP_ACCOUNT')),
  public_listing_consent INTEGER NOT NULL DEFAULT 0 CHECK (public_listing_consent IN (0,1)),
  verification_status TEXT NOT NULL DEFAULT 'PENDING_REVIEW'
    CHECK (verification_status IN ('PENDING_REVIEW','VERIFIED','REJECTED','SUSPENDED')),
  verification_evidence_json TEXT NOT NULL DEFAULT '[]',
  availability_status TEXT NOT NULL DEFAULT 'NOT_DECLARED'
    CHECK (availability_status IN ('NOT_DECLARED','AVAILABLE','LIMITED','UNAVAILABLE')),
  profile_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_trades_providers_match
  ON core_trades_providers(trade, verification_status, public_listing_consent, availability_status);
