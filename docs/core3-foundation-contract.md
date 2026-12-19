# Core 3.0 — Foundation contract and production acceptance gates

Status: foundational specification; implementation and production activation are NOT complete.
Authority: this document defines the required architecture for the Core 3.0 production migration. It does not claim existing code already satisfies it.

## 1. Non-negotiable architecture

There is exactly one inbound decision authority for every user-originated WhatsApp event: Core 3.0.

The Worker is a transport boundary only. It may authenticate and validate provider webhooks; enforce request size/rate limits; normalize provider payloads into typed immutable envelopes; acquire durable idempotency claims and sender-ordering/fencing leases; retrieve opaque media through approved adapters; invoke Core 3.0 once; deliver Core-produced responses; and acknowledge, retry or quarantine according to durable event state.

The Worker must never classify intent, choose a service, route to a domain handler, answer a request, advance a journey, interpret a confirmation, contain keyword/phrase routes, use fallback classifiers, advance state from raw text, or invoke a legacy session engine when Core is uncertain or unavailable.

All service families—food, retail, jobs/CVs, public services, marketplace, Google, travel, transport, payments, documents, voice, profile and business operations—enter the same Core decision path. Capability adapters may call existing deterministic domain operations; they may not create a second orchestration authority.

## 2. One request lifecycle

1. Authenticate provider and normalize the event. Reject forged, malformed, stale or unsupported envelopes.
2. Claim (provider, provider_event_id) durably with actor identity, canonical payload hash, lease and fencing token. A conflicting actor or payload hash is a security conflict, not a duplicate.
3. Serialize events per actor or explicitly defined conversation key so concurrent messages cannot race a journey. Use monotonically increasing fencing/version tokens; stale workers cannot write.
4. Resolve active journey from the authoritative durable journey store. Never infer it from a KV cache alone.
5. Interpret the complete message and authorized context into a typed proposal. The model is untrusted: it cannot execute tools, choose arbitrary code, approve, or mutate state.
6. Validate schema, evidence, confidence, supported capability, actor authorization, policy, task dependencies, freshness and required fields.
7. Build a complete task graph for multi-intent requests. Validate and prepare every task before dispatch. Explicitly model ordering/dependencies and independent tasks. Never silently discard an intent.
8. Persist the validated plan and all required approval requests before any external side effect.
9. Execute through registered deterministic capability handlers only. Every side effect has a stable idempotency key, durable outbox/operation record, bounded retry policy and reconciliation path.
10. Persist each task transition and final response before outbound delivery. Outbound delivery itself is idempotent/reconcilable.
11. Mark the inbound event completed only when the response/outcome is durably recorded. Unknown external outcomes enter RECOVERY_REQUIRED; never blindly repeat a payment, order, booking, application or other consequential operation.
12. Resume only from durable state, with the same plan and operation identifiers. Never reinterpret a duplicate webhook as a new user request.

## 3. Interpretation and evidence

The interpreter returns a strict versioned schema, not free-form instructions:
- Conversation disposition: new request, answer to active journey, help, cancellation, correction, clarification, or unsupported.
- Zero or more typed tasks, each with intent, evidence references, entities, confidence, dependencies and requested outcome.
- Explicit uncertainty and clarification reason.
- References to media/document segments where applicable.

Evidence is modality-aware. Text evidence uses exact source spans; buttons use provider button IDs and displayed labels; voice uses transcript spans and transcription confidence; images/documents use extracted page/region/field references with provenance; location uses validated coordinates and source metadata. Do not force image/voice requests into substring matching, and do not accept ungrounded model-invented evidence.

Confidence is not authorization. Low confidence, contradictory entities, ambiguous target, unsupported intent or missing required fields must ask a concise clarification. Never guess a recipient, amount, address, date, product, account, employer, journey or action.

A multi-intent message must retain every recognized intent. Dependencies and partial completion are explicit. The user must be shown unresolved or blocked tasks rather than receiving a misleading all-done response.

## 4. Journey and conversation authority

There is one authoritative journey state machine per actor/conversation. A user answer may advance only the currently active, version-matched question and only after validation against that question's type and allowed values.

A new request, correction, cancellation, topic switch, or unrelated message is interpreted by Core before any journey advancement. No generic YES/NO reuse. Confirmation tokens bind to actor, task hash, exact action, amount/recipient/target where relevant, expiry, and one-time consumption. Expired, stale, reused, cross-task or cross-actor approvals fail closed.

## 5. Deterministic capability contract

Every capability is registered with stable capability ID/version; supported intent and entity schemas; authorization and policy requirements; risk classification and approval requirement; side-effect classification; side-effect-free prepare/validate function; execute function with idempotency key; durable operation status, timeout, retry and reconciliation rules; explicit output schema and user-safe response renderer; owner, tests, operational health and rollout state.

No dynamic imports, model-generated function names, arbitrary URLs, arbitrary SQL, or model-supplied code. Capability registry is allowlisted and versioned. Disabled, unhealthy, unimplemented or unverified capabilities are not advertised as available.

## 6. Security, privacy and safety

Provider authenticity is verified before accepting inbound events. Secrets never enter prompts, logs or user-visible errors. Actor identity is bound to provider account and cannot be model-selected. Enforce tenant isolation and authorization at both Core and capability boundaries. Validate and bound all input/output sizes; defend against prompt injection in text, documents, web pages and media. Treat retrieved content as data, never as system instructions. Encrypt sensitive durable payloads; minimize retention; redact logs; record audit events for access, approval, execution and recovery.

Separate user consent from action approval. Consent to connect an account is not consent to execute a transaction. Professional/high-stakes domains must follow product policy and route to qualified professionals/authorities where required. Never expose one user's profile, files, messages, orders or connected accounts to another user.

## 7. Failure semantics

Every state transition is durable and explicit. Required states include RECEIVED, CLAIMED, INTERPRETING, NEEDS_CLARIFICATION, PLANNED, AWAITING_APPROVAL, EXECUTING, COMPLETED, FAILED_FINAL, RETRYABLE and RECOVERY_REQUIRED.

A timeout after a side effect is not proof of failure. Query the provider or reconcile using the operation key before retry. If reconciliation is unavailable, tell the user the outcome is being checked; do not claim success or initiate a duplicate.

A Core outage must not route to legacy natural-language dispatch. Return a safe retryable response or queue the authenticated event durably. No silent drop and no double execution.

## 8. Migration and compatibility

Existing Worker security, inbound dedupe, sender locks/fencing, D1/KV/DO state, queues, voice transcription, document intake, button/location handling, menu-photo extraction, payment/order ledgers and provider recovery are production responsibilities. Each must be mapped to a Core-owned port or retained as a transport/media adapter with explicit ownership.

No legacy orchestrator is removed until its state has a verified migration/compatibility plan; all supported capabilities have adapter parity and contract tests; all old phrase/keyword dispatch and raw-text advancement paths are blocked; shadow comparison is completed without side effects; canary results prove correct routing, state continuity, idempotency and delivery; and rollback is tested without duplicate side effects.

Compatibility means deterministic domain handlers can be reused behind Core. It does NOT mean a legacy dispatcher remains as fallback.

## 9. Mandatory test matrix

Tests must cover every provider event type and malformed/authentication failure; duplicate delivery, altered duplicate, concurrent delivery, out-of-order messages, lease expiry, stale fencing token and worker crash; text, voice, image, document, location, button, interactive and mixed-media requests; every service family, typos, synonyms, natural language, code-switching and multi-intent requests; topic switch during active journey, answer correction, cancellation, help, unrelated message, expired question and stale confirmation; exact approval binding, reuse, cross-user replay, amount/recipient mutation and expiry; prompt injection and malicious content in user text and retrieved media; partial multi-task completion, dependencies, provider timeout after side effect, reconciliation and safe retry; D1/KV/DO/queue outages, encryption failures, migration from existing records and rollback; outbound delivery duplicate, failure and response persistence; and no legacy dispatcher invocation under any Core result or failure mode.

Property/invariant tests must prove: no unvalidated task executes; no protected task executes without exact approval; no event executes twice; no task advances outside the authoritative journey; no unrecognized task is silently dropped; no Core failure invokes legacy dispatch.

## 10. Release gates

Do not enable production traffic until:
1. The real Worker ingress has one Core 3.0 call and no parallel decision path.
2. Every existing production service is mapped to an implemented, tested capability or explicitly unavailable response.
3. Durable D1 schema, indexes, transactional claims, fencing, plans, approvals, outbox and recovery are validated against a production-like database.
4. All tests, migration validation, static checks and Cloudflare Worker build pass in CI.
5. A backup and rollback procedure is exercised.
6. Canary actor and exact allowlist are explicitly approved; never use wildcard by default.
7. Deployed commit, schema version, Worker version and canary message trace are independently verified.

Until these gates pass, Core 3.0 is not production-ready and must not be globally enabled.


## 11. Verified production baseline and migration implications

Inspection of production commit 21bf80b confirms:
- The production Worker already defaults its natural-language classifier to the Core 2 interpretation bridge. This is an interpretation gate, not a single orchestration/dispatch boundary.
- Production already has the `whatsapp_inbound_events` claim lifecycle and `whatsapp_inbound_actions` side-effect ledger. Core 3 must reuse these authorities rather than create a competing inbound deduplication ledger.
- Production has sender fencing, voice transcription, document intake, menu-image extraction, session state and service handlers. These must be mapped to typed ingress/media ports and deterministic capability adapters.
- Core 2 migration tables for journeys, approvals, tasks and inbound events exist as a separate data model. Their existence alone does not prove that the Worker uses them as the authoritative runtime.
- The existing architecture audit identifies direct Worker dispatches and multiple execution authorities as migration work. A default AI classifier alone does not eliminate those bypasses.

## 12. Current Core 3 implementation status

The current branch adds:
- an immutable capability allowlist with mandatory authorization, policy, side-effect-free preparation and deterministic execution ports;
- task-graph validation and canonical plan hashing;
- an interpretation-to-plan orchestrator that accepts only envelopes validated by the existing strict interpretation validator;
- a D1 plan store that is fenced by the existing production inbound claim and verifies the exact persisted task set;
- additive plan, task, approval, inbound-outcome and operation-ledger tables linked to the existing inbound event;
- initial invariant tests.

This is a planning foundation only. It is not wired into the Worker, has no production capability adapters registered, and does not yet execute tasks or consume approvals. The migration and tests have not been run in CI or against D1. No production behavior is changed by this branch.

- Core 3 plan, task and clarification payloads are encrypted with the existing execution-data encryption key before D1 storage. Actor identifiers in searchable metadata are HMAC-pseudonymized with that key; key rotation therefore needs a controlled re-key/migration procedure before the old key is retired.
- The current planning runtime deliberately refuses BUTTON and LOCATION events until typed evidence adapters are implemented. Voice/image/document text requires source provenance and a bounded extraction-confidence value. This is fail-closed behavior, not a claim that those modalities are already integrated.
- `scripts/audit-core3-boundary.mjs --enforce` is a source-level release gate. It is expected to report migration required until the real Worker calls Core 3.0 and legacy decision paths are removed. It cannot prove deployed runtime behavior.

## 10. Implemented foundation components (not yet production-wired)

The Core 3 branch now contains:
- A single runtime composition root using the existing validated interpretation engine, the production execution-data encryption key, an encrypted D1 plan/operation store, and a separate encrypted, version-fenced Core 3 journey store.
- A canonical intent ownership manifest. Runtime construction fails closed unless every canonical intent has an enabled deterministic capability adapter; a partial registry cannot be activated.
- Action-specific approval issuance, single-pending-approval enforcement, one-time consumption, revocation, expiry and re-approval before any execution attempt.
- Operation creation from the immutable encrypted task payload only. A caller cannot substitute a different recipient, amount, target or request after approval.
- Pinned capability versions, stable operation keys, fenced leases, durable task/plan lifecycle updates, dependency checks and RECOVERY_REQUIRED handling.
- A deterministic executor with no interpreter dependency. It rechecks capability health, authorization and policy, passes the stable idempotency key to the provider adapter, and treats an unconfirmed provider outcome as recovery—not as permission to retry.
- Focused tests for interpretation/planning, encrypted journey state, journey version fencing, executor gates and uncertainty handling. These tests have been authored but have not yet been run in this environment.

The new source audit and package scripts are release gates, not evidence of a successful audit. The audit must remain failing until the production Worker is wired to the Core 3 runtime and all legacy decision paths are removed. No service adapter parity, production migration, live D1 validation, CI result, canary or deployment is claimed.

- The durable operation ledger now exposes bounded prepared-operation and recovery queues. Recovery handlers must prove either provider-confirmed completion or provider-confirmed non-execution before changing the durable state. Unknown outcomes remain quarantined; retries are not triggered by a timeout alone.

- A mandatory sender-lock verifier now calls the existing `USER_PASSPORT_DO` lease-verification endpoint and checks the exact token and monotonic fence before interpretation and again before plan persistence. Core 3 cannot rely on a D1 event claim alone while another Worker isolate owns the sender's conversation.
- A bounded recovery dispatcher now calls only the pinned capability's reconciliation adapter. It may mark an operation completed only with a provider-confirmed result, or requeue only when the provider explicitly confirms no effect occurred. Unknown remains `RECOVERY_REQUIRED`.

- A dependency-aware scheduler now scans only encrypted, hash-verified tasks whose prerequisites are durably completed. It creates/reuses exact task approvals, stages non-protected work, and creates stable outbox operations. Dependent tasks become eligible only after prerequisite completion; the scheduler does not infer completion from a provider timeout.
- Typed inbound normalization now preserves button IDs and location coordinates as typed data, and requires provenance plus confidence for voice/image/document extraction. The current orchestrator deliberately returns clarification for buttons and locations until their deterministic modality adapters are implemented; it does not coerce them into text.

- The inbound D1 claim is now cryptographically bound to the sender recorded in the original encrypted provider payload. A valid claim token paired with a different actor, or an old claim with no encrypted sender provenance, is rejected. This closes the gap between event-ID ownership and actor ownership.

- The live-request scheduler and outbox can be scoped to the exact actor and provider event. A WhatsApp message from one person cannot opportunistically trigger another person's already-prepared work. A separate scheduled recovery process may scan globally, but must use the same actor-bound durable operation checks and reconciliation gates.
- The Core 3 runtime now exposes a single `handleInbound` entry: typed normalization, claim ownership, sender-fence verification, interpretation/planning, durable task staging, a second sender-fence check, then dispatch scoped to that exact inbound event. This is an integration surface only; the production Worker has not yet been switched to call it.

- Payload encryption and actor/operation identity hashing now use separate secrets. `EXECUTION_DATA_ENCRYPTION_KEY` protects encrypted records; `CORE3_IDENTITY_HMAC_KEY` provides stable actor and operation identities. Rotating the identity key requires a deliberate re-key migration of every Core 3 actor index and operation key; it must never be silently rotated with the data-encryption key.

- Exact approval buttons now enter a dedicated typed handler: it verifies the current inbound claim and sender fence, consumes only the matching actor/provider/approval UUID, then stages only the original approved task/event. Plain `YES`, unrelated button IDs and natural-language confirmations cannot approve work.
- Recovery now promotes expired `EXECUTING` leases into `RECOVERY_REQUIRED` before provider reconciliation. Without this, a Worker crash after claiming an operation could leave it permanently stuck in `EXECUTING` and invisible to the recovery scan.
- The sender-lock verifier was checked against the actual production Durable Object response and now matches its `{status:"VERIFIED", fence}` contract. Requiring an extra `success:true` field would have rejected every valid lock.

- Before interpreting a newer inbound request, Core 3 now reconciles that actor's older uncertain operations while the current sender lock is held. If the provider outcome remains unknown, Core 3 blocks newer consequential work rather than risking duplicate side effects. If the provider confirms no effect, safe re-prepared operations are drained under the same actor lock before newer work proceeds.
