# Core 2.0 single-gate migration and feature-preservation matrix

## Target contract

Core 2.0 is the only selector of what a free-form WhatsApp message means. It returns a validated, evidence-grounded interpretation envelope. Deterministic code then validates the selected intent, owner, state, permissions, approval and provider evidence before invoking an existing feature handler.

Core 2.0 does **not** replace feature implementations. Existing handlers, provider adapters, state machines, payment controls, recovery and user-visible behaviour must remain until their Core-owned replacements have passed parity tests. A capability catalogue entry is not proof that an adapter is active or a provider is live.

Provider-native buttons, locations, audio, documents and images are typed events, not free text. They must enter through Core's typed inbound coordinator and an explicit deterministic modality adapter. They must not be flattened into a phrase route or allowed to mutate a journey before the typed event boundary accepts them.

## Current production truth

- The authenticated WhatsApp Worker imports interpretWhatsAppWithCore as its default natural-language classifier.
- The Worker still orchestrates the request through WhatsAppSessionEngine, direct employment handlers and direct Google handlers. It does **not** import or call createCoreV2Runtime.
- src/core/runtime.js currently composes employment, public food discovery and public retail discovery adapters. It is not wired to the Worker. It disables capabilities without an actual adapter when it is composed.
- src/core/transport/typedInboundCoordinator.js and src/core/transport/inboundEnvelope.js exist, but the Worker does not yet use them for production buttons, locations, audio, documents or images.
- The Worker still stores document uploads and processes restaurant menu images before the text intent interpretation. These are real pre-Core modality paths and must be moved behind Core-owned modality adapters without losing secure storage or existing document/menu workflows.
- A numeric selection from saved Google Drive/Gmail results is currently exempted from the ordinary Core classification call. It is state-bound, but still needs a Core-owned answer contract before the exemption can be retired.
- Voice notes are transcribed before the resulting text is classified. Transcription is preprocessing; the resulting user request must remain subject to Core.
- PR #286 gates a set of employment lifecycle controls on Core-authorised JOB_SEEKING operations. It is a focused improvement, not the full ingress cutover.

## Feature-preservation matrix

| Existing feature family | Existing implementation to preserve | Core 2.0 position | Cutover requirement |
|---|---|---|---|
| Candidate profiles, onboarding and CVs | jobOnboarding.js, journeyEngine.js, cvBuilder.js, PDF/DOCX renderers, resume storage, application-pack handlers | Employment task adapter exists; Worker still uses legacy handlers | Preserve every interview step, CV review/edit, private file, correction, reapply and candidate consent path; move each route to typed adapter ownership |
| Vacancy discovery and applications | Vacancy feeds, source registry, matching, application packs, Lever adapter, application disclosure and status tracking | Employment adapter exists but does not cover the complete live Worker journey | Keep source/licence checks, vacancy verification, exact application references, per-application approval and no false submission claims |
| Food and restaurant discovery | Restaurant intent, menus, catalogue extraction, KFC branch resolution and public click-and-collect | Core public food discovery adapter is preparation-only; not a complete order adapter | Preserve menu/catalogue, branch, cart, pricing, courier quote, checkout, order fulfilment and blocked-operation recovery |
| Food payments and refunds | Paystack/PayFast, settlement, refund, reconciliation and inbound action ledger | No complete Core payment/food-order adapter | Preserve idempotency, verified payment evidence, refund state, courier settlement and duplicate protection |
| Retail and marketplace | Commerce aggregator, catalogue extraction, buy/sell listing flows | Public retail discovery adapter only; not a complete marketplace capability | Preserve seller/buyer flows, listings, availability and safe checkout boundaries |
| Google Workspace | OAuth, Drive, Docs, Gmail, Calendar, drafts and selected-message actions | Core intents exist; no production Core capability adapter | Preserve account ownership, OAuth, file/message references, read/write distinction and action-specific approval |
| Education and school admissions | Education domain, encrypted D1 store, guardian/learner/student profiles and application contracts | EDUCATION_APPLICATION intent and persistence foundation exist; no live Worker adapter | Add parent/guardian authority, child-specific records, admissions, placement, bursaries, NSFAS, training and tertiary lifecycle without claiming submissions prematurely |
| Government and public-service navigation | Destination registry, Rule Books, official guidance and submission-channel adapters | Core intents/catalogue exist; no complete Core service adapter | Preserve official-source links, preparation steps, appeals, references and provider status; do not invent outcomes |
| Business profiles, quotes and invoices | Business agent, profile, ledger, quote and trades Rule Books | Core intent mappings exist; no production Core adapter | Preserve customer records, calculations, invoice/quote drafts, owner permissions and approval before external sending |
| Trades and service providers | Trades intent, quote preparation and provider discovery modules | Intent exists; no complete Core adapter | Preserve trade matching, quote preparation, provider identity and honest unavailable states |
| Transport, courier and travel | Transport aggregator, multi-stop journeys, courier adapters, flight/check-in/disruption modules | Core intents exist; no production Core adapter | Preserve origin/destination, quote, booking, driver/provider status, cancellation and uncertain-outcome recovery |
| Payments and financial rails | Paystack, PayFast, PayShap, ledger and execution service | Core MONEY_PAYMENTS intent exists; no complete Core adapter | Keep payment credentials out of chat, validate amount/recipient, require action-specific approval and reconcile provider evidence |
| Voice, documents and images | Voice transcription, CV/document intake, menu-image extraction and private storage | Typed Core envelope exists but is not wired into production ingress | Move typed events behind Core modality adapters; preserve file validation, encryption, Vault ownership and existing workflows |
| WhatsApp transport and safety | Meta/Green-API authentication, dedupe, sender fencing, side-effect ledger, recovery, typing, UI and outbound delivery | Existing Worker remains authoritative | Preserve authentication, idempotency, sender locks, fencing, replay safety, delivery tracking and recovery through cutover |
| Personal/business agents and network | Personal Agent, Passport DO, self-awareness, MCP/A2A, browser automation and scheduled jobs | Catalogue records exist; no general Core adapter | Preserve their permissions, account ownership, schedules, rate limits and side-effect boundaries |

## Confirmed remaining entry-path risks

1. **Document upload:** Worker validates, stores and updates profile/session state before the natural-language interpretation stage. Move this to a Core DOCUMENT modality adapter.
2. **Restaurant menu image:** Worker extracts menu text before Core interpretation. Move this to a Core IMAGE modality adapter tied to the active restaurant-menu setup state.
3. **Buttons and locations:** Provider payloads are parsed separately and skip the free-text interpreter. Route them through Core typed-event coordination and state-bound adapters.
4. **Saved Google numeric selection:** A numeric message matching stored Drive/Gmail results skips Core. Add a choice answer contract bound to the exact displayed result set, then remove the bypass.
5. **Session controls:** Several legacy session branches still parse controls such as cancel/resume from raw text. Each must be represented as a validated Core task or an exact active-journey answer/control contract. No generic YES/CANCEL may be reused across unrelated actions.
6. **Legacy heavyweight guide:** Its production wrapper requires the matching Core classification and a validated destination ID for a new guide. Retain deterministic guide content and remove any remaining raw-text control exceptions as part of the task-control migration.
7. **Direct Worker dispatch:** Employment and Google handlers still run in the Worker after interpretation. Each route must consume the exact Core intent/operation and evidence; no second raw-text classifier may select it.

## Required release gates

- Every free-form text event is interpreted once by Core 2.0; model failure, malformed output, low confidence, unsupported intent or missing evidence fails closed without state mutation or side effects.
- Every provider-native event is accepted by the Core typed-event coordinator and a registered modality adapter.
- Every preserved feature has a named deterministic adapter, explicit supported-intent allowlist, state-ownership contract and reconciliation path.
- Legacy KV, D1, Durable Object, queue, basket, order, payment, application and approval state has a reviewed source-of-truth and conflict-safe migration/continuity plan.
- Every action-specific approval remains bound to the exact user, action, destination, application/order reference and state version. No generic YES is reusable.
- Regression tests cover every row above, interruptions, multi-intent requests, retries, duplicate webhooks, provider uncertainty, wrong/stale approvals and Core unavailability.
- Full tests, migration rehearsal, Worker dry-run, security review and live canary pass on one exact commit.
- Do not delete old handlers or cut over production until their Core adapters pass feature parity. Do not claim a capability is live merely because its intent or catalogue entry exists.

## Immediate sequence

1. Complete the typed inbound inventory and define exact Core event contracts for buttons, locations, audio, documents and images.
2. Move pre-Core document/menu-image writes behind typed modality adapters, preserving the current storage and validation behaviour.
3. Remove the saved-Google numeric-selection exemption by adding a result-set-bound Core answer contract.
4. Finish gating every legacy session control and every direct Worker domain dispatch on exact Core intent/operation evidence.
5. Implement and parity-test deterministic adapters by feature family; do not enable incomplete capabilities.
6. Reconcile legacy state and only then propose the Worker ingress cutover.
