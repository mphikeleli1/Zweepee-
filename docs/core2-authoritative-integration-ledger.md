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
- PR #252 is based on PR #251, which is based on #250 and #247. The history comparison confirms #252 contains the #250 head; #250 is based on a later commit in the #247 branch. The recovery/checkout feature chain is therefore present in the preservation baseline. Do not rebuild or discard it.
- PR #233 and PR #252 diverge from a common ancestor and cannot be treated as one integrated release. The preservation branch Worker still imports the legacy router and session orchestrator.
- PR #233 has duplicate migration identifiers 0048 and 0049. Its 0052/0053 employment migrations collide with existing preservation migrations 0052/0053. Its 0047 and 0050/0051 Core migrations also need fresh IDs on the preservation baseline.
- PR #247's changed-file patch shows its earlier 0051 employment reapplication-attempt migration was deleted in that PR. Do not resurrect it as an independent migration. Preserve the resulting schema/behavior through the existing application schema and migration lineage.
- The preservation baseline already uses 0049 for scheduled-job result summaries, 0050 for approved employment application snapshots, 0052 for WhatsApp recovery state, 0053 for WhatsApp inbound rejections, and 0054 for execution recovery leases.
- PR #233's registry maps many service intents, but its typed runtime registers only employment candidate/CV task and journey adapters. Registry presence is not implementation evidence. Core adapter registration now requires an explicit unique `supportedIntents` allowlist restricted to that capability's canonical intents. The runtime exposes only the adapter's declared intents; the planner rejects unsupported intents before persistence, and dispatch checks again before calling `start()`. This is an entry-point safety contract, not proof that an entire service family is migrated.

## Canonical migration sequence (63-file SQLite replay and seeded preservation checks pass)
The complete migration-directory inventory exposed a second collision set: six canonical Core/employment migrations already existed at 0056-0061, including combined migrations. Eight duplicate files added during the initial integration pass have been removed. Migration 0062 subsequently adds the typed inbound payload JSON column. Preserve the canonical files and do not reintroduce the duplicate names.

| ID | Canonical file | Purpose |
|---|---|---|
| 0055 | 0055_core_v2_journeys.sql | Core journey store |
| 0056 | 0056_core_v2_approvals_and_journey_invariant.sql | Action-specific approvals and one-active-journey invariant |
| 0057 | 0057_core_v2_tasks_and_inbound_side_effect_guard.sql | Durable tasks and inbound side-effect marker |
| 0058 | 0058_core_v2_inbound_events.sql | Durable inbound event claims |
| 0059 | 0059_core_v2_inbound_event_payload.sql | Original message and timestamp retention |
| 0060 | 0060_employment_reapplication_history.sql | Reapplication history-preserving table rebuild |
| 0061 | 0061_employment_application_pack_snapshot.sql | Reviewed application-pack snapshot fields |\n| 0062 | 0062_core_v2_typed_inbound_payload.sql | Provider-native typed inbound payload retention |

Migration 0060 was corrected to copy `approved_snapshot_json` and `approved_snapshot_hash`, introduced by 0050, rather than silently dropping those existing approval-evidence fields during its table rebuild. CI now replays all 62 migration files in filename order against a disposable SQLite database. Immediately before 0060 it seeds linked candidate, employer, vacancy, application, application-event, recruitment-audit and notification records; after the full replay it verifies the four dependent history records and approved snapshot values survived, verifies a second application for the same candidate/vacancy can be inserted, and runs `PRAGMA foreign_key_check`. The exact commit `c8a38afab130ee881bfef11002e826252ce0ba88` passed this rehearsal and the 1,216-test suite in GitHub Actions run 49813258155.

Latest CI run `49821211417` on exact commit `335e69f6b7767fecd1f9c9ad12022537bf0d7ca7` replays all 63 migration files successfully and reports a clean `PRAGMA foreign_key_check`; its full suite passes 1,237 tests. This supersedes the earlier 62-file run below. This proves the migration chain is syntactically applicable to a blank SQLite database and the 0060 table rebuild preserves the seeded linked records. It does not prove the actual Cloudflare D1 production schema or applied-migration ledger matches the repository baseline, nor does it prove production rollback/recovery. Never run on production in this phase.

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
1. Reconcile the actual Cloudflare D1 schema and applied-migration ledger with the passing 62-file SQLite replay; do not apply migrations until the mismatch review and rollback plan are complete.
2. Import Core 2.0 modules and tests without replacing Worker or feature handlers; do not import the PR #233 Worker.
3. Implement typed inbound normalization and route every supported ingress through one Core coordinator. Do not delegate to the legacy session orchestrator as a fallback.
4. Migrate each domain above behind deterministic capability adapters, retaining existing feature logic and state stores where sound.
5. Add end-to-end parity tests for every preserved service, including interruption, multi-intent, duplicate webhook, replay, stale approval, provider timeout and uncertain outcome scenarios.
6. Add an architecture guard proving no production ingress path can reach legacy phrase/session orchestration.
7. Run the full combined test suite, migration rehearsal, Worker dry-run and independent review on the exact integration SHA.
8. Only then request owner approval for production migration/deployment and live WhatsApp cutover.

## Release gate
A feature is preserved only when reachable through Core 2.0 and its behavior, state, permissions, idempotency and external outcome handling are proven by tests. File presence or a registry label is not sufficient. This branch is not release-ready until every required domain is either migrated and tested or explicitly disabled with a safe user-facing response and an agreed launch scope.
