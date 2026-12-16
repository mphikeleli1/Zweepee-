# Core 2.0 integration progress

Integration branch: integration/core2-preserve-features-20261216
Latest verified implementation commit: 79ba6aae1c4c4b7d2741c516e837eb38ed50864e
Draft comparison PRs: #254 (Core source against integration branch) and #255 (integration branch against main). Do not merge either as a release.

## Completed in this work session
- Rechecked ancestry: #252 contains the #250 head; #250 descends from the #247 line. Recovery and checkout are part of the preservation baseline.
- Reconciled the complete migration directory and removed eight duplicate migration files introduced during the first integration pass. Retained the existing canonical 0055-0061 sequence.
- Corrected migration 0060 to preserve approved_snapshot_json and approved_snapshot_hash during its employment application table rebuild.
- Ran a focused disposable SQLite smoke test with representative application, event, recruitment-audit and notification rows. All four row counts and snapshot values were preserved; PRAGMA foreign_key_check returned no violations; candidate/vacancy uniqueness was removed as intended.
- Verified that 23 Core 2.0 source modules and 18 Core 2.0 tests already exist on the integration branch and are byte-identical to PR #233's source versions. They were present in the branch tree; they were not newly imported in this work session.
- Confirmed that src/worker.js still does not import or call createCoreV2Runtime. The Core runtime registers only employment candidate/CV task adapters. The broad capability registry is a catalogue, not evidence of working handlers.
- Investigated the latest GitHub Actions run for PR #255's merge commit: 1,214 of 1,216 tests passed. The two failures were both in tests/core-v2-feature-catalog.test.js: one stale catalogue reference to a nonexistent src/employment/jobMatching.js, and eight existing legacy source files omitted from the preservation catalogue.
- Corrected the feature catalogue: removed the nonexistent jobMatching.js reference and added the eight preserved employment/WhatsApp modules.
- Re-ran GitHub Actions after the catalogue correction. Full suite: 1,216 tests, 1,216 passed, 0 failed.
- Added a CI migration rehearsal that replays all 62 SQL migrations in filename order against a disposable SQLite database. It seeds linked candidate, employer, vacancy, application, application-event, recruitment-audit and notification rows before migration 0060; verifies all four dependent history rows and approved snapshot evidence survive; inserts a second application for the same candidate/vacancy; and runs foreign_key_check. The exact branch commit c8a38af passed both the full suite and this seeded migration rehearsal (run 49813258155).

## Not completed
- The 62-file blank-database replay and seeded migration-0060 preservation checks pass in CI.
- Core runtime now accepts explicit capability adapters by exact capability ID, validates the adapter contract, and builds a runtime registry that disables every capability without a deterministic registered adapter. No catalogue label alone can make a capability executable. Existing employment adapters remain registered; unimplemented service families fail at planning, before task persistence.
- Added tests for fail-closed unregistered capabilities and explicit registration. Exact integration commit `79ba6aae1c4c4b7d2741c516e837eb38ed50864e` passed 1,218 tests, zero failures, and all 62 SQLite migrations in run 49814083715.
- Actual Cloudflare D1 applied-migration ledger and schema have not been independently reconciled.
- Core 2.0 is not connected to production Worker ingress; the current Worker still calls the legacy intent classifier/session engine.
- No non-employment capability adapters have been implemented. Runtime injection is ready for explicit adapters but is not a substitute for those adapters.
- The 1,216/1,216 CI result validates the PR #255 merge commit that includes integration head 8d708a965536e5ad82f004023f8a765bf0f0fa98. It is not a production Worker dry-run or migration rehearsal.
- No Worker dry-run has been run on the latest integration branch head.
- No merge, production D1 migration, secret change or deployment has occurred.

## Next engineering sequence
1. Confirm the feature-catalogue correction passes CI on the exact new merge SHA.
2. Finish exact-baseline migration replay, dependent-FK/index review and data-preservation checks.
3. Trace all production ingress and session state paths; design a single typed Core boundary that preserves the existing durable state and external integrations.
4. Implement deterministic capability adapters for every preserved feature family. Do not cut over while the runtime only supports employment.
5. Add architecture guards proving production ingress cannot reach legacy phrase/session orchestration.
6. Run the full combined suite, migration rehearsal, Worker dry-run and independent review on the exact integration SHA.
7. Keep production untouched until all release gates pass and explicit owner approval is given.
