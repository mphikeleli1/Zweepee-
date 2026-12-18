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


### Real-world cross-service acceptance scenarios — 18 December 2026

These scenarios are release acceptance tests for the universal coordinator, not claims that the named services are currently migrated or live. Every scenario must be exercised through the same Core ingress and deterministic capability/approval/execution boundaries.

1. **Accommodation + transport + timing:** A user asks for accommodation near a named hospital and transport from an airport. Core must clarify dates, passenger/room counts and location; compare only verified availability/quotes; keep accommodation and transport as separate tasks with linked context; obtain separate exact approvals; and preserve a confirmed booking if the other provider is unavailable. It must never invent availability or silently substitute a different property, route or price.
2. **Government application + supporting documents:** A user asks for help with a Home Affairs, SASSA, NSFAS or SARS process and sends documents in later messages. Core must identify the exact authority/process, collect only required fields, classify documents through a typed media path, preserve consent and source evidence, and distinguish preparation from official submission. No submission or legal/professional advice is implied by document intake.
3. **Business back office + customer follow-up:** A business owner asks who owes money, requests an invoice, asks to mark an older invoice paid and wants the invoice sent. Core must keep the read-only outstanding-balance result separate from the three consequential writes; validate the customer and invoice; preview each write; require a distinct approval for each action; verify payment status against authoritative evidence; and never mark paid merely because the owner says a payment was made. Legacy KV records remain authoritative until a reviewed migration.
4. **Food order + courier + payment:** A user orders from any supported merchant, changes an item/address, then sends a correction while a courier quote or checkout is pending. Core must resolve the merchant generically (not hard-code KFC), bind quote and pricing to the exact basket/address/version, invalidate stale approvals after material changes, and reconcile payment/order/courier outcomes independently. A timeout must not trigger a duplicate order or charge.
5. **Employment + CV + application:** A candidate requests a role, updates a CV, then asks to apply to a vacancy. Core must preserve candidate-declared facts, distinguish confirmed facts from assumptions, keep salary separate from the CV, show the exact application pack and destination, and require approval for that specific application. A rejected or withdrawn application must not silently block a later re-application where the rules permit it.
6. **Google + document sharing:** A user asks to find a document, edit it and share it with a named person. Read, edit and share are separate scopes/actions; the recipient, file, content and permission must be previewed. Approval to edit must not authorize sharing. OAuth expiry, revoked access and ambiguous provider outcomes must preserve the draft and resume without duplicate files or unintended disclosure.
7. **Multi-intent interruption and correction:** A user combines unrelated requests, answers one clarification, interrupts with an urgent different request, then returns to the first. Core must maintain independent task identities, park/resume the right journey, bind each answer to the currently owned question, and reject stale answers without corrupting another task.
8. **Webhook replay, provider timeout and worker crash:** Deliver the same inbound event more than once; terminate a Worker after an approval claim or during a provider call; then retry/reconcile. The result must be one logical action, with owner-fenced state transitions, provider idempotency where supported, authoritative lookup, and an explicit UNKNOWN/manual-reconciliation state where certainty is impossible.
9. **Unavailable service or unsupported request:** If a provider, adapter, authority endpoint or required permission is unavailable, Core must say exactly what it could and could not do, preserve collected data safely, avoid falling back to phrase routing or a different unapproved provider, and offer a valid next step. No false completion message.

**Cross-scenario invariants:** actor/account isolation; exact task and action ownership; no generic approval reuse; immutable preview/version binding; one authoritative writer per business record; durable interruption/resume; inbound event idempotency; no model-generated execution parameters without deterministic validation; provider receipts/evidence for success; redaction of secrets and sensitive document contents from logs; and no legacy fallback after Core has claimed the event.

**Acceptance evidence required:** automated unit and integration tests for each scenario, provider fakes that model delayed/ambiguous outcomes, migration/state continuity checks, Worker ingress tests, and an exact-SHA dry-run. A scenario is not complete because its adapter is registered or its happy path passes. The full failure/recovery path must pass before the service is declared migrated.


### Platform-wide tender and destination acceptance (18 December 2026)

- Explicitly included public tenders/procurement as a first-class service family, not merely a destination link or an employment skill. Existing legacy destination tests recognise `TENDERS` and `etenders.gov.za`, but the current Core schema has no dedicated `PUBLIC_TENDERS` intent or deterministic tender adapter. This remains an open migration gap.
- Added the tender journey acceptance contract: authoritative opportunity discovery and freshness; closing date/timezone; buyer and tender identity; eligibility and supplier profile; briefing/site-visit and addendum tracking; mandatory returnables and document validity; bid/no-bid preparation; truthful response-pack assembly; exact buyer/tender/version/files preview; action-specific submission approval; authoritative receipt verification; and safe timeout/replay handling. No invented credentials, eligibility, pricing or successful-lodgement claims.
- Added the interruption cases: later document uploads, supplier-detail corrections, addenda, switching tenders and returning after deadlines. Corrections invalidate affected previews only; expired deadlines block submission; ambiguous provider outcomes require reconciliation, not duplicate submission.
- Reaffirmed the platform-wide acceptance rule: all legacy destinations and service families must be inventoried and mapped to the same Core ingress, then to explicit deterministic capability adapters with state continuity, authorization, approval, replay and recovery parity. A destination catalogue entry, search link, adapter registration or happy-path test is not migration proof.
- The scope explicitly includes Home Affairs, SASSA, NSFAS, SARS, CIPC, municipalities, agriculture, accommodation/housing, travel, transport, legal/CCMA, health, insurance, employment, education, business registration/back office, food/retail/delivery, payments/disputes, Google/productivity and any additional service found in the repository. Service adapters may differ; the natural-language gate may not.
- No production migration, merge or deployment. PR #296 remains draft and unmerged.


### Public tenders: canonical Core intent added, execution remains disabled (18 December 2026)

- Added `PUBLIC_TENDERS` as a distinct canonical interpretation intent and `public.procurement` as a dedicated capability domain. This prevents tender requests from being collapsed into job seeking or generic business assistance.
- Added a dedicated feature inventory entry tied to the existing eTenders provider declaration, destination registry, heavyweight preparation guide and regression tests. Added interpreter guidance for evidence-grounded buyer, tender reference, category, deadline and supplier facts.
- The runtime deliberately has no tender adapter, so `public.procurement` remains `DISABLED` and Core planning fails closed. The legacy eTenders guide remains preparation-only behind the existing Core interpretation bridge; this is not a connected eTenders integration or Core task-runtime migration.
- Canonical coverage is now **40 intents across 24 capability domains**. Five domains have built-in adapter registrations; 19 remain disabled, including tenders. The registration count is not a claim of full feature parity.
- Added regression coverage for distinct tender classification/routing and fail-closed Core planning. Fresh CI for the resulting head is required before this change is considered validated.


### Tender intent implementation validation (18 December 2026)

- Tests workflow #6108 on implementation commit `3d6fe7026362ca14282be5add67bbe9437fd04be`: **1,383 passed, 0 failed**. All 65 SQL migrations replayed successfully and `PRAGMA foreign_key_check` was clean.
- Cloudflare Worker dry-run #854 on that same implementation commit: **passed**. This is a build-only check, not a deployment or live WhatsApp ingress proof.
- The checks include the new distinct `PUBLIC_TENDERS` intent, evidence-bound tender buyer/reference entities, fail-closed `public.procurement` planning without an adapter, and preparation-only routing to the existing eTenders guide.
- Later commits `34a205c` and `f12a59d` only refresh the capability audit documentation and counts; no runtime code changed after the tested implementation commit.
- PR #296 remains draft, open and unmerged. No production migration or deployment was performed. Tender execution remains disabled until its deterministic adapter, source verification, submission approval and receipt/recovery controls are built and tested.

## The 18 heavyweight verticals — mandatory Core 2.0 preservation scope (18 December 2026)

The product owner has confirmed the following 18 verticals as mrAI's anchor tenants. This list supersedes any narrower interpretation of "heavyweights". Preserve their existing rulebooks, journeys, feature logic, data contracts, source references and regression tests; connect them to the same Core 2.0 ingress and task/capability ownership. Do not replace existing verticals with empty catalog entries or infer migration completion from registry presence.

The authoritative machine-readable crosswalk is `src/core/planning/heavyweightVerticals.js`. It records the vertical-to-Core-capability mapping, preserved feature-catalogue IDs, existing source modules, in-scope services and known gaps. `src/core/planning/capabilityRegistry.js` exposes each vertical on the same capability descriptors consumed by the Core planner. The mapping is inventory/ownership metadata only: it does not enable a provider, turn on a disabled adapter, or claim live execution.

The 18 verticals are:
1. Accommodation — short/long stay, rentals, leases, tenant screening and RHA.
2. Education — schools, TVET, universities, NSFAS, matric rewrites, AI marking and placement.
3. Immigration & Diaspora — visas, permanent residency, citizenship, expats and cross-border.
4. Family & Life Events — births, marriages, deaths, estates, lobola and customary marriage.
5. Home Affairs — IDs, passports, birth/death/unabridged certificates and appointments.
6. SASSA — grants, reviews, appeals, pay dates and child/foster/care dependency grants.
7. Health — clinics, hospitals, OPD queues, medical aid, HPCSA practitioners and maternal health.
8. Jobs & Careers — Twelve Sector Pathways, learnerships, SETAs, matching, CVs and UIF.
9. Business & Enterprise — SME registration, B-BBEE, compliance, funding, ESD and back office.
10. Tenders — eTenders, provincial, municipal, SOE and corporate procurement, and bid preparation.
11. Legal — CCMA, courts, protection orders, affidavits, oaths and customary-law navigation.
12. Property & Municipal — rates, by-laws, complaints, building plans, valuations and transfers.
13. Transport — licensing, vehicle registration, fines, scholar transport and other non-e-hailing transport.
14. Finance & Tax — SARS, returns, VAT, provisional tax, banking, credit and debt.
15. Groups & Stokvels — stokvels, burial societies, buying pools, churches, clubs and co-operatives.
16. Insurance — cover, claims, renewals and medical schemes.
17. Public Service & Government — national, provincial, municipal, SOE navigation and grievances.
18. Safety & Security — panic dispatch, SAPS navigation, protection and victim support.

**Only e-hailing booking and driver dispatch are parked.** The rest of Transport & E-Hailing—including licensing, registration, fines, courier/goods transport and scholar transport—continues in the migration scope. The machine-readable crosswalk marks this exclusion explicitly.

Source review confirms substantial existing implementations, including the Home Affairs rulebook's separate ID/passport, birth, death, deceased-estate, marriage-record and visa/citizenship journeys; accommodation/Rental Housing Rule Books; the education profile/application domain; SASSA, SARS, tender, health, legal, municipal, licensing, agriculture, regulatory and stokvel heavyweight guides; candidate CV/job-matching modules; and business profile/ledger/quote/invoice modules. These are to be preserved and migrated, not rewritten from scratch.

**Do not overstate current readiness.** The Core runtime still has only a small set of registered task adapters. The new crosswalk proves that all 18 verticals have explicit Core capability ownership and points to preserved source features; it does not prove production Worker ingress, complete state migration, provider connectivity or end-to-end execution. Existing gaps are recorded per vertical in the manifest. Examples include live DHA/SASSA/tender submissions, education sub-services such as matric rewrites/AI marking/placement, emergency dispatch/SAPS connectivity, live accommodation providers and consequential back-office writes.

Migration acceptance for each vertical requires:
- preserve and inventory all existing source modules, journeys, rulebooks, data stores and regression tests;
- route every natural-language request through the one Core 2.0 ingress, with vertical/capability resolution from validated intent and evidence—not independent phrase gates;
- deterministic adapters for supported actions, with explicit disabled/preparation-only status where a verified provider is absent;
- actor-scoped state continuity across clarification, interruption, correction, resume and multi-intent requests;
- action-specific approval, immutable preview/version binding, idempotency, authoritative provider receipts and safe unknown-outcome recovery;
- real-world acceptance and regression tests covering happy paths, ambiguity, provider failure, timeout, duplicate inbound events and interrupted journeys.

The crosswalk is guarded by `tests/core-v2-heavyweight-verticals.test.js`. It asserts all 18 verticals are represented exactly once, every mapping points to existing Core capabilities and feature-catalogue entries, and e-hailing is the only explicitly parked workflow. It also prevents the inventory from claiming that these capability descriptors are live adapters.

## Explicit Core 2.0 intent contracts for the 18 heavyweight verticals (18 December 2026)

The 18 heavyweight verticals remain preserved as the platform's anchor service families. Their source modules, Rule Books, guides, education/employment domains, destination registry, business back office and regression suites are retained. The crosswalk now declares explicit `intentIds` for every vertical and verifies each intent through the canonical Core schema, capability registry, intent-scoped entity schema, confidence threshold and preserved feature catalogue.

Seven additional canonical intents remove broad-intent ambiguity:
- `ACCOMMODATION` — rentals, leases, short/long stays and tenant screening.
- `IMMIGRATION_DIASPORA` — visas, permanent residence, citizenship and diaspora administration.
- `FAMILY_LIFE_EVENTS` — births, marriages, deaths, estates, lobola and customary family-event navigation.
- `PROPERTY_MUNICIPAL` — property transfers/valuations and municipal property matters.
- `GROUPS_STOKVELS` — stokvels, burial societies, buying pools, churches, clubs and co-operatives.
- `PUBLIC_SERVICE_GOVERNMENT` — national/provincial/municipal departments, SOEs and public-service grievances.
- `SAFETY_SECURITY` — personal safety, SAPS navigation, protection and victim support.

These intents are included in the model's structured-output allowlist, deterministic intent-to-capability mapping, exact-evidence entity schema and confidence thresholds. Interpreter instructions distinguish them from neighbouring jobs, travel, generic business, legal, government and payment requests. Existing intents continue to anchor Education, Home Affairs, SASSA, Health, Jobs, Business, Tenders, Legal, Transport, Finance and Insurance.

**Scope boundary:** only e-hailing ride booking and driver dispatch remain parked. Vehicle/driver/operator licensing, vehicle registration, fines, scholar transport, courier and goods transport continue in scope. The crosswalk and tests do not claim live provider access or full task-runtime migration: capabilities without a registered deterministic adapter remain disabled at runtime. Next migration work must connect these contracts to durable task adapters and the production Core ingress while preserving existing state and recovery semantics.

Regression coverage now checks every vertical's declared intents exist in `CORE_INTENTS`, route only to one of its declared Core capability IDs, have entity/confidence contracts, and resolve to one of that vertical's preserved feature entries. The same test continues to assert exactly 18 verticals and e-hailing as the sole parked workflow.


## Typed inbound event ordering hardening (18 December 2026)

The isolated Core 2.0 typed-event coordinator now claims the provider event in the durable Core inbound-event store **before** modality preparation or AI interpretation. A duplicate delivery therefore replays the recorded result without repeating media transcription/preparation or Core interpretation. Pre-handler failures are finalized as non-retryable results for that provider event; the user can submit a fresh message after the underlying issue is resolved. Failures after a handler may have begun retain the existing recovery-required/reconciliation path.

Regression tests assert that duplicate typed events do not repeat modality preparation, Core interpretation or handler execution, and that failed interpretation is recorded rather than silently left in PROCESSING.

This is an isolated coordinator improvement only. It does not replace the production Worker's existing WhatsApp inbound ledger, sender fencing, media preprocessing or legacy session engine, and it does not mean typed Core ingress is live in production. The production Worker remains on the existing interpretation bridge plus legacy deterministic handlers until the full state, adapter and recovery parity work is completed.


## WhatsApp bridge boundary regression coverage (18 December 2026)

The isolated createWhatsAppCoreBridge now has regression coverage for provider identity, text routing, BUTTON, LOCATION, AUDIO, VIDEO and STICKER preservation, sender-fence rejection before Core mutation, and malformed provider-event rejection. VIDEO and STICKER are preserved as distinct typed content values with opaque media references; they are not flattened into text.

Validation on commit 66316abd538c3b8f2e3058627d13358fb54928f1 completed successfully:
- Tests workflow run #6181 (run ID 50243284177): success.
- Cloudflare Worker dry-run build #927 (run ID 50243284195): success.

This remains boundary-level test coverage, not production integration. The production Worker still does not instantiate createCoreV2Runtime or route its authenticated webhook events through createWhatsAppCoreBridge. The runtime's typed-event coordinator also has no default modality adapters: BUTTON, LOCATION, AUDIO, DOCUMENT, IMAGE, VIDEO and STICKER require explicitly registered adapters. Until those adapters and the Worker state/recovery bridge are implemented and tested, typed Core ingress is not production-ready.


## Multiple active journey disambiguation (18 December 2026)

Core 2.0 no longer rejects every inbound event simply because an actor has more than one active journey. The typed inbound coordinator now supplies all actor-owned active journey candidates, including each exact journey/question/version reference and its answer validator, to the interpreter. The interpreter must identify exactly one matching candidate before an ANSWER, HELP or MIXED disposition can refer to it. A new independent request can be recognised without being forced into an unfinished journey; an ambiguous or invalid reference fails closed. The legacy single-active-journey context remains the final prompt line for compatibility with existing consumers.

Regression coverage verifies selection of the exact matching journey, rejection of unknown references, and typed inbound coordinator handoff of multiple active journeys. A follow-up CI run exposed two compatibility issues: NEW_REQUEST must retain a valid reference to the journey it is parking, and the new prompt line must not follow the legacy active-journey JSON line. Both were corrected.

Validation on commit a9549695be1a15291e65cc6d3f3578503b56f01e completed successfully:
- Tests workflow run ID 50244480053: success.
- Cloudflare Worker dry-run build run ID 50244479971: success.

This improves Core's interpretation and typed-coordinator boundary only. It does not yet wire the production Worker into the Core runtime, register production modality adapters, or migrate active legacy journey state.


## Legacy WhatsApp bridge: Core-owned multi-journey selection (18 December 2026)

The production Worker's existing WhatsApp interpretation path already supplies the actor's active legacy journey contexts to the compatibility bridge. The bridge previously performed a deterministic exact-control preselection before calling Core, and otherwise replaced multiple unfinished journeys with a synthetic single journey. That meant Core did not receive the actual candidate set.

The bridge now converts each supplied legacy journey into its own stable, version-bound Core reference and passes the complete candidate set to the universal interpreter. It no longer selects a journey by matching raw message text or aliases before AI interpretation. Core must return the exact journey/question/version reference for ANSWER or HELP; the bridge maps that validated reference back to the corresponding legacy journey only after Core accepts it. If Core cannot distinguish the intended journey, the existing clarification path is retained and no journey is advanced.

Regression tests now exercise cross-service and cross-merchant candidate sets, including overlapping controls that require clarification rather than deterministic preselection.

Validation on commit 2dcfc2c8dd55839ed57fbe95e00bce3190bd2c6c completed successfully:
- Tests workflow run ID 50244833133: success.
- Cloudflare Worker dry-run build run ID 50244833157: success.

This is an improvement to the production Worker's current Core interpretation bridge, not a cutover to the Core task/runtime execution layer. Legacy deterministic handlers still own downstream execution; production typed-media ingress and full durable journey migration remain outstanding.


A follow-up regression test on commit b2fbe7abefef52944e4d4eaaa0c15420ac9698d9 verifies that a genuinely new request (including the existing KFC typo example) is still recognised as a separate task while multiple legacy journeys remain active, without marking any old journey as answered. Validation:
- Tests workflow run ID 50244963579: success.
- Cloudflare Worker dry-run build run ID 50244963517: success.


## Core text coordinator: multiple active journeys and independent requests (18 December 2026)

The main Core text coordinator previously rejected an actor with more than one ACTIVE journey before invoking the interpreter, despite the interpretation schema already supporting a list of exact active journey references. This created a mismatch between the Core schema and the actual orchestration path.

The coordinator now resolves and validates the answer contract for every active journey, passes the full candidate set to the interpreter, and accepts ANSWER/HELP/MIXED only when the returned journey ID, question ID and state version identify one exact actor-owned active journey. It does not select the first journey or infer selection from message text. A NEW_REQUEST is not attached to an arbitrary active journey; existing active journeys remain unchanged by that request.

Regression coverage verifies:
- an answer advances only the exact selected journey among multiple active journeys;
- an independent new request creates its own task without arbitrarily parking or mutating either active journey.

Validation:
- Commit `409a734e0852e8aecb821ac5fd1210c6773f61f5`: Tests workflow #6203 (run ID 50245648927) passed; Cloudflare Worker dry-run #949 (run ID 50245648990) passed.
- Earlier incremental Core coordinator commits were also validated; the final test commit above is the latest validated head.

**Production integration remains incomplete.** Inspection reconfirmed that `src/worker.js` still owns authenticated webhook ingress, the existing WhatsApp inbound-event claim, sender-lock fencing, tracked outbound side effects, media preprocessing, document-intake authorization and legacy session execution. It does not instantiate `createCoreV2Runtime` or call `createWhatsAppCoreBridge`. The Core runtime requires D1/Workers AI and explicit deterministic capability/modality adapters; its default modality adapter map is empty. The isolated Core inbound-event ledger is separate from the Worker's existing inbound-event ledger. A naive bridge call would risk duplicate claims, inconsistent replay outcomes, or bypassing existing side-effect/recovery controls.

Therefore no Worker cutover has been made. The next integration work must provide a single event-claim/replay authority or a formally coordinated claim handoff, bind Core writes to the existing sender-lock fence, and register/test per-modality adapters and deterministic handlers against the existing legacy journeys before changing production routing. The back-office adapter remains read-only and its four consequential writes remain disabled pending their separate action-specific approval/execution migration. Production remains untouched.


## Shared WhatsApp/Core inbound ledger: verified compatibility findings (18 December 2026)

The Core runtime now accepts an injected inbound-event store instead of always constructing its own D1 store. The injected contract is validated for `claim`, `complete`, `markRecoveryRequired`, `recordPreparedResult`, and `reclaimRecovery`. Tests cover acceptance and rejection of incomplete injected stores.

Validation on commit `916453a6bbf9423b5329df5772a5b7c3d3cfbbc4`:
- Tests workflow #6206 passed.
- Cloudflare Worker dry-run #952 passed.
- PR #296 remains draft and unmerged; production has not been deployed.

Further schema inspection confirms the existing Worker ledger is not a drop-in implementation of the Core event-store interface:

- `whatsapp_inbound_events` is keyed by provider/message ID and is referenced by `whatsapp_inbound_actions`; that action table is the durable outbound side-effect/idempotency ledger and must remain intact.
- Existing lifecycle states are PROCESSING, RETRYABLE, COMPLETED and UNCERTAIN. Core currently expects PROCESSING, COMPLETED and RECOVERY_REQUIRED with a separate claim lease and result record.
- The Worker ledger tracks `processing_phase` (SAFE_PREPARATION, SESSION_MUTATION, SIDE_EFFECT), `side_effect_started_at`, recovery attempts and an encrypted replay payload. Automatic replay is constrained to safe preparation.
- Core's current D1 event store persists actor ID, content hash, message text, event timestamp, typed payload, claim lease and result JSON in a separate table. Its generic 120-second processing lease and recovery-required semantics do not directly preserve the Worker's five-minute stale-event handling and phase-aware quarantine.
- The existing Worker claims the event before transcription/session processing, and its send wrapper marks SIDE_EFFECT and writes to the existing action ledger. The Core runtime is not yet instantiated in the Worker, and the production front door still routes through the existing session engine after its current AI interpretation bridge.

**Integration decision:** do not point Core at `whatsapp_inbound_events` or remove the Core ledger until a dedicated compatibility adapter and migration prove the following in tests: exact actor/message-hash binding; preservation of encrypted replay data; a single atomic claim token; compatible state transitions; phase-aware recovery that never replays after session mutation or side effects; and continued foreign-key/action-ledger idempotency. The Worker must pass its verified sender-lock fence into Core writes and outbound sends. A Core claim must not be made in addition to an already-held Worker claim.

The next implementation should build and test this compatibility boundary in isolation, then connect one explicitly allowlisted, preparation-only route behind it. It must not switch the universal production front door while the remaining capability adapters and legacy execution contracts are still incomplete. Text, voice, buttons, location, documents, images and other modalities must retain their current handling until each has a tested Core adapter. Back-office read-only access and its four disabled consequential writes remain unchanged.


## Preclaimed WhatsApp event-store boundary (18 December 2026)

Added `src/core/transport/preclaimedWhatsAppInboundEventStore.js` as a fail-closed adapter seam for the future Worker-to-Core handoff. The Core message hash is bound during `claim()` because the Worker obtains its transport claim before transcription and Core normalization.

The facade:
- accepts a fixed provider, event ID, actor ID and Worker-issued claim token, then binds the SHA-256 Core message hash to that existing claim;
- verifies the exact identity and current durable claim ownership before Core lifecycle writes;
- returns the existing Worker token from `claim()` and performs no second insert or lease acquisition;
- delegates prepared-result, completion and recovery-required writes to explicit durable callbacks;
- refuses to mint or reclaim a Worker token. Recovery must first be performed by the Worker transport ledger, after which a new facade can be constructed with the new token.

The ownership callback is required to verify the persisted provider, event, actor, message hash, token and PROCESSING state. It must not merely trust the in-memory identity. The facade is not yet wired into `src/worker.js`; no production routing was changed.

Regression tests cover successful preclaim verification without a second claim, provider/event/actor/hash conflicts, lifecycle callback delegation, lost ownership, Worker-owned recovery and missing callback rejection.

Validation on latest code commit `d3df6795e1c72301555ae62ef72b88cfc08c8bd6`:
- Tests workflow #6210 passed.
- Cloudflare Worker dry-run #956 passed.
- PR #296 remains draft and unmerged; production remains untouched.


## Worker-owned Core event persistence (18 December 2026)

Added migration `0065_whatsapp_core_inbound_binding.sql` and `src/whatsapp/coreInboundEventCallbacks.js`.

- The existing Worker event insert now records the sender as `actor_id`. Older rows remain nullable and cannot be adopted by Core without a verified actor.
- The adapter binds Core's normalized message hash to the existing event row only when provider, event ID, actor, PROCESSING state and Worker processing token all match. Rebinding to a different hash is rejected.
- Prepared Core results and final Core results are encrypted with the existing inbound payload encryption key before persistence. Plaintext fallback is not permitted.
- Completion checks the existing `whatsapp_inbound_actions` ledger and refuses to mark the inbound event complete while an outbound action remains PROCESSING or UNCERTAIN.
- Core recovery is conservatively mapped to legacy `UNCERTAIN`, not automatically retryable. The Worker does not yet persist Core phase markers around every state mutation, so automatic replay cannot be proven safe.
- The Worker still owns acquisition and renewal of every provider-event claim. Core never mints a second token or independently reclaims an event.

Regression coverage includes actor persistence, late Core hash binding, encrypted prepared/final results, action-ledger completion fencing, uncertain recovery and identity/token mismatch rejection.

Validation on commit `579b555aa9c53f918e2bfaa66934f0e83ac65319`:
- Tests workflow #6223 passed.
- Worker dry-run #969 passed.
- The complete SQL migration-history check passed.
- The SQL migration history validator passed.
- PR #296 remains draft and unmerged; production routing remains unchanged.


## Core phase-aware mutation fencing (18 December 2026)

Core now exposes claim-token-bound phase marking through the preclaimed Worker event-store facade.

- Before applying an active journey answer, Core records `SESSION_MUTATION`.
- Before persisting a new task batch, Core records `SESSION_MUTATION`.
- Before starting a task adapter, Core records `SIDE_EFFECT` and the Worker ledger's `side_effect_started_at`.
- Phase progression is monotonic: a later call cannot downgrade `SIDE_EFFECT` or `SESSION_MUTATION` to `SAFE_PREPARATION`.
- Every phase update is conditional on the same provider, event ID, actor, Core hash, PROCESSING state and Worker claim token.
- If the Worker-backed phase update fails, Core stops before the corresponding mutation or adapter start.

The default Core D1 event store remains usable for isolated Core tests; it does not pretend to update the Worker ledger. The phase callback is available only when the Worker-owned adapter is supplied. Production wiring remains a separate, uncompleted step.


Phase-fencing validation on commit `23ed0e68473af69f00a00c2f7e6ae7de5c5fb0c9`:
- Tests workflow #6228 passed, including complete SQL migration-history validation.
- Worker dry-run #974 passed.
- Earlier test runs #6225–#6227 exposed missing test-fixture callbacks; these were corrected before the passing #6228 run.
- The phase-aware coordinator remains a Core-side seam. The live Worker still routes inbound messages through its existing session engine; no production Core runtime handoff has been activated.


## Recovery phase propagation hardening (18 December 2026)

A follow-up review found that recovery callbacks did not receive the active Worker claim token. Recovery-time task dispatch and journey reconciliation could therefore run without updating the Worker-owned phase record.

The coordinator now passes the exact token from the active claim or Worker-owned recovery reclaim into the recovery callback. The Core runtime requires the preclaimed event-store phase callback whenever that token is present, records SESSION_MUTATION before replaying journey advancement, records SIDE_EFFECT before reconciliation, and passes the same event identity into follow-on task dispatch. A missing or failed phase callback stops recovery before the corresponding operation.

This is a safety hardening of the isolated Core runtime. It does not enable Worker production routing.


Recovery hardening follow-up:
- The active Worker claim token is now passed into Core recovery callbacks for both first-time stale-claim recovery and Worker-owned recovery reclaim.
- Recovery-time journey advancement is fenced as SESSION_MUTATION; reconciliation is conservatively fenced as SIDE_EFFECT.
- Recovery-time task dispatch is fenced as SESSION_MUTATION and receives the same preclaimed event-store identity, so each adapter start is fenced as SIDE_EFFECT.
- Journey parking during recovery is fenced before the write.
- Missing phase callbacks stop token-bound recovery rather than silently skipping the phase update.
- A source review confirms the only direct `dispatchPlannedTasks` call inside recovery is now behind the shared phase-aware helper.

## Worker/Core handoff prerequisite: atomic inbound/action completion fence (18 December 2026)

A final review of the shared Worker-owned event ledger found a race between two independent statements: Core/Worker could check that no outbound action was unresolved, then complete the inbound event while another request inserted a new action for that same event. The action claim did not check the parent event's lifecycle state.

The boundary is now closed in both paths:

- Outbound action claims use `INSERT ... SELECT ... WHERE EXISTS (... parent event status='PROCESSING')`. A new action cannot be created after the inbound event is complete or quarantined.
- Legacy Worker inbound completion uses one conditional `UPDATE ... AND NOT EXISTS (... unresolved actions)`.
- Core's preclaimed inbound-event completion uses the same atomic `NOT EXISTS` fence while retaining provider, event, actor, Core hash, Worker token and PROCESSING ownership checks.
- The follow-up diagnostic query only selects the failure reason after the atomic update loses; it is not the safety control.
- Regression tests cover late action rejection and both Worker/Core completion blocking when unresolved actions exist.

Validation on commit `ad9030dfda0fd903be019c8e59b6913b8a4c30e2`:
- Tests workflow #6242: passed, including complete SQL migration-history validation.
- Cloudflare Worker dry-run #988: passed; build only, no deployment.

This closes one important race in the shared event/action boundary. It does **not** complete the Worker-to-Core production handoff. The Worker still does not instantiate `createCoreV2Runtime`; remaining capability adapters, typed modality adapters, and full legacy state/approval/recovery parity remain cutover blockers. PR #296 remains draft and unmerged; production remains untouched.

### Exact Worker-token fencing for outbound actions

A second pass tightened the same boundary: checking only that the parent event remained PROCESSING was insufficient if a stale Worker isolate retained an old claim while the Worker-owned recovery path had already reclaimed the event with a new token.

- Every outbound action claim now requires the exact active Worker event claim token.
- The action insert is conditional on the parent event still being PROCESSING **with that same token**.
- The tracked WhatsApp transport receives the claim token from the inbound request; scheduled recovery notices receive the token from the Worker-owned recovery reclaim.
- The regression D1 model now checks the parent event's exact token, including stale-token rejection and recovery-notice delivery.

Validation on commit `d55076bf317f6a7aac058b37725460668d80153b`:
- Tests workflow #6252: passed; complete SQL migration-history validation passed.
- Cloudflare Worker dry-run #998: passed; no deployment.

The action ledger now rejects both post-completion claims and claims from a stale Worker owner. This remains a prerequisite hardening step, not the production Core runtime cutover.

### Worker phase writes now fail closed

The Worker previously awaited its phase update but did not inspect whether D1 actually changed the event row. A lost or superseded claim could therefore fail to record `SESSION_MUTATION` or `SIDE_EFFECT` while the caller continued.

`markWhatsAppInboundEventPhase` now requires exactly one row to be updated for the provider, event ID, PROCESSING state and exact Worker claim token. Any missing/stale ownership or unsuccessful write throws before the guarded operation continues. This protects both the tracked WhatsApp send path and the shared execution-service `approveAndExecute` boundary.

Regression coverage verifies a valid claim can advance phase and a stale token is rejected. The Worker webhook test D1 model now represents the durable event row and exact token rather than treating inbound claims as untracked inserts.

Validation on commit `6ce683e5ed1224762796a46bf4378882571dabe2`:
- Tests workflow #6256: passed; complete SQL migration-history validation passed.
- Cloudflare Worker dry-run #1002: passed; no deployment.

The Worker-owned event/action boundary is now more strictly fenced. This still does not instantiate Core 2.0 in the production Worker or make the legacy session engine disappear.


## Worker-owned recovery claim handoff into Core (18 December 2026)

The preclaimed event-store adapter previously supported the Worker-owned first claim and phase-bound lifecycle writes, but its `claim()` result always looked like a fresh claim. The Core inbound coordinator therefore had no way to enter its existing recovery callback when the Worker had already reclaimed a stale event with a new token.

The adapter now accepts an explicit recovery identity only when the Worker supplies both:
- the exact newly acquired Worker claim token; and
- the durable prior Core result that the Worker is asking Core to reconcile.

After binding the normalized Core message hash and rechecking persisted ownership, the adapter returns Core's existing `recovery: true` claim contract with that prior result. It does not acquire, renew or reclaim a token. This allows the coordinator to pass the current Worker token into the already phase-fenced recovery callback. Missing prior result, mismatched identity or lost ownership still fails closed.

Regression coverage verifies normal preclaims remain unchanged, Worker-owned recovery enters the Core recovery branch with the exact token and prior result, invalid recovery identities are rejected, and the adapter never reclaims a token itself.

This closes a handoff-contract gap only. The production Worker does not yet construct this adapter or instantiate `createCoreV2Runtime`; legacy execution remains in place, and no production routing, merge or deployment has changed.


## Inbound acknowledgement now requires durable completion (18 December 2026)

A further Worker boundary review found that the inbound response wrapper attempted to complete the parent event but ignored whether the atomic completion update actually succeeded. That could return a successful webhook acknowledgement while an outbound action remained PROCESSING/UNCERTAIN or while the event claim had been lost.

The Worker now:
- returns an explicit completion result from `completeWhatsAppInboundEvent`;
- accepts an already-COMPLETED event as an idempotent success (including when Core has completed it first);
- reports unresolved outbound actions as `INBOUND_ACTION_RECONCILIATION_REQUIRED`;
- returns HTTP 503 with retry guidance instead of the intended success response whenever durable completion cannot be proven.

The completion SQL remains atomic with the unresolved-action check. Outbound action insertion independently requires the parent event to remain PROCESSING under the exact Worker token, so the two competing writes remain fenced whichever wins.

Regression tests cover unresolved-action refusal, idempotent completion after Core completion, and stale/missing claim refusal. This is transport acknowledgement hardening; it does not activate the Core runtime or change production routing.


## Runtime API: reuse of the exact Worker-validated envelope (18 December 2026)

The Core runtime's public `coordinateInbound()` method now accepts an optional `validatedEnvelope` and forwards that exact object to the inbound coordinator. This removes an API-level obstacle to the intended same-isolate handoff: the Worker bridge can interpret once, then pass the exact validated object to Core without a second model interpretation.

The regression test supplies a branded envelope from the real validator and an interpreter that throws if called. It verifies that a no-task message completes through the injected inbound-event store with zero second interpreter calls.

Validation on commit `945145cd6b29840c0a21961f33dc878ef035f1db`:
- Tests workflow #50257570612: passed, including complete SQL migration-history validation.
- Cloudflare Worker dry-run #50257570592: passed.
- PR #296 remains draft, open and unmerged. No production deployment occurred.

**This is an API seam, not Worker integration.** `src/worker.js` still does not import or instantiate `createCoreV2Runtime`, construct the preclaimed event-store facade, or pass the active Worker claim token and validated envelope into Core. The current coordinator also deliberately rejects prevalidated envelopes when Core durable journeys are active or when the envelope carries a journey disposition other than `NONE`. Legacy active-journey continuation therefore remains outside this handoff and must be reconciled before any universal routing change. No service execution path has been switched.


## Worker handoff source audit: execution boundary and safe entry conditions (18 December 2026)

A direct source audit of the current branch confirms the exact live request path and prevents a premature Core cutover:

- `src/worker.js` imports `interpretWhatsAppWithCore`, not `createCoreV2Runtime`. The current Worker claim is acquired once, before transcription, state changes or outbound sends.
- The Worker then resolves voice/media input, loads the existing session and durable job/document/Google/business journey contexts, and calls the compatibility bridge through its injected `classifyMessage` dependency.
- The bridge's returned `validatedEnvelope` is available in the same isolate. It is not a serialized/reconstructed object; its validator brand must remain intact when handed to the coordinator.
- After classification, the Worker continues through its established clarification, active-journey, media, Google, employment, food and other service handlers. Core does not yet own this execution path.
- The Worker builds multiple independent journey contexts from WhatsApp session state, USERS_KV and D1. This means a Core envelope with `journey.disposition === 'NONE'` is not sufficient evidence that the user has no pending legacy conversation. The existing `legacyJourneyContextPresent` fence must be set from the complete context inventory, not just `savedWhatsAppSession.flow`.
- The Worker completion wrapper already requires durable completion and treats a Core-completed event as idempotent success. The tracked transport independently fences outbound messages with the exact Worker claim token.
- The preclaimed store requires all six lifecycle callbacks. Its phase callback must return an explicit `{ ok: true }`; the existing Worker phase helper throws on failure but returns no success object, so the adapter wrapper must await it and then return `{ ok: true }`.
- The Core runtime can accept an injected event store and a sender-ownership assertion, but simply constructing it is not safe: its coordinator can persist tasks and dispatch registered adapters. A “shadow” call is therefore not harmless and could duplicate legacy service work.

### Safe handoff conditions

A first live Core-owned request cannot be enabled until all of the following are true:

1. The exact Worker claim is converted into a preclaimed event-store facade; no second claim, INSERT, lease or token reclaim is allowed inside Core.
2. The same-isolate branded envelope from the bridge is passed unchanged. No second model interpretation is allowed on that path.
3. The complete legacy journey inventory is supplied to the coordinator. Any active legacy journey, active Core journey or non-`NONE` disposition is rejected until a durable cross-system continuation contract exists.
4. Worker sender-lock ownership is rechecked before Core D1 writes, and the Worker event token is rechecked by every event/action callback.
5. Core and Worker outbound sends share the same tracked transport and exact claim token; Core completion cannot acknowledge an event with unresolved actions.
6. The exact task/capability adapter must be registered and proven for the requested intent. An unavailable adapter must not consume the request or strand the user's existing service journey.
7. Unsupported or not-yet-migrated intents must continue through the existing safe clarification/routing path. The legacy handler cannot be removed merely because Core classified the request.
8. Replay/recovery must use a newly acquired Worker token and the durable prior Core result; Core must never reclaim the transport event itself.

### Current decision

No Worker routing change is made in this step. The safe next implementation unit is an integration harness that composes the real Worker claim, bridge-produced envelope, callback facade and Core runtime under test, with a deliberately limited allowlist of intents and explicit assertions that legacy journeys and unsupported capabilities never dispatch. Only after that harness proves no duplicate interpretation, claim, send or execution should the Worker path be wired. Production remains on its current handlers; PR #296 remains draft and unmerged.


## Unsupported Core intent returns to the Worker without consuming its claim (18 December 2026)

The first unsupported-capability regression exposed an important distinction: a capability that has not migrated is not a failed Core execution. Marking the inbound event UNCERTAIN would prevent the existing Worker route from safely handling the same request.

The coordinator now returns an explicit `handoffToWorker: true` result for `CAPABILITY_UNAVAILABLE` before any Core task persistence or adapter dispatch. The inbound wrapper recognizes this outcome and deliberately does not call `complete` or `markRecoveryRequired`. The original Worker claim remains PROCESSING under its original token, so the caller can continue through the established service route and retain responsibility for final acknowledgement.

The harness asserts that the exact bridge envelope is reused, no second interpretation occurs, no Core task is prepared, and neither completion nor recovery/quarantine is invoked for the unsupported capability.

This is a Core hand-back contract and regression test, not yet a live Worker handoff. `src/worker.js` still does not instantiate the Core runtime or consume this result. The next integration step must wire the explicit hand-back into the real Worker request path while preserving the same claim, sender lock, complete legacy-journey inventory and tracked transport. No production routing or deployment has changed.


## Real Worker-to-Core handoff harness (18 December 2026)

The integration harness now enters through the actual `handleWebhookRequest()` path rather than constructing a Worker claim in isolation. A deliberately test-only dependency seam composes:

- the Worker-created provider event claim and its exact processing token;
- the Worker's real same-isolate `interpretWhatsAppWithCore` validated envelope;
- the preclaimed event-store facade and the production D1 callback implementation;
- the Core runtime with the Worker's live sender-lock assertion;
- the unsupported-capability hand-back, followed by the existing Worker NSFAS Rule Book and Worker-owned final acknowledgement.

The NSFAS regression verifies one original inbound event, one Core hash binding, no second interpretation, no Core task preparation, no Core completion or quarantine, and final completion by the established Worker route after it handles the request.

Validation on commit `bdebf2755d568f325b7b1385ce6271823da1ff0c`:
- Tests workflow #50273555352: passed, including full SQL migration-history validation.
- Cloudflare Worker dry-run #50273555430: passed.

The test-only dependency is absent from the production `fetch()` call. This proves the hand-back contract can be composed safely under test; it does not switch production requests to Core. Active legacy journeys, supported-intent execution, full adapter parity, and production routing remain separate gates. PR #296 remains draft and unmerged; production remains unchanged.


### Active legacy conversations also return to the Worker

A real Worker-path regression exposed the same lifecycle issue for active legacy journeys: treating an unsupported legacy context as retryable Core failure attempted to quarantine the inbound event instead of allowing the Worker to continue its existing conversation logic.

The coordinator now distinguishes the two cases:
- If Core already has an active durable journey, the prevalidated handoff remains fail-closed and recovery-protected; it is not sent back to a legacy handler.
- If the Worker reports an active legacy journey and Core has no active Core journey, the coordinator returns `handoffToWorker: true` without completing or marking recovery. The Worker retains its original claim and continues its existing active-journey/new-request logic.

The real Worker regression uses the exact reported collision: a new drone-specialist-pilot job request arriving during a Store Manager work-history interview. It verifies the old interview answers remain intact and paused, the new role is handled as a new request, Core does not complete or quarantine the event, and the Worker performs final acknowledgement.

The full suite and SQL migration-history validation passed on commit `7e0495ec3bac40274def4675883dd6d7f722429e` (Tests workflow #50274014877). The final assertion-only follow-up commit is `d8d674f03c1399f457e9fcced422842fe0150523`; its CI is being verified separately.


### Worker fallback is permitted only on an explicit hand-back result

The test-only Worker composition seam now checks the Core result itself. It continues through the legacy handler only when Core returns `handoffToWorker: true`; a missing result, a Core-owned active journey, or any other outcome fails closed instead of silently falling through to legacy execution.

This makes the tested contract explicit: the Worker does not infer fallback from a generic error code, and Core does not ask the Worker to execute a request after it has taken ownership or quarantined the event. The production Worker still does not instantiate Core; this guard currently hardens the integration harness ahead of any controlled routing cutover.


## Back-office write boundary audit (18 December 2026)

The back-office service remains mandatory migration scope. The Core adapter at `src/core/adapters/businessBackOfficeReadAdapter.js` currently supports only owner-scoped read views: saved business profile, quotes, invoices, customers and outstanding invoices. It reads the existing `USERS_KV` records and stores a read-only prepared view on the Core task.

A new regression test on the current branch explicitly tries all four write classes against that adapter:
- `CREATE_INVOICE`
- `MARK_INVOICE_PAID`
- `SEND_DOCUMENT`
- `CLEAR_BUSINESS_PROFILE`

Each is rejected as `BUSINESS_BACK_OFFICE_OPERATION_NOT_YET_SUPPORTED`; the test asserts that neither `USERS_KV.put` nor `USERS_KV.delete` is called. This prevents a future broad `BUSINESS_HELP` registration from silently enabling these operations through the read adapter.

### Existing legacy execution paths that still require migration

Source inspection of `src/whatsapp/sessionEngine.js` confirms the remaining legacy responsibilities:
- Completed QUOTE/TRADES Rule Book flows create ledger records through `addDoc()` and `saveLedger()`.
- The same flow saves the business profile through `saveBizProfile()`.
- `MARK_INVOICE_PAID` mutates the owner ledger and saves it to KV.
- `SEND_DOCUMENT` prepares a legacy Sentinel approval, then sends the saved document after that approval is accepted.
- `CLEAR_BUSINESS_PROFILE` deletes the saved profile directly after the Core-classified operation reaches the legacy session engine.

These paths are currently reached only through structured Core-derived dispatch/operation values, but they are still executed by the legacy session engine rather than a Core task adapter and Core-owned action lifecycle. That is not migration completion and must not be represented as Core-only execution.

The audit also found that quote/invoice completion catches and logs ledger/profile persistence errors before returning the successful-looking Rule Book draft text. That must be replaced with explicit persistence/reconciliation outcomes before the back-office write path is migrated; a draft shown in chat must not be represented as saved in the ledger when persistence is uncertain.

### Safe migration order

1. Preserve and reconcile existing `bizprofile:<actor>` and `ledger:<actor>` KV records; do not dual-run legacy and Core writers.
2. Introduce a versioned, actor-scoped ledger/profile store with atomic sequence allocation and idempotent document creation.
3. Move quote/invoice questions into one-question-at-a-time Core journeys; prepare an immutable document preview without writing the ledger.
4. Bind the exact invoice/quote, owner, document number, totals, VAT treatment and profile version to a single-use approval/action record.
5. Execute the ledger/profile write deterministically, then reconcile the D1/KV transition and persist the exact document record.
6. Migrate paid marking, document sending and profile changes as separate typed operations with separate approval and recovery contracts. Document sending must verify recipient and exact document version; paid marking must identify one invoice unambiguously.
7. Only after parity and replay tests pass, make the old session-engine write paths unreachable from production ingress.

No back-office write capability has been enabled by this test or audit. PR #296 remains draft and unmerged; production routing and data remain unchanged.


## Encrypted Core business-state foundation (18 December 2026)

A new isolated D1 aggregate has been added for the business back office:

- Migration: `0066_core_v2_business_state.sql`.
- Store: `src/core/business/d1BusinessStateStore.js`.
- Runtime composition: exposed as `runtime.businessStateStore`.
- Encryption: AES-GCM through the existing versioned Core record envelope; the authenticated context binds the record to the business-state table, actor, version and active status.
- Concurrency: actor-scoped compare-and-swap requires the exact prior version and exactly the next version. Ledger sequence and document list live in the same aggregate, so document-number allocation can be committed atomically with the document record.
- Validation: rejects malformed ledger counters, unsupported document kinds, incomplete document records, invalid profiles, wrong-owner rows, version/status mismatches, wrong keys and legacy plaintext.

The table is deliberately isolated from `USERS_KV`. There is no automatic fallback, dual-write or automatic import. Existing legacy profile/ledger records are untouched. That is intentional: while legacy session-engine writes remain active, silently introducing a second source of truth would create split-brain records.

### What this does and does not complete

This is the encrypted persistence foundation, not the back-office migration itself. The read adapter still reads legacy `USERS_KV`; legacy quote/invoice creation, paid marking, document sending and profile mutation remain outside Core's authoritative execution lifecycle. No write capability has been enabled.

Next, implement a reviewed, owner-scoped legacy import/reconciliation operation that:
1. reads and validates both existing KV records without changing or deleting them;
2. creates a version-1 Core snapshot only when no Core state exists;
3. treats an existing Core row as authoritative and never overwrites it from KV;
4. records import evidence and source hashes so retries are idempotent and conflicts are surfaced;
5. provides parity checks before any route is switched away from the legacy writer.

Only after that import/reconciliation contract is tested should typed quote/invoice preparation, action-specific approval and deterministic state transitions be built on this store.


## Organisation, multi-business and delegated-authority foundation (18 December 2026)

The earlier actor-keyed business aggregate is not sufficient for real business ownership and delegation. Before importing legacy business data, the branch now introduces a separate organisation model:

- Migration: `0067_core_v2_organization_authority.sql`.
- Store: `src/core/organizations/d1OrganizationAuthorityStore.js`.
- Runtime surface: `runtime.organizationAuthorityStore`.
- One organisation can contain multiple separately identified businesses/branches.
- One actor can hold memberships in multiple organisations; a membership has a descriptive relationship such as OWNER, PARTNER, MANAGER, EMPLOYEE or PROFESSIONAL.
- A membership's title does not confer permissions. Explicit grants carry a permission key, optional business scope, optional monetary ceiling/currency, and validity window.
- The initial creator is given explicit organisation-administration grants in the same D1 batch as organisation and owner-membership creation. These grants do not automatically grant invoice, payment, payroll or other operational permissions.
- Authority checks require active membership, active organisation, active grant, matching organisation/business scope and a currently valid time window. Optional monetary limits are checked in integer minor units and against currency.
- Grants can be revoked. Memberships can be suspended or revoked; revocation also revokes that member's active grants, and the final active owner cannot be removed. An append-only audit table stores actor, action, target, outcome and an optional SHA-256 details hash rather than raw business content.

### Important boundaries — not yet complete

This is a schema and deterministic persistence/authorization foundation, not a finished staff invitation or business operating workflow:
- It does not yet verify that a WhatsApp sender has been securely bound to the intended person/account.
- It does not yet implement invitation delivery/acceptance, identity recovery, partner ownership disputes, membership suspension/revocation workflows, custom role templates, dual approval, or emergency access.
- Every consequential operation must still re-check permission at execution time and bind approval to the exact actor, organisation, business, operation, amount, target and record version. An earlier authorization result is not a reusable approval.
- The earlier `core_v2_business_state` remains actor-keyed for compatibility and is not the new multi-business source of truth. Migration `0068_core_v2_business_ledger_state.sql` and `src/core/business/d1BusinessLedgerStateStore.js` now add a separate encrypted aggregate keyed by `business_id` and `organization_id`, with both IDs authenticated in the encryption context and checked on every read/write. The insert also verifies that the business is active and belongs to the supplied organisation. This new store is exposed as `runtime.businessLedgerStateStore`; it is not yet wired into the back-office adapter or import flow.
- No legacy KV records are read, copied, modified or deleted by this foundation. No business write path or production route is enabled by it.

The next implementation sequence is: finish membership lifecycle and invitation identity binding; migrate business-state ownership to business IDs; then build source-hash-protected legacy import/reconciliation; only after that migrate back-office preparation, approvals, deterministic writes and recovery. Multi-business separation and membership authorization are prerequisites, not optional later enhancements.


## Universal simplicity and conversational UX contract (18 December 2026)

Added `docs/mrai-interaction-contract.md` as an acceptance contract for every mrAI service. Complexity stays behind the scenes; users interact in ordinary language, with one useful question at a time, progressive disclosure, plain-language choices, least-privilege defaults, understandable action previews, specific approvals, and easy correction/cancellation. Multi-business selection should be automatic only when unambiguous; otherwise ask one short question. A manager invitation must not become active until the intended person securely accepts and is bound to their own account.

This is not a claim that every current journey already meets the contract. It is a standard against which existing and new flows must be audited and tested. Conversation simplicity must never bypass deterministic validation, explicit authority, action-specific approval or execution safety.


### Professional practices and confidential office teams (18 December 2026)

The interaction contract now explicitly covers professional practices and institutions, including doctor/practice administrator, lawyer/paralegal, accountant/bookkeeper, therapist/administrator, school principal/administrator and NGO director/coordinator workflows.

The intended experience is ordinary WhatsApp conversation for permitted office coordination: scheduling, reminders, document preparation, filing, follow-ups and administration. The authority model must separate administrative access from confidential patient/client/student/case content and from professional judgement. An office administrator's role does not itself permit access to every record, diagnosis, prescription, legal opinion, signature or regulated decision. Sensitive record access must be purpose-bound, minimal, auditable and checked again at execution time.

These are scope and safety requirements, not claims that these integrations or regulated workflows are live or legally compliant. Applicable privacy, professional and records-management controls must be reviewed before enabling sensitive data workflows.


### Membership suspension safety correction (18 December 2026)

A follow-up source review found that membership revocation removed active grants, but suspension did not. That was inconsistent with the intended immediate access cutoff. The membership status transition now revokes active grants for both SUSPENDED and REVOKED memberships. Reactivating a suspended membership does not silently restore old grants; the owner must explicitly grant the required access again. A regression test covers suspension. CI for this correction is pending on the latest draft head.
