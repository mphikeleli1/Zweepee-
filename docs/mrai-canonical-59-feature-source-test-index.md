# Canonical 59-Feature Source and Test Index
**Source:** `src/core/planning/featureCatalog.js` at audited branch head `7761b10af1cd3a969fabb9a148834550ba1c7ea3`  
**Generated row count:** 59  
**Purpose:** exact index of the catalogue's declared modules and regression-test references for the next handler/state trace pass.

## Interpretation

This document is a faithful extraction of the 59 feature declarations. The source-module and test paths are *declared references*, not proof that every handler call site, state transition, provider operation or failure path has been inspected. The open trace marker is intentional.

Every feature entry is constructed with `availability: NOT_YET_VERIFIED` and `migrationStatus: NOT_STARTED` by default. Do not interpret inclusion here as live service status or Core adapter availability. Runtime and production truth are separately described in `mrai-feature-catalogue-runtime-truth-audit.md`.

**Trace status vocabulary**
- `OPEN`: exact dispatch, state, approval, provider and recovery evidence has not yet been established for this feature.
- A future update may mark an individual dimension VERIFIED only with exact source function, state owner, test and (where relevant) provider evidence.
- No entry is considered complete merely because a source module or test file is listed.

## Feature index

### 1. `privacy.account_management` — Personal account deletion and data erasure
- **Canonical intents:** `ACCOUNT_MANAGEMENT`
- **Declared source modules:** `src/privacy/accountErasure.js`, `src/whatsapp/sessionEngine.js`
- **Declared regression tests:** `tests/privacy-account-erasure.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 2. `profile.personal_details` — User-declared personal profile details
- **Canonical intents:** `PROFILE_MANAGEMENT`
- **Declared source modules:** `src/whatsapp/sessionEngine.js`
- **Declared regression tests:** `tests/core-v2-interpretation.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 3. `employment.cv_profile` — Candidate onboarding, CV profile and CV editing
- **Canonical intents:** `JOB_SEEKING`, `CV_REQUEST`
- **Declared source modules:** `src/employment/jobOnboarding.js`, `src/employment/commands.js`, `src/employment/journeyEngine.js`, `src/employment/candidateAccess.js`, `src/employment/cvBuilder.js`, `src/employment/cvProfileExtraction.js`, `src/employment/professionalCareer.js`, `src/employment/resumeStorage.js`
- **Declared regression tests:** `tests/employment-cv-profile-extraction.test.js`, `tests/employment-cv-academic.test.js`, `tests/resume-storage.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 4. `employment.cv_documents` — ATS CV generation in PDF and DOCX
- **Canonical intents:** `CV_REQUEST`
- **Declared source modules:** `src/employment/cvPdf.js`, `src/employment/cvDocx.js`
- **Declared regression tests:** `tests/employment-cv-pdf.test.js`, `tests/employment-document-formats.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 5. `employment.job_matching` — Job discovery, matching and vacancy feeds
- **Canonical intents:** `JOB_SEEKING`
- **Declared source modules:** `src/employment/jobAggregator.js`, `src/employment/vacancyFeeds.js`, `src/employment/activeJourneyIntent.js`, `src/employment/dpsaVacancyParser.js`, `src/employment/intelligence.js`, `src/employment/sourceHealth.js`, `src/employment/sourceRegistry.js`, `src/employment/z83.js`
- **Declared regression tests:** `tests/employment-matching.test.js`, `tests/employment-vacancy-feed.test.js`, `tests/vacancy-feeds.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 6. `employment.application_lodging` — Candidate application packs and permitted application submission
- **Canonical intents:** `JOB_SEEKING`, `APPLICATION_ANSWER_CORRECTION`, `APPLICATION_PACK_ANSWER`
- **Declared source modules:** `src/employment/professionalCareer.js`, `src/employment/readinessPack.js`, `src/employment/leverApplicationAdapter.js`, `src/employment/leverCredentials.js`, `src/commerce/saSubmissionChannels.js`, `src/commerce/submissionPartnerAdapter.js`, `src/core/adapters/applicationPackJourney.js`
- **Declared regression tests:** `tests/employment-professional-career.test.js`, `tests/core-v2-application-pack-journey.test.js`, `tests/lever-application-adapter.test.js`, `tests/submission-channels.test.js`, `tests/submission-partner-adapter.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 7. `public.tenders` — Public tender discovery, supplier readiness and bid submission preparation
- **Canonical intents:** `PUBLIC_TENDERS`
- **Declared source modules:** `src/commerce/saApiStack.js`, `src/lib/destinationRegistry.js`, `src/lib/heavyweightGuides.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`, `tests/all.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 8. `education.profile_and_application_domain` — Separate guardian, learner and tertiary-student profiles with an application lifecycle contract
- **Canonical intents:** `EDUCATION_APPLICATION`
- **Declared source modules:** `src/education/domain.js`, `src/education/d1EducationStore.js`
- **Declared regression tests:** `tests/education-domain.test.js`, `tests/education-d1-store.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 9. `food.restaurant_discovery` — Restaurant discovery and intent handling
- **Canonical intents:** `FOOD_GROCERY_ORDER`
- **Declared source modules:** `src/commerce/publicRestaurantIntent.js`, `src/commerce/restaurantMenus.js`
- **Declared regression tests:** `tests/restaurantDiscovery.test.js`, `tests/publicRestaurantIntent.test.js`, `tests/restaurantMenus.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 10. `food.menu_catalog` — Restaurant menus, catalogues and menu media
- **Canonical intents:** `FOOD_GROCERY_ORDER`
- **Declared source modules:** `src/commerce/restaurantMenus.js`, `src/agents/catalogExtractor.js`
- **Declared regression tests:** `tests/restaurantMenus.test.js`, `tests/restaurantMenuImage.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 11. `food.click_collect` — Public restaurant click-and-collect ordering
- **Canonical intents:** `FOOD_GROCERY_ORDER`
- **Declared source modules:** `src/commerce/publicClickCollect.js`
- **Declared regression tests:** `tests/publicClickCollect.test.js`, `tests/portal-handoff-whatsapp.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 12. `food.delivery_checkout` — Food cart, pricing, courier delivery, checkout and order fulfilment
- **Canonical intents:** `FOOD_GROCERY_ORDER`, `GIFT_OR_DELIVERY_TO_OTHER`
- **Declared source modules:** `src/commerce/foodPricing.js`, `src/commerce/foodOrderOperations.js`, `src/commerce/foodPreferences.js`, `src/commerce/changeHandler.js`, `src/commerce/aggregator.js`, `src/commerce/adapters/interface.js`, `src/commerce/adapters/onecart.js`, `src/commerce/adapters/universal.js`, `src/transport/aggregator.js`
- **Declared regression tests:** `tests/foodCheckout.test.js`, `tests/foodPricing.test.js`, `tests/paystack-courier-retry.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 13. `food.payments_refunds` — Food payment settlement, refunds and reconciliation
- **Canonical intents:** `FOOD_GROCERY_ORDER`, `MONEY_PAYMENTS`
- **Declared source modules:** `src/commerce/foodPaymentSettlement.js`, `src/commerce/foodRefunds.js`, `src/commerce/foodSettlementReconciliation.js`, `src/payments/paystack.js`
- **Declared regression tests:** `tests/foodPaymentSettlement.test.js`, `tests/foodRefunds.test.js`, `tests/foodSettlementReconciliation.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 14. `business.profiles_ledger` — Business profiles, customer records and ledgers
- **Canonical intents:** `BUSINESS_HELP`
- **Declared source modules:** `src/agents/businessAgent.js`, `src/whatsapp/sessionEngine.js`, `src/lib/bizProfile.js`, `src/lib/bizLedger.js`
- **Declared regression tests:** `tests/biz-profile-storage.test.js`, `tests/biz-ledger-storage.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 15. `business.quote_preparation` — General quotes and trades quotes
- **Canonical intents:** `BUSINESS_HELP`, `TRADES_HIRE`
- **Declared source modules:** `src/whatsapp/sessionEngine.js`, `src/whatsapp/regressionHandlers.js`, `src/agents/businessAgent.js`, `src/lib/quoteRuleBook.js`, `src/lib/tradesRuleBook.js`, `src/lib/tradesIntent.js`
- **Declared regression tests:** `tests/adaptive-trades.test.js`, `tests/trades-intent-routing.test.js`, `tests/trades-quote-prefill-regressions.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 16. `business.invoice_preparation` — Invoice preparation and business documents
- **Canonical intents:** `BUSINESS_HELP`
- **Declared source modules:** `src/whatsapp/sessionEngine.js`, `src/agents/businessAgent.js`, `src/lib/quoteRuleBook.js`, `src/lib/bizLedger.js`
- **Declared regression tests:** `tests/all.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 17. `google.gmail` — Gmail read, draft and send workflows
- **Canonical intents:** `WORK_ASSISTANT`, `GOOGLE_ACCOUNT_STATUS`, `GOOGLE_ACCOUNT_CONNECT`, `GOOGLE_GMAIL_READ`, `GOOGLE_GMAIL_REPLY`, `GOOGLE_GMAIL_ARCHIVE`, `GOOGLE_GMAIL_TRASH`
- **Declared source modules:** `src/integrations/gmail.js`
- **Declared regression tests:** `tests/gmail.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 18. `google.drive_docs` — Google Drive and Docs read/write workflows
- **Canonical intents:** `WORK_ASSISTANT`, `GOOGLE_ACCOUNT_STATUS`, `GOOGLE_ACCOUNT_CONNECT`, `GOOGLE_DRIVE`, `GOOGLE_DOCS_CREATE`
- **Declared source modules:** `src/integrations/googleWorkspace.js`
- **Declared regression tests:** `tests/google-workspace.test.js`, `tests/google-oauth-state.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 19. `google.calendar` — Google Calendar and scheduling workflows
- **Canonical intents:** `WORK_ASSISTANT`, `GOOGLE_ACCOUNT_STATUS`, `GOOGLE_ACCOUNT_CONNECT`, `GOOGLE_CALENDAR`
- **Declared source modules:** `src/integrations/googleWorkspace.js`, `src/commerce/tripManagement.js`, `src/lib/accommodationRuleBook.js`
- **Declared regression tests:** `tests/google-workspace.test.js`, `tests/scheduled-jobs.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 20. `payments.rails` — Paystack, PayFast and PayShap payment workflows
- **Canonical intents:** `MONEY_PAYMENTS`
- **Declared source modules:** `src/payments/paystack.js`, `src/payments/payfast.js`, `src/payments/payshap.js`
- **Declared regression tests:** `tests/payshap.test.js`, `tests/paystack-courier-retry.test.js`, `tests/execution.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 21. `transport.ground` — Transport discovery, multi-stop trips and provider aggregation
- **Canonical intents:** `MOVING_TRANSPORT`, `TRAVEL_BOOKING`
- **Declared source modules:** `src/transport/aggregator.js`, `src/transport/multistop.js`, `src/commerce/tripManagement.js`
- **Declared regression tests:** `tests/execution-engine.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 22. `transport.courier` — Courier quote and booking adapters
- **Canonical intents:** `MOVING_TRANSPORT`, `FOOD_GROCERY_ORDER`
- **Declared source modules:** `src/commerce/adapters`, `src/commerce/aggregator.js`, `src/transport/aggregator.js`
- **Declared regression tests:** `tests/foodCheckout.test.js`, `tests/paystack-courier-retry.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 23. `travel.flights` — Flight search, booking preparation, check-in and disruption handling
- **Canonical intents:** `TRAVEL_BOOKING`
- **Declared source modules:** `src/commerce/aeronologyAdapter.js`, `src/commerce/duffelFlight.js`, `src/commerce/consortiumFlight.js`, `src/commerce/checkinAdapter.js`, `src/commerce/checkinWorker.js`, `src/commerce/disruptionMonitor.js`, `src/commerce/flightIssue.js`, `src/commerce/changeHandler.js`
- **Declared regression tests:** `tests/execution.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 24. `communication.whatsapp` — WhatsApp inbound/outbound, onboarding, branding and interactive UI
- **Canonical intents:** `OTHER`
- **Declared source modules:** `src/worker.js`, `src/intentLayer.js`, `src/whatsapp/aiReply.js`, `src/whatsapp/transport.js`, `src/whatsapp/onboarding.js`, `src/whatsapp/branding.js`, `src/whatsapp/uiBuilder.js`, `src/whatsapp/inboundActionLedger.js`, `src/whatsapp/inboundQuarantine.js`, `src/whatsapp/inboundRecovery.js`, `src/whatsapp/inboundPayloadCrypto.js`, `src/whatsapp/coreInboundEventCallbacks.js`, `src/whatsapp/journeyCheckpoint.js`, `src/whatsapp/regressionHandlers.js`, `src/whatsapp/round2Handlers.js`, `src/whatsapp/ruleBookRender.js`, `src/whatsapp/sessionEngine.js`, `src/whatsapp/sessionLock.js`
- **Declared regression tests:** `tests/greenapi.test.js`, `tests/greenapi-webhook-auth.test.js`, `tests/whatsapp-inbound-dedupe.test.js`, `tests/whatsapp-branding.test.js`, `tests/whatsapp-core-inbound-callbacks.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 25. `communication.voice` — Voice notes, transcription and outbound voice calling
- **Canonical intents:** `OTHER`
- **Declared source modules:** `src/voice.js`, `src/voiceCalling/krosai.js`
- **Declared regression tests:** `tests/voice.test.js`, `tests/krosaiVoiceCalling.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 26. `agents.personal_business` — Personal and business AI agents and self-awareness
- **Canonical intents:** `WORK_ASSISTANT`, `BUSINESS_HELP`
- **Declared source modules:** `src/agents/personalAgent.js`, `src/agents/businessAgent.js`, `src/agents/factory.js`, `src/agents/selfAwareness.js`
- **Declared regression tests:** `tests/ai.test.js`, `tests/self-awareness.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 27. `agents.network_mcp_a2a` — Agent discovery, interoperability, MCP and A2A
- **Canonical intents:** `WORK_ASSISTANT`
- **Declared source modules:** `src/network/discovery.js`, `src/network/interop.js`, `src/network/matching.js`, `src/network/mcpServer.js`, `src/trust/a2aCommerce.js`
- **Declared regression tests:** `tests/mcp-a2a-rate-limit.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 28. `services.home_affairs` — Home Affairs / DHA identity, civil registration, passport, visa and record services
- **Canonical intents:** `GOV_APPLICATION`, `IMMIGRATION_DIASPORA`, `FAMILY_LIFE_EVENTS`
- **Declared source modules:** `src/lib/homeAffairsRuleBook.js`, `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saSubmissionChannels.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 29. `housing.rental_disputes` — Rental Housing Tribunal and tenant/landlord dispute preparation
- **Canonical intents:** `COMPLAINT_DISPUTE`, `LEGAL_HELP`
- **Declared source modules:** `src/lib/accommodationRuleBook.js`, `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 30. `housing.residential_accommodation` — Residential accommodation and housing dispute preparation
- **Canonical intents:** `COMPLAINT_DISPUTE`
- **Declared source modules:** `src/lib/accommodationRuleBook.js`, `src/lib/destinationRegistry.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/rulebook.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 31. `property.rental_management` — Property rentals, rent collection and property management
- **Canonical intents:** `BUSINESS_HELP`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/whatsapp/round2Handlers.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 32. `consumer.subscriptions` — Subscription, cellphone, fibre and recurring-service cancellations
- **Canonical intents:** `COMPLAINT_DISPUTE`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/whatsapp/round2Handlers.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 33. `services.sassa` — SASSA grants, status, reviews and appeal preparation
- **Canonical intents:** `SASSA`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/whatsapp/round2Handlers.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 34. `services.nsfas` — NSFAS student funding, applications, allowances and appeals
- **Canonical intents:** `NSFAS`, `EDUCATION_APPLICATION`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/nsfasRuleBook.js`, `src/lib/destinationRegistry.js`, `src/education/domain.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`, `tests/education-domain.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 35. `services.sars` — SARS tax, eFiling, tax compliance, customs and declarations
- **Canonical intents:** `TAX_SARS`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 36. `business.cipc_compliance` — CIPC company registration, annual returns and beneficial ownership
- **Canonical intents:** `BUSINESS_REGISTRATION`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`, `src/commerce/saSubmissionChannels.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/submission-channels.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 37. `services.municipal` — Municipal accounts, rates, utilities, traffic fines and municipal applications
- **Canonical intents:** `GOV_APPLICATION`, `COMPLAINT_DISPUTE`, `PROPERTY_MUNICIPAL`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 38. `business.tenders` — Government tender discovery, preparation and submission-channel guidance
- **Canonical intents:** `BUSINESS_HELP`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saSubmissionChannels.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 39. `travel.accommodation` — Hotels, guesthouses and short-stay accommodation discovery and booking preparation
- **Canonical intents:** `TRAVEL_BOOKING`, `ACCOMMODATION`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/tripManagement.js`, `src/lib/accommodationRuleBook.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 40. `services.health_registers` — Health-service navigation and professional-register referrals
- **Canonical intents:** `HEALTH_REFERRAL`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 41. `services.legal_directory` — Legal-service navigation and practitioner-directory referrals
- **Canonical intents:** `LEGAL_HELP`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 42. `services.ccma` — CCMA and labour-dispute preparation and referral
- **Canonical intents:** `LEGAL_HELP`, `COMPLAINT_DISPUTE`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 43. `services.financial_referrals` — Insurance and regulated financial-service referrals
- **Canonical intents:** `INSURANCE`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/professionalAdvicePolicy.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 44. `payments.remittance` — Cross-border remittance and money-transfer navigation
- **Canonical intents:** `MONEY_PAYMENTS`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/payments/paystack.js`, `src/payments/payfast.js`, `src/payments/payshap.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 45. `services.vehicle_licensing` — Vehicle, driver and operator licensing preparation
- **Canonical intents:** `GOV_APPLICATION`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saApiStack.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 46. `business.agriculture` — Agriculture, farming and agricultural-business service navigation
- **Canonical intents:** `BUSINESS_HELP`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 47. `business.regulatory` — Business permits, CIDB, PSIRA, NPO, SETA and regulatory registrations
- **Canonical intents:** `BUSINESS_REGISTRATION`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/commerce/saSubmissionChannels.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/submission-channels.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 48. `payments.stokvel` — Stokvel administration, contribution records and payout preparation
- **Canonical intents:** `MONEY_PAYMENTS`, `GROUPS_STOKVELS`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/lib/bizLedger.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 49. `productivity.work_automation` — External business-tool automation and connected-workflow preparation
- **Canonical intents:** `WORK_ASSISTANT`
- **Declared source modules:** `src/lib/heavyweightGuides.js`, `src/lib/destinationRegistry.js`, `src/network/interop.js`, `src/network/mcpServer.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/mcp-a2a-rate-limit.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 50. `services.sa_navigation` — South African government/service destination navigation and administrative guidance
- **Canonical intents:** `GOV_APPLICATION`, `NSFAS`, `SASSA`, `TAX_SARS`, `LEGAL_HELP`, `HEALTH_REFERRAL`, `PROPERTY_MUNICIPAL`, `PUBLIC_SERVICE_GOVERNMENT`
- **Declared source modules:** `src/whatsapp/ruleBookRender.js`, `src/whatsapp/regressionHandlers.js`, `src/whatsapp/round2Handlers.js`
- **Declared regression tests:** `tests/destination-registry.test.js`, `tests/rulebook.test.js`, `tests/heavyweight-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 51. `commerce.marketplace` — Buy/sell listings and retail shopping
- **Canonical intents:** `SELL_ITEM`, `BUY_USED_ITEM`, `RETAIL_SHOPPING`
- **Declared source modules:** `src/commerce/aggregator.js`, `src/agents/catalogExtractor.js`
- **Declared regression tests:** `tests/ai.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 52. `business.sa_submission` — South African portal and partner submission channels
- **Canonical intents:** `GOV_APPLICATION`, `NSFAS`, `SASSA`
- **Declared source modules:** `src/commerce/saApiStack.js`, `src/commerce/saSubmissionChannels.js`, `src/commerce/submissionPartnerAdapter.js`, `src/lib/destinationRegistry.js`, `src/lib/heavyweightGuides.js`, `src/lib/homeAffairsRuleBook.js`, `src/lib/nsfasRuleBook.js`, `src/lib/ruleBookEngine.js`, `src/lib/ruleBookRegistry.js`
- **Declared regression tests:** `tests/submission-channels.test.js`, `tests/submission-partner-adapter.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 53. `automation.scheduled` — Scheduled jobs, reminders and automated runs
- **Canonical intents:** `WORK_ASSISTANT`
- **Declared source modules:** `src/execution/runtime.js`, `src/lib/scheduledJobs.js`
- **Declared regression tests:** `tests/scheduled-jobs.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 54. `employment.employer_legacy` — Legacy employer registration, recruitment and contract modules retained for compatibility; excluded from Phase 1 candidate-facing scope
- **Canonical intents:** None (retained compatibility/platform capability)
- **Declared source modules:** `src/employment/employerRecruitment.js`, `src/employment/msaContract.js`
- **Declared regression tests:** `tests/employer-recruitment.test.js`, `tests/lever-employer-credentials.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 55. `platform.browser_automation` — Cloudflare Browser Run and bounded browser automation
- **Canonical intents:** None (retained compatibility/platform capability)
- **Declared source modules:** `src/commerce/cloudflareBrowserRun.js`
- **Declared regression tests:** `tests/browser-run-ssrf-containment.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 56. `platform.user_vault` — Encrypted owner-scoped user document Vault foundation; not yet enabled for WhatsApp actions
- **Canonical intents:** `CV_REQUEST`, `EDUCATION_APPLICATION`
- **Declared source modules:** `src/vault/encryptedVaultStore.js`
- **Declared regression tests:** `tests/encrypted-vault-store.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 57. `trust.security_privacy` — Anti-abuse, scam prevention, disputes, privacy, erasure and rate limits
- **Canonical intents:** `COMPLAINT_DISPUTE`, `OTHER`, `SAFETY_SECURITY`
- **Declared source modules:** `src/trust/antiAbuse.js`, `src/trust/scamPrevention.js`, `src/trust/disputes.js`, `src/trust/p2pFeatures.js`, `src/privacy/accountErasure.js`, `src/security/apiRateLimit.js`, `src/sentinel/sentinel.js`, `src/lib/professionalAdvicePolicy.js`, `src/lib/sentinelGate.js`
- **Declared regression tests:** `tests/privacy-account-erasure.test.js`, `tests/api-rate-limit.test.js`, `tests/browser-run-ssrf-containment.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 58. `platform.conversation_ux_and_state` — Language, text polish, AI optimisation, shared state and routing support
- **Canonical intents:** `RESUME_SAVED_TASK`, `SMALL_TALK_GREETING`
- **Declared source modules:** `src/lib/aiOptimizer.js`, `src/lib/i18n.js`, `src/lib/money.js`, `src/lib/pricing.js`, `src/lib/router.js`, `src/lib/stateMachine.js`, `src/lib/textPolish.js`
- **Declared regression tests:** `tests/ai.test.js`, `tests/orchestration-truth.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.

### 59. `execution.audit_reconciliation` — Idempotency, action ledger, execution audit and reconciliation
- **Canonical intents:** `MONEY_PAYMENTS`, `BUSINESS_HELP`
- **Declared source modules:** `src/execution/d1Store.js`, `src/execution/index.js`, `src/execution/runtime.js`, `src/whatsapp/inboundActionLedger.js`, `src/lib/executionEngine.js`, `src/lib/idempotency.js`, `src/lib/ledger.js`
- **Declared regression tests:** `tests/execution-engine.test.js`, `tests/idempotency-owner.test.js`, `tests/whatsapp-inbound-action-ledger.test.js`
- **Handler/state/approval/provider/recovery trace:** OPEN — not yet proven by this catalogue entry.


## Required trace fields to add before any feature can be called migrated

For each feature, inspect and record:
1. Worker route / ingress and exact function.
2. Natural-language interpretation contract and canonical intent.
3. Actual legacy handler, Rule Book and call site.
4. Core capability ID, adapter implementation identity and supported-intent allowlist.
5. Session keys, journey/task IDs, D1 tables, KV keys, Durable Objects, queues and provider records.
6. Authoritative owner for every read/write; cache versus durable checkpoint.
7. External side effects, typed action, exact approval and approval-consumption function.
8. Provider credential/scope, environment, verified operation, receipt and reconciliation.
9. Idempotency key, retry, timeout, cancellation, duplicate and UNCERTAIN recovery.
10. Tests proving normal flow, interruption, context switch, replay, revocation, partial failure and cross-organisation isolation.
11. Data classification, confidentiality boundary, retention and deletion path.
12. Production cutover state and explicit release approval.

## Known cross-feature constraints

- Employment Phase 1 remains candidate-facing: CVs, job matching and candidate-permitted application lodging. Employer recruitment/contracts are retained compatibility modules, not Phase 1 scope.
- Business back office is mandatory: existing legacy profile, quote, invoice, customer, unpaid-invoice and document-send workflows must be preserved while read and write migration is completed safely.
- Food discovery, click-and-collect, delivery checkout, payment, refunds and settlement are separate feature rows and must not be collapsed into one “food connected” claim.
- Government destination navigation, local Rule Books and actual external submissions are separate outcomes. A prepared application is not a submitted application.
- A project/team operating system is not represented as an implemented feature in this catalogue; it is an architectural target requiring first-class domain aggregates and shared authority.
- No Core production cutover, merge or deployment is authorised by this inventory.

## Release boundary

This index is documentation generated from the existing catalogue. It changes no runtime code, schema, customer data, provider credentials or production routing.
