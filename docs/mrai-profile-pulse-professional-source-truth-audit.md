# mrAI Profile, Pulse and Professional Workspace — Source Truth Audit

**Branch:** core2-final-selection-contract-ci  
**Commit checked:** b43ba9223ed74c932040e7d1a20e8ec08cfacb2e  
**Scope:** Source inspection only; not production verification.

## Executive result

The repository has useful foundations, but it does not yet contain a unified, functioning personal digital counterpart or a general Pulse opportunity engine.

The strongest existing building blocks are:
- User Passport Durable Object and PersonalAgent identity/memory foundations.
- Professional operating profiles and adaptive specialist depth packs.
- Durable scheduled-task execution and existing employment feed collection/notification workflows.
- Consent-scoped project reminder reconciliation and WhatsApp delivery.
- Granular Google Workspace OAuth capabilities and provider execution safeguards.
- Tender intent and preparation foundations, but not a verified live public tender feed and submission path.

Connect and extend these foundations. Do not create a parallel profile, scheduler, professional taxonomy or provider execution framework.

## 1. Personal profile and memory

**Inspected source:** src/agents/personalAgent.js, src/whatsapp/onboarding.js, tests/user-passport-do.test.js and the User Passport Durable Object binding in src/worker.js.

### What exists
- PersonalAgent represents one person and can own/link multiple business agents.
- Its memory currently covers addresses, GPS locations, favourite stores, order history, preferences and trusted counterparties.
- Transaction learning records order/store/item/amount/time and delivery address.
- UserPassportDO stores a single passport JSON object in Durable Object storage. Writes are limited to 16 KB and shallow-merge the supplied object.
- WhatsApp onboarding captures a name and location, with optional free-text preferences.
- UniversalPassportEngine declares fixed and service-specific fields for some onboarding flows.

### Gaps
- PersonalAgent memory is an in-memory object in this implementation; it is not a durable, cross-domain event and record store.
- Passport storage is a basic JSON document, not a versioned, provenance-aware profile and memory model.
- The fixed passport field list includes sensitive identity information; it must not be collected by default for unrelated services.
- No unified model was established in this inspection for personal, business and professional workspaces, delegated access, retention, correction, export and deletion.
- There is no demonstrated cross-domain learning pipeline connecting invoices, projects, applications, orders, travel and business records into one useful user context.

**Conclusion:** Reuse Passport and identity foundations, but design a durable, scoped and source-labelled profile/memory model before treating the digital counterpart as a product capability.

## 2. Pulse and proactive attention

**Inspected source:** src/lib/scheduledJobs.js, scheduled handler in src/worker.js, migrations/0015_scheduled_job_runs.sql, migrations/0049_scheduled_job_result_summary.sql, project reminder modules and employment feed/notification modules.

### What exists
- Durable scheduled jobs claim each run in D1, preventing duplicate cron deliveries from repeating the same scheduled task.
- Five-minute cron processing includes project reminder reconciliation and, when required Green-API credentials are configured, bounded WhatsApp reminder delivery.
- Longer maintenance cron runs government/employment vacancy collection, including GovPosts, DPSA document discovery/extraction/promotion, Adzuna, Lever and Greenhouse.
- Employment notification dispatch exists as a distinct scheduled task.
- Project reminders are consent-scoped and use durable reconciliation/delivery state.

### Gaps
- No dedicated Pulse engine, general opportunity registry, user watchlist/matching service, relevance feedback loop or unified cross-domain notification policy was found in the inspected repository tree.
- No Pulse-specific schema/migration or dedicated Pulse source registry was found.
- Existing employment feeds are vertical-specific. They do not establish a general opportunity network for tenders, funding, contracts, property, professional opportunities or business risks.
- Existing project reminders are not the same thing as personalised opportunity discovery.
- The scheduled runner is useful infrastructure, but a scheduler alone does not create Pulse.

**Conclusion:** Extend the existing scheduler and WhatsApp delivery controls. Build Pulse as a domain capability over verified source records, user context, matching, deduplication, feedback and explicit user preferences—not as a new cron framework.

## 3. Opportunity sources and tenders

**Inspected source:** src/employment/vacancyFeeds.js, src/employment/dpsaVacancyParser.js, Core PUBLIC_TENDERS catalogue and procurement documentation, and scheduled employment feed tasks in src/worker.js.

### What exists
- Employment has several source-specific collection paths and candidate notification machinery.
- The branch's PR audit states PUBLIC_TENDERS is a distinct canonical intent.
- Tender guidance/preparation foundations exist.

### Gaps
- Public procurement remains disabled in Core pending a deterministic adapter and verified provider workflow.
- The current tender path is preparation-oriented; it is not proof of a current, verified tender inventory.
- Existing commerce/network matching explicitly refuses to manufacture matches for jobs, property and travel. It must not be repurposed to invent opportunities.

**Conclusion:** Start Pulse with one source that can be legally accessed, refreshed and checked for freshness. For tenders, implement and validate a real source adapter and evidence model before sending opportunity alerts. A preparation guide must never be represented as a live tender.

## 4. Professional operating workspaces

**Inspected source:** src/core/planning/professionalOperatingProfiles.js, src/core/planning/professionalAdaptiveDepth.js, src/core/runtime.js and Core project/execution modules.

### What exists
- Profession-specific operating profiles define practice models, setup areas, workstreams, records, proposed actions, data classes, optional integrations and professional boundaries.
- Adaptive depth packs provide specialist workflows, artefacts, capabilities, tools and boundaries.
- The branch's existing audit records 47 professional profiles and 50 specialist depth packs.

### Gaps
- Profiles and packs describe plans and specialist depth. They are not proof that each listed workflow is executable.
- Every proposed action still needs a real deterministic adapter, durable storage, ownership and permission checks, approval where consequential, provider verification and tests.
- The production Worker has not completed the Core runtime cutover described in PR #296. Do not present the full professional operating system as live.

**Conclusion:** These profiles are the right foundation for "run my practice/business". Build a tailored workspace setup and progressively connect actual operations. Validate each profession with real users and real task comparisons.

## 5. External connections and execution

**Inspected source:** src/integrations/googleWorkspace.js, src/execution/index.js, src/execution/runtime.js and network interoperability modules.

### What exists
- Google Workspace OAuth scopes are capability-specific: Gmail, Calendar, Drive/Docs and an explicit broader Workspace option.
- The execution framework supports action-specific approvals, provider adapters, idempotency and reconciliation for uncertain outcomes.
- External agent interoperability is present as a separate machine-facing capability.

### Gaps
- A provider connector's existence is not proof that a particular user's account is connected or that every operation is implemented.
- External agents calling mrAI are not the same as mrAI using a user's authorised external account.
- Each connected service needs a clear account owner, granted capabilities, revocation path, exact action scope and provider verification.

**Conclusion:** Reuse the execution framework and granular OAuth model. Add only the specific connection and action needed for each workflow.

## 6. Recommended implementation order

1. Finish a focused audit of profile/passport call sites, data ownership, existing workspace/project storage and account deletion/export controls.
2. Define and migrate a canonical profile and memory model with provenance, freshness, workspace boundaries, user controls and retention.
3. Build Pulse's source registry, normalised opportunity records, watch preferences, evidence-backed matching, deduplication, feedback and quiet/frequency controls.
4. Connect one real opportunity source end-to-end. Prefer a source where access rights, freshness and status can be verified.
5. Connect accepted opportunities to existing preparation workflows. Submission remains a separate exact-approval step and only exists where a verified adapter exists.
6. Turn professional operating profiles into user-specific workspace setup and implement shared administrative actions before specialist actions.
7. Test with independent professionals and measure whether mrAI completes real work better, more reliably or more conveniently than their current tools.

## Safety and product truth

- User silence is not consent.
- No generic approval may authorise a different action.
- Never infer eligibility as fact.
- Never fabricate opportunities, source freshness, deadlines or outcomes.
- Keep confidential client/case data isolated and purpose-limited.
- No autonomous professional judgement, engineering sign-off, clinical interpretation, legal advice or financial advice.
- A source record, profile, professional pack or catalogue entry is not proof of a live capability.
- Report capabilities accurately as designed, implemented, tested, integrated or production-verified.
- WhatsApp remains the primary interface. Users should not need to download a separate mrAI app for ordinary use.
