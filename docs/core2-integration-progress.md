# Core 2.0 integration progress

Integration branch: `integration/core2-preserve-features-20261216`

Latest verified implementation commit: `9c7d9eea0c3aa80799716235f027986aa965f2c0`

Latest documentation commit includes the state-continuity audit; the current branch also includes the read-only legacy-state inventory and employer-registration checkpoint coverage.

Draft comparison PRs: #254 (Core source against integration branch) and #255 (integration branch against main). Neither is approved for merge or release.

## Verified complete
- Preserved the #252 baseline, including #247 blocked-operation recovery, #250 execution recovery, and #251 customer checkout handoff.
- Reconciled the migration directory, removed eight duplicate migration files, and retained the existing canonical 0055–0062 sequence.
- Corrected migration 0060 so approved application snapshot JSON/hash are copied through the employment application table rebuild.
- CI replays all 63 SQL migrations in filename order against disposable SQLite, seeds linked candidate/employer/vacancy/application/event/audit/notification records before 0060, verifies those records and approved snapshot evidence survive, verifies a second application to the same vacancy is allowed, verifies all five rebuilt named indexes are present, verifies the 0061 application-pack snapshot columns remain and the 0062 typed inbound payload column is applied, verifies notification deduplication is still enforced, and runs `PRAGMA foreign_key_check`.
- The feature catalogue now matches the preserved source tree rather than referring to nonexistent modules or omitting preserved modules.
- Core runtime accepts explicit deterministic capability adapters by exact capability ID. It rejects unknown or incomplete adapters; every adapter must implement `start()`, `advance()` and `reconcile()`.
- Each adapter must declare a unique `supportedIntents` allowlist limited to intents assigned to that capability. Runtime availability is derived from the adapter's actual allowlist, not from a broad capability-family label. The planner rejects an unsupported intent before task persistence, and dispatch independently checks the allowlist immediately before invoking `start()`.
- Employment adapter allowlist is explicit: `JOB_SEEKING`, `CV_REQUEST`, and `APPLICATION_ANSWER_CORRECTION`. This declares supported intent entry points; it does not claim every employment sub-feature is production-live.
- Added a state-continuity audit at `docs/core2-state-continuity-map.md`. It records the existing `mrai_journey_state` source, restored legacy session fields, separate business records and the missing Core bridge. This is an audit only; no state migration or cutover has occurred.\n- Added `createLegacyFoodStateStore()` as a fenced Core-side food-state writer primitive. Food patches use the exact D1 source version and SHA-256 hash, preserve unrelated session fields, and cannot directly replace mixed-service `blockedOperations`. Public restaurant retry claims are scoped to the exact `PUBLIC_RESTAURANT_ORDER` operation, use expiring leases/cooldowns, redact claim tokens from returned operation data, and reject uncertain/expired/non-food operations. Tests cover stale-write conflicts, preservation of unrelated Google operations, invalid checkout patches, exact KFC operation claims, lease renewal, branch-selection updates, and CAS conflicts. This writer is not imported by the Worker and is not a live Core food adapter or cutover.
- Added `inspectLegacyFoodState()` as a typed, read-only continuity contract for food checkout and public restaurant retry state. It validates basket/quote/pricing invariants, binds KFC branch selection to its exact saved operation, classifies mixed `blockedOperations` entries by kind, and redacts internal claim tokens. It is not a writer, importer or live food adapter; `migrationReady` remains false.\n- Added `inspectLegacyFoodState()` as a typed, read-only continuity contract for the food checkout and public restaurant retry state. It validates basket/quote/pricing invariants, binds KFC branch selection to its exact saved operation, classifies mixed `blockedOperations` entries by kind, and redacts internal claim tokens. It is not a writer, importer or live food adapter; `migrationReady` remains false.

## Latest CI evidence
GitHub Actions run `49823676140` completed successfully for exact implementation commit `9c7d9eea0c3aa80799716235f027986aa965f2c0`: 1,254 tests passed, all 63 SQL migrations replayed successfully, and `PRAGMA foreign_key_check` was clean. The run includes real webhook regressions proving a blocked KFC request restores its saved Sandton operation and Retry proceeds through branch selection to a verified menu. This is automated test evidence, not a live WhatsApp production test. Earlier full-suite evidence remains historical; the current run supersedes it.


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

## Authoritative status update — 17 December 2026

This section supersedes the earlier ingress status above.

- PR #258 (WhatsApp Worker → Core 2.0 interpretation bridge) was merged into the feature-preserving integration branch. The full integration release PR #255 was then merged to `main` as commit `0effc0b607f974d033810be83a8a1bb586f81478`.
- The Worker's production natural-language classifier now defaults to `interpretWhatsAppWithCore` from `src/core/compatibility/whatsappIntentBridge.js`. That bridge calls Core's `interpretInboundMessage`, then adapts its validated intent, evidence and entities to the existing deterministic handler contract.
- Core 2.0 is the natural-language interpretation gate, not a replacement for the existing service execution layer. Deterministic handlers retain validation, authorization, approvals, state changes and external side effects. Do not route all services through the Core capability coordinator until each adapter is complete and parity-tested.
- Existing WhatsApp media preprocessing, sender fencing, idempotency, session/state continuity, recovery and the established service handlers remain in place. Food, payments/refunds, delivery, employment, heavyweights, NSFAS, Rule Books, Google and transport are preserved as execution paths.
- On the release head, GitHub Actions passed the full `npm test` suite (1,309 tests) and `npm run validate:migrations`. The Cloudflare Worker `wrangler deploy --dry-run` build also passed. The production deployment workflow remains push-to-main only and retains the production reviewer gate and encrypted D1 backup before migrations.
- These checks establish code/test/build readiness; they do not establish that production D1 migrations or the Worker deployment have completed. No live WhatsApp Core 2.0 production test is claimed here.


## Current Core 2.0 draft branch status — 18 December 2026

This section records the state of draft PR #296 on `core2-final-selection-contract-ci`; it does not replace the release gates above or imply a production cutover.

- The default Core runtime now composes `createUniversalExecutionRuntime(env)` when no execution service is explicitly injected. It exposes the resolved execution service and its registry to Core callers, and routes `prepareAction()` / `executeAction()` through the existing Core approval gateway. The universal execution service still requires the configured D1 binding and `EXECUTION_DATA_ENCRYPTION_KEY`; no key or production binding is created by this change.
- Regression coverage verifies default execution-service composition. The complete test workflow #6093 passed **1,380 tests**, with **0 failures**, and replayed all **65 SQL migrations**; `PRAGMA foreign_key_check` was clean.
- Cloudflare Worker dry-run workflow #839 passed for the same draft head. This is a build-only check; it is not a deployment or a live ingress test.
- Back-office remains deliberately partial: read-only profile/quote/invoice/customer/outstanding views are available through the Core adapter, while quote/invoice creation, marking invoices paid, sending documents and changing business profiles remain blocked. The legacy KV ledger/profile are still authoritative; no D1 migration or dual-write has been introduced.
- The production Worker still does not instantiate the Core 2.0 coordinator as its sole ingress. Service-family adapters, state continuity/import, handler parity, and the full Worker cutover remain release blockers. PR #296 remains draft and unmerged; no production migration, secret change or deployment has occurred.


- Follow-up verification on draft head `d32b4f898a708c88717680ad8cdae1a87c040c80`: Tests workflow #6094 and Cloudflare Worker dry-run #840 both completed successfully. The tests job and build job each report `success`. These are the latest verified checks for this documentation-only head; no additional test count is inferred from the workflow summary.
- Important execution boundary: composing the universal `ExecutionService` does not itself register business back-office, food, retail, transport or payment providers. The runtime registers Google Workspace only when all required OAuth/encryption bindings are present. Until each provider adapter is implemented, tested and connected through the approval gateway, its consequential operations remain unavailable. This is intentional fail-closed behavior, not completed service migration.

- Newly identified execution-recovery blocker: `ExecutionService.approveAndExecute()` atomically moves a record to `APPROVED` before calling the provider, but `recoverUnknown()` and the durable recovery lease currently claim only `UNKNOWN` records. A hard Worker termination after the APPROVED claim can therefore leave the action stranded before the error handler converts it to UNKNOWN. Do not enable consequential back-office or other provider writes until recovery can safely reconcile stale APPROVED records using a lease and provider idempotency lookup, without racing a still-running executor.


### Recovery safety audit — 18 December 2026

The crash-recovery blocker has been traced to the actual state transitions in `src/execution/index.js` and `src/execution/d1Store.js`:

- The initial `PREPARED → APPROVED` compare-and-set does not assign a recovery owner token or lease.
- The original executor's later `APPROVED → SUBMITTED`, `SUBMITTED → SUCCEEDED/UNKNOWN`, and exception transitions compare only the state, not an owner token.
- The D1 lease methods and in-memory equivalents claim, finish and release only rows already in `UNKNOWN`. They do not claim stale `APPROVED` rows.
- The execution store does not currently expose a token-owned compare-and-set transition for the original executor. A lease added only to the recovery worker would therefore not prevent a still-running original executor from racing a takeover.
- The existing provider lookup/idempotency contract is optional per adapter. Stale-APPROVED recovery must remain disabled unless the provider explicitly supports idempotency and authoritative lookup; unsupported providers require manual reconciliation, never blind replay.

**Required implementation before consequential writes:** atomically assign an owner token and lease when approval claims PREPARED; require that token on every subsequent transition by the original executor; permit takeover of an expired APPROVED lease only through an atomic conditional claim; reconcile through provider lookup; retry only on definitive NOT_FOUND with the identical idempotency key; and ensure a worker that loses ownership cannot write a later state. The lease must be renewable or safely bounded, and provider idempotency is still required because a timed-out original provider call may remain in flight. Add race tests covering a live slow executor, lease expiry/takeover, stale-owner writes, provider FOUND, definitive NOT_FOUND, ambiguous lookup, and providers without idempotency.

No code change has been made to widen recovery to APPROVED: doing so without the ownership protocol would introduce a duplicate-action risk. Existing UNKNOWN recovery remains separate. PR #296 stays draft, unmerged and undeployed.
