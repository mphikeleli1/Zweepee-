# Core 2.0 integration progress

Integration branch: `integration/core2-preserve-features-20261216`

Latest verified implementation commit: `892983e4b9071bb669107c3d142e007c4874be0f`

Latest documentation commit includes the state-continuity audit; the current branch also includes the read-only legacy-state inventory and employer-registration checkpoint coverage.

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
GitHub Actions run `49818527070` completed successfully for exact implementation commit `892983e4b9071bb669107c3d142e007c4874be0f`. Earlier full-suite evidence remains run `49814813175` on `62cc7c85296bd6d5345384b6fc271b33660963ef`: 1,218 tests passed, all 62 migrations replayed, preservation/index/application-pack/notification-uniqueness checks passed, and foreign-key check was clean.


- Added a provider-neutral typed WhatsApp inbound envelope at `src/core/transport/inboundEnvelope.js`. It preserves the original provider/event/actor identity and timestamp and distinguishes text, button, location, audio, document and image events. Media is represented only by opaque references; raw bytes and credentials are not accepted as content. Invalid identity, timestamps, coordinates, lengths and media references fail closed. Unit coverage is in `tests/core-v2-inbound-envelope.test.js`. This is a tested contract layer, not yet wired into the Worker or the Core coordinator; current production ingress remains legacy.

## Not complete — release blockers
- `src/worker.js` does not import or call `createCoreV2Runtime`. The authenticated webhook still parses Green-API/Meta messages, performs voice transcription and document/menu-photo special handling, constructs `WhatsAppSessionEngine`, runs the legacy front-door interpretation, and then calls `sessionEngine.handleIncomingMessage()`. The same legacy session engine is also instantiated in other webhook paths. This confirms the new Core is not yet on production ingress.
- The Worker’s existing inbound side-effect ledger, sender-lock/fencing, document intake, voice transcription, button/location handling and menu-photo extraction are production responsibilities that must be explicitly preserved or moved behind Core-owned deterministic adapters before replacing the handler. The new Core inbound event store is separate; it is not yet a drop-in replacement for those controls.
- No non-employment capability adapters have been implemented. Food ordering/delivery, Google, transport, payments, commerce, business services, travel and other preserved service families are not yet executable through Core 2.0.
- The current Core task/journey model has not yet been reconciled with all legacy KV, D1, Durable Object, queue, basket, order, approval, payment and provider-recovery state. The new compatibility reader only reads the durable `mrai_journey_state` checkpoint; the inventory is metadata-only and explicitly marks migration as not ready.
- Production Cloudflare D1 applied-migration ledger and live schema have not been independently reconciled.
- No full Worker dry-run or live WhatsApp Core 2.0 ingress test has been performed.
- No merge, production migration, secret change or deployment has occurred.

## Next engineering sequence
1. Reconcile the actual Cloudflare D1 applied-migration ledger/schema and indexes against the repository; prepare rollback/recovery evidence before any production migration proposal.
2. Complete a handler-by-handler ingress inventory, then define typed Core inbound events for text, voice transcription, buttons, locations, documents/media and provider callbacks, preserving original event identity, sender fencing and idempotency.
3. Extend the read-only compatibility layer from metadata inventory to a typed, conflict-detecting continuity contract for the exact legacy state shapes documented in `docs/core2-state-continuity-map.md`; retain each existing business table as authoritative until a reviewed ownership change.
4. Port service families into explicit deterministic capability adapters, preserving their existing state and provider safeguards. No legacy phrase router/session engine fallback.
5. Add adapter parity and real-world interruption/retry/replay tests for each service family.
6. Replace the Worker inbound route with a thin authenticated/deduplicated transport boundary that calls Core 2.0 only. Do not cut over while any preserved feature lacks a working Core adapter.
7. Add architecture tests forbidding production ingress from importing/calling legacy phrase routing and session orchestration.
8. Run full tests, migration rehearsal, Worker dry-run and independent review against one exact commit.
9. Keep production untouched until every release gate passes and explicit owner approval is given.
