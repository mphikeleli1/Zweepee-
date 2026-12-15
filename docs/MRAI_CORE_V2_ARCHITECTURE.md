# mrAI Core 2.0 — Architecture and Rebuild Contract

Status: foundational specification  
Target branch: `rebuild/mrai-core-v2`  
Production status: isolated; no deployment or live traffic

## 1. Purpose

Replace the current inbound orchestration and journey-control architecture without discarding mrAI's existing product capabilities, integrations, data, safety controls, or user experience.

Core 2.0 is built alongside the existing runtime. Existing feature modules remain the capability layer until individually reviewed and migrated behind the new typed interfaces. The old runtime is not deleted as part of this rebuild.

The goal is not to promise zero defects. The goal is to make whole classes of routing, interruption, approval, and state-corruption defects structurally difficult or impossible.

## 2. Non-negotiable product contract

1. Every free-form inbound message is interpreted before any capability handler can act on it. This includes messages received during an active journey, voice transcripts, and text extracted from media.
2. AI interprets intent and extracts candidate structured data. AI never executes actions, grants permissions, changes durable state, or supplies proof of external completion.
3. Deterministic code validates the interpretation, resolves ambiguity, checks ownership and policy, manages state, prepares actions, obtains approval, and invokes capability adapters.
4. No hardcoded phrase, alias list, keyword, regex, or raw-text branch may choose a natural-language intent, capability, destination, or execution subtype.
5. Deterministic parsing remains appropriate for protocol payloads and field validation after intent is established: numeric amounts, dates, identifiers, email addresses, schemas, signed buttons, and exact current-choice tokens.
6. If the interpretation is missing, invalid, contradictory, unsupported, stale, or ambiguous, no action is dispatched. Ask one concise clarification.
7. A new request never becomes an answer to an unrelated active journey. Existing journey state is checkpointed unchanged before interruption handling.
8. A journey answer must be explicitly classified against the exact pending question, journey ID, question ID, and state version. It must pass the question's deterministic answer schema before advancement.
9. Multi-intent messages produce ordered, separately identified tasks. One task's evidence, entities, approval, or state cannot authorize another task.
10. Approvals are single-use and bound to actor, action, target, payload hash, interpretation/task ID, expiry, and current state version. A generic YES is never global consent.
11. Provider writes are idempotent. Uncertain outcomes enter reconciliation; they are not blindly retried or reported as complete.
12. User-facing claims reflect verified capability status and provider receipts. Preparation is not submission; a quote draft is not a sent quote; a staged job is not an application; a payment request is not settlement.
13. One short question at a time. Never advance on an incomplete or unvalidated answer.
14. mrAI must not provide medical, legal, financial, or other professional advice. It may provide bounded administrative navigation and route users to qualified professionals or authorities.

## 3. Target request lifecycle

`RECEIVED → NORMALIZED → INTERPRETED → VALIDATED → PLANNED`

A task then follows exactly one of:

- `NEEDS_CLARIFICATION`
- `WAITING_FOR_USER_INPUT`
- `PREPARED`
- `AWAITING_APPROVAL`
- `EXECUTING`
- `COMPLETED`
- `FAILED`
- `UNCERTAIN`
- `CANCELLED`

Only deterministic state-transition functions may move a task between states. Every transition records actor, task ID, prior version, next version, reason, and timestamp.

## 4. Component boundaries

### 4.1 Inbound adapters

WhatsApp text, WhatsApp interactive payloads, voice transcripts, images/documents, scheduled events, and trusted internal events are normalized into a common inbound event.

Adapters do not select capabilities. Interactive payloads are treated as protocol events only when their signed/opaque token is bound to the sender, task, prompt, option set, version, and expiry. Otherwise they are untrusted input and go through interpretation.

### 4.2 Universal interpreter

The interpreter receives:
- the complete normalized user message;
- a compact, read-only description of the current active and parked journeys;
- the exact pending question and allowed answer schema, if one exists;
- relevant user-confirmed context, with provenance;
- the supported intent and entity schema version.

It returns a constrained structured interpretation:
- schema/version and unique interpretation ID;
- ordered list of zero or more tasks;
- canonical intent for each task;
- exact evidence spans from the current message;
- per-intent typed entity candidates;
- missing fields and ambiguity markers;
- whether the message answers the exact active question, starts a new task, contains multiple tasks, or is unclear;
- canonical proposed answer only when the active-question answer classification is explicit;
- confidence/uncertainty metadata used for fail-closed policy.

The interpreter output is untrusted data. A schema-valid JSON response is not automatically semantically valid.

### 4.3 Interpretation validator

A deterministic validator checks:
- schema and allowlisted intent;
- evidence offsets and exact text match;
- entity type and allowed fields for that intent;
- every entity is grounded in the user's message or trusted confirmed context;
- task evidence does not overlap or contradict other tasks without an explicit multi-intent representation;
- destination candidates are grounded and belong to the intent's permitted category;
- model summaries and explanations are never used as routing evidence;
- active-question answers refer to the exact current journey/question/version and contain no separate task;
- unsupported, underspecified, or conflicting interpretations fail closed.

The validator cannot prove model semantics through substring matching alone. Intent/entity combinations must also pass explicit per-intent consistency rules. Ambiguous cases are clarified, not guessed.

### 4.4 Planner and dispatcher

The planner converts validated tasks into an ordered plan. It does not infer missing facts or change the user's intent.

The dispatcher is the only component allowed to select a capability handler. It accepts only a validated task object and a registered capability descriptor. No handler is callable from raw free-form text.

Each task receives a unique ID, actor binding, evidence reference, state version, and isolated lifecycle. A task selection or follow-up must reference the exact task ID. Bare answers cannot switch task ownership.

### 4.5 Journey manager

A journey is a versioned record, not a loose collection of session flags.

Minimum record:
- journey ID, actor ID, capability, task ID, intent;
- status and monotonically increasing version;
- current question ID and typed answer schema;
- confirmed answers with provenance;
- pending action and approval reference, if any;
- created/updated/expiry timestamps;
- parent/interrupting task relationships;
- durable checkpoint and audit history.

On interruption, persist the exact current state before scheduling the new task. Resume restores the exact question and accepted answers. A new task cannot mutate the parked journey. Limits on concurrent journeys must never silently delete an older task; when capacity is reached, ask the user which task to finish or cancel.

### 4.6 Policy and approval service

The policy service evaluates actor ownership, capability status, permissions, risk, required approvals, and user/product rules. It is deterministic and independent of model confidence.

An approval record is immutable and single-use:
- approval ID and actor;
- task and action IDs;
- target reference;
- canonical payload hash;
- preview/version hash;
- exact requested scope;
- expiry and consumed timestamp.

Any change to target, amount, recipient, document, or payload invalidates approval and requires a new preview and approval. Destructive actions require explicit, fresh confirmation and stronger safeguards.

### 4.7 Execution gateway

Only the execution gateway may invoke external write adapters. It:
- accepts a typed prepared action, never raw text;
- revalidates permission and approval immediately before execution;
- claims an idempotency key atomically;
- records request and provider correlation IDs;
- handles success, failure, and uncertain outcomes distinctly;
- requires provider evidence before marking an action complete;
- sends uncertain outcomes to reconciliation, not blind retry.

Existing ExecutionEngine payload hashing, actor binding, expiry, atomic claim, and verified-completion protections should be reused after the caller boundary is narrowed.

### 4.8 Capability registry and adapters

Every capability declares:
- stable capability and action IDs;
- input/output schemas;
- required permissions and approval policy;
- data classification;
- idempotency and reconciliation behavior;
- provider adapter and health checks;
- honest availability status.

Availability states:
- `PREPARATION_ONLY`
- `CONNECTED_READ_ONLY`
- `CONNECTED_WRITE_REQUIRES_APPROVAL`
- `LIVE_VERIFIED`
- `DISABLED`

A destination, URL, adapter class, demo scenario, or configuration flag is not proof of a live integration.

## 5. Feature preservation and migration inventory

The following existing capability areas are retained and migrated behind the new dispatcher. This list is a preservation requirement, not a claim that every integration is currently live.

- Employment: candidate onboarding, candidate-declared profiles, CV generation (PDF/DOCX), CV storage, job matching, vacancy feeds, application packs, and permitted application submission. Phase 1 does not include employer engagement, employer contracts/issues, or charging jobseekers for employment services.
- Commerce and food: restaurant discovery, menus, cart, click-and-collect, delivery pricing, courier quotes/dispatch where connected, checkout, payment, refunds, settlements, and reconciliation.
- Business administration: business profiles, quote and trades-quote preparation, invoices, customer/ledger records, and messaging, subject to explicit user approval for external writes.
- Google Workspace: OAuth connection, Gmail, Drive, Docs, Calendar and related read/write workflows, with previews and action-specific approval for consequential writes.
- Transport and travel: transport discovery/quotes and any future official booking integrations; no claim of live ride/flight booking without approved provider access and verified completion.
- Payments: Paystack, PayFast, PayShap, payment intents, webhook verification, refunds, settlement and reconciliation.
- Communication: WhatsApp inbound/outbound, templates, interactive UI, voice-note transcription, voice calling where enabled.
- Personal and business agents, agent discovery/networking, MCP/A2A integrations, scheduled jobs, and automation.
- Trust and safety: anti-abuse, scam prevention, disputes, privacy, account erasure, security, idempotency, audit ledger, session locks, and data minimisation.
- South African service navigation, destination registry, Rule Books, and administrative guidance, with no professional advice and truthful provider availability.

Before migrating a capability, record its existing module(s), data stores, external dependencies, tests, live status, approval requirements, and known gaps in a feature register. No module is removed until an equivalent replacement is integrated and regression-tested.

## 6. Proposed module layout

```
src/core/
  inbound/
    normalize.js
    eventSchema.js
  interpretation/
    interpreter.js
    schema.js
    validator.js
    grounding.js
  planning/
    planner.js
    dispatcher.js
    capabilityRegistry.js
  journeys/
    journeyStore.js
    journeyManager.js
    transitions.js
    interruption.js
  policy/
    policyEngine.js
    approvals.js
  execution/
    executionGateway.js
    idempotency.js
    reconciliation.js
  observability/
    audit.js
    trace.js
  index.js
```

The layout is a boundary proposal. The initial implementation now includes the versioned D1 journey store/manager, an action-bound single-use approval ledger, a deterministic intent-to-capability registry, a pure planner that accepts only validator-branded envelopes, and an approval-enforcing gateway that wraps the existing ExecutionService. No Core 2.0 inbound route or feature adapter is connected yet. Implementations must remain small, independently testable, and dependency-injected. Do not create a second giant Worker or a second all-purpose session engine.

## 7. Persistence and compatibility

- Durable journey/task/approval/action state is authoritative in D1 (or the established durable store selected after a migration review).
- KV may cache data but must never be the only copy of resumable or approval-critical state.
- Every persisted record has an explicit schema version and migration strategy.
- Existing user records, CVs, applications, carts, orders, payment records, Google tokens, ledgers, and provider references are preserved.
- Do not rename or repurpose existing production tables/keys without a compatibility migration and rollback plan.
- New Core 2.0 records use separate, namespaced tables/keys during parallel operation.

## 8. Security and privacy

- Verify webhook authenticity and replay protection before accepting events.
- Bind every task, journey, approval, and action to the authenticated sender/account.
- Treat user text, model output, extracted documents, provider responses, and external content as untrusted data.
- Enforce least privilege for provider credentials and action adapters.
- Do not expose secrets or unnecessary personal data to the interpreter.
- Keep medical/legal/financial/professional decisions outside mrAI's advice scope.
- Maintain auditable records without storing unnecessary sensitive content.

## 9. Verification contract

The new core is not integrated into the production Worker until all mandatory gates pass.

### Interpretation and routing
- Every free-form text and voice transcript enters the same gate, including during active journeys.
- No raw-text phrase/regex handler selects a capability, destination, or execution subtype.
- A message containing a task plus incidental keywords cannot be redirected by those keywords.
- Model summaries cannot introduce destinations or facts.
- Unsupported or ambiguous intent produces one clarification and no dispatch.
- Multiple tasks are separated, ordered, and independently owned.

### Journeys
- A new request during every supported journey preserves the exact question, answers, version, and pending action.
- A message that is an answer to the exact pending question advances only after schema validation.
- Mixed answer-plus-new-request does not advance the old journey.
- Resume, cancel, skip, and task selection are bound to the correct journey and cannot affect another task.
- Persistence failure never advances a journey.
- Capacity limits never silently discard saved work.

### Approvals and execution
- YES/NO is bound to one fresh pending action only.
- Approval cannot be replayed, transferred, reused after payload changes, or consumed by another task.
- External writes require a registered adapter and policy approval.
- Timeout/uncertain provider outcomes are reconciled before retry or completion claims.
- Duplicate inbound webhooks and retries do not duplicate external actions.

### Product regressions
- All existing capability tests remain in the suite.
- Existing working feature modules are exercised through their new typed adapters.
- Feature availability claims match actual provider status.
- Existing data and account connections survive migration.
- Worker dry-run, migrations, security tests, and full suite pass on the exact integration commit.

### Independent review
Copilot and Claude review the architecture and implementation read-only at defined milestones. Every review names the exact commit, traces the production call path, reproduces claimed edge cases where possible, and reports blockers. A passing test suite alone is not approval.

## 10. Build and rollout sequence

1. Freeze the product contract and create the capability/data preservation register.
2. Implement the core contracts and pure validators first, with no external actions.
3. Build exhaustive adversarial tests for interpretation, multi-intent, ambiguity, journey interruption, state ownership, approval binding, and replay.
4. Implement durable journey/task/approval/event stores and transition invariants. The journey store uses a separate `core_v2_journeys` D1 table (migration `0047`); the task manager persists ordered multi-intent batches in `core_v2_tasks` (migration `0049`); the approval ledger uses `core_v2_approvals` (migration `0048`); and the inbound event ledger uses `core_v2_inbound_events` (migration `0050`) to bind provider, actor, event ID and message hash before interpretation. Journey/task/approval state uses actor-scoped IDs and optimistic version checks; approvals are single-use and payload-bound; task completion requires trusted evidence. The event ledger blocks duplicate answers from being reinterpreted against a later question and supports controlled recovery without rerunning the interpreter.
5. Implement the typed dispatcher and capability registry. The Core 2.0 coordinator now dispatches through registered task/journey adapters only. `src/core/runtime.js` composes the isolated stores and universal coordinator, but it is not imported by the production Worker.
6. Wrap existing capability modules one by one; do not rewrite sound feature logic without evidence. The first employment adapter reuses the existing candidate CV and vacancy engines, maps authenticated WhatsApp actors to opaque candidate identities, and keeps the existing one-question-at-a-time onboarding state inside the versioned Core 2.0 journey record. It supports CV draft preparation and read-only vacancy search; it does not submit applications or contact employers. This adapter is registered only in the isolated Core 2.0 runtime. Food, travel, Google, payments, government services, and the other preserved capabilities still require their own typed adapters and end-to-end verification.
7. Route a local/test Worker path through Core 2.0 while the old path remains available for comparison.
8. Run full regression and independent review; resolve all blockers.
9. Integrate behind an explicit feature flag, with rollback and data-compatibility checks.
10. Only after explicit owner approval, consider production rollout. No automatic merge, migration, or deployment is authorised by this specification.

## 11. Definition of done

Core 2.0 is ready only when every free-form request follows one validated interpretation path, every action is selected by the typed dispatcher, every journey is versioned and safely interruptible, every approval is action-specific and single-use, every external write is receipt-backed, all existing product capabilities remain available at their truthful status, and independent reviewers cannot reproduce the known classes of routing/state/approval defects.
