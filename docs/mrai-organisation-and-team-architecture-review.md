# mrAI organisation and team architecture review

Status: architecture reset proposal; design target, not implemented capability.
Branch: core2-final-selection-contract-ci
Scope: all mrAI services that operate for an individual, a team, a department, an institution or an organisation.

## 1. Decision

The current organisation foundation is too narrow to be the final model.

Migrations 0067 and 0068 are useful isolated groundwork, but they model a relatively simple organisation with businesses beneath it, organisation-wide memberships and authority grants optionally scoped to a business. That is not sufficient for a school with faculties, departments, campuses and classes; a hospital with practices, wards and clinical teams; a law firm with offices, practice groups and matter teams; a company with divisions, departments, branches, projects and temporary teams; or a group containing multiple legally separate companies.

Do not extend the current model by adding more special-case columns or hard-coded role names. Do not treat every department as a business or every team as a branch. Do not assume one organisation equals one legal entity.

Keep migrations 0067/0068 immutable. Their data structures remain isolated groundwork and must not be presented as the finished multi-organisation architecture. Introduce a versioned, general-purpose organisational model through later migrations after schema review and migration tests.

## 2. Product model

mrAI is a conversational operating layer for people and the groups they work with.

A person can act privately as an individual; belong to several organisations; hold different responsibilities in each; work in several departments or teams; serve multiple organisations as an external professional; manage more than one organisation without merging their data; and move between workspaces without repeating their identity or confusing one organisation's work with another's.

An organisation can contain multiple legal entities, operating businesses, sites, departments, teams and projects; have people with different authority in each part; create work that crosses team boundaries; keep confidential records compartmentalised; delegate temporary or permanent responsibilities; and operate through WhatsApp conversations without teaching users an internal system.

The visible experience stays simple. The underlying model must be explicit, scoped, auditable and safe.

## 3. Concepts that must remain distinct

1. **Person / actor** — the authenticated human or service identity. A WhatsApp sender is an ingress identity, not automatically proof of a person's legal identity.
2. **Organisation** — the enduring collaborative workspace: company group, school, practice, NGO, public body, household or other institution.
3. **Legal entity** — the legally distinct company, trust, non-profit or public body. A group may contain several. Legal ownership, contracts, payroll, tax and liability must not be inferred from a display-name hierarchy.
4. **Operating unit** — a business, campus, office, site, branch, clinic, store, facility or other operational unit.
5. **Organisational unit** — a department, division, faculty, grade, ward, practice group, section or cost centre.
6. **Team / workgroup** — a potentially cross-functional group formed for ongoing or temporary work. A team may include people from several departments or sites.
7. **Membership / affiliation** — the relationship between an actor and a specific organisation or unit, with status and lifecycle. One person can have many.
8. **Role** — a human-readable description of responsibility. A title such as principal, manager, receptionist, doctor, partner or accountant is not itself permission.
9. **Authority grant** — a specific, limited, revocable permission for an actor or delegated principal, scoped to a resource and action, optionally time-, amount-, purpose- and condition-bounded.
10. **Resource** — the thing being accessed or changed: task, customer, invoice, student record, patient appointment, case file, document, budget, schedule, stock item, etc.
11. **Work item** — a task, request, case, approval, incident, project action or follow-up with an owner, status, due date, dependencies and audit history.
12. **Policy** — deterministic rules that constrain access, separation of duties, approvals, retention, confidentiality and execution.

These are separate concepts. Do not collapse them into one business ID, one role string or one broad membership record.

## 4. Target relationship model

- Organisation has legal entities, operating units, organisational units, teams, projects and resources.
- Units can be arranged in a typed hierarchy, but hierarchy alone never implies unrestricted access.
- Teams can be cross-functional and can include people from different units.
- Actor-to-organisation and actor-to-unit affiliations are explicit and independently revocable.
- Roles are assigned within a scope and are descriptive policy inputs, not direct authority.
- Authority grants target a defined action and resource scope. They can be direct or delegated, but delegated authority cannot exceed the grantor's own authority.
- Work items can be assigned to a person, team or unit. Assignment does not grant access to every record related to the work.
- Resources carry an owning organisation/legal entity and, where relevant, unit, sensitivity classification and purpose constraints.
- Audit events identify the actor, acting-on-behalf-of principal, organisation, scope, resource, action, decision, policy version and outcome.

A person may be a manager in one department, an ordinary employee in another, and an external accountant for a separate legal entity. These relationships must never bleed into one another.

## 5. Authorisation model

Use deterministic, deny-by-default policy evaluation at the point of every read and every write.

An access decision must consider, as applicable: authenticated actor and verified channel/account binding; active organisation affiliation and unit/team membership; requested action and resource type; exact resource ownership and scope; purpose of access; sensitivity and confidentiality classification; explicit authority grants and their provenance; grantor's authority and delegation ceiling; time window, suspension/revocation and policy version; monetary limits and currency for financial actions; separation-of-duties and dual-control requirements; current resource version and task/action state; legal-entity boundary and applicable retention restrictions.

A role name, department membership, team assignment, invitation, previous approval, cached conversation context or AI interpretation must never independently authorise execution.

Re-check authority at execution time. A revocation must stop future actions. Pending approvals must be invalidated or re-evaluated when the actor's authority, resource version, scope or policy changes. A previously approved action must not be silently retargeted.

## 6. Delegation and invitation lifecycle

Invitation, identity binding, membership and authority are distinct states.

Proposed lifecycle:
- DRAFT — inviter is preparing an invitation.
- PENDING_DELIVERY — secure invitation created; no access.
- DELIVERED — delivery evidence recorded; no access.
- ACCEPTED_PENDING_BINDING — recipient accepted but identity binding is not yet proven.
- ACCEPTED_PENDING_APPROVAL — recipient identity is bound; proposed access awaits required approval.
- ACTIVE — membership and only explicitly approved grants are active.
- EXPIRED / REVOKED / DECLINED — terminal or non-active states with audit evidence.

Requirements:
- Store only a cryptographic hash of a high-entropy, single-use invitation secret.
- Bind acceptance to the actual authenticated WhatsApp sender/actor, never a display name or forwarded message.
- Scope the invitation to the exact organisation and unit/team and show the proposed access in plain language.
- Revalidate the inviter's current authority at acceptance and activation.
- Require additional approval for sensitive grants, ownership changes, financial authority and privileged administration.
- Support expiry, revocation, resend, wrong-recipient rejection, staff departure and access review.
- Never activate authority merely because an invitation was sent or accepted.
- If reliable sender-to-actor binding cannot be established, keep the workflow disabled rather than simulate identity assurance.

## 7. Work coordination model

mrAI must support more than a collection of individual chat journeys.

The platform needs a shared work layer with work item types and lifecycle definitions; person, team and unit assignment; queues, priorities, due dates and service targets; dependencies, hand-offs and escalation; comments and communication events separated from authoritative records; attachments with access and retention controls; approval steps and separation-of-duties; status visibility appropriate to each participant; durable interruption, resume, retry and reconciliation; and immutable event history with current-state projections.

A department head may see workload and progress without seeing confidential content. A team member may see the task assigned to them without gaining access to the entire department. An administrator may schedule a professional appointment without seeing clinical notes. A school administrator may coordinate a process without unrestricted access to student records.

## 8. Confidentiality and professional boundaries

Sensitivity must attach to resources and fields, not merely to a broad organisation role.

Design for clinical and patient information; legal matters and privileged documents; student and child records; employee and HR records; financial and payroll records; identity documents and personal information; and safeguarding, disciplinary and incident records.

Apply purpose limitation, minimum necessary access, field/record-level policy, auditable disclosure, retention/deletion policy and appropriate encryption. Administrative metadata should be separated from professional content wherever feasible.

mrAI may coordinate permitted administration and prepare material for review. It must not turn an administrator into a clinician, lawyer, teacher, accountant or other regulated professional. Qualified people retain professional judgement and sign-off. Do not claim regulatory compliance until a domain-specific legal, security and privacy review has been completed.

## 9. Core execution architecture

Keep the agreed separation:

- AI: understand ordinary language, identify likely organisation/context, interpret intent, extract facts, identify ambiguity, plan, ask the next useful question, explain status and follow through.
- Deterministic Core: validate schemas, resolve exact actor and scope, load authoritative state, evaluate policy, validate approvals, prepare typed actions, execute allowed operations, reconcile provider outcomes and record audit events.

The AI must never manufacture actor identity, authority, approval, resource ownership, a completed outcome or a provider result.

Every operation should carry a validated execution context with explicit actor, acting-on-behalf-of identity where relevant, organisation, legal entity, operating/unit/team scope, resource IDs and versions, purpose, requested action, policy decision, approval references and idempotency key. This context is validated and bound by deterministic code; it is not trusted because an AI supplied it.

Keep natural-language ingress, authenticated machine protocols and signed provider callbacks as distinct ingress classes. Each has its own identity and validation contract, but all consequential work must enter the same deterministic policy, task, approval, execution and audit controls.

## 10. Data architecture implications

The present actor-keyed task and journey stores are not sufficient as the final collaboration model. Before multi-user work is enabled, review and evolve:
- task and journey ownership so work can be actor-, team- or unit-owned without losing the initiating actor and accountability chain;
- durable organisation/workspace context and safe switching between multiple workspaces;
- task visibility and access checks on every query, not just at creation;
- organisation/unit/team scoped business state and document ownership;
- resource-level policy metadata and sensitivity classification;
- approval records bound to actor, scope, resource version, exact action and policy version;
- audit records that are mandatory and transactionally coupled to sensitive state transitions;
- invitation and identity-binding state;
- work-item assignment, queues and cross-team hand-offs;
- idempotent provider execution and reconciliation under organisational ownership.

Do not simply add organization_id to existing rows and assume the problem is solved. Define foreign keys, uniqueness, deletion/retention, actor visibility, concurrency and migration semantics for each aggregate.

## 11. Migration and delivery strategy

Do not cut over or bulk-import legacy data as part of the architecture reset.

Recommended sequence:
1. Complete a source-level inventory of every service's actor assumptions, state keys, read/write paths, approvals, provider integrations and recovery behaviour.
2. Approve the domain model and threat model, including legal entity separation, team scopes, sensitive records and identity binding.
3. Define versioned schemas and invariants; test migrations from a clean database and from the full historical migration chain.
4. Build a generic policy decision point and resource-scope model; test denial paths and cross-tenant isolation first.
5. Build invitations, verified identity binding and membership lifecycle.
6. Build shared work items, team queues, assignment and hand-off.
7. Migrate one low-risk administrative workflow end-to-end as a vertical slice, including WhatsApp UX, persistence, authority, approvals, execution, audit and recovery.
8. Add professional/sensitive domains only after separate privacy/security review and field-level controls.
9. Migrate each existing service without losing its current functionality; compare old/new behaviour and reconcile state before routing.
10. Only after full parity, CI, security review and explicit owner approval consider production routing. No merge or deployment is implied by this document.

## 12. Non-negotiable acceptance tests

- One actor can safely operate in several unrelated organisations without cross-tenant leakage.
- One organisation can contain multiple legal entities without accidental data, approval or ledger consolidation.
- One person can hold different permissions in different departments, teams, sites and legal entities.
- A cross-functional team can receive shared work without inheriting unrestricted departmental access.
- A manager can delegate only authority they currently hold and only within its original scope and limits.
- Suspension, revocation, expiry, role change or unit transfer immediately blocks future unauthorised reads and writes.
- Assignment does not itself grant access to confidential resources.
- A task can be handed between teams with a complete accountability and audit trail.
- Sensitive access is purpose-bound and limited to the required fields/records.
- Financial and other consequential actions enforce exact approvals, limits, separation of duties and resource-version checks.
- Retries and provider uncertainty cannot create duplicate or falsely completed actions.
- Users can complete common workflows through plain WhatsApp conversation without learning organisational software.
- A user can correct the selected organisation, team, person or resource before approval; mrAI never silently switches context.
- All existing mrAI service families remain in the migration inventory; no service is dropped to simplify the architecture.

## 13. Current implementation boundary

As of this review:
- PR #296 is draft, open and unmerged.
- Migrations 0067/0068 and the associated stores are isolated groundwork only.
- The current membership model is one membership per actor per organisation; it does not yet model independent unit/team memberships.
- The current authority grant can optionally scope to a business ID, not a generic resource hierarchy.
- The current task/journey persistence is actor-keyed.
- The business ledger state is business-keyed but is not yet wired into back-office execution or import.
- Authority checks are not yet wired into every operation; audit helper calls are not yet mandatory across all decisions and transitions.
- Invitation delivery, acceptance and verified identity binding are not implemented.
- Shared team queues, cross-team work ownership, resource-level confidentiality and field-level policy are not implemented.
- The production Worker does not yet instantiate the Core 2.0 runtime. This branch is not a production cutover.

These limitations are blockers to claiming full multi-user organisational readiness. No production data or routing is changed by this review.


## 14. Source-level findings from the first architecture pass

The following are confirmed in the current branch source, not hypothetical design concerns:

- Migration 0055 keys durable journeys by actor and journey ID; its active-journey uniqueness rule is one active journey per actor.
- Migration 0057 keys tasks by actor and task ID. The task manager creates actor-owned task records and retrieves/transitions them using actor ID.
- The journey manager creates, reads, interrupts, resumes and advances journeys using actor ID as the owner.
- Migration 0056 keys approvals by actor and approval ID. The approval store serialises approval records as ordinary JSON rather than using the encrypted Core record envelope used by task and journey stores.
- The execution gateway binds preparation and approval to actor, task, provider/domain/action, target account, payload/preview hashes and preview version. It does not yet bind a general organisation, legal entity, department/team scope, resource policy version or acting-on-behalf-of principal.
- The current authority store is separate from the execution gateway. The existence of an authority decision API does not prove every task read, action preparation, approval consumption and provider execution is checking organisational authority.
- The current authority audit API is a callable helper, not a mandatory transactional audit trail around every grant, denial, revocation, membership change or execution decision.
- Current Core journey/task stores do not provide a shared team-owned queue or multi-person access model.

### Consequences

1. Simply adding team IDs to the current task rows would leave ownership, retrieval, approval and execution semantics actor-centric.
2. A manager could not safely see shared work merely by being assigned a role; every read and transition needs a scope-aware policy check.
3. Approval records need confidentiality protection and must bind the organisation/resource context and relevant versions, not only actor/task/action.
4. The single-active-journey-per-actor invariant is a personal conversation-continuity rule, not an organisational workflow model. Shared work items must support concurrent participants without turning one person's chat journey into the owner of the whole process.
5. A person chatting on behalf of a team must remain individually accountable. The system must record both the human actor and the organisational principal/context, without treating the team name as an authenticated person.

These findings reinforce the reset decision: build a generic organisation/resource/policy/work model before enabling team invitations or shared execution.


## 15. Project and team operating system

Project management is a first-class mrAI capability, not a thin task-list feature and not a separate isolated product. It must work for a two-person team, a department, a school, a construction project, a professional practice, a company programme or a cross-organisation partnership.

### 15.1 Conversational experience

A person can start with an ordinary request such as:
- "We need to open a new branch."
- "Organise the school fundraiser."
- "Plan the clinic's vaccination day."
- "We have a building project. Keep everyone on track."
- "Help our team launch this product."
- "Show me what is overdue."

mrAI should clarify only what materially affects safe planning, using one short question at a time. It should propose a plain-language project outline, outcomes, workstreams, tasks, owners, due dates, dependencies, milestones, resources and check-ins. It should distinguish confirmed facts from suggestions and never silently invent commitments, budgets, dates or assignments.

People should be able to update work naturally: "I've finished the site inspection", "Move my deadline to Friday", "The supplier is delayed", "I need help", "Who is waiting on me?", "What changed since yesterday?" The system translates these into validated state transitions, asks for clarification when ambiguous, and shows a concise confirmation.

### 15.2 Project domain model

Keep separate, durable entities for:
- project and programme, with purpose, outcomes, sponsor, owning organisation/legal entity, scope, status and version;
- workstream and phase;
- milestone and deliverable, with acceptance criteria and evidence;
- work item/task, with accountable owner, responsible assignees, collaborators, priority, estimate, due date, status and version;
- dependency and blocker, including typed relationships and cycle detection;
- team, role assignment and project-specific membership;
- decision, approval and change request;
- risk, issue, assumption and dependency register (RAID);
- budget, cost commitment, purchase request and resource allocation, each with separate authority and approval controls;
- document, communication, meeting, action item and report;
- schedule, calendar event, reminder and notification preference;
- immutable event history and current-state projection.

A task is not the same as a project; a team is not the same as an organisation; a milestone is not a due date; a suggestion is not an approved commitment; and a status message is not proof of completion.

### 15.3 Project lifecycle and orchestration

Support configurable but deterministic project lifecycle states such as proposed, planning, awaiting approval, active, paused, at risk, blocked, completed, cancelled and archived. State transitions must have explicit preconditions and evidence where needed.

mrAI should:
- turn an agreed outcome into a proposed work breakdown structure;
- identify missing information, unrealistic sequencing and dependencies;
- let accountable people approve the plan before it becomes commitments;
- assign tasks only with explicit agreement or a previously authorised assignment policy;
- coordinate cross-team hand-offs and queues;
- track progress against milestones and accepted deliverables, not merely optimistic chat messages;
- detect overdue work, blocked dependencies, resource conflicts and schedule risk;
- request updates from the right people without spamming everyone;
- escalate according to an approved escalation policy;
- record decisions, scope changes and their impact on time/cost/resources;
- prepare status reports from verified project state and identify unknowns;
- support pause, resume, cancellation and orderly closure with outstanding work accounted for.

AI may propose task decomposition, estimates, schedules, risks and summaries. Deterministic services validate identities, permissions, dates, dependencies, budgets, approvals, status transitions, notifications and execution. Human owners approve material commitments and changes.

### 15.4 Collaboration and accountability

A project can include internal teams, external contractors, clients, suppliers and partner organisations. Their access must be limited to the specific project work and resources they need. External collaboration must not grant access to the host organisation's unrelated records.

For each work item retain:
- who requested it;
- who is accountable;
- who is responsible for doing it;
- who may collaborate or observe;
- who approved it and under what authority;
- who changed its scope, due date, status or assignment;
- what evidence supports completion;
- when the change occurred and which version it replaced.

Support workload views and progress reporting without exposing confidential content. Allow private work notes only where the relevant policy permits; do not confuse private notes with the shared project record.

### 15.5 Scheduling, reminders and communication

Scheduling must account for time zones, working calendars, holidays, availability, dependencies and user notification preferences. A reminder is not an assignment, a delivery receipt is not acknowledgement, and acknowledgement is not completion.

Use durable, idempotent notification jobs with retry and delivery status. Provide sensible defaults and quiet, relevant reminders. Escalation and group notifications require policy and user preference controls. Never create calendar events, contact external participants or send consequential communications merely because a model suggested them.

### 15.6 Project governance and controls

Support project-specific authority without making every project manager an organisation administrator. A project lead may coordinate work but cannot automatically approve spend, change employment records, access professional files or bind a legal entity.

Budget and procurement controls must include exact currency, limits, cost centre/legal entity, approval chain, separation of duties, version-bound approvals and reconciliation. Scope, budget, deadline and deliverable changes must be explicit, with impact previews and authorised approval.

Project completion requires accepted deliverables and closure checks appropriate to the project type. A chat statement such as "done" can update a reported status, but must not be treated as verified evidence where objective acceptance is required.

### 15.7 Project UX acceptance tests

- A non-technical person can start, understand and update a project through short WhatsApp messages without training.
- mrAI asks one useful question at a time and does not force a lengthy project setup form.
- A project plan is visibly a proposal until an authorised person approves it.
- Tasks can be owned by people or teams while preserving individual accountability.
- Cross-team dependencies and hand-offs remain visible to authorised participants.
- A participant sees only their permitted work and project information.
- External partners cannot discover unrelated organisational data.
- Deadline, scope, budget and assignment changes are versioned and approved where required.
- Blockers, overdue tasks and risks are surfaced with actionable next steps.
- Reports distinguish verified progress, user-reported progress, estimates and unknowns.
- Reminders are relevant, idempotent, preference-aware and auditable.
- Project pause, interruption, staff departure and handover do not lose work history.
- Concurrent updates cannot silently overwrite one another.
- AI suggestions never become commitments, payments, procurement, messages or schedule changes without deterministic validation and required approval.

### 15.8 Delivery order

Build the project operating system only after the shared organisation, resource policy, identity and work-item foundations are settled. Then deliver a vertical slice:
1. Create project and approve a simple plan.
2. Create and assign work items to named people/team queues.
3. Update status and attach completion evidence.
4. Track dependency and blocker states.
5. Produce a verified progress summary.
6. Add controlled reminders and escalation.
7. Add scope/change approvals, resources and budget controls.
8. Add cross-organisation/external collaboration and specialised templates.

Do not begin by implementing a large Gantt chart or copying the surface of a traditional project-management app. The core product is reliable coordination and follow-through through conversation.



### 15.9 Universal project model: industry- and purpose-agnostic

The project operating system must support **any kind of project**, not merely construction, engineering or conventional corporate work. Examples include (not an exhaustive list):

- Built environment: building construction, civil works, roads, housing, renovations, infrastructure and facilities.
- Research and knowledge: academic research, clinical or laboratory research (subject to specialist governance), field studies, policy research, dissertations, publications and multi-institution studies.
- Commercial and creative: marketing campaigns, product launches, brand development, advertising production, events, film, media, design and market expansion.
- Technology and data: software, AI, cybersecurity, systems implementation, data migration, digital transformation and scientific computing.
- Public and social impact: public-service programmes, community development, education initiatives, NGO projects, fundraising, grants and service-delivery improvement.
- Industrial and natural resources: mining, manufacturing, energy, agriculture, logistics, environmental restoration and supply-chain initiatives.
- Personal and small-team work: a home renovation, a family event, a small business launch, a student research assignment or an individual creative project.

These examples are illustrations, not a closed taxonomy or a list of supported features. Users must be able to describe a project in their own words even when mrAI has never seen that exact project type.

**Separate the universal engine from project-specific knowledge and controls:**

1. The universal engine owns identity, organisation and project scope, outcomes, work breakdown, deliverables, assignments, dependencies, milestones, schedules, resources, costs, risks, issues, decisions, approvals, changes, evidence, communications, reporting, audit history and lifecycle orchestration.
2. A project profile is a versioned configuration that selects the relevant lifecycle, terminology, work-item types, required information, checklists, metrics, evidence rules, specialist calculations and approval gates. Profiles may be selected by AI as a proposal, but an authorised person confirms material governance choices.
3. Domain capability packs supply validated specialist structures and rules where genuinely needed—for example, construction quantity/safety/inspection controls; research protocol, ethics, consent, data-management and publication workflows; or marketing audience, channel, creative approval, campaign and performance measurement. These packs extend the common engine; they do not create separate project systems.
4. Organisations may adapt templates, terminology, stage gates and reporting to their own methods, regulations and standards. Customisation must be versioned, permissioned, testable and auditable. It must not permit a template to bypass mandatory law, safety, privacy, professional or financial controls.
5. The system must support predictive, iterative, adaptive, research-led, event-driven and hybrid approaches. It must not force every project into one lifecycle, one WBS structure, one Gantt chart or one definition of completion.
6. When a project is novel or poorly understood, mrAI should ask focused questions, identify missing specialist knowledge and offer a transparent proposed structure. It must not fabricate standards, technical calculations, ethics approval, regulatory compliance or professional sign-off.

**Universal acceptance tests:** create materially different project types using the same underlying engine; prove each receives appropriate specialist fields and controls; add a previously unseen project type through configuration or a bounded capability pack without rewriting core lifecycle logic; run multiple profiles in one programme; change a profile without corrupting historical records; and prove no profile can weaken identity, tenant isolation, authority, approval, audit or deterministic execution safeguards.

This is the product boundary: mrAI is not a construction-management system with other templates bolted on. It is a universal conversational project and work operating system whose methods adapt to the work.

## 16. External engineering research and architecture implications

Research reviewed for this reset:
- ISO 21502 project-management guidance applies across public, private and charitable organisations, and across projects of different sizes, durations, complexity and delivery approaches. It is a useful baseline for project lifecycle and governance, not a complete portfolio/programme standard.
- OMG BPMN 2.0.2 provides a standard process notation intended to be understandable to business stakeholders while retaining precise process semantics for implementation.
- Temporal's durable-execution documentation and patterns demonstrate durable event histories, human approval waits, retries, parallel work, child workflows, long-running entity lifecycles and saga-style compensation.
- Cloudflare Workflows provides durable multi-step execution, persisted step results, retries, sleeps and external-event waits. Its documentation explicitly recommends small, self-contained and idempotent steps. This aligns with the existing Cloudflare platform, but does not remove the need for mrAI's own authoritative domain state, approvals, policy and audit.
- OpenFGA models relationship-based authorization inspired by Zanzibar and supports combinations of relationship, role and attribute-based checks. OPA separates policy decision from policy enforcement and provides decision telemetry.
- NIST SP 800-207 establishes zero-trust principles: no implicit trust based on network location or ownership; authenticate and authorise access to each resource.
- AWS SaaS architecture guidance emphasises that tenant isolation is distinct from ordinary authentication and authorisation; shared infrastructure must still prevent cross-tenant access.
- OpenTelemetry context propagation correlates traces, logs and metrics across service boundaries, which is essential when a project spans multiple asynchronous services and external providers.

### 16.1 Architecture direction

Do not turn mrAI into a collection of disconnected microservices at this stage. Build a strongly modular domain core with explicit bounded contexts and stable contracts. Deploy as a Cloudflare Worker-based system where practical, using asynchronous components where justified. Split deployment/runtime boundaries only when scaling, security isolation or operational evidence requires it.

Proposed bounded contexts:
1. Identity and channel binding.
2. Organisation, legal entity, operating units and membership.
3. Relationship and resource authorisation.
4. Work management: projects, programmes, portfolios, teams, tasks, milestones, dependencies, risks and decisions.
5. Process/workflow definitions and durable orchestration.
6. Documents and records.
7. Finance, procurement, inventory and other operational domains.
8. Communications, calendars and notifications.
9. External service/provider adapters.
10. Audit, reporting, analytics and observability.

Each context owns its invariants and persistence contracts. Cross-context changes use explicit commands/events and durable orchestration, not arbitrary writes into another context's tables.

### 16.2 Source of truth, events and projections

Use transactional state transitions with an append-only domain event/audit history for consequential changes. Maintain query-optimised projections for dashboards, workload views, status reports and WhatsApp answers. Do not make an unbounded event log the only query model, and do not confuse telemetry logs with the authoritative business audit.

For each event, preserve event ID, aggregate/resource ID, organisation and legal-entity scope, actor, acting-on-behalf-of principal, command/correlation/causation IDs, event type, schema version, policy version, resource version, timestamp and a privacy-safe payload or protected payload reference.

Use optimistic concurrency/version checks for project plans, tasks, budgets, approvals and documents. Use transactional outbox/inbox patterns for database-to-queue publication and provider callbacks so a committed state transition cannot silently lose its downstream event. Consumers must be idempotent and deduplicate by stable event/command IDs.

Do not claim global exactly-once execution across external systems. Use at-least-once delivery with idempotency keys, provider reconciliation, explicit UNKNOWN/UNCERTAIN states and compensating actions where a true rollback is impossible.

### 16.3 Durable orchestration

Use a durable workflow engine for long-running processes that wait on people, providers, deadlines or external events. Workflows orchestrate; domain stores remain authoritative for project, finance, membership, approval and resource state.

Evaluate Cloudflare Workflows as the native first candidate because mrAI already runs on Workers. Prototype the following before selecting it as the universal engine:
- project lifecycle with human approval and months-long waits;
- fan-out to multiple teams and aggregation of outcomes;
- pause/resume and cancellation;
- retry after provider outage and rate limiting;
- idempotent step recovery after a Worker restart;
- event correlation from WhatsApp and signed provider callbacks;
- versioning/continuation when workflow code changes;
- high-volume reminder and status-update fan-out;
- retention, step-count, concurrency and cost limits.

Keep D1 as the authoritative relational state where it fits; use Durable Objects only for clearly bounded coordination/serialization atoms, not as a global organisation singleton. Use Queues for asynchronous fan-out and R2 for large documents/evidence where appropriate. KV is for cache/configuration, never authoritative membership, approval or project state.

If Cloudflare Workflows cannot satisfy long-lived project and audit requirements, retain a provider-neutral orchestration contract and evaluate a dedicated durable execution engine. Do not build a custom workflow engine casually; that is a major product in itself.

### 16.4 Authorisation architecture

Adopt a central, versioned relationship/resource model and a policy decision contract. Every data access path is a policy enforcement point; the decision service evaluates actor, relationship graph, resource scope, action, purpose, sensitivity, time, delegation and separation-of-duty constraints.

Evaluate OpenFGA-style relationship modelling for organisation/unit/team/project/document relationships and OPA-style policy-as-code for contextual rules. Do not introduce both products automatically. First define a provider-neutral mrAI authorization interface and benchmark a small prototype against actual use cases. The chosen implementation must support deny-by-default, explainable denials, policy versioning, decision logging, revocation freshness and safe offline behaviour.

### 16.5 Engineering project management depth

The project domain must support genuine project controls, not only tasks and due dates:
- portfolio and programme roll-up with governance and prioritisation;
- project charter, objectives, scope, constraints and success criteria;
- work breakdown structure and deliverable decomposition;
- predictive, iterative and hybrid delivery lifecycles;
- dependency graph, critical-path analysis and schedule baselines;
- resource capacity, availability and workload conflicts;
- cost baseline, commitments, actuals, forecast and controlled contingency;
- risk, issue, assumption and dependency registers with owners and response plans;
- quality plans, inspection/test evidence, acceptance criteria and sign-off;
- procurement packages, supplier milestones and contract deliverables;
- change control with impact analysis across scope, schedule, cost, quality and risk;
- progress measurement that distinguishes planned, earned/accepted and actual work;
- stage gates, steering decisions, approvals and escalation;
- closeout, handover, lessons learned and operational ownership.

The AI may help draft the plan, identify gaps, explain trade-offs and prepare reports. It must label estimates and confidence, never invent engineering calculations or certify safety/quality, and route regulated technical judgements to qualified professionals. Domain-specific templates and calculation engines require independent validation.

### 16.6 Observability and operational control

Every request and asynchronous action should carry correlation and causation identifiers across Worker ingress, Core planning, D1 transactions, Queues, Workflows, Durable Objects and provider adapters. Adopt OpenTelemetry-compatible traces, metrics and structured logs. Keep personal/sensitive payloads out of general telemetry. Provide operational views for stuck workflows, retries, queue age, uncertain provider outcomes, policy denials, SLA breaches and failed reconciliations.

### 16.7 Important platform caveats

Cloudflare Workflows is a strong candidate, not an automatic decision. Its current documented behaviour includes per-step retry, sleep and event waits; step limits, retention, concurrency and payload constraints must be checked against mrAI's actual project durations and expected scale. D1 batches provide transactional statement groups, but D1 throughput, connection, query and migration limits still need load and failure testing. Durable Objects should be selected by a measured coordination boundary and load-tested; a single global object would be a bottleneck.

### 16.8 Architecture proof before broad implementation

Build an architecture proof, not another broad schema migration. The proof should model one realistic complex engineering programme:
- a client/sponsor organisation and a delivery organisation;
- multiple legal entities, departments and cross-functional teams;
- a project with work breakdown, milestones, critical dependencies and baselines;
- engineering, procurement, finance, quality and site workstreams;
- external suppliers with restricted project-only access;
- resource constraints and schedule risk;
- change request affecting cost and schedule;
- a human approval wait;
- provider outage, retry, duplicate event and uncertain outcome;
- progress roll-up and audit reconstruction.

Pass security, concurrency, failure-injection, recovery, usability and reporting tests before using the model for existing mrAI services. The proof must run on a disposable/test environment and must not change production routing or user data.
