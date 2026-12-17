# Core 2.0 migration reconciliation

Status: canonical migration inventory reconciled; 62-file SQLite replay and seeded application-history preservation test passed in CI; production D1 reconciliation and deployment remain NOT approved.

Preservation base: PR #252 head 8f68caf5a80456a21bbf62b5552a730138eeb974.
Current integration branch: integration/core2-preserve-features-20261216.

## Collision findings

The preservation chain already uses:
- 0049_scheduled_job_result_summary.sql
- 0050_employment_approved_application_snapshot.sql
- 0052_whatsapp_inbound_recovery_state.sql
- 0053_whatsapp_inbound_rejections.sql
- 0054_execution_recovery_leases.sql

The complete migrations-directory inventory showed that the canonical Core/employment migrations 0056-0061 were already present, alongside eight duplicate files added in the initial integration pass. Those eight duplicate files have now been deleted. The canonical files are retained; no applied migration was changed or renumbered.

## Canonical sequence retained

- 0055_core_v2_journeys.sql
- 0056_core_v2_approvals_and_journey_invariant.sql
- 0057_core_v2_tasks_and_inbound_side_effect_guard.sql
- 0058_core_v2_inbound_events.sql
- 0059_core_v2_inbound_event_payload.sql
- 0060_employment_reapplication_history.sql
- 0061_employment_application_pack_snapshot.sql

## Data-preservation correction

Migration 0060 rebuilds employment_applications and dependent event, recruitment-audit and notification tables to remove the candidate/vacancy uniqueness restriction and allow a fresh application attempt. The original rebuild omitted approved_snapshot_json and approved_snapshot_hash, which are added by migration 0050. That would have discarded existing approved-application evidence.

The migration has been corrected to include both fields in the replacement table and copy them for every existing application. CI now replays all 62 SQL migrations in filename order on a disposable SQLite database. It seeds linked candidate, employer, vacancy, application, application-event, recruitment-audit and notification records immediately before 0060, then verifies the application and all three dependent history records survive, approved snapshot JSON/hash are unchanged, a second application for the same candidate/vacancy can be inserted, and `PRAGMA foreign_key_check` is clean. The exact commit `c8a38afab130ee881bfef11002e826252ce0ba88` passed this rehearsal and all 1,216 tests in run 49813258155.

This proves repository SQL replay and the seeded 0060 data-preservation case in SQLite. It does NOT prove the production Cloudflare D1 applied-migration ledger/schema matches the repository, nor does it prove D1-specific operational rollback.

## Remaining mandatory validation

1. Replay the complete migration history in order against a disposable database built from the exact preservation baseline.
2. Confirm the actual D1 schema and applied migration ledger match that baseline.
3. Check every foreign-key dependency and all table/index/trigger definitions affected by 0060.
4. Include representative legacy rows, multiple application attempts for one candidate/vacancy, audit/event/notification rows, approved snapshots and application-pack snapshots.
5. Run PRAGMA foreign_key_check, compare pre/post row counts and verify every preserved field.
6. Run the full test suite and Core 2.0 store tests on the exact integration commit.
7. Production D1 remains untouched. No merge, migration or deployment is authorized by this work.
