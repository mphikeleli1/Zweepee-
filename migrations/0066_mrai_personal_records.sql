-- User-controlled encrypted memory and economic activity records.
-- Payloads are AES-GCM ciphertext; evidence/type labels are deliberately limited.
CREATE TABLE IF NOT EXISTS mrai_personal_controls (
  owner_key TEXT PRIMARY KEY,
  memory_enabled INTEGER NOT NULL DEFAULT 0 CHECK (memory_enabled IN (0, 1)),
  economic_records_enabled INTEGER NOT NULL DEFAULT 0 CHECK (economic_records_enabled IN (0, 1)),
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS mrai_personal_records (
  owner_key TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_type TEXT NOT NULL CHECK (record_type IN ('PURCHASE','RENT','INCOME','BILL','AIRTIME','EDUCATION','EMPLOYMENT','OTHER')),
  evidence_level TEXT NOT NULL CHECK (evidence_level IN ('USER_REPORTED','PROVIDER_CONFIRMED','INFERRED')),
  payload_ciphertext TEXT NOT NULL CHECK (payload_ciphertext LIKE 'mrai-record:v1:%'),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (owner_key, record_id)
);
CREATE INDEX IF NOT EXISTS idx_mrai_personal_records_owner_created
  ON mrai_personal_records(owner_key, created_at DESC);
