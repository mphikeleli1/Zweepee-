# Core 2.0 integration progress

Integration branch: `integration/core2-preserve-features-20261216`

Latest verified implementation commit: `62cc7c85296bd6d5345384b6fc271b33660963ef`

Latest documentation commit includes the state-continuity audit: `14ab2ec3cd77807dd88daaeeb35c3c80548f7d00`.

Draft comparison PRs: #254 (Core source against integration branch) and #255 (integration branch against main). Neither is approved for merge or release.

## Verified complete
- Preserved the #252 baseline, including #247 blocked-operation recovery, #250 execution recovery, and #251 customer checkout handoff.
- Reconciled the migration directory, removed eight duplicate migration files, and retained the existing canonical 0055–0061 sequence.
- Corrected migration 0060 so approved application snapshot JSON/hash are copied through the employment application table rebuild.
- CI replays all 62 SQL migrations in filename order against disposable SQLite, seeds linked candidate/employer/vacancy/application/event/audit/notification records before 0060, verifies those records and approved snapshot evidence survive, verifies a second application to the same vacancy is allowed, verifies all five rebuilt named indexes are present, verifies the 0061 application-pack snapshot columns remain, verifies notification deduplication is still enforced, and runs `PRAGMA foreign_key_check`.
- The feature catalogue now matches the preserved source tree rather than referring to nonexistent modules or omitting preserved modules.
- Core runtime accepts explicit deterministic capability adapters by exact capability ID. It rejects unknown or incomplete adapters; every adapter must implement `start()`, `advance()` and `reconcile()`. The runtime disables every capability without a registered adapter before planning can persist a task.
- Added a state-continuity audit at `docs/core2-state-continuity-map.md`. It records the existing `mrai_journey_state` source, restored legacy session fields, separate business records and the missing Core bridge. This is an audit only; no state migration or cutover has occurred.

## Latest CI evidence
GitHub Actions run `49814813175`, exact implementation commit `62cc7c85296bd6d5345384b6fc271b33660963ef`:
- 1,218 tests passed.
- 0 tests failed.
- All 62 migrations replayed successfully in disposable SQLite.
- All seeded preservation, index, application-pack column and notification-uniqueness checks passed.
- Foreign-key check clean.

## Not complete — release blockers
- `src/worker.js` does not import or call `createCoreV2Runtime`. Production inbound messages still flow through the legacy intent classifier and WhatsApp session engine.
- No non-employment capability adapters have been implemented. Food ordering/delivery, Google, transport, payments, commerce, business services, travel and other preserved service families are not yet executable through Core 2.0.
- The current Core task/journey model has not yet been reconciled with all legacy KV, D1, Durable Object, queue, basket, order, approval, payment and provider-recovery state.
- Production Cloudflare D1 applied-migration ledger and live schema have not been independently reconciled.
- No full Worker dry-run or live WhatsApp Core 2.0 ingress test has been performed.
- No merge, production migration, secret change or deployment has occurred.

## Next engineering sequence
1. Reconcile the actual Cloudflare D1 applied-migration ledger/schema and indexes against the repository; prepare rollback/recovery evidence before any production migration proposal.
2. Define typed inbound event handling for text, voice transcription, buttons, locations, documents/media and provider callbacks, preserving original event identity and idempotency.
3. Build the state compatibility layer for the exact legacy state shapes documented in `docs/core2-state-continuity-map.md`; retain each existing business table as the authoritative record until a reviewed ownership change.
4. Port service families into explicit deterministic capability adapters, preserving their existing state and provider safeguards. No legacy phrase router/session engine fallback.
5. Add adapter parity and real-world interruption/retry/replay tests for each service family.
6. Replace the Worker inbound route with a thin authenticated/deduplicated transport boundary that calls Core 2.0 only. Do not cut over while any preserved feature lacks a working Core adapter.
7. Add architecture tests forbidding production ingress from importing/calling legacy phrase routing and session orchestration.
8. Run full tests, migration rehearsal, Worker dry-run and independent review against one exact commit.
9. Keep production untouched until every release gate passes and explicit owner approval is given.
