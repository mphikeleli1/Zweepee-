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
