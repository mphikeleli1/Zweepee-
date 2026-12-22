# mrAI education journey — code audit and target scope

## Why this exists

Education support is a separate, first-class journey alongside employment. It covers parents and guardians applying for children, learners still at school, final-year Grade 12 learners, prospective tertiary students, and people returning to education or skills training.

This document distinguishes existing code from planned capability. A source name, legacy scenario, generic application capability, or prepared document is not proof of a live provider integration.

## What the repository already contains

The codebase has useful pieces, but they are not yet one end-to-end education service:

- `src/lib/nsfasRuleBook.js` contains a dedicated NSFAS guided flow for unsuccessful applications/appeals, missing allowances and general queries. It prepares user-specific drafts and directs users to the portal. Its own module documentation says that nothing is filed or sent; external portal submission and status tracking are not established.
- `src/lib/ruleBookRegistry.js` registers NSFAS as an executable guided Rule Book. This is an internal guided workflow, not proof of an NSFAS API integration.
- `src/whatsapp/round2Handlers.js` contains legacy scenarios for a Grade 1 GDE placement request, school-fee exemption, Umalusi matric-certificate replacement, Transnet learnerships and SETA apprenticeship registration. The GDE, exemption, Umalusi, Transnet and SETA external portals are explicitly described in those scenarios as declared gaps. The canned example details must not be presented as a real user's completed application or verified placement.
- `src/whatsapp/regressionHandlers.js` contains legacy school-fee payment scenarios. These are not proof of school-account lookup, payment-provider connection or payment confirmation.
- `src/employment/jobOnboarding.js` recognises matric, Grade 12 and school-leaver candidates for first-time employment onboarding. This is a jobs pathway, not a university or college admissions workflow.
- `src/intentLayer.js` has a general `GOV_APPLICATION` intent and an `NSFAS` intent, but no dedicated first-class intent for school admissions, tertiary admissions or student registration.
- `docs/universal-execution-layer.md` defines a generic application/forms lifecycle, including prepare, preview, action-specific approval, execute and provider verification. It explicitly warns that generic capability does not mean each provider is connected.
- The Core 2.0 migration removed production calls to the old Round 2/regression phrase-routing paths. Therefore the old school scenarios are repository history/code, not a live route that can safely be advertised as operational.

## Complete education journey to build

### 1. Parent or guardian: school discovery and admission

- Identify the province, municipality/suburb and school year.
- Find nearby public and independent schools from authoritative sources.
- Compare school type, language, grades offered, admission criteria, application windows, catchment/feeder rules, capacity information where officially published, fees and transport considerations.
- Support Grade R, Grade 1, Grade 8 and other entry grades, plus in-year transfers, relocation and cross-province moves.
- Explain official requirements and identify missing documents without inventing eligibility or promising a place.
- Prepare applications for a parent/guardian to review.
- Submit only through an official portal or authorised school channel, with the guardian's explicit approval for that exact application.
- Save the official reference and receipt, track placement, offers, waitlists, missing information, acceptance deadlines and appeals.
- Support school-fee exemption/financial-assistance preparation and route to the school's official process.
- Keep each child's profile and application separate, minimise child data, record the guardian's authority and consent, and never expose one child's documents in another child's application.

### 2. Learner currently at school

- Explain school pathways and available support using current, sourced information.
- Help organise school documents, reports, certificates, examination details and application deadlines.
- Provide information on learner support, inclusive education referrals and relevant public services without making professional or educational-placement decisions.
- Help the learner and guardian prepare for transitions between grades or schools.

### 3. Final-year learner / Grade 12 school leaver

- Build a learner-controlled profile from candidate-declared school subjects, marks/results when supplied, interests, location, affordability and intended study year.
- Discover university, university of technology, TVET, public college and accredited private-provider programmes.
- Compare published entry requirements, subject prerequisites, application fees and waivers, closing dates and official application channels.
- Discover bursaries, scholarships, NSFAS and institutional financial aid, grants, free courses, learnerships, apprenticeships and other routes.
- Prepare and submit separate applications with specific approval for each provider and application.
- Track reference numbers, missing documents, conditional offers, acceptance, registration and residence deadlines.
- Offer alternatives when an application is closed or the learner does not meet a published requirement; do not promise admission or funding.

### 4. Tertiary student lifecycle

- Applications, offers and acceptance.
- Programme/subject selection and registration/enrolment.
- Residence/accommodation applications.
- Funding applications, NSFAS support, institutional aid and appeals.
- Registration blocks, outstanding conditions and deadline reminders.
- Student queries and official handoffs.
- Qualification completion, results and certificate replacement/verification routes.

### 5. Skills and lifelong learning

- TVET colleges, SETAs, QCTO-accredited programmes and public training.
- Learnerships, apprenticeships, internships and workplace-based learning.
- Free online courses and genuinely no-cost certifications.
- Bursaries, scholarships, study grants and employer study assistance.
- Clearly distinguish free, funded, subsidised and fee-paying programmes. Surface registration fees, deposits, equipment costs, travel, accommodation and other material costs when known.

## Execution and trust rules

- Core 2.0 remains the single natural-language intent gate. AI classifies and extracts; deterministic code validates, authorises and executes.
- A parent/guardian is the applicant for a minor where the official process requires it. Capture the adult's authority and consent; do not treat a child's message as permission to submit.
- Obtain only the minimum child data required for the specific application. Avoid collecting identity numbers, birth certificates, health records or school reports before they are necessary; encrypt sensitive documents and restrict access.
- Each application has its own provider, child/learner, institution, academic year, immutable preview and action-specific approval. A YES for one application cannot approve another.
- Do not submit a declaration, pay an application fee, accept an offer or register a learner without explicit approval of the exact action and its consequences.
- Use official portals/APIs or authorised channels. Respect terms, privacy rules, portal restrictions and rate limits. Where automation is not permitted or no integration exists, prepare the information and guide the user to the official channel.
- A queued request, browser click, HTTP response or local record is not proof of submission. Require an authoritative receipt/reference/status before reporting success.
- Track unknown outcomes safely; reconcile with the provider before any retry to avoid duplicate applications or payments.
- Verify the current academic year, application window, eligibility rules, fee status and deadlines at the authoritative source. Never invent school availability, admission odds, bursary amounts or closing dates.
- Distinguish public information, preparation-only help, live provider lookup, authorised submission and provider-confirmed completion in user-facing messages.

## Implementation status

## Current Core 2.0 foundation update

### First executable school-admissions slice: Gauteng public schools

The Core 2.0 `education.applications` adapter now contains a preparation journey with a deliberately narrow first slice:

- Collects a parent-chosen learner label (for example, Child 1), province, academic year, grade, prior-application status, suburb/town and preferred school.
- Requires an explicit parent/legal-guardian authority statement before creating a learner profile.
- Creates separate guardian and learner profiles through the dedicated encrypted education store. Reusing a learner label reuses that guardian-owned learner profile; conflicting ownership fails closed.
- Requires the dedicated education database schema to pass a live readiness check before the journey can start; a missing or unapplied migration fails closed.
- Creates an encrypted application draft, while keeping the ordinary task/journey record limited to non-document application routing details.
- For Gauteng 2027 Grade 1 and Grade 8, distinguishes new late applicants from parents who already applied in the main cycle. The late-application window is reported as 17 December 2026 through 31 January 2027. New late applicants may choose only one school with available space, and placement is final with no decline/objection/appeal option under that late process.
- Parents who already applied are directed to their existing GDE account, not encouraged to create a duplicate late application.
- Other provinces, grades and academic years remain preparation-only until their current provincial rules and windows are verified.

Current Gauteng late-window source: South African Government News Agency, 18 December 2026, https://www.sanews.gov.za/south-africa/gauteng-opens-late-applications-2027-grade-1-and-8-placements. Official portal: https://www.gdeadmissions.gov.za/. The portal itself remains the authority for live school availability and the final submission process.
The GDE portal also exposes an official Explore Schools/feeder-zone tool and admissions-phase calendar. mrAI links parents to those tools; it does not collect a full home address or claim to reproduce feeder-zone results. National Department of Basic Education pages provide provincial department contacts, district-office contacts and baseline school-admissions guidance. These are official handoff sources, not a live national school inventory API.

This is not yet a live school directory, school-capacity lookup, document vault workflow, GDE login, application submission or placement-status integration. The adapter never claims a school is available or an application has been submitted.

- `src/education/d1EducationStore.js` provides actor-scoped AES-GCM encrypted profile/application persistence.
- `migrations-education/0001_secure_education_records.sql` defines the same schema for a dedicated education D1 database, separate from Core task/journey state and the legacy Worker database.
- Core runtime exposes the store only when both `EDUCATION_DB` and `EDUCATION_DATA_ENCRYPTION_KEY` are configured. Supplying only one is a startup configuration error; supplying neither leaves the education capability unavailable.
- The education database must have `migrations-education/0001_secure_education_records.sql` applied before the store is used. No migration is applied by this code change.
- The existing `migrations/0063_secure_education_records.sql` remains part of the legacy migration history; it is not evidence that a newly provisioned dedicated education database has been migrated.
- The education task/journey adapter is not yet connected. `EDUCATION_APPLICATION` therefore remains disabled in Core until the dedicated-store workflow, guardian consent path, provider discovery and per-application approval are implemented.

The source registry added in this PR is a coverage catalogue only. The new school-admissions, school-leaver and tertiary-admissions entries are deliberately marked `PLANNED`. They must remain so until actual source connectors, user journeys, tests, consent controls and provider-confirmed outcomes exist.

Recommended implementation order:

1. Build the education domain model and separate parent/guardian, child/learner and student profiles.
2. Add first-class Core 2.0 task contracts for school admissions, post-school admissions, student registration and education funding, without reintroducing phrase-based routing.
3. Build official-source discovery for provincial education departments, school directories, universities, TVET colleges, NSFAS and bursary/training providers.
4. Implement a reusable application lifecycle using the universal execution layer, with per-application consent, document minimisation, provider-specific adapters and receipts.
5. Pilot one province's school admissions workflow end-to-end before claiming nationwide online registration support.
6. Add tertiary admissions and student registration adapters provider by provider, then broaden national coverage.

## Acceptance tests required before launch

- A parent can start separate applications for two children without mixing names, documents, school choices or approvals.
- A guardian cannot submit until authority/consent and required fields are present.
- School search respects province, year, grade and official application window.
- Grade 8/high-school admission and in-year transfer are distinct workflows from Grade 1.
- A learner in Grade 12 can search tertiary programmes and funding without entering the jobseeker work-history interview.
- An application can be saved as a draft, reviewed, approved, submitted, provider-confirmed, rejected, waitlisted or left in an unknown state.
- Duplicate submissions and payments are prevented through idempotency and provider reconciliation.
- Expired deadlines and unavailable portals are reported honestly with an official next step.
- No test or response claims a submission, placement, funding award or registration without provider evidence.

## Platform-wide conversation language requirement

All WhatsApp-facing replies must follow the shared rule in `src/core/communication/userFacingLanguagePolicy.js`:
- Friendly, patient, respectful and conversational.
- Everyday words, short sentences and one clear question at a time.
- No internal system terms, technical codes, database or implementation details.
- Explain necessary official terms in ordinary language.
- Accept natural-language answers, spelling mistakes, slang and South African language mixing.
- If a person asks for help or says they do not understand, explain more simply without treating that as an answer or advancing the journey.
- Be honest about what has and has not happened. Friendly wording never weakens identity, consent, permission or approval checks.

The shared policy is applied to WhatsApp transport output and to AI-generated clarification guidance. If a message contains internal technical language that the guard recognises, it is replaced with a safe plain-language response rather than exposing the technical details.

Coverage boundary: this is now wired into the shared WhatsApp transport adapter and Core response outbox. Other direct provider-send implementations and non-WhatsApp surfaces still need to be consolidated behind the same send boundary before platform-wide enforcement can be claimed across every channel. No live WhatsApp verification has been performed.
