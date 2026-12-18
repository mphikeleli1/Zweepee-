# mrAI Platform Truth Scorecard — 18 December 2026

**Purpose:** Establish what exists, what actually runs, what is connected, and what has been proven. This scorecard supersedes older summary claims where their audit baselines differ. It is a source-level assessment, not a live production certification.

**Repository:** `mphikeleli1/Zweepee-`  
**Branch:** `core2-final-selection-contract-ci`  
**PR:** #296 — draft, open, unmerged, not mergeable  
**Reviewed head:** `1d7ed13808b86e90ad847bf954c2476c41c94e5d`

## Executive conclusion

mrAI has substantial code and architecture, but it does not yet have a complete, unified, production-proven operating system. The current Worker uses Core interpretation as a bridge and then hands execution to the legacy WhatsApp session engine. The Core V2 task/capability runtime is not yet the production execution owner.

The repository contains 40 canonical intents mapped to 24 capability domains. The Core runtime has five built-in adapter registrations, backed by four distinct adapter implementations. Those registrations cover limited employment candidate/CV task handling, generic food/retail discovery and read-only business administration. They do not prove complete service parity.

The remaining capability domains are disabled in the Core task runtime unless an explicit adapter is supplied. Existing legacy services must remain preserved while migration is incomplete.

**Do not describe mrAI as a complete professional operating system, universal project manager, full business ERP, integrated marketplace, or fully automated South African services platform.**

## 1. Current architecture truth

| Area | Verified state | What is not proven |
|---|---|---|
| WhatsApp natural-language interpretation | Core interpretation bridge is used in the Worker | Core is not yet the sole production execution runtime; remaining phrase routes and legacy ownership need exhaustive closure |
| Core capability registry | 40 intents, 24 capability domains | Catalogue mapping does not make a domain executable |
| Core runtime adapters | Five registrations, four distinct implementations | Not five independent vertical products and not full legacy parity |
| Production orchestration | Legacy WhatsApp session engine remains the main execution owner | Core V2 is not yet the only dispatcher |
| Rule Books | Five deterministic modules registered: NSFAS, QUOTE, TRADES, HOME_AFFAIRS, ACCOMMODATION | Not every destination has an executable flow; Rule Book registration does not prove external filing |
| Destinations | 31 discoverable destination entries | Discovery is not a connected provider, submission or confirmed outcome |
| Inbound modalities | Typed Core contracts exist for buttons, location, audio, documents and images | Production adapters and complete Meta/Green-API parity are not complete |
| State | Existing KV, D1, Durable Object, queues and provider stores coexist | Complete state ownership and migration continuity across all service families are not proven |
| Professional profiles | 47 profiles and 50 adaptive depth packs | Taxonomy and proposed workflows are not operational professional software |
| Professional integrations | Provider registry includes major tools | Registry entries are not connected provider adapters or tested permissions |
| Project management | Typed domain, persistence, schedule, budget, evidence and resource foundations exist in development | Not a complete production project operating system; no full cross-project resource capacity or resource levelling |
| Business back office | Legacy business profile, quote, invoice and ledger flows are invoked by the session engine; Core has read-only adapter coverage | Core write parity, accounting-grade finance and full reconciliation are not complete |
| Food | Legacy order/pricing/payment/courier components exist; Core discovery adapter is limited | Not blanket live merchant ordering, delivery or fulfilment coverage |
| Employment | Candidate/CV and vacancy/application modules exist; limited Core task adapters | Not proof of complete vacancy coverage, reliable matching or universal live application lodging |
| Government services | Several preparation and guidance flows exist | Not proof of official external submissions, authority integration or case-status access |
| Transport | Existing transport-related code and provider exploration exist | No confirmed user-account-linked ride booking integration |
| Google Workspace | OAuth and selected Google integration paths exist | Least-privilege scope verification and provider write/read outcome verification remain audit items |

## 2. Count the implementations honestly

The current Core adapter registrations are:

1. `employment.candidate` → employment task adapter.
2. `employment.cv` → same employment task adapter.
3. `commerce.food` → generic public click-and-collect discovery adapter.
4. `commerce.retail` → same generic public click-and-collect discovery adapter.
5. `business.administration` → read-only back-office adapter.

That is **five registrations, four implementations**, and not five fully built services.

The 19 other capability domains are not executable through the default Core task/capability dispatcher. This does not mean all their legacy functionality is absent; it means it has not been migrated into Core as a real deterministic adapter.

## 3. Service-by-service truth and next decision

| Service family | Current evidence | Truthful status | Next decision |
|---|---|---|---|
| WhatsApp and conversation | Worker webhook, interpretation bridge, session engine, inbound dedupe and recovery modules | Existing live legacy path; Core execution migration incomplete | Finish ingress and execution ownership audit before replacing the session engine |
| Personal profile and account | Legacy profile/onboarding and privacy flows; Core intent support | Partial | Prove profile write, consent, account deletion and recovery parity |
| CV and candidate profile | Candidate onboarding, CV builder/export and one employment adapter | Partial | Preserve Phase 1 focus; prove candidate data accuracy and CV output end-to-end |
| Jobs and applications | Vacancy feed/aggregation and application-preparation modules | Partial; source coverage and lodging vary | Verify lawful vacancy sources and every application provider separately |
| Food ordering | Merchant/catalogue, basket, pricing, payment/courier code in legacy paths | Partial; Core adapter is discovery/preparation only | Prove each merchant, menu, payment, courier and refund path separately |
| Retail and pharmacy | Destination and discovery/catalogue foundations | Mostly discovery/preparation unless a specific provider path is verified | No blanket "shop anywhere" claim |
| Business profiles and documents | Legacy profile, quote/trade quote, invoice draft, ledger/list and approval-gated document send | Existing legacy workflows; Core read-only partial migration | Migrate one write lifecycle with exact approval, execution receipt and reconciliation |
| Project operations | Domain kernel and several stores/services/tests on branch | Development foundation, not production-complete | Pause feature expansion; test against best-in-class tools and real customer workflows |
| Professional practices | Profile taxonomy and adaptive depth packs | Planning/design foundation | Do not add more profiles until one professional workflow is implemented and domain-validated |
| Construction/engineering | Generic project/evidence/procurement foundations; provider registry | Not a specialist construction/engineering suite | Integrate specialist systems; select only a narrow validated gap |
| Research/science | Research profiles and planning structures | Not an ELN/LIMS or scientific data platform | Partner with specialist systems; do not imply regulated record capabilities |
| Accounting | Quote/invoice/ledger foundations | Not a general accounting system | Integrate Sage/Xero; build only operational workflow around authoritative accounts |
| Government services | Five Rule Books and destination guidance | Preparation/guidance; external outcomes vary | State clearly whether guidance, preparation, submission or receipt is actually available |
| Public procurement/tenders | Canonical intent and preparation guide | Execution disabled in Core; no confirmed tender submission | Keep discovery/preparation claims precise |
| Travel and passenger transport | Travel/transport legacy modules and Uber API exploration | No verified universal booking integration | No booking claim until provider approval, user identity binding, scopes and trip receipt are proven |
| Google Workspace | OAuth and selected Gmail/Drive/Calendar functions | Partial provider integration | Fix scope minimisation and validate every read/write result and revocation path |
| External professional tools | Registry for Google, Microsoft, Autodesk, Sage, Xero, QuickBooks, ArcGIS, QGIS, MATLAB, SOLIDWORKS, Salesforce, Slack, Teams, Jira and monday.com | Recommendations/connection proposals; provider adapters not proven | Build only integrations customers need and providers authorise |
| Voice and media | Transcription/media paths exist in legacy/provider code | Partial; Core modality parity incomplete | Prove source identity, consent, safe handling, retention and recovery for each modality |
| Security and trust | Auth, rate limiting, inbound dedupe, action ledgers, approval helpers and privacy modules | Multiple controls exist; end-to-end threat and authorization proof remains necessary | Independent security review before any broad release |

## 4. Product expansion freeze

Until the proof gates below are met:

- Do not add more professional profile names just to increase catalogue size.
- Do not add provider names to registries and describe them as integrations.
- Do not add more generic project features without a competitive use case and a customer test.
- Do not build an accounting, GIS, CAD/BIM, laboratory or construction clone based on a shallow feature list.
- Do not remove or disable existing legacy services to make the Core migration look cleaner.
- Continue essential bug fixes, security fixes, customer-impacting reliability work and parity work.

## 5. Evidence required to change a status

Every feature must be assessed independently across these stages:

1. **Designed** — written workflow and clear boundaries.
2. **Implemented** — real deterministic code exists.
3. **Unit-tested** — meaningful success and failure tests pass.
4. **Integrated** — actual provider or production runtime connection exists.
5. **End-to-end tested** — complete user workflow passes, including interruptions and recovery.
6. **Production verified** — deployed version and live evidence confirm the outcome.
7. **Customer proven** — target customers repeatedly complete the workflow and prefer it to their current alternative.

A stage cannot be inferred from the stage before it. A green unit test does not mean an external provider is connected. A successful build does not mean a workflow works. A provider API response does not mean the customer's intended outcome is complete.

For consequential actions, the evidence must include exact actor/principal, resource, target, action, payload/version, action-specific approval, idempotency, provider receipt and reconciliation of uncertain outcomes.

## 6. Release and repository risks

PR #296 is a very large migration branch: 1,006 commits ahead of main, four commits behind, 180 changed files, 24,229 additions and 633 deletions at the reviewed head. GitHub reports it as not mergeable.

This must not be merged or deployed as one large release. Before any release:

- Reconcile the four commits behind main.
- Split the change into coherent, independently reviewable slices.
- Run tests and SQL migration replay on each final slice.
- Review identity, authorization, privacy, provider callbacks, secrets and state migration.
- Prove rollback and recovery.
- Run Worker dry-run and controlled end-to-end tests.
- Require explicit owner approval before merge or deployment.

The prior commit `a8a65a9857c2a2f1934e6e247d970657ac57d14b` had successful Tests and Cloudflare Worker dry-run workflows. Those results do not validate the newer documentation commit `1d7ed13808b86e90ad847bf954c2476c41c94e5d`; current-head checks must be observed separately.

## 7. What happens next

1. Generate the exact feature-by-feature 59-entry evidence matrix from the canonical feature catalogue.
2. Trace each feature to its actual Worker entry, handler, authoritative state, approval, provider effect, recovery path and tests.
3. Identify which workflows are genuinely customer-usable today and which stop at guidance, preparation or a handoff.
4. Pick one candidate beachhead only after a hands-on comparison with its two strongest incumbents and interviews with at least ten target customers.
5. Build the smallest end-to-end workflow that can beat the incumbent on a measurable customer outcome.
6. Keep all other expansion behind evidence, not enthusiasm.

**Release principle:** mrAI earns the right to expand by proving one complete, dependable outcome. It does not earn that right by accumulating modules, profiles, intents or provider names.
