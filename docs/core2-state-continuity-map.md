# Core 2.0 state continuity map

Status: audit only. No state migration, cutover, or production write is authorized or performed by this document.

## Existing authoritative state

### WhatsApp conversational state
- `WhatsAppSessionEngine.getSession()` reads `session:<WhatsApp ID>` from the session KV binding, then falls back to its in-memory cache.
- `WhatsAppSessionEngine.saveSession()` writes the session KV cache with a 24-hour TTL.
- Before that cache write, resumable state is checkpointed to D1 through `EmploymentCandidateJourneyCoordinator.saveUniversalJourneyState()` in table `mrai_journey_state`.
- `mrai_journey_state` is keyed by `phone_number` and stores the session checkpoint as `state_json`, with `updated_at`. It is the durable source for the fields listed below; the KV copy is not the only copy.
- The D1 checkpoint is written before the KV cache. A failed D1 checkpoint throws and must not be treated as a successful journey advance.

### Fields currently restored from the D1 checkpoint
The Worker session engine explicitly restores these fields from `mrai_journey_state.state_json`:

| State fields | Feature ownership to preserve |
|---|---|
| `heavyweightJourney`, `pendingDestinationClarification` | Government/service guidance and destination clarification |
| `pendingOrchestration`, `activeOrchestrationTaskId`, `lastCompletedHeavyweightJourney` | Multi-request orchestration and resumable task selection |
| `pendingBusinessOperationClarification` | Business task clarification |
| `blockedOperations` | Mixed-service blocked-operation records; each entry must be classified by its exact `kind` before any domain import. Never migrate the whole array as one service |
| `flow`, `parkedFlow`, `parkedSessionJourneys` | Existing multi-step journeys and interruption/resume |
| `jobOnboardingActive`, `parkedJobOnboarding`, `pendingLeverQuestions`, `pendingApplicationPack`, `cvAwaiting`, `employerRegistrationDraft` | Candidate onboarding, CV, application-pack review and answer continuity |
| `universalEmailDraft`, `gmailInboxResults`, `selectedGmailMessage`, `workspaceDraft`, `pendingUniversalExecution`, `pendingAgentExecution` | Google Workspace and approved execution state |
| `driveBrowseDraft`, `driveManagementDraft`, `driveFileResults`, `googleDocDraft` | Google Drive and Docs workflows |
| `restaurantMenuStep`, `restaurantMenuDraft` | Restaurant-owner menu setup and publication |\n| `pendingPublicRestaurantBrand`, `pendingPublicBranchSelection` | Public restaurant click-and-collect discovery and branch selection (`commerce.food`) |
| `foodRecommendationPending`, `foodRecommendationAwaitingFoodType`, `foodRecommendationBudgetCents` | Food recommendation and ordering continuation |
| `cart`, `deliveryQuote`, `pricing`, `transactionId`, `restaurantOrderId`, `activeAddress`, `step` | Food basket, delivery quote, pricing, payment and order continuation |

The session engine also creates ordinary KV session defaults such as `selectedStore` and `transaction`. The complete live session object may contain additional fields written by feature handlers; the list above is the explicit D1 restore/checkpoint list, not a claim that it is every field in every KV session.

## Read-only checkpoint inventory now implemented

`src/core/compatibility/legacyStateReader.js` reads the durable checkpoint without writing it. `src/core/compatibility/legacyStateInventory.js` classifies known checkpoint fields by feature owner, records the source version and SHA-256 fingerprint, and flags unknown fields for review. The inventory returns metadata only; it does not expose checkpoint values to the interpreter. A regression test covers food basket state, candidate/application-pack state, employer registration state, unknown future fields and absence of checkpoint values from the inventory output. This is an audit/continuity primitive, not a state import or cutover.

## Typed read-only food continuity contract

`src/core/compatibility/legacyFoodState.js` exposes `inspectLegacyFoodState(snapshot)`. It does not write either legacy or Core tables and always returns `migrationReady: false`.

The contract:
- Validates owner-confirmed basket lines, a single restaurant and pickup address, unique item IDs and the 20-line limit.
- Validates the exact live courier quote and integer-cent pricing evidence. An approval-stage checkout is rejected if its basket subtotal, quote amount or all-in total do not reconcile.
- Classifies only `PUBLIC_RESTAURANT_ORDER` entries from the mixed `blockedOperations` list as public restaurant recovery. Other operation types remain in the legacy source and are counted, not copied.
- Binds a pending branch selection to the exact saved operation ID, brand, area and candidate list. Orphaned or changed branch selections fail closed.
- Removes internal blocked-operation claim tokens from the returned continuity payload and reports only whether claim-token evidence was present.
- Does not infer that a public branch URL is verified, that a menu is live, or that an order/payment/courier action succeeded.

The regression tests cover KFC branch recovery, owner-confirmed checkout evidence, mixed-service blocked operations, branch conflicts, shared non-food address prompts, and claim-token redaction. This is a typed read-only import contract, not a state migration or a live Core food adapter.

## Typed read-only food continuity contract

`src/core/compatibility/legacyFoodState.js` exposes `inspectLegacyFoodState(snapshot)`. It does not write either legacy or Core tables and always returns `migrationReady: false`.

The contract:
- Validates owner-confirmed basket lines, one restaurant and pickup address, unique item IDs and the 20-line limit.
- Validates the live courier quote and integer-cent pricing evidence. An approval-stage checkout is rejected if its basket subtotal, quote amount or all-in total do not reconcile.
- Classifies only `PUBLIC_RESTAURANT_ORDER` entries from the mixed `blockedOperations` list as public restaurant recovery. Other operation types remain in the legacy source and are counted, not copied.
- Binds a pending branch selection to the exact saved operation ID, brand, area and candidate list. Orphaned or changed branch selections fail closed.
- Removes internal blocked-operation claim tokens from the returned continuity payload and reports only whether claim-token evidence was present.
- Does not infer that a public branch URL is verified, that a menu is live, or that an order/payment/courier action succeeded.

Regression coverage includes KFC branch recovery, owner-confirmed checkout evidence, mixed-service blocked operations, branch conflicts, shared non-food address prompts and claim-token redaction. This is a typed read-only import contract, not a state migration or a live Core food adapter.

## Cross-database ownership transfer and active employment onboarding

`src/core/compatibility/legacyJourneyHandoverPlanner.js` recomputes every checkpoint field against the versioned continuity policy. Unknown fields, duplicate classifications, empty checkpoints, manual-review fields and references without an explicit Core mapping are rejected.

The live transfer coordinator is `src/core/compatibility/crossDatabaseLegacyJourneyHandover.js`, composed by `src/core/transport/workerCoreBridgeFactory.js`. It reserves the sender's Durable Object owner as `TRANSFER_PENDING`, stages the exact Worker D1 checkpoint and inbound-event claim, commits the typed Core journey and receipt in the separate Core D1 database, commits the Durable Object owner to `CORE`, then finalizes the Worker D1 owner and inbound-event binding. Recovery resumes the same durable reservation; the Worker must not fall back to legacy writes while ownership is pending.

The separate `src/core/compatibility/d1LegacyJourneyHandoverStore.js` remains an unused single-database prototype and is not the live cross-database transfer path. It must not be used alongside the coordinator.

For the employment onboarding subset, the Worker now reads the exact `job_onboard:<WhatsApp actor>` KV snapshot through `inspectLegacyEmploymentOnboardingState()`, reads the durable `mrai_journey_state` checkpoint through the sender-fenced bridge, and invokes the cross-database handover only when:
- the checkpoint explicitly marks `jobOnboardingActive=true`;
- the KV snapshot is provider-verified, active, unpaused and on a supported interview step;
- the checkpoint has no parked onboarding, pending employer questions, pending application pack or CV-awaiting state;
- the Worker independently confirms no active application-pack pointer or question, no durable pending application, no employer follow-up and no pending CV/document intake;
- the Core journey contains the converted onboarding step, exact current question and saved answers, not copied legacy session flags.

The employment continuity policy is version 2. Its candidate fields are classified for revalidation, but the bridge independently rejects any pending or parked state before it can reserve ownership. Unsupported or mixed checkpoints remain LEGACY. No general migration of active application packs, CV upload/review, employer screening or other legacy domains is implied.

Source wiring and regression tests have been added, but they have not been run. No live transfer, migration application, merge or deployment has occurred.

## Employment onboarding KV continuity (read-only)

`jobOnboardingActive` and `parkedJobOnboarding` in `mrai_journey_state` are only session flags. The actual interview step and candidate answers live in the separate `job_onboard:<WhatsApp actor>` KV record, read by `CoreJobSeekerOnboardingCoordinator.getOnboardingState()`.

`src/core/compatibility/legacyEmploymentOnboarding.js` now validates that exact KV snapshot and prepares a typed `employment.candidate` Core journey input. It preserves the saved interview step and answers, binds the prepared input to the verified Core actor supplied by the caller, and fingerprints the exact KV payload. Paused, completed, upload-dependent, malformed and unsupported states are rejected for domain review.

The converter itself remains read-only because Cloudflare KV has no compare-and-swap or transaction shared with D1. The Worker now combines its exact KV fingerprint with the D1 checkpoint, sender Durable Object fence and durable cross-database handover coordinator. The coordinator reserves `TRANSFER_PENDING` before committing the converted Core journey, commits the Durable Object owner to `CORE`, and finalizes the Worker D1 owner and inbound-event binding. The original KV record is retained; ownership gates stop legacy writes. Only the supported active interview subset with no parked, application-pack, employer-question or CV/document work can transfer automatically. The imported Core journey uses the same stable journey ID, question ID and state version that the existing single AI interpretation gate already bound to the legacy employment question. The cross-database commit preserves that version. On later messages, the Worker reads the actor-owned Core employment question through the Core bridge before AI interpretation, so the validator is bound to the current Core journey rather than a synthetic or stale legacy question. If that context cannot be loaded, free text fails closed.

## Separate durable records that must remain authoritative
- Candidate identity/profile, CV documents, vacancies, application attempts, approved snapshots, application packs, application events, recruitment audit and candidate notifications remain in their existing employment tables.
- Restaurant menus, restaurant orders, order items, payment/settlement evidence, refunds and courier booking state remain in their existing commerce tables.
- Payment execution records, idempotency owner tokens, WhatsApp inbound deduplication/action ledgers, recovery leases and audit records remain in their existing execution/security tables.
- Google OAuth account records and encrypted credentials remain in their existing Google tables/secrets; Core must not copy bearer credentials into task/journey JSON.
- Durable Object user passports, KV user/catalogue/cache records, queues and dead-letter/recovery state are independent state sources and are not migrated merely by creating Core task/journey tables.

## Worker-to-Core bridge composition

The Worker imports `createWorkerCoreBridge` from `src/core/transport/workerCoreBridgeFactory.js`. The factory imports and instantiates `createCoreV2Runtime`, composes `createWhatsAppCoreBridge`, and injects `createWorkerInboundEventBinding(env.DB)` so Core binds to the Worker's already-claimed inbound event rather than claiming a second event. The WhatsApp bridge calls `runtime.coordinateInboundEnvelope()`.

The Worker invokes this bridge in guarded paths including Green-API approval-button handling, secure client-document relationships, active employment onboarding ownership transfer, and conditional Core preview/production ingress. The active employment transfer is a narrow migration path, not universal Core ownership of WhatsApp ingress. The ordinary inbound path still retains legacy session and domain handlers for domains not yet cut over. The existing AI front door remains the single natural-language interpretation boundary.

The bridge requires the Worker's `DB`, a separate `CORE_DB`, and the current sender Durable Object lock token/fence. Both Core D1 operations and Worker event-ledger updates are fenced. The bridge refuses entry without the Worker's inbound processing token. Its composition is present in source; universal ingress cutover and complete domain adapter parity are not complete.

## Database isolation boundary

The Core runtime requires an explicit `CORE_DB` D1 binding for Core-owned journey, task, approval and event tables. It does not fall back to `env.DB`. The Worker inbound-event binding is separate: `createWorkerInboundEventBinding(env.DB)` writes only the existing Worker-owned `whatsapp_inbound_events` ledger, while Core-owned state uses `CORE_DB`.

The current `wrangler.json` maps both `DB` and `CORE_DB` to the same D1 database ID. That is a configuration alias, not isolation. The Core handoff must remain disabled until a separate D1 database is provisioned and its real ID is configured under `CORE_DB`. The architecture audit now flags matching IDs as a release-gate failure.

The dedicated Core schema is maintained in `migrations/core/` and must be applied only to the separate Core database. Do not apply the root `migrations/` sequence to a fresh Core database: it contains Worker-owned table changes, including the alteration to `whatsapp_inbound_events`. No migration has been applied as part of this work.

## New Core 2.0 state (separate and not yet a replacement)
- `core_v2_journeys`: typed Core-owned journeys.
- `core_v2_tasks`: typed, actor-owned task lifecycle.
- `core_v2_approvals`: action-specific approval records.
- `core_v2_inbound_events`: provider-event idempotency, claim/recovery and stored result.

The current Core stores are deliberately isolated from the existing `mrai_journey_state` and legacy session cache. There is currently no complete state bridge or verified import of active legacy sessions into Core.

## Non-negotiable cutover rules
1. Do not delete, rename, clear, expire early, or overwrite `mrai_journey_state`, session KV keys, employment records, restaurant/order/payment records, OAuth records, Durable Object state, or queue messages as part of Core wiring.
2. Do not run legacy orchestration in parallel as a fallback after Core has claimed an inbound event. A failed Core interpretation/adapter must fail safely and preserve the original state.
3. Before cutover, build a read-only inventory and compatibility reader for every active legacy state shape. Identify which typed Core task/journey owns each state and which existing domain table remains authoritative.
4. Migrate or reference state idempotently with actor ownership, source version/hash, event identity and explicit conflict handling. A partial import must be resumable without duplicating tasks, orders, approvals or provider actions.
5. Keep external provider credentials, bearer links, payment secrets and sensitive authentication material out of model context and generic task/journey payloads.
6. Do not create a second writer for the same business record. Establish one owner for each state family and a reviewed cutover point.
7. Preserve paused/parked journeys, current pending questions, basket contents, exact quote expiry, order/payment status, pending approvals, provider receipts and uncertain outcomes.
8. Verify pre/post row counts, hashes and referential integrity for every affected source. Test interrupted migration, duplicate webhook, retry, stale answer, customer re-application and rollback/recovery.
9. Production remains untouched until the exact D1 schema/ledger is reconciled and the owner explicitly approves the migration and cutover.

## Immediate implementation blocker
The current Worker still restores and writes the legacy session model and calls the legacy intent/session orchestration. Core 2.0 is not imported by `src/worker.js`. The new Core task/journey tables do not by themselves preserve or resume the state above. Therefore Worker cutover is blocked until the state compatibility layer and all deterministic capability adapters are implemented and tested.


## Employment KV ownership reservation fence (Durable Object primitive)

The per-sender `UserPassportDO` now exposes a transactional employment ownership protocol:
- `/employment-owner/status` reads the current owner under the active sender-lock proof.
- `/employment-owner/reserve` atomically changes LEGACY to TRANSFER_PENDING and binds the reservation to the verified actor, source snapshot hash, reservation ID and current sender-lock fence.
- `/employment-owner/commit` changes only the matching pending reservation to CORE.
- `/employment-owner/abort` explicitly restores LEGACY for the matching pending reservation.

A pending reservation does not expire automatically. This is deliberate: a crashed handover must block both owners until a later, lock-owning recovery process explicitly reconciles it. All operations require the current per-sender lock token and fencing number and execute in the Durable Object storage transaction.

**Worker guard now connected (still not a live handover):** after acquiring or verifying the sender lock, the Worker reads ownership through `/employment-owner/status` using that exact lock token and fence. Legacy employment onboarding KV reads and writes are allowed only when the result is a valid `LEGACY` state. If ownership is `TRANSFER_PENDING`, `CORE`, unavailable, or malformed, the Worker blocks the legacy employment route and does not read or write the legacy onboarding KV state. Employment document intake is also blocked in those states so it cannot mutate the legacy employment profile.

The Core employment execution path is not yet wired into the Worker, and no reserve → Core journey creation → commit workflow exists yet. Therefore a `CORE` owner is deliberately told that its live execution path is not enabled; the Worker does not fall back to legacy. This is a protective routing guard, not a completed migration or production cutover.


## Worker-to-Core identity resolution boundary

The Worker's provider-authenticated sender normalizer was also corrected so valid digit-based WhatsApp sender addresses are stored as verified identities; regression tests cover valid and malformed senders.

The staged Worker Core bridge now resolves the Core actor from the exact provider-authenticated inbound event in the Worker's D1 ledger. Resolution requires the current Worker processing token, verified sender identity, supported provider and current sender Durable Object fence. The caller-supplied actorId is not authoritative; the bridge replaces it with the resolved actor ID before entering Core. Explicit Green-API actor links are only inherited from a matching, recent, completed verified link proof; Meta events resolve only to their own canonical verified phone actor. Unverified, mismatched or unavailable identity resolution fails closed. The sender-address parser was corrected to recognise digit-based WhatsApp IDs.

The factory now also composes `createCrossDatabaseLegacyHandover` against the existing Worker `DB` and dedicated `CORE_DB`, using the same live sender-fence verifier. The Worker now attaches the exact normalized sender phone used to derive the Durable Object ID to its sender-lock object. The factory requires that lock-bound phone to match the authenticated normalized sender phone number, and the identity resolver rejects inbound addresses that do not match that exact lock owner; handover prepare/recovery operations are bound to the same phone. It exposes the coordinator explicitly as `legacyHandover`; this does not invoke `prepare`, transfer ownership, or route any message. The handover receipt timestamp is supplied by the caller/recovery clock rather than an internal wall-clock read, keeping retries deterministic.

This remains a staged bridge contract, not a live Worker integration. The Worker does not yet invoke the factory, no Core database binding or production cutover has been performed, and no background recovery runner or failure-injection suite exists. The factory exposes `handleFrontDoor`, which accepts the successful result from `interpretWhatsAppWithCore` and forwards its validator-branded `coreEnvelope` only when `isValidatedInterpretationForMessage` confirms that the original envelope was validated against the exact text being handed off. It never invokes an interpreter. The factory also binds the Core event timestamp to the immutable `received_at` value returned from the exact claimed Worker event. `src/worker.js` now has an opt-in preview-only branch controlled by `CORE_V2_PREVIEW_HANDOFF=true`, and it additionally requires `APP_ENV=preview` plus `DISABLE_EXTERNAL_SIDE_EFFECTS=true`. The branch requires the existing sender lock, inbound processing token, verified sender, successful original interpretation and a separately provisioned `CORE_DB`; if any requirement fails, it returns an error and never falls through to legacy routing. The factory also enforces the same three environment guards before accepting `previewOnly: true`. In preview-only runtime mode, all built-in and injected task/journey adapters are withheld from the coordinator: Core reports `executionMode: PLAN_ONLY`, may validate the original interpretation and persist a planned task, but it cannot start a domain adapter, advance a journey, perform merchant discovery, invoke a provider, or replay recovery mutations. Recovery requests in preview fail closed with `CORE_PREVIEW_RECOVERY_DISABLED`. The branch returns the planning result to the preview webhook caller instead of sending a WhatsApp reply. The Worker may return HTTP 200 only after its own inbound-event completion UPDATE reports exactly one row changed under the original processing token. A stale/lost claim therefore receives HTTP 503 (`INBOUND_EVENT_COMPLETION_NOT_CONFIRMED`) instead of a false success acknowledgement. Preview failure responses also require the RETRYABLE/UNCERTAIN status update to change exactly one row under the original token; otherwise the Worker returns HTTP 503 (`INBOUND_EVENT_FAILURE_NOT_CONFIRMED`). Core's stored result alone does not complete the Worker transport ledger. Production routing remains unchanged unless someone explicitly misconfigures the preview flag; the additional environment guards fail closed even then. The added regression tests have not been run.


## Cross-database legacy handover constraint

The existing `createD1LegacyJourneyHandoverStore` performs its Core journey insert, legacy ownership fence and Worker inbound-event binding in one D1 batch. That is only atomic when all three tables are in the same D1 database. The isolated architecture now assigns Core journey tables to `CORE_DB`, while `mrai_journey_state` and `whatsapp_inbound_events` remain in the Worker's `DB`. A D1 batch cannot span those two database bindings. Therefore the existing handover store is not compatible with the isolated two-database deployment and MUST NOT be invoked for live handover in that configuration.

Required replacement: a recoverable, idempotent cross-database handover protocol. The Worker DB must durably record a handover intent tied to the verified actor, exact source version/hash, provider event ID, processing claim token and sender fence. Core DB then inserts the Core journey idempotently using that intent identity. A final conditional Worker-DB transaction may fence the legacy journey to CORE and bind the inbound event only after verifying the Core commit receipt. Recovery must reconcile every intermediate state after crashes; uncertain states must block legacy writes and must never replay external side effects. This protocol needs explicit schema/versioning, conflict handling and failure-injection tests before any Worker invocation or live cutover.

No cross-database handover implementation is currently authorised by this document. The existing same-database store remains an isolated primitive only; it is not evidence that the two-database migration is complete. No migration has been applied.


## Recoverable two-database handover implementation

A staged coordinator now exists in `src/core/compatibility/crossDatabaseLegacyJourneyHandover.js`. It separates the Worker-owned handover intent and final ownership transition from the Core-owned journey insert and receipt. Worker migration `0085_core_v2_cross_db_handover_intents.sql` records the exact legacy source payload/version/hash, verified inbound event claim, Core record and recovery status. Core-only migration `migrations-core-v2/0002_core_v2_handover_receipts.sql` records an idempotency receipt beside the Core journey.

Protocol phases:
1. `prepare`: require the current sender Durable Object fence, verified inbound claim and unchanged legacy snapshot; insert a durable PREPARED intent and fence the legacy row to TRANSFER_PENDING in one Worker-DB batch.
2. `commitCore`: re-check the sender fence; insert the Core journey and matching receipt in one Core-DB batch. Repeated calls verify the existing exact record/receipt rather than creating a second journey.
3. `finalize`: read and verify the receipt directly from CORE_DB, then atomically mark the Worker intent CORE_COMMITTED, transfer the legacy owner to CORE, bind the Worker inbound event and mark the intent COMPLETED.
4. `recover`: retry Core commit idempotently and finalize from the durable receipt after interruption. `listRecoverable` and `recoverPending` provide a bounded (maximum 25), phone-scoped recovery pass under the current sender fence; they process only PREPARED and CORE_COMMITTED intents and leave uncertain/malformed records untouched. Recovery still requires the original Worker event claim to remain PROCESSING with its exact token; an expired/UNCERTAIN event is not silently reclaimed or replayed.

This is staged code, not a live integration. The old same-database handover store must not be used with separate DB bindings. Neither new migration has been applied; the coordinator is not wired into Worker routing; no background recovery runner, failure-injection tests, migration validation or runtime tests have been completed. Do not enable live handover until those checks pass and the exact migration schemas are reconciled.


Contract tests have been added in `tests/cross-database-legacy-handover.test.js` for mandatory database/fence dependencies, stale-fence rejection, invalid-proof rejection before writes, and missing-intent recovery. These tests have not been executed. The coordinator also rejects Core journey records containing any legacy checkpoint field identified by the continuity plan; domain-owned legacy values are not copied into Core.


### Ownership-fence schema dependency

Schema reconciliation found that migration `0079_legacy_journey_ownership_fence.sql` allowed only `LEGACY` and `CORE`, while the cross-database protocol needs `TRANSFER_PENDING` to stop legacy writers between Worker intent creation and Core commit. Migration `0086_legacy_journey_transfer_pending_owner.sql` rebuilds the checkpoint table with the three-state constraint while preserving all existing rows and recreating its indexes. The Worker-side handover intent table is created by `0085_core_v2_cross_db_handover_intents.sql`; therefore the sorted Worker migration sequence applies 0085 before 0086. Neither migration has been applied. The coordinator remains staged and must not be wired until the complete migration replay and failure/recovery tests pass.


The coordinator now also requires `plan.automaticTransferAllowed === true`; a merely valid inventory is insufficient. A regression test covers a `heavyweightJourney` manual-review field and asserts the coordinator performs zero database writes. Identity validation uses the canonical verified WhatsApp address format returned by the actor-link store for both Green API and Meta identities. These are code-level safeguards only; the test remains unexecuted.

A contract audit found that the coordinator had been expecting a made-up shared-event authority/fencing-token shape. The real Worker claim is `{ claimed, token }`, where `token` is the `whatsapp_inbound_events.processing_token`; provider and raw message ID are supplied separately. The coordinator now validates and persists that exact token and raw message ID, while the sender Durable Object fence remains a separate check through `assertWriteOwnership`. It no longer treats the processing token as the sender fence. Both D1 bindings are wrapped with the existing sender-ownership guard, so reads and batches revalidate the current Durable Object fence rather than relying only on a phase-entry check. The audit also removed `RECOVERY_REQUIRED` from Worker event-status predicates: the actual Worker inbox lifecycle permits `PROCESSING`, `RETRYABLE`, `COMPLETED` and `UNCERTAIN`, not `RECOVERY_REQUIRED`. `resolveActorForInbound` now also returns the verified current-event identity metadata required by the handover (canonical `@c.us` address and the event's immutable `received_at` identity version), alongside the resolved Core actor ID. This lets identity proof come from the exact claimed event rather than depending on a previous completed event. Regression fixtures were updated accordingly. These changes have not been tested or connected to Worker routing.


### Prepared-answer recovery continuity

For a validated answer to an active journey, Core writes the exact answer intent to the
Worker inbound event's `core_prepared_result_json` under the original processing token,
actor binding, and message hash before invoking the journey adapter. When a stale Worker
claim is recovered, the binding reads that prepared result back under the replacement
processing token and returns it to the coordinator. Recovery uses this persisted
`VALIDATED_JOURNEY_ANSWER` payload before considering any fresh interpretation. This
prevents a retry from asking AI to reinterpret an answer whose original validated intent
was already durably prepared. Corrupt or unbound prepared data fails closed.


### Cross-database result acknowledgement fence

Core may commit a task or journey mutation in Core D1 before it can persist the
corresponding result into the Worker's inbound-event row. The Worker result write is
fenced by the current PROCESSING status, exact processing token, actor identity, and
message hash. If that write changes anything other than exactly one row, Core returns
`INBOUND_EVENT_RESULT_PERSISTENCE_PENDING` with `retrySafe: true`; it must not return
a successful inbound result. The next owner recovers from the durable Core task or
journey state and the prepared answer/event identity. This is a cross-database
reconciliation case, not permission to repeat the original mutation blindly.


### Confirmed-answer recovery replay fence

When the durable Core journey already contains the inbound event ID in
`confirmedAnswers`, that is proof the answer mutation was applied. Recovery
must not call the journey adapter's `advance()` again, even if the Worker-side
result persistence was lost. It returns an already-applied outcome instead.
The only permitted follow-on mutation is the adapter's explicit
`reconcile()` for a completed employment journey whose candidate-profile save
is still pending; completed journeys with a saved profile may resume their
separately idempotent follow-on task dispatch. A runtime regression test covers
an active journey with a matching confirmed answer and asserts zero calls to
`advance()`. This test has not been run.


### Active journey answer / task-state reconciliation

A confirmed inbound answer can be durably applied to an ACTIVE journey before
the associated task's pending-question state is updated. On recovery, Core
recognizes the matching inbound event in `confirmedAnswers` and invokes only
the capability adapter's deterministic `reconcile()` method; it never calls
`advance()` for that already-applied answer. The employment and public
click-and-collect adapters rebuild the task's `WAITING_FOR_USER_INPUT`
pending-question state from the durable active journey, using task-version
compare-and-swap. A mismatch or failed write remains a retryable reconciliation
failure. The runtime regression test asserts that recovery reconciles once and
does not advance the journey again. Tests are not run.


### Application-pack recovery reconciliation

Employment capability routing also owns the application-pack and application-
answer-correction journeys. Their recovery path delegates to the application
journey adapter rather than treating them as ordinary candidate-profile
onboarding. It restores the exact active question from the durable journey,
finalizes an already-recorded approval/decline or correction stage from its
persisted stage data, and preserves the explicit NOT_SUBMITTED boundary for a
prepared application pack. It does not re-interpret or re-apply the confirmed
answer. Regression coverage for stale application-pack task state has been
added; it remains unrun.


## Legacy food checkpoint database ownership correction — 23 December 2026

The Core runtime's legacy checkpoint reader and food continuity store must use the Worker-owned `env.DB`, not the Core-owned `CORE_DB`. The source previously constructed both over the runtime's Core DB handle, which would fail against a correctly empty, separately provisioned Core database because `mrai_journey_state` is part of the Worker schema.

The runtime now:
- reads the legacy checkpoint through a read-only reader on `env.DB`;
- constructs the legacy food compare-and-swap store only when a sender ownership assertion is supplied, wrapping Worker D1 with `createOwnershipGuardedD1`;
- returns explicit unavailable results if the Worker DB or required sender fence is missing;
- keeps journeys, tasks, approvals and Core domain stores on `CORE_DB`.

This preserves the ownership boundary: legacy source remains in Worker D1 until the explicit cross-database handover is completed. No live routing or migration was changed.
