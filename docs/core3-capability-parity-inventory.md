# Core 3.0 capability parity inventory

Status: OPEN — inventory only; no capability in this document is certified production-ready.

This inventory compares the canonical Core 3 intent ownership manifest with the repository's existing Core 2 migration catalogue. The catalogue records preserved source modules and regression-test names, but explicitly marks features `NOT_YET_VERIFIED` and `NOT_STARTED`. Those entries are evidence of code locations to inspect, not proof that a Core 3 adapter exists or that a feature works in production.

## Capability ownership and source evidence

| Core 3 capability | Canonical intents | Existing source areas to inspect | Current Core 3 adapter status |
|---|---|---|---|
| `commerce.food` | `FOOD_GROCERY_ORDER` | restaurant discovery/menus, click-and-collect, food checkout/pricing, payment/refunds, courier adapters | NOT IMPLEMENTED |
| `commerce.retail` | `RETAIL_SHOPPING` | marketplace/catalogue, retail discovery | NOT IMPLEMENTED |
| `commerce.delivery` | `GIFT_OR_DELIVERY_TO_OTHER` | food delivery checkout, courier and transport aggregation | NOT IMPLEMENTED |
| `employment.candidate` | `JOB_SEEKING`, `APPLICATION_ANSWER_CORRECTION`, `APPLICATION_PACK_ANSWER` | candidate profile/onboarding, job matching, application packs and lodging | NOT IMPLEMENTED |
| `employment.cv` | `CV_REQUEST` | CV profile, PDF/DOCX generation, resume storage and quality checks | NOT IMPLEMENTED |
| `conversation` | `RESUME_SAVED_TASK`, `SMALL_TALK_GREETING` | WhatsApp conversation UX, saved-task/session continuity | NOT IMPLEMENTED |
| `productivity.google` | Google account, Drive, Docs, Gmail and Calendar intents | `src/integrations/gmail.js`, `src/integrations/googleWorkspace.js` | NOT IMPLEMENTED |
| `services.sa_administration` | `GOV_APPLICATION`, `NSFAS`, `SASSA`, `TAX_SARS` | SA destination navigation, application/submission channels and rule books | NOT IMPLEMENTED |
| `education.applications` | `EDUCATION_APPLICATION` | education domain and D1 education store | NOT IMPLEMENTED |
| `commerce.trades` | `TRADES_HIRE` | trades quote preparation and trades intent modules | NOT IMPLEMENTED |
| `services.legal_navigation` | `LEGAL_HELP` | safe legal destination/navigation resources; no legal advice | NOT IMPLEMENTED |
| `services.health_navigation` | `HEALTH_REFERRAL` | safe health destination/referral resources; no medical advice | NOT IMPLEMENTED |
| `travel.booking` | `TRAVEL_BOOKING` | flight search/booking preparation, check-in and disruption modules | NOT IMPLEMENTED |
| `transport.ground` | `MOVING_TRANSPORT` | ground transport aggregation, multi-stop trip management and courier modules | NOT IMPLEMENTED |
| `commerce.marketplace` | `SELL_ITEM`, `BUY_USED_ITEM` | marketplace aggregation, catalog extraction, trust and transaction modules | NOT IMPLEMENTED |
| `business.administration` | `BUSINESS_HELP` | business profiles, ledgers, quotes and invoice preparation | NOT IMPLEMENTED |
| `business.registration` | `BUSINESS_REGISTRATION` | business registration support modules; exact live submission authority must be verified | NOT IMPLEMENTED |
| `productivity.work_assistant` | `WORK_ASSISTANT` | personal/business agents, scheduled jobs, network/MCP and workflow modules | NOT IMPLEMENTED |
| `services.insurance_navigation` | `INSURANCE` | insurance navigation and provider handoff; no professional insurance advice | NOT IMPLEMENTED |
| `payments` | `MONEY_PAYMENTS` | Paystack, PayFast, PayShap, settlement, refunds and reconciliation | NOT IMPLEMENTED |
| `trust.disputes` | `COMPLAINT_DISPUTE` | disputes, anti-abuse, scam prevention, privacy and account controls | NOT IMPLEMENTED |
| `clarification` | `OTHER` | clarification-only response path; must not dispatch a domain side effect | NOT IMPLEMENTED |

## Required adapter evidence before a capability can be enabled

Each adapter must be reviewed against its actual source operations and provide:

1. A stable capability ID/version and exact canonical intent allowlist.
2. Typed input/output schemas; no raw natural-language dispatch and no model-generated executable instructions.
3. Actor authorization, product-scope policy, and explicit professional-advice restrictions.
4. Side-effect-free preparation with complete validation of required entities and missing fields.
5. Deterministic execution using the existing domain operation—not a legacy conversational router.
6. Provider idempotency and durable operation/outbox records.
7. Reconciliation for timeout, crash, duplicate, and ambiguous provider outcomes.
8. Action-specific approval for consequential writes, bound to actor, exact task hash, target, amount/recipient where relevant, and expiry.
9. Contract tests covering success, denial, invalid input, duplicate delivery, timeout, partial failure, recovery, and authorization boundaries.
10. Verified journey continuation/state migration where the capability owns an interactive journey.

## Important architectural findings

- The current Core 3 manifest is an ownership map, not an adapter registry.
- The existing Core 2 feature catalogue explicitly labels its entries `NOT_YET_VERIFIED` and `NOT_STARTED`; it cannot be treated as production parity evidence.
- Core 2's default capability registry groups Google intents under `productivity.work_assistant`, while Core 3 currently assigns them to `productivity.google`. This difference needs an explicit migration decision and tests; it must not be silently papered over.
- Several source catalogue entries contain overlapping intent ownership (for example food, transport, payments and business). Core 3 must preserve one authoritative capability owner per canonical intent and express cross-domain work as explicit task dependencies, not duplicate owners.
- The Core 3 runtime's strict coverage check should remain fail-closed. Do not register placeholder adapters, no-op successes, or generic fallbacks to satisfy it.
- The runtime's current interpreter call is text-centric. BUTTON and LOCATION currently stop for clarification, and media requires provenance. Provider-specific typed adapters and response rendering remain separate release blockers.
- No capability in this inventory is approved for production activation by virtue of being listed here.


- **Confirmed employment adapter contract mismatch:** the inspected Core 2 employment adapter exposes `start()`, `advance()`, and `reconcile()` over Core 2 task/journey stores. Core 3 requires `health()`, `authorize()`, `policy()`, side-effect-free `prepare()`, `execute()`, and `reconcile()` over Core 3's durable operation contract. It cannot be registered directly or wrapped with no-op methods; a real Core 3 employment adapter and journey bridge must be implemented.
- **Confirmed intent allowlist mismatch:** Core 3 assigns `APPLICATION_PACK_ANSWER` to `employment.candidate`, but the inspected Core 2 employment adapter's declared `supportedIntents` omits it. Application-pack advancement is selected there by journey adapter metadata. This needs an explicit Core 3 mapping and tests.

## Next implementation sequence

1. Inspect each domain source module and its existing tests to identify the smallest deterministic operation boundary.
2. Define adapter contracts and tests per capability, starting with the narrowest safe, read-only/preparation workflows.
3. Separate preparation-only, connected read-only, and consequential write operations; never mark an entire domain live because one sub-operation works.
4. Implement journey continuation and response/outbox rendering as first-class Core-owned ports.
5. Only after parity and migration evidence exists, integrate the Core 3 entry point at the production Worker ingress.
