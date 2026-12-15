-- Enforce one active Core 2.0 journey per actor at the database boundary.
-- If pre-existing data violates this invariant, the index creation fails safely;
-- reconcile duplicate active records before applying this migration.
CREATE UNIQUE INDEX IF NOT EXISTS uq_core_v2_one_active_journey_per_actor
  ON core_v2_journeys (actor_id)
  WHERE status = 'ACTIVE';
