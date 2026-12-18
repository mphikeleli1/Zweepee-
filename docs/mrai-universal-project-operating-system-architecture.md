# mrAI Universal Project Operating System

Status: architecture specification with partial first-party domain components implemented on the development branch. These components are not yet connected to the production WhatsApp runtime and do not constitute a live project-management service.
Branch: core2-final-selection-contract-ci
Scope: any project, programme or portfolio managed by an individual, team, department, institution or organisation.

## Current implementation truth

The development branch now contains:
- a typed project domain engine for work, dependencies, risks, issues, decisions, changes, assignments, budgets, evidence, procurement and lifecycle transitions;
- an encrypted D1 project store with version checks;
- a deterministic schedule calculator for elapsed calendar days and critical-path calculation;
- closeout checks that prevent completion while work or required reviews remain and require a separately verified, action-specific approval;
- a read-only project status report that counts work, overdue items, open risks and issues, separates planned, committed and actual amounts, and includes a schedule forecast only when duration data is complete.

These are working software components, not a connected end-user product. The production Worker does not yet route all project requests through this project engine. Natural-language interpretation, trusted authority checks, persistence wiring, user-facing plain-language reports, notifications, approvals, recovery and full end-to-end tests still need integration. Do not describe project management as live until those steps are completed and verified.

## 1. Product decision

mrAI needs one universal project operating system, not a task-list feature and not a collection of industry-specific project engines.

It must support projects such as:
- construction, infrastructure, engineering and property development;
- academic research, clinical research administration and education programmes;
- marketing, product launches, software and creative production;
- agriculture, manufacturing, mining, logistics and operations;
- public-sector programmes, NGO work, community development and events;
- personal projects and small-business initiatives.

The project type changes the vocabulary, templates, required evidence, review gates and specialist roles. It does not change the underlying project engine.

A construction project may call work packages trades and site activities. Academic research may call them workstreams, protocols and study milestones. Marketing may call them campaigns, channels and assets. The engine stores typed, configurable work objects and relationships rather than hardcoding these domains into separate systems.

## 2. User experience contract

The user speaks ordinary language throughout:
- "Start a new project to build a clinic."
- "We have a team of six. Organise the work."
- "Move the electrical work until after the roof is complete."
- "The supplier says the materials are late."
- "What is holding us up?"
- "Prepare this month's progress report."
- "Give the architect access to the drawings, not the budget."
- "Pause the project until the funding is approved."

The assistant should:
1. infer whether the user is starting a project, asking about an existing one, changing a plan, reporting an event, requesting a document or asking for a status explanation;
2. resolve the correct personal or organisational workspace and project;
3. ask only the next essential question, in plain language;
4. propose a structured plan and explain assumptions;
5. let the user correct, accept, defer or reject proposals;
6. record changes only through validated deterministic commands;
7. report what changed, what did not, and what needs human approval.

Do not expose WBS, RAID, CPM, earned-value or configuration jargon unless the user asks. Translate the underlying concepts into familiar language.

A request can contain multiple intents. The interpreter may identify and order them, but must not execute them. If a request mixes a project update with an unrelated request, preserve the project context without forcing the unrelated request into the project.

## 3. Core domain model

Keep these concepts distinct:

- **Portfolio**: a collection of projects managed together for strategic visibility and resource allocation.
- **Programme**: related projects coordinated to achieve a broader outcome.
- **Project**: a temporary, governed effort with an intended outcome, boundaries and lifecycle.
- **Project workspace**: the collaboration and access boundary for project information. It may be owned by an individual or an organisation.
- **Project profile**: configurable domain template, terminology, stage gates, required evidence and reporting rules.
- **Baseline**: an approved snapshot of scope, schedule, cost and key assumptions. Forecasts never silently rewrite the baseline.
- **Work breakdown item**: a hierarchical scope element such as phase, deliverable, work package or activity.
- **Deliverable**: a result that can be reviewed and accepted against explicit criteria.
- **Milestone**: a dated or condition-based checkpoint.
- **Dependency**: a typed relationship between work items, deliverables, milestones or external events.
- **Resource**: a person, team, role, equipment, facility, material, budget allocation or external service.
- **Commitment**: a planned or contracted obligation, distinct from an actual payment.
- **Risk**: an uncertain event or condition that may affect outcomes.
- **Issue**: a current problem requiring action.
- **Assumption**: a planning premise that must be validated or monitored.
- **Decision**: a recorded choice, its authority, rationale and impact.
- **Change request**: a proposed alteration to approved scope, schedule, budget, quality criteria or governance.
- **Evidence**: a document, photo, measurement, inspection, approval, receipt or other record supporting a claim or acceptance.
- **Action / task**: one assigned unit of work. It is only one object inside the larger project system.
- **Event**: an immutable record of something that happened, such as a delay report, inspection result, decision, approval or status transition.

A project may contain subprojects and workstreams. A work item may belong to one project scope node and have dependencies on work in another project, subject to explicit cross-project authority.

## 4. Lifecycle and control model

Use a configurable lifecycle, not one hardcoded sequence for every project.

Default lifecycle:
1. **Proposed** — idea captured; no execution authority.
2. **Discovery** — objectives, stakeholders, constraints and feasibility questions identified.
3. **Planning** — scope, deliverables, work breakdown, schedule, resources, cost, risks and governance prepared.
4. **Awaiting approval** — the relevant sponsor/owner approves the charter and baseline.
5. **Active** — controlled execution against the approved baseline.
6. **Paused / blocked** — work is stopped or constrained with a recorded reason and restart conditions.
7. **Closing** — deliverables, handover, financial reconciliation and outstanding obligations reviewed.
8. **Completed** — closure criteria met and accepted by the authorised person.
9. **Cancelled** — ended with reason, authority and retained history.

Projects can have domain-specific stage gates and parallel workstreams. The lifecycle profile must define permitted transitions, mandatory evidence, approval roles and closure conditions. A project cannot become completed merely because every task is marked done.

## 4A. Assumption register (implemented domain capability)

Assumptions are first-class project records, separate from risks and issues. Each record may capture its statement, rationale, validation plan, accountable owner and review time. It begins OPEN and can be resolved as VALIDATED or INVALIDATED only with an explanatory note, or marked SUPERSEDED only when the replacement assumption already exists. Resolution records the acting user and timestamp. Changes use dedicated project permissions, optimistic project versions and the normal immutable command event history.

This is a universal planning primitive: for example, a geologist can track an assumption about site access or seasonal conditions; a researcher can track a study premise; a construction team can track a utilities or supplier assumption; and a business team can track a customer or delivery premise. It does not validate scientific, engineering, legal or financial truth. The responsible person supplies and confirms the evidence.

## 5. Universal planning capabilities

The engine must model:

### Outcomes and scope
- project purpose, measurable outcomes, success criteria and constraints;
- in-scope / out-of-scope boundaries;
- stakeholders, sponsor, owner and decision rights;
- assumptions and unresolved discovery questions;
- deliverables with acceptance criteria and accountable approvers.

### Work and schedule
- hierarchical work breakdown and reusable templates;
- dependencies (finish-to-start, start-to-start, finish-to-finish, start-to-finish, plus configurable lag/lead);
- duration estimates, calendar constraints and working days;
- milestones, baseline dates, current forecasts and actual dates;
- critical path and schedule impact analysis;
- resource capacity, assignment, availability and workload;
- recurring, conditional and externally triggered work.

### Cost and procurement
- approved budget by category, period, work package and funding source;
- estimates, contingencies, commitments, actuals and forecast-at-completion as separate values;
- supplier, quotation, purchase request, contract and delivery records;
- currency and integer minor-unit money representation;
- approval limits and separation of duties;
- no claim that a payment or supplier delivery occurred without verified evidence.

### Delivery, quality and evidence
- quality/acceptance plans and inspection checkpoints;
- evidence requirements by deliverable and stage gate;
- defects, non-conformance, corrective actions and retesting;
- versioned documents and traceable approvals;
- human sign-off by appropriately qualified professionals where required.

### Governance and change
- risks, issues, assumptions and dependencies (RAID);
- decision register with decision owner, authority, rationale and consequences;
- change requests with impact assessment against the approved baseline;
- explicit approvals bound to actor, project, action, target version and decision;
- escalation rules and exception handling;
- audit trail and immutable event history.

### Reporting and learning
- plain-language status and exception summaries;
- progress against deliverables, milestones, scope, budget and risk;
- configurable reports for sponsor, team, funder, client or regulator;
- status-date snapshots and source evidence;
- handover, closure checklist and lessons learned.

## 6. Universal engine plus project profiles

Do not create separate project engines for construction, research, marketing, engineering and other domains.

Use a profile/configuration layer containing:
- profile ID and version;
- domain vocabulary and labels;
- default lifecycle and stage gates;
- work-item types and required fields;
- default work breakdown templates;
- dependency and scheduling conventions;
- deliverable types and acceptance criteria templates;
- risk categories and scoring method;
- budget categories and procurement checkpoints;
- evidence and document requirements;
- report layouts and metrics;
- required human roles and sign-offs;
- jurisdiction-specific policy references, where applicable.

Profiles are proposals, not authority. A user can adapt a profile. The engine validates the profile schema and records which version was used. Changes to a profile do not silently rewrite existing projects.

Initial profiles should be configuration packs, not code branches: general project, construction/infrastructure, engineering/product development, academic research, marketing/campaign, event, operations/continuous improvement and public/NGO programme.

## 7. Data architecture target

Use D1 as the authoritative transactional record, with versioned relational entities and immutable event history. Use R2 for documents/evidence and encrypted object metadata. Use Queues for asynchronous fan-out and notifications. Use Durable Objects or Workflows only for bounded coordination/long-running orchestration where their lifecycle guarantees are needed. KV is a cache, never the authoritative project record.

Proposed versioned table families (names are logical; exact SQL migration is a separate reviewed implementation step):

- `core_v2_portfolios`
- `core_v2_programmes`
- `core_v2_projects`
- `core_v2_project_memberships`
- `core_v2_project_profiles`
- `core_v2_project_baselines`
- `core_v2_project_scope_items`
- `core_v2_project_deliverables`
- `core_v2_project_milestones`
- `core_v2_project_dependencies`
- `core_v2_project_resources`
- `core_v2_project_assignments`
- `core_v2_project_budgets`
- `core_v2_project_financial_entries`
- `core_v2_project_procurement_records`
- `core_v2_project_issues`
- `core_v2_project_risks`
- `core_v2_project_assumptions`
- `core_v2_project_decisions`
- `core_v2_project_change_requests`
- `core_v2_project_evidence`
- `core_v2_project_events`
- `core_v2_project_reports`

All mutable records require stable IDs, schema version, owning workspace/organisation, project scope, status, record version, created/updated actor and timestamps. Writes use optimistic concurrency (compare-and-swap) and append an event. Relationships must have foreign keys and indexes appropriate to scoped queries. Avoid one giant JSON blob as the source of truth; JSON may hold validated profile-specific extension data, not replace core relational invariants.

The project owner/initiator, current accountable sponsor, assigned worker and acting-on-behalf-of identity must remain distinct.

## 8. Access, delegation and confidentiality

A project membership is not blanket access to every project resource.

Every read and write must be scoped to the authenticated actor, organisation/workspace, project, resource, purpose and action. The authorisation engine must apply minimum-necessary access and deny by default.

Support:
- sponsor, project owner, project manager, workstream lead, contributor, reviewer, supplier/partner and observer as configurable role labels;
- exact permissions for view, comment, propose, assign, edit, approve, export and administer;
- project-wide, workstream, deliverable, document and field-level scope;
- time-bounded and revocable invitations/delegation;
- supplier access limited to their own deliverables and evidence;
- separate visibility for budgets, commercial terms, HR/personnel data and confidential research;
- dual approval or separation of duties for defined financial and high-impact actions.

A project manager may coordinate professional work but cannot certify engineering safety, approve clinical judgement, sign legal opinions, verify research integrity or replace any required qualified human sign-off.

## 9. AI and deterministic execution boundary

AI may:
- interpret ordinary language and multiple intents;
- identify the project and relevant workspace, subject to deterministic identity/context checks;
- extract facts, dates, amounts, names, constraints and reported events;
- draft a proposed charter, work breakdown, schedule, risk register or report;
- suggest dependencies, highlight contradictions and explain likely impacts;
- ask one concise clarification at a time;
- summarise verified project state and distinguish confirmed facts from unverified reports.

Deterministic code must:
- validate all typed schemas, IDs, actor bindings, resource versions and project membership;
- compute schedule/dependency and budget calculations from explicit inputs;
- evaluate access, approval, policy and stage-gate requirements;
- persist baselines, assignments, decisions and events;
- execute only typed, allowlisted operations;
- enforce idempotency, compare-and-swap, replay safety and reconciliation;
- verify provider evidence before recording an external outcome.

AI must not invent dates, budgets, completion, inspection results, qualifications, approvals or provider receipts. AI-generated plans remain drafts until accepted through the applicable approval process. No AI-produced engineering calculations or safety certifications.

## 10. Natural-language interaction rules

- Resolve references such as "that project", "the clinic build" or "the marketing campaign" only when there is one unambiguous project in the actor's permitted workspace.
- If multiple projects match, ask the user which one; do not guess.
- Preserve pending project context across unrelated interruptions, but do not let it capture or advance unrelated requests.
- A correction such as "No, the roof comes first" updates the proposed dependency only after identifying the exact work items and obtaining required confirmation.
- A report such as "the supplier is late" creates a reported event/issue for review; it does not automatically change the baseline or mark procurement as failed.
- "Assign this to Thabo" requires identity resolution, project membership and permission checks. A display-name match alone is insufficient.
- "Send the report to everyone" requires recipient resolution, audience preview and explicit approval of the exact document and recipients.
- "Approve the new budget" requires a project-scoped approval request, version binding and the actor's actual financial authority.
- Always distinguish proposed, accepted, approved, in-progress, verified and completed states.

## 11. Integration with existing Core 2.0

The project OS must be a first-class Core capability, not a parallel phrase-based feature.

Proposed capability ID: `work.project-management`.

Canonical intent families should cover:
- create / discover / select project;
- define or revise charter and scope;
- create / revise work breakdown and deliverables;
- schedule / dependency / resource planning;
- project status / progress / report;
- record issue / risk / assumption / decision;
- request / review / approve change;
- budget / procurement / supplier tracking;
- invite / assign / delegate;
- pause / resume / close / hand over.

Each capability must have a deterministic adapter with typed start, advance, reconcile and recovery contracts. The production Worker must not be described as project-OS enabled until the Core runtime is actually integrated and the relevant adapter is dispatched through the universal interpretation gate.

Do not overload `business.administration` or the current actor-owned generic task adapter as the project system. Project work must support shared organisation/team ownership and project-scoped authorisation.

## 12. Implementation sequence and release gates

### Stage A — domain and schema foundation
- review this specification against the organisation model and existing Core task/journey/approval records;
- decide exact project/workspace/organisation foreign keys and actor attribution;
- add isolated, forward-only migrations for project entities, events, profiles, memberships, baselines and dependency constraints;
- add migration replay, foreign-key, uniqueness, version and scope-isolation tests.

### Stage B — deterministic project kernel
- implement D1 stores with strict schemas, version checks and append-only events;
- implement project lifecycle transitions, work breakdown, deliverables, milestones and dependencies;
- implement deterministic schedule calculations and baseline snapshots;
- test cycles, invalid references, cross-project dependency policy, concurrent edits and replay.

### Stage C — collaboration and authority
- connect project memberships to the versioned organisation/unit/team authority model;
- implement invitations, acceptance, actor binding, role labels and scoped grants;
- enforce per-resource read and write access;
- implement approval and change-control workflows.

### Stage D — profile and planning layer
- implement versioned project profiles and reusable templates;
- implement deterministic cost/schedule/resource calculations;
- introduce domain profile packs incrementally with human review gates;
- no industry profile may bypass the universal engine or safety boundaries.

### Stage E — natural-language adapter
- add Core capability registry entry and typed project adapter;
- add interruption/resume and multi-intent tests;
- prove unrelated requests do not advance project state;
- prove ambiguous project references ask one question rather than guessing;
- prove the AI cannot directly mutate a project or approve an action.

### Stage F — controlled rollout
- shadow/read-only evaluation first;
- controlled test workspace and synthetic projects;
- parity, security, privacy, recovery and load review;
- explicit owner approval before production migration, OAuth/provider connection, merge or deployment.

## 13. Acceptance criteria

The project operating system is not complete until tests demonstrate:
1. A person can manage multiple projects without cross-project data leakage.
2. A team can collaborate with scoped access and shared project state.
3. A project can contain phases, work packages, deliverables, milestones, dependencies, resources, budgets, risks, decisions, changes and evidence.
4. Construction, research and marketing profiles can use the same engine with different terminology and stage gates.
5. Baseline changes require explicit change control; forecasts do not overwrite approved baselines.
6. A supplier delay is recorded as an issue/report and its impact is analysed without fabricating facts.
7. A dependency cycle is rejected; schedule calculations are deterministic and testable.
8. A user can interrupt a project conversation with another request and later resume without losing or corrupting either context.
9. Delegated users can see and do only what their exact grants permit; revocation takes effect.
10. Consequential assignments, approvals, budget changes, external sharing and supplier actions require action-specific approval where policy says so.
11. Every material transition has actor attribution, versioning, idempotency and an auditable event.
12. Completion requires verified acceptance evidence and authorised closure, not a green task list.
13. The system never claims professional certification, regulatory compliance or external execution without authoritative evidence.

## 14. Current truth

The Core 2.0 development branch now contains an early, typed project foundation:

- encrypted D1 project aggregates with version-checked compare-and-swap persistence;
- lifecycle commands, work items, dependency-cycle checks and evidence-backed deliverable completion;
- project-local resource allocations with active organisation-membership checks (not yet cross-project capacity planning);
- budget lines and commitment/actual cost records (not an accounting ledger or payment system);
- milestone-based schedule baseline snapshots, guarded by an injected trusted approval verifier;
- evidence metadata registration, classification-aware response redaction and explicit read permissions for finance, procurement, governance, risk, resources and evidence;
- procurement request and supplier-bid records, plus approval-gated award proposals;
- regression tests for authority, evidence, approval ordering, concurrency conflicts and compatibility.

These are foundations, not a complete project operating system. The following remain unimplemented or not wired end-to-end:

- production R2 file upload/download, malware scanning, content hashing against stored bytes, retention and scoped sharing;
- real approval-ledger consumption wired into the Worker composition; the application service only exposes a trusted verifier injection point and fails closed when none is supplied;
- organisation/project role templates, invitation and acceptance, WhatsApp actor binding, and automated provisioning of project grants;
- cross-project resource calendars, workload leveling, deterministic schedule forecasting/critical-path calculations and earned-value reporting;
- full procurement policy, RFQ/supplier communication, purchase orders, delivery confirmation, invoice reconciliation and payments;
- a universal natural-language project adapter dispatched through the production Worker and interruption/resume support across project workflows.

The project OS is therefore **not live in production**. PR #296 remains a draft development PR. CI success validates the tested code and dry-run build only; it does not constitute production readiness, a merge or deployment.

This document describes the architecture and current implementation boundary.


## 6B. Dedicated science and laboratory depth

The science catalogue explicitly covers life and biomedical sciences, virology, microbiology, molecular biology and genetics, immunology, cell biology, biochemistry, bioinformatics, clinical research coordination, epidemiology/public health, analytical chemistry, physics, materials science, food science, ecology/conservation biology and agricultural biotechnology. Separate operating profiles cover life-science research, physical/chemical sciences, laboratory operations and epidemiology/public health.

Each specialisation carries its own workflows, research/sample/data records, provenance and quality controls, optional integrations and boundaries. Virology and microbiology workflows are administrative and research-coordination support only: they do not provide pathogen handling, culturing, propagation or biosafety instructions. Clinical and human-subject research requires applicable institutional approvals, consent and restricted data access. Qualified scientists and authorised institutions retain all scientific, clinical, biosafety and regulatory decisions.

## 6A. Adaptive professional depth engine (implemented planning capability)

The universal work engine is complemented by a data-driven professional depth layer in `src/core/planning/professionalAdaptiveDepth.js`. It consumes canonical profession and specialisation IDs; it does not match phrases, invoke providers, provide professional advice or execute work.

A depth pack can define:
- field-specific focus areas and workstreams;
- ordered workflow stages and their intended purpose;
- specialist record/artifact types and the information each must preserve;
- required universal capability domains;
- optional external-tool recommendations (recommendations only, never proof of a connection);
- professional boundaries and mandatory human review.

The specialist catalogue currently contains 50 distinct depth packs covering all 47 profession operating profiles in the current registry. It includes mineral exploration, engineering geology, hydrogeology, applied geophysics, mine operations, metallurgy/process work, civil/structural engineering, environmental assessment, quantity surveying, land surveying, architecture, electrical engineering, mechanical engineering, agronomy, veterinary, dental, pharmacy, nursing, psychology/counselling, HR, procurement/supply chain, logistics/fleet, marketing, media/journalism, creative design, security services, hospitality/tourism, funeral services, accounting/bookkeeping, academic research, software/product delivery, industrial/organisational psychology, construction delivery, rental property management, legal matter operations, chartered accountancy, audit/assurance, medical practice operations, estate agency, trade contracting, tutoring/education, recruitment, beauty/wellness, automotive workshop, cleaning/facilities, brokerage, driving schools, and town planning.

The same profession may have multiple distinct specialisations. For example, a geology profile can select mineral exploration, engineering geology, hydrogeology or geophysics. Each has different work stages, records, evidence and review boundaries.

The blueprint also adapts to structured project context: objectives, deliverables and acceptance criteria, user-supplied standards references, constraints, project phase, jurisdiction metadata, discipline mix and team model (solo, small team, multidisciplinary team, department or multi-organisation). It derives coordination controls for these inputs while explicitly not treating user-supplied standards as validated rules or automatically applying jurisdictional law. Unknown context fields and malformed deliverables fail closed.\n\nThe blueprint also adapts to declared experience (`LEARNER`, `JUNIOR`, `PRACTITIONER`, `SENIOR`, `LEAD`, `EXECUTIVE`) and project complexity (`SMALL`, `MODERATE`, `COMPLEX`, `PROGRAMME`). Junior/learner plans flag additional review scaffolding; senior/lead/executive plans expose delegation and oversight needs; complex programmes add formal work breakdown, interface/dependency control, baselines, change control, risk/assumption reviews and stage gates.

Unknown or mismatched specialisations fail closed. If no specialist pack exists, the result explicitly says `GENERAL_PROFILE_ONLY`; it does not invent specialist methods. New depth packs can be added as data without creating a separate project engine.

This is a planning foundation, not a claim that every professional workflow or external integration is already operational. The pack defines coordination structure and records; it does not supply engineering calculations, scientific conclusions, legal/financial/medical advice, regulated decisions or professional certification. Qualified people remain accountable for specialist judgements and sign-off.
