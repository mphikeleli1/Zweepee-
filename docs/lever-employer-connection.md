# Lever employer connection

mrAI uses employer-specific Lever API credentials for direct application submission. Credentials are never shared between employers.

## Employer-side setup

A Lever Super Admin creates a dedicated API credential in **Settings → Integrations and API → API Credentials**. Grant only the endpoints required by the integration:

- Postings: read/list, so mrAI can validate the credential and retrieve the employer's posting application form
- Postings: apply/write, so mrAI can submit an applicant to a posting
- Uploads: write, so mrAI can upload a CV before attaching it to an application

Lever API keys are sensitive and carry the permissions selected at creation. The employer should create a dedicated key for mrAI, not reuse a general-purpose integration key. Never send the key over WhatsApp, email, or this chat.

## Runtime configuration

Configure these Cloudflare Worker secrets:

- `EMPLOYER_INTEGRATION_ADMIN_TOKEN`: long random bearer token protecting the provisioning endpoint
- `LEVER_CREDENTIAL_ENCRYPTION_KEY`: independent random secret of at least 32 characters used for AES-GCM encryption

The existing `USERS_KV` binding is used to store ciphertext under an employer-specific key. Plaintext API keys are not stored in D1 or KV.

## Provisioning

Only an active employer record with `integration_verified_at` set can be connected. A public Lever vacancy or source-level `verified_at` does not prove that a company representative controls the employer's Lever account.

Send the employer ID and API key to the protected endpoint over HTTPS from the trusted provisioning system:

```http
POST /api/v25/employer/lever/credential
Authorization: Bearer <EMPLOYER_INTEGRATION_ADMIN_TOKEN>
Content-Type: application/json

{
  "employerId": "lever_exampleco",
  "apiKey": "<employer-issued-key>"
}
```

mrAI checks the key against Lever's authenticated `GET /v1/postings?limit=1` endpoint before encrypting and storing it. A 401 means the key is invalid; a 403 means it lacks postings-read permission. Submission still fails closed if the employer-specific credential is missing or cannot be decrypted.

## Important limitation

This is a protected operator provisioning path, not yet a self-service employer OAuth consent flow. Lever's API documentation describes API-key authentication and recommends the Lever partner ecosystem for third-party integrations. Any OAuth/partner route must be confirmed and approved with Lever before being treated as available to mrAI.

## Employer verification gate

An authorised mrAI operator reviews the employer before connecting an ATS credential:

```http
POST /api/v25/employer/integrations/verification
Authorization: Bearer <EMPLOYER_INTEGRATION_ADMIN_TOKEN>
Content-Type: application/json

{
  "employerId": "lever_exampleco",
  "action": "verify",
  "verificationMethod": "domain_control",
  "evidenceReference": "internal evidence/ticket reference"
}
```

Accepted review methods are `company_registry`, `domain_control`, and `direct_confirmation`. The evidence reference must point to the actual verification record reviewed by the operator. mrAI records reviewer, method, evidence reference, timestamp, and action in `employment_employer_verification_audit`. Verification is a manual approval gate; an evidence URL alone is not automatically treated as proof.

To revoke an employer's integration authorisation, send the same endpoint `action: "revoke"`. This clears the integration verification and deletes that employer's stored Lever credential. The separate public-source `verified_at` field is not changed.

## Reviewing the employer queue

List active employers whose Lever integration has not yet been authorised:

```http
GET /api/v25/employer/integrations/pending?limit=50
Authorization: Bearer <EMPLOYER_INTEGRATION_ADMIN_TOKEN>
```

The response contains employer identity and source metadata only; it never returns API credentials. Review the evidence with the employer independently, then use the verification endpoint above. An employer must pass this gate before a Lever API key can be provisioned.

## Employer self-registration intake

An employer can submit company and contact details through the registration API:

```http
POST /api/v25/employer/register
Content-Type: application/json

{
  "companyName": "Example Company (Pty) Ltd",
  "registrationNumber": "optional CIPC number",
  "contactName": "Authorised contact",
  "contactEmail": "contact@example.co.za",
  "contactPhone": "+27820000000",
  "websiteUrl": "https://example.co.za",
  "companyDescription": "Brief company description"
}
```

The endpoint validates the fields, requires HTTPS for a supplied website, applies a one-hour per-IP/email rate limit, and creates a `PENDING_REVIEW` request. It does not create a verified employer, publish vacancies, or grant access to candidate data.

Operators review submissions at:

```http
GET /api/v25/employer/registrations/pending?limit=50
Authorization: Bearer <EMPLOYER_INTEGRATION_ADMIN_TOKEN>
```

Registration is intake only. The reviewer must independently verify the company against appropriate records and verify that the named person is authorised to represent it before creating/activating an employer record or granting any integration permissions. The current endpoint deliberately does not auto-approve or auto-create employer accounts.

## WhatsApp employer onboarding

A company representative can start the guided intake by sending **REGISTER AS AN EMPLOYER** to mrAI. The conversation collects the registered company name, optional CIPC number, representative's name, business email and phone, HTTPS website, and a short description. The user can reply `SKIP` to optional questions or `CANCEL` to stop.

On completion, mrAI returns a registration reference and confirms that the request is pending review. The conversation does not claim that the company or representative has been verified. No applicant information or Lever credentials are exposed during registration.

## Approving or rejecting an employer registration

After reviewing a pending registration, an authorised operator can approve it only by recording separate evidence for the company and the representative:

```http
POST /api/v25/employer/registrations/review
Authorization: Bearer <EMPLOYER_INTEGRATION_ADMIN_TOKEN>
Content-Type: application/json

{
  "requestId": "employer_reg_<registration-uuid>",
  "action": "approve",
  "companyVerificationMethod": "company_registry",
  "companyEvidenceReference": "CIPC record or internal verification reference",
  "representativeVerificationMethod": "direct_confirmation",
  "representativeEvidenceReference": "signed mandate or independently confirmed authority"
}
```

Accepted company methods: `company_registry`, `domain_control`, `direct_confirmation`. Accepted representative methods: `domain_control`, `direct_confirmation`. Both evidence references are mandatory. The operation creates an employer record with separate company and representative verification fields and an audit entry. It deliberately leaves `integration_verified_at` unset and does not connect Lever.

To reject a request, send `action: "reject"` with the same request reference. A rejection is also audited.

## Linking a public Lever job board to a verified employer

Public Lever feeds are imported independently of ATS application permissions. To assign a board's vacancies to a registered mrAI employer, an authorised reviewer must establish source-account ownership:

```http
POST /api/v25/employer/vacancy-source/link
Authorization: Bearer <EMPLOYER_INTEGRATION_ADMIN_TOKEN>
Content-Type: application/json

{
  "action": "link",
  "provider": "LEVER",
  "sourceAccountId": "lever-board-slug",
  "employerId": "registered_employer_id",
  "verificationMethod": "lever_admin_confirmation",
  "evidenceReference": "Internal reference to independently checked board ownership"
}
```

The target employer must be active and have both company and representative verification timestamps. Supported evidence methods are `lever_admin_confirmation`, `domain_control`, and `direct_confirmation`. A successful link is audited. Subsequent feed syncs attach the board's vacancies to that canonical employer record and use its registered company name, rather than creating a duplicate Lever-only employer. The link can be revoked with `action: "revoke"` plus the same provider and source account ID; revocation is audited.

This link establishes ownership of the public vacancy source only. It does not authorise ATS access, applicant-data access, or application submission; those remain separately gated by the employer's ATS integration verification and credentials.

**Additional trust gate:** ATS integration verification and credential provisioning are blocked unless both `company_verified_at` and `representative_verified_at` are already set. A company cannot bypass identity review by presenting a valid Lever API key. Revocation remains available so an operator can immediately disable an existing integration.
