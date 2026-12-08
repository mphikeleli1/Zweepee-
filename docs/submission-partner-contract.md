# Authorised submission partner contract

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
