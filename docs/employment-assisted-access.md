# mrAI Employment: Assisted Access, Candidate Ownership and Print Access

## Status
Architecture and implementation contract. This document does not claim the workflows below are live. No shared-phone or intermediary workflow may be enabled until the security and end-to-end acceptance tests in this document pass.

## Product rule
Employment profiles and CVs belong to the candidate, never to the WhatsApp number, handset, community worker, family member, library, internet café or employment centre used to access mrAI.

A candidate may have no personal phone, no email address, limited data, or no reliable internet. They must still be able to build, approve, retrieve and print a professional CV.

## Supported access modes
1. **Candidate's own WhatsApp** — the existing direct path.
2. **Borrowed/shared phone** — a temporary session; the phone number is a communication endpoint, not proof of candidate ownership.
3. **Assisted session** — a community worker, NGO, library, employment centre or trusted person helps capture information.
4. **Print/retrieval session** — a candidate retrieves an already approved document at a supported access point without needing the original phone.

## Identity and ownership model
- Introduce a durable, opaque `candidate_id` generated independently of WhatsApp sender/phone number.
- Keep phone numbers and email addresses as optional, separately verified contact methods. They are not candidate primary keys.
- A candidate may have zero, one or several contact methods, and may replace them without losing the profile.
- Existing phone-keyed records must be migrated/linked conservatively. Never merge two profiles solely because they share a phone number.
- A helper's phone number must never become the candidate's contact number unless the candidate explicitly asks to add it as a contact method and understands who can receive messages there.
- Record who supplied each material fact: candidate, helper, uploaded document, or verified external source. Do not represent helper-supplied claims as independently verified facts.

## Assisted access permissions
A helper may, with the candidate's informed permission:
- explain the process and read questions aloud;
- type answers exactly as dictated by the candidate;
- help upload or retrieve documents;
- help the candidate understand the draft and printing steps.

A helper may not:
- claim to be the candidate;
- silently change candidate answers or credentials;
- approve/reject the candidate's CV on the candidate's behalf;
- authorise an employer disclosure or submit an application;
- change recovery credentials or contact ownership;
- retrieve a profile later merely because they helped create it.

The candidate must personally provide explicit approval for the final CV and separately approve each employer disclosure/application. Where the candidate cannot independently interact with the system, an approved assisted process must capture their clear, recorded instruction; a helper's generic YES is never sufficient.

## Shared-device session safety
- Start assisted/shared access with an explicit access-mode choice and a candidate ownership explanation.
- Keep the active candidate context isolated from the WhatsApp sender identity.
- Require an explicit end-session action and clear candidate-specific temporary state from the shared interaction context.
- On session timeout or a new person's start, do not reveal the previous candidate's name, CV, profile, applications, contact details or progress.
- A shared phone is not an authentication factor for accessing an existing candidate profile.
- Do not display sensitive profile details in group chats or to a helper by default.
- Log access grants, revocations, approvals, retrievals and failed access attempts without logging CV contents or recovery secrets.

## Recovery and candidate-controlled access
- Design a recovery credential that can be held without a smartphone: a randomly generated, high-entropy recovery code/card, issued only after candidate identity/ownership is established.
- Store only a strong salted hash of the recovery secret; never store or print the secret in ordinary logs.
- A candidate can revoke and rotate a lost recovery credential through a stronger re-verification route.
- Do not use an SA ID number, date of birth, name, or a short PIN as the sole recovery secret.
- A helper cannot reset recovery credentials. Recovery must require candidate-controlled proof or an approved in-person verification procedure.
- Offer a non-digital assisted recovery route for candidates who lose the card and have no personal device. The verification standard and authorised partner roles must be defined before release.

## CV document and printing pathway
- Preserve the existing rule: an approved CV is immutable until the candidate explicitly approves a replacement.
- Generate a print-ready PDF for every approved CV; DOCX may remain an optional editable format.
- Support delivery to the current WhatsApp session, candidate-selected email, and a secure retrieval/print route. Email is optional.
- Print retrieval must use a random, single-use, short-lived token, stored hashed, rate-limited, audited, and bound to the candidate and exact approved document version.
- A retrieval token must not be a permanent public URL or reusable bearer link. Do not expose a candidate's CV through guessable IDs.
- At a print point, require both the retrieval token and a second candidate-controlled factor (for example, the physical recovery credential or an approved verified in-person check). A token alone must not reveal the CV.
- Expire and invalidate the retrieval grant after successful use, timeout, revocation, or document replacement. Do not leave the PDF cached on a public workstation; provide clear print-and-delete instructions.
- The candidate must be told that a print operator may physically see the document while printing.

## Consent and privacy
- Explain in plain language what the helper can see and do before the candidate grants access.
- Consent is specific, time-limited, revocable and scoped. Capture the candidate's choice, helper identity/organisation where available, scope, timestamp and expiry.
- No blanket consent for future employer sharing. Each employer/application disclosure requires separate candidate approval.
- Collect only information needed for employment. Do not require an SA ID number merely to create a CV.
- Do not send sensitive notifications to a helper's phone unless the candidate explicitly chooses that channel.

## Required implementation components
1. Candidate identity/profile repository keyed by opaque candidate ID.
2. Contact-method linking and verification, separate from profile identity.
3. Assisted-access grant service with scoped permissions, expiry and revocation.
4. Shared-session isolation and explicit session termination.
5. Candidate recovery credential issue, verify, rotate and revoke flows.
6. Approved-CV document version store and secure print retrieval grants.
7. Audit events for consent, access, approval, retrieval and revocation.
8. Migration/compatibility layer for existing phone-keyed employment profiles.

## Mandatory acceptance tests before enabling the feature
- Two candidates using the same borrowed phone cannot see or overwrite each other's profiles.
- A helper can capture dictated answers but cannot approve a CV, change recovery credentials, or authorise employer disclosure.
- A candidate can stop an assisted session and resume later from a different phone without losing their profile.
- A candidate with no phone and no email can complete a CV, approve it through the supported assisted process, and retrieve a printed copy.
- A retrieval token expires, is single-use, is rate-limited, and cannot be used without the second factor.
- A helper cannot retrieve a profile after their grant expires or is revoked.
- A shared-session timeout and explicit end-session both prevent the next user from seeing prior candidate data.
- A new CV draft never replaces the previously approved CV until the candidate approves the replacement.
- No generic YES or helper-issued approval can authorise a different action.
- No CV or recovery secret appears in logs, analytics, error messages or public URLs.
- Existing direct WhatsApp onboarding and CV delivery continue to pass regression tests.

## Release gates
Do not enable production assisted access until identity migration, authorization enforcement, recovery, print retrieval, privacy review and all mandatory acceptance tests are complete. A design document or passing unit tests alone do not establish production readiness.
