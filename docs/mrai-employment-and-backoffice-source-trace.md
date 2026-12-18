# Vertical Source Trace: Employment and Business Back Office
**Audited branch head:** `bacbd902aca89f585caf3405bd4a9ee971b736eb`  
**Scope:** exact source paths, state ownership, approval and external execution for two mandatory service families.  
**Status:** source trace; documentation only. No runtime, schema, provider or production changes.

## 1. Employment — candidate, CV, vacancy and application lifecycle

### 1.1 Production ingress and legacy handler

| Layer | Source evidence | Finding |
|---|---|---|
| WhatsApp ingress | `src/worker.js` imports `interpretWhatsAppWithCore` and `WhatsAppSessionEngine`; normal inbound path invokes `sessionEngine.handleIncomingMessage` (dispatch call sites around lines 2037 and 3511) | Core interpretation is present, but the legacy session engine remains a production orchestrator. |
| Legacy candidate interview | `src/whatsapp/sessionEngine.js` calls `jobOnboardingEngine.handleJobSeekerMessage` (around lines 5420 and 5491) | The old interview engine continues to handle candidate Q&A, pause/resume and state updates. |
| Interview state | `src/employment/jobOnboarding.js`: `saveOnboardingState` writes `job_onboard:<waId>` to `USERS_KV` with a 90-day TTL | KV is the active legacy interview state owner; it is not the same record as a Core journey. |
| Legacy durable checkpoint | `src/employment/journeyEngine.js`: `saveUniversalJourneyState` writes a selected allowlist snapshot to D1 `mrai_journey_state`, keyed by normalized phone number | This is a selected session snapshot, not a full migration of every interview field or domain record. |
| Candidate system of record | `src/employment/journeyEngine.js`: `upsertCandidate` writes `employment_candidates` keyed by `phone_number`, with candidate ID, profile JSON, role, location and consent columns | The employment candidate table remains the durable candidate record. The profile is merged as a patch so missing/blank fields do not erase earlier supplied information. |
| CV document path | Worker document intake and CV extraction; `src/employment/cvBuilder.js`, `cvPdf.js`, `cvDocx.js`, `resumeStorage.js` | Original files, extracted drafts, candidate profile and rendered CV are separate artefacts. Each transfer/storage operation needs its own evidence and consent trace. |

### 1.2 Core employment task/journey path

| Layer | Source evidence | Finding |
|---|---|---|
| Task adapter | `src/core/adapters/employmentTaskAdapter.js` | Supports `JOB_SEEKING`, `CV_REQUEST`, `APPLICATION_ANSWER_CORRECTION`; task and journey lookups are actor/task scoped. |
| Journey creation | `src/core/adapters/employmentOnboardingJourney.js` — `startEmploymentOnboardingJourney` | Creates deterministic journey ID `employment-<taskId>`, records actor ID, task ID, capability and typed current-question contract. |
| Answer validation | Same module — `resolveEmploymentOnboardingAnswerSchema`, `prepareEmploymentOnboardingAnswer`, `advanceEmploymentOnboardingJourney` | Answer is validated against the active question schema; journey advances with expected-version compare-and-set and inbound event ID replay protection. |
| Candidate persistence | `advanceEmploymentOnboardingJourney` calls `EmploymentJourneyEngine.upsertCandidate` after journey completion | Core journey and candidate record are distinct durable writes. If candidate persistence or identity link fails, the journey reports a retryable pending state instead of claiming completion. |
| Task state | `employmentTaskAdapter.js` uses task transitions to WAITING_FOR_USER_INPUT / PREPARED | Task status synchronisation can fail after journey changes; code returns explicit pending/retry-safe results. |
| CV and vacancy preparation | Same task adapter calls `prepareCandidateCv` or `searchCandidateVacancies` where profile and role already exist | These are preparation/search outcomes, not employer application submission. |

### 1.3 Candidate consent and application submission

| Control | Source evidence | What it establishes |
|---|---|---|
| Application mandate | `src/employment/jobOnboarding.js` question bank includes an explicit mandate: search and prepare applications; each application separately approved before CV sharing or submission | Candidate search mandate and per-application approval are separate concepts. |
| Consent persistence | `src/employment/journeyEngine.js` `upsertCandidate` stores `application_mandate`, `employer_outreach_consent`, `consent_version`, `consent_at`, `consent_revoked_at` | Stale profile snapshots cannot restore revoked permission; explicit newer consent is required. |
| Application snapshot | Migrations `0050_employment_approved_application_snapshot.sql` and `0061_employment_application_pack_snapshot.sql`; application pack adapter and journey engine | The approved application content is snapshotted; changes invalidate the approval rather than silently changing the payload. |
| Dispatch claim | `src/employment/journeyEngine.js` scheduled application dispatch around lines 1460–1570 | Before external handoff, row is atomically claimed from QUEUED/APPROVED to SUBMITTING; active candidate mandate, active/verified vacancy and freshness are checked. |
| Last-moment revocation check | Same dispatch path | Candidate mandate is checked again immediately before provider handoff. Revocation cancels the claimed item. |
| Provider adapter | `src/employment/leverApplicationAdapter.js` — `submitApplication` | Lever submission requires configured credential, verified Lever vacancy metadata, candidate contact, exact approved tailored CV and required documents. Otherwise returns an external-application handoff or a safe configuration/document error. |
| Verified outcome | `src/employment/journeyEngine.js` | A submission is marked SUBMITTED only when adapter returns `success === true`, `submitted === true` and a provider reference. That reference is persisted and an application event recorded. |
| Uncertain outcome | Same dispatch path | A thrown provider error is treated as unknown, not safe-to-retry. Reconciliation is required before any retry. |
| External application handoff | Lever adapter + journey engine | If no authorised ATS connection exists but an HTTPS application URL is available, the row becomes AWAITING_CANDIDATE_EXTERNAL_SUBMISSION; mrAI explicitly records that it did not submit the application. |

### 1.4 Employment gaps and required tests

1. **Dual journey ownership remains.** Legacy KV interview state and Core D1 journey/task state coexist. There is no proof of a complete bidirectional state bridge for active, parked, interrupted and completed interviews.
2. **Actor identity mapping needs a canonical contract.** Legacy candidate identity is phone-number based; Core tasks/journeys are actor-ID based and candidate resolution bridges them. Multi-device or changed-number recovery must not be guessed.
3. **Application packs are distinct from general onboarding.** Exact CV tailoring, disclosure, correction, approval and submission must remain one application-specific chain.
4. **Phase 1 scope must be enforced.** Candidate CV, job matching and candidate-authorised application lodging are in scope; employer recruitment, employer contracts and employer-side hiring workflows must not silently become candidate features.
5. **External source truth varies.** A vacancy feed, verified vacancy record, application URL, ATS credentials and confirmed application receipt are separate statuses.
6. **Test coverage is broad but must be linked per feature.** Existing suites include `tests/employment-phase-one.test.js`, `employment-candidate-access.test.js`, `employment-approval.test.js`, `employment-resume-lever-e2e.test.js`, `employment-vacancy-feed.test.js`, `employment-document-extraction.test.js`, `core-v2-employment-task-adapter.test.js`, `core-v2-employment-onboarding-journey.test.js` and `worker-employment-intent-webhook.test.js`. This list is not a claim that every interruption, actor migration or provider-uncertainty case is covered.
7. **Do not route all employment to Core until parity.** The Core task adapter is a real deterministic adapter, but the Worker production path still invokes the legacy session engine. A feature-specific cutover needs a proven state bridge and no-loss regression tests.

## 2. Business back office — profile, quotes, invoices, customer ledger and sending

### 2.1 Existing legacy state ownership

| Record | Source evidence | Current owner |
|---|---|---|
| Business profile | `src/lib/bizProfile.js` | `USERS_KV` key `bizprofile:<waId>`; profile fields include business name, VAT answer and optional trade. |
| Quotes and invoices | `src/lib/bizLedger.js` | `USERS_KV` key `ledger:<waId>`; contains sequential QUO/INV numbers, document content, customer, total, date and paid flag. |
| Active quote/trades interview | `src/whatsapp/sessionEngine.js` + `src/lib/ruleBookEngine.js` + `src/lib/ruleBookRegistry.js` | WhatsApp session `flow` / Rule Book checkpoint. |
| Approval record | `src/lib/sentinelGate.js` via `requestApproval` / `decide` | Legacy Sentinel pending-approval and audit mechanism, distinct from Core V2 approvals. |
| Core read adapter | `src/core/adapters/businessAdministrationReadAdapter.js` (runtime registration) | Read-only views against existing business records; it does not replace the legacy write source of truth. |
| Core business ledger groundwork | Migrations 0067/0068 and `src/core/business/d1BusinessLedgerStateStore.js` | Separate encrypted Core business ledger state. It is not yet the authoritative store for legacy back-office writes. |

### 2.2 Actual operations and gates

| Operation | Handler / evidence | Current behaviour and control |
|---|---|---|
| Read outstanding invoices | `sessionEngine.js` back-office ledger block; Core operation `SHOW_OUTSTANDING` | Reads ledger and labels only invoices prepared through mrAI; the system explicitly cannot see external bank payments. |
| List quotes, invoices, customers | Same block; Core operations `LIST_QUOTES`, `LIST_INVOICES`, `LIST_CUSTOMERS` | Read-only views from the owner-keyed KV ledger. |
| Mark invoice paid | Core operation `MARK_INVOICE_PAID` followed by `markPaid` and `saveLedger` | This is a local bookkeeping assertion from the owner, not bank-verified payment evidence. The user-supplied statement changes the local paid flag. |
| Create quote / trades quote | Validated orchestration dispatch starts QUOTE/TRADES Rule Book; completion calls `addDoc` and `saveLedger` | Local document creation; current code catches ledger-save errors in the Rule Book completion path and can still return the Rule Book's success-looking text. This is a correctness issue to fix before write migration. |
| Create invoice | Validated `CREATE_INVOICE` operation forces the INVOICE Rule Book problem | Invoice flow uses the same KV ledger and sequential reference mechanism. The exact persistence failure path must be tested so no draft is represented as saved when storage failed. |
| Send saved quote/invoice | Core operation `SEND_DOCUMENT`; `parseSend` validates reference and recipient; `requestApproval` binds action/ref/recipient/message | Explicit approval is requested before outbound send. The approved action returns an outbound message; Worker transport delivery and outcome reconciliation require separate verification. |
| Change/reset business profile | Core operation `CLEAR_BUSINESS_PROFILE` calls `clearBizProfile` | Clears saved owner profile; requires action-specific validated operation but current path is a direct KV mutation without a Core typed execution/receipt record. |
| Save business profile | Quote/trades Rule Book completion calls `saveBizProfile` | Business name/VAT/trade saved to owner-keyed KV; failure is caught and logged, while the quote flow may still return its main response. |

### 2.3 Back-office security and correctness findings

- **Owner scope is WhatsApp actor scope, not organisation scope.** Both profile and ledger use `waId`; there is no built-in multi-business portfolio, branch, legal-entity or delegated manager scope in these legacy keys.
- **Core read-only adapter and legacy writes are separate.** The read adapter must not be described as a full back-office migration.
- **Core validated operation is not yet a universal execution transaction.** The legacy session engine still loads, mutates and saves the KV ledger directly.
- **Sentinel and Core approval systems are distinct.** Never consume a Sentinel approval as a Core approval or treat a Core approval as permission for a legacy operation unless an explicit, tested bridge binds them.
- **Mark-paid is not payment verification.** It is a user-declared ledger status. Reports and UI must preserve that distinction.
- **Save failure handling needs correction.** Quote/invoice completion and business profile persistence can catch write failures and continue with success-looking output. Before enabling Core writes, return a truthful pending/error outcome and persist a durable operation record.
- **Send delivery needs a provider receipt.** Approval and an outbound request are not proof the recipient received or opened a document. Preserve send attempt, provider message ID, delivery status and uncertain outcome separately.
- **No shared business authority yet.** An owner may need to delegate to a manager or bookkeeper, but the legacy KV keys do not represent a scoped membership, legal entity, business unit, team or permission grant.

### 2.4 Required back-office migration tests

- KV read/write failure at each quote, invoice, profile and paid-status mutation; no success-looking response on failed persistence.
- Concurrent quote/invoice creation and sequential reference allocation.
- Duplicate inbound event and replay after uncertain KV/provider result.
- Approval expiry, rejection, replay, voice approval rejection and exact recipient/content mismatch.
- Document-send provider acceptance followed by timeout; reconcile before retry.
- Owner with multiple businesses/branches and manager/bookkeeper roles; cross-business denial.
- Revocation while a prepared action is waiting for approval.
- Ledger history retention, export, deletion and migration from KV to encrypted Core state without lost document references.
- Distinguish owner-declared paid status from bank/payment-provider-confirmed evidence.

Relevant existing test families include `tests/biz-ledger.test.js`, `tests/biz-profile.test.js`, `tests/quote-rulebook.test.js`, `tests/trades-rulebook.test.js`, `tests/sentinel-approval.test.js`, `tests/core-v2-business-administration-read-adapter.test.js` and Core organization/authority-store tests. Confirm exact assertions and add missing failure/replay coverage before migration.

## 3. Prioritised implementation work from this trace

### P0 — preserve truth and eliminate false success
1. Fix quote/invoice ledger save errors so completion is not reported when persistence failed.
2. Fix business profile save errors so the response distinguishes a saved quote from an unsaved profile update.
3. Ensure outbound document send has provider message identity, delivery/uncertain state and reconciliation; approval alone is not completion.
4. Ensure paid marking remains clearly owner-declared and cannot be confused with verified bank settlement.

### P1 — establish one durable state transition contract
1. Map every legacy employment KV field and Core journey field to a canonical candidate journey snapshot.
2. Define phone-to-actor identity continuity and account/number-change recovery.
3. Build an explicit read/compare/import/reconcile bridge before any legacy state is retired.
4. For back office, map KV profile and ledger to organisation/legal-entity/business resource IDs; never assume one WhatsApp actor equals one business.
5. Bind approval consumption to the same resource/action/payload contract used by deterministic execution.

### P2 — controlled vertical cutover
1. Run legacy and Core in a disposable parity harness, not as dual writers in production.
2. Test interrupted journeys, parked work, duplicate events, uncertain provider outcomes, consent revocation and cross-tenant denial.
3. Migrate a single operation at a time with a reviewed source-of-truth switch and rollback/reconciliation plan.
4. Keep all remaining legacy features reachable until their exact Core adapter, state continuity, approval and provider parity is demonstrated.

## 4. Release boundary

This trace is documentation-only. It does not modify candidate records, business ledgers, approval state, migrations, credentials, provider access, production routing, deployments or PR merge status. The Core V2 production cutover remains blocked pending full service parity and fresh CI/security review.
