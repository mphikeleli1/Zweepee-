# Core 2.0 Feature Preservation Register

Status: initial repository-backed inventory  
Baseline: `main` at Core 2.0 PR base commit `78f5f1aed0cb3f7924532c1d6b9c6a688a96338`  
Rule: this register is a preservation checklist, not a claim that every provider connection is live.

## Non-negotiable preservation rule

Core 2.0 replaces orchestration, not product capability. Existing feature modules, provider adapters, data, secrets, user connections, migrations, and tests must remain available during the rebuild. A module may only be retired after its replacement is connected, parity-tested, data-compatible, independently reviewed, and explicitly approved. No existing module or production data may be deleted as a shortcut.

## Repository-backed capability inventory

The following modules were present under `src/` on the baseline branch. The migration process must map each to a typed capability descriptor and adapter; do not rewrite sound feature logic merely to make the architecture look new.

| Capability area | Existing modules / paths to preserve |
|---|---|
| Core entry and WhatsApp | `src/worker.js`, `src/whatsapp/*`, `src/intentLayer.js`, `src/voice.js` |
| Employment and CVs | `src/employment/candidateAccess.js`, `commands.js`, `cvBuilder.js`, `cvDocx.js`, `cvPdf.js`, `cvProfileExtraction.js`, `jobAggregator.js`, `jobMatching.js`, `jobOnboarding.js`, `journeyEngine.js`, `professionalCareer.js`, `readinessPack.js`, `resumeStorage.js`, `vacancyFeeds.js`, `leverApplicationAdapter.js`, `leverCredentials.js` |
| Employment employer-side legacy modules | `src/employment/employerRecruitment.js`, `msaContract.js`; preserve code/data for compatibility, but keep outside the agreed Phase 1 candidate-facing product unless the owner later changes scope |
| Food, restaurants and commerce | `src/commerce/restaurantMenus.js`, `publicRestaurantIntent.js`, `publicClickCollect.js`, `foodPreferences.js`, `foodPricing.js`, `foodPaymentSettlement.js`, `foodRefunds.js`, `foodSettlementReconciliation.js`, `aggregator.js` |
| Other commerce, travel and flight | `src/commerce/*`, including `aeronologyAdapter.js`, `duffelFlight.js`, `consortiumFlight.js`, `tripManagement.js`, `checkinAdapter.js`, `checkinWorker.js`, `disruptionMonitor.js`, `flightIssue.js`, `cloudflareBrowserRun.js`, `saApiStack.js`, `saSubmissionChannels.js`, `submissionPartnerAdapter.js`, and `adapters/*` |
| Business agents and profiles | `src/agents/businessAgent.js`, `personalAgent.js`, `factory.js`, `catalogExtractor.js`, `selfAwareness.js` |
| Quotes, trades, invoices and ledger | Preserve all business profile, quote/trades-quote, invoice and ledger handlers and their persistence paths in `src/whatsapp/*`, `src/agents/*`, and associated storage/tests; map exact entry points during capability audit |
| Execution and approvals | `src/execution/d1Store.js`, `index.js`, `runtime.js` |
| Google Workspace | `src/integrations/gmail.js`, `googleWorkspace.js` |
| Payments | `src/payments/payfast.js`, `payshap.js`, `paystack.js` |
| Transport | `src/transport/aggregator.js`, `multistop.js` |
| Network, agents and interoperability | `src/network/discovery.js`, `interop.js`, `matching.js`, `mcpServer.js`; `src/trust/a2aCommerce.js` |
| Voice and calling | `src/voice.js`, `src/voiceCalling/krosai.js` |
| Trust, abuse and disputes | `src/trust/antiAbuse.js`, `disputes.js`, `p2pFeatures.js`, `scamPrevention.js`; `src/sentinel/sentinel.js` |
| Privacy and security | `src/privacy/accountErasure.js`, `src/security/apiRateLimit.js` |
| Destination and service navigation | `src/whatsapp/ruleBookRender.js`, `regressionHandlers.js`, `round2Handlers.js`, plus destination registry and Rule Book modules/tests |
| Scheduling and automation | Preserve scheduled-job handlers, queue consumers, and scheduled-run storage; exact module entry points to be recorded in the adapter audit |
| Messaging UX and branding | `src/whatsapp/branding.js`, `uiBuilder.js`, `onboarding.js`, `transport.js`, `aiReply.js` |

## Existing persistence and infrastructure to preserve

- All existing SQL migrations in `migrations/` and the current `schema.sql`; do not squash, rename, repurpose, or delete applied migrations.
- Existing D1 records and tables for candidates, CVs, applications, restaurants, menus, orders, fulfilment, payments, refunds, settlements, reconciliation, business profiles/ledgers, execution, privacy, and webhook lifecycle.
- Existing KV namespaces and keys, Durable Objects (including user passport and session-lock behavior), queues, webhook secrets, OAuth tokens, provider credentials, and Cloudflare bindings/configuration.
- Existing WhatsApp sender/account identity, Green-API/Meta configuration, Google OAuth connections, Paystack/PayFast/PayShap configuration, courier/provider references, and any user-linked accounts.
- Existing idempotency, inbound deduplication, action ledgers, audit trails, session locks, rate limits, replay protection, and reconciliation records.

Core 2.0 must use separate namespaced records during parallel operation. Any eventual migration requires a reviewed compatibility map, backup/restore plan, forward migration, rollback plan, and explicit owner approval.

## Existing regression suite that must remain green

The baseline `tests/` directory includes coverage for employment/CV extraction, PDF/DOCX generation, candidate access, matching and vacancy feeds; restaurant discovery, menus, click-and-collect, checkout, food pricing, refunds and settlement; Google OAuth, Gmail and Workspace; execution, idempotency and reconciliation; WhatsApp authentication, deduplication, inbound action ledger, session locks, transport, branding and webhook bounds; voice/calling; trades quotes; destination registry and Rule Books; privacy erasure; anti-abuse and browser SSRF; payments and scheduled jobs.

Do not replace this suite with Core 2.0-only tests. Preserve every existing test and add Core 2.0 contract, adapter-parity, data-compatibility, and end-to-end regression tests. The acceptance gate is the combined old + new suite on the exact integration commit.

## Required migration ledger

Before any capability is connected to the new dispatcher, add a row to a machine-readable or tabular ledger with:

1. Capability ID and user-facing feature name.
2. Existing source modules and production entry points.
3. Existing tests and current test result.
4. D1 tables/migrations, KV keys, Durable Objects, queues, and other state it uses.
5. Provider adapters, credentials/scopes, webhook paths, and external dependencies.
6. Actual status: preparation-only, read-only, write-with-approval, live-verified, or disabled.
7. Required permissions, approval preview, idempotency key, provider receipt and uncertain-outcome reconciliation behavior.
8. New typed adapter, parity tests, data compatibility result, independent review, and rollout/rollback status.

Unknowns must be marked `NOT YET VERIFIED`, never guessed. No feature may be marked preserved merely because its source file still exists; preservation means the feature remains reachable and works through the new architecture with its data and safety guarantees intact.

## Rollout gates

- Keep Core 2.0 isolated from production traffic while the inventory and adapter contracts are incomplete.
- Do not delete or disable the old runtime during parallel development.
- Do not run production D1 migrations, change provider credentials, or deploy the new core without explicit owner approval.
- Before cutover, run every existing test, every new Core 2.0 test, Worker dry-run, migration compatibility checks, security/replay tests, and independent Copilot + Claude review against the exact commit.
- Cut over only behind a reversible feature flag with an immediate rollback path.


## Core 2.0 migration catalogue

A machine-readable capability catalogue now exists at `src/core/planning/featureCatalog.js`. It enumerates the retained feature families, their existing source modules, regression tests, intent associations, and explicit `NOT_YET_VERIFIED` / `NOT_STARTED` migration statuses. `tests/core-v2-feature-catalog.test.js` checks that every listed source module and regression test still exists. Passing that inventory test proves repository preservation only; it does not prove a capability has been connected to Core 2.0.


The catalogue now also has a repository-wide coverage test: every legacy source file under `src/` (excluding the newly added `src/core/`) must appear in at least one preservation entry. This is stronger than checking a hand-picked list of feature names. The catalogue deliberately marks all Core 2.0 migrations `NOT_STARTED` and all availability `NOT_YET_VERIFIED` until adapter parity and end-to-end evidence exist.
