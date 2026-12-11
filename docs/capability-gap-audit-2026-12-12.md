# mrAI capability gap audit — 12 December 2026

Audited against `main` at `cc9726527f048cb26c8e7e7bf9ad0cd70ec2a43c`.
Scope: source tree, canonical Rule Book registry, destination catalogue, Worker wiring, migrations, scheduled jobs, provider adapters, tests, current open PRs, and latest main-branch CI/deployment records.

## Executive summary

mrAI already contains substantial work. Do not rebuild employment, CVs, trades quoting, NSFAS, Home Affairs preparation, rental-dispute preparation, Google Workspace foundations, restaurant owner menus, or food-order transaction controls.

The biggest gaps are not a lack of ideas. They are:
1. turning declared providers and preparation flows into verified, useful end-to-end journeys;
2. fixing and proving the employment path in live WhatsApp, especially its D1 failure and vacancy supply;
3. finishing Google Workspace actions only where the user has granted the relevant scopes;
4. adding a real tender discovery/eligibility/tracking feed;
5. aligning the canonical Rule Book registry, destination catalogue, user-facing claims, and operational monitoring;
6. proving each active feature against production behaviour, not just unit tests.

The current main-branch baseline is healthy at the repository level: the latest main push has successful automated tests and a successful Cloudflare deployment, including D1 migrations. This does not prove every provider integration or every WhatsApp journey is working.

## Verified repository and deployment baseline

- Default branch: `main`; audited SHA: `cc9726527f048cb26c8e7e7bf9ad0cd70ec2a43c`.
- Latest main push workflow: tests passed; D1 migrations applied; Worker deployment succeeded.
- Deployment workflow deliberately skips D1 migrations and Worker deployment for pull-request events. PR #79's successful workflow was therefore test-only; Uber code is not on main and was not deployed by that PR run.
- Production bindings declared in `wrangler.json`: D1, three KV namespaces, User Passport Durable Object, queues, Workers AI, Browser, scheduled trigger every six hours.
- No secret values are visible from the repository audit. Credential presence and validity must be checked through safe runtime diagnostics, not inferred from variable names or documentation.

## Capability inventory

Status meanings:
- **Implemented foundation**: deterministic code and tests exist.
- **Partially operational**: some real workflow is wired, but important provider, data, or production proof is missing.
- **Preparation/handoff only**: mrAI can collect facts or prepare a pack, but cannot complete the external action.
- **Not connected**: provider is declared but no verified live adapter is configured.
- **Retired/parked**: not part of current active product scope.

| Domain | What exists on main | Actual gap / release condition | Status |
|---|---|---|---|
| Employment / job seekers | WhatsApp onboarding, saved profiles, CV generation and PDF pipeline, private CV storage, deterministic matching, approval/mandate controls, application records, status events, scheduled feeds, Lever application adapter and employer onboarding/verification endpoints | Recent live WhatsApp tests surfaced an employment D1 error. Need exact failing stage, production schema/runtime verification, and repeatable end-to-end test. GovPosts items are staged unverified; Adzuna is disabled pending credentials and written commercial permission; Lever public vacancies require explicitly configured board slugs; direct Lever submission requires a verified employer and employer-issued credentials. Other ATS providers are not connected. | **High priority — finish and prove** |
| Employer recruitment | Employer self-registration, separate company/representative verification, Lever credential provisioning, employer-scoped recruitment tokens and application status progression | Not a self-service employer portal; human verification and credential provisioning are required. Need an initial verified employer pilot and safe employer access operations. | **Partially operational** |
| CV and career support | CV extraction, profile builder, professional PDF, saved CV, role/profile data and required-document checklist | Improve quality only from live candidate feedback; avoid another redesign without evidence. Interview preparation and interview follow-up can be added after employment reliability. | **Implemented foundation** |
| Trades / small-business quoting | QUOTE and TRADES deterministic Rule Books, adaptive intake, exact calculations, VAT/customer/validity fields, business profile and ledger modules | Verify persistence and full WhatsApp lifecycle across quotes, invoice numbering, payment status and customer follow-up. The ledger's paid state must remain owner-reported unless a payment provider confirms it. | **Implemented foundation; extend existing flow** |
| Business administration | Business profile, quote/invoice ledger foundations, Google Workspace actions | No complete bookkeeping, expense capture/reconciliation, recurring invoice chasing or management reporting product proven end-to-end. Add these to the existing business profile/ledger rather than a new bot. | **Partial** |
| NSFAS / student funding | Canonical deterministic NSFAS Rule Book and guided appeal/preparation logic | No verified authenticated portal submission or authoritative application/appeal status integration. Confirm current source freshness and preserve evidence/source citations. | **Preparation flow implemented** |
| Home Affairs | Canonical guided Rule Book and service-specific intake/checklists | Official portal routes are user-session-required; no public general submission API verified. No claim of completed booking/application without DHA confirmation. | **Preparation/handoff only** |
| Rental housing / accommodation disputes | Canonical ACCOMMODATION Rule Book, rental dispute evidence intake and provincial route guidance | Provincial complaint route, current forms, verified referral network and filing receipt/tracking are not connected. | **Preparation/handoff only** |
| SASSA | Guided intake for grant type, request type, province and notices; official channel directory | No live status lookup, appeal submission or receipt polling. Sensitive identity checks must remain on SASSA's official channel. | **Preparation/handoff only** |
| SARS / tax | Scenario handlers, tax preparation/routing and official channel guidance | No general public eFiling API for arbitrary personal filing. Specialist third-party channels are limited; no configured approved filing partner. | **Preparation/handoff only** |
| CIPC / company compliance | Scenario handling, official BizPortal/eServices routing, CIPC APIVerse declaration | Companies API is read-only; filing API is not available in the documented route. No verified filing adapter. | **Preparation/handoff only** |
| Tenders | Tender intent routing, tax-clearance preparation, official eTenders URL, intake guide | No verified tender ingestion/alert feed, reliable amendment/closing-date monitoring, CSD/eligibility matching, document checklist by notice, or saved opportunity tracker. No general bid submission API. | **Major gap — high-value next build** |
| Municipal services | Scenario handlers and PayAt/3PE/SwitchPay provider declarations | No verified municipality coverage, live bill lookup, rates/fines validation, payment confirmation or dispute route adapter. | **Not connected** |
| Google Workspace | OAuth foundation, encrypted tokens, D1 execution records, approval previews, provider verification; Gmail send/draft, Calendar create, Docs create, Drive create/update/rename/move/share/trash code paths are represented in the execution audit | Do not infer that all actions are enabled in the live WhatsApp router. OAuth scopes are broad and include services beyond the four first-release prepared actions. Verify actual connected account, scopes, runtime registration, and each action in production. The connector documentation and live feature status must be reconciled. | **Foundation built; action-by-action proof required** |
| Restaurant ordering / food | Restaurant owner menu intake, owner-confirmed menu prices, D1 orders, Paystack payment initialisation/webhook handling, settlement evidence, cancellation/refund safety, notification outboxes and courier booking lifecycle | Public-chain click-and-collect is not the same as a connected live merchant order. Current live KFC test explicitly reported no KFC menu/order connection. Courier fulfilment still depends on a configured provider; Picup API specification/credentials are outstanding. Verify one full restaurant + payment + courier path before claiming live delivery. | **Strong transaction foundation; provider gaps** |
| Retail / groceries | Reusable catalogue/order and public click-collect discovery code; provider-safe fail-closed guards | No verified broad live catalogue/stock/price/order integration across national retailers. Do not show sample prices or imply an order was placed. | **Not connected broadly** |
| Courier / parcels | Provider adapter contracts and courier booking safety; Picup selected and integration request sent | Await Picup technical specification, sandbox and credentials. No courier live booking/tracking claim until real provider confirmation. | **Awaiting provider** |
| Travel / accommodation booking | Flight, hotel, check-in and travel adapters/scenarios exist in source | Audit says several methods are dormant or return sample values; no live Worker call path proven for ticket issue/auto-check-in. Need contracted provider, live price/availability, booking, servicing and reconciliation. | **Not connected / dormant adapters** |
| Health / legal / professional referrals | Guided scenarios and register/source declarations | No authoritative, current professional register adapter or verified practitioner referral directory. Keep professional advice with licensed providers. | **Preparation/referral gap** |
| Personal administration | Google Calendar, Docs, Drive and Gmail foundations; persistent journey state | No complete, user-visible recurring reminder/renewal/appointment follow-up service proven across WhatsApp. Add only after Workspace actions are verified. | **Partial** |
| Voice / language | Existing WhatsApp voice-note transcription path and language utilities/tests | Do not build another voice system. Validate that transcribed text routes through the same deterministic flows, including employment and business actions. | **Existing foundation** |
| Personal Agent / Agent Network / Agent Factory | PersonalAgent, UserPassportDO, BusinessAgent, AgentFactory, discovery/network primitives, execution runtime and self-awareness modules | Distinguish infrastructure classes from a complete production agent marketplace. Verify ownership isolation, persistence and actual Worker route use. | **Foundation exists; product integration audit required** |
| Payments / remittance / financial referrals | Paystack, PayFast, PayShap and provider declarations/adapters | Do not count dormant adapters as live. PayShap/Stitch methods and generic payment sessions are not proven production paths; no custody of customer funds. | **Provider-specific gaps** |

## Rule Book and routing truth

The canonical executable deterministic registry in `src/lib/ruleBookRegistry.js` contains exactly five flow modules:
- NSFAS
- QUOTE
- TRADES
- HOME_AFFAIRS
- ACCOMMODATION

The destination catalogue is much broader and includes SASSA, SARS, CIPC, municipal services, tenders, employment, travel, health, legal, CCMA, finance, retail, groceries, courier, transport, licensing, agriculture, business regulation, stokvel and work automation.

A destination entry, scenario handler, Rule Book declaration, API provider name or test fixture is not the same as an executable canonical Rule Book or live provider integration. Keep those states explicit in code and customer messages. Do not bulk-register placeholder declarations as executable flows.

## Open pull requests reviewed

| PR | Finding | Action |
|---|---|---|
| #79 Passenger ride WhatsApp handoff | Uber work is outside current priorities; draft; not on main; PR deployment steps skipped | Park. Do not merge or deploy. |
| #70 Employment D1 diagnostic | Relevant to current live employment failure; adds stage-only diagnostic logging. Diff contains a duplicate assignment line that should be cleaned. Mergeability reported true. | Prioritise after rebase/current-main CI and production log check. Do not log candidate data or message contents. |
| #59 Pause/exit job onboarding | Relevant usability improvement; branch conflicts with main and changes routing plus onboarding behaviour. | Rebase/reconcile and rerun employment regression suite; do not merge stale branch as-is. |
| #20 End-to-end employment journey | Draft, old base and substantial changes including D1 schema, consent, outreach and application pipeline. Its own PR body lists unconnected feeds/ATS limitations. | Treat as source material; compare each component to current main before cherry-picking. Do not merge wholesale. |
| #9 38 Rule Books / Sentinel | Old branch based on an earlier commit and references source/test paths absent from current main. | Do not merge. Reconcile only specific still-valid Sentinel work after checking current implementation. |
| #10 WhatsApp UX polish | Old branch based on earlier commit; broad UI/session changes with conflicts. | Do not merge wholesale. Port individual useful UX fixes with current tests. |

## Documentation inconsistencies to fix

- `docs/external-action-coverage-audit.md` describes itself as audited on a security branch and says migrations 0042–0044 are still on a draft PR branch. The current main tree contains migrations 0042–0044 and the main deployment workflow has applied pending migrations. Re-audit its claims against current main.
- `docs/heavyweight-destination-audit.md` is dated 8 December and predates the latest employment, food and operational changes. Refresh it from main rather than treating it as current.
- `docs/universal-execution-layer.md` lists broad capability domains; it explicitly warns that these are not all live. Preserve that distinction and make the current action matrix authoritative.
- Google Workspace documentation describes a first-release subset, while the code contains a wider scope set and additional action logic. Establish one truthful capability matrix: implemented, routed, configured, tested, live.
- Employment documents describe different source permissions and feed states. One operational checklist must state exact required credentials/permissions and which feeds are enabled.

## Prioritised execution plan

### P0 — Restore confidence in employment (do first)
1. Reconcile PR #70 against current main; retain only safe stage diagnostics.
2. Reproduce the exact D1 failure from production logs and identify whether it is schema, bind, missing row, or state-shape related.
3. Check live D1 migrations/tables and the Worker binding without exposing personal data.
4. Run one end-to-end WhatsApp sequence: new seeker → pause/resume → complete profile → CV PDF delivered → verified vacancies → individual approval → application route → status inquiry.
5. Check scheduled feed outcomes. GovPosts should remain unverified until the original notice is checked. Adzuna stays disabled until written commercial permission and credentials exist. Configure Lever public boards only with verified slugs.
6. Reconcile PR #59's pause/exit changes into current main after conflict resolution.

### P1 — Make existing business and Workspace foundations useful
1. Test quote → invoice/ledger → owner-confirmed paid state → customer follow-up in WhatsApp.
2. Test each supported Google action independently with the user's own account: Gmail draft/send, Calendar create, Docs create, Drive create/update/move/share/trash. Verify approval preview, provider evidence, reconnect/revocation and duplicate prevention.
3. Do not advertise Sheets, Slides, Contacts or Tasks as executable until their action handlers and live tests exist.
4. Add business expense capture and basic monthly reporting only after confirming D1 data model and owner-facing WhatsApp journey.

### P2 — Build tender discovery on a real source
1. Inspect eTenders public access terms, robots/feeds/download routes and any official machine-readable data source before ingestion.
2. Build a source adapter that stores source URL, notice ID, procuring entity, category, province, closing date/time/timezone, amendments, original documents, last-checked time and source hash.
3. Recheck notices and amendments before alerting or preparing a bid; expire closed opportunities and deduplicate by notice ID.
4. Match against the user's registered business categories, province, CSD status and evidence documents. Show why a tender matches and list missing requirements.
5. Save opportunities and send WhatsApp deadline/reminder updates. Bid submission remains tender-specific and requires exact user approval.

### P3 — Complete South African guided services incrementally
Prioritise SASSA, CIPC, SARS, Home Affairs, rental housing and municipal services by user impact and availability of authorised sources. For each, use the same provider contract: source/permission, credentials, freshness, schema validation, user approval, authoritative receipt, status tracking and fail-closed unavailable state. Do not build a generic fake portal automation fallback.

### P4 — Commerce and network integrations
1. Picup once technical docs/sandbox arrive.
2. Verify merchant ordering one provider at a time; KFC is not currently connected merely because it appears in the target list.
3. Keep retail, travel, payments and remittance dormant until provider agreements, live adapters and reconciliation tests exist.
4. Audit Personal Agent/Agent Network/Agent Factory routes and data isolation separately from vertical capabilities.

## Definition of “up to speed”

A capability is promoted to **LIVE** only when all are true:
- its WhatsApp intent route is wired;
- required Worker bindings/secrets/permissions are configured;
- its provider or deterministic engine returns validated results;
- D1/KV persistence and recovery paths work;
- explicit consent/approval is enforced for consequential actions;
- provider confirmation/evidence is persisted;
- timeout, duplicate, revoked-credential and unavailable-provider tests pass;
- an end-to-end production WhatsApp test succeeds;
- user-facing wording matches the actual capability.

A green unit-test suite alone is not enough.

## Audit conclusion

Do not add another broad feature catalogue yet. Finish the employment journey, prove the Workspace and business flows, then build tender discovery as the next new vertical. Keep provider-dependent destinations clearly marked as preparation-only until their real connections and production evidence exist.

This document is a code/repository audit. It does not claim that external provider credentials, commercial permissions, or all live WhatsApp flows have been independently verified.
