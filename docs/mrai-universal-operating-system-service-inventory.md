# mrAI universal operating-system service inventory

Status: first-pass source inventory and architecture worklist; not an implementation or production-readiness claim.
Branch: core2-final-selection-contract-ci
PR: #296 (draft, open, unmerged)
Inventory basis: `src/core/planning/featureCatalog.js`, `src/core/planning/capabilityRegistry.js`, `src/core/runtime.js`, `src/worker.js`, `docs/core2-capability-ingress-parity-audit.md`, and `docs/core2-state-continuity-map.md`.

## 1. Executive finding

The repository already contains a broad set of South African consumer, employment, commerce, business, government-navigation, travel, communication, automation and security capabilities. The canonical feature catalogue currently contains **59 feature entries**. That is useful source material, but it is not yet a universal operating system.

The current Core capability registry has **24 capability domains**. The current runtime has five built-in registrations (employment candidate, employment CV, food discovery, retail discovery and read-only business back office); this is not complete feature parity. Food discovery does not equal ordering, courier, payment and fulfilment. Employment entry points do not equal complete CV, vacancy and application lifecycle parity. The remaining domains need explicit deterministic adapters before they can execute through the Core task/journey dispatcher.

Most importantly, the catalogue currently has no first-class universal project/programme/portfolio management domain. A generic work assistant or scheduled-task capability is not a substitute for a proper project operating system.

## 2. Source inventory mapped to universal operating-system contexts

The following is the initial domain crosswalk. Existing source modules remain authoritative until each workflow has been migrated and parity-tested.

| Universal context | Existing source feature families | Current evidence / migration concern |
|---|---|---|
| Identity, privacy and personal workspace | account erasure, personal profile, user vault, security/privacy, conversation UX/state | Actor identity and WhatsApp sender binding are not interchangeable. Personal workspace must remain separate from organisation authority. |
| Organisation, legal entities and authority | organisation authority groundwork, business profiles, business registration/compliance, memberships and permissions | Migrations 0067/0068 are narrow groundwork. Generic legal entities, operating units, departments, cross-functional teams, scoped memberships and resource-level policy are not complete. |
| Work and project management | generic work assistant, scheduled automation, reminders, execution audit/reconciliation | No universal project/programme/portfolio aggregate, work breakdown, milestone/dependency graph, schedule/cost baseline, resource capacity, RAID, change control, quality evidence, supplier controls or project roll-up is registered as a first-class capability. |
| Process orchestration and collaboration | WhatsApp journeys, Rule Books, clarification, task/journey lifecycle, automation, notifications | Existing flows are split across actor-owned journeys, legacy sessions and service-specific handlers. Shared queues, multi-person assignment, hand-off and durable cross-team orchestration are not complete. |
| Documents, knowledge and communications | Gmail, Drive/Docs, WhatsApp, voice, browser automation, document generation | Provider state and credentials must remain in their authoritative stores. Media ingress and modality adapters are not fully wired into Core. |
| Commerce, procurement and supply | restaurant discovery/menu, click-and-collect, food checkout, courier, payments/refunds, retail/marketplace, public tenders, supplier/tender readiness | Discovery/preparation is not the same as transactional fulfilment. Procurement must become a reusable project capability with supplier, purchase commitment, delivery and reconciliation evidence. |
| Finance and business operations | business profiles, quotes, invoices, customer/ledger views, payment rails, remittance, stokvels, property/rental management | Back-office reads have a Core adapter; write operations still require typed preparation, action-specific approval, deterministic execution and reconciliation. Finance authority must be legal-entity and resource scoped. |
| People, education and professional services | candidate CVs, job matching, application lodging, education applications, health/legal/CCMA/SASSA/NSFAS/SARS/Home Affairs and other SA service navigation | Candidate Phase 1 boundaries remain. Professional and sensitive records require separate purpose-bound access and qualified human judgement. |
| Mobility, property and field operations | ground transport, courier, flights, accommodation, housing, municipal and vehicle services, agriculture | These can become operational/project workstreams, but their domain-specific provider and safety constraints must remain explicit. |
| Trust, external agents and execution control | MCP/A2A, agent discovery, trust/disputes, inbound action ledger, idempotency, audit/reconciliation | Machine protocols and provider callbacks are distinct ingress classes. Every consequential action still needs deterministic authority, approval, idempotency and outcome reconciliation. |

## 3. Existing feature catalogue coverage

The current 59 catalogue entries, grouped by their principal operating-system context:

- **Identity and platform:** `privacy.account_management`, `profile.personal_details`, `platform.user_vault`, `trust.security_privacy`, `platform.conversation_ux_and_state`, `platform.browser_automation`.
- **Employment and people:** `employment.cv_profile`, `employment.cv_documents`, `employment.job_matching`, `employment.application_lodging`, `employment.employer_legacy` (preserve-only / outside candidate-facing Phase 1).
- **Education and South African public services:** `education.profile_and_application_domain`, `public.tenders`, `services.home_affairs`, `housing.rental_disputes`, `housing.residential_accommodation`, `consumer.subscriptions`, `services.sassa`, `services.nsfas`, `services.sars`, `business.cipc_compliance`, `services.municipal`, `business.tenders`, `services.health_registers`, `services.legal_directory`, `services.ccma`, `services.financial_referrals`, `services.vehicle_licensing`, `business.agriculture`, `business.regulatory`, `services.sa_navigation`, `business.sa_submission`.
- **Commerce and financial operations:** `food.restaurant_discovery`, `food.menu_catalog`, `food.click_collect`, `food.delivery_checkout`, `food.payments_refunds`, `payments.rails`, `payments.remittance`, `payments.stokvel`, `commerce.marketplace`.
- **Business and property operations:** `business.profiles_ledger`, `business.quote_preparation`, `business.invoice_preparation`, `property.rental_management`.
- **Travel and transport:** `transport.ground`, `transport.courier`, `travel.flights`, `travel.accommodation`.
- **Collaboration and integrations:** `google.gmail`, `google.drive_docs`, `google.calendar`, `communication.whatsapp`, `communication.voice`, `agents.personal_business`, `agents.network_mcp_a2a`, `productivity.work_automation`, `automation.scheduled`.
- **Execution assurance:** `execution.audit_reconciliation`.

This catalogue is a preservation inventory. It does not mean that each entry is Core-executable, provider-connected, or production-complete.

## 4. Universal project operating system: missing first-class model

The next architecture must add a project/work-management bounded context without hardcoding industry-specific project types.

### Universal project primitives

- Portfolio, programme, project and subproject.
- Project charter, purpose, outcomes, scope, assumptions and constraints.
- Deliverables, work packages, activities and accountable owners.
- Milestones, dependency graph, schedule baseline, forecast and critical path.
- People, teams, roles, capacity, equipment and other constrained resources.
- Budget baseline, commitments, actuals, forecast, funding and cost controls.
- Procurement packages, suppliers, contracts/commitments, delivery milestones and acceptance evidence.
- Risks, assumptions, issues, dependencies (RAID), decisions and change requests.
- Quality plans, inspections, tests, evidence, non-conformance and acceptance.
- Documents, correspondence, meeting decisions, approvals, reports and immutable history.
- Stage gates, handovers, operational readiness, closeout and lessons learned.

A task is one work item inside this model; a task list is not the project model.

### Project-type profiles, not separate project engines

The engine must support configurable profiles and process templates. A profile supplies domain-specific terminology, required information, work breakdown patterns, evidence types, approval gates, metrics, constraints and specialist tools. Examples:

- **Construction:** design packages, permits, site work, trades, materials, subcontractors, inspections, safety evidence, variations, practical completion and handover.
- **Academic research:** research questions, literature review, ethics approval, protocol, data collection, analysis, reproducibility, publications and dissemination.
- **Marketing:** objectives, audience, positioning, creative production, channels, media spend, launch gates, campaign metrics and optimisation.
- **Software / engineering:** requirements, architecture, design reviews, workstreams, tests, release gates, commissioning and operational support.
- **Agriculture / mining / public programmes / events / community development:** domain-specific phases, resources, regulatory evidence, suppliers, field operations and outcomes.

The profile is configuration and specialist validation—not a separate hardcoded project engine. Unknown project types must still be supported through user-defined deliverables, stages, work item types and policies.

## 5. Universal natural-language interaction contract

All user-facing project operations must be available through ordinary language, including corrections, interruptions, follow-ups and compound requests. Examples include: "Start a construction project"; "We need to research renewable energy"; "Assign the literature review to Lerato"; "The concrete supplier is late"; "What is blocking commissioning?"; "Move the review to Friday"; "Show me the budget forecast"; and "Prepare the board report".

The conversational layer must:
1. Interpret the whole message and detect multiple intents.
2. Resolve the active person, organisation, legal entity, project and work context without silently switching scope.
3. Ask only for missing information that materially affects the next safe step.
4. Draft plans, options and changes in plain language.
5. Present meaningful consequences before approvals.
6. Keep users informed of progress, blockers, decisions and uncertainty.
7. Accept corrections and natural-language updates without forcing users to learn internal terminology.

AI interprets, plans, extracts and explains. Deterministic services validate state, authority, resource scope, policy, dependencies, approvals and typed commands before execution. No AI-generated statement can establish a completed milestone, payment, inspection, legal approval, safety sign-off or provider outcome.

## 6. Cross-cutting controls required for every project type

- Organisation, legal-entity, unit, team and project scopes are explicit and independently authorised.
- A project manager's project authority does not imply organisation administration or professional sign-off.
- Supplier/contractor access is limited to assigned projects, packages and resources.
- Financial commitments and scope changes require exact action-specific approvals and applicable limits.
- Technical, safety, research ethics, legal, clinical and other regulated decisions remain with appropriately qualified people.
- Evidence is versioned, attributable and linked to the exact deliverable or gate.
- Dependency and schedule calculations are deterministic and explainable; AI may propose assumptions but cannot invent dates, quantities, costs or engineering certification.
- Every event is auditable; retries are idempotent; uncertain provider outcomes are reconciled before claiming success.
- Notifications, reminders, escalations and long waits are durable, cancellable and resumable.
- Cross-project and portfolio reporting respects each participant's resource-level access.

## 7. Recommended source-audit and delivery sequence

1. Complete a handler-by-handler inventory for every feature: ingress, actor/context assumptions, state source and key, reads, writes, approvals, provider, retry/recovery, tests and current execution owner.
2. Reconcile the inventory against all 59 feature catalogue entries, all 24 capability domains, the destination registry, Rule Book registry, Worker routes and provider callback routes. Record duplicates, omissions and unreferenced modules.
3. Model the generic organisation/resource/authority system and universal work/project aggregates before creating new migrations. Keep existing migrations immutable.
4. Prototype long-running project orchestration on the existing Cloudflare stack using a disposable environment: approval waits, fan-out, dependency barriers, reminders, cancellation, retries, provider outage, duplicate events, uncertain outcomes, restart and workflow versioning.
5. Prove a multi-organisation engineering programme with several legal entities, departments, cross-functional teams, suppliers, procurement, finance, quality and site workstreams.
6. Prove that the same engine can run academic research and marketing profiles without schema changes or project-engine forks.
7. Only then design versioned schema migrations and build a vertical slice with full WhatsApp UX, deterministic policy, approvals, persistence, audit, notifications and recovery.
8. Migrate every existing service family with feature parity and authoritative-state continuity. Do not disable old services to make the new architecture appear complete.
9. No production routing, migration or deployment until full CI, migration replay, Worker dry-run, security/privacy review and explicit owner approval.

## 8. Current decision

This document is a source-level first-pass inventory and architecture worklist. It does not add runtime capability, new database schema, provider integrations or production routing. The next implementation milestone is to finish the exhaustive source/handler/state inventory and then design the project/work aggregate and workflow prototype. The universal operating system is not complete, and the existing Core runtime is not yet the production Worker runtime.
