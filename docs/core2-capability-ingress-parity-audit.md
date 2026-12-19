# Core 2.0 capability and ingress parity audit

Audit branch: `core2-final-selection-contract-ci`
Audit basis: repository source at the current Core 2.0 integration head.

## Findings

### Intent and capability coverage

- The canonical interpretation schema contains 53 intents.
- The deterministic intent-to-capability registry maps those intents to 26 capability domains.
- The runtime now has twenty built-in capability domain registrations (seventeen distinct adapter instances because candidate CV and employment share one adapter):
  - `employment.candidate` and `employment.cv` → candidate-facing employment task adapter
  - `commerce.food` and `commerce.retail` → public click-and-collect discovery adapters
  - `business.administration` → read-only back-office views plus Core-owned trades-quote draft preparation
  - `profile.personal_details` → actor-bound, read-only basic profile view
  - `conversation` → greeting plus explicit resume of one Core-owned parked journey
  - `clarification` → durable clarification prompt for validated `OTHER`; next inbound message is freshly interpreted by Core
  - `public.procurement` → source-backed tender preparation
  - `services.sa_administration` → Home Affairs, SASSA, NSFAS, SARS, municipal and generic government-service navigation guides
  - `services.legal_navigation` → legal-service navigation/intake guide only
  - `services.health_navigation` → health-regulator navigation/intake guide only
  - `business.registration` → CIPC preparation guide
  - `travel.booking` → accommodation preparation guide only
  - `services.insurance_navigation` → FSCA financial-services provider verification and complaint-preparation guide only
  - `education.applications` → school, university, TVET and post-school application preparation guide only
  - `trust.disputes` → source-backed rental housing, CCMA, subscription cancellation and general legal-support dispute preparation only
  - `productivity.work_assistant` → guided business/work intake and preparation only; external actions still require a connected deterministic adapter and action-specific approval
  - `payments` → one-question payment/bill/remittance preparation and stokvel administration guides. A configured Stitch merchant (`STITCH_CLIENT_ID`, `STITCH_CLIENT_SECRET`, `STITCH_MERCHANT_ID`, plus `EXECUTION_DATA_ENCRYPTION_KEY`) can create a hosted PayShap payment request through the universal durable execution service and Core's task/action/payload-bound approval gateway. The connector derives a stable idempotency reference bound to the payer and complete approved payload (including amount), stores no bank details, and deliberately does not advertise automatic recovery because a provider lookup contract is not implemented. This is a request for the payer to approve in their bank app, not a debit or proof of payment. Core reports the distinct `PAYMENT_REQUEST_CREATED` outcome (not `VERIFIED_SUCCESS`) and issues no payment completion evidence. The guided WhatsApp payment-preparation journey is not yet wired to automatically create this approval/action; Core's production ingress cutover remains outstanding. The existing Paystack food split checkout is now available as a Core `paystack-food:commerce:food.checkout.initialize` execution action when `PAYSTACK_SECRET_KEY`, `PAYSTACK_FOOD_COURIER_SUBACCOUNT_CODE` and `EXECUTION_DATA_ENCRYPTION_KEY` are configured. Core previews the persisted order's exact restaurant/courier/platform split, requires a task/action/payload-bound single-use approval, atomically claims initialization, persists the hosted link, and quarantines ambiguous provider or persistence outcomes. It reports `PAYMENT_LINK_CREATED`, never paid status or completion evidence. The deterministic settlement coordinator has moved to `src/core/payments/foodPaymentSettlement.js`, and exact restaurant/courier/platform split validation now lives in `src/core/payments/foodSplitEvidence.js`; the Worker imports and calls these Core-owned modules. However, the Worker still owns signed webhook authentication, event deduplication, raw payload parsing, order lookup and orchestration; Core now validates the charge-success event and exact split evidence; the settlement module is not yet invoked through Core's durable inbound-event coordinator. Courier fulfilment is called from the Worker-supplied callback. Refund lifecycle and read-only settlement-reconciliation services have also moved to `src/core/payments/foodRefunds.js` and `src/core/payments/foodSettlementReconciliation.js`; legacy commerce paths are compatibility re-exports. Worker still owns webhook signature verification, refund submission/reconciliation HTTP orchestration and provider event routing. A tested Core webhook/event-store bridge is still required before claiming end-to-end Core ownership. Paystack generic sessions/payment requests remain unimplemented; PayFast checkout remains unimplemented. No generic transfers or generic settlements are exposed.
- Therefore, 18 of 26 capability domains have a built-in adapter registration. The remaining 8 are not executable through the Core task/journey dispatcher unless an explicit adapter is supplied.
- The dispute adapter supports only the validated `COMPLAINT_DISPUTE` intent. `SAFETY_SECURITY`, dispute filing and provider-side actions remain disabled.
- A read-only `work.project-management` adapter is available through an explicit trusted `projectService` injection. It is not part of the default registration because the production composition still lacks the trusted workspace-authority resolver; project creation, write commands, WhatsApp account linking and reminder dispatch remain disabled.
- The conversation resume adapter restores only one actor-owned Core `PARKED` journey. It preserves that journey's exact pending question, reconciles a retry after the journey transition, and fails closed if multiple saved journeys require the user to choose. Legacy KV/session checkpoints are not migrated by this adapter.
- The public-service, financial-referral, education and payment-preparation adapters use source-backed guides and Core's encrypted D1 task/journey stores. They ask one bounded question at a time and prepare an information/checklist record with the official destination. They do not determine eligibility, give legal/medical/tax advice, access government accounts, submit applications or claim that a filing has been lodged.
- Adapter registration is not proof that every feature within a domain is production-complete. Food and retail task adapters still cover discovery/preparation, not full legacy ordering, delivery and fulfilment. Paystack food checkout link creation now has a Core execution adapter, but its signed webhook, split settlement, courier fulfilment, refunds and reconciliation remain on the legacy Worker path pending a tested Core event bridge. Generic payments preparation remains separate; generic Paystack/PayFast/PayShap transfers and PayFast checkout are not connected through Core. Employment adapters do not establish parity for every CV, vacancy, application-lodging or employer-related subfeature.
- Runtime availability is derived from the adapter's exact `supportedIntents` allowlist. Domains without a registered adapter are marked `DISABLED`; a catalogue entry alone never makes a capability executable.

### Typed inbound modalities

- The Core typed inbound coordinator supports contracts for `BUTTON`, `LOCATION`, `AUDIO`, `DOCUMENT`, `IMAGE`, `VIDEO` and `STICKER`.
- The runtime accepts explicitly supplied modality adapters, but does not register built-in modality adapters by default.
- Consequently, the typed Core coordinator fails closed with `INBOUND_MODALITY_ADAPTER_UNAVAILABLE` for these modalities until a deterministic adapter is supplied and tested.
- Production media preprocessing and provider-specific handling must be preserved and moved behind reviewed Core-owned boundaries before typed ingress cutover. Do not treat the typed envelope schema as proof that those modalities are already wired.

### Provider modality and agent ingress gaps

- The Meta webhook extractor currently passes through provider messages, but the production normalizer maps only text bodies, interactive button/list replies and location objects into the common session inputs. Meta image, document and audio message payloads are not yet converted into Core typed envelopes in this path.
- Green-API has provider-specific media handling, including document/audio/image branches, but those branches still need to be moved behind deterministic Core modality adapters with the original provider event ID, sender ownership, media download validation, idempotency and recovery preserved.
- Core's typed inbound coordinator has the right fail-closed contract, but the production Worker does not yet instantiate the Core runtime or call that typed coordinator for these WhatsApp media events. The existence of coordinateInboundEnvelope is not production ingress coverage.
- `/api/v25/mcp/rpc`, `/api/v25/mcp/tools` and `/api/v25/a2a/interop` are structured external-agent protocols rather than open-ended WhatsApp-style natural-language entry points. The Worker retains bearer-token authentication and rate limiting. The MCP adapter now validates the exact JSON-RPC `tools/call` envelope and each named tool's required fields, allowed fields, string limits, enum values and integer-cent bounds before dispatch; the published tool schemas advertise the same constraints. The A2A adapter accepts only the declared `DISCOVER_OR_MATCH` and `PROPOSE_DEAL` actions, rejects unknown fields, requires a sender agent ID, and bounds query/location/budget values. Invalid A2A contracts return HTTP 400. These routes therefore use explicit validated machine-task contracts rather than an unrestricted legacy intent route. `discover_supply_demand` is bounded to a fixed discovery capability; negotiation is a deterministic calculation; offer registration and checkout remain explicitly NOT_IMPLEMENTED and create no records or transactions. This does not prove the broader Core runtime cutover. Before enabling consequential external-agent actions, bind sender identity to the authenticated credential and add action-specific approval, idempotency and replay controls.
- Provider callbacks (OAuth, payment, courier and fulfilment events) are a separate class of machine-event ingress. They must retain provider signature/authentication, event identity, idempotency and reconciliation; they should not be sent through natural-language interpretation.

### Production ingress and execution

- The production Worker uses `interpretWhatsAppWithCore` as its natural-language interpretation bridge. Core validates intent, evidence and entities before the existing deterministic handler contract receives them.
- The Worker does not instantiate `createCoreV2Runtime` or route all production service execution through the Core task/capability dispatcher.
- Existing deterministic service handlers and their state, provider integrations, recovery, approvals and side-effect controls remain in place. This preserves service behaviour during migration, but it means Core 2.0 is not yet the sole production orchestration/runtime gate.
- The legacy handler layer must be migrated service-family by service-family. Do not remove or bypass it until the corresponding Core adapter has passed feature parity, state continuity, approval, replay, recovery and interruption tests.


### Back-office preservation and Core gate hardening

The business-administration domain is a required service family and must not be dropped or deferred as a launch convenience. Its existing production modules include saved business profiles, general and trade quotations, invoice drafts, sequential quote/invoice references, customer lists, unpaid-invoice tracking, document-send approvals and business-profile reset.

The production wiring is present in `src/whatsapp/sessionEngine.js`: it imports and calls `loadLedger`/`saveLedger`, `loadBizProfile`/`saveBizProfile`/`clearBizProfile`, `startFlow`/`stepFlow` with `QUOTE` and `TRADES`, `summariseDoc`, and the action-specific `requestApproval`/`decide` path for sending saved documents. The corresponding persisted records use the existing owner-scoped KV stores. This confirms these are not merely orphaned library modules: the legacy WhatsApp service path invokes them. The legacy WhatsApp session engine remains the deterministic execution owner for these functions during migration. The current integration head now expands Core's structured BUSINESS_HELP operations to cover quote creation, trade quote creation, invoice creation, outstanding-invoice views, quote/invoice/customer lists, explicit paid marking, document-send requests and business-profile reset. The ledger's former free-text regex matching no longer authorises list, paid-marking or document-send actions by itself: the corresponding structured business operation must be present in the current Core classification. Invoice selection from the business clarification journey now starts the existing invoice-capable quote Rule Book instead of returning an unavailable message.

The `BUSINESS_HELP` intent is mapped by `src/core/planning/capabilityRegistry.js` to `business.administration`, and the feature catalogue retains `business.profiles_ledger`, `business.quote_preparation` and `business.invoice_preparation`. The current production Worker first applies the Core interpretation bridge, and the session engine consumes validated structured business-operation values before entering the legacy deterministic flows. The existing ledger helpers still contain regex parsers (for example `parseSend` and `markPaid`); those parsers must remain data parsers only and must never become an independent intent gate. The Core runtime registers a composite `business.administration` adapter: profile, quote-list, invoice-list, customer-list and outstanding-invoice views, plus encrypted Core-owned trades-quote preparation that produces an unsent draft. Trades-quote preparation now has a Core task/journey adapter that creates an encrypted, actor-owned draft without sending or writing the legacy ledger. General quote creation, invoice creation, paid marking, document sending and profile writes remain legacy execution paths. The old WhatsApp ingress route has not yet been cut over, so the new adapter must not be described as the sole production execution path until parity and recovery tests pass. The existing KV-backed profile/ledger and session Rule Book state have not yet been migrated into Core-owned durable task/journey state for writes. General quote creation, invoice creation, paid marking, document-send approvals and business-profile reset remain on the legacy deterministic handler path behind the Core interpretation bridge. The trades-quote adapter is available to Core planning, but the existing production WhatsApp orchestration still contains the legacy route and must be removed only after end-to-end parity, interruption, replay and recovery tests. Do not disable that path until the complete write-capable Core adapter has passed parity, storage continuity, interruption, replay, action-specific approval and recovery tests. Business administration remains on the mandatory parity/migration list.

## Release decision

**Not ready for Core-only production cutover.** The interpretation bridge is in production; full Core runtime adoption and capability parity are not.

Required next work:
1. Implement real deterministic adapters for the 9 uncovered capability domains, grouping related legacy handlers only where their state and authorization boundaries are compatible.
2. Complete end-to-end parity for all seventeen registered capability domains (sixteen distinct adapter instances), especially food ordering/delivery/payment, the full employment journey and action-specific approval/recovery.
3. Implement and test modality adapters for buttons, locations, audio, documents and images while retaining provider event identity, sender fencing, idempotency and recovery.
4. Reconcile legacy KV, D1, Durable Object, queue and provider state before ownership changes.
5. Wire the authenticated production Worker to Core runtime only after every preserved feature has a tested adapter and no legacy orchestration fallback remains.
6. Keep production deployment blocked until migration rehearsal, Worker dry-run, live ingress tests and explicit owner approval all pass.

No adapter in this audit is a placeholder or a success-only shim. A capability is counted as covered only when a real deterministic adapter is registered.


## Capability-to-feature migration crosswalk

This crosswalk is generated from the canonical intent registry and the feature catalogue. It identifies the existing feature modules and regression suites that must be preserved when each capability is moved behind Core. A source-module listing is not proof that the module is currently invoked by Core.

### `business.administration`
- Intents: `BUSINESS_HELP`
- Built-in runtime adapter: Yes (limited; read-only profile, quote, invoice, customer and outstanding-invoice views; writes remain on legacy path)

  - `business.profiles_ledger` — Business profiles, customer records and ledgers (PHASE_1_OR_LATER)
    - Legacy modules: `src/agents/businessAgent.js`, `src/whatsapp/sessionEngine.js`, `src/lib/bizProfile.js`, `src/lib/bizLedger.js`
    - Regression tests: `tests/biz-profile-storage.test.js`, `tests/biz-ledger-storage.test.js`
  - `business.quote_preparation` — Business-owned quotes for its own customers; Core now registers encrypted, one-question-at-a-time trades quote preparation and unsent draft generation. General quote preparation and full legacy ingress cutover remain pending parity, replay and recovery testing (PHASE_1_OR_LATER)
    - Legacy modules: `src/whatsapp/sessionEngine.js`, `src/whatsapp/regressionHandlers.js`, `src/agents/businessAgent.js`, `src/lib/quoteRuleBook.js`, `src/lib/tradesRuleBook.js`, `src/lib/tradesIntent.js`
    - Regression tests: `tests/adaptive-trades.test.js`, `tests/trades-intent-routing.test.js`, `tests/trades-quote-prefill-regressions.test.js`
  - `business.invoice_preparation` — Invoice preparation and business documents (PHASE_1_OR_LATER)
    - Legacy modules: `src/whatsapp/sessionEngine.js`, `src/agents/businessAgent.js`, `src/lib/quoteRuleBook.js`, `src/lib/bizLedger.js`
    - Regression tests: `tests/all.test.js`
  - `agents.personal_business` — Personal and business AI agents and self-awareness (PHASE_1_OR_LATER)
    - Legacy modules: `src/agents/personalAgent.js`, `src/agents/businessAgent.js`, `src/agents/factory.js`, `src/agents/selfAwareness.js`
    - Regression tests: `tests/ai.test.js`, `tests/self-awareness.test.js`
  - `property.rental_management` — Property rentals, rent collection and property management (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/whatsapp/round2Handlers.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `business.tenders` — Government tender discovery, preparation and submission-channel guidance (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saSubmissionChannels.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `business.agriculture` — Agriculture, farming and agricultural-business service navigation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `execution.audit_reconciliation` — Idempotency, action ledger, execution audit and reconciliation (PHASE_1_OR_LATER)
    - Legacy modules: `src/execution/d1Store.js`, `src/execution/index.js`, `src/execution/runtime.js`, `src/whatsapp/inboundActionLedger.js`, `src/lib/executionEngine.js`, `src/lib/idempotency.js`, `src/lib/ledger.js`
    - Regression tests: `tests/execution-engine.test.js`, `tests/idempotency-owner.test.js`, `tests/whatsapp-inbound-action-ledger.test.js`

### `business.registration`
- Intents: `BUSINESS_REGISTRATION`
- Built-in runtime adapter: Yes — CIPC preparation guide only; no filing or registration submission.

  - `business.cipc_compliance` — CIPC company registration, annual returns and beneficial ownership (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`, `src/commerce/saSubmissionChannels.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/submission-channels.test.js`
  - `business.regulatory` — Business permits, CIDB, PSIRA, NPO, SETA and regulatory registrations (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saSubmissionChannels.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/submission-channels.test.js`

### `clarification`
- Intents: `OTHER`
- Built-in runtime adapter: Yes — deterministic, actor-owned clarification prompt for the validated `OTHER` intent. It asks the user to restate the desired outcome; the next inbound message must be interpreted afresh by Core. This does not migrate WhatsApp transport, voice, privacy, security or dispute features listed in the crosswalk.

  - `communication.whatsapp` — WhatsApp inbound/outbound, onboarding, branding and interactive UI (PHASE_1_OR_LATER)
    - Legacy modules: `src/worker.js`, `src/intentLayer.js`, `src/whatsapp/aiReply.js`, `src/whatsapp/transport.js`, `src/whatsapp/onboarding.js`, `src/whatsapp/branding.js`, `src/whatsapp/uiBuilder.js`, `src/whatsapp/inboundActionLedger.js`, `src/whatsapp/inboundQuarantine.js`, `src/whatsapp/inboundRecovery.js`, `src/whatsapp/inboundPayloadCrypto.js`, `src/whatsapp/journeyCheckpoint.js`, `src/whatsapp/regressionHandlers.js`, `src/whatsapp/round2Handlers.js`, `src/whatsapp/ruleBookRender.js`, `src/whatsapp/sessionEngine.js`, `src/whatsapp/sessionLock.js`
    - Regression tests: `tests/greenapi.test.js`, `tests/greenapi-webhook-auth.test.js`, `tests/whatsapp-inbound-dedupe.test.js`, `tests/whatsapp-branding.test.js`
  - `communication.voice` — Voice notes, transcription and outbound voice calling (PHASE_1_OR_LATER)
    - Legacy modules: `src/voice.js`, `src/voiceCalling/krosai.js`
    - Regression tests: `tests/voice.test.js`, `tests/krosaiVoiceCalling.test.js`
  - `trust.security_privacy` — Anti-abuse, scam prevention, disputes, privacy, erasure and rate limits (PHASE_1_OR_LATER)
    - Legacy modules: `src/trust/antiAbuse.js`, `src/trust/scamPrevention.js`, `src/trust/disputes.js`, `src/trust/p2pFeatures.js`, `src/privacy/accountErasure.js`, `src/security/apiRateLimit.js`, `src/sentinel/sentinel.js`, `src/lib/professionalAdvicePolicy.js`, `src/lib/sentinelGate.js`
    - Regression tests: `tests/privacy-account-erasure.test.js`, `tests/api-rate-limit.test.js`, `tests/browser-run-ssrf-containment.test.js`

### `commerce.delivery`
- Intents: `GIFT_OR_DELIVERY_TO_OTHER`
- Built-in runtime adapter: No — `GIFT_OR_DELIVERY_TO_OTHER` remains disabled until a deterministic delivery adapter passes parity and recovery tests.

  - `food.delivery_checkout` — Food cart, pricing, courier delivery, checkout and order fulfilment (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/foodPricing.js`, `src/commerce/foodOrderOperations.js`, `src/commerce/foodPreferences.js`, `src/commerce/changeHandler.js`, `src/commerce/aggregator.js`, `src/commerce/adapters/interface.js`, `src/commerce/adapters/onecart.js`, `src/commerce/adapters/universal.js`, `src/transport/aggregator.js`
    - Regression tests: `tests/foodCheckout.test.js`, `tests/foodPricing.test.js`, `tests/paystack-courier-retry.test.js`

### `commerce.food`
- Intents: `FOOD_GROCERY_ORDER`
- Built-in runtime adapter: Yes (limited; see findings)

  - `food.restaurant_discovery` — Restaurant discovery and intent handling (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/publicRestaurantIntent.js`, `src/commerce/restaurantMenus.js`
    - Regression tests: `tests/restaurantDiscovery.test.js`, `tests/publicRestaurantIntent.test.js`, `tests/restaurantMenus.test.js`
  - `food.menu_catalog` — Restaurant menus, catalogues and menu media (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/restaurantMenus.js`, `src/agents/catalogExtractor.js`
    - Regression tests: `tests/restaurantMenus.test.js`, `tests/restaurantMenuImage.test.js`
  - `food.click_collect` — Public restaurant click-and-collect ordering (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/publicClickCollect.js`
    - Regression tests: `tests/publicClickCollect.test.js`, `tests/portal-handoff-whatsapp.test.js`
  - `food.delivery_checkout` — Food cart, pricing, courier delivery, checkout and order fulfilment (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/foodPricing.js`, `src/commerce/foodOrderOperations.js`, `src/commerce/foodPreferences.js`, `src/commerce/changeHandler.js`, `src/commerce/aggregator.js`, `src/commerce/adapters/interface.js`, `src/commerce/adapters/onecart.js`, `src/commerce/adapters/universal.js`, `src/transport/aggregator.js`
    - Regression tests: `tests/foodCheckout.test.js`, `tests/foodPricing.test.js`, `tests/paystack-courier-retry.test.js`
  - `food.payments_refunds` — Food payment settlement, refunds and reconciliation (PHASE_1_OR_LATER)
    - Legacy modules: `src/core/payments/foodPaymentSettlement.js`, compatibility re-export `src/commerce/foodPaymentSettlement.js`, `src/commerce/foodRefunds.js`, `src/commerce/foodSettlementReconciliation.js`, `src/payments/paystack.js`
    - Regression tests: `tests/foodPaymentSettlement.test.js`, `tests/foodRefunds.test.js`, `tests/foodSettlementReconciliation.test.js`
  - `transport.courier` — Courier quote and booking adapters (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/adapters`, `src/commerce/aggregator.js`, `src/transport/aggregator.js`
    - Regression tests: `tests/foodCheckout.test.js`, `tests/paystack-courier-retry.test.js`

### `commerce.marketplace`
- Intents: `BUY_USED_ITEM`, `SELL_ITEM`
- Built-in runtime adapter: No — capability remains `DISABLED` until a deterministic adapter passes parity and recovery tests.

  - `commerce.marketplace` — Buy/sell listings and retail shopping (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/aggregator.js`, `src/agents/catalogExtractor.js`
    - Regression tests: `tests/ai.test.js`

### `commerce.retail`
- Intents: `RETAIL_SHOPPING`
- Built-in runtime adapter: Yes (limited; see findings)

  - `commerce.marketplace` — Buy/sell listings and retail shopping (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/aggregator.js`, `src/agents/catalogExtractor.js`
    - Regression tests: `tests/ai.test.js`

### `commerce.trades`
- Intents: `TRADES_HIRE`
- Built-in runtime adapter: No — customer-facing tradesperson discovery and hiring remain `DISABLED`. No verified provider directory, availability source or quote provider is connected. Do not route a homeowner's hiring request into the provider-side business quote workflow.

  - `business.quote_preparation` — General and trades quotes for a business's own customers; legacy workflow remains behind the validated Core interpretation bridge, but Core task/journey execution adapter is NOT_YET_MIGRATED (PHASE_1_OR_LATER)
    - Legacy modules: `src/whatsapp/sessionEngine.js`, `src/whatsapp/regressionHandlers.js`, `src/agents/businessAgent.js`, `src/lib/quoteRuleBook.js`, `src/lib/tradesRuleBook.js`, `src/lib/tradesIntent.js`
    - Regression tests: `tests/adaptive-trades.test.js`, `tests/trades-intent-routing.test.js`, `tests/trades-quote-prefill-regressions.test.js`

### `conversation`
- Intents: `RESUME_SAVED_TASK`, `SMALL_TALK_GREETING`
- Built-in runtime adapter: Yes (limited; greeting and Core-owned parked-journey resume only)

  - `platform.conversation_ux_and_state` — Language, text polish, AI optimisation, shared state and routing support (FOUNDATIONAL_PLATFORM_CAPABILITY)
    - Legacy modules: `src/lib/aiOptimizer.js`, `src/lib/i18n.js`, `src/lib/money.js`, `src/lib/pricing.js`, `src/lib/router.js`, `src/lib/stateMachine.js`, `src/lib/textPolish.js`
    - Regression tests: `tests/ai.test.js`, `tests/orchestration-truth.test.js`

### `education.applications`
- Intents: `EDUCATION_APPLICATION`
- Built-in runtime adapter: Yes — preparation only; the full education profile/application lifecycle remains to be migrated.

  - `education.profile_and_application_domain` — Separate guardian, learner and tertiary-student profiles with an application lifecycle contract (PHASE_1_OR_LATER)
    - Legacy modules: `src/education/domain.js`, `src/education/d1EducationStore.js`
    - Regression tests: `tests/education-domain.test.js`, `tests/education-d1-store.test.js`
  - `services.nsfas` — NSFAS student funding, applications, allowances and appeals (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/nsfasRuleBook.js`, `src/lib/destinationRegistry.js`, `src/education/domain.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`, `tests/education-domain.test.js`
  - `platform.user_vault` — Encrypted owner-scoped user document Vault foundation; not yet enabled for WhatsApp actions (FOUNDATIONAL_PLATFORM_CAPABILITY)
    - Legacy modules: `src/vault/encryptedVaultStore.js`
    - Regression tests: `tests/encrypted-vault-store.test.js`

### `employment.candidate`
- Intents: `APPLICATION_ANSWER_CORRECTION`, `APPLICATION_PACK_ANSWER`, `JOB_SEEKING`
- Built-in runtime adapter: Yes (limited; see findings)

  - `employment.cv_profile` — Candidate onboarding, CV profile and CV editing (PHASE_1_OR_LATER)
    - Legacy modules: `src/employment/jobOnboarding.js`, `src/employment/commands.js`, `src/employment/journeyEngine.js`, `src/employment/candidateAccess.js`, `src/employment/cvBuilder.js`, `src/employment/cvProfileExtraction.js`, `src/employment/professionalCareer.js`, `src/employment/resumeStorage.js`
    - Regression tests: `tests/employment-cv-profile-extraction.test.js`, `tests/employment-cv-academic.test.js`, `tests/resume-storage.test.js`
  - `employment.job_matching` — Job discovery, matching and vacancy feeds (PHASE_1_OR_LATER)
    - Legacy modules: `src/employment/jobAggregator.js`, `src/employment/vacancyFeeds.js`, `src/employment/activeJourneyIntent.js`, `src/employment/dpsaVacancyParser.js`, `src/employment/intelligence.js`, `src/employment/sourceHealth.js`, `src/employment/sourceRegistry.js`, `src/employment/z83.js`
    - Regression tests: `tests/employment-matching.test.js`, `tests/employment-vacancy-feed.test.js`, `tests/vacancy-feeds.test.js`
  - `employment.application_lodging` — Candidate application packs and permitted application submission (PHASE_1_OR_LATER)
    - Legacy modules: `src/employment/professionalCareer.js`, `src/employment/readinessPack.js`, `src/employment/leverApplicationAdapter.js`, `src/employment/leverCredentials.js`, `src/commerce/saSubmissionChannels.js`, `src/commerce/submissionPartnerAdapter.js`, `src/core/adapters/applicationPackJourney.js`
    - Regression tests: `tests/employment-professional-career.test.js`, `tests/core-v2-application-pack-journey.test.js`, `tests/lever-application-adapter.test.js`, `tests/submission-channels.test.js`, `tests/submission-partner-adapter.test.js`

### `employment.cv`
- Intents: `CV_REQUEST`
- Built-in runtime adapter: Yes (limited; see findings)

  - `employment.cv_profile` — Candidate onboarding, CV profile and CV editing (PHASE_1_OR_LATER)
    - Legacy modules: `src/employment/jobOnboarding.js`, `src/employment/commands.js`, `src/employment/journeyEngine.js`, `src/employment/candidateAccess.js`, `src/employment/cvBuilder.js`, `src/employment/cvProfileExtraction.js`, `src/employment/professionalCareer.js`, `src/employment/resumeStorage.js`
    - Regression tests: `tests/employment-cv-profile-extraction.test.js`, `tests/employment-cv-academic.test.js`, `tests/resume-storage.test.js`
  - `employment.cv_documents` — ATS CV generation in PDF and DOCX (PHASE_1_OR_LATER)
    - Legacy modules: `src/employment/cvPdf.js`, `src/employment/cvDocx.js`
    - Regression tests: `tests/employment-cv-pdf.test.js`, `tests/employment-document-formats.test.js`
  - `platform.user_vault` — Encrypted owner-scoped user document Vault foundation; not yet enabled for WhatsApp actions (FOUNDATIONAL_PLATFORM_CAPABILITY)
    - Legacy modules: `src/vault/encryptedVaultStore.js`
    - Regression tests: `tests/encrypted-vault-store.test.js`

### `memory.personal_vault`
- Intents: `PERSONAL_MEMORY`, `PERSONAL_MEMORY_MANAGEMENT`
- Built-in runtime adapter: No — capability remains `DISABLED` until trusted vault PIN verification, consent enforcement, encrypted recall, correction, export and deletion are integrated into Core.
  - `memory.personal_vault` — User-owned encrypted personal memory vault, consent, recall and deletion
  - `memory.personal_vault_controls` — PIN-protected recall, export, correction and deletion controls
  - `memory.economic_track_record` — Person-owned evidence of economic activity and verified payment history
  - Security boundary: ordinary natural-language task creation is not proof of trusted PIN verification. Do not expose vault contents or controls through the profile adapter.

### `payments`
- Intents: `MONEY_PAYMENTS`
- Built-in runtime adapter: No — capability remains `DISABLED` until a deterministic adapter passes parity and recovery tests.

  - `food.payments_refunds` — Food payment settlement, refunds and reconciliation (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/foodPaymentSettlement.js`, `src/commerce/foodRefunds.js`, `src/commerce/foodSettlementReconciliation.js`, `src/payments/paystack.js`
    - Regression tests: `tests/foodPaymentSettlement.test.js`, `tests/foodRefunds.test.js`, `tests/foodSettlementReconciliation.test.js`
  - `payments.rails` — Paystack, PayFast and PayShap payment workflows (PHASE_1_OR_LATER)
    - Legacy modules: `src/payments/paystack.js`, `src/payments/payfast.js`, `src/payments/payshap.js`
    - Regression tests: `tests/payshap.test.js`, `tests/paystack-courier-retry.test.js`, `tests/execution.test.js`
  - `payments.remittance` — Cross-border remittance and money-transfer navigation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/payments/paystack.js`, `src/payments/payfast.js`, `src/payments/payshap.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `payments.stokvel` — Stokvel administration, contribution records and payout preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/bizLedger.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `execution.audit_reconciliation` — Idempotency, action ledger, execution audit and reconciliation (PHASE_1_OR_LATER)
    - Legacy modules: `src/execution/d1Store.js`, `src/execution/index.js`, `src/execution/runtime.js`, `src/whatsapp/inboundActionLedger.js`, `src/lib/executionEngine.js`, `src/lib/idempotency.js`, `src/lib/ledger.js`
    - Regression tests: `tests/execution-engine.test.js`, `tests/idempotency-owner.test.js`, `tests/whatsapp-inbound-action-ledger.test.js`

### `privacy.account_management`
- Intents: `ACCOUNT_MANAGEMENT`
- Built-in runtime adapter: No — capability remains `DISABLED` until the typed Core task/action route and durable completion/recovery bridge are implemented and tested.
- New foundation: migration `0078_privacy_account_erasure_jobs.sql`, `src/privacy/accountErasureJobStore.js` and `src/privacy/accountErasureJobProcessor.js` provide an encrypted durable tombstone and deterministic processor that survive account cleanup. Only an actor hash is stored in clear text; actor identity stays encrypted until the completion notification is acknowledged and the tombstone is purged.
- Expired erasure claims move to `REVIEW_REQUIRED`; they are never automatically replayed because Google revocation or local deletion may already have occurred.
- Critical lifecycle constraint: `erasePersonalAccount()` currently deletes Core inbound-event, task, approval and execution rows. It must therefore run as a separately queued, post-acknowledgement job, not inside the synchronous Core inbound handler or universal execution adapter. Otherwise the active event/action can delete its own completion record.
- The processor first runs the durable expired-job recovery check and fails closed if that check is unavailable; only then may it retry a completion notification or claim new work. Expired in-flight erasures move to manual review, not automatic replay. Notification retries never repeat destructive erasure. The durable scheduler/queue trigger, outbound WhatsApp transport binding, typed Core task/action bridge, and end-to-end Worker interruption/recovery tests remain outstanding. Four focused processor tests now cover this recovery gate; they have not been run.

  - `privacy.account_management` — Personal account deletion and data erasure (PHASE_1_OR_LATER)
    - Legacy modules: `src/privacy/accountErasure.js`, `src/whatsapp/sessionEngine.js`
    - Core migration foundation: `src/privacy/accountErasureJobStore.js`, `src/privacy/accountErasureJobProcessor.js`, `src/core/persistence/encryptedRecord.js`, `migrations/0078_privacy_account_erasure_jobs.sql`
    - Regression tests: `tests/privacy-account-erasure.test.js`, `tests/privacy-account-erasure-job-store.test.js`, `tests/privacy-account-erasure-job-processor.test.js`

### `productivity.work_assistant`
- Intents: `GOOGLE_ACCOUNT_CONNECT`, `GOOGLE_ACCOUNT_STATUS`, `GOOGLE_CALENDAR`, `GOOGLE_DOCS_CREATE`, `GOOGLE_DRIVE`, `GOOGLE_GMAIL_ARCHIVE`, `GOOGLE_GMAIL_READ`, `GOOGLE_GMAIL_REPLY`, `GOOGLE_GMAIL_TRASH`, `WORK_ASSISTANT`
- Built-in runtime adapter: No — capability remains `DISABLED` until a deterministic adapter passes parity and recovery tests.

  - `google.gmail` — Gmail read, draft and send workflows (PHASE_1_OR_LATER)
    - Legacy modules: `src/integrations/gmail.js`
    - Regression tests: `tests/gmail.test.js`
  - `google.drive_docs` — Google Drive and Docs read/write workflows (PHASE_1_OR_LATER)
    - Legacy modules: `src/integrations/googleWorkspace.js`
    - Regression tests: `tests/google-workspace.test.js`, `tests/google-oauth-state.test.js`
  - `google.calendar` — Google Calendar and scheduling workflows (PHASE_1_OR_LATER)
    - Legacy modules: `src/integrations/googleWorkspace.js`, `src/commerce/tripManagement.js`, `src/lib/accommodationRuleBook.js`
    - Regression tests: `tests/google-workspace.test.js`, `tests/scheduled-jobs.test.js`
  - `agents.personal_business` — Personal and business AI agents and self-awareness (PHASE_1_OR_LATER)
    - Legacy modules: `src/agents/personalAgent.js`, `src/agents/businessAgent.js`, `src/agents/factory.js`, `src/agents/selfAwareness.js`
    - Regression tests: `tests/ai.test.js`, `tests/self-awareness.test.js`
  - `agents.network_mcp_a2a` — Agent discovery, interoperability, MCP and A2A (PHASE_1_OR_LATER)
    - Legacy modules: `src/network/discovery.js`, `src/network/interop.js`, `src/network/matching.js`, `src/network/mcpServer.js`, `src/trust/a2aCommerce.js`
    - Regression tests: `tests/mcp-a2a-rate-limit.test.js`
  - `productivity.work_automation` — External business-tool automation and connected-workflow preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/network/interop.js`, `src/network/mcpServer.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/mcp-a2a-rate-limit.test.js`
  - `automation.scheduled` — Scheduled jobs, reminders and automated runs (PHASE_1_OR_LATER)
    - Legacy modules: `src/execution/runtime.js`, `src/lib/scheduledJobs.js`
    - Regression tests: `tests/scheduled-jobs.test.js`

### `profile.personal_details`
- Intents: `PROFILE_MANAGEMENT`
- Built-in runtime adapter: Yes — actor-bound, read-only basic profile view; sensitive identifiers and profile writes remain unsupported

  - `profile.personal_details` — User-declared personal profile details (PHASE_1_OR_LATER)
    - Legacy modules: `src/whatsapp/sessionEngine.js`
    - Regression tests: `tests/core-v2-interpretation.test.js`

### `services.health_navigation`
- Intents: `HEALTH_REFERRAL`
- Built-in runtime adapter: Yes — health-service navigation/intake only; no medical advice.

  - `services.health_registers` — Health-service navigation and professional-register referrals (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.sa_navigation` — South African government/service destination navigation and administrative guidance (PHASE_1_OR_LATER)
    - Legacy modules: `src/whatsapp/ruleBookRender.js`, `src/whatsapp/regressionHandlers.js`, `src/whatsapp/round2Handlers.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/rulebook.test.js`, `tests/heavyweight-truth.test.js`

### `services.insurance_navigation`
- Intents: `INSURANCE`
- Built-in runtime adapter: Yes — provider verification and complaint-preparation guide only.

  - `services.financial_referrals` — Insurance and regulated financial-service referrals (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`

### `services.legal_navigation`
- Intents: `LEGAL_HELP`
- Built-in runtime adapter: Yes — legal-service navigation/intake only; no legal advice.

  - `housing.rental_disputes` — Rental Housing Tribunal and tenant/landlord dispute preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/accommodationRuleBook.js`, `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.legal_directory` — Legal-service navigation and practitioner-directory referrals (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.ccma` — CCMA and labour-dispute preparation and referral (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.sa_navigation` — South African government/service destination navigation and administrative guidance (PHASE_1_OR_LATER)
    - Legacy modules: `src/whatsapp/ruleBookRender.js`, `src/whatsapp/regressionHandlers.js`, `src/whatsapp/round2Handlers.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/rulebook.test.js`, `tests/heavyweight-truth.test.js`

### `services.sa_administration`
- Intents: `GOV_APPLICATION`, `NSFAS`, `SASSA`, `TAX_SARS`
- Built-in runtime adapter: Yes — guided public-service navigation/preparation only.

  - `services.home_affairs` — Home Affairs / DHA identity, civil registration, passport, visa and record services (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/homeAffairsRuleBook.js`, `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saSubmissionChannels.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.sassa` — SASSA grants, status, reviews and appeal preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/whatsapp/round2Handlers.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.nsfas` — NSFAS student funding, applications, allowances and appeals (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/nsfasRuleBook.js`, `src/lib/destinationRegistry.js`, `src/education/domain.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`, `tests/education-domain.test.js`
  - `services.sars` — SARS tax, eFiling, tax compliance, customs and declarations (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.municipal` — Municipal accounts, rates, utilities, traffic fines and municipal applications (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.vehicle_licensing` — Vehicle, driver and operator licensing preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.sa_navigation` — South African government/service destination navigation and administrative guidance (PHASE_1_OR_LATER)
    - Legacy modules: `src/whatsapp/ruleBookRender.js`, `src/whatsapp/regressionHandlers.js`, `src/whatsapp/round2Handlers.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/rulebook.test.js`, `tests/heavyweight-truth.test.js`
  - `business.sa_submission` — South African portal and partner submission channels (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/saApiStack.js`, `src/commerce/saSubmissionChannels.js`, `src/commerce/submissionPartnerAdapter.js`, `src/lib/destinationRegistry.js`, `src/lib/heavyweightGuides.js`, `src/lib/homeAffairsRuleBook.js`, `src/lib/nsfasRuleBook.js`, `src/lib/ruleBookEngine.js`, `src/lib/ruleBookRegistry.js`
    - Regression tests: `tests/submission-channels.test.js`, `tests/submission-partner-adapter.test.js`

### `transport.ground`
- Intents: `MOVING_TRANSPORT`
- Built-in runtime adapter: No — capability remains `DISABLED` until a deterministic adapter passes parity and recovery tests.

  - `transport.ground` — Transport discovery, multi-stop trips and provider aggregation (PHASE_1_OR_LATER)
    - Legacy modules: `src/transport/aggregator.js`, `src/transport/multistop.js`, `src/commerce/tripManagement.js`
    - Regression tests: `tests/execution-engine.test.js`
  - `transport.courier` — Courier quote and booking adapters (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/adapters`, `src/commerce/aggregator.js`, `src/transport/aggregator.js`
    - Regression tests: `tests/foodCheckout.test.js`, `tests/paystack-courier-retry.test.js`

### `travel.booking`
- Intents: `TRAVEL_BOOKING`
- Built-in runtime adapter: Yes — accommodation preparation only; booking and payment execution remain outside Core.

  - `transport.ground` — Transport discovery, multi-stop trips and provider aggregation (PHASE_1_OR_LATER)
    - Legacy modules: `src/transport/aggregator.js`, `src/transport/multistop.js`, `src/commerce/tripManagement.js`
    - Regression tests: `tests/execution-engine.test.js`
  - `travel.flights` — Flight search, booking preparation, check-in and disruption handling (PHASE_1_OR_LATER)
    - Legacy modules: `src/commerce/aeronologyAdapter.js`, `src/commerce/duffelFlight.js`, `src/commerce/consortiumFlight.js`, `src/commerce/checkinAdapter.js`, `src/commerce/checkinWorker.js`, `src/commerce/disruptionMonitor.js`, `src/commerce/flightIssue.js`, `src/commerce/changeHandler.js`
    - Regression tests: `tests/execution.test.js`
  - `travel.accommodation` — Hotels, guesthouses and short-stay accommodation discovery and booking preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/tripManagement.js`, `src/lib/accommodationRuleBook.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`

### `work.project-management`
- Intents: `PROJECT_MANAGEMENT`, `WHATSAPP_ACCOUNT_LINK`, `WHATSAPP_ACCOUNT_UNLINK`, `PROJECT_REMINDER_STATUS`
- Built-in runtime adapter: Conditional — a read-only Core adapter is available only when the runtime receives an explicitly trusted project application service with workspace/organisation authorization. The default runtime remains `DISABLED`; project creation, writes, WhatsApp identity-link ownership, reminder scheduling/dispatch, approvals and recovery are not yet migrated.
  - `work.project_management` — Universal project and programme planning, coordination, reporting, verified WhatsApp identity and reminder delivery
  - Required parity: project creation and setup, task assignment and status, reporting, linked-channel lifecycle, reminder creation/delivery/cancellation, actor ownership and retry/recovery. A general work-assistant adapter is not a substitute.

### `trust.disputes`
- Intents: `COMPLAINT_DISPUTE`
- Built-in runtime adapter: Yes — preparation-only for the validated `COMPLAINT_DISPUTE` intent, using source-backed Rental Housing, CCMA, subscription-cancellation and general legal-support guides. `SAFETY_SECURITY`, dispute filing, provider contact and legal advice remain disabled.

  - `housing.rental_disputes` — Rental Housing Tribunal and tenant/landlord dispute preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/accommodationRuleBook.js`, `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `housing.residential_accommodation` — Residential accommodation and housing dispute preparation (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/accommodationRuleBook.js`, `src/lib/destinationRegistry.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/rulebook.test.js`
  - `consumer.subscriptions` — Subscription, cellphone, fibre and recurring-service cancellations (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/whatsapp/round2Handlers.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.municipal` — Municipal accounts, rates, utilities, traffic fines and municipal applications (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `services.ccma` — CCMA and labour-dispute preparation and referral (PHASE_1_OR_LATER)
    - Legacy modules: `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
    - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
  - `trust.security_privacy` — Anti-abuse, scam prevention, disputes, privacy, erasure and rate limits (PHASE_1_OR_LATER)
    - Legacy modules: `src/trust/antiAbuse.js`, `src/trust/scamPrevention.js`, `src/trust/disputes.js`, `src/trust/p2pFeatures.js`, `src/privacy/accountErasure.js`, `src/security/apiRateLimit.js`, `src/sentinel/sentinel.js`, `src/lib/professionalAdvicePolicy.js`, `src/lib/sentinelGate.js`
    - Regression tests: `tests/privacy-account-erasure.test.js`, `tests/api-rate-limit.test.js`, `tests/browser-run-ssrf-containment.test.js`


### `public.procurement`
- Intents: `PUBLIC_TENDERS`
- Built-in runtime adapter: Yes — source-backed tender preparation only; no tender submission or procurement transaction.
- `public.tenders` — Public tender discovery, supplier readiness and bid submission preparation (PHASE_1_OR_LATER)
  - Legacy modules: `src/commerce/saApiStack.js`, `src/lib/destinationRegistry.js`, `src/lib/heavyweightGuides.js`
  - Regression tests: `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`, `tests/all.test.js`
- Existing eTenders provider declaration is fail-closed when no verified adapter is configured. The heavyweight guide provides preparation only; it does not query live tender notices, confirm eligibility, submit a bid or produce a submission receipt.


## Platform-wide destination coverage: tenders and adjacent services (18 December 2026)

The destination catalogue is not the capability runtime. A destination being listed, searchable or present in a legacy heavyweight test does not prove that Core can prepare, submit, monitor or complete that service. In particular, the existing destination registry tests include `TENDERS`, and the heavyweight truth tests recognise government tender discovery via `etenders.gov.za`; this is evidence of legacy destination awareness only, not a migrated tender capability.

**Tender/procurement is a mandatory first-class migration area.** Its Core contract must cover the complete user journey where supported: discover opportunities from authoritative sources; capture source URL/reference and retrieval time; preserve closing date/time and timezone; filter by geography, category, value and eligibility; collect supplier profile and mandatory returnables; track briefing/site-visit requirements, questions/addenda and amendments; build a compliance checklist; distinguish missing, expired and verified documents; support bid/no-bid preparation; prepare a response pack without inventing credentials, experience, pricing or declarations; preview the exact buyer, tender, version, files and submission method; require action-specific approval before any external submission; and retain the official submission receipt or clearly report that submission could not be verified. Source freshness, eligibility and deadline uncertainty must be explicit. Core must not provide legal/procurement advice or claim that a bid was lodged without authoritative evidence.

Tender acceptance must also exercise interruption and follow-up: a user can add a document later, correct a supplier detail, ask about an addendum, switch to another tender, or return after a deadline. These must remain separate task identities; a correction invalidates only affected previews/approvals; an expired deadline blocks submission; and a provider timeout enters reconciliation rather than triggering a duplicate bid.

**Current status:** `TENDERS` is present in the legacy destination catalogue/test surface and `PUBLIC_TENDERS` is now a distinct canonical Core intent mapped to `public.procurement`. There is still no deterministic tender capability adapter, so Core runtime planning deliberately fails closed and tender work is not yet task-runtime migrated. Do not count destination presence, a search link or an employment procurement skill as tender-service parity.

The same evidence rule applies platform-wide to every destination and service family: Home Affairs, SASSA, NSFAS, SARS, CIPC, municipalities, agriculture, accommodation/housing, travel, transport, legal/CCMA, health, insurance, employment, education, business registration and back office, commerce/retail/food/delivery, payments/disputes, Google/productivity and any additional legacy destination discovered in the source tree. Each must have a source-backed feature inventory, a canonical Core task contract, a deterministic adapter, continuity and authorization mapping, and end-to-end failure/recovery tests before it can be declared migrated. A shared ingress is mandatory; service-specific capability adapters are allowed, independent intent gates are not.


## Authoritative Core intent and capability correction — public tenders (18 December 2026)

- Added `PUBLIC_TENDERS` as a distinct canonical Core intent so public procurement is not misclassified as job seeking or generic business assistance.
- Added `public.procurement` as its own capability domain and `public.tenders` as a source-backed feature catalogue entry, referencing the existing eTenders declaration, destination catalogue, heavyweight guide and regression suites.
- Added explicit interpretation guidance to preserve buyer/tender/date/category/supplier facts only when stated or evidenced, and to avoid invented eligibility, returnables, prices, declarations or submission receipts.
- The Core runtime intentionally has **no tender adapter**. The new capability is therefore `DISABLED` in the runtime and planning fails closed. The existing legacy eTenders guide remains preparation-only behind the current Core interpretation bridge; it is not a Core task-runtime migration or a connected eTenders integration.
- Historical snapshot (18 December 2026; superseded by the current findings at the top of this audit): the canonical schema contained **53 intents mapped to 26 capability domains** and the runtime registered **16 domains** (15 distinct adapter instances); **10 domains were then disabled**: `commerce.delivery`, `commerce.marketplace`, `commerce.trades`, `payments`, `privacy.account_management`, `productivity.work_assistant`, `memory.personal_vault`, `transport.ground`, `trust.disputes` and `work.project-management`. The registered adapters are limited in scope: they do not establish full feature parity or production cutover. Personal-vault management remains disabled until trusted PIN verification is integrated; it must not be exposed through an ordinary task. Public-service navigation and education/CIPC/accommodation/tender/financial-referral adapters prepare information and direct users to official destinations; they do not submit applications, file returns, transact, determine eligibility or provide professional advice. The business-administration adapter is read-only; business writes remain on the legacy path pending full Core approval, execution and recovery migration.
- This addition does not change the platform-wide rule: one Core ingress and task owner for every service, with capability-specific deterministic adapters and no independent natural-language gates.

### Tender destination crosswalk correction (18 December 2026)

- The canonical `TENDERS` destination now maps to both `public.tenders` (the dedicated `PUBLIC_TENDERS` / `public.procurement` capability) and `business.tenders` (the preserved legacy heavyweight guidance). This keeps procurement first-class without losing the existing business-facing guide.
- A focused regression test asserts both mappings and verifies `PUBLIC_TENDERS` resolves only to `public.tenders`. The broader catalogue tests continue to require every canonical destination to map to existing feature entries, every Core intent to have a feature entry, and every legacy source file to be represented.
- This is inventory/routing completeness, not tender execution readiness: `public.procurement` remains disabled until a deterministic adapter and full source-verification, approval, receipt and recovery parity are implemented.



## Explicit Core 2.0 intent contracts for the 18 heavyweight verticals (18 December 2026)

The 18 heavyweight verticals remain preserved as the platform's anchor service families. Their source modules, Rule Books, guides, education/employment domains, destination registry, business back office and regression suites are retained. The crosswalk now declares explicit `intentIds` for every vertical and verifies each intent through the canonical Core schema, capability registry, intent-scoped entity schema, confidence threshold and preserved feature catalogue.

Seven additional canonical intents remove broad-intent ambiguity:
- `ACCOMMODATION` — rentals, leases, short/long stays and tenant screening.
- `IMMIGRATION_DIASPORA` — visas, permanent residence, citizenship and diaspora administration.
- `FAMILY_LIFE_EVENTS` — births, marriages, deaths, estates, lobola and customary family-event navigation.
- `PROPERTY_MUNICIPAL` — property transfers/valuations and municipal property matters.
- `GROUPS_STOKVELS` — stokvels, burial societies, buying pools, churches, clubs and co-operatives.
- `PUBLIC_SERVICE_GOVERNMENT` — national/provincial/municipal departments, SOEs and public-service grievances.
- `SAFETY_SECURITY` — personal safety, SAPS navigation, protection and victim support.

These intents are included in the model's structured-output allowlist, deterministic intent-to-capability mapping, exact-evidence entity schema and confidence thresholds. Interpreter instructions distinguish them from neighbouring jobs, travel, generic business, legal, government and payment requests. Existing intents continue to anchor Education, Home Affairs, SASSA, Health, Jobs, Business, Tenders, Legal, Transport, Finance and Insurance.

**Scope boundary:** only e-hailing ride booking and driver dispatch remain parked. Vehicle/driver/operator licensing, vehicle registration, fines, scholar transport, courier and goods transport continue in scope. The crosswalk and tests do not claim live provider access or full task-runtime migration: capabilities without a registered deterministic adapter remain disabled at runtime. Next migration work must connect these contracts to durable task adapters and the production Core ingress while preserving existing state and recovery semantics.

Regression coverage now checks every vertical's declared intents exist in `CORE_INTENTS`, route only to one of its declared Core capability IDs, have entity/confidence contracts, and resolve to one of that vertical's preserved feature entries. The same test continues to assert exactly 18 verticals and e-hailing as the sole parked workflow.


## Constitution and 18 Rule Book preservation manifest (18 December 2026)

The canonical preservation inventory now lives in `src/core/planning/constitutionManifest.js`. It records the nine numbered Constitution pillars, the separately retained Gallery Watch lock layer, all 18 named product Rule Books, the exact 14 Professional Work OS professions, all 18 heavyweight anchor IDs, current Rule Book registry evidence and the non-negotiable Core migration invariants. Regression coverage lives in `tests/core-v2-constitution-manifest.test.js`.

### Preservation rules

- The 18 product Rule Books and the 18 heavyweight anchor verticals are separate inventories. They overlap but are not interchangeable; neither count is used to infer the other.
- Professional Work OS is exactly: Lawyer, CA, Doctor, Estate Agent, Trades, Tutor, Recruiter, Architect, Beauty, Auto, Cleaning, Broker, IT, Driving School. This list must not be expanded, substituted or collapsed during migration.
- Gallery Watch remains the unnumbered lock / anti-impersonation layer, as explicitly requested; it is not silently promoted back into the numbered pillars or redefined as a complete implementation.
- The 18 Rule Books retain their supplied scopes. E-Hailing remains parked only for ride booking and driver dispatch; its presence in the manifest does not park any other transport service.
- The Rule Book evidence is deliberately honest: `src/lib/heavyweightGuides.js` contains 18 guidance entries; `src/lib/ruleBookRegistry.js` currently registers five executable deterministic flows (`NSFAS`, `QUOTE`, `TRADES`, `HOME_AFFAIRS`, `ACCOMMODATION`); legacy scenario handlers declare 19 Rule Book labels. These are three different evidence classes, not 42 executable flows.
- A manifest entry is not a runtime adapter, provider integration, approval, production deployment or claim of task completion. Runtime availability must continue to be derived from actual deterministic adapter registration and exact supported-intent allowlists.

### Constitution-to-Core implementation boundary

The manifest records the target contract; it does not pretend the entire target is already implemented. The current known gaps remain:
- Core 2.0 is not yet instantiated as the production Worker's sole orchestration runtime; legacy session and Rule Book paths still require containment and parity migration.
- The Compiler Card exists in legacy routing, but full Core-owned task lifecycle and follow-through are not yet proven for every request.
- Constitution invariants are not yet demonstrated as one authoritative enforcement contract across every execution path.
- Sentinel source exists, but universal action-time enforcement of trifecta checks, egress allowlists and blast-radius caps is not yet proven.
- Consciousness components exist, but complete user-scoped non-portability, continuity and full-request deletion lifecycle is not yet proven.
- Financial Identity has legacy declarations; verified evidence ingestion, consent, provenance and credit-record integrations are not established.
- Native iOS/Android Share Extension implementation has not been located in the current source audit.
- One-Tap approval infrastructure exists, but universal action-specific enforcement and crash-safe recovery remain open.
- Gallery Watch requires a defined contract and implementation audit; no complete implementation is claimed.
- Tool Connections and Stub must be treated as separate connection/adapter contracts, with least-privilege scopes and per-action approval. A connection is not blanket authority to write.

The migration sequence remains: preserve and inventory each source journey; bind every natural-language request and follow-up to Core; compile a typed task; apply Constitution and Sentinel checks; prepare an immutable action-specific preview; obtain the matching one-tap approval; execute only deterministic validated code; reconcile provider outcomes; then update user-scoped memory. No legacy source, Rule Book or state may be removed until parity, continuity, authorization, idempotency and recovery are independently tested.

## Production ingress cutover — verified remaining blocker (19 December 2026)

A source inspection of the exact PR head confirms that production ingress is not yet Core-owned:

- `src/worker.js` imports `interpretWhatsAppWithCore` and invokes it as the front-door classifier.
- The production Worker does not import or instantiate `createCoreV2Runtime`, and does not call the runtime's `coordinateInbound` or `coordinateInboundEnvelope` methods.
- The only Worker-to-Core coordinator invocation is behind the explicitly test-only dependency `internalDeps.coordinateCoreInboundForTest`. Its comment confirms production does not supply this dependency.
- After classification, `src/worker.js` continues to consume `frontDoorTasks` through Worker-local memory, Google, employment, session and other legacy handlers. This means classification is shared, but task ownership and execution are not yet universally owned by Core.
- The Core coordinator currently has a deliberate `handoffToWorker` path for unavailable capabilities and legacy journey context. That path is useful during migration rehearsal but cannot remain as the final architecture for in-scope requests.

### Required migration work before cutover

1. Compose Core runtime in the authenticated production Worker using the real D1, AI, encryption and sender-ownership dependencies.
2. Connect the already-claimed WhatsApp event to Core's durable inbound-event lifecycle without weakening deduplication, sender-lock fencing, replay or uncertain-outcome recovery.
3. Define a deterministic result renderer for Core task outcomes, including questions, prepared read views, prepared drafts, multi-intent tasks, queued work and safe failures.
4. Migrate every in-scope legacy handler to a Core task/journey adapter or an explicitly typed modality/connection adapter. Preserve the existing service implementations behind those adapters; do not create a second intent gate.
5. Exercise active legacy journey continuation and interruption before any ownership transfer. A legacy journey must be imported or deliberately continued by its existing owner until parity is proven; it must not be silently treated as absent.
6. Remove production legacy natural-language execution fallback only after every in-scope intent and modality has a registered adapter and the full replay, recovery, authorization and regression matrix passes.

**Cutover status: NOT READY.** No production route has been changed by this audit update. No tests, merge or deployment are claimed.


## Project workspace authority binding

- Added migration `0077_core_v2_project_workspace_authority.sql` for an explicit, insert-only workspace-to-organisation binding. It stores the organisation and optional business scope; it does not infer authority from a workspace ID or WhatsApp message.
- Added `createD1ProjectWorkspaceAuthority`: provisioning requires an active `organization.manage` grant; a business-scoped binding must reference an active business belonging to that organisation.
- Runtime resolution requires an active organisation, active membership for the requesting actor, an active workspace binding and, where applicable, an active business in the same organisation.
- A workspace can be bound only once through this API. Unknown workspaces and workspaces containing projects owned by multiple actors are rejected. Rebinding requires a separately audited revoke/reprovision workflow.
- This is a trusted authority foundation, not a completed production project-management cutover. The default Worker still does not compose Core as its execution runtime; production must provision bindings through a trusted server workflow and pass the resolver into Core. Project write commands remain outside Core's action-specific approval lifecycle.
- New tests cover denied provisioning, business-scope validation, active membership resolution and invalid identifiers. They have been added but not run against this branch.


## Personal memory capture

- Registered a Core task adapter for the validated `PERSONAL_MEMORY` intent only. It accepts high-confidence, user-grounded facts explicitly about the authenticated user, checks the existing Personal Vault Durable Object's consent and category settings, and writes through the existing encrypted personal-memory store.
- Economic activity is recorded through the dedicated economic evidence recorder and remains explicitly `USER_DECLARED`; natural-language capture cannot mark an event provider-confirmed or paid.
- The Core task stores only the capture outcome and opaque memory ID, not the fact text or PIN. Stable inbound-event references preserve idempotent retries.
- `PERSONAL_MEMORY_MANAGEMENT` remains unsupported by this adapter. The existing management flow requires a PIN and explicit confirmation; migrating it through an ordinary persisted Core journey would risk retaining the PIN, so it is not enabled until a secret-safe one-shot handoff is implemented.
- New adapter tests cover consent/category gating, self/high-confidence restrictions, economic evidence classification and replay. They have been added but not run against this branch.


## Project command execution

- Added a deterministic `core-projects` execution connector for typed project commands. Preparation now calls a trusted D1 service preview that validates the command against current project state and live organisation grants, binds it to the current project version, and performs no writes or approval consumption.
- The connector is registered only when the trusted project service exposes command application, project-specific approval issuance and command-status verification.
- Execution is available only through Core's universal action/task/payload/preview-bound single-use approval gateway. The project service independently rechecks organisation membership and the command-specific permission.
- Schedule baseline, budget baseline, procurement award and project closeout commands additionally issue and consume the existing project-specific, action-, actor-, project-, payload- and version-bound approval. The project approval ledger and D1 service now explicitly support all four, and persistence uncertainty after consuming any of them is reported as non-retryable.
- Verification re-reads the persisted project and confirms the exact command event, actor, type and resulting project version.
- This is an execution connector, not yet a WhatsApp intent route. No natural-language command schema or production ingress route has been added; project write journeys remain unavailable to users until that typed route and its tests are completed. Nine focused adapter tests cover read-only preview, allowlisting, Core approval, all four project-specific approval paths, actor binding and persisted-event verification. Additional D1 preview and approval-ledger tests have been added; none have been run against this branch.
