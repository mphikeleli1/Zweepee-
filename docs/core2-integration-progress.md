# Core 2.0 integration progress

Integration branch: `integration/core2-preserve-features-20261216`

Latest verified implementation commit: `79ba6aae1c4c4b7d2741c516e837eb38ed50864e`

Draft comparison PRs: #254 (Core source against integration branch) and #255 (integration branch against main). Neither is approved for merge or release.

## Verified complete
- Preserved the #252 baseline, including #247 blocked-operation recovery, #250 execution recovery, and #251 customer checkout handoff.
- Reconciled the migration directory, removed eight duplicate migration files, and retained the existing canonical 0055–0061 sequence.
- Corrected migration 0060 so approved application snapshot JSON/hash are copied through the employment application table rebuild.
- CI replays all 62 SQL migrations in filename order against disposable SQLite, seeds linked candidate/employer/vacancy/application/event/audit/notification records before 0060, verifies the records and approved snapshot survive, verifies repeat application to the same vacancy is allowed, and runs `PRAGMA foreign_key_check`.
- The feature catalogue now matches the preserved source tree rather than referring to nonexistent modules or omitting preserved modules.
- Core runtime accepts explicit deterministic capability adapters by exact capability ID. It rejects unknown or malformed adapters and disables every capability that has no registered adapter before planning can persist a task.
- The built-in runtime still registers only the employment candidate/CV adapter. This is deliberate fail-closed behaviour, not full service migration.

## Latest CI evidence
GitHub Actions run `49814083715`, exact integration commit `79ba6aae1c4c4b7d2741c516e837eb38ed50864e`:
- 1,218 tests passed.
- 0 tests failed.
- All 62 migrations replayed successfully in disposable SQLite.
- Foreign-key check clean.

## Not complete — release blockers
- `src/worker.js` does not import or call `createCoreV2Runtime`. Production inbound messages still flow through the legacy intent classifier and WhatsApp session engine.
- No non-employment capability adapters have been implemented. Food ordering/delivery, Google, transport, payments, commerce, business services, travel and other preserved service families are not yet executable through Core 2.0.
- The current Core journey/task model has not yet been reconciled with all legacy KV, D1, Durable Object, queue, basket, order, approval, payment and provider-recovery state.
- Production Cloudflare D1 applied-migration ledger and live schema have not been independently reconciled against the repository.
- No full Worker dry-run or live WhatsApp Core 2.0 ingress test has been performed.
- No merge, production migration, secret change or deployment has occurred.

## Next engineering sequence
1. Reconcile every existing index, trigger and foreign-key dependency affected by migration 0060; compare the real Cloudflare D1 applied-migration ledger/schema before proposing any production change.
2. Define typed inbound event handling for text, voice transcription, buttons, locations, documents/media and provider callbacks, preserving original event identity and idempotency.
3. Port service families into explicit deterministic capability adapters, preserving their existing state and provider safeguards. No legacy phrase router/session engine fallback.
4. Add adapter parity and real-world interruption/retry/replay tests for each service family.
5. Replace the Worker inbound route with a thin authenticated/deduplicated transport boundary that calls Core 2.0 only. Do not cut over while any preserved feature lacks a working Core adapter.
6. Add architecture tests forbidding production ingress from importing/calling legacy phrase routing and session orchestration.
7. Run full tests, migration rehearsal, Worker dry-run and independent review against one exact commit.
8. Keep production untouched until every release gate passes and explicit owner approval is given.
