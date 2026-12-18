# mrAI Project Operations and Communications Orchestration

Status: design specification; not yet implemented as a production project capability.
Parent design: docs/mrai-universal-project-operating-system-architecture.md

## 1. Product promise

A user may say "Run my rental project", "Manage the clinic build", or "Coordinate the research project". mrAI should be able to establish and operate the project's working environment, not merely produce a task list.

The operating system coordinates:
- project workspace and communication channels;
- people, teams, roles and scoped access;
- work breakdown, assignments, deadlines and dependencies;
- calendars, meetings, agendas, decisions and follow-ups;
- reminders, escalations and recurring routines;
- documents, evidence, invoices and controlled sharing;
- suppliers, contractors, tenants, clients and other external parties;
- project status, reporting, approvals, risks and changes.

The same orchestration engine serves every project profile. Rental operations are one example, not a separate hardcoded engine.

## 2. "Run my rental project" first-run behaviour

The phrase is an intent to establish a managed rental operation. mrAI should first identify whether the user means one property, a portfolio, a new development, or a specific rental process. Ask one short question only when the distinction materially changes setup.

Then prepare a proposed operating plan, using sensible defaults and clearly marking unknowns:
1. Project name, purpose, owner and properties/units in scope.
2. People and responsibilities: owner, property manager, letting agent, maintenance contact, accountant/bookkeeper and approved suppliers.
3. Workstreams: property readiness, marketing/listings, tenant enquiries, viewings, applications, lease administration, move-in, rent administration, maintenance, inspections, renewals, exit and handover.
4. Deliverables and acceptance criteria: listing approved, property ready, lease signed, inspection recorded, maintenance resolved, deposit reconciled, etc.
5. Deadlines, recurring dates, dependencies and escalation rules.
6. Calendar and meeting cadence.
7. Communication plan and audience for each channel.
8. Document structure and access rules.
9. Budget, invoice and supplier tracking, with financial records kept distinct from payment verification.
10. Reports and dashboard views appropriate to owner, manager and other authorised roles.

The user reviews the proposed structure before mrAI creates external channels, invites people, sends messages, books meetings or shares private documents. The user can accept all, edit one part, defer or decline. Do not make the user complete a large form: collect missing information conversationally, one useful question at a time.

## 3. Channels and communication

The project needs durable, named communication spaces such as:
- project announcements and important updates;
- day-to-day team coordination;
- maintenance and incidents;
- property/unit-specific work;
- supplier or contractor coordination;
- owner reporting and approvals.

A channel is a scoped communication resource, not a substitute for the authoritative project record. Decisions, assignments, dates and approvals made in conversation must be converted into typed project records only after validation and any required confirmation.

Support multiple delivery modes through provider adapters:
- mrAI-native project conversation/thread and notifications;
- one-to-one WhatsApp messages;
- email;
- connected collaboration platforms such as Microsoft Teams or Slack when the user chooses and connects them;
- calendar invitations and meeting links where supported.

Do not assume every channel can be created through every provider. WhatsApp Groups API access is conditional: Meta's documented Groups API requires an eligible Official Business Account and has material limits, including invite-based joining and a small participant cap. The system must check actual account/provider eligibility. If unavailable, create the mrAI-native project channel and offer a supported alternative. Never use unofficial WhatsApp automation or scrape/control a user's personal WhatsApp session to simulate group creation.

Channel creation, participant invitations and outbound messages are external actions. Show the proposed channel name, purpose, members/recipients and message before sending. Each recipient chooses whether to join where the provider requires consent.

## 4. Tasks, assignments and deadlines

A project plan must create structured work items, not just messages:
- unique task/work-package ID and project scope;
- owner and accountable reviewer;
- start/due dates, duration and calendar;
- dependencies and blocking conditions;
- priority, status and acceptance evidence;
- recurrence rules where appropriate;
- source of each date (user-stated, contractual, calculated or suggested);
- reminders and escalation policy.

"Assign this to Thabo" must resolve the correct person and confirm that they have accepted or are otherwise validly assigned under the organisation's rules. A matching display name is not identity proof. Assignment does not grant access to unrelated project or tenant records.

"Move the inspection to Friday" must resolve which inspection and which Friday if ambiguous, check calendar conflicts and dependencies, and show the proposed change. It must not silently overwrite an approved baseline or contractual deadline.

## 5. Meetings and calendar operations

mrAI can prepare, schedule and manage meetings where the user has connected an eligible calendar and granted the relevant permissions.

A meeting workflow includes:
1. Resolve purpose, participants, duration and required decision/outcome.
2. Check availability only for calendars the user has authorised.
3. Suggest times and identify conflicts.
4. Prepare title, agenda, location/video link and relevant documents.
5. Show the exact invite list and time zone.
6. Obtain action-specific approval before sending invitations.
7. Record provider event ID and delivery/result evidence.
8. Track accept/decline responses where available.
9. Prepare agenda and papers, capture decisions/actions, and create follow-up work only after confirmation.

A request to "book a meeting" does not grant permission to invite every project member or expose confidential files. Calendar access can be connected separately from email or file access.

## 6. Reminders, routines and escalation

Support one-time and recurring reminders for milestones, lease dates, rent due dates, inspections, renewals, supplier commitments, approvals and overdue actions.

Each reminder must store:
- target event/work item and authoritative due date;
- recipient(s), delivery channel and time zone;
- recurrence and quiet-hour rules;
- escalation path and conditions;
- user approval/consent and provider delivery state.

Distinguish scheduled, attempted, delivered, failed and acknowledged. Do not claim a person was reminded merely because a reminder job was queued. Provide controls to pause, change or cancel reminder rules. Avoid exposing private tenant, employee or financial details in notifications to people who are not authorised to see them.

## 7. Files, invoices and document workflows

A project workspace can organise documents into controlled folders or collections, for example:
- property records and compliance evidence;
- listings and marketing;
- tenant applications and leases;
- inspections and maintenance;
- supplier quotations and invoices;
- budgets and owner reports;
- meeting agendas, minutes and decisions.

For every file, retain owner, project/property scope, version, sensitivity, source, access policy, retention rule and audit trail. Search and sharing must enforce permissions on every request.

Invoice lifecycle must distinguish:
- draft/prepared;
- reviewed;
- approved for issue;
- issued/sent;
- acknowledged/received;
- payment claimed;
- payment verified against an authoritative payment source;
- disputed, credited, cancelled or overdue.

Creating an invoice, sending it, recording that someone says it was paid, and verifying receipt of funds are four different operations. mrAI must not mark an invoice paid based only on a chat statement if the system represents that status as verified. Financial advice, legal interpretation and regulated accounting decisions remain with qualified professionals.

External file sharing must show the exact file/version, recipient, access level, expiry and whether download/reshares are permitted. Require explicit approval before creating links or granting access. Re-check authority at share time and revoke access when the project relationship ends.

## 8. Rental profile example

The universal engine can load a rental-operations profile with configurable workstreams such as:

- Property onboarding and readiness
- Listing, advertising and enquiries
- Viewings and applicant follow-up
- Tenant selection workflow (without mrAI making prohibited or discriminatory decisions)
- Lease preparation, review and signing workflow
- Deposit and move-in administration
- Rent schedule and arrears follow-up
- Maintenance requests, quotes, approvals and completion evidence
- Inspections and condition reports
- Lease expiry, renewal and notice tracking
- Move-out, deposit reconciliation and handover
- Owner statements and portfolio reporting

The profile may generate suggested tasks, milestones, reminders, meeting agendas and document checklists. It must not invent legal requirements or give legal/financial advice. Lease terms, disputes, tenant rights, eviction decisions, deposit deductions and statutory compliance questions must be routed to qualified professionals or authoritative sources. Human approval remains required for consequential decisions and external communications.

## 9. Permission and choice model

The owner chooses which services to connect. Do not demand an all-or-nothing integration.

Separate permissions for:
- calendar availability versus creating calendar events;
- reading files versus creating files;
- preparing invoices versus issuing/sending them;
- reading email versus sending email;
- internal project notifications versus external messages;
- viewing project data versus viewing sensitive tenant/financial records.

Every permission must state what it allows in plain language, why it is needed, which data it can access and how to revoke it. Start with the minimum access needed. Users may add integrations later.

Use exact, action-specific approval records bound to actor, organisation/project, operation, recipient/resource, resource version and expiry. No generic "yes" may approve a different operation. Re-evaluate authority at execution time.

## 10. Runtime architecture

Introduce a Project Operations Orchestrator above typed project capabilities, not as an AI agent with unrestricted tools.

The orchestrator:
- consumes validated project intent and typed project state;
- determines which deterministic capabilities are required;
- creates a proposed operation plan;
- checks dependencies and permissions;
- requests the required approvals;
- schedules durable work and notifications;
- invokes only allowlisted provider adapters;
- reconciles provider receipts and delivery outcomes;
- records every transition and error for recovery.

Candidate bounded capabilities:
- project workspace/channel management;
- work-item and deadline management;
- calendar/meeting operations;
- reminder scheduling and delivery;
- document/folder management;
- invoice preparation and issue workflow;
- external communication and sharing;
- project reporting and closeout.

Every provider adapter needs explicit capability discovery, permission scopes, deterministic request/response schemas, idempotency, timeouts, retry policy, reconciliation and a truthful availability state. An adapter that is not connected must be shown as unavailable or preparation-only, never simulated as successful.

Long-running work must survive interruptions, duplicate webhooks, retries, provider timeouts and worker restarts. Store authoritative project state and operation state durably; queue delivery is not proof of completion.

## 11. Acceptance tests

Before claiming this feature works, tests must prove:
1. "Run my rental project" creates a proposed full operating plan and asks only necessary clarifications.
2. The user can choose internal channels without connecting email, calendar or file storage.
3. A provider-ineligible WhatsApp group request falls back safely without unofficial automation.
4. No participant is invited and no external message is sent before the exact action is approved.
5. Tasks, dependencies and deadlines persist with version checks and audit events.
6. A task assignment does not grant unrelated tenant, lease or financial access.
7. Meeting invitations are sent only to the approved recipients and exact time.
8. Reminder delivery status is distinguished from scheduling and delivery failure is recoverable.
9. Files are shared only with the approved recipient, version and access level.
10. Invoice draft, issue, claimed payment and verified payment remain distinct states.
11. Interrupting the rental conversation with another request preserves both contexts without cross-routing.
12. A project owner can see portfolio progress while sensitive tenant records remain restricted.
13. Revoked permissions prevent future access and actions.
14. Provider failure or uncertain outcome never produces a false success message.

## 12. Current implementation truth

This is a target operating model. The current Core 2.0 runtime does not yet implement the universal project data model, project operations orchestrator, channel lifecycle, full calendar operations, reminder policy engine, document sharing lifecycle or invoice lifecycle described here. Existing Google Workspace and legacy capabilities must be audited and integrated individually; no production capability should be claimed until its adapter, permission checks, tests, reconciliation and production wiring are proven.
