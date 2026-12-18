# mrAI Handler, State and Execution Ownership Matrix
**Branch:** `core2-final-selection-contract-ci`  
**Audit baseline:** `5c0e615c83168fa2929b1b9308d1e1417d98ba5f`  
**Status:** source audit / migration planning only. No runtime, schema, provider or production routing changes.

## 1. Purpose and evidence rules

This matrix connects the canonical feature catalogue and capability registry to the real Worker/session handlers, state owners, approval boundaries and provider evidence. It is deliberately conservative.

- **Verified** means the named source path or registry was inspected at this audit baseline.
- **Partial** means the family is present and its broad ownership is visible, but every branch, state transition or provider call has not yet been traced.
- **Unknown / trace required** means do not infer behaviour from a catalogue entry or a similarly named module.
- A destination being discoverable is not proof of an executable workflow.
- A deterministic Rule Book is not proof of external submission.
- A successful local preparation is not an externally confirmed outcome.
- Existing legacy services must remain preserved while migration parity is incomplete.

This is a family-level first pass, not a claim that every individual one of the 59 feature entries has been traced to every call site. The next audit pass must expand the partial rows into exact handler/function/test references.

## 2. Ingress classes — keep their contracts separate

| Ingress | Current entry / owner | Validation and authority boundary | State / recovery | Core migration status |
|---|---|---|---|---|
| WhatsApp text | Worker webhook in `src/worker.js`; Core interpretation bridge; legacy `WhatsAppSessionEngine` in `src/whatsapp/sessionEngine.js` | Durable inbound claim, sender actor binding, validated Core envelope; legacy session engine still performs much orchestration | D1 inbound event claim plus KV session and selected D1 journey checkpoints; outbound action ledger and UNCERTAIN recovery | **Partial.** Core interpretation is a bridge, not the production Core V2 dispatcher. |
| WhatsApp buttons / list selections | Worker typed interaction normalization and Core interaction input builder | Must be interpreted against the active journey's exact choice contract; no generic text/YES authority | Existing session/journey state; exact continuation path needs per-feature trace | **Partial.** Typed inputs are covered by parity work; universal adapter parity remains open. |
| WhatsApp location | Worker modality normalization and Core interaction input builder | Coordinates are data, not authority; destination/ride/order action still requires typed validation and approval | Inbound event claim; downstream domain state varies | **Partial.** |
| WhatsApp image | Worker media handling; menu extraction and document/media gates | Image caption retained with extracted menu text; non-menu image must not bypass Core; no inference that an image authorizes an action | Media/provider payload plus domain-specific menu or intake state; exact retention path varies | **Partial.** |
| WhatsApp PDF / DOC / DOCX | Worker document intake and `isCoreAuthorizedCvDocumentIntake` gate | Core authorization before storage/domain handling; no synthetic onboarding message | Storage and domain-specific candidate/document state; full lifecycle needs trace | **Partial.** |
| WhatsApp voice note | Worker transcription path (`transcribeVoiceNote`) then text interpretation | Transcription is untrusted input; transcribed “yes” cannot replace an exact approval contract | Provider media + inbound event; transcript persistence/retention requires per-path review | **Partial.** |
| Provider callbacks (payments, courier, WhatsApp status, etc.) | Dedicated authenticated callback handlers | Signature/authentication, event identity, idempotency and reconciliation; never reinterpret as user natural language | Provider event IDs, transaction/order ledgers, inbound callback dedupe | **Separate machine-event contracts.** Each callback still needs a full inventory. |
| Scheduled jobs | `src/lib/scheduledJobs.js` and Worker scheduled ingress | Deterministic schedule/run identity; no user approval implied by schedule | D1 unique run claim and summary; not a general resumable workflow graph | **Partial.** |
| MCP JSON-RPC | Authenticated Worker endpoint and MCP adapter | Bounded per-tool schema validation; bearer authentication alone is not resource authority | Tool-specific external state; offer/checkout intentionally not implemented | **Bounded machine protocol**, not free-form user chat. |
| A2A | Authenticated Worker endpoint and A2A adapter | Declared action and field validation; future consequential actions need sender identity binding and action-specific approval | External-agent operation state; full durable recovery not proven | **Bounded machine protocol**, not free-form user chat. |
| Browser / external portal fallback | `SAApiStackManager` / submission-channel declarations | No connected portal automation means no submission or claimed outcome | Preparation artefacts only unless a provider receipt exists | **Preparation-only unless independently verified.** |

## 3. Feature-family handler and state matrix

| Feature family / canonical scope | Actual handler or module evidence | Current state owner / durable source | External effects and approval | Current migration assessment |
|---|---|---|---|---|
| Personal identity, onboarding, profile | Worker + `WhatsAppSessionEngine`; onboarding and profile modules; privacy erasure module | WhatsApp session KV; user/profile stores; account-erasure workflow records | Profile changes and account deletion are consequential; exact Core typed-action parity required | **Partial.** Core has profile/account intents; full profile write adapter and all erasure recovery paths need trace. |
| Employment candidate onboarding and CV | `src/employment/jobOnboarding.js`, `journeyEngine.js`, `cvBuilder.js`, `cvProfileExtraction.js`, `cvPdf.js`, `cvDocx.js`; Worker and session engine compose these | Candidate records and employment journey persistence; selected universal journey checkpoint in D1; session KV cache | Candidate-declared data, CV generation and document storage; no employer engagement in Phase 1; exact write and consent boundaries required | **Partial.** Candidate/CV Core adapters exist; full candidate lifecycle, role-switch interruption and document continuity need parity. |
| Vacancy discovery, matching and application preparation | `src/employment/vacancyFeeds.js`, `jobAggregator.js`, employment intelligence and application-pack modules; Worker/session composition | Vacancy source/feed records, candidate/application records, journey checkpoint and KV session | Feed access depends on source; application submission requires provider-specific credentials, explicit user action and receipt/reconciliation | **Partial.** Feeds and preparation are not equivalent to every employer application being live. |
| Food discovery and restaurant menus | Commerce aggregator, `restaurantMenus.js`, public restaurant intent/preferences; Core food discovery adapter | Menu/catalogue cache in KV and merchant/menu source data | Discovery is read-only; catalogue freshness and merchant identity must be checked | **Partial / connected only where evidence exists.** Discovery does not equal order fulfilment. |
| Food ordering, basket, pricing and checkout | Session engine plus commerce order/pricing/checkout modules; Worker payment/courier composition | Order/basket/transaction records; session KV continuation; payment and settlement ledgers | Order placement, courier booking and payment are consequential; approval, provider idempotency, webhook signature, settlement and reconciliation | **Legacy operational path with safety controls; Core migration incomplete.** Must preserve all merchant brands, not a KFC-only adapter. |
| Courier / parcel delivery | Transport/commerce aggregator and courier quote/booking adapters; Worker callbacks and recovery | Courier quote/order references and provider callback/event records; exact storage varies by adapter | Booking/cancellation require explicit approval; provider receipt and reconciliation; uncertain booking must not replay blindly | **Partial.** Quote, booking, callback and compensation paths need separate proof. |
| Passenger transport / ride booking | Transport aggregator and transport/travel modules; Worker/session composition | Session journey and provider/ride records; exact authoritative store requires trace | Booking and payment are consequential; account linking and provider permission scopes are required | **Partial / provider-dependent.** Do not infer booking from estimate or discovery. |
| Retail and product sourcing | Commerce aggregator, click-and-collect brand declarations and retail discovery modules | Product/catalogue caches and session selection state; order store needs per-provider trace | Product discovery is not purchase; checkout, payment, collection and refunds require exact action gates | **Partial.** Core retail discovery exists; end-to-end merchant parity not established. |
| Business back office — profiles and ledger reads | Legacy business profile/ledger modules; Core read-only `business.administration` adapter | Existing `USERS_KV` business records; separate encrypted Core business ledger groundwork is not yet the legacy source of truth | Read-only profile, quotes, invoices, customers and outstanding views | **Partially migrated for reads.** Existing records remain authoritative until reviewed bridge/import. |
| Business back office — quotes, invoices, paid marking, document sending, profile changes | `bizLedger.js`, `bizProfile.js`, QUOTE/TRADES Rule Books and session engine | Legacy KV ledger/profile and Rule Book/session continuation | Quote/invoice creation, mark-paid, send-document and profile reset are consequential; exact typed preparation + action-specific approval + deterministic execution + reconciliation | **Legacy service preserved; Core writes not migrated.** No write enablement until parity and failure handling pass. |
| Government and public administration (SASSA, SARS, CIPC, municipal, Home Affairs, NSFAS, etc.) | Destination registry, heavyweight guides, selected Rule Books, service-specific modules | Usually local preparation/session journey; exact durable owner differs by vertical | External submissions require real provider integration, credentials, receipt and outcome verification | **Mostly preparation/guidance.** NSFAS/Home Affairs Rule Books do not prove external submission. |
| Tenders / public procurement | `PUBLIC_TENDERS` canonical intent and public procurement capability mapping; destination/guide declarations | Prepared tender/CSD/document artefacts; authoritative external tender state not connected | Submission and supplier registration need exact portal/provider contract, approval, receipt and reconciliation | **Disabled for Core execution.** Do not treat an eTenders guide as a live submission adapter. |
| Accommodation / housing / property | ACCOMMODATION Rule Book plus destination and heavyweight guide registry | Rule Book/session state; booking/tenancy provider state varies | A guided housing dispute or rental preparation is not a property booking or tribunal filing | **Mixed preparation and local deterministic flow.** External outcomes not established. |
| Legal, labour and dispute navigation | Dispute/trust modules, legal/CCMA destination guides, specialist referral routes | Dispute records and session state; sensitive case records require purpose-scoped access | No legal advice; route to qualified practitioner/authority. Filing/contact actions need explicit authority | **Navigation/preparation/referral.** No assumption of legal representation or filing. |
| Health and professional services | Health/professional destination declarations and referral/navigation routes | Minimal referral state only unless a verified connected source exists | No diagnosis, treatment or professional judgement; consent and sensitive-data controls | **Referral/navigation only unless verified connector evidence exists.** |
| Google Workspace — Gmail, Drive, Docs, Calendar | Google OAuth/connector modules, Worker and session engine; Core interpretation bridge | OAuth token/connection records; selected Gmail/Drive results and drafts in session/journey checkpoint; Google remains authoritative for remote objects | Reads may be scoped; sending, deleting, archiving, writing or sharing require action-specific approval and exact selected target | **Partial.** Selection/intent routing exists; every operation must be audited for authority, payload hash, approval and remote reconciliation. |
| Generic work assistant / documents / knowledge | Session engine and productivity modules; Google Workspace connector | Drafts, selected files/messages and session checkpoint; remote document store authoritative | Creating/sending/sharing files is consequential; approvals must bind exact content and target | **Partial.** Not yet a universal team knowledge/workspace model. |
| Project / programme / portfolio management | Existing lightweight orchestration plan/task helpers in `intentLayer.js` and session engine | Actor/session-oriented pending orchestration; no first-class Core project aggregate found in this audit | Assignment, budget, procurement, schedule baseline, change control and approvals need organisation/resource authority | **Not a complete project OS.** Requires first-class project/programme/portfolio domain, durable workflow and shared work model. |
| Organisation, teams, departments and delegated authority | Migrations 0067/0068 and D1 organization/authority/business ledger stores | Core organisation/membership/grant tables; separate actor-owned legacy services remain | Store-level checks exist, but every operation path is not yet enforced through a universal resource policy decision | **Foundation only.** No full invitations, cross-unit memberships, shared queues or universal resource hierarchy. |
| Payments, refunds and settlements | Paystack/PayFast gateways, food settlement/refund/reconciliation modules, Worker callbacks | Payment transaction and settlement ledgers; provider callback event IDs | Signature verification, transaction identity, split checks, refund/settlement reconciliation and UNCERTAIN handling | **Specific food/payment vertical controls exist.** Not a universal finance/workflow ledger. |
| Marketplace, P2P and external agents | P2P/A2A commerce engines, matching/discovery, MCP/A2A Worker routes | Offer/negotiation and agent-specific state; some capabilities deliberately stubbed | Offer registration/checkout are not implemented; consequential actions require identity binding, approval and idempotency | **Bounded protocols / partial.** No unrestricted agent execution. |
| Trust, abuse, disputes and account erasure | Scam prevention, anti-abuse, dispute and privacy modules | Domain-specific records and session state; full retention map requires trace | Sensitive actions require least privilege, audit and escalation; erasure must reconcile across data stores | **Partial.** Cross-domain deletion and audit evidence need end-to-end proof. |
| Scheduled reminders and recurring work | `scheduledJobs.js` and Worker scheduled ingress | D1 run-key claim and summary; domain records remain source of truth | A schedule is not approval; consequential execution must re-check current authority and action state | **Basic scheduler, not durable project workflow engine.** |
| Voice calling / outbound communications | Voice transcription and KrosAI outbound call modules; Worker ingress | Call provider records and communication/session state; exact retention and callback mapping required | Outbound call/message requires consent, purpose, identity and action-specific policy | **Partial / separate provider audit required.** |

## 4. Canonical registries — what they do and do not prove

| Registry / catalogue | Verified role | Does not prove |
|---|---|---|
| `src/core/planning/featureCatalog.js` | Canonical Core feature-preservation catalogue; 59 entries at this audit baseline per companion inventory | A feature is not necessarily implemented, enabled or live. |
| `src/core/planning/capabilityRegistry.js` | Maps every canonical Core intent to a capability domain; descriptors begin PREPARATION_ONLY unless explicitly overridden; links feature and heavyweight vertical metadata | It is not a provider registry, execution adapter or runtime enable switch. |
| `src/lib/destinationRegistry.js` | 31 destination declarations with labels, keyword discovery, declared capability/provider status | Keyword resolution is not Core authorization or provider execution. Its resolver is deterministic catalogue lookup, not the universal natural-language gate. |
| `src/lib/ruleBookRegistry.js` | Exactly five executable deterministic Rule Book modules at this baseline: NSFAS, QUOTE, TRADES, HOME_AFFAIRS, ACCOMMODATION | Does not prove external submission or that all destinations have executable flows. |
| Core runtime registration | Five built-in deterministic registrations were asserted by regression coverage: employment candidate, employment CV, food discovery, retail discovery and read-only business back office | Does not equal all capability domains; remaining capability domains stay disabled without deterministic adapters. |
| `src/worker.js` | Production WhatsApp ingress, durable claim, interpretation bridge and legacy engine composition | Does not instantiate `createCoreV2Runtime` as the production dispatcher at this baseline. |

## 5. Cross-cutting state ownership rules

1. **Domain system of record wins.** Employment candidates/applications, food orders, payment transactions, Google remote objects, business ledgers and provider booking records remain authoritative in their domain stores until a reviewed migration says otherwise.
2. **KV is not automatically durable truth.** Session KV is a working cache/continuation surface. Only explicitly checkpointed fields in D1 can be relied on for durable restoration.
3. **Core task/journey rows are not a magic import.** They do not automatically own or replace legacy session state, domain records, Durable Objects, Queues or provider ledgers.
4. **No actor-only shortcut for shared work.** A task must have an explicit owner/resource scope, visibility policy, acting principal, assignment history and approval policy. Assigning a task does not grant access to its sensitive contents.
5. **No generic approval.** Approval binds actor/principal, organisation and resource scope, action type, exact target, payload/preview hash, policy/version, expiry and one-time consumption. A changed payload requires a new approval.
6. **Provider event is not user intent.** Callback signatures, event IDs, idempotency and reconciliation remain separate from conversational interpretation.
7. **At-least-once plus dedupe and reconciliation.** Do not promise global exactly-once execution. Unknown outcomes remain UNCERTAIN until reconciled; do not blindly replay a booking, payment, submission or document send.
8. **Audit is a transaction requirement.** Grant, denial, revocation, approval consumption, execution, reconciliation and sensitive reads need correlated, tamper-evident records without dumping private payloads into logs.

## 6. Required next trace pass — exactness before migration

For each feature entry (all 59) and each ingress path, record:

- exact Worker route and function name;
- exact Core interpretation/validated-envelope contract;
- exact legacy handler and dispatch call site;
- exact session fields and checkpoint/restore behaviour;
- exact domain tables/KV/DO/Queue/provider record that owns truth;
- every read, write, external side effect and compensating action;
- actor, organisation, legal entity, unit, team, project and resource assumptions;
- approval function, approver identity, exact payload/version binding and consumption semantics;
- provider adapter, credential scopes, environment, live proof, receipt format and reconciliation path;
- retry, duplicate, timeout, cancellation, partial failure and UNCERTAIN behaviour;
- tests that prove success, failure, interruption, context switch, replay, revocation and cross-tenant isolation.

Rows stay **UNKNOWN** until code and tests support the claim. Do not infer a handler merely from an import, catalogue declaration or module name.

## 7. Architecture decisions this audit reinforces

- Keep one universal conversational interaction contract for ordinary language across text, voice, image, document, button and location. The AI interprets and proposes; deterministic Core validates and executes.
- Keep provider callbacks and authenticated MCP/A2A machine contracts distinct from human natural-language ingress, while requiring equivalent identity, resource authority, typed action and audit guarantees.
- Build the universal project engine as a first-class domain: portfolio/programme/project, work breakdown, deliverables, milestones, dependency graph, schedule and critical path, capacity, budget/commitments/actuals, procurement, quality evidence, RAID, decisions, change control, stage gates, reporting and closeout.
- Use project-type profiles (construction, academic research, marketing, engineering, public programme, etc.) to configure lifecycle, evidence and specialist controls. Do not create a separate engine per industry.
- Add shared organisation/team work ownership and resource-level policy before making tasks visible to teams. Project lead, team lead, organisation administrator and professional sign-off are different authorities.
- Prototype durable long-running orchestration and authorization with realistic failure tests before new migrations. Keep domain ledgers authoritative and use a provider-neutral workflow interface.
- Migrate one vertical slice at a time with read/write parity, state continuity, action approvals, provider reconciliation and regression tests. Only then consider production routing.

## 8. Release boundary

This document is a source-audit artefact only. It does not enable any capability, change data ownership, import legacy records, change credentials, alter provider scopes, route production traffic, merge the PR or deploy the Worker. The branch remains a draft migration branch until fresh CI, security review, complete parity and explicit owner approval.
