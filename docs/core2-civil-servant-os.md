# Core 2.0 — Civil Servant OS

Status: **FOUNDATION IN PROGRESS — NOT LIVE, NOT CONNECTED TO EMPLOYER OR PENSION SYSTEMS**

## Product boundary

Civil Servant OS is a Core 2.0 vertical for the complete South African public-service and state-workforce lifecycle: applicant, appointee, serving employee, former employee, pensioner and beneficiary. WhatsApp is the user-facing channel. Core owns identity, consent, durable journeys, approval, audit, idempotency, recovery and status. The vertical contributes domain configuration and deterministic authority-specific adapters only.

It is not a replacement payroll, HR, pension, bargaining-council or government system. The authoritative employer, department, payroll provider, pension fund or statutory body retains ownership of its records and decisions.

## Architecture invariants

1. One Core 2.0 runtime and one durable journey/task/approval/audit model. No standalone civil-servant engine, parallel identity, parallel consent store or duplicate case manager.
2. Free-form WhatsApp messages enter the universal Core intent gate. No phrase, regex, keyword or vertical-specific bypass.
3. AI interprets and asks clarifying questions. Deterministic Core policy validates the employer, occupation, lifecycle stage, scheme, authority, consent and requested action.
4. Preparation and guidance may be offered with verified source material. Reading personal records requires a verified, authorised connection and purpose-bound consent. Writes/submissions require exact action/payload approval and a verified authority route.
5. No inferred eligibility, invented vacancies, salary promises, pension estimates, legal conclusions or claims that an application/claim was lodged without authoritative evidence.
6. Unknown provider outcomes are reconciled; they are never blindly retried. The user sees accurate statuses such as PREPARATION_ONLY, OFFICIAL_PORTAL_HANDOFF, AWAITING_AUTHORITY, SUBMISSION_UNCERTAIN or VERIFIED_COMPLETE.
7. No production secrets, migrations, external writes, deployment or traffic cutover in this build phase.

## Lifecycle coverage

- Recruitment and appointment: vacancy discovery, eligibility preparation, CV/application packs, interview preparation, appointment and onboarding checklists.
- Employment records: service certificates, employment confirmations, record requests and secure personal document vault.
- Pay and conditions: payslip explanation, salary/allowance/deduction queries, salary progression, occupational-specific dispensations and tax documents.
- Leave and wellness: leave process preparation, sick leave documentation, incapacity process navigation and referrals.
- Career development: internal vacancies, promotion packs, training, bursaries, qualifications and professional registration.
- Mobility: transfers, secondments, acting appointments and placement requests.
- Workplace relations: grievance and disciplinary document organisation, deadline tracking, collective-agreement navigation and qualified labour/legal referrals.
- Exit and retirement: resignation, retirement readiness, ill-health retirement navigation and exit documents.
- Pension and benefits: identify the actual scheme first; prepare claims, gather evidence and track claims through the fund/administrator's official channel.
- Beneficiary support: dependant and beneficiary evidence, death/funeral benefits and unclaimed-benefit navigation.

## Authority and framework resolution

Never assume all public servants share one employment or pension framework. Resolve, at minimum:
- employer and sphere (national, provincial, municipal, public entity, uniformed service or other state employer);
- occupation/service and applicable statute or occupational dispensation;
- employment lifecycle stage and effective dates;
- payroll system and actual record owner;
- pension scheme/fund and administrator;
- applicable collective agreement and grievance route.

The DPSA sets public-service norms and standards; it is not the system of record for an individual's HR or payroll record. PERSAL/PERSOL are payroll systems, not a universal employee self-service API. GPAA administers several funds/schemes; GEPF is only one scheme. Municipal and entity staff may have different frameworks and pension arrangements.

## Initial authority map

| Domain | Authority/system owner | Core's role at launch |
|---|---|---|
| Employment and leave record | Employing department/employer HR | Preparation and official request handoff |
| Payroll and payslip | Employer payroll; PERSAL/PERSOL where applicable | Explanation and authorised request preparation |
| Policy and norms | DPSA and applicable legislation | Source-backed navigation |
| Collective agreements | Applicable bargaining council | Versioned guidance and document preparation |
| Public-service oversight/grievances | PSC where its mandate applies | Route identification and evidence preparation |
| Pension administration | Actual fund and administrator, including GPAA where applicable | Scheme identification, claim preparation and tracking |
| Municipal/entity employment | Relevant employer and applicable council | Employer-specific workflow and handoff |

## Integration policy

Each operation gets its own authority record, evidence source, consent purpose, supported-intent allowlist, integration state and reconciliation contract. No integration is marked LIVE_VERIFIED until credentials/authority permission, technical contract, security review, end-to-end tests and real verified responses exist. Prefer direct authorised integrations; use official portal handoff when no supported direct integration exists. Never automate around authentication, CAPTCHA, consent or portal controls.

## Data protection

- Collect only fields necessary for the current case.
- Encrypt sensitive documents and tokens; keep secrets out of logs and model prompts.
- Use the existing Core vault/PIN and actor-ownership controls.
- Apply purpose-bound, revocable consent and least-privilege access.
- Separate the employee's own records from dependant/beneficiary records and require evidence of authority.
- Record access, disclosure, correction and submission events.
- Provide retention, export and erasure handling consistent with legal obligations.

## Delivery phases

1. **Foundation:** lifecycle catalogue, employer/framework/authority resolution, service taxonomy, security model and source register.
2. **Preparation journeys:** recruitment, service letters, payslip explanation from user-provided documents, leave/HR request packs, grievance evidence packs, retirement readiness checklists.
3. **Official authority handoffs:** verified portals, reference capture, user-controlled authentication and status tracking.
4. **Direct integrations:** read-only first, then narrowly scoped writes with explicit approval and verified receipts.
5. **Employer/union partnerships:** only after user value and legal/operational boundaries are proven.

## Release gates

- Unique canonical intents and exact capability allowlists; no generic vertical intent that bypasses Core.
- Every service has a source-backed guide, eligibility boundary, authority owner and status contract.
- Tests cover wrong employer, wrong scheme, missing consent, stale documents, dependant authority, duplicate requests, timeouts and uncertain submissions.
- No feature is advertised as connected or live without verified evidence.
- Full Core tests, migration replay, architecture audit and preview validation must pass on the exact SHA before any release request.
