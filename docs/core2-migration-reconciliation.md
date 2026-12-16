# Core 2.0 migration reconciliation

Status: migration files authored on integration branch; NOT rehearsed; NOT approved for production.

Preservation base: PR #252 head 8f68caf5a80456a21bbf62b5552a730138eeb974.
Latest authored migration head is recorded by the integration branch itself.

## Collision findings
The preservation chain already uses:
- 0049_scheduled_job_result_summary.sql
- 0050_employment_approved_application_snapshot.sql
- 0052_whatsapp_inbound_recovery_state.sql
- 0053_whatsapp_inbound_rejections.sql
- 0054_execution_recovery_leases.sql

Core 2.0 source PR #233 uses conflicting 0048/0049 identifiers and colliding 0052/0053 employment identifiers. Its migration files therefore must not be copied under their original names.

## Integration migration files
The following collision-free files now exist on the integration branch:
- 0055_core_v2_journeys.sql (the corresponding source SQL is the PR #233 0047 journey migration)
- 0056_core_v2_approvals.sql
- 0057_core_v2_one_active_journey_per_actor.sql
- 0058_core_v2_tasks.sql
- 0059_whatsapp_inbound_side_effect_guard.sql
- 0060_core_v2_inbound_events.sql
- 0061_core_v2_inbound_event_payload.sql
- 0062_employment_reapplication_history.sql
- 0063_employment_application_pack_snapshot.sql

The #247 change-file patch shows its prior 0051_employment_reapplication_attempts.sql was deleted; it is not being restored. The later #233 0052 reapplication-history migration is a distinct schema operation and has been assigned 0062.

## Mandatory validation before any merge or deployment
1. Enumerate the entire migrations directory at the exact integration commit and prove 0055-0063 are unique and ordered after every existing migration.
2. Inspect the complete integration schema and every preceding migration to confirm every referenced table and column exists at the correct point in sequence.
3. Rehearse all migrations 0055-0063 in order against a disposable SQLite database built from the exact preservation baseline; include representative existing application rows and foreign-key checks.
4. Specifically verify migration 0062 table rebuilds preserve all rows, indexes, foreign keys and notification/audit references; verify 0063 adds nullable-compatible snapshot fields.
5. Run all Core 2.0 D1 store tests and the full existing regression suite against the migrated disposable database.
6. Production D1 is untouched. These files are not permission to apply migrations.

No claim is made that this migration sequence is valid until the rehearsal passes.
