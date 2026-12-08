# Employer recruitment access

Recruitment access is separate from employer registration and Lever ATS authorisation.

## Operator-issued access

Only an operator authenticated with `EMPLOYER_INTEGRATION_ADMIN_TOKEN` can issue or revoke employer recruitment tokens.

Issue a token:

```http
POST /api/v25/employer/recruitment/access
Authorization: Bearer <operator-token>
Content-Type: application/json

{
  "employerId": "registered-employer-id",
  "label": "HR team",
  "ttlDays": 30
}
```

The employer must be active and have both company and representative verification complete. The raw token is returned once. Only its SHA-256 hash is stored in D1. The employer must store the token securely; it cannot be retrieved again.

Revoke a token:

```http
POST /api/v25/employer/recruitment/access/revoke
Authorization: Bearer <operator-token>
Content-Type: application/json

{ "tokenId": "returned-token-id" }
```

## Employer recruitment operations

Use the issued token as a bearer credential.

List submitted applications:

```http
GET /api/v25/employer/recruitment/applicants?limit=50
Authorization: Bearer <employer-token>
```

The result is scoped by the authenticated employer ID, not by an employer ID supplied by the caller. It includes only approved, actually submitted applications for that employer's vacancies. Candidate name, phone and email are returned for those applications; the full candidate profile and CV storage references are not exposed by this endpoint.

Progress an application:

```http
POST /api/v25/employer/recruitment/application/status
Authorization: Bearer <employer-token>
Content-Type: application/json

{
  "applicationId": "application-id",
  "status": "INTERVIEW_INVITED",
  "detail": "Interview invitation sent"
}
```

Allowed progression:
- SUBMITTED → REVIEWING, INTERVIEW_INVITED, REJECTED
- REVIEWING → INTERVIEW_INVITED, REJECTED
- INTERVIEW_INVITED → INTERVIEW_COMPLETED, REJECTED
- INTERVIEW_COMPLETED → OFFERED, REJECTED
- OFFERED → HIRED, REJECTED

Every accepted progression writes an application event and an employer recruitment audit record. Cross-employer application IDs are not disclosed and return not found. Invalid transitions are rejected.

## Security boundary

These are bearer-token APIs, not a full employer portal or user-account system. Tokens should be distributed only to the verified representative through a secure channel, rotated when staff access changes, and revoked immediately when authority ends. The current access token is employer-wide; per-user HR roles and MFA are not implemented yet. No applicant access is granted merely by registering a company or linking a vacancy feed.
