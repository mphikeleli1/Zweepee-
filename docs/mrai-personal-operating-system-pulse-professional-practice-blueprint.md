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


---

## Whole-mrAI product organisation — one assistant, many life domains

This section expands the blueprint into the product-wide organising model. It is part of the same target architecture, not a separate product or a claim that every service is already live.

### The user's experience

The user speaks to one assistant in WhatsApp. They do not need to know which internal service, specialist agent, provider or workflow is responsible. mrAI interprets the outcome, uses relevant authorised context, asks only for essential missing details, and coordinates the appropriate capability.

Examples:
- "Get me KFC."
- "Find flights to Cape Town next Friday."
- "Book two bus tickets to Durban."
- "I need a rental car when I land."
- "Find somewhere to stay near the conference."
- "Help me apply for a job."
- "Check my SASSA status."
- "Help me do my engineering work."
- "Run my accounting practice."
- "Remind me when my invoice is overdue."
- "Tell me if a tender comes up that suits my company."

The user should be able to move naturally between these topics in the same conversation. A new request must not accidentally continue an unrelated old journey. Active tasks must have clear ownership, and a fresh intent must be able to start or switch journeys safely.

### Product domains behind the single assistant

Organise capabilities into these connected domains. These are product boundaries and navigation concepts, not separate WhatsApp bots.

1. **Everyday needs and ordering:** restaurant discovery and ordering (including KFC and other chains), groceries, convenience retail, pharmacy/health-product access where lawful, flowers, gifts and pet supplies.
2. **Travel and getting around:** flights, bus and coach tickets, passenger transport, car rental, accommodation, itinerary planning, travel changes and trip reminders.
3. **Home and property:** accommodation search, rentals, property services, household repairs, moving and local service providers.
4. **Money, grants and essential public services:** SASSA and SRD, NSFAS, UIF, Home Affairs, municipal services, housing support, public notices and other lawful public-service assistance. Officially free services stay free; employment and essential-access assistance are not made conditional on buying something.
5. **Jobs and career:** CV creation, candidate profiles, job discovery, matching and supported applications. Employment remains free to users in the current product strategy.
6. **Personal administration:** calendar, reminders, documents, forms, appointments, family commitments, subscriptions, correspondence and follow-through.
7. **Work and professions:** "Help me do my work" for employed professionals, independent professionals and consultants. Specialist depth should cover the real breadth of professions, not only business owners.
8. **Business and practice operations:** "Run my practice/business" for entrepreneurs, sole practitioners and small firms, with tailored workflows and records.
9. **Projects and teams:** planning, tasks, schedules, meetings, document control, responsibilities, reporting and project follow-through.
10. **Opportunities and growth:** tenders, contracts, funding, grants, training, professional development, suitable jobs, property and commercial opportunities through Pulse.
11. **Commerce and marketplaces:** trusted provider discovery, quotes, bookings, payments, fulfilment, delivery and after-sales support where provider access and economics are proven.

Domains must share the same identity, conversation continuity, user-approved profile context, notification preferences and action-safety rules. They must not share confidential records indiscriminately. A travel provider should not receive professional client files; an employer workflow should not see unrelated family records.

### Two professional experiences, one foundation

**Help me do my work** is for an employed professional who wants help with daily responsibilities without needing to own a business or persuade an employer to buy enterprise software. Examples include preparing a project report, summarising permitted technical documents, tracking meeting actions, organising revisions, preparing a presentation, monitoring deliverables and finding relevant standards or research.

**Run my practice/business** is for an owner, consultant or small firm that wants a tailored operating system for clients, projects, staff, workflows, documents, proposals, finance administration and growth.

Both experiences use the same profile, memory, Pulse, specialist knowledge and execution foundation. A person can move from employee to consultant or owner without starting again. Employer and client confidentiality, workplace rules, intellectual property and professional responsibilities remain explicit boundaries.

### Travel and commerce must be real end-to-end services

For flights, buses, car rentals, accommodation, restaurants and other bookings, mrAI should progressively support the full journey:
- Understand destination, dates, passengers, luggage, pickup/drop-off, vehicle needs, room needs and other relevant preferences without asking for irrelevant details.
- Search current provider inventory or approved booking sources and clearly identify the source and time checked.
- Compare the total price, mandatory fees, baggage/seat/insurance conditions, cancellation rules and material restrictions where the provider supplies them.
- Present suitable choices in plain language.
- Collect only the information required by the selected provider.
- Keep the user in control of account linking, payment methods and permissions.
- Obtain exact approval before payment, booking, cancellation, modification or other consequential action.
- Verify the provider's final confirmation and retain the booking reference and relevant trip details with the user's permission.
- Handle changes, cancellations, refunds and disruptions only to the extent supported by a real provider workflow; otherwise give a clear handoff and track what remains unresolved.

Do not describe a search, quote, estimate, deep link or prepared booking as a completed reservation or ticket. Do not invent live fares, seats, availability, provider partnerships or booking APIs. If a provider does not permit direct booking, offer the official booking route and preserve useful context so the user does not have to start over.

Food ordering follows the same pattern: accurate menu and store availability, transparent item and delivery costs, explicit substitutions, exact order approval, payment/fulfilment verification and clear recovery when a provider response is uncertain. KFC is a priority example, but the architecture must support multiple merchants without hardcoding one chain into the universal intent gate.

### The profile should make every domain smarter

With the user's permission, a single evolving profile can connect useful facts across domains:
- Home and work locations can improve travel, local-service and job relevance.
- Dietary and ordering preferences can improve food suggestions.
- Travel preferences and past trips can improve future trip planning.
- Work skills, qualifications and project history can improve job and tender matching.
- Calendar commitments can prevent unsuitable booking suggestions and improve reminders.
- Business services, capacity and past work can improve commercial opportunity matching.
- Booking references, invoices, applications and project records can support follow-through.

These connections must be explainable and controllable. The user can see what information was used and why. A preference inferred from repeated behaviour remains a suggestion until confirmed when it materially affects a consequential choice. Do not use sensitive or unrelated information to target offers.

### Pulse spans the whole user's world

Pulse should not be a tender-only feature. Subject to user-selected categories and source permissions, it can surface:
- A flight price or travel option that fits a planned trip.
- A bus route or car rental option relevant to a saved itinerary.
- A suitable accommodation option near an upcoming event.
- A job matching the user's declared skills and goals.
- A tender or contract matching a business's verified capabilities.
- A funding or training opportunity with clearly stated eligibility gaps.
- An upcoming deadline, appointment, expiring document or overdue invoice.
- A project dependency or commitment that needs attention.

Each alert must say why it matters, where the information came from, when it was checked, what is confirmed, what is uncertain and what the user can do next. No generic spam, fabricated urgency or hidden paid placement. Sponsored results, if ever introduced, must be clearly labelled and must not distort the relevance explanation.

### Commercial model and trust boundary

Public-service and essential-access services, including SASSA, NSFAS, municipal assistance and employment access, are trust-building acquisition services and remain free where the official service is free. Do not make free assistance conditional on buying another product.

Commercial revenue may come from transparent, sustainable fees or provider commissions on genuinely commercial services such as bookings, delivery, accommodation, marketplaces, business tools and substantial preparation work. Research actual market prices and disclose official charges, provider charges and mrAI fees separately. Do not add hidden markups or imply that a provider fee is an official government charge.

### Whole-platform quality gates

Before any domain is described as live, record its exact capability status:
- **Planned:** documented only.
- **Built:** code exists.
- **Tested:** relevant automated tests pass.
- **Connected:** the required provider/account connection works.
- **End-to-end verified:** a real workflow completed and its result was checked.
- **Production proven:** deployed and monitored with real users and safe recovery.

For every service, maintain a capability register showing the user journey, supported providers, data sources, permissions, deterministic actions, approval points, failure/recovery path, tests, operational owner and current status. A provider catalogue entry or code adapter is not proof of live inventory or booking.

The universal intent gate must handle multi-intent requests and domain switching across all of these domains. AI may interpret and plan; deterministic code must validate the user, workspace, provider, resource, price, exact action, permission and approval before execution. Preserve WhatsApp as the primary interface and do not force an app download for ordinary use.


---

## The open-world promise: anything the user needs help with

mrAI's scope is deliberately **open-ended**. The product is not limited to a fixed catalogue of agents, industries, intents or services. The domain map is an organising aid for the company, not a boundary on what a customer may ask.

The promise is: **Whatever the user needs help with, they can ask mrAI first.** mrAI should understand the desired outcome, work out the next useful steps, use relevant authorised context, and either complete the task through a verified route, coordinate a suitable provider, prepare the work for the user, or explain honestly why it cannot yet be done.

A request outside the current catalogue must not be rejected merely because no hardcoded phrase, named agent or predefined category exists. The universal intent layer should recognise new and unusual requests, identify the domain and sub-tasks, ask only for essential missing details, and route to a safe capability or a clear human/provider handoff. It must not invent an adapter, provider, authority, permission or result.

### Broad life coverage

The following examples make the intended breadth concrete. They are examples, not a closed list.

- **Food, drink and everyday purchases:** restaurants, takeaway, KFC and other chains, groceries, convenience shops, flowers, gifts, pharmacy items, pet supplies, liquor where lawful, household goods, electronics, clothing, furniture and other retail.
- **Health, wellbeing and lifestyle administration:** gym memberships, fitness classes, wellness appointments, finding suitable providers, appointment administration and access to personal records with consent. mrAI must not diagnose, prescribe or replace qualified health professionals.
- **Travel and mobility:** flights, bus and coach tickets, trains where available, car hire, passenger transport, transfers, accommodation, itineraries, travel insurance, visas, entry permits and travel-document checklists.
- **Cars and mobility ownership:** buying and selling vehicles, vehicle searches, inspections through qualified providers, maintenance, repairs, tyres, parts, roadworthy bookings, licensing and renewal reminders, fines and administrative queries, insurance quotes, policy administration and claims assistance.
- **Home, property and living:** rentals, hotels and short stays, property search, landlords and tenants, maintenance, cleaning, security, utilities, moving, storage, garden services and local trades.
- **Insurance and claims:** motor, home, contents, travel, business and other insurance discovery; comparison of supplied policy terms; renewal reminders; document collection; claim preparation; submission only through an authorised provider workflow; claim-status follow-up. Never promise cover, interpret a disputed policy as a licensed adviser, or guarantee claim acceptance.
- **Government, licences and permits:** SASSA, SRD, NSFAS, UIF, Home Affairs, municipal services, business registrations, liquor licences, trading permits, professional permits, construction-related applications and other public or regulatory processes. Explain official requirements and fees using current authoritative sources. Do not imply approval or issue authority documents.
- **Work, education and opportunity:** CVs, jobs, learnerships, education applications, bursaries, training, professional development, tenders, contracts, funding and supplier opportunities.
- **Professional and business life:** employed professionals doing their daily work; independent practitioners; small and growing businesses; operations, customers, quotes, invoices, documents, projects, teams, compliance administration, procurement, marketing and growth.
- **Personal and family administration:** calendars, reminders, appointments, events, celebrations, childcare and elder-care service discovery, document organisation, correspondence, subscriptions, household planning and follow-through.
- **Specialist and unusual requests:** research, technical document organisation, creative and administrative tasks, finding niche providers, coordinating multiple services and new categories not yet anticipated by the product team.

### Four ways mrAI helps

For every request, mrAI should select the most useful honest level of help:

1. **Do it:** complete the task using a tested, authorised and available capability.
2. **Arrange it:** find and coordinate a real provider, booking or service, with the user's exact approval where required.
3. **Prepare it:** gather information, organise documents, draft forms or applications, and prepare the user for the next step without claiming submission or approval.
4. **Guide and hand over:** explain the next steps in plain language and connect the user to the official authority or qualified provider when mrAI cannot safely or lawfully act.

These are not four separate products. They are possible outcomes of the same assistant conversation. The user should not have to know which mode is available before asking.

### Professional, regulated and consequential boundaries

"Anything and everything" describes the breadth of needs mrAI should be ready to help with; it does not mean pretending to hold every professional licence, bypassing rules or taking decisions that belong to the user, an authority or a qualified professional.

- For insurance, visas, liquor licences, permits, vehicle licensing and claims, distinguish information and administration from regulated advice, official decisions and authorised representation.
- Use current primary government, regulator and provider sources for requirements, forms, fees, deadlines and submission routes. Show the source and when it was checked.
- Where a licensed intermediary, attorney, accountant, immigration practitioner, broker, health professional, engineer or other expert is required, route the user to an appropriately qualified person. Do not impersonate one.
- Never fabricate eligibility, legal status, coverage, approvals, licences, permits, bookings, tickets or claim outcomes.
- Obtain user consent before sharing personal documents with providers. Collect only what the specific task needs.
- For payments, bookings, applications, policy changes, claims submissions and cancellations, approval must identify the exact action, provider/authority, amount or material payload, and intended account. A general "yes" must never authorise a different action.
- If the provider's result is uncertain, preserve the state and reconcile it before retrying. Do not create duplicate bookings, payments, claims or applications.

### Open-world product architecture

Keep the user's doorway universal and the execution behind it modular:

- **Universal understanding:** classify intent, extract facts, detect multiple tasks, resolve references and recognise a new request even when phrased unexpectedly.
- **Capability discovery:** check the live capability register for an actually supported action, provider, permission, region and current operating status.
- **Plan and clarify:** create a short task plan; ask one useful question at a time only when needed.
- **Specialist execution:** route to the appropriate deterministic workflow; reuse common identity, profile, documents, payments, approvals and follow-up services.
- **Fallback:** if direct execution is unavailable, offer a safe preparation route, verified official/provider link or qualified human handoff.
- **Learning with consent:** use corrections and user feedback to improve future understanding and relevance; never turn an unconfirmed guess into a fact.

The capability register must be extensible. Adding a new category should not require changing the universal front door or teaching customers a new command. New providers and specialist workflows can be added behind stable contracts, tests and explicit permission boundaries.

The standard is not "mrAI has a chatbot for everything." The standard is "the user can ask mrAI for anything, and mrAI reliably takes them as far as it genuinely can."


## One person across employment, business, teams and organisations

mrAI serves the person across every role they hold. A user may be an employee, independent professional, business owner, director, manager, team member, association member, volunteer or part of a large organisation. These are not separate customer identities or separate assistants. They are different roles and workspaces connected to the same user-controlled profile.

### The same assistant, the right workspace

- **Personal workspace:** the user's own life, family administration, goals, documents and personal services.
- **Employment workspace:** the user's own work tasks, meetings, documents, learning, deadlines and career development, subject to employer rules and confidentiality.
- **Professional workspace:** discipline-specific work for an employed or independent professional, with appropriate review and professional boundaries.
- **Business workspace:** a business or practice the user owns or is authorised to operate, including customers, suppliers, finances administration, projects, staff and daily operations.
- **Team workspace:** shared tasks, projects, meetings, handovers, responsibilities, schedules, documents and team reporting.
- **Organisation workspace:** authorised work for a company, institution, non-profit, association, club, public body or other organisation, with roles, departments, locations, policies, records, workflows and governance controls.

A person may belong to several workspaces at once and move between them naturally in WhatsApp. For example: "Prepare my work report", "Now check my personal calendar", and "What needs attention in our company?" must be understood as different scopes without losing context or mixing records.

### Membership, authority and privacy

- A person is not automatically authorised to access or act for an employer, team, business or organisation merely because they mention it or work there.
- Workspace membership and permissions must be explicitly granted and verifiable. Use role-based access with least privilege, scoped to the specific organisation, team, records and actions.
- Keep personal information separate from employer and organisation records. Do not expose private chats, personal files or another workspace's records to an employer, manager, colleague or administrator.
- Keep employer, client, patient, student, member, employee and supplier records separated by organisation, purpose and access rights.
- Respect employment agreements, workplace policies, client confidentiality, data-protection law and intellectual-property rights. Do not encourage users to upload or connect information they are not permitted to share.
- Require an authorised organisation administrator to create or configure organisation-wide settings, invite members, assign roles, connect shared accounts or approve organisation-level actions.
- Record who requested, approved and performed each consequential action, on whose behalf, against which workspace and record, and with what result.
- A user's personal approval cannot substitute for an organisation's required approval; an organisation approval cannot silently authorise use of the person's private account or data.
- Support join, leave, role change, suspension and offboarding. Revoke access promptly when membership or authority ends, while preserving records the organisation is lawfully required to retain.

### One platform for an individual and the organisation

The product must support both individual adoption and organisation-authorised use. An employee should be able to use mrAI for permitted personal work without their employer owning their personal assistant. An organisation should be able to provide shared mrAI capabilities to its authorised people without gaining unrestricted access to their private lives. A business owner should be able to invite a team and delegate work without sharing every account, document or decision.

The core architecture is therefore one user identity connected to multiple independently permissioned workspaces, with clear ownership, audit history and safe hand-offs between them. WhatsApp remains the front door; the user should not need to understand the internal workspace structure to ask for help.

### Acceptance tests

- The same user can switch between personal, employee, professional, business, team and organisation tasks in one WhatsApp conversation.
- A new request is assigned to the correct workspace; an ambiguous scope triggers one concise clarification rather than guessing.
- A user cannot read or change organisation records without an active, sufficient grant.
- An employer or organisation administrator cannot see the user's private workspace or personal conversations by default.
- Team members see only records and actions their current role permits.
- Organisation-wide actions require the correct authorised approver and exact action approval.
- Removing a member or changing their role immediately changes their access as defined by policy.
- Every consequential action records the actor, workspace, authority, approval and verified outcome.
- Confidential records never leak across users, organisations, clients or workspaces.
