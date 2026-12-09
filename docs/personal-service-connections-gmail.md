# Personal service connections and approved execution

## Product rule

mrAI is a permission-based execution agent. It must not stop at drafting or advising when the user has authorised a supported action. It prepares the action, presents the exact payload, obtains explicit approval, executes through the user's connected account, verifies the provider response, and records evidence.

The first connector is Gmail. The same connection contract is reusable for calendars, cloud documents, job portals and commerce providers.

## Gmail capability

Supported first-release actions:
- Connect a user's own Google account through Google OAuth 2.0 Authorization Code flow with PKCE and state/nonce protection.
- Read only the minimum account identity needed to confirm the connected mailbox.
- Create and save a Gmail draft.
- Send an approved message through Gmail API.
- Retrieve the resulting Gmail message/thread identifiers and report the actual provider result.
- List recent sent messages and retrieve a thread only when the user asks or the workflow needs it.
- Disconnect/revoke the connection and stop future access.

OAuth scopes should be minimal. Start with `openid email` and `https://www.googleapis.com/auth/gmail.compose`; add read-only scopes only when a separately justified feature requires them. Do not request full mailbox access for basic send/draft functionality.

## Mandatory approval and safety gates

1. Understand the user's intent and resolve recipient, subject, body, attachments and CC/BCC.
2. Prepare the complete message as a draft; do not send during preparation.
3. Show the exact To, CC, BCC, subject and body to the user in WhatsApp.
4. Require an unambiguous, transaction-bound approval (for example, an approve button or explicit "Send this email"). Approval expires and cannot be reused for another message.
5. Revalidate recipient and payload against the approved immutable draft immediately before sending.
6. Execute once using an idempotency key. On timeout, query provider state before retrying to avoid duplicate sends.
7. Persist provider message ID, thread ID, account identity, approval event, timestamps, status and safe error details.
8. Tell the user only what Gmail confirms. A timeout or ambiguous provider response is not a success.
9. Never send money, sign contracts, accept terms, submit applications, delete data or make other consequential changes merely because Gmail is connected. Each action class needs its own approval policy.
10. Never store Google passwords. Encrypt refresh/access tokens at rest; restrict access by user identity; rotate/revoke tokens; redact tokens and message contents from logs.

## Cloudflare implementation

- OAuth start/callback routes must use HTTPS, one-time state, PKCE, strict redirect URI allow-listing and CSRF protection.
- Store encrypted credentials in D1 (or a dedicated encrypted secret store) keyed to the authenticated mrAI user and Google account subject. Do not use a shared global Gmail account.
- Keep OAuth client secret and token-encryption key in Cloudflare secrets, never in source code or KV plaintext.
- Use a durable pending-action record with immutable payload hash, expiry, approval state and idempotency key.
- Add per-user rate limits, disconnect/revocation, audit events and retention controls.
- Bind the connection to the WhatsApp user's verified identity; never let one WhatsApp number select another user's mailbox.
- Support provider errors, expired/revoked tokens, quota limits, attachment limits and transient retries without duplicate sends.

## Configuration and launch gates

Required Google Cloud setup:
- OAuth consent screen configured with mrAI product identity and privacy policy.
- OAuth web client with exact production callback URL.
- Gmail API enabled.
- Client ID and client secret stored as Cloudflare secrets.
- Token encryption secret configured.
- Google OAuth verification / restricted-scope requirements checked before public rollout.

Required environment configuration (names are proposed and must be wired consistently):
- `GOOGLE_OAUTH_CLIENT_ID`
- `GOOGLE_OAUTH_CLIENT_SECRET`
- `GOOGLE_OAUTH_REDIRECT_URI`
- `GOOGLE_TOKEN_ENCRYPTION_KEY`

Do not claim Gmail is connected or sending is live until the OAuth client, D1 schema, callback, token encryption, approval flow and live send test have all passed.

## Acceptance tests

- Connect and disconnect two different Google accounts without cross-account access.
- Reject forged, expired, replayed and mismatched OAuth state.
- Save draft without sending.
- Reject send without explicit approval.
- Reject modified payload after approval.
- Send one approved message and verify provider message/thread IDs.
- Simulate timeout after provider acceptance and prove retry does not send a duplicate.
- Handle revoked token, invalid recipient, quota and provider outage honestly.
- Verify audit records do not contain tokens or unnecessary message content.
- End-to-end WhatsApp test across separate sessions: prepare, show preview, pause, resume, approve, send, confirm; no repeated questions or duplicate actions.

## Current status

This document defines the implementation contract. It is not evidence of a live Gmail connection. The user must connect their own Google account through OAuth, and mrAI's production Google OAuth client and Cloudflare configuration must be provisioned before real sends can occur.
