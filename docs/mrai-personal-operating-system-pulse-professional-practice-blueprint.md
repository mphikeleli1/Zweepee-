# mrAI Personal Operating System, Pulse and Professional Practice Blueprint

**Status:** Architecture and implementation contract. This document does not claim these capabilities are already implemented or production-ready.

## Product direction

mrAI is a WhatsApp-native personal operating system for an individual and the work, businesses and responsibilities they choose to manage. WhatsApp is the user's doorway; mrAI owns the connected software, records, workflows and follow-through behind it.

This is not a collection of unrelated chat bots. It is one evolving, user-controlled profile connected to specialist capabilities.

**One person. One evolving profile. One WhatsApp relationship. Their whole world, connected by mrAI.**

A user should be able to say:
- "Run my engineering practice."
- "Run my rental business."
- "Help me manage my research projects."
- "Find tenders suitable for my company."
- "Tell me when something important needs my attention."

mrAI must understand the intended outcome, ask only for missing essential information, prepare a tailored plan and use deterministic, permissioned workflows to carry it out.

## Six connected layers

1. **Personal profile:** identity, preferences, goals, skills, qualifications, businesses, roles, locations, relationships and user-declared context.
2. **Memory and records:** durable, source-labelled facts and records from interactions and user-authorised connections: projects, clients, invoices, orders, applications, documents, commitments and outcomes.
3. **Pulse:** watches approved sources and the user's own records for changes, deadlines, risks and opportunities; matches them to the user's current context and goals.
4. **Intelligence:** understands relationships across the profile and records, identifies relevant next steps and explains why something matters.
5. **Specialist workspaces and execution:** tailored professional/business operating workflows, connected tools and provider adapters, with deterministic execution and verified outcomes.
6. **WhatsApp:** the primary conversational and notification interface. Ordinary use must not require another app.

These are logical responsibilities, not a mandate to create six separate services or duplicate existing foundations.

## Personal profile and memory contract

- Keep one canonical user identity, with multiple separately scoped personal, business and professional workspaces owned by that user.
- Store facts with provenance: user-declared, imported from a named connected source, provider-confirmed, inferred suggestion, or unresolved.
- Store when a fact was observed, when it expires or should be refreshed, and the source/permission that allowed it to be used.
- Never silently turn an inference into a confirmed fact. Ask the user to confirm material profile changes.
- Allow the user to inspect, correct, restrict, disconnect, export and delete their information.
- Keep client, patient, student, employee and counterparty records separated by workspace and purpose. An admin helper must not expose confidential case records or make professional judgements.
- Do not collect sensitive information merely because it might be useful. Request only what a specific task needs.
- Connections are granular and optional. Connecting one service must not grant unrelated permissions.

## Pulse: proactive opportunity and attention engine

Pulse is not generic marketing, a broadcast feed or a notification wrapper. It is a personal matching and follow-through service.

### Inputs

- User-authorised external sources and provider feeds.
- Official public opportunities and notices where lawful access exists.
- User profile, goals, qualifications, business capabilities, location and stated preferences.
- Existing work: projects, deadlines, invoices, applications, commitments and documents.
- Explicit user watchlists and interests.

Each source must declare its owner, access method, refresh limits, terms/permissions, freshness, reliability and whether its information is official, provider-supplied or unverified.

### Matching

For each new or changed item:
1. Validate and normalise the source record.
2. Determine whether it is current, authentic enough for the claimed status, and still open/relevant.
3. Compare it with the user's confirmed profile and declared goals.
4. Apply hard eligibility requirements separately from softer relevance signals.
5. Explain the match using evidence and identify missing or uncertain requirements.
6. Suppress duplicates, expired items, poor matches and repeated notifications.
7. Respect user frequency controls, quiet hours, category preferences and opt-outs.

Never claim that a user qualifies when eligibility is uncertain. Say what appears to match, what is missing and where the user must verify.

### Example WhatsApp pulse

"A public works tender may fit your civil engineering business. The scope mentions road rehabilitation in your service area. Your profile shows relevant project experience, but I have not confirmed the required grading or CIDB status. It closes on [verified date]. Would you like me to check the requirements and prepare a bid checklist?"

A pulse must include the source, date checked, deadline (if verified), reason for matching, material gaps and a clear next action. It must not manufacture tenders, eligibility, deadlines or provider status.

### User-controlled actions

- "Show me more" changes the feed.
- "Not relevant" records a preference correction.
- "Watch this" creates an explicit watch.
- "Prepare it" starts a preparation workflow.
- "Apply/submit" requires separate, exact approval for the final payload and destination.
- Silence is never consent.
- A generic "yes" must never approve a different or later action.

### Lifecycle

DISCOVERED → VALIDATED → MATCHED → OFFERED → ACCEPTED_FOR_PREPARATION → PREPARED → AWAITING_EXACT_APPROVAL → SUBMITTED → PROVIDER_CONFIRMED.

Also support REJECTED, EXPIRED, WITHDRAWN, NOT_ELIGIBLE, BLOCKED, UNKNOWN and RECONCILIATION_REQUIRED. An attempted submission is not a confirmed submission. An uncertain provider outcome must be reconciled before retrying.

## "Run my business" and professional operating workspaces

This is a first-class product capability, not a generic chatbot prompt and not a single fixed template.

When a user says "run my practice/business", mrAI should:
1. Identify the person, business/practice model, discipline, jurisdiction and intended outcomes.
2. Reuse known profile and connected records; do not make the user repeat known information.
3. Ask one short question at a time only where an essential detail is missing.
4. Build a tailored operating map: services, clients, projects, team, workflows, records, tools, deadlines, reporting and controls.
5. Separate what mrAI can do now, what requires a connection, what requires user approval and what remains a professional responsibility.
6. Start with useful low-risk work and progressively offer deeper capabilities.
7. Keep an understandable activity record and report unfinished items, blockers and uncertain outcomes.

### Shared business capabilities

Where relevant, support client/contact management, enquiries, proposals and quotations, project setup, task ownership, schedules, document control, correspondence drafts, meeting notes, procurement preparation, supplier coordination, timesheets, invoice preparation, receivables follow-up, expense capture, reporting, reminders and opportunity discovery.

Do not claim accounting, payroll, tax, legal compliance, engineering validation or other regulated/specialist capabilities unless the relevant deterministic implementation, data access and validation exist.

### Specialist depth

Use the existing professional profile and adaptive depth foundations as the starting point. Tailor workflows and records to the user's actual discipline and specialisation; do not create a shallow generic professional experience.

Examples:
- **Engineer:** project registers, design/review workflows, drawing and revision registers, site actions, RFIs, submittal tracking, quality-document administration, client reporting and tender discovery. Engineering calculations, design approval, safety decisions and certification remain with appropriately qualified people and verified tools.
- **Industrial psychologist:** practice administration, appointment and consent workflows, client-file administration, assessment scheduling, report-production checklists and professional-development tracking. No automated diagnosis, assessment interpretation or professional opinion.
- **Architect:** project stages, client briefs, drawing/revision registers, consultant coordination, submissions tracking and fee/proposal administration. No unverified code compliance or design certification.
- **Geologist:** fieldwork planning, sample and chain-of-custody registers, datasets, laboratory coordination, report workflow and tender/opportunity tracking. No invented measurements or scientific conclusions.
- **Accountant:** client onboarding, document collection, deadline tracking, bookkeeping workflow coordination and review queues. No unsupported tax/legal advice or filing claims.
- **Researcher:** study/project registers, ethics-approval tracking, literature and source management, data dictionaries, reproducibility checklists and manuscript workflow. No fabricated evidence or results.

The specialist layer may structure work and prepare drafts; it must not impersonate a licensed professional or make decisions reserved for that professional.

## Architecture and implementation rules

- Reuse and progressively connect the existing Personal Agent, User Passport Durable Object, onboarding/profile storage, professional adaptive-depth packs, execution runtime, provider adapters and WhatsApp ingress. Do not create a competing profile or duplicate Pulse framework before checking all existing code and migrations.
- First perform a full source and migration audit for existing Pulse tables, schedulers, feeds, profile records, permissions, connection records, professional profiles, task/workspace engine, WhatsApp delivery paths and approvals.
- The inspected PersonalAgent memory is largely in-memory and order-focused; the Passport Durable Object stores a basic merged JSON object. Neither alone proves a complete cross-domain profile.
- The inspected branch has mrAI self-awareness, not a complete user digital twin. Do not confuse the two.
- Existing network discovery/matching is not a verified opportunity directory. Its job/property/travel paths explicitly return no verified matches. Do not use it to invent tenders, vacancies, funding or property.
- The current tender path is preparation-oriented; public procurement remains disabled in Core pending a deterministic adapter and verified provider workflow. Pulse must not present a guide or unverified listing as a live tender feed.
- External agent interoperability (other agents calling mrAI) is distinct from user-authorised outward connections (mrAI acting through the user's connected services). Keep both bounded and authenticated.
- Natural language interpretation may classify, extract and plan. Deterministic code validates permissions, exact action contracts, ownership, scope, approval, idempotency and execution.
- Every consequential action must be bound to the user, connected account, provider, exact action, exact resource and exact payload/version. Approval is single-use and expires.
- Provider responses must be verified before reporting completion. Timeouts and ambiguous results remain UNKNOWN until reconciled.
- Scheduled Pulse work must be bounded, rate-limited, deduplicated, auditable and safe to retry. Use official/provider feeds or explicitly permitted sources; do not scrape or bypass access controls.
- WhatsApp is the primary interface. Any browser, portal or external service handoff must be explained plainly and used only when necessary.
- All customer-facing language must be plain, short and jargon-free.

## Delivery sequence

### Stage 0 — truth audit (required first)
Map the real current code for profile identity, Passport, memory, Pulse tables and scheduled jobs, source feeds, connection grants, professional profiles, task/workspace engine, WhatsApp message delivery, approvals and provider verification. Record exact file paths, migrations, runtime call sites, tests and gaps. Do not infer implementation from a catalogue or unused module.

### Stage 1 — canonical user context
Design and implement a durable, versioned, provenance-aware profile and memory model with workspace boundaries, user controls, retention and migration from existing Passport/profile records. Add read/write tests and migration rollback/replay tests.

### Stage 2 — Pulse foundation
Implement source registry and health/freshness tracking, normalized opportunity records, user watch preferences, evidence-backed matching, deduplication, relevance feedback, delivery controls and auditable lifecycle. Begin with one verifiable opportunity source and one user segment; do not claim broad coverage prematurely.

### Stage 3 — prepare and follow through
Connect accepted pulses to existing preparation workflows (starting with tenders and employment where supported). Generate checklists and document drafts from confirmed records. Add exact approval and provider-verification paths only where real adapters exist.

### Stage 4 — professional practice operating system
Turn "run my business/practice" into a tailored workspace setup and operational plan. Start with shared administration plus deep specialist packs; implement each action through registered deterministic adapters and explicit capability status. Validate with real independent professionals in different disciplines.

### Stage 5 — expansion
Add further sources, professions and connected tools based on source reliability, user demand, permissions, economics and measured task performance. Keep all viable opportunities on the roadmap; sequence them by evidence and execution capacity.

## Minimum acceptance tests

- A user can describe a business/practice in natural language and receive a tailored setup, not a generic checklist.
- The same phrase produces materially different workspaces for an engineer, industrial psychologist, geologist and accountant.
- Existing confirmed profile information is reused; unknown or inferred details are clearly labelled and confirmed when material.
- A tender pulse is delivered only from a current, traceable source and includes its source, checked date, verified deadline, match rationale and gaps.
- A poor or expired opportunity is not sent; duplicates and repeated alerts are suppressed.
- User feedback changes later matching; opt-out and quiet-hour settings are honoured.
- "Prepare" can create drafts without submitting. Submission requires exact, single-use approval.
- Provider timeout never produces a false success message or blind duplicate submission.
- Workspace data is isolated between users and between confidential client/case records.
- A user can inspect, correct, disconnect, export and delete supported profile/memory data.
- Every claimed capability is labelled accurately as designed, implemented, tested, integrated or production-verified.
- WhatsApp remains the default user experience; no app download is required for ordinary workflows.

## Product truth

This blueprint is the target architecture and implementation contract. It is not evidence that Pulse, a universal digital profile, every professional workspace, every source feed or every provider action is already operational. Each stage must be implemented, tested and verified before being described as live.
