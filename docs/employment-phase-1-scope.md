# mrAI Employment — Phase 1 Product Boundary

Phase 1 is a candidate-first employment service. It builds and maintains a candidate database, prepares professional CVs, finds and matches credible vacancies, prepares application material, submits applications only when the candidate explicitly approves that specific vacancy, and tracks provider-confirmed application outcomes.

## Included in Phase 1
- Candidate onboarding and candidate-controlled profile maintenance.
- Role-appropriate, adaptive work-history and education interviews.
- Professional CV preparation, revision, approval, storage, delivery and deletion.
- First-time job-seeker pathways that recognise informal, volunteer, family-business and project experience without presenting it as formal employment.
- Vacancy discovery from credible, source-verifiable feeds; freshness and expiry checks.
- Candidate-to-vacancy matching using candidate-declared facts and stated constraints.
- Application preparation and submission through a supported provider only after a durable, action-specific approval for that exact vacancy and the required approved application CV.
- Where no authorised ATS integration exists, a safe hand-off to the employer's verified application page; track this as awaiting the candidate's external action, never as an mrAI submission.
- Candidate-reported application outcomes (interview invitation, rejection, offer or withdrawal), clearly distinguished from employer/provider-verified outcomes.
- Duplicate-safe submission, provider evidence, uncertainty handling and candidate-facing status tracking.
- Candidate privacy, access control, consent revocation and account erasure.

## Explicitly out of scope until a later phase
- Employer recruitment contracts, MSAs, non-circumvention terms or replacement guarantees.
- Placement fees, recruitment commissions, employer billing, escrow or any other employer monetisation.
- Selling, unlocking, browsing, exporting or otherwise exposing the candidate database to employers.
- Employer-side candidate search, applicant dashboards, candidate contact-detail unlocks or employer access tokens.
- Employer negotiation, placement management, dispute handling or guarantees about hiring outcomes.

## Non-negotiable execution rules
- A match is not an application. Finding a vacancy never submits anything.
- A general job-search mandate is not blanket permission to submit applications. Each application requires a fresh, durable approval tied to the exact candidate, vacancy, destination and application payload.
- Approval must be consumed once. Retries must first reconcile provider state; uncertain outcomes must not be blindly resubmitted.
- The candidate controls whether to apply and may revoke future application permission. Revocation must prevent queued, not-yet-submitted applications and cancel queued application notifications.
- Public-board vacancies without a closing date must stop being offered if their source has not refreshed successfully within the defined freshness window.
- Report SUBMITTED only after authoritative provider confirmation. Candidate-reported external submissions and outcomes must be labelled as candidate-reported, not independently verified.
- If an ATS connection is unavailable, do not convert an approved application into a false failure or a false submission. Give the candidate the application link and track the external action separately.
- No candidate data is disclosed to an employer except the minimum information required for an application the candidate approved.
- Never invent candidate qualifications, work history, vacancy requirements, employer verification, provider capability or application outcomes.
- Vacancy-source/ATS connectivity may be used only where the provider authorises the required operation. This technical permission does not create an employer recruitment contract or a commercial relationship.
- Phase 1 is free to candidates and does not charge employers.

This boundary is a product and runtime constraint, not merely marketing copy. Any legacy employer-commercial capability must remain unreachable from Phase 1 routes and candidate journeys.


## Vacancy-source configuration and reuse controls

The Worker supports these source paths:
- Adzuna South Africa API, only when credentials and the required commercial-use permission flag are configured.
- Public Lever boards explicitly listed in `LEVER_JOB_SITES`; the feed is read-only and applications remain subject to separate employer-authorised ATS credentials.
- Public Greenhouse boards explicitly listed in `GREENHOUSE_JOB_BOARDS`; the feed is read-only and applications remain on the employer's hosted application page.
- GovPosts RSS, disabled unless the required permission flag is explicitly enabled. Its published developer guidance describes the free RSS/widget offering as non-commercial and public-interest use; commercial reuse must be confirmed before enabling it.

Only configure a board/source after its published terms or written permission allow mrAI to retrieve and display its vacancy content. Public API availability is not, by itself, permission to redistribute listings. Do not scrape restricted job boards or bypass access controls. Every vacancy must retain its original source/application link, and stale public-board snapshots must not remain eligible for matching.
