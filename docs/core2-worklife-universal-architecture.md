# mrAI WorkLife — Universal Core 2.0 Domain

Status: **UNIVERSAL CORE TASK/JOURNEY FOUNDATION ADDED — NOT A COMPLETE OR LIVE SERVICE**

## Product definition

WorkLife is the individual's working-life service inside mrAI. It covers job seekers, public- and private-sector employees, domestic, casual, seasonal, temporary and contract workers, gig/platform workers, independent contractors, self-employed people, former workers, pensioners and beneficiaries.

The customer is the person. An employer account, employer partnership or employer-side integration is not a prerequisite for a person to create a profile, keep their own records, prepare documents, understand a process, organise evidence or use supported official channels.

## Non-negotiable architecture

WorkLife is a domain module on Core 2.0, not a standalone engine.

It MUST reuse the existing shared services:
- identity, actor ownership and authentication;
- purpose-bound consent and the existing secure vault/PIN controls;
- universal intent interpretation and clarification;
- durable Core journeys and tasks;
- action-specific, payload-bound, single-use approval;
- the existing universal ExecutionService and provider registry;
- the existing official government portal/browser handoff and encrypted portal-session storage;
- response outbox, reminders, status tracking, audit, idempotency and uncertain-outcome recovery.

Do not create WorkLife-specific copies of these services. Do not create a second OTP manager, portal-session store, execution engine, approval manager, case manager, document vault or journey manager.

The new src/core/workLife/workLifeCatalog.js file is data-only domain configuration. The existing public-service catalogue remains the public-service segment configuration. It must not become a competing lifecycle engine.

## User journey contract

1. Interpret the user's free-form message through the universal Core intent gate.
2. Resolve the person's working-life context and ask only for missing facts that affect the requested process.
3. Prepare the application, request, evidence pack or official form using the shared vault and task/journey services.
4. Show the exact completed action and consequences for user review.
5. Bind explicit approval to the actor, task, destination, immutable payload hash, preview hash and state version.
6. Continue through a configured direct official integration or the existing authorised official-portal handoff.
7. When the official system requires authentication, the user authenticates directly with that system. OTPs, passwords, recovery codes and authentication secrets must never be requested in WhatsApp, passed to the model, stored in WorkLife, copied into logs, or entered by an mrAI operator.
8. Persist only the minimum safe continuation metadata. The user returns to WhatsApp and resumes the exact saved task. Revalidate task ownership, expiry, approval scope, payload version and provider state before continuing.
9. Record an authoritative receipt or status before reporting verified completion. A user-reported reference is not proof. An ambiguous outcome is quarantined for reconciliation and never blindly resubmitted.

The shared Government Services handoff selects the applicant-controlled managed Browser Run session when the official portal, browser, encrypted session store and encrypted response delivery are all configured. The user opens the private live-view link on their own phone, receives the OTP on their own phone and enters it directly into the official portal page. OTPs and passwords must never be copied into WhatsApp, model prompts, application state or logs; the automation must pause at authentication and must not inspect or capture authentication fields. The same short-lived browser session can then continue only through permitted portal actions. If managed continuation is unavailable or not permitted, mrAI gives the user the verified official URL; in that fallback the user completes the portal process themselves and returns to WhatsApp for status/receipt tracking. A direct URL cannot transfer the user's logged-in browser session to mrAI. WorkLife must reuse this same shared policy and session store. Never bypass CAPTCHA, MFA, consent, rate limits or portal restrictions.

## Universal domain model

The catalogue deliberately separates:
- participation type (what kind of work relationship the person may have);
- lifecycle stage (where they are in their working life);
- segment (which domain-specific configuration applies);
- employer, occupation, contract and framework facts (resolved from evidence, not guessed);
- authority and system-of-record (resolved per requested operation);
- integration state (NOT_ASSESSED until the exact operation is verified).

Gig/platform and some contract arrangements cannot be classified from a label alone. The actual facts and applicable South African law determine the relationship. Never infer employee/contractor status, rights, eligibility or benefit membership from the segment label.

## Capability coverage

The shared capability groups cover recruitment; applications; offers and onboarding; employment records; pay and benefits; time, leave and conditions; career and training; workplace relations; mobility; independent work; exit; retirement; pension and beneficiary processes.

Each operation still needs a deterministic rule, authority/source owner, supported-intent allowlist, evidence requirements, consent purpose, approval contract, connector or official handoff, receipt/status contract and reconciliation path. The catalogue does not claim that these operations are already implemented or connected.

## Direct integration ownership

Prefer direct, authorised connections to the actual employer, government authority, recruitment system, payroll system, pension fund, labour institution or service provider. No commercial partnership is a product prerequisite. Credentials, permission, legal basis, technical access and portal terms remain mandatory. Build our own connector where an authorised interface exists. Otherwise use the official user-facing channel and honest preparation/handoff. Never claim that a service is live merely because a URL, connector class or destination name exists.

## User experience standard

The person should not need to understand Core, adapters, portals, approvals, integrations or workflow state. WhatsApp should feel like one capable assistant:
- ask only for information genuinely missing from the requested operation;
- reuse verified information already in the person's authorised profile or current task, without asking them to repeat it;
- prepare forms, documents, evidence and field mappings in the background;
- show one clear, plain-language review and ask for explicit approval of the exact submission;
- when the authority requires authentication, open the official page in the applicant-controlled session and tell the person simply to sign in and enter any OTP directly there;
- never ask the person to send credentials or OTPs in WhatsApp;
- after the person returns and taps Continue, resume the same saved task without restarting or repeating questions;
- continue background work only where the official portal permits it and the exact action has been approved;
- ask the person only for an action that legally requires their own declaration, signature, biometric, payment confirmation or other personal attestation;
- report completion only after an authoritative receipt or status is verified.

Internal failures, provider names, technical state and jargon stay out of customer messages. The assistant must remain honest: a step awaiting the applicant, authority, or an unavailable integration is stated plainly and never disguised as completion.

## Sensitive-data storage gate

WorkLife requests can contain grievance narratives, disciplinary allegations, salary details, identity information and pension/beneficiary information. The current Core D1 task and journey stores serialise task records and journey data as JSON; this WorkLife foundation therefore remains preparation-only and must not be treated as production-ready for sensitive case records. Before enabling sensitive WorkLife journeys or external execution, extend the shared Core persistence boundary with application-level encryption for sensitive task/journey payloads, or persist those payloads through the existing encrypted vault with actor/purpose controls and keep only opaque references in task/journey state. Do not create a parallel WorkLife vault. Tests must prove ciphertext-at-rest, actor isolation, key rotation/recovery behaviour, redaction from logs and safe expiry/deletion.

## User control and safety

- The individual controls their WorkLife profile and authorises each purpose-specific access.
- Employer access is never silently granted by virtue of employment.
- The user reviews and approves each legally or financially significant submission.
- Approval applies only to the exact immutable action reviewed.
- The user enters OTPs and passwords directly into the official system.
- The authority/employer/fund remains the authoritative decision-maker and system of record.
- No legal advice, fabricated rights/eligibility, invented vacancies, fabricated records, impersonation or bypassing access controls.
- Keep sensitive data out of AI prompts and logs unless specifically necessary and protected.

## Current implementation boundary

This branch now adds the universal WorkLife domain catalogue, canonical intent set, one shared WorkLife capability, a Core task/journey adapter for employee and independent-work requests, and focused adapter/routing tests. Job-seeker discovery, candidate onboarding, CV and application-pack flows remain on their existing employment Core capabilities; WorkLife does not duplicate them. The adapter can collect the minimum operation-specific details and persist a prepared request in Core, but its prepared record is explicitly NOT_SUBMITTED and integrationState NOT_ASSESSED. It does not yet complete portal form-filling, document upload, submission, authority connectors, return-to-WhatsApp continuation or all WorkLife capabilities. The existing Government Portal Live View session store and Worker/Core bridge are reused as the shared transport foundation, but current source confirms that the Live View handoff still requires the applicant to complete portal actions themselves. The desired background-completion experience is therefore an engineering target, not a delivered capability. Each official portal needs a reviewed, action-specific automation policy, field/document mapping, stop points for credentials/MFA and personal declarations, user approval binding, receipt verification and recovery before background execution can be enabled. Tests have been authored but not run; no merge or deployment has occurred.

No production migration, merge, deployment, credential change or live external submission is authorised by this work.
