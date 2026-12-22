-- Explicit change orders for accepted Trades jobs. Original quotes and approved scope remain immutable.
CREATE TABLE IF NOT EXISTS core_trades_job_variations (
 variation_id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id),
 provider_actor_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('SUBMITTED','ACCEPTED','DECLINED')),
 variation_json TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1 CHECK(version>=1),
 created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_core_trades_job_variations_one_pending ON core_trades_job_variations(job_id) WHERE status='SUBMITTED';
CREATE INDEX IF NOT EXISTS idx_core_trades_job_variations_job ON core_trades_job_variations(job_id,created_at ASC);
CREATE TABLE IF NOT EXISTS core_trades_job_variation_events (
 event_id TEXT PRIMARY KEY, variation_id TEXT NOT NULL REFERENCES core_trades_job_variations(variation_id),
 job_id TEXT NOT NULL REFERENCES core_trades_jobs(job_id), actor_id TEXT NOT NULL,
 actor_role TEXT NOT NULL CHECK(actor_role IN ('CUSTOMER','PROVIDER','SYSTEM')),
 event_type TEXT NOT NULL CHECK(event_type IN ('VARIATION_SUBMITTED','VARIATION_ACCEPTED','VARIATION_DECLINED')),
 details_json TEXT NOT NULL, recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_core_trades_job_variation_events_job ON core_trades_job_variation_events(job_id,recorded_at ASC);
CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_variation_events_no_update BEFORE UPDATE ON core_trades_job_variation_events
BEGIN SELECT RAISE(ABORT,'Trades job variation events are append-only'); END;
CREATE TRIGGER IF NOT EXISTS trg_core_trades_job_variation_events_no_delete BEFORE DELETE ON core_trades_job_variation_events
BEGIN SELECT RAISE(ABORT,'Trades job variation events are append-only'); END;
