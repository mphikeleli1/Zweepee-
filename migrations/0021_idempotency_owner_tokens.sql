-- Tie each in-flight idempotency claim to one execution owner.
-- Existing in-flight rows remain reclaimable after their stale timeout.
ALTER TABLE idempotency_events ADD COLUMN lock_token TEXT;
