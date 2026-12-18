# mrAI South African government and public-service source trace

Audit date: 2026-12-18  
Branch: `core2-final-selection-contract-ci`  
Scope: canonical Rule Book registration, WhatsApp dispatch and journey persistence, destination/provider declarations, and representative SASSA, NSFAS, SARS, CIPC, Home Affairs, CCMA, municipal, tender and rental-housing paths.

## Executive result

The repository has a useful preparation and routing foundation, but this audit does **not** establish a live government-service integration, authenticated government read, external filing, or government-confirmed outcome.

Use five separate service truth levels:

1. **Guidance** — explains a route or process.
2. **Local preparation** — captures user-provided facts and drafts a checklist or document.
3. **Verified read** — retrieves a current record from an authenticated, permitted provider and stores its evidence.
4. **External submission** — a provider accepts the exact submission and returns a verifiable receipt/reference.
5. **Confirmed outcome** — the responsible provider independently reports a decision or completed status.

A prepared form, portal URL, named API, Sentinel pause, or draft reference is not a submission receipt. A submission receipt is not an approval or final outcome.

## Canonical deterministic Rule Books

`src/lib/ruleBookRegistry.js` imports and registers exactly five flows:

- `NSFAS`
- `QUOTE`
- `TRADES`
- `HOME_AFFAIRS`
- `ACCOMMODATION`

The Rule Book engine in `src/lib/ruleBookEngine.js` is a deterministic question-and-draft engine. It selects a problem using the Rule Book's local regular-expression matchers, asks one configured question at a time, validates answers, and invokes a deterministic finish function. It does not itself call an official provider or submit a filing.

The five registered modules do not represent five connected external services. QUOTE and TRADES are business back-office flows; the three public-service modules are preparation flows.

## WhatsApp dispatch and state

Relevant source:

- `src/whatsapp/sessionEngine.js`
- `src/lib/ruleBookEngine.js`
- `src/lib/ruleBookRegistry.js`
- `src/lib/destinationRegistry.js`
- `src/commerce/saApiStack.js`
- `src/worker.js`

The session engine starts a registered Rule Book only from a one-shot orchestration dispatch produced by the universal intent gate. The dispatch carries the Rule Book ID; raw user wording is not supposed to choose a new Rule Book directly. A separate explicit `NSFAS_FLOW` dispatch path also starts NSFAS.

An active Rule Book journey is held in `session.flow`; a paused journey in `session.parkedFlow`. The flow state includes Rule Book ID, problem ID, question index, answers, prefilled keys, clarification state, timestamp and context. The engine expires an active flow after 30 minutes of inactivity. A parked flow can be resumed by an explicit continue/resume interaction and has a two-hour parked-flow expiry check.

The Worker session snapshot uses KV key `session:<WhatsApp ID>` with a 24-hour TTL. `saveSession` includes `flow`, `parkedFlow`, `heavyweightJourney`, `parkedHeavyweightJourney`, orchestration state and other allowlisted journey fields in its durable checkpoint selection. When a durable checkpoint is needed, it calls `EmploymentJourneyEngine.saveUniversalJourneyState` in D1 before advancing the KV session; failure throws and prevents the short-lived session cache from moving ahead. This is a shared session checkpoint mechanism, not a separate authoritative government case ledger.

Heavyweight guides use `session.heavyweightJourney` and `session.parkedHeavyweightJourney`; completed preparation is retained as `lastCompletedHeavyweightJourney` and may update the orchestration task to `PREPARATION_READY`. The completion text explicitly says no application, payment, booking or submission was made.

## Public-service findings

| Service | Source evidence | Actual capability established by this audit | Not established |
|---|---|---|---|
| NSFAS | `src/lib/nsfasRuleBook.js`; canonical registry; `NSFAS_FLOW` dispatch | Deterministic intake and user-specific appeal motivation / institution query drafts; step-by-step instructions to submit through myNSFAS | Authenticated myNSFAS access, status lookup, appeal submission, receipt, allowance payment verification or decision |
| Home Affairs | `src/lib/homeAffairsRuleBook.js`; destination guide; `HOME_AFFAIRS` registry entry | Guided preparation for Smart ID/passport, birth/death records, personal particulars and deceased-estate routes; official starting URLs and document checklists | DHA account access, National Population Register read, identity verification, appointment booking, application submission or outcome |
| Rental Housing Tribunal | `src/lib/accommodationRuleBook.js`; `ACCOMMODATION` registry entry | Province-aware intake, dispute summary and evidence checklist; references to provincial forms and guidance | Provincial Tribunal API/portal filing, case reference, case status or attorney matching |
| SASSA | Destination registry; legacy scenario branches in `sessionEngine.js`; provider declaration in `saApiStack.js` | General grant guidance and declared preparation/handoff scenarios | Live grant status, appeal submission, grant/payment verification or confirmed indigent-relief registration |
| SARS | Destination registry; legacy customs/tax scenario branches; provider declaration in `saApiStack.js` | General preparation/handoff declarations; old scenario shapes mention tax/customs packs | eFiling or EDI account access, verified current tax calculation, return/customs filing, receipt or clearance outcome |
| CIPC | Destination registry; legacy business-formation scenario branch; provider declaration in `saApiStack.js` | Preparation/handoff declaration only | BizPortal/CIPC authenticated filing, name reservation, statutory payment, company registration or official certificate |
| CCMA | Destination registry; legacy legal-service scenario branch | Preparation-only declaration; old scenario text refers to LRA 7.11 pack | CCMA e-Referral/API filing, proof of service, case number, conciliation date or case outcome |
| Municipal services | Destination registry; legacy indigent/rates/bill scenarios; provider declarations | General guidance and preparation-only handoff | Municipality-specific account lookup, verified bill, payment, objection submission, indigent-register entry or municipal receipt |
| Public tenders | Destination registry; canonical `PUBLIC_TENDERS` intent and prior Core audit | Opportunity-source / tender preparation direction only | Verified current eTenders ingestion and freshness, CSD/tax status verification, bid submission, receipt or award confirmation |

### NSFAS

The module's own header and footer are explicit: it drafts from the applicant's answers and has not submitted, sent or filed anything. The appeal path asks for academic year, portal rejection reason, circumstances and optional supporting-document list, then prepares a motivation and tells the applicant to log into myNSFAS and submit it themselves. The allowance path prepares a message for the institution and a suggested contact sequence. The general path prepares a query.

This is a meaningful guided preparation capability, not an NSFAS integration. The source contains year-specific statements and source labels; these need current-source validation before being presented as current rules. No applicant portal credentials or external submission receipt are produced by the module.

### Home Affairs

The module's header explicitly says its outputs are drafts/checklists only and that no DHA or Master filing, identity verification, appointment booking or outcome is performed. The flows collect categories of information, not identity numbers, and direct the user to DHA's official portal or offices. Deceased-estate preparation points to the Master of the High Court and must not be confused with DHA death registration.

The destination guide and central dispatch gate likewise state that the provider is not connected. The source does not prove access to the National Population Register or DHA account.

### Rental Housing Tribunal

The registered accommodation Rule Book is explicitly an intake, draft summary and evidence checklist. It adapts some guidance to province (including Gauteng and Western Cape) but states that no complaint is filed, no Tribunal reference is created and no attorney is matched. The source links to regulations and provincial guidance; those links are not a filing integration.

### SASSA, SARS, CIPC, CCMA and municipal paths

These destinations exist in the catalogue and older scenario code contains ambitious legacy render-shapes. Some old text describes completed-looking forms, portals, case windows, or prepared application packs. These strings are not execution evidence.

The active heavyweight boundary in `processHeavyweightRuleBookRequest` and `processLegacyHeavyweightRuleBookRequest` is important: new destination entry requires a matching cached AI interpretation and a validated orchestration task / destination ID. The central destination gate routes destinations outside its small executable legacy set to preparation-only handling. For legacy scenario objects marked `matchesDeclaredShape`, the boundary replaces the old render with a truthful preparation-only response unless a verified receipt has all required fields: `verified === true`, `completed === true`, a non-empty provider reference, a parseable completion timestamp and an HTTPS evidence URL.

This is a useful containment layer, but the old mock scenario code remains in the large session engine and must not be mistaken for a provider adapter. It also deserves dedicated regression tests for every legacy destination so no alternate dispatch path can expose stale success-looking content.

## Provider registry truth

`src/commerce/saApiStack.js` declares DHA, SASSA, SARS, CIPC, Rental Housing Tribunal, municipal and eTenders providers, among others. Its constructor marks every provider `DECLARED_NOT_CONNECTED` unless an adapter is injected; injected adapters begin `CONFIGURED_UNVERIFIED`.

The `invoke` method fails closed when an adapter or operation is absent. Even with an adapter, it requires `verified === true` and a verification object containing a provider request ID, parseable checked timestamp and HTTPS source URL before it marks the integration `LIVE_VERIFIED`. The browser-rendering fallback explicitly says no portal automation is connected, no account was accessed and no action was taken.

These are good adapter-contract safeguards. They are not evidence that the Worker constructs this manager with live government adapters, that government credentials/scopes exist, or that any government request has succeeded. The source inspection did not establish those production facts.

## Approval, receipt and reconciliation

- Preparation-only government flows do not lodge external filings; a Sentinel pause or user confirmation cannot turn them into provider submissions.
- The old scenario shapes contain inconsistent approval language, including some `sentinelPause: 'N'` values. That metadata is not an approval control or proof of execution.
- There is no shared government-case aggregate with a universal actor/principal/organisation/resource scope, exact prepared-payload hash, provider request, receipt, status polling and reconciliation lifecycle established by these modules.
- No government provider receipt schema or status reconciliation loop was found in the audited modules.
- The Core authority and typed approval foundations described in the organisation audit are not yet wired through every legacy government handler.
- No live provider credentials, external account access or production government submissions were performed as part of this audit.

## Priority engineering actions

1. Keep every government destination explicitly classified as guidance or preparation-only until a real provider contract and live evidence prove a higher truth level.
2. Add a destination-wide test matrix that dispatches each service through every reachable Worker/session route and asserts that stale legacy mock text cannot escape as a completed action.
3. For each service, define a provider capability manifest: legal permission, official endpoint, credential/scopes, allowed read/write operations, consent, data classification, freshness, idempotency, request identity, receipt schema, status polling, reconciliation and compensation.
4. Build a common case/evidence aggregate only after the organisation/resource/authority model is settled. Preserve service-specific domain facts; do not create duplicate shadow ledgers.
5. Implement one real read-only government vertical slice first, with provider-approved sandbox access, freshness and evidence tests. Do not start with filing or payment.
6. Add submission only after authenticated read parity, exact action-specific approval, version-bound prepared payload, idempotent provider request, durable receipt, retry/UNCERTAIN handling and independent status reconciliation are proven.
7. Revalidate all year-sensitive government instructions against current official sources and retain the source URL and checked-at timestamp with the prepared guidance.

## Release boundary

This is a source-trace audit document. It changes no runtime behaviour, database schema, credentials, user records, government accounts, provider configuration, production routing or deployment. It does not activate any public-service capability.
