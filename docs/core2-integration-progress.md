# Core 2.0 integration progress

Integration branch: integration/core2-preserve-features-20261216
Latest work commit: see branch head.
Draft comparison PR: #254 (PR #233 source against the integration branch); do not merge.

## Completed in this work session
- Rechecked ancestry: #252 contains the #250 head; #250 descends from the #247 line. Recovery and checkout are part of the preservation baseline.
- Corrected the authoritative integration ledger and migration reconciliation notes.
- Enumerated the complete migrations directory (70 files) rather than relying on assumed numbering.
- Found and removed eight duplicate Core/employment migration files added in the initial integration pass. Retained the existing canonical 0055-0061 sequence.
- Found that migration 0060 omitted the approved application snapshot fields introduced by migration 0050. Corrected it to preserve approved_snapshot_json and approved_snapshot_hash.
- Ran a focused disposable SQLite smoke test with representative application, event, recruitment-audit and notification rows. All four row counts and snapshot values were preserved; PRAGMA foreign_key_check returned no violations; candidate/vacancy uniqueness was removed as intended.

## Not completed
- Full historical migration replay against a complete disposable baseline has not been run.
- Actual Cloudflare D1 applied-migration ledger and schema have not been independently reconciled.
- Core 2.0 JavaScript runtime and tests have not been imported into this branch.
- No Core 2.0 import into the real Worker entrypoint has been made.
- No non-employment capability adapters have been implemented.
- No test suite or Worker dry-run has been run on the latest integration branch head.
- No merge, production D1 migration, secret change or deployment has occurred.

## Next engineering sequence
1. Finish exact-baseline migration replay, dependent-FK/index review and data-preservation checks.
2. Import Core 2.0 source modules and tests without importing PR #233's legacy Worker changes.
3. Build the typed universal ingress boundary and deterministic service adapters.
4. Prove every existing feature family remains reachable through Core and run the combined suite.
5. Keep production untouched until the release gates pass and explicit owner approval is given.
