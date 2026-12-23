# Core execution boundary audit

Status: source inspection only; not a runtime or deployment sign-off.

Branch: `employment/core-submission-migration-20261223`

## Confirmed remaining boundaries

| Area | Current source evidence | Required consolidation |
|---|---|---|
| WhatsApp orchestration | `src/worker.js` constructs `WhatsAppSessionEngine` and still dispatches substantial inbound work through it. | Move each remaining journey behind the existing Core inbound coordinator and capability adapters before retiring the session engine. |
| Employment | Candidate, vacancy, consent, approval, answer, submission and recovery operations are composed by Core employment coordinators over the existing Worker D1 records behind sender/scheduler fencing. | Keep one Core-owned employment lifecycle, thin provider connectors, and preserve all existing candidate/application history during cutover. |
| Legacy execution compatibility | `src/whatsapp/sessionEngine.js` still imports `AgentExecutionEngine` from `src/lib/executionEngine.js`, while that module was retired. The session engine still calls `this.executionEngine.get`, `executeApproved`, `beginPortalHandoff`, `recordUserReportedSubmission`, and `prepare`. | Migrate these exact operations to Core's execution/task/approval APIs and compatibility store. Do not restore a second execution engine or simply delete the calls. |
| Universal execution composition | The inbound Worker constructs one Core execution runtime and injects it into `WhatsAppSessionEngine`; session code no longer creates a separate runtime when invoked through the Worker. | Keep all request paths on the same composition boundary and remove the constructor fallback once all callers inject Core runtime. |
| Food fulfilment | `src/worker.js` retains `fulfillVerifiedFoodOrder` and direct orchestration around legacy restaurant order state. | Route fulfilment and tracking through the existing universal merchant order, payment and courier coordinators; retain only a thin provider adapter at the edge. |
| Core compatibility state | `src/core/runtime.js` still composes `createLegacyStateReader` and `createLegacyFoodStateStore` over Worker DB. | Treat these as temporary, explicitly fenced compatibility reads/writes. Migrate data only through the established ownership-checked handover; do not point Core task state at Worker DB. |

## Immediate build blocker

The retired `src/lib/executionEngine.js` is no longer imported by `src/whatsapp/sessionEngine.js`. Its submission lifecycle is now exposed through Core `ExecutionService` methods and Core's D1 compatibility store. The existing rows are retained; there is no parallel engine. Partner execution is a fallback after a destination-specific direct Core provider, and official portal handoff is restricted to the destination's configured submission-channel URLs. The migration remains unverified until tests/build and runtime configuration are checked.

## Recovered legacy submission contract

The original implementation was recovered from the repository history (not restored to the branch). Its exact lifecycle is:

- `prepare` creates an actor-owned `agent_executions` row in `AWAITING_APPROVAL` with a SHA-256 hash of the full payload and a ten-minute approval expiry.
- `executeApproved` checks actor identity, explicit approval, exact payload hash and expiry; atomically claims the row before invoking a destination adapter with the execution ID as idempotency key.
- A verified provider receipt alone moves the record to `COMPLETED`. Ambiguous exceptions become `EXECUTION_UNCERTAIN` and must not be retried blindly.
- If no provider adapter is configured, the state remains unsubmitted and the user may be offered an allowlisted official-portal handoff. Handoff records `AWAITING_USER_PORTAL` and extends the reference-tracking window.
- A user-supplied reference is recorded as `USER_REPORTED_SUBMISSION` / `AWAITING_PROVIDER_VERIFICATION`, never as provider-confirmed completion.
- A signed, fresh provider callback may move only a matching actor-owned portal submission to `COMPLETED` with `PROVIDER_VERIFIED` evidence.
- Status lookup is actor-scoped and returns the user-facing reference, portal and proof status without exposing another actor's record.

The current Core `mrai_executions` lifecycle uses a different state model (`PREPARED/APPROVED/SUBMITTED/SUCCEEDED/FAILED/UNKNOWN`) and cannot be substituted by renaming methods. The old configured submission adapter is also not equivalent to the current Core connector registration: the current partner adapter is registered by provider ID/domain, while the retired engine looked up adapters by destination. A correct migration must bridge these differences explicitly, preserve existing `agent_executions` rows and use the shared Core approval gate. No execution route should be enabled until this is implemented and tested.

## Required order

1. Verify the Core-owned submission compatibility lifecycle, including status, payload-hash approval, single-use execution claim, provider receipt, portal handoff and user-reported-reference capture.
2. Ensure every Worker caller injects the single Core execution runtime; remove the temporary constructor fallback.
3. Migrate employment journeys and durable candidate state to the existing Core employment adapter without losing consent or profile records.
4. Migrate food fulfilment to the existing universal merchant order lifecycle and remove Worker-level duplicate orchestration.
5. Complete compatibility data handover only after actor ownership, row counts, checksums and recovery behaviour are proven.
6. Retire the remaining session engine only after every live inbound journey is Core-routed and regression-tested.

## Verification status

- Source files inspected on the authorised branch.
- The stale `AgentExecutionEngine` import and constructor were removed from WhatsApp; the session path now uses Core `ExecutionService` only.
- Core `ExecutionService` and `D1ExecutionStore` now own the legacy submission lifecycle over existing rows, with payload-hash approval, actor ownership, atomic claim, verified provider receipt, exact official-channel portal URL validation and unverified user-reference capture.
- The Worker inbound composition root now creates and injects the Core execution runtime.
- Regression tests were added for preparation, provider execution, portal URL rejection and user-reference capture; they have not been run.
- Recovered the original execution engine implementation from Git history to establish the exact legacy payload-hash, expiry, approval, portal-handoff, user-reference and provider-proof contract; the historical file was not restored.
- A static architecture-audit guard was added to report unresolved relative JavaScript imports.
- The audit script has not been run.
- Tests, builds, database migrations, merges and deployments have not been run or performed.
- No claim is made that the deployed Worker matches this branch.


## Employment and food domain consolidation follow-up

### Employment
- The Core runtime already registers one `employment.candidate` adapter for `JOB_SEEKING`, `CV_REQUEST` and application-pack correction.
- The Core adapter uses durable Core tasks/journeys and reuses the existing deterministic onboarding transition logic; it is the intended owner of candidate onboarding and CV preparation.
- The WhatsApp session engine still contains a second legacy employment workflow, including KV onboarding state, candidate campaign orchestration, pending Lever questions and application actions.
- Do not delete that legacy workflow until the Core front-door route is enabled in a controlled environment and proves equivalent handling for onboarding, resume/profile data, current vacancy discovery, application packs, screening answers, per-application approval, status and recovery.
- Employer-side campaign dispatch and ATS submission are not automatically covered by the candidate-facing Core adapter. They need explicit Core-owned provider/action contracts before the legacy methods can be retired.

### Food and delivery
- The Core runtime maps both `commerce.food` and `commerce.retail` to the shared public merchant delivery adapter; the common merchant order approval coordinator is composed separately in Core.
- The Core discovery adapter intentionally reports `orderSubmissionEnabled: false`; order preparation and approval are separate from actual merchant submission, payment and courier execution.
- The Worker still owns `fulfillVerifiedFoodOrder` and several restaurant-payment webhook fulfilment call sites. These remain a second operational path until the Core order/payment/courier lifecycle is proven end-to-end against the existing restaurant ledger and provider callbacks.
- Do not remove the legacy fulfilment path or redirect payment webhooks until Core can reconcile existing orders, idempotency keys, provider payment references, merchant submission outcomes, courier booking outcomes and ambiguous failures without duplicate charges or orders.

### Cutover rule
The production Core front-door route remains explicitly gated by `CORE_V2_WHATSAPP_ENABLED` and a separately provisioned `CORE_DB`. Source-level adapter registration is not proof of operational cutover. Keep the legacy route intact as the controlled fallback until the Core route has passing regression evidence and real provider configuration is verified.


### Food payment and fulfilment ownership update
- Food settlement orchestration now lives at `src/core/commerce/foodPaymentSettlement.js` and is invoked through Core runtime's `settleLegacyFoodPayment()` method for both signed Paystack webhook settlement and operator recovery.
- The Worker no longer imports or owns the settlement coordinator. It supplies provider-verified payment evidence and authenticated legacy order access to the Core runtime.
- Paid legacy-order import, courier lookup/booking, and customer/merchant notice queueing now live in `src/core/commerce/legacyFoodOrderFulfilment.js`. The same Core runtime instance is reused for settlement and fulfilment within each payment operation.
- Existing `restaurant_orders` rows are retained as compatibility projections; the Core merchant-order store remains the authoritative new lifecycle. Worker DB projection writes remain until a separately verified dual-read/cutover migration is completed.
- Scheduled recovery still reads eligible legacy rows and delegates fulfilment to Core. It does not directly book couriers or send WhatsApp notices.
- Added fail-closed Core fulfilment tests. No tests/builds were run, and no database migrations, merge or deployment occurred.

Remaining cutover gates:
1. Move legacy restaurant-order read/write projections and payment-reconciliation audit writes behind explicit Core compatibility-store methods.
2. Verify all Paystack webhook, operator-recovery and scheduled-recovery paths against existing ledger rows and provider callbacks.
3. Prove duplicate payment webhooks, concurrent recovery, courier timeouts, ambiguous booking lookups and notice retries cannot duplicate charges, orders, bookings or messages.
4. Only then plan a lossless migration and remove the legacy restaurant ledger.


### Legacy restaurant-order compatibility boundary
- Added `src/core/compatibility/legacyFoodOrderStore.js` as the sender-fenced Core compatibility store for legacy restaurant-order courier projection and Paystack/operations reconciliation audit writes.
- Core runtime creates it only from the existing ownership-guarded Worker D1 binding. Settlement and fulfilment call Core runtime methods; those coordinators no longer issue direct Worker D1 writes for reconciliation events, operator audit entries, or courier projection updates.
- Existing legacy records and tables are retained. This is boundary consolidation, not data migration or production cutover. Legacy order lookup and payment-state CAS remain on the existing restaurant-order service pending a separately verified authoritative read/settlement migration.
- Tests remain unrun.


### Food compatibility operation-ownership guard
- Added `IdempotencyManager.assertOwned()`, which verifies the exact live D1 processing row and lock token and rejects completed, replaced, missing, or non-D1 claims.
- The signed Paystack `charge.success` food path now passes that claim assertion into `createFoodCoreRuntime`; each guarded legacy-D1 statement rechecks the live claim through the existing ownership-guarded D1 wrapper.
- Added focused source tests for matching, completed/replaced, and unavailable claims. They have not been run.
- Operator evidence recovery and scheduled courier recovery still construct the food runtime without a compatible operation-scoped lease. The new compatibility store therefore remains unavailable on those paths and fails closed; they must not be switched to an empty/no-op ownership callback. Their own authenticated single-operation leases are the next required integration.


### Operator and scheduled food recovery leases
- The audited operator Paystack recovery now claims a durable D1 idempotency lease keyed by order and verified provider transaction. It passes the live claim assertion into Core and completes the claim only after a non-retry settlement result; ambiguous/safe-retry outcomes retain the lease until stale-claim recovery.
- Scheduled paid-food courier recovery now claims a durable per-order D1 lease. The Core runtime and `RestaurantMenuService` both receive the same operation guard, so Core ledger writes, compatibility projection/audit writes, and legacy payment-state CAS statements recheck ownership before each D1 operation.
- `fulfillVerifiedFoodOrder` now refuses to run without an injected operation-leased Core runtime. This prevents any remaining caller from silently constructing an unguarded runtime.
- Courier failures do not release their lease immediately. After the existing stale-lease window, a later attempt re-enters Core's provider-lookup-first recovery; it does not blindly submit another booking.
- The scheduler's surrounding legacy notice and stale-notice bookkeeping remains Worker-owned and has not been migrated in this step. No legacy tables were deleted. Regression tests and end-to-end verification remain outstanding.

- The remaining unmatched Paystack charge event is also recorded through the same Core compatibility store under the live webhook lease. It remains a payment-ingress reconciliation record, not a claimed food-order payment.


### Unresolved recovery lease lifecycle
- Added `IdempotencyManager.abandon()`: it stops local lease renewal while retaining the durable D1 PROCESSING row and its owner token. The row is not deleted or marked completed.
- `assertOwned()` now rejects a claim whose last durable renewal is at least 120 seconds old. A later worker can reclaim only through the existing compare-and-set on the exact observed timestamp and previous lock token.
- Operator recovery abandons unresolved claims on rejected, safe-retry, and exception exits. Scheduled courier recovery completes only after a confirmed booking; otherwise it abandons the lease for stale-window recovery. This prevents returned requests from continuing to renew abandoned work indefinitely.
- Added tests for stale-claim rejection, abandoned-claim persistence, concurrent D1 claim exclusion, ambiguous courier lookup (no rebooking), definitive not-found (one booking), and provider-found recovery (persist without resubmission). Tests have not been run.

- Scheduled courier recovery no longer bulk-rewrites stale legacy `PROCESSING` booking rows to `UNCERTAIN` in Worker code. It selects stale attempts by `courier_booking_attempted_at`, claims each order, then lets Core import the ambiguous state as `BOOKING_PENDING` and perform provider-lookup-first reconciliation under the same operation lease.
- Stale WhatsApp notice-state bookkeeping is still performed by the scheduled Worker path and remains a separate migration item; it is not treated as courier booking evidence.
- The scheduled food task now applies the same per-run ownership assertion to its legacy D1 reads, menu-expiry operations, actor-link lookups, and immediately before each Core response-outbox enqueue. No direct `env.DB` read/write remains inside the scheduled food block; legacy state transitions are Core store methods and all other D1 access uses the guarded binding.

- Added `tests/food-payment-to-courier-lifecycle.test.js`: a deterministic integration-style regression that verifies split evidence is durably recorded before fulfilment, a verified payment reaches the shared courier coordinator, and replaying the same verified webhook reuses the existing booking without another provider booking call. This is a mocked provider/Core-D1 test, not a live Paystack/courier/WhatsApp test; it has not been run.
- The operator endpoint that resolves an uncertain restaurant notification now acquires a per-action D1 lease and delegates the audit-plus-state compare-and-set batch to Core. The Worker no longer writes `restaurant_notification_state` or its food-order audit row directly; evidence and unresolved-state checks remain mandatory. WhatsApp inbound-event/action reconciliation is a separate transport concern and remains outside this food-domain migration.
- Added tests for the operator resolution batch, required evidence, and ownership fence. Tests remain unrun.
- The Paystack settlement-review endpoint now acquires an order-scoped, time-window D1 lease and routes settlement evidence upserts, account-check aggregation, and the legacy order's reconciliation summary through the Core compatibility store. Its order read is also ownership-guarded. Worker no longer directly writes `food_order_settlement_evidence`, `food_order_settlement_checks`, or `restaurant_orders.settlement_reconciliation_*` in that endpoint.
- Added deterministic Core-store tests for settlement evidence persistence, three-account aggregation, and invalid transaction references. These tests have not been run.
- Final source scan of `src/worker.js` on this branch found no remaining direct `INSERT`, `UPDATE`, or `DELETE` statements against `restaurant_orders`. Food order state, settlement summaries, notice-state transitions, reconciliation audit, courier projections, and outbox linkage now cross the Core compatibility boundary. Worker still performs read-side orchestration and invokes Core/provider adapters; this is not a claim that every legacy food table has been removed.
- The Sentinel-approved restaurant-order notice handoff now uses a durable per-order notice lease, guarded actor-link reads, Core response-outbox enqueue, and Core-owned outbox-link persistence. Duplicate or concurrently processing notices are not queued again; an ambiguous enqueue/recording failure leaves the claim to expire safely and the outbox's stable execution ID prevents a duplicate send.


### Paystack food webhook business-boundary consolidation
- Core now exposes `processLegacyFoodPaymentWebhook()`. It performs the legacy order lookup through the Worker's ownership-guarded read adapter, validates the order/payment state, routes mismatches to Core reconciliation, and invokes the existing Core-owned split-evidence settlement and fulfilment coordinator.
- The Worker Paystack handler is reduced to provider-event authentication/validation, durable inbound idempotency lease management, guarded adapter construction, Core invocation, and HTTP acknowledgement/retry handling. It no longer decides whether a food order is eligible for settlement or interprets the order/payment mismatch.
- The unmatched-payment record remains an explicit Core compatibility-store write under the same event lease. Concierge payment references retain their existing separate flow.
- This is a source-level ownership consolidation only. No tests/builds have been run; no migrations, merge, or deployment were performed.


### Employment consolidation: current cutover boundary
- The Core employment capability is implemented and registered for `employment.candidate` / `employment.cv`; its adapter owns durable Core task/journey progression, candidate onboarding, CV preparation, vacancy search preparation, and application-pack journeys.
- The Worker retains a compatibility ingress path for senders whose Durable Object employment owner is still `LEGACY`, but all employment-domain reads and writes in that path now enter the Core-owned `EmploymentCandidateJourneyCoordinator` through a verified sender fence. This is not a second employment engine: the old `src/employment/journeyEngine.js` implementation has been deleted and its candidate/vacancy responsibilities now live in `src/core/adapters/employmentCandidateJourneyCoordinator.js`. The legacy owner flag remains a data-ownership/continuity gate, not permission to execute legacy domain logic.
- The Durable Object owner gate has `LEGACY`, `TRANSFER_PENDING`, and `CORE` states. The live Worker now invokes the cross-database handover coordinator for one supported subset: active, unpaused job-seeker onboarding with no parked state, employer questions, application pack, pending application or CV/document intake. It stages the exact Worker D1 checkpoint, commits the converted Core journey and receipt, commits the Durable Object owner, and finalizes the Worker D1 owner and inbound-event binding.
- Employment is still not fully consolidated. Existing application packs, employer screening, CV review/upload, unsupported onboarding steps and other mixed legacy states remain legacy-owned or require domain review. Do not remove the legacy engines or claim full employment cutover until those workflows have equivalent Core ownership, continuity and recovery.


- Added `tests/legacy-food-payment-webhook-core.test.js` for Core-owned unmatched-payment reconciliation, amount/state mismatch quarantine, eligible-payment delegation, and fail-closed reconciliation persistence. The test file is saved but has not been run.
- The Core webhook boundary now validates the exact reference, ZAR currency, positive integer amount, provider transaction ID, event ID, and required Core service methods before reading or mutating food-order state. The duplicate Worker-side payment matcher and its amount/state decision branch have been removed.


### Employment ownership handover protocol — source work added
- The Core bridge now exposes one sender-fenced handover operation. It reserves the Durable Object owner as `TRANSFER_PENDING`, stages the exact legacy D1 checkpoint under the same sender fence, commits and verifies the Core journey receipt, commits the Durable Object owner to `CORE`, then finalizes the Worker D1 owner marker.
- The reservation ID is the cross-database handover intent ID. This lets recovery inspect the exact staged intent without guessing or creating a second transfer.
- Recovery handles interruption at each durable boundary: an orphan Durable Object reservation with no D1 intent is safely aborted to `LEGACY`; a staged D1 intent is committed idempotently to Core, the Durable Object commit is replay-safe, and the Worker D1 finalization is retried. A post-commit failure is not rolled back into concurrent legacy ownership.
- Core commit recovery no longer requires the original inbound event to remain in `PROCESSING`. It revalidates the retained identity-verified event, exact sender aliases, immutable source hash, `TRANSFER_PENDING` legacy checkpoint and current sender fence. This permits recovery after the original WhatsApp webhook safely completed or timed out.
- The Worker now permits a `CORE`-owned employment request to continue only when Core WhatsApp ingress is explicitly enabled, production-only side-effect guards pass, and `CORE_DB` exists. The legacy employment execution block is restricted to `LEGACY` owners. A `CORE` owner is never silently sent back through legacy execution.
- The Durable Object Core-owner commit is idempotent for the exact same actor, source hash and reservation; mismatched reservations remain rejected.
- Added regression coverage for Durable Object commit replay, actor/source mismatch rejection, and exact-reservation abort. Tests are saved but have not been run.
- The handover operation is now invoked for the narrowly validated active onboarding subset. The Worker reads the exact KV onboarding snapshot and D1 checkpoint, confirms the absence of separate pending application/employer/CV state, and preserves the existing AI-envelope journey identity through the Core commit. All other legacy employment states remain blocked from automatic transfer. The source path and tests are saved but have not been run; no live transfer or deployment has been verified.


- The production Worker Core handoff now explicitly excludes employment tasks and employment-owned active-journal replies while the sender owner is `LEGACY`. Those requests continue through the legacy writer; a `CORE` owner enters Core only when the production Core flag, non-preview side-effect guards and Core D1 binding are present. This prevents the global Core ingress switch from accidentally sending a legacy-owned employment journey to Core before its handover.
- Handover finalization can now complete after the original inbound webhook has finished: it updates only the identity-verified event's Core linkage fields, retaining the original sender alias and message binding, without requiring its old processing lease to remain active.
- The source audit now checks that the Durable Object/Core handover API exists, the Core-owner path is explicitly gated, and legacy employment writes remain owner-restricted.


- The Worker now invokes the bounded handover recovery API when the same sender later makes an employment-related WhatsApp request while ownership is `TRANSFER_PENDING`. It re-reads the Durable Object owner after recovery: a recovered `CORE` owner enters Core ingress, a safely aborted orphan returns to `LEGACY`, and unresolved states remain blocked. Recovery never falls back to legacy while the owner is pending.


- Core employment task/journey state remains in `CORE_DB`, while existing candidate profiles, consent records, CV/application records and their domain tables remain in the existing Worker employment database during the controlled migration. The employment adapter now receives the same sender-fenced legacy D1 boundary already used by Core compatibility services; it does not get a second independent database wrapper. This lets Core-owned employment journeys reuse existing candidate records without copying or resetting them, while all domain reads/writes remain fenced.


### Clean employment first activation
- New employment requests can now move a sender from `LEGACY` to `CORE` without a data-transfer operation only when the production Core ingress is enabled and the Worker has positively checked the legacy onboarding KV record, saved WhatsApp employment flags, active application-pack reference, pending Lever screening questions, CV/document intake state and existing candidate profile lookup.
- Any active/paused onboarding, application-pack reference, pending employer question, pending CV/document intake, corrupt/unreadable legacy state, or failed database/KV lookup prevents activation. The sender remains `LEGACY` and the old workflow remains the sole writer.
- The Durable Object records a hash-bound `CLEAN_EMPLOYMENT_STATE` activation, permits exact replay, and refuses activation over `TRANSFER_PENDING` or any non-LEGACY owner.
- Core employment task/journey records are created in `CORE_DB`; existing candidate/profile/consent/application domain data is read and written through the shared sender-fenced Worker D1 compatibility boundary. This avoids copying completed profiles or creating a second candidate database.
- This is a source implementation. It has not been tested or enabled in Cloudflare. Existing active legacy journeys still require a separately verified handover; this activation path deliberately does not migrate them.


- The clean-activation caller treats the Durable Object response as potentially ambiguous: it blocks legacy routing before attempting activation and always re-reads the authoritative owner afterward. If the owner cannot be confirmed, the request fails closed instead of allowing a legacy write after a possible Core commit.


### Core application-pack WhatsApp delivery
- The Core application-pack journey now receives a Worker-owned delivery adapter. It sends the already-generated vacancy-specific PDF artifacts through Green-API using short-lived opaque download URLs; it does not rebuild the pack or create a second candidate/application state machine.
- Delivery is idempotent by the Core application-pack idempotency key. Each artifact is marked `SENDING` before the provider call, then `SENT` only with a provider message ID. An ambiguous send is quarantined as `UNCERTAIN` and is not blindly resent. Completed deliveries replay their stored receipt without sending duplicate files.
- The download endpoint accepts only short-lived random tokens, private application-pack object keys and PDF filenames; bytes are read from the existing private resume store and returned with no-store headers.
- This closes the missing Core application-pack file-delivery callback at source level. The Worker still needs runtime verification of Green-API file delivery, callback receipt persistence and recovery from uncertain provider outcomes. No tests have been run.


- Core application-pack file delivery revalidates the sender Durable Object fence immediately before the provider send and after the provider response. If ownership is lost after a send, the durable artifact state remains `SENDING`/uncertain and is not resent automatically.


### Core standalone CV delivery
- A Core `CV_REQUEST` with an existing candidate profile now requires the Worker delivery adapter before the task can be marked prepared. The adapter renders PDF and editable DOCX from the Core-prepared CV, stores them in the private resume store, and sends them through short-lived existing CV download URLs.
- Delivery is idempotent by actor/task. Provider message IDs are required; ambiguous sends are marked `UNCERTAIN` and are not blindly resent. The task records the CV object key, delivery receipt and `PENDING_CANDIDATE_REVIEW` status. This is a draft only; it is not approved, shared or submitted.
- If the candidate profile is incomplete, Core continues its onboarding journey; the user can request the CV again after the profile is completed.
- Source integration is saved, but no tests or live Green-API delivery have been run. The exact-version approval and candidate correction flows are now implemented in Core source; they still require test and runtime verification.


### Replay-safety corrections — employment ownership and food payments
- The Durable Object employment-owner `commit` action now accepts an exact already-committed Core reservation as a replay before applying the pending-only transition guard. This closes the lost-response recovery gap after Core ownership was committed. The exact actor, source hash and reservation ID must all match; `abort` remains restricted to the pending reservation and cannot roll a committed Core owner back to legacy.
- Food webhook replay for an already-paid order now requires the exact Paystack provider transaction ID already stored on that order. A matching webhook event ID by itself is not transaction identity and cannot legitimise a different provider transaction.
- Regression cases were added for committed-owner replay and rollback rejection, plus same-event/different-transaction rejection and exact-transaction replay. Source and test files are saved; tests/builds have not been run.


- Clean employment activation now checks the durable `employment_applications` ledger for pending, awaiting-approval and submission-pending records belonging to the active candidate. A stale or cleared KV application-pack pointer is no longer treated as proof that no application remains open. Lookup errors fail closed and keep legacy ownership unchanged. The architecture audit now guards this check. This source change is not runtime-tested.


- The employment continuity policy now classifies candidate checkpoint fields as `revalidate` under policy version 2. That classification alone does not authorize transfer: the Worker and bridge independently reject parked onboarding, outstanding employer questions, application-pack state, CV-awaiting and document-intake work. These users remain LEGACY-owned until those separate workflows are migrated.


### Candidate CV delivery bridge correction
- A final source trace found that the Worker supplied `deliverCandidateCv` but `createWorkerCoreBridge` did not destructure that option before forwarding it to `createCoreV2Runtime`. JavaScript therefore left the runtime callback undefined, so the candidate CV path could not actually reach the Worker WhatsApp delivery adapter.
- The bridge now accepts and forwards `deliverCandidateCv`. The architecture audit explicitly checks both the bridge input and runtime forwarding, in addition to the Worker callback and Core adapter.
- This corrects source wiring only. The CV send, private download links, sender-fence checks and candidate review lifecycle still require tests and runtime verification.


### Candidate CV content-version binding
- Core computes a SHA-256 fingerprint of the exact generated CV text and persists it with the prepared candidate-CV task reference.
- The Worker WhatsApp delivery adapter requires that fingerprint, records it with the delivery state, and refuses to replay a completed or uncertain delivery if the same actor/task is later presented with different CV content. This prevents a delivery receipt for an older file from being attached to a newer CV draft after a partial task-state failure.
- The content hash is a consistency binding, not candidate approval. The candidate must still review and explicitly approve the exact draft before it is used, shared or submitted. Runtime delivery and review behaviour remain untested.


### Food payment webhook acknowledgement boundary
- A failed authoritative Core settlement is no longer converted into a successful webhook outcome merely because a secondary reconciliation note could be written.
- Failed split-ledger writes, paid-order compare-and-set conflicts, and other settlement failures remain failed webhook processing outcomes so the provider can retry against the transaction-ID-idempotent settlement path.
- Only a successful settlement result or a separately persisted unmatched/mismatch reconciliation result is acknowledged as handled.
- Added a regression test for a split-ledger write failure; it has not been run. This is source-level correction only, not runtime verification.

- The Worker now releases the exact owned Paystack webhook claim before returning 503 for a failed Core settlement, allowing provider retries to re-enter immediately instead of waiting for the stale-lease window. The release is token-scoped by the existing idempotency manager.

### Candidate CV exact-version approval
- Candidate CV drafts now create an immutable approval record in the existing Core core_v2_approvals store, bound to actor, task, action candidate.cv.approve, private PDF object key, SHA-256 content hash, preview hash, state version and seven-day expiry.
- The Worker sends a separate structured WhatsApp approval button only after both PDF and DOCX delivery receipts are confirmed. The button-delivery state is persisted as SENDING/SENT/UNCERTAIN under the existing sender fence; ambiguous delivery is quarantined and never blindly resent.
- Core resolves the button through an actor-scoped adapter, consumes the shared one-shot approval, verifies the exact CV hash and object key against the task, and records candidate approval against that same hash using task-version compare-and-swap.
- Replayed approval is idempotent only for the same approved CV hash. An approval cannot silently transfer to a regenerated or changed CV.
- A Core response-outbox confirmation tells the candidate that approval applies only to the reviewed version and does not share the CV with an employer or submit an application.
- Added focused source tests for actor isolation, exact-hash binding and idempotent approval replay. Tests and the static architecture audit have not been run.
- Approval records only that the candidate accepted the exact draft version. It does not share the CV or submit an application. Candidate-requested corrections regenerate a new draft version and invalidate older pending reviews; the corrected version must be reviewed and approved separately.
### Candidate CV correction and supersession
- CV_REQUEST UPDATE_SECTION now accepts only grounded WORK_EXPERIENCE, EDUCATION, or CONTACT_DETAILS corrections. Contact edits require an explicit NAME, EMAIL, PHONE, or LOCATION field and the exact replacement value. Unsupported presentation/whole-document edits fail closed rather than silently changing facts.
- Candidate profile correction updates the existing employment_candidates and employment_candidate_identities records together through the sender-fenced D1 boundary, using old-row version/content predicates and D1 batch guards. Existing work history and education are retained when appending candidate-provided updates.
- Correction writes include a task-scoped change hash in the candidate profile so an inbound replay cannot append the same work-history or education update twice. Reusing the same task ID with different correction content is rejected.
- Pending review tasks for older CV versions are cancelled after correction. Independently, the review-button adapter compares the draft's recorded candidate profile updated_at with the current candidate row; a superseded draft cannot be approved even if its old button is replayed.
- The candidate profile resolver preserves a candidate-provided CV contact phone rather than replacing it with the WhatsApp identity number.
- Focused CV approval tests now include profile-revision supersession. No tests or architecture audit have been run; source changes remain unverified at runtime.
### Active employment onboarding ownership transfer
- The existing read-only `legacyEmploymentOnboarding` converter is now connected to the existing cross-database `crossDatabaseLegacyJourneyHandover` coordinator. The Worker reads the exact `job_onboard:<sender>` KV state and the sender-fenced `mrai_journey_state` D1 checkpoint.
- Only an active, supported, unpaused onboarding interview with no parked onboarding, pending employer questions, active application pack, durable pending application, CV-awaiting or document-intake state can transfer. The bridge independently validates these exclusions before it reserves the owner.
- The handover reserves `TRANSFER_PENDING`, commits the converted Core journey and receipt, commits the Durable Object owner to `CORE`, then finalizes the Worker D1 owner and inbound-event binding. Ambiguous owner reads become `UNAVAILABLE`; legacy writes are not resumed while ownership is uncertain.
- The imported journey preserves the exact IDs and state version already bound by the single AI front door. Core journey version is retained in the cross-database commit. For later messages, the Worker loads the actor-owned Core employment question through the bridge before AI interpretation; inability to load it fails closed.
- The imported journey binds candidate persistence to the verified WhatsApp phone separately from the Core actor ID, so opaque Core actor identifiers are not written as candidate phone numbers.
- Other active employment states remain legacy-owned/manual-review. This is not a complete employment cutover: pending application packs, employer screening, CV document intake, CV review and unsupported onboarding steps still require their own verified migration paths.
- Tests and static audit were updated for policy version 2, exact journey identity continuity, profile phone binding and owner transfer. None have been run.

### Candidate CV approval sender-fence hardening
- The structured CV approval handler now fails closed when no sender-ownership assertion is supplied. It rechecks the Durable Object sender fence after its approval/task/profile lookups and immediately before consuming the single-use approval, so a lease lost during those reads cannot consume the approval.
- Regression tests cover missing ownership and ownership loss before approval consumption. The source audit now checks this fence and its previous candidate-correction predicate syntax error has been repaired. None of these checks have been run; no deployment has occurred.


### Exact approved CV file integrity for employer applications
- The application-specific CV approval path now computes SHA-256 over the exact stored PDF bytes when the candidate approves the tailored CV for a named application. The hash is persisted alongside that application's CV object key and approval metadata.
- The subsequent application approval snapshot must bind the same application reference, immutable object key and PDF hash. The Core/legacy application approval boundary rejects missing or mismatched CV hash evidence; the submission dispatcher rechecks the same binding before provider execution.
- The Lever adapter retrieves the exact stored CV bytes and verifies their SHA-256 against the application-specific approval record immediately before upload. Missing or changed bytes fail closed; an older/general CV cannot substitute for the approved application CV.
- The WhatsApp application-approval step also refuses to proceed unless the exact CV file hash was saved with the candidate's application-specific CV approval. Older records without that digest must be refreshed and reviewed again; they are not silently grandfathered into submission.
- This is separate from standalone candidate CV approval. Approving a general CV draft does not grant permission to share it with an employer, approve an application, or submit an application. The per-application CV review and separate application approval remain mandatory.
- Regression fixtures were updated and a missing-hash approval test was added. Tests and the architecture audit have not been run; this remains source-level work only.


### Core application-pack CV approval is now a separate step
- The Core application-pack journey now delivers the vacancy-specific pack, then asks the candidate to explicitly approve the exact tailored CV using the matching application reference. A generic YES or PACK REVIEWED response cannot satisfy this CV approval stage.
- CV approval is persisted against the existing D1 application-pack snapshot using its current SHA-256 compare-and-set. It binds the generated CV artifact's object key and PDF hash to that one application reference. The pack cannot advance to general pack review until this evidence is present and valid.
- The subsequent PACK REVIEWED step confirms the cover letter and employer answers; the final APPROVE MR-… step remains a separate authorisation for the application itself. The candidate can also decline the application at the CV-review stage using the exact application reference; a decline does not approve or submit anything. Core reconstructs the submission snapshot from the reviewed, integrity-checked D1 record and passes the exact approved CV object key/hash into the existing application approval gate.
- The application approval boundary rechecks the stored pack hash, review timestamp, CV approval, artifact hash and application reference. The Lever submission adapter independently hashes the retrieved PDF bytes immediately before upload. Standalone CV approval remains unrelated to employer sharing or application submission.
- Core re-reads and hashes the exact stored PDF immediately before recording CV approval and again before accepting final application approval. If the file is missing, has changed size or its digest differs, the approval step fails closed.
- CV approval, pack-review confirmation and final application approval each re-resolve the candidate profile and reject a pack if the candidate profile revision has changed since the vacancy-specific CV was generated. The final D1 application-approval compare-and-set repeats that profile revision check atomically with the mandate and consent checks, closing the read-to-write race.
- The Worker verifies every generated application-pack PDF against its declared size and SHA-256 before sending it to WhatsApp. The short-lived download endpoint repeats the integrity check before returning bytes, and delivery replay refuses a different artifact version under the same application key.
- Core journey tests cover the separate CV approval stage, early pack-review rejection, exact approved CV binding and rejection when stored PDF bytes change after delivery. The tests and static audit have not been run; source changes are not runtime-verified.


### Employment adapter source review correction
- A prior inspection incorrectly described an SQL guard expression as an orphaned SQL fragment and claimed it had been removed. That claim was not substantiated. The current source has one exported `createEmploymentTaskAdapter` implementation; the unsupported fragment check has been removed from the architecture audit.
- No runtime or load defect is claimed from that earlier inspection. The employment adapter's verified-phone ownership, sender-fenced correction writes, CV content hashing and application-pack delegation remain the intended boundaries. Tests and the architecture audit have not been run.
- Standalone CV approval remains limited to the candidate's exact draft. Employer use follows the separate vacancy-specific CV approval, complete application-pack review, and exact application approval stages; submission status remains distinct from approval/queueing.


### Clean employment ownership activation now blocks every nonterminal application
- The clean-account LEGACY-to-CORE activation check previously blocked only a narrow set of pending application statuses. It could miss an already approved `QUEUED` application, a `SUBMITTING` handoff, an `SUBMISSION_UNCERTAIN` provider outcome, or a candidate-action-required application state. That could transfer routing ownership while legacy application work still needed recovery.
- The activation query now treats every application row as blocking unless its status is one of the explicit terminal states `SUBMITTED`, `DECLINED`, `EXPIRED`, or `CANCELLED`. Unknown, null, queued, submitting, failed, and uncertain states therefore fail closed and retain LEGACY ownership for reconciliation.
- The static architecture audit now checks for this terminal-state allowlist. The audit and tests have not been run; this is source-level protection only.


### Application approval decision persistence moved into Core
- The application-pack adapter no longer imports or constructs the old employment engine for the candidate's final APPROVE/DECLINE decision. Core now owns the exact application-record transition and its audit event.
- Approval is bound to the actor-owned application, candidate, vacancy, exact approved snapshot, candidate profile revision, active/verified vacancy, current expiry/freshness, and live application mandate/consent. Decline is bound to the same candidate/application/vacancy tuple and only transitions a still-pending approval.
- The status transition and corresponding audit event are issued in one D1 batch. If either statement does not report its expected single-row change, Core fails closed and does not advance the journey as approved/declined.
- The approval decision no longer depends on a legacy engine instance. The remaining scheduled provider submission/recovery boundary was subsequently moved into Core; see the employment submission section below.
- The architecture audit now checks that the Core application-pack adapter has no legacy engine coupling and retains the batched decision/audit boundary. The original test fixtures were updated later in this branch to exercise the direct Core-owned database path. Validation remains outstanding; this is saved source only and is not runtime-verified.


### Employment application submission and recovery moved into Core

- Added `src/core/adapters/employmentApplicationSubmissionCoordinator.js`. Core now owns queued-application selection, approved-snapshot hash and identity verification, atomic claim, live mandate/consent recheck, vacancy/source freshness checks, provider handoff, outcome transitions, candidate notification records, and stale `SUBMITTING` quarantine.
- The coordinator operates on the existing Worker employment D1 records through the same ownership-guarded database passed by the scheduled Worker lease. Candidate profiles, applications, consent evidence, event history and notifications are not copied to a parallel database. No migration was added.
- `src/core/runtime.js` composes the coordinator and exposes `dispatchEmploymentApplications()` and stale-submission reconciliation. The runtime refuses to compose the submission coordinator without the fenced Worker D1 compatibility boundary.
- The scheduled `employment_dispatch` Worker task now acquires a durable `IdempotencyManager` lease, constructs Core with the lease assertion, and invokes Core's dispatcher. It no longer constructs the old employment engine or calls `dispatchQueuedWork()` for scheduled application submissions.
- Removed `dispatchQueuedWork()`, `reconcileStaleSubmissions()`, the provider-adapter field and submission-outcome reflection from the old employment engine before retiring it. There is now one application submission/recovery state machine: the Core submission coordinator.
- Preserved candidate vacancy matching as a separate preparation-only scheduled task. It runs under its own D1 ownership lease and guarded Worker DB, creates only `AWAITING_APPROVAL` records, and cannot invoke a provider. This keeps vacancy matching separate from application submission and exact candidate approval.
- `LeverApplicationAdapter` remains the provider connector. It receives only the exact approved vacancy and candidate snapshot; it does not own application status, retries, or recovery.
- Ambiguous provider outcomes and stale in-flight rows become `SUBMISSION_UNCERTAIN`; Core never automatically retries them. A late provider confirmation may resolve the same application from `SUBMISSION_UNCERTAIN` to `SUBMITTED`, without creating a second provider attempt.
- Candidate WhatsApp notification delivery remains a separate transport/outbox concern. Core owns the durable notification records and application lifecycle.
- Updated the application-pack test fixture to exercise Core's direct atomic approval/audit batch rather than a stubbed legacy engine. Moved dispatcher-specific tests out of the legacy engine suite and added focused Core submission-state-machine tests for verified receipts, provider uncertainty/no retry, late confirmation, stale recovery, invalid/missing snapshots, consent revocation, vacancy invalidation, external portal handoff, required candidate answers and concurrent claim exclusion. Added architecture-audit assertions for the Core boundary and retirement of the legacy dispatcher.
- **Validation is outstanding:** no tests or architecture audit have been run. The container could not reach GitHub to obtain a local checkout, and GitHub Actions quota remains unavailable. No successful test/build is claimed.
- No production database migration, merge or deployment was performed. The work remains on this isolated branch pending validation and review.


### Remaining employment lifecycle boundaries after submission cutover

- Candidate vacancy matching now runs through `EmploymentCandidateJourneyCoordinator` in Core under its own scheduler lease. It remains preparation-only and can create only `AWAITING_APPROVAL` rows.
- Candidate completion of provider-required Lever questions, resumption of an `AWAITING_CANDIDATE_ANSWERS` application, and candidate-reported external-portal submission still use legacy employment-domain methods. The Core submission coordinator now persists the required question state and owns provider outcomes, but those candidate-response transitions remain a follow-on migration boundary.
- The WhatsApp session compatibility layer receives an injected Core employment coordinator facade; it no longer imports or constructs an employment engine or a Lever provider adapter. Submission calls route to Core's single submission coordinator.
- Job-seeker onboarding transition logic now lives in `src/core/adapters/jobSeekerOnboardingCoordinator.js` and is composed by the Core runtime. Its existing Worker KV continuity record is accessed only through `createOwnershipGuardedKV`, which verifies the same sender/scheduler fence before every read or write. No old `src/employment/jobOnboarding.js` module remains.
- `EmploymentJourneyEngine` and `src/employment/journeyEngine.js` have been removed; their candidate/vacancy responsibilities were relocated into `EmploymentCandidateJourneyCoordinator` in Core. The Core coordinator now owns candidate profile continuity, consent, matching, pending questions, application preparation/approval compatibility, candidate-reported portal completion/outcomes, submission and recovery. The Lever adapter remains provider-only.
- The Worker still has legacy-owned onboarding/session records to reconcile as part of the broader WhatsApp ingress handover; no claim is made that the entire WhatsApp session engine has been retired. Tests/build/audit remain unrun; no merge or deployment has occurred.
