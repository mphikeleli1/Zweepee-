# Authorised submission partner contract

## Integration policy: direct first, partner last

mrAI must use an authorised direct integration with the government department
whenever one is available. A third-party filing partner is a fallback only
when no viable direct integration route exists for that department and filing
type. The application must select a registered direct connector before the
generic partner connector.

Direct department connectors use the provider ID
`sa-government-direct-<destination>` (lowercase destination, underscores
replaced with hyphens) and the same Core execution, approval, idempotency,
verification, and recovery contract. A direct connector must not be registered
until its official API access and authorisation have been verified.

mrAI can submit through a contracted filing partner only after the partner is
approved, its credentials are installed as Cloudflare Worker secrets, and the
destination is explicitly allowlisted. Listing a destination does not itself
connect a government department.

## Worker configuration

Set these as Worker environment values/secrets (never commit credentials):

- `SUBMISSION_PARTNER_URL`: partner HTTPS API base URL, without query or fragment
- `SUBMISSION_PARTNER_TOKEN`: partner-issued bearer token
- `SUBMISSION_PARTNER_HMAC_SECRET`: high-entropy shared HMAC-SHA256 secret
- `SUBMISSION_PARTNER_DESTINATIONS`: comma-separated destination IDs explicitly covered by the contract, e.g. `SARS,CIPC`

The partner URL must use HTTPS. mrAI appends `/v1/submissions`. The adapter
fails closed if any setting is absent or the destination is not allowlisted.

## Submission request

mrAI sends a POST with JSON and these headers:

- `Authorization: Bearer <partner token>`
- `Idempotency-Key: <mrAI execution ID>`
- `X-MRAI-Sent-At: <ISO-8601 timestamp>`
- `X-MRAI-Signature: <lowercase hex HMAC-SHA256(secret, timestamp + "." + exact raw request body)>`

The JSON body contains `schemaVersion`, `executionId`, `destination`,
`action`, `payload`, and `sentAt`. The partner must deduplicate by
Idempotency-Key. It must validate the request HMAC and timestamp before acting.

The execution connector registers as `sa-government-submissions` for the
`applications` and `forms` domains only when all four settings are valid.
`SUBMISSION_PARTNER_DESTINATIONS` is the explicit allowlist. The prepared
operation is bound to the actor, destination, action and exact payload hash by
Core's execution approval gateway; preparation itself makes no network call.

The current South African service adapter maps destinations to explicit actions:

| Destination | Action |
| --- | --- |
| `HOME_AFFAIRS`, `SASSA`, `NSFAS` | `SUBMIT_APPLICATION` |
| `SARS` | `SUBMIT_TAX_FILING` |
| `CIPC` | `SUBMIT_CIPC_FILING` |
| `MUNICIPAL` | `SUBMIT_MUNICIPAL_REQUEST` |
| `CCMA` | `SUBMIT_CCMA_REFERRAL` |

A partner must explicitly contract and implement each destination/action pair.
An allowlisted destination without a legally authorised, tested filing route
must remain disabled; preparation and approval do not create portal access.

## Submission response

A successful HTTP response must contain a JSON body with:

```json
{
  "executionId": "the exact request executionId",
  "status": "SUBMITTED",
  "providerReference": "the filing authority's reference",
  "confirmedAt": "2026-12-08T12:00:00.000Z",
  "sourceUrl": "https://official-authority.example/receipt",
  "partnerId": "contracted-partner-id"
}
```

The response must include `X-MRAI-Response-Signature`, which is lowercase hex
HMAC-SHA256 of the exact raw response body using the shared secret. The
execution engine rejects unsigned responses, wrong execution IDs, missing
references, invalid timestamps, non-HTTPS evidence URLs, and statuses other
than `SUBMITTED`. A mere `ACCEPTED` or queued response is not proof of lodging.

The partner must only return `SUBMITTED` after the filing authority has
accepted the submission and issued the reference. If the partner only queues
or forwards a pack, it must return a non-success status and mrAI will not mark
the journey complete.

## Operational safeguards

- Obtain a signed commercial/legal mandate and confirm the partner is permitted
  to file each allowlisted destination and document type.
- Keep credentials in Cloudflare secrets; rotate them and restrict access.
- Use one idempotency key per approved execution; never retry with a new key
  after an uncertain timeout until the partner reconciles the original request.
- The partner must not request WhatsApp passwords, portal passwords, PINs or OTPs.
- Test against partner sandbox credentials before enabling production.
- Never add a destination to the allowlist based only on a marketing claim or
  a successful health check.


## Authoritative recovery lookup

The partner MUST implement:

`GET /v1/submissions/lookup?executionId=<url-encoded-execution-id>`

Headers:
- `Authorization: Bearer <partner token>`
- `X-MRAI-Sent-At: <ISO-8601 timestamp>`
- `X-MRAI-Signature: <lowercase hex HMAC-SHA256(secret, timestamp + "." + executionId)>`
- `Idempotency-Key: <the original mrAI execution ID>`

The response body must be signed with `X-MRAI-Response-Signature`, calculated
over the exact raw response body. It must contain the exact `executionId` and
one of these outcomes:

- Found: `{"executionId":"...","status":"FOUND","submission":{"executionId":"...","status":"SUBMITTED","providerReference":"...","confirmedAt":"...","sourceUrl":"https://..."}}`
- Definitive absence: `{"executionId":"...","status":"NOT_FOUND","definitive":true}`

Any other response, timeout, invalid signature, mismatched ID, or non-definitive
absence is UNKNOWN. mrAI will not retry an UNKNOWN filing. A definitive absence
allows the execution service to resubmit only with the original idempotency key.
The partner MUST preserve idempotency records for the full legal and operational
reconciliation period and return FOUND for any previously accepted execution.
