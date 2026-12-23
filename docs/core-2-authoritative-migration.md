# Core 2.0 authoritative architecture migration

**Status: migration required. No production cutover is authorised by this document or its tooling.**

## Non-negotiable target

Core 2.0 is the only production WhatsApp request orchestrator. Every inbound event is normalised into a typed envelope, resolved against durable user/journey context, interpreted by the universal intent gate where natural-language understanding is required, validated against registered capabilities, and handed to deterministic domain handlers. Domain handlers may own domain state and provider-specific logic; they may not independently choose which user request to execute.

There is no legacy fallback when Core fails. Ambiguous, unsupported, unauthorised, expired, or uncertain requests stop safely and return a recovery path.

## Current source-level migration map

| Current path/component | Required disposition |
|---|---|
| `src/worker.js` Green-API webhook and inbound handling | Retain only transport authentication, deduplication/lease acquisition, event normalisation, Core invocation, and response delivery. Move business decisions and service routing out. |
| `src/intentLayer.js` | Integrate as Core's single intent interpretation/validation boundary. A model result is a proposal, never execution authority. |
| `src/whatsapp/sessionEngine.js` | Retire as a request orchestrator. Extract reusable deterministic domain handlers and migrate session/journey state before removal. |
| `src/whatsapp/round2Handlers.js`, `regressionHandlers.js` | Retire phrase-driven dispatch. Preserve only tested domain operations behind registered Core capabilities. |
| `src/lib/router.js` | Retire natural-language phrase routing. Structured route resolution belongs to Core's capability registry. |
| Worker employment onboarding/job-search branches | Move behind a registered employment capability; preserve candidate records and active interview checkpoints. |
| `src/execution/ExecutionService` and legacy `agent_executions` records | Core owns callback verification, review-queue reads and operator reconciliation. The old `AgentExecutionEngine` module is retired; existing rows remain in a Core-owned compatibility store until retention and erasure requirements permit removal. |
| Commerce, transport, Google, employment, payments and other adapters | Retain as deterministic provider/domain adapters. Register each supported action with Core; unsupported actions fail closed. |
| KV, D1, Durable Objects, queues and inbound/action ledgers | Preserve existing records and idempotency guarantees. Migrate ownership without deleting or resetting live state. |

## Required migration sequence

1. **Inventory and baseline.** Enumerate every Worker entry, event type, route, direct provider call, state store, queue consumer, approval path, retry path, and deployment trigger. Record tests for each currently working user journey.
2. **Core runtime and typed ingress.** Establish one Core entry point for text, voice transcript, media, location, buttons, provider callbacks and scheduled/queue continuations. The Worker must not contain service-specific routing.
3. **Capability registry.** Register each service operation with input schema, authorization, user/journey ownership, side-effect classification, exact approval requirements, deterministic handler and provider verification contract.
4. **State migration.** Add additive, idempotent migrations and resumable importers for active sessions, candidate/CV data, food baskets/orders, transport requests, Google connection references, approvals, blocked/unknown operations and inbound dedupe state. Preserve source records until parity and reconciliation are proven.
5. **Move service paths.** Migrate one capability family at a time behind Core while keeping legacy routes unreachable from production ingress. Do not run two orchestrators in parallel.
6. **Remove legacy orchestration.** Delete old phrase dispatch, competing handlers and fallback branches only after call-site inventory, state migration and regression parity are proven. No compatibility route may execute side effects.
7. **Architectural and behavioral proof.** Add CI checks that fail on forbidden imports/calls, exercise all event types and services, and prove Core errors never enter legacy execution.
8. **Production cutover.** Deploy only after explicit approval. Expose immutable build SHA, Core version and routing mode from an authenticated/appropriate diagnostic endpoint. Verify Cloudflare's active deployment and send real WhatsApp test messages across all service families.
9. **Retirement and rollback.** Keep a documented, time-bounded data-read compatibility period only where required. Roll back to a known-good Core release; never re-enable legacy orchestration as an automatic fallback.

## Migration risks and controls

- **Lost active journeys:** dual-read reconciliation, checkpoint counts and sampled restore tests before retiring old stores.
- **Duplicate external actions:** preserve inbound dedupe, action ledgers, idempotency keys, provider lookup and UNKNOWN/UNCERTAIN states.
- **Approval reuse:** bind approval to user, operation, exact payload hash/version, expiry and destination.
- **Service regression:** maintain scenario tests for every supported service and explicit unsupported behavior for unconnected providers.
- **Core outage:** fail closed; persist safe resumable context. Do not hand control to a legacy router.
- **False production confidence:** repository tests and dry-runs are not proof of active Cloudflare deployment.

## Current known blockers from source inspection

- Worker still contains service-specific employment and restaurant request branches.
- Session engine remains a large independent message orchestrator and calls legacy Rule Book handlers.
- Phrase checks remain in session, Round-2, regression and legacy router modules.
- More than one execution/journey engine remains.
- Media and selected control interactions have special pre-Core handling.
- Current health response does not identify the active commit/Core version; live deployment identity has not been verified.

## Audit tooling

Run `node scripts/audit-core2-architecture.mjs` for a machine-readable source inventory. Run with `--enforce` to fail while known legacy boundaries remain. This is a static source guard, not proof of production activation or a substitute for runtime integration tests.

## Completion criteria

This migration is complete only when all nine requirements in the user-approved Core 2.0 mandate are met, CI proves there is no reachable legacy WhatsApp orchestration, migration reconciliation is clean, full service regression tests pass, and the live Cloudflare deployment reports the approved commit and Core version. Until then status remains **NOT READY**.


## Legacy submission execution boundary

The retired `AgentExecutionEngine` is not restored. WhatsApp now calls the Core `ExecutionService` compatibility methods, with `D1ExecutionStore` owning the existing `agent_executions` rows. This is an interim Core-owned compatibility boundary, not a claim that the legacy table has been migrated or removed. Payload-hash approval, actor ownership, single-use claim, direct-provider-first routing, signed provider receipt verification and exact official portal handoff are preserved. Runtime verification remains outstanding.
