# mrAI vertical execution trace — employment, food, Google, business and projects

**Reviewed branch:** `core2-final-selection-contract-ci`  
**Review basis:** source inspection at the current branch head, not a production test.  
**Status:** documentation-only. No runtime, database, provider, credential or production changes.

## What this review establishes

This pass follows five important areas beyond the feature catalogue. It separates the existing WhatsApp service path from the newer Core 2.0 task runtime. A source file or unit test is not proof that the whole customer journey is live.

### 1. Employment: CV and job applications

**Existing execution path**
- The Worker creates `WhatsAppSessionEngine` for incoming WhatsApp messages (`src/worker.js`, around line 1416).
- The session engine creates `EmploymentJourneyEngine` with `LeverApplicationAdapter` (`src/whatsapp/sessionEngine.js`, around lines 148–152).
- The Core employment task adapter accepts `JOB_SEEKING` and `CV_REQUEST`, plus correction handling in its implementation. It prepares/saves a candidate profile through Core-owned task/journey state; it does not expose direct application submission (`src/core/adapters/employmentTaskAdapter.js`).
- The Lever adapter submits only when vacancy metadata identifies Lever and the correct employer-issued API credential is available. Otherwise it returns an external-application-required result or a not-configured result (`src/employment/leverApplicationAdapter.js`, `apiKeyForVacancy`, `submitApplication`).
- The Lever adapter explicitly treats a network outcome with unknown acceptance as uncertain and does not automatically retry because the endpoint does not document an idempotency key. It requires a confirmed provider receipt before reporting a submitted application.

**State and safeguards**
- Candidate profile access and approved CV/application snapshots have dedicated modules and migrations; confirm the exact per-action authority at the session and application service boundary before widening access.
- A tailored CV must be explicitly approved for the exact application before Lever submission (`src/employment/leverApplicationAdapter.js`, around line 249).
- Upload outcomes can be uncertain and are disclosed; application receipt absence is not reported as success.

**Evidence found**
- Test: `tests/employment-resume-lever-e2e.test.js` — WhatsApp CV download, private KV storage, Lever file upload and confirmed application receipt.
- Additional tests include `tests/employment-phase-one.test.js`, `tests/employment-matching.test.js`, `tests/employment-vacancy-feed.test.js`, `tests/employment-candidate-access.test.js` and `tests/core-v2-employment-task-adapter.test.js`.

**Limit**
- Lever is not a universal job-application connection. It needs employer-side credentials and vacancy-specific Lever metadata. Other application destinations require their own authorised path or the candidate must apply externally.
- The Core adapter is not the full application-lodging engine. Do not claim all candidate applications are submitted by mrAI.

### 2. Food ordering, payment and courier fulfilment

**Existing execution path**
- WhatsApp food ordering and checkout still run through `WhatsAppSessionEngine`. The session engine creates the Paystack gateway and enters the public restaurant discovery path only after a grounded `FOOD_GROCERY_ORDER` interpretation.
- The Core public click-and-collect adapter is explicitly limited to discovery and preparation. Its own contract says it does not submit orders, take payment or expose browser credentials (`src/core/adapters/publicClickCollectTaskAdapter.js`).
- Paystack webhook handling is in the production Worker. It calls `settleVerifiedFoodOrder` for signed webhook settlement and a separate operator-recovery path (`src/worker.js`, around lines 3987 and 4386).
- Settlement checks the saved payment reference, ZAR currency, exact order amount, provider transaction ID and event ID. A split mismatch is recorded and quarantined; fulfilment does not start.
- Courier fulfilment begins only after durable payment and split verification. Courier retry is guarded; exhausted attempts require human reconciliation (`src/commerce/foodPaymentSettlement.js`).
- Refunds have a separate approval/review process: requester and reviewer must differ; provider submission can be marked uncertain and reconciled (`src/commerce/foodRefunds.js`).

**Evidence found**
- Tests: `tests/foodPaymentSettlement.test.js` covers operator recovery/webhook convergence, split mismatch quarantine, duplicate recovery, transaction-vs-event identity, conflicting transactions and safe courier retry.
- Additional tests: `tests/foodCheckout.test.js`, `tests/foodPricing.test.js`, `tests/foodRefunds.test.js`, `tests/foodSettlementReconciliation.test.js`.

**Limits**
- Core food adapter is not full food fulfilment.
- Merchant availability, menu correctness, acceptance, courier coverage, actual payment settlement and successful delivery are separate facts. Unit tests do not establish that a merchant or courier is currently connected or accepting orders.
- Live end-to-end customer proof and production provider verification were not established in this source review.

### 3. Google Workspace

**Existing execution path**
- `WhatsAppSessionEngine` creates the universal execution runtime (`src/whatsapp/sessionEngine.js`, around line 127).
- The execution runtime registers Google only when the required OAuth client, redirect and encryption settings exist (`src/execution/runtime.js`).
- Google OAuth requests capability-specific scopes, stores requested scopes with the OAuth state, verifies granted scopes and encrypts tokens. Each operation checks that the connected account actually granted the required scope (`src/integrations/googleWorkspace.js`).
- Read-only Gmail/Drive/Calendar operations are distinct from write operations.
- Write actions are prepared into a preview and typed operation. The execution layer uses an action-specific approval/ledger path; the WhatsApp flows wait for explicit approval before sending email, creating Calendar events or creating Docs/Drive files. The Google tests exercise these boundaries.
- After writes, the adapter verifies the resulting provider object where supported. For example, the tests verify Gmail send by reading the resulting message and Calendar creation by fetching the created event. Docs content writes can return an unknown content-write status and require reconciliation rather than a false success.

**Evidence found**
- `tests/google-workspace.test.js` includes OAuth scope checks, read-only operations, Gmail send preview/approval/verification, Calendar create approval/verification, Docs/Drive writes, and rejection of unapproved raw Google write requests.

**Limits**
- This is a real connector implementation in source, conditional on correct secrets, OAuth grants, account connection and provider response. This review did not inspect live account state or execute a real Google write.
- User-level consent to connect an account is separate from approval of each consequential write. Do not conflate them.
- No claim is made that every Google capability is enabled for every user.

### 4. Business back office

**Existing execution path**
- The older WhatsApp session engine imports and calls the business profile and ledger stores, quote/trade Rule Books, and action-specific `requestApproval` flow for sending saved documents (`src/whatsapp/sessionEngine.js`, around lines 49–50 and 5216–5310).
- Business profile and ledger data are stored in owner-scoped KV through `src/lib/bizProfile.js` and `src/lib/bizLedger.js`.
- The Core business back-office adapter is read-only. It supports views such as quote lists, invoice lists, customers and outstanding invoices. Its contract explicitly disables quote/invoice creation, payment marking, document sending and profile changes until typed preparation, approval and execution contracts exist (`src/core/adapters/businessBackOfficeReadAdapter.js`).

**Evidence found**
- Existing legacy flow is invoked by the WhatsApp session engine; it is not merely an orphaned library.
- `tests/biz-ledger-storage.test.js` and related session/Rule Book tests cover parts of the legacy path.
- Core read adapter has its own tests.

**Limits**
- Core has not taken ownership of business write operations or legacy KV state. The newer Core adapter is not a replacement for the existing quote/invoice service.
- Marking an invoice paid is an owner-declared record, not proof that money reached a bank account. No accounting-grade bank reconciliation, VAT/tax engine or payroll capability is established here.

### 5. Projects and project operating system

**Existing building blocks**
- `src/core/projects/projectDomain.js` implements a typed project command model covering work items, dependencies, risks, issues, decisions, change proposals, resource assignments, budget lines/baselines, schedule baselines, evidence, procurement and lifecycle transitions.
- It validates command IDs and expected versions, uses authority callbacks for workspace membership, records event history and requires independent review/evidence for specified deliverables.
- `src/core/projects/d1ProjectStore.js` encrypts project records and scopes reads/writes by owner; compare-and-swap prevents overwriting a changed version.
- Tests cover domain commands, authority checks, dependency cycles, versioning, evidence-based completion, independent review, approved budgets and resource release.

**Limits**
- These modules are project-engine foundations, not proof of a complete WhatsApp-operated project-management product.
- The Worker does not instantiate `createCoreV2Runtime`; the project domain/store are not shown by this review to be the default production WhatsApp execution owner.
- Resource assignment is project/workspace scoped. It does not prove organisation-wide resource capacity planning, automatic levelling, a working-day calendar or live integration with specialist construction/engineering systems.
- No customer-proven project workflow or production rollout is established.

## Cross-cutting conclusion

| Area | Existing path | Core 2.0 status | Provider/live proof |
|---|---|---|---|
| Employment | WhatsApp session + employment journey | Candidate/CV task adapter; application submission remains outside it | Lever requires vacancy metadata and employer credential; no universal coverage |
| Food | WhatsApp session + Paystack webhook + courier fulfilment | Discovery/preparation only | Payment/courier safeguards exist in source; current live merchant/courier proof not established |
| Google | WhatsApp session + universal execution runtime | Connected execution service, separate from Core 2.0 task runtime | Conditional on OAuth/secrets/grants; no live write performed in this audit |
| Business | WhatsApp session + KV ledger/profile + Rule Books | Read-only Core adapter | Legacy flow invoked; Core write migration incomplete |
| Projects | Core project domain/store and related services | Project engine foundations | Worker/Core runtime cutover and customer proof not established |

## Required next audit work

1. Inspect each feature's actual handler, store, approval boundary, provider and recovery logic. The catalogue's declared source/test names are only starting points.
2. Verify the exact Worker ingress and actor identity for every consequential action.
3. Run focused tests on the current branch head, not on an older commit. Then run integration and end-to-end tests with provider sandboxes where available.
4. Check current CI and deployment state separately. No production deployment is authorised by this review.
5. Reconcile the legacy and Core storage owners before any migration or cutover.
6. Test real customer scenarios against the strongest incumbents before selecting a commercial beachhead.

**Release decision:** no Core-only cutover, no merge and no production deployment on the basis of this source review.
