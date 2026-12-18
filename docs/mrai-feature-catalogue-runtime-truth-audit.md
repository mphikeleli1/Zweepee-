# mrAI Feature Catalogue and Runtime Truth Audit
**Audited branch head:** `eee7b7a15d79451248ff09994c746e761332c84c`  
**Scope:** feature catalogue semantics, capability mapping, runtime adapter registration and production Worker handoff.  
**Status:** documentation-only audit; no runtime or production changes.

## Executive finding

The repository now has a useful distinction between *preserved product scope*, *capability classification*, *deterministic runtime adapters* and *production routing*. These are separate layers and must not be reported as one implementation status.

The feature catalogue explicitly says its entries preserve capabilities and are not claims of live provider access. Every catalogue entry is created with:
- `availability: NOT_YET_VERIFIED`
- `migrationStatus: NOT_STARTED`
- an approval default of `ACTION_SPECIFIC_WHEN_WRITING`
- a phase scope default of `PHASE_1_OR_LATER`

That is an honest inventory baseline. It is not a progress tracker by itself: the entries remain at these defaults unless another mechanism updates or overlays them. The runtime independently builds the effective capability registry from actual adapters.

## 1. Four distinct truth layers

| Layer | Source | What it proves | What it does not prove |
|---|---|---|---|
| Product preservation | `src/core/planning/featureCatalog.js` | Feature IDs, names, canonical intents, source modules, regression-test references and intended approval default | That code is reachable, tested end-to-end, enabled or live |
| Intent-to-domain classification | `src/core/planning/capabilityRegistry.js` | Every canonical Core intent maps to a capability ID; descriptors collect associated feature IDs and heavyweight vertical IDs | That the capability has an adapter or provider |
| Runtime executability | `src/core/runtime.js` | A capability is usable by Core's task/journey planner only when a deterministic adapter is registered with a valid intent allowlist | That the production Worker routes traffic through this runtime |
| Production reachability | `src/worker.js` | Actual inbound and machine-event routes, handler composition and existing legacy execution paths | That a capability is Core-only or has completed migration parity |

## 2. Runtime adapter truth at this head

The Core runtime builds five registration keys from four concrete adapter instances:

| Capability registration | Adapter | What it actually does |
|---|---|---|
| `employment.candidate` | Employment task adapter | Candidate-facing employment onboarding/task lifecycle |
| `employment.cv` | Same employment adapter | CV-related task lifecycle; not an independent adapter implementation |
| `commerce.food` | Public click-and-collect task adapter | Public food discovery / click-and-collect preparation contract; not full merchant checkout, courier, payment or settlement |
| `commerce.retail` | Public click-and-collect task adapter | Retail discovery / preparation contract; not full retail purchase fulfilment |
| `business.administration` | Business back-office read adapter | Owner-scoped read-only business views against existing legacy records |

The runtime then constructs an effective capability registry:
- if a task adapter exists and has a non-empty supported-intent allowlist, that domain is marked `PREPARATION_ONLY`;
- if no adapter supports the domain, it is marked `DISABLED`;
- the registry is built before planning so the planner cannot persist tasks for disabled domains.

This is deliberately stricter than a feature catalogue entry or a destination declaration.

**Important precision:** five registration keys do not mean five independent vertical implementations. Employment CV and employment candidate share one adapter; food and retail share one generic public click-and-collect adapter; business administration is read-only.

## 3. Production Worker is still a separate orchestration path

At this head, `src/worker.js`:
1. imports `interpretWhatsAppWithCore` as a compatibility bridge;
2. creates `new WhatsAppSessionEngine(...)` for the WhatsApp session;
3. builds the Core interpretation input and classifies the incoming natural-language message;
4. attaches the validated interpretation to the legacy session engine as `_lastAiInterpretation`;
5. ultimately calls `sessionEngine.handleIncomingMessage(...)`.

The Worker does **not** import or instantiate `createCoreV2Runtime`. Therefore the production WhatsApp path is still a Core interpretation gate followed by the legacy session engine, not the Core V2 task/journey runtime.

There are multiple Worker call sites into the session engine, including saved-session resume and the ordinary continuation. This is why the audit must trace both dispatch call sites and every early-return branch; a single successful AI classification does not prove every route is centrally executed by Core.

The Worker source also contains a comment that deterministic phrase shortcuts remain available when no journey is active. The current design target is stronger: natural language must always be interpreted by the universal AI gate, and deterministic code may validate details or execute an already validated typed operation, but must not independently choose a service from raw phrases. Each remaining phrase-based shortcut must be located, classified as harmless validation or actual routing, and removed or brought behind the validated envelope.

## 4. Destination registry and Rule Books are different again

### Destination registry

`src/lib/destinationRegistry.js` declares 31 discoverable destinations. The file's own contract says this is a discovery catalogue, not proof of provider connection or transaction completion.

Each destination carries a capability and provider-status declaration. Examples:
- SASSA, SARS, CIPC, CCMA, municipal services, legal and health directories are preparation-only / not connected.
- NSFAS has an executable local Rule Book declaration but explicitly no external submission.
- Employment declares feed verification requirements.
- Grocery declares a live catalogue requirement, not a blanket order/payment guarantee.
- QUOTE, TRADES and ACCOMMODATION identify deterministic Rule Book paths, not external filing or provider submission.

The resolver `resolveDestination(input)` is deterministic keyword scoring. It must not be confused with the universal natural-language classifier. It can remain a post-classification catalogue lookup only where the validated intent and policy explicitly permit that lookup. It must never become an alternate raw-text intent gate.

### Rule Book registry

`src/lib/ruleBookRegistry.js` imports exactly five flow modules:
- NSFAS
- QUOTE
- TRADES
- HOME_AFFAIRS
- ACCOMMODATION

The registry proves these five deterministic flow modules are registered. It does not prove that all 31 destinations have executable flows, or that a registered flow submits information to an external authority.

## 5. Specific mismatches and migration risks to track

| Finding | Why it matters | Required action |
|---|---|---|
| Catalogue entries default to `NOT_STARTED` / `NOT_YET_VERIFIED` | This is safe but cannot show nuanced migration progress on its own | Add a generated audit report or explicit reviewed status source; never hand-edit statuses to imply live functionality |
| One adapter can be registered under multiple capability IDs | Counts can overstate implementation breadth | Report unique adapter implementations separately from registration keys and capability domains |
| Generic click-and-collect adapter is registered as food and retail | Discovery/selection must not be mistaken for full vertical parity | Keep checkout, payment, delivery, refund and fulfilment status separate |
| Business administration adapter is read-only | Existing back-office write paths remain in the legacy engine | Preserve current service; migrate write preparation, approval, execution, receipt and reconciliation as a separate vertical slice |
| Production Worker does not instantiate Core V2 runtime | Core's disabled-domain registry is not yet the production gate | Do not cut over until every existing service has adapter parity and durable state/approval/recovery continuity |
| Worker still calls legacy session engine after classification | Legacy state machine still owns many active workflows | Complete handler/state map and remove raw-text route ownership without breaking parked journeys |
| Worker comments acknowledge phrase shortcuts | The universal natural-language gate is not yet proven exclusive | Inventory every phrase branch and distinguish data validation from destination selection/authorization |
| Destination keyword resolver exists alongside AI classification | A second routing path could reappear accidentally | Make its allowed downstream role explicit and test that it cannot override validated Core intent |
| Five Rule Books cover only selected verticals | Catalogue breadth exceeds deterministic flow breadth | Maintain a gap register for each destination and each real service outcome |
| Provider callbacks and scheduled tasks are separate ingress | They must not be forced through human natural-language interpretation | Give them typed, authenticated, idempotent machine-event contracts with equivalent resource authority and audit |

## 6. Required feature-level status model

For every one of the 59 canonical feature entries, track these as independent fields rather than one green/red status:

1. `catalogued` — preserved in the canonical feature catalogue.
2. `source_traced` — exact production call sites and source-of-truth records inspected.
3. `legacy_live` — whether a real legacy route is reachable in production and under what controls.
4. `core_adapter` — deterministic adapter exists, with exact supported-intent allowlist.
5. `state_parity` — legacy active, parked, interrupted and completed state can be restored without loss.
6. `approval_parity` — action-specific approval binds the exact actor/principal, resource, target, payload and policy version.
7. `provider_verified` — credentials/scopes and provider operation independently verified.
8. `receipt_reconciliation` — external receipt and uncertain outcomes can be reconciled without blind replay.
9. `failure_tests` — interruption, duplicate, timeout, revocation, partial failure and recovery tests exist.
10. `production_cutover` — explicit owner-approved release state; never inferred from tests or adapter registration.

Use evidence references (file/function/test/commit/provider proof) for every non-empty status. A missing value is `UNKNOWN`, not “not applicable” by assumption.

## 7. Next audit work

The next code-audit pass should produce the exact 59-row feature matrix directly from `CORE_V2_FEATURE_CATALOG`, preserving each row's source modules and regression tests. For every row, add:
- Worker route and dispatch function;
- legacy handler and Rule Book (if any);
- Core capability ID and actual adapter implementation identity;
- authoritative state tables / KV keys / DO / queue / provider record;
- read/write/external side effects;
- exact approval function and payload binding;
- provider status and proof type;
- duplicate/retry/UNCERTAIN/reconciliation behaviour;
- existing success and failure tests;
- unresolved trace items.

Do not claim the 59 rows are fully audited until each one has exact source and test evidence. Do not add schema or route changes as a substitute for this inventory.

## 8. Release boundary

This is a source-truth audit only. No production traffic, credentials, provider scopes, customer records, legacy state, database migrations, deployment or merge were changed. PR #296 remains a draft migration branch pending current-head CI, security review, full parity and explicit approval.
