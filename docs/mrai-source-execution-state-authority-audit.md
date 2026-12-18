# mrAI source execution, state and authority audit — pass 2

Status: source inspection findings; no runtime changes, migrations, provider calls, production writes or deployment.
Branch: `core2-final-selection-contract-ci`
Scope inspected: canonical Rule Book registry, heavyweight destination registry and audit, Worker ingress, WhatsApp session engine, durable journey checkpoint, Core state continuity, approval gate, scheduled execution, food order/payment path, South African provider registry and Core runtime integration.

## 1. Confirmed findings

### A. Conversational ingress and orchestration

- `src/worker.js` uses `interpretWhatsAppWithCore` as an interpretation bridge, but imports and constructs the legacy `WhatsAppSessionEngine`; it does not instantiate `createCoreV2Runtime` as the production service dispatcher.
- `src/whatsapp/sessionEngine.js` is a very large orchestration composition root. It imports and coordinates employment, food, transport, travel, payments, Google execution, business ledger/profile, government Rule Books, disputes, agents, A2A/P2P, voice and other domains.
- The session engine owns a large set of interruptible state fields and manually restores/checkpoints them. This is evidence that service state and orchestration are coupled in one conversational session model.
- The Worker also has provider-specific inbound processing, deduplication, action tracking, recovery, voice transcription and scheduled entry points. These must be mapped as separate ingress types; provider callbacks and scheduled events must not be reinterpreted as user natural language.

**Architecture implication:** the target Worker should become a thin authenticated channel adapter. A single Core ingress boundary should accept typed user messages and separately typed provider/system events, resolve context, and dispatch validated domain commands. Domain logic must not be reimplemented by copying the legacy session engine wholesale.

### B. Rule Books and destination claims

- `src/lib/ruleBookRegistry.js` canonically registers exactly five deterministic flow modules: `NSFAS`, `QUOTE`, `TRADES`, `HOME_AFFAIRS` and `ACCOMMODATION`.
- `src/lib/destinationRegistry.js` contains a much broader destination catalogue, but explicitly labels most entries as `PREPARATION_ONLY` and providers as `NOT_CONNECTED` or equivalent.
- `docs/heavyweight-destination-audit.md` records that SASSA, SARS, CIPC, municipal services, tenders, Home Affairs, legal/CCMA, professional registers and many travel/retail/finance paths are guided preparation or declared gaps, not verified end-to-end connections.
- An executable guided Rule Book is still not proof of external submission, status retrieval or receipt tracking. NSFAS is the explicit example: guided flow exists, external portal submission/status is not proven.

**Architecture implication:** maintain separate truth states for (1) conversational guidance, (2) locally prepared work, (3) verified read integration, (4) externally submitted action with receipt, and (5) externally confirmed outcome. A destination name, URL, registry flag or flow module must never imply a higher state.

### C. State ownership and continuity

- WhatsApp session state is cached in KV under `session:<WhatsApp ID>`; selected resumable fields are checkpointed to D1 table `mrai_journey_state` through `EmploymentJourneyEngine.saveUniversalJourneyState()`.
- The checkpoint is keyed by phone number and stores a broad legacy session-shaped JSON object. KV is a short-lived cache; D1 is the durable source for the explicitly restored checkpoint fields.
- The explicit checkpoint spans multiple independent domains: employment/CV/application pack, Google drafts and selected messages, business clarification, government journeys, restaurant setup/discovery, food basket/quote/payment continuation, blocked operations and orchestration.
- The state continuity document separately identifies authoritative records for employment, restaurant orders, payments, Google OAuth, Durable Objects, queues, KV catalogues and execution ledgers. Creating Core task/journey tables does not migrate or replace any of those records.
- Core V2 task/journey records are actor-owned and encrypted, but there is no complete state bridge/import for active legacy sessions or every domain's authoritative records.

**Architecture implication:** do not create a single generic JSON blob as the new universal source of truth. Each bounded context must own its authoritative aggregate; the work/project layer references typed domain records and evidence. Migration needs source IDs, versions/fingerprints, idempotent imports, conflict policy and reversible cutover per state family.

### D. Approvals and execution

- The legacy `sentinelGate.js` approval is actor-keyed, single-pending-record, single-use and time-limited; it hashes the exact prepared payload and audits request/decision. Voice YES is rejected.
- The D1 path atomically consumes a pending approval with `DELETE ... RETURNING`, preventing two concurrent YES decisions from both winning.
- However, the legacy record is keyed by user rather than by a general organisation/resource/project scope and the approval envelope does not itself represent a versioned policy decision, acting-on-behalf-of relationship, project authority, legal-entity scope or multi-party approval rule.
- Core V2 has a separate typed approval store, but it is not yet a universal resource-authority and project-governance system. Existing Sentinel approvals and Core approvals must not be conflated during migration.
- WhatsApp outbound action tracking binds action identity to provider event and parent claim, and uncertain outcomes are not replayed blindly. This is a valuable execution safety pattern to preserve.

**Architecture implication:** use one approval contract across domains, but make every approval specific to actor, represented principal, organisation/legal entity, resource, action, payload hash, preview version, policy version, expiry and required approver set. Approval consumption and provider execution must re-check authority and freshness.

### E. Scheduled execution

- `src/lib/scheduledJobs.js` uses a D1 unique run key to claim one scheduled invocation and records success/failure summaries.
- It currently provides a single-run claim wrapper, not a complete durable project workflow engine: there is no general persisted step graph, human approval wait, dependency barrier, resumable child work, cancellation protocol or project lifecycle orchestration in this module.
- Cron and provider callbacks are system events with their own identities, signatures/claims and idempotency rules.

**Architecture implication:** scheduled jobs are triggers into durable workflows, not the workflow engine itself. Prototype Cloudflare Workflows or another durable orchestrator separately, with domain state in D1 and explicit idempotent steps.

### F. Food ordering and payments as an example of domain complexity

- Food ordering spans menus/restaurant orders, basket and pricing, courier quote/booking, Paystack initialization/webhook verification, split evidence, settlement, refunds and reconciliation.
- The payment path validates provider signatures and transaction identifiers, re-reads persisted order state, validates split shares and quarantines mismatches or exhausted courier retries for reconciliation.
- The read-only food operations module explicitly avoids inferring intent or mutating order state; payment preflight is separate from the authoritative order claim.
- A generic `commerce.food` capability or a public click-and-collect discovery adapter does not cover the full order/payment/fulfilment lifecycle.

**Architecture implication:** preserve the existing domain state machines and provider-specific safety controls behind typed domain adapters. The universal project engine can coordinate procurement/delivery work, but it must not replace merchant order/payment ledgers or collapse their lifecycle into generic tasks.

### G. South African provider stack

- `src/commerce/saApiStack.js` lists many providers and destinations, but initializes them as `DECLARED_NOT_CONNECTED` unless a real adapter is injected.
- Even an injected adapter is not marked live unless the result is explicitly verified and includes provider request ID, checked timestamp and HTTPS source evidence.
- The fallback browser-rendering path explicitly reports that no portal automation is connected and takes no action.

**Architecture implication:** retain the fail-closed provider registry and strengthen it into an auditable capability manifest: contract, credentials/scopes, permitted operations, data classification, geographic coverage, live proof, rate limits, idempotency, receipt format, reconciliation and rollback/compensation.

## 2. Gaps now confirmed for the universal operating system

1. First-class projects, programmes, portfolios and project-type profiles are absent from the Core capability registry/runtime.
2. Cross-organisation/legal-entity/unit/team resource ownership and authorisation are incomplete.
3. Shared work queues, assignment, delegation, handoffs, escalation and team-level visibility are not yet a unified Core service.
4. Existing session orchestration still owns many cross-domain journeys; no universal workflow lifecycle has replaced it.
5. Service catalogue truth and runtime adapter truth are separate, and many destinations remain guidance/preparation only.
6. Domain state is fragmented across D1 tables, KV, Durable Objects, queues, provider systems and legacy JSON checkpoints; no complete state ownership map exists at handler/record level.
7. Approval systems are split; there is no complete universal approval policy contract tied to resource authority and project governance.
8. Scheduled-run claims are not a long-running project workflow engine.
9. Typed media ingress (audio, image, document, button and location) is not fully wired through Core production ingress.
10. There is no proof yet that a single project can coordinate cross-functional workstreams while preserving specialist domain ledgers and their safety controls.

## 3. Required next audit artefact

Build a handler/state matrix for every feature family, not just every catalogue row. Each row must record:

- User-facing intent and ingress route(s).
- Exact deterministic handler/function and owning module.
- Active journey/session fields and durable record/table keys.
- Authoritative state owner and any cache/checkpoint copies.
- Reads, writes and external side effects.
- Actor/principal/tenant/resource assumptions.
- Approval path and exact payload/version binding.
- Provider adapter, credentials/scopes and live-evidence status.
- Idempotency key, lease/claim, retry and UNCERTAIN/reconciliation behaviour.
- Existing regression tests and missing failure/security tests.
- Proposed Core bounded context and migration dependency.

Prioritise complete vertical slices rather than migrating a catalogue in bulk:
1. Organisation/team/project authority and shared work.
2. Universal project lifecycle with a serious engineering programme.
3. Academic research and marketing profiles on the same engine.
4. Existing business back office, food, employment, government guidance and other services migrated without loss of capability.
5. Typed modalities and provider callbacks.
6. Production ingress cutover only after parity, continuity, CI, security review and owner approval.

## 4. Release and safety status

This audit changes documentation only. It does not enable any provider, alter credentials, import state, change a production route, deploy or merge. The existing Core V2 production cutover remains blocked. A catalogue entry, test fixture, guided Rule Book, provider declaration or successful local adapter test is not proof of a live external service.
