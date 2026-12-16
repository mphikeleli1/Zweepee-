# Core 2.0 authoritative integration ledger

Status: integration branch scaffolded; implementation NOT COMPLETE.
Branch: integration/core2-preserve-features-20261216
Preservation baseline: PR #252 head 8f68caf5a80456a21bbf62b5552a730138eeb974
Core 2.0 source baseline: PR #233 head 88ab6915482254f4c1c2f036d4f436f09679eefc

## Non-negotiable integration rules
- Keep every existing feature, provider adapter, data store, queue, secret binding, and regression test.
- Do not route production traffic to Core until all service capabilities have deterministic adapters and parity tests.
- AI may interpret and extract only; deterministic policy and handlers validate and execute.
- No phrase/regex/keyword route may bypass the universal interpreter.
- No generic YES approval. Approvals bind actor, task, action, target, payload hash, expiry and state version.
- Unknown provider outcomes reconcile; never blind-retry or claim completion without evidence.
- Never delete or repurpose an applied migration. New migration numbers must be allocated after inspecting the complete integration migration history.
- No production D1 migration, merge, secret change, or deployment without explicit owner approval.

## Verified source-lineage facts
- PR #233 is based on main and contains Core 2.0 modules, but its own release notes confirm Worker inbound is still legacy.
- PR #252 is based on PR #251, which is based on #250 and #247. It contains preservation/audit groundwork and the checkout/recovery feature chain, but its Worker still imports legacy router/session orchestration.
- PR #233 and PR #252 therefore cannot be treated as one integrated release.
- PR #233 has duplicate migration identifiers 0048 and 0049; its 0052/0053 employment migrations overlap the later feature chain's numbering. These must be reconciled before integration.
- Core 2.0 registry entries are not proof of implemented capabilities. Existing registry maps multiple service intents, while the typed runtime currently registers employment task/journey adapters only.

## Capability migration acceptance ledger

| Domain | Existing feature family to preserve | Required Core adapter | Current status |
|---|---|---|---|
| WhatsApp ingress | Green-API/Meta webhook, dedupe, voice, media, buttons, location | Typed inbound transport adapter + universal coordinator | NOT STARTED |
| Food ordering | Restaurant discovery, menus, baskets, pricing, checkout, refunds, settlement | Commerce/food capability adapter | NOT STARTED |
| Delivery/couriers | Courier discovery, quotes, dispatch, tracking | Fulfilment capability adapter | NOT STARTED |
| Employment/CVs | Candidate identity, onboarding, CV generation/storage, vacancy search/matching, application-pack review | Existing Core employment adapters; production WhatsApp delivery still to integrate | PARTIAL / NOT LIVE |
| Transport | Ground transport, multistop and ride integrations | Transport capability adapter | NOT STARTED |
| Google | OAuth, Gmail, Calendar and Workspace | Scoped Google capability adapters with per-action approval | NOT STARTED |
| Payments/ledger | Paystack, PayFast, PayShap, double-entry ledger, settlement | Payment and ledger capability adapters | NOT STARTED |
| Commerce/trades/business | Quotes, invoices, retail, marketplace, trades, business profiles | Domain capability adapters | NOT STARTED |
| Travel/flight | Flight search/booking, trip management, check-in/disruption | Travel capability adapters | NOT STARTED |
| Trust/privacy/security | Abuse, disputes, privacy erasure, rate limits, audit | Policy/security capability adapters | NOT STARTED |
| Voice/calling | Voice transcription and calling integrations | Typed media/voice capability adapters | NOT STARTED |
| Scheduling/queues | Scheduled jobs, queue consumers, recovery and reconciliation | Typed continuation/event adapters | NOT STARTED |

## Required integration sequence
1. Inspect the full migration history and D1 schema on the selected integration baseline; produce a collision-free migration plan and verify it against a disposable SQLite database.
2. Import Core 2.0 modules and tests without replacing Worker or feature handlers; reconcile schema and migrations without changing already-applied migration files.
3. Implement typed inbound normalization and route every supported ingress through one Core coordinator. Do not delegate to the legacy session orchestrator as a fallback.
4. Migrate each domain above behind deterministic capability adapters, retaining existing feature logic and state stores where sound.
5. Add end-to-end parity tests for every preserved service, including interruption, multi-intent, duplicate webhook, replay, stale approval, provider timeout and uncertain outcome scenarios.
6. Add an architecture guard proving no production ingress path can reach legacy phrase/session orchestration.
7. Run the full combined test suite, migration rehearsal, Worker dry-run and independent review on the exact integration SHA.
8. Only then request owner approval for production migration/deployment and live WhatsApp cutover.

## Release gate
A feature is preserved only when reachable through Core 2.0 and its behavior, state, permissions, idempotency and external outcome handling are proven by tests. File presence or a registry label is not sufficient. This branch is not release-ready until every required domain is either migrated and tested or explicitly disabled with a safe user-facing response and an agreed launch scope.
