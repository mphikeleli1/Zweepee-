# mrAI Clean Core — Architecture Specification

**Status:** Proposed foundation; implementation not yet authorised by this document alone  
**Baseline:** `core2/worklife-universal-20261223` at `39e23cc644f5c0a19cc4526d8785eabeefb371cb`  
**Design branch:** `mrai-clean-core-foundation-20261223`  
**Decision:** Build a clean runtime boundary and selectively port verified domain logic. Do not extend the existing Worker/session architecture.

## 1. Architectural decision

The existing repository contains valuable task, policy, encryption, event, Vault and provider-domain code. It also contains competing orchestration paths. The replacement must not inherit those competing authorities.

The new runtime is a separately composed application, not a renamed facade over `WhatsAppSessionEngine`, legacy routers, or the existing Worker dispatch tree.

The old application remains frozen as a reference and data source until a separately approved migration and cutover. No production binding, deployment, database or user record is changed by this specification.

## 2. Non-negotiable invariants

1. Exactly one authoritative Core owns each user's task and journey state.
2. Every free-form text or transcript enters one interpretation gateway.
3. AI interprets and clarifies; deterministic Core policy validates and controls all consequential actions.
4. Authenticated structured provider events may enter typed deterministic handlers, but still operate on Core-owned tasks and policy.
5. Provider adapters never own user identity, task lifecycle, consent, approval, orchestration or recovery.
6. No execution without actor ownership, current task version, policy validation and exact required consent/approval.
7. All external side effects are idempotent or reconciled before retry.
8. No success is reported without provider-confirmed evidence appropriate to the action.
9. All user-owned data is actor-scoped; cross-actor access fails closed.
10. Voice, text, documents, images and buttons are interfaces to the same Core, never separate assistants.
11. Service-specific differences are configuration, schemas, policies and thin adapters over shared capabilities.
12. Unknown, ambiguous or unsupported requests result in safe clarification or an honest unavailable response, never a guessed action.

## 3. Runtime architecture

```text
WhatsApp / future channels
        |
Authenticated transport edge
(provider signature, sender binding, event dedupe, media reference)
        |
Universal Core ingress
        |-------------------------------|
Free-form text/transcript          Typed protocol event
        |                               |
AI interpretation gateway          Typed event validator
        |                               |
Validated interpretation / event envelope
        |
Core task & journey coordinator
        |
Policy + capability planner
        |
Task store / consent / approval / audit / inbox-outbox
        |
Deterministic execution orchestrator
        |
Shared capabilities
(discovery, availability, preparation, booking, submission,
 payment coordination, tracking, notification, document handling)
        |
Thin authorised provider adapters
        |
Provider result -> reconciliation -> verified evidence -> user response
```

There is one composition root. No second router or journey engine may be introduced beneath or beside it.

## 4. Minimal repository structure

Start with a small, explicit module tree. Add a module only when a tested responsibility requires it.

```text
mrai/
  package.json
  wrangler.jsonc
  README.md
  docs/
    architecture/
      MRAI_CLEAN_CORE_SPEC.md
      ADR-0001-single-core-authority.md
      DATA_MIGRATION_AND_CUTOVER.md
  src/
    index.js                    # Cloudflare entry point only
    transport/
      whatsapp/
        webhook.js              # authenticate + normalize provider envelope
        senderBinding.js
        mediaReferences.js      # opaque references; no raw bytes in Core
      outbound/
        responseOutbox.js
    core/
      ingress.js                # only public Core entry
      interpretation/
        gateway.js
        schemas.js
      identity/
        actorResolver.js
      tasks/
        lifecycle.js
        repository.js
        transitions.js
      journeys/
        coordinator.js
      policy/
        policyEngine.js
        consent.js
        approvals.js
      planning/
        capabilityRegistry.js
        planner.js
      execution/
        orchestrator.js
        idempotency.js
        reconciliation.js
      events/
        inbox.js
        outbox.js
        audit.js
      memory/
        profile.js
        memoryPolicy.js
      documents/
        vault.js
        documentWorkflow.js
      capabilities/
        discovery/
        preparation/
        booking/
        submission/
        payments/
        tracking/
        notifications/
      providers/
        contracts.js
        registry.js
    config/
      services/                  # declarative service/policy configuration
  migrations/
  tests/
    architecture/
    core/
    transport/
    security/
    integration/
```

This is a proposed boundary map, not a mandate to create empty folders or dozens of abstractions. Implement only the first vertical slice and its required modules.

## 5. Ownership boundaries

### Transport edge
Owns provider authentication, signature validation, sender-to-actor resolution request, provider event identifiers, replay/deduplication at the transport boundary, rate limiting and conversion into a canonical envelope. It does not decide user intent or own journeys.

### Universal ingress
The only public entry to Core. It accepts either:
- `FREEFORM_MESSAGE` containing text or a trusted transcript; or
- a verified `TYPED_EVENT` with provider, event ID, actor, event type and opaque media/reference fields.

It creates or claims a durable inbound event before processing. Every path must be actor-bound and idempotent.

### Interpretation gateway
Runs only for free-form content. It returns a schema-validated interpretation: intent candidates, entities with evidence, missing information, confidence/ambiguity and requested operation. It cannot call providers, mutate task state, issue approvals or execute actions. Unsupported or malformed output becomes a safe clarification.

### Core coordinator
Owns task creation, journey selection, task switching, follow-up association, interruption, cancellation, task versioning and user-facing next-step selection. There is one coordinator for all capabilities.

### Policy and approval
Policy is deterministic. Consent and approval are separate records. Approval is bound to actor, task, action, target, canonical payload hash, preview hash, task version and expiry. Generic affirmative language is never a credential. Only an authenticated exact interaction or another explicitly approved proof can satisfy the required approval contract.

### Execution orchestrator
The only component allowed to invoke consequential provider adapter operations. It checks ownership, task state/version, capability readiness, policy, consent, approval, idempotency and execution lease. It records an execution intent before calling a provider and reconciles uncertain outcomes before retry.

### Provider adapters
Implement narrow provider contracts. They accept a validated operation and return typed outcomes with provider references/evidence. They do not talk directly to the user or alter Core state.

### Persistence
Use one authoritative Core database for task, journey, policy, event, audit and execution state unless a documented scaling/security requirement justifies a separate store. External object storage may hold encrypted document bytes; database metadata remains actor-scoped and encrypted where required. Do not create a second database merely to make architecture diagrams look separated.

## 6. Canonical task lifecycle

Initial lifecycle:

- `RECEIVED`
- `INTERPRETING`
- `NEEDS_CLARIFICATION`
- `READY`
- `PREPARED`
- `AWAITING_APPROVAL`
- `EXECUTING`
- `COMPLETED`
- `FAILED`
- `UNCERTAIN`
- `CANCELLED`

All transitions are explicit, versioned and validated. `COMPLETED` requires verified completion evidence. `UNCERTAIN` cannot be retried as a new operation until reconciliation establishes whether the provider performed the original action.

A user correction updates the same task only when the coordinator can establish an unambiguous association; otherwise it asks which task the user means. Journey switching is explicit and does not silently discard in-flight side effects.

## 7. Data model — initial logical entities

- `actors`: internal immutable actor identity and status.
- `channel_identities`: verified provider identity links; unique provider identity mapping.
- `inbound_events`: provider/event idempotency, actor binding, processing state and recovery lease.
- `interpretations`: validated interpretation, source event, model/version, evidence and confidence metadata; no secrets.
- `tasks`: actor, capability, intent, lifecycle state, version, timestamps and encrypted task payload.
- `journeys`: actor, current task references, state/version and interruption metadata.
- `consents`: exact actor/task/action/target/payload/purpose binding, status and expiry.
- `approvals`: exact actor/task/action/target/payload/preview/version binding, status and expiry.
- `executions`: unique idempotency key, action/payload hashes, provider reference, state and reconciliation status.
- `audit_events`: append-only security and lifecycle evidence.
- `outbox`: durable outbound responses and provider commands with delivery state.
- `memory_records`: actor-owned profile/memory with purpose, provenance, sensitivity, retention and deletion state.
- `vault_items`: encrypted object reference, content hash, actor, purpose, custody and consent/approval linkage.

Schema design must enforce uniqueness and actor scoping at the database boundary where possible. Store only opaque references and hashes in ordinary task metadata. Never store raw provider media URLs, passwords, access tokens or unencrypted document contents in task records or logs.

## 8. Event and reliability contracts

Every inbound event has a stable provider-scoped idempotency key. Every external action has a stable Core execution ID and provider idempotency key where supported.

Use a durable inbox/outbox pattern:
1. Authenticate and bind the actor.
2. Claim inbound event with a lease.
3. Persist interpretation/task transition and outbound intent atomically where supported.
4. Dispatch through the outbox.
5. Record provider acknowledgement.
6. On timeout, mark uncertain and reconcile using provider status/reference before retry.
7. Make replay safe and observable.

Never hold a database transaction open during a network request. Use compare-and-swap/version checks and explicit leases to prevent concurrent owners.

## 9. AI boundary

The model receives only the minimum actor-authorised context required to interpret the current message. It returns structured data validated against a strict schema. Treat model output as untrusted input.

The model cannot:
- execute tools or provider actions directly;
- issue or consume consent/approval;
- change task state directly;
- declare provider success;
- invent source evidence;
- bypass policy or capability readiness.

Low confidence, conflicting interpretations, unsupported intent or invalid schema must ask a clear question and have zero external side effects.

## 10. Shared capability contracts

Capabilities are reusable operations, not departments. Initial shared contracts should cover:

- discovery/search;
- availability/quote;
- preparation/document collection;
- review and exact approval;
- booking/order/submission;
- payment coordination through licensed payment providers;
- status tracking and reconciliation;
- notifications/reminders;
- encrypted document custody.

Each capability declares input/output schemas, required evidence, policy requirements, side-effect class, provider readiness and reconciliation support. A service configuration composes these contracts with authority/provider-specific rules.

Direct authorised integrations are preferred. Portal workflows are allowed only when permitted by the authority/provider and must not bypass security controls or user-operated authentication.

## 11. Security requirements

- Verify provider webhook signatures and replay windows.
- Resolve actor from authenticated channel identity, never from model-supplied identity.
- Apply per-actor ownership checks on every read/write and provider action.
- Encrypt sensitive records and Vault objects at rest; support key rotation.
- Keep secrets in platform secret bindings, never repository files.
- Keep logs free of message bodies, credentials, raw media URLs and document contents unless explicitly redacted and justified.
- Use least-privilege bindings and separate development/preview/production resources.
- Require exact, short-lived, single-use approvals for consequential actions.
- Revoke/expire consent and approvals deterministically.
- Test cross-actor, replay, race, stale-version, expired-approval and uncertain-outcome cases.
- Provide user-visible access, correction and deletion workflows for personal data, subject to legal retention requirements.

## 12. Cloudflare deployment boundary

The new application must have its own development/preview bindings and secrets. Never point a development branch at production D1, KV, R2, queues or WhatsApp credentials.

The current repository's `wrangler.json` declares a `DB` binding but not the `CORE_DB` binding required by the existing Core runtime. That mismatch is an audit finding requiring operator verification; do not copy the existing binding file into the new runtime.

Create an explicit environment matrix for local, preview and production. Deployment is blocked unless required bindings, distinct database IDs, encryption keys, webhook secrets and provider readiness checks are verified. Production setup and cutover require separate founder approval.

## 13. First vertical slice — acceptance contract

Implement only one narrow slice: a WhatsApp text message such as “Help me find a job as a drone specialist pilot.”

Expected flow:
1. Verify webhook and sender identity.
2. Claim inbound event.
3. Resolve actor.
4. Send free-form text through the single interpretation gateway.
5. Validate structured intent/entities/evidence.
6. Create one Core-owned task and persist it.
7. Ask for genuinely missing search constraints (for example location) without inventing vacancies.
8. Persist the clarification state.
9. Interpret the user's reply through the same gateway.
10. Update the same task via versioned Core transition.
11. Return honest results only from a configured, verified provider capability; if none is configured, say so clearly.
12. Replay the webhook and prove no duplicate task or provider action.

Architecture acceptance tests must additionally prove:
- exactly one call to the interpretation gateway for each free-form inbound event;
- zero calls to legacy session/router modules;
- zero provider side effects during interpretation/clarification;
- all writes are actor-scoped and versioned;
- no generic YES approval;
- replay does not duplicate tasks or actions;
- provider timeout becomes `UNCERTAIN` and reconciliation precedes retry;
- no success response without verified evidence.

Do not start voice, tenders, government submission or commerce execution until this slice passes.

## 14. Migration and cutover strategy

1. Inventory old records and map source tables/keys to the new logical entities.
2. Classify records as authoritative, historical, derived, duplicate, expired or corrupt.
3. Build read-only export and validation tooling first.
4. Define deterministic actor/task identity mapping and provenance for every migrated record.
5. Dry-run into isolated development/preview storage.
6. Compare row counts, ownership, hashes, references and critical histories.
7. Test rollback and dual-read validation without dual-write authority.
8. Obtain explicit approval for any production migration or traffic cutover.
9. Switch traffic only after acceptance gates; retain a rollback window.
10. Retire legacy execution only after the new system is proven and data reconciliation is signed off.

Never dual-write two independent task engines. During migration there may be a controlled read-only compatibility layer, but only one system can own new task transitions and external execution.

## 15. Build and test discipline

- Unit tests for pure domain rules and schemas.
- Contract tests for each provider adapter.
- Integration tests against isolated D1/KV/R2 test resources.
- Architecture tests that forbid imports/references to legacy orchestration.
- Security tests for actor isolation, replay, approval binding and secret leakage.
- Fault-injection tests for timeout, duplicate webhook, process crash and provider uncertainty.
- End-to-end WhatsApp tests with provider sandbox or deterministic transport simulator.
- Migration tests for forward, validation and rollback.
- CI must run the full required suite; no completion claim without actual green output.

The first slice is accepted only when tests prove the complete path and the legacy-execution prohibition. File presence or mocked unit tests alone are insufficient.

## 16. Explicit non-goals for the first slice

Do not build:
- a generic autonomous agent framework;
- a microservice fleet;
- separate service/department engines;
- speculative multi-agent orchestration;
- a new proprietary memory database;
- payment custody or wallet functionality;
- voice assistant logic separate from Core;
- broad provider catalogues without verified integrations;
- a feature-complete clone of the old application.

Build the smallest coherent Core that proves one complete user task.

## 17. Approval gates

**Gate A — Design:** founder reviews and approves the target architecture and first slice.  
**Gate B — Development:** implementation runs only on isolated development resources.  
**Gate C — Preview:** complete tests and end-to-end proof on isolated preview resources.  
**Gate D — Migration:** separately reviewed dry-run and reconciliation report.  
**Gate E — Production:** explicit founder approval for production bindings, migrations, traffic switch and deployment.

No gate is implied by completion of the previous one.
