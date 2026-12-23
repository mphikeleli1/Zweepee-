# mrAI Universal Execution Layer

## Purpose
One deterministic lifecycle for approved actions across connected services. mrAI remains WhatsApp-native: natural-language intent is classified, then deterministic workflows locate, prepare, execute and track the action.

## Capability domains
- Email: search/read threads, draft, reply, send, label and archive.
- Calendar: availability, create/update events, RSVP and cancellation.
- Documents: read, extract, create, edit, export and share files.
- Bookings: appointments, restaurants, accommodation, transport and reservations.
- Applications: jobs, tenders, education, grants and other applications.
- Forms: validate, fill and submit.
- Commerce: product discovery, carts, checkout and order tracking.
- Travel: flights, accommodation, ground transport, ticketing and check-in where provider APIs support it.

These are capability domains, not a claim that every provider is already connected.

## Required lifecycle
1. Understand the user's intent.
2. Locate the authoritative account, provider, record, slot or application.
3. Prepare and validate the provider-specific operation without side effects.
4. Preview material facts: destination, content, dates, answers, price, terms and consequences.
5. Capture explicit approval tied to that exact preview/version.
6. Execute with a stable idempotency key.
7. Verify using authoritative provider confirmation.
8. Track state, evidence, failures and next steps.

## Non-negotiable invariants
- Prepare never sends, books, purchases, cancels, submits or shares.
- Approval is bound to one user, account, action and immutable preview. Any material change invalidates it.
- Never retry blindly after a timeout. Reconcile with provider state first.
- A click, HTTP 200, queued request or local record is not proof of success.
- SUCCEEDED requires authoritative verification. UNKNOWN is separate from FAILED because the provider may have acted.
- Persist ownership, consent scope, provider, timestamps, idempotency key, transitions and evidence.
- Encrypt OAuth tokens at rest, use least-privilege scopes, isolate accounts and support revocation.
- Payments, purchases, applications, cancellations, legal declarations and sensitive sharing require exact preview and explicit approval.
- Never fabricate submission, booking, delivery, message or check-in outcomes.

## Adapter contract
Each provider adapter implements:
- prepare(input, context) -> preview + operation, with no external side effects.
- execute(operation, context) -> provider submission, passing idempotencyKey.
- verify(submission, context) -> verified flag + evidence from provider state.
- Recommended: lookupByIdempotencyKey(key, context) to reconcile uncertain outcomes before retrying.

The shared service owns lifecycle and policy. Provider adapters own API details. AI intent discovery cannot invent execution parameters. Structural provider validation is centralised in `src/core/execution/providerAdapterContract.js` and reused by typed Core coordinators and the generic connector registry. The registry accepts one registration per provider identity, with all supported domains declared together; duplicate registrations are rejected rather than silently replacing an adapter. Typed payment, refund, merchant checkout, courier, travel, employment and professional-tool workflows retain their domain-specific state transitions and evidence rules, but must not create parallel generic registries or bypass Core ownership, approval, idempotency and reconciliation.

## Persistence
The old `src/lib/executionEngine.js` has been retired. Its signed provider-callback verification, operational review queue and operator reconciliation now run through Core's `ExecutionService` and `D1ExecutionStore`. Existing `agent_executions` rows remain in place as a compatibility record store; no records are copied, reset or deleted by this source migration. The table is read/updated only by the Core D1 compatibility store and remains subject to retention and account-erasure rules. Do not add new execution paths or providers to it. Both universal and legacy operator reconciliation now pass through Core's `ExecutionService` and D1 store, with the state transition and audit insert required to succeed together. Operator-resolved universal executions are not stamped with provider `verified_at`; the audit row explicitly records the operator resolution separately from provider-confirmed completion. The review endpoint takes its reviewer identity only from the server-side `EXECUTION_OPERATIONS_REVIEWER_ID` binding; it does not trust a caller-supplied reviewer field. The existing review token remains mandatory, rate-limited and must be kept secret. If the reviewer binding is absent, reconciliation fails closed. The compatibility callback requires a fresh HMAC-SHA256 signature, rejects ambiguous delimiter-containing signed fields and future-dated confirmation evidence, and performs a conditional one-time state transition. Callback authenticity is not a substitute for an independently trusted provider contract; the configured callback secret must remain restricted to the authorised sender.

The production store must provide durable, atomic compare-and-set transitions. The in-memory store shipped with this first implementation is for tests/local development only. Implement the production store with Cloudflare D1 transactions or Durable Objects. Store OAuth secrets in an encrypted token store, not execution rows.

## Safe recovery of uncertain outcomes

The shared execution service exposes `recoverUnknown({ executionId, userId })` for the interrupted `APPROVED`, `SUBMITTED` and `UNKNOWN` states.
It never treats a timeout as proof of failure and never replays an action
unless the provider adapter explicitly declares `supportsIdempotencyKey = true`
and implements `lookupByIdempotencyKey(operation, context)`.

The lookup contract is:
- `{ status: 'FOUND', submission }`: verify the original provider result; do not resubmit.
- `{ status: 'NOT_FOUND', definitive: true }`: resubmit only from `APPROVED` or `UNKNOWN`, with the exact original idempotency key. A `SUBMITTED` record is never resubmitted.
- A durable `SUBMITTED` record is verified from its persisted submission; it is not sent through `execute` again.
- Any ambiguous, unavailable, or unsupported lookup: retain UNKNOWN and do not resubmit.

Recovery ownership is persisted in D1 as a random token plus a five-minute lease.
The row retains its original `APPROVED`, `SUBMITTED` or `UNKNOWN` state while reconciliation runs.
D1 claims are atomic and fenced by both the expected state and current token. Only
the current token can complete or release a lease. If a worker dies, another worker
can reclaim the lease after expiry. A stale worker cannot overwrite the newer
worker's result. The same lease contract is implemented by the in-memory test store.

If the approval is durably consumed but the Worker stops before the execution service claims `PREPARED -> APPROVED`, the gateway may resume only that exact `CONSUMED` approval when actor, task, action, target, payload hash, preview hash and preview version all still match. The execution service's atomic `PREPARED -> APPROVED` compare-and-set remains the single-execution gate. Expired, revoked, mismatched or otherwise unavailable approvals are never revived.

The WhatsApp flow preserves the execution ID when an approved action becomes UNKNOWN.
The user can send RETRY to reconcile the original action; RETRY is not a second approval
and must not cause a duplicate submission.

Google Calendar event creation is the first connected provider operation with this contract: mrAI assigns the event ID before approval, submits that exact ID to Google, and checks that ID before any retry. This makes a timeout recoverable without creating a second event. Gmail sends, Docs creation, Drive writes, employment applications, restaurant checkout and transport bookings are not enabled by this change; they require their own provider-supported idempotency/reconciliation implementation.

A provider is not considered retry-enabled merely because it supports the shared API.
Its adapter must implement and test authoritative lookup and idempotent resubmission.
Until then, mrAI must keep the action pending and tell the user to check the provider
rather than claim that retry is complete.

## Provider rollout
1. Gmail: OAuth, thread search/read, draft, approved send, sent-message verification.
2. Google Calendar: availability, create/update/RSVP/cancel and event verification.
3. Documents: Drive/Docs or another user-authorised file provider with scoped read/write/share permissions.
4. Bookings, job applications and forms: official APIs first; controlled browser automation only where provider terms and user permissions allow it.
5. Travel and commerce: live quote/availability, preview, approval, booking/payment confirmation, tracking and servicing.

## Core task lifecycle integration status

The runtime now exposes task-bound `prepareTaskAction`, `executeTaskAction` and `recoverTaskAction` operations in addition to the lower-level gateway methods. Preparation persists the execution and approval IDs onto the actor-owned task before approval can be requested. Execution consumes the exact approval, then calls a task-state claim hook that must persist `AWAITING_APPROVAL -> EXECUTING` before the provider call. Verified provider receipts are converted into opaque task-bound completion evidence; missing evidence or uncertain outcomes leave the task unresolved. Recovery handles the crash window where the task is EXECUTING but the execution service is still PREPARED by resuming only through the exact consumed approval; APPROVED, SUBMITTED and UNKNOWN execution records use provider reconciliation. UNCERTAIN task transitions require `source: 'RECONCILIATION'`.

The task lifecycle is now wired into the authenticated Worker path in source. Normal Core text handoff passes the configured universal execution service; the separate structured approval-button route passes that service only for the opaque `core:v1:approve:<approvalId>` protocol and only when `CORE_V2_APPROVAL_HANDOFF=true`. That route is restricted to GREEN-API, requires the sender lock, inbound event claim, Core DB and execution service, and resolves the approval against actor-owned Core records. The Core BUTTON adapter checks the task/approval/action binding and sender ownership before invoking task execution or recovery. Free text does not enter the structured approval route.

Government filing preparation now selects a registered destination-specific direct connector before the generic `sa-government-submissions` partner connector. No direct department filing adapters are currently registered, and the generic partner is not connected unless its configuration and destination allowlist are supplied. Therefore this is source-level routing and approval integration, not proof that any government filing API is live.

Source wiring has not been tested or verified end-to-end. Required launch gates remain: run the relevant unit/integration tests, provision and isolate Core DB, configure the required execution encryption key, confirm the two Worker feature flags for their respective routes, configure an actually authorised provider adapter, and complete sandbox plus WhatsApp end-to-end verification. Do not describe the workflow as production-ready until those gates pass.

## Integration selection policy\n\nAll provider integrations follow the platform-wide direct-first, partner-last rule in [integration-selection-policy.md](integration-selection-policy.md). This applies across capability domains; provider marketing claims or a read-only API do not establish authority for a write or filing action.\n\n## Production gates
The shared lifecycle is not itself a live provider integration. Each provider still requires credentials, OAuth scope review, rate-limit handling, reconciliation/webhooks, durable Cloudflare storage, audit retention, sandbox tests and end-to-end WhatsApp tests. Do not advertise a provider as connected until those gates pass.


## Implemented foundation (December 2026)

- Shared execution state machine and connector registry.
- Durable Cloudflare D1 execution store with atomic state compare-and-set.
- Google Workspace OAuth linking initiated from WhatsApp using `CONNECT GOOGLE` or `CONNECT MY PERSONAL GMAIL`.
- Google account status available through `GOOGLE STATUS` or `MY CONNECTED ACCOUNTS`.
- OAuth state is single-use, expires after ten minutes, and is tied to the WhatsApp sender identity.
- Google refresh/access tokens are AES-GCM encrypted in D1.
- Google Workspace adapter supports approved Gmail send, Calendar event creation, Google Docs creation and Drive file creation, each with provider-side verification.
- WhatsApp execution runtime registers the Google adapter only when all required Google OAuth secrets exist.

The production deployment workflow applies D1 migrations before deploying. Migration
`0013_universal_execution_google.sql` creates the execution, OAuth-state and account
tables. Google OAuth still requires the four Worker secrets documented in
`google-workspace-connector.md` and a matching Google Cloud OAuth redirect URI.


## WhatsApp Workspace actions and data protection

- Calendar event creation and Google Docs creation now have guided WhatsApp collection flows.
- Both flows show the exact event/document preview and require an explicit YES before execution.
- Calendar date/time input requires an explicit ISO-8601 timestamp with timezone; end must be after start.
- The durable D1 execution store encrypts previews, operations, submissions and evidence using AES-GCM.
- A separate `EXECUTION_DATA_ENCRYPTION_KEY` is required before the execution service is enabled. It must be stored as a Cloudflare Worker secret and must not be committed to source control.
- Google Calendar verification reads the event back from the same calendar used for creation.


## Crash-safe recovery leases

Migration `0054_execution_recovery_leases.sql` adds the recovery token and expiry
columns to `mrai_executions`. Recovery claims use a single conditional D1 UPDATE,
not a read-then-write sequence. Finalisation and release both require the exact
claim token. An expired claim can be reclaimed; a worker whose lease was replaced
cannot change the execution. Recovery is unavailable on stores that do not
implement all three lease operations.
, and the typed coordinator deliberately rejects them with `INBOUND_MODALITY_ADAPTER_UNAVAILABLE` unless a deterministic `BUTTON` modality adapter is explicitly registered. The current Worker preview handoff registers an empty modality-adapter map and is text-only; it does not route button callbacks to Core. The Worker also does not currently compose a non-preview Core runtime with a configured execution service. Therefore no WhatsApp approval callback can currently invoke `executeTaskAction`, and no button ID is treated as approval by fallback. The required next integration is a dedicated, authenticated BUTTON adapter that resolves an opaque, one-time approval reference from the actor-owned task record, verifies exact task/approval/execution bindings, invokes `executeTaskAction`, and returns a bounded result. The button ID must not itself supply trusted actor, task, payload hash or execution data.

## Production gates
The shared lifecycle is not itself a live provider integration. Each provider still requires credentials, OAuth scope review, rate-limit handling, reconciliation/webhooks, durable Cloudflare storage, audit retention, sandbox tests and end-to-end WhatsApp tests. Do not advertise a provider as connected until those gates pass.


## Implemented foundation (December 2026)

- Shared execution state machine and connector registry.
- Durable Cloudflare D1 execution store with atomic state compare-and-set.
- Google Workspace OAuth linking initiated from WhatsApp using `CONNECT GOOGLE` or `CONNECT MY PERSONAL GMAIL`.
- Google account status available through `GOOGLE STATUS` or `MY CONNECTED ACCOUNTS`.
- OAuth state is single-use, expires after ten minutes, and is tied to the WhatsApp sender identity.
- Google refresh/access tokens are AES-GCM encrypted in D1.
- Google Workspace adapter supports approved Gmail send, Calendar event creation, Google Docs creation and Drive file creation, each with provider-side verification.
- WhatsApp execution runtime registers the Google adapter only when all required Google OAuth secrets exist.

The production deployment workflow applies D1 migrations before deploying. Migration
`0013_universal_execution_google.sql` creates the execution, OAuth-state and account
tables. Google OAuth still requires the four Worker secrets documented in
`google-workspace-connector.md` and a matching Google Cloud OAuth redirect URI.


## WhatsApp Workspace actions and data protection

- Calendar event creation and Google Docs creation now have guided WhatsApp collection flows.
- Both flows show the exact event/document preview and require an explicit YES before execution.
- Calendar date/time input requires an explicit ISO-8601 timestamp with timezone; end must be after start.
- The durable D1 execution store encrypts previews, operations, submissions and evidence using AES-GCM.
- A separate `EXECUTION_DATA_ENCRYPTION_KEY` is required before the execution service is enabled. It must be stored as a Cloudflare Worker secret and must not be committed to source control.
- Google Calendar verification reads the event back from the same calendar used for creation.


## Crash-safe recovery leases

Migration `0054_execution_recovery_leases.sql` adds the recovery token and expiry
columns to `mrai_executions`. Recovery claims use a single conditional D1 UPDATE,
not a read-then-write sequence. Finalisation and release both require the exact
claim token. An expired claim can be reclaimed; a worker whose lease was replaced
cannot change the execution. Recovery is unavailable on stores that do not
implement all three lease operations.


## Durable WhatsApp response outbox

Core 2.0 now has a separate response-outbox schema and D1 store contract for task-result notifications. An outbox item is immutable and uniquely keyed by actor, provider, inbound event and task; it binds the exact execution ID, authenticated recipient, response text and response hash. Delivery uses a token-fenced PENDING → SENDING → SENT lifecycle. A failed or expired SENDING lease becomes UNCERTAIN, never automatically PENDING: WhatsApp does not provide a uniform provider-side idempotency guarantee, so retrying after an ambiguous send could duplicate a user-facing confirmation. This outbox is a persistence foundation only; it is not yet connected to task completion or the authenticated Worker sender path. The migration is not applied, and no live delivery is enabled.


### Atomic task completion plus response enqueue

The Core D1 task store exposes `compareAndSwapWithResponse(...)` for the completion boundary. It batches the task's version/status-fenced transition to COMPLETED with insertion of its immutable PENDING response-outbox row in the same Core D1 transaction. The task update is additionally blocked when the same actor/provider/inbound-event/task key already has a conflicting outbox identity. The method requires an explicit authenticated recipient, provider event identity, execution ID, response text and SHA-256 response hash; it does not infer a phone number from actorId. This is a persistence primitive only: current runtime execution/recovery paths do not yet supply this authenticated delivery context or call this method, so atomic completion-and-notification is not yet integrated. Tests remain unrun.


The task-completion integration now uses this atomic store method from both the normal verified-success path and the provider-recovery verified-success path. The authenticated Core inbound envelope carries a normalized recipient phone supplied only after the Worker factory verifies the sender against the inbound claim and sender lock. The structured approval adapter passes that context into execution/recovery, and both runtime methods reject missing context before calling the provider. The completion response is deterministic (not AI-generated) and bound to the original approval callback event. Tests were added/updated for recipient validation, adapter context propagation and atomic task-manager completion; they have not been run. This remains an unverified branch implementation, not a live WhatsApp delivery feature: the production Worker route is not cut over, Core DB migration 0003 is unapplied, and the outbox sender/dispatcher is still a separate next component.


### Response outbox delivery-only dispatcher

`src/core/transport/responseOutboxDispatcher.js` claims only persisted PENDING outbox entries, checks sender ownership before claiming and sending, sends the stored deterministic response text, and token-fences SENT/UNCERTAIN updates. A provider exception, non-success result, lost ownership after send, or failed SENT persistence is treated as ambiguous; it is never automatically resent. `createWorkerCoreBridge` exposes `deliverPendingResponses(actorId, options)` only when a send function is explicitly injected. It does not execute or recover tasks. The actual authenticated webhook route does not yet inject or call this dispatcher, so delivery is not live. Dispatcher tests are added but unrun.


### Authenticated Worker approval callback integration

`src/worker.js` now has an explicit `CORE_V2_APPROVAL_HANDOFF=true` route for opaque `core:v1:approve:` button callbacks. It requires the existing sender lock, inbound claim, Core DB and execution service; it resolves the actor through the Worker bridge, executes only the Core-owned approval/task binding, then dispatches the persisted response. This route is not enabled by default and does not route free text. It currently permits GREEN-API only because the Meta transport adapter does not yet provide a confirmed outbound send receipt. Core DB migrations, including outbox migration 0003, must be applied in an isolated Core DB before enabling the flag. No flag was enabled and no live traffic was changed. The route and integrated flow remain unverified until local tests can run.


WhatsApp submission compatibility is routed through Core `ExecutionService` and the Core-owned D1 compatibility store. Existing `agent_executions` rows remain intact pending a separately verified data migration. The compatibility facade preserves payload-hash approval, actor ownership, one-time claim, direct-provider-first execution, signed partner receipt verification, exact official-channel portal handoff and user-reported-but-unverified references.
