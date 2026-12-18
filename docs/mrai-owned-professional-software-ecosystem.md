# mrAI-Owned Professional Software Ecosystem

Status: product and architecture direction; not a statement that these products are implemented or production-ready.

## 1. Product ambition

mrAI is a conversational operating system with an expanding suite of first-party professional tools. It must be useful on its own and become more capable when a user chooses to connect specialist third-party software.

The interface remains natural language across WhatsApp and other approved surfaces. Users should not need to understand product names, modules, databases, workflows or integrations. They describe an outcome; mrAI clarifies only what is necessary, proposes a plan, obtains scoped authority, executes deterministic operations and reports verified results.

The suite is not a collection of disconnected mini-apps. It shares identity, organisations, workspaces, projects, people, permissions, records, documents, events, approvals, audit history and notifications.

## 2. Product portfolio

### A. mrAI Work OS
Universal work and project execution for individuals, teams, organisations and multi-party programmes.
- Portfolio, programme, project, phase, work package, activity, task and deliverable hierarchy.
- Charter, outcomes, scope, assumptions, constraints and acceptance criteria.
- Milestones, dependencies, deterministic schedule calculation, critical path and baselines.
- Capacity, skills, availability, assignments, handovers and workload.
- Budgets, estimates, commitments, actuals, procurement and supplier tracking.
- Risks, issues, decisions, changes, quality plans, inspections and evidence registers.
- Meetings, channels, actions, reports, escalations, stage gates, handover and closeout.
- Cross-project dashboards and programme-level dependencies.

### B. mrAI Business Office
Operational back office for small businesses through to multi-entity organisations.
- Customer, supplier, product, service, stock and price records.
- Quotes, estimates, purchase orders, delivery notes, invoices, credit notes and statements.
- Expense capture, reconciliations, cash-flow visibility and management reporting.
- Job costing, project costing, recurring work, service tickets and maintenance.
- Document numbering, approval limits, audit trails and separation of duties.
- Export and integration with established accounting/tax systems.
- Explicit distinction between prepared, issued, delivered, paid, reconciled and independently verified states.

This is an operations layer, not an attempt to impersonate a registered accounting, tax, audit or financial-advice professional.

### C. mrAI Customer Studio
- Customer relationship records, consent and communication preferences.
- Lead capture, pipeline stages, follow-ups, proposals and service history.
- Sales forecasting from disclosed data, campaign tracking and customer support queues.
- Customer onboarding, renewals, complaints and retention workflows.
- Approved messaging templates and recipient-specific send approval.

### D. mrAI People and Team Studio
- Organisation structures, legal entities, operating units, departments and teams.
- Invitations, identity binding, membership, role templates and scoped grants.
- Recruitment workflow support, onboarding, skills, training, leave and workload coordination.
- Delegation, substitutions, approval chains, segregation of duties and revocation.
- Confidential personnel records remain separately permissioned.

### E. mrAI Document and Knowledge Studio
- Secure document repository, metadata, tagging, versioning and retention.
- Searchable knowledge bases, source references, controlled summaries and decision records.
- Forms, templates, correspondence drafts, document packs and controlled exports.
- Evidence registers, review comments, redlines and sign-off history.
- Permission-aware retrieval: a user must not learn that restricted content exists through search results or summaries.

### F. mrAI Research Studio
- Research questions, protocols, literature and source registers.
- Research tasks, participant and dataset governance metadata, ethics milestones and approvals tracking.
- Data dictionaries, reproducibility records, analysis plans, citation management and report assembly.
- Collaborative review and versioned findings.
- No fabrication of sources, findings or statistical outputs; specialist methods and ethics decisions remain with qualified researchers and authorised committees.

### G. mrAI Geo and Field Studio
- Fieldwork plans, locations, site observations, geotagged records and field-team assignments.
- Map layers, asset and sample registers, inspections, photographs and chain-of-custody metadata.
- GIS import/export and integrations with selected mapping platforms.
- Survey, environmental, agricultural, mining and infrastructure field workflows.
- Spatial calculations and professional survey determinations require validated specialist tools and qualified sign-off.

### H. mrAI Engineering and Design Operations Studio
- Requirements, design inputs, drawing and model registers, revisions and transmittals.
- Design review workflows, technical queries, non-conformance records and change impact.
- Calculation packages, test plans, commissioning, inspection and evidence tracking.
- Interfaces to CAD, BIM, simulation and specialist engineering systems.
- mrAI may coordinate, organise and validate workflow completeness; it must not invent engineering calculations, certify designs or replace a competent professional.

### I. mrAI Construction and Asset Studio
- Site diaries, RFIs, submittals, inspections, snag/punch lists and progress evidence.
- Work packages, subcontractors, plant, materials, procurement and delivery tracking.
- Variations, valuations, cost-to-complete and schedule reporting with source provenance.
- Handover packs, defects, maintenance schedules and asset registers.
- Safety observations and quality records can be managed, but safety decisions and statutory certification remain with responsible competent persons.

### J. mrAI Service Operations Studio
- Service catalogue, requests, dispatch, scheduling and job cards.
- Field technicians, routes, parts, warranties, maintenance and service-level tracking.
- Customer notifications, proof of work and escalation.
- Suitable for trades, facilities, cleaning, automotive, IT support, healthcare administration and other service operators.

### K. mrAI Education and Institution Studio
- School, college, university and training-provider operations.
- Programme calendars, enrolment support, attendance, assignments, research administration and student service workflows.
- Institutional project portfolios, grants, committees, procurement and reporting.
- Student records and academic decisions require strict role and purpose limitation.

### L. mrAI Public and Community Programme Studio
- Public-service navigation and application preparation where supported.
- NGO, community, municipal and public programme delivery coordination.
- Beneficiary service queues, referrals, evidence, milestones, budgets and transparent reporting.
- Official submissions and legal/statutory outcomes must never be claimed without a verified authorised channel and receipt.

### M. mrAI Commerce and Fulfilment Studio
- Merchant catalogue, orders, stock availability, fulfilment, courier orchestration and returns.
- Multi-merchant and multi-provider order coordination where commercially and technically supported.
- Payments, refunds and settlement reconciliation through authorised payment providers.
- Clear separation between order placed, payment authorised, funds settled, courier accepted and goods delivered.

### N. mrAI Personal Administration Studio
- Personal tasks, household projects, appointments, document organisation and reminders.
- User-selected connections to calendar, email, storage and other services.
- Family and caregiver coordination with explicit consent and individual privacy boundaries.

## 3. Shared platform foundations

Every first-party studio must use common platform services rather than invent its own identity, permission or execution system.

1. **Identity and authority:** person, actor, organisation, legal entity, unit, team, membership, role, resource scope and time-bound grants.
2. **Workspace and project context:** multiple independent businesses, practices, projects and personal workspaces without accidental data mixing.
3. **Universal intent and planning:** natural-language understanding, multi-intent decomposition, clarification, durable context and interruption/resume.
4. **Typed domain commands:** deterministic schemas, validation, idempotency, optimistic concurrency and explicit state transitions.
5. **Approval and policy engine:** action-specific, actor-bound, resource-bound, version-bound, expiring approvals; dual control where required.
6. **Event and workflow engine:** durable state transitions, retries, timeouts, compensation, escalation and reconciliation.
7. **Documents and evidence:** encrypted storage, provenance, versioning, retention and permission-aware retrieval.
8. **Communication orchestration:** internal workspaces plus approved WhatsApp, email, calendar and collaboration-provider adapters.
9. **Notifications:** scheduled, attempted, delivered, failed, acknowledged and escalated are distinct states.
10. **Audit and observability:** who did what, for whom, under which authority, against which version, with what evidence and external receipt.
11. **Reporting and analytics:** derived from authoritative records, with freshness, source and calculation definitions visible.
12. **Integration framework:** optional, incremental, least-privilege provider connections; users choose services and permissions separately and can revoke them.

## 4. Build-versus-integrate policy

Build in-house when the capability is a core workflow, a South African last-mile differentiator, a cross-provider orchestration layer, or a domain where mrAI can provide a simpler and reliable user experience.

Integrate when the provider offers specialist depth, regulated infrastructure, proprietary formats, hardware support, certified calculations or an established system of record that would be unsafe or uneconomic to recreate.

Use open standards and exportable data wherever practical. Do not lock users into mrAI. A connector is not live merely because it appears in a catalogue: it requires a verified adapter, documented provider access, user-selected scopes, secure credentials, tested error handling and reconciliation.

## 5. Professional profile packs

Professional profiles are configuration packs over shared capabilities, not separate hardcoded applications. A profile can define:
- terminology and user-facing language;
- standard work areas, lifecycle stages and templates;
- typical records, fields and evidence types;
- role patterns and approval policies;
- reporting views and relevant integrations;
- jurisdiction-specific requirements, with source and review date.

Profiles must be versioned and reviewed. They may recommend a workflow but cannot silently grant authority, make professional decisions or represent a legal/regulatory determination.

## 6. Universal interaction contract

Examples of intended user language:
- "Set up and run my practice."
- "Start a major construction project and organise the teams."
- "We are doing an academic research project; build the plan and keep us on track."
- "Run my rental portfolio."
- "Prepare this month's management report."
- "The supplier is late; show me what it affects."
- "Give the design team access to the drawings, but not the commercial files."
- "Connect my calendar only. I may add email later."

The system should identify the workspace and outcome, inspect only authorised context, propose a tailored structure, ask one material question at a time, and show the user what it intends to do. It must preserve unrelated work when interrupted and resume only the correct journey. It must never use generic "yes" as approval for a different action.

## 7. Delivery strategy

### Foundation before breadth
- Complete the universal identity, organisation, membership and resource-authority model.
- Complete durable workflow, event, approval, audit and document foundations.
- Establish one shared project/work engine and a consistent profile-pack contract.
- Connect the natural-language gate to typed deterministic adapters before enabling new execution.

### First-party product sequence
1. Work OS and shared project engine.
2. Business Office and customer operations.
3. Document and Knowledge Studio.
4. People and Team Studio.
5. Service Operations and Commerce/Fulfilment.
6. Research, Geo/Field, Engineering/Design and Construction/Asset packs.
7. Education, Public/Community and Personal Administration packs.

The order is a proposed sequence, not a promise that every domain is immediately available. Each release should start with a useful, narrow, end-to-end workflow and expand only after security, reliability and user testing.

### Release gates for every capability
- A written user outcome and explicit scope.
- Domain model and typed command contract.
- Correct organisation, project and resource access checks.
- Action-specific approvals for consequential changes.
- Idempotency, concurrency, interruption, retry and recovery tests.
- Audit trail and verifiable external receipts where relevant.
- Data export, retention and deletion behaviour.
- Accessibility and plain-language user testing.
- Honest capability status: designed, implemented, tested, connected, released and production-verified are separate states.

## 8. Non-negotiable boundaries

- AI interprets, extracts, plans and explains; deterministic code validates and executes typed commands.
- No AI-only execution path, hidden phrase triggers or generic approvals.
- Users choose each external connection and permission; no bundled unrelated access.
- No professional advice or certification from mrAI. Route medical, legal, financial, engineering, safety and other regulated judgements to qualified people or authorities.
- No invented data, sources, calculations, provider capabilities, submissions, payments or delivery confirmations.
- No cross-tenant, cross-business, cross-team or cross-client data leakage.
- No production enablement, provider authorisation, migration, merge or deployment without the applicable explicit approval.
- Users can export their records and leave without losing access to their own data.

## 9. Current implementation truth

This document defines the target ecosystem. It does not assert that these studios are implemented. Existing Core 2.0 capabilities, legacy WhatsApp services, project-domain foundations and professional connector catalogue must each be audited and mapped to this portfolio. Every feature must retain its real implementation status. The catalogue of third-party tools is not proof of a working integration, and a project-domain kernel is not a complete project operating system.
