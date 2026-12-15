# Google Workspace connector

This connector implements one Google OAuth grant for Gmail, Calendar, Drive and Docs.
It is not active until the Google Cloud OAuth client, redirect URI, D1 migration and
Worker secrets are configured.

Required Worker secrets (all five are required):
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_OAUTH_REDIRECT_URI` (must exactly match the Google Cloud Console URI)
- `GOOGLE_TOKEN_ENCRYPTION_KEY` (random secret, at least 32 characters)
- `EXECUTION_DATA_ENCRYPTION_KEY` (a separate random secret, at least 32 characters; encrypts previews, operation payloads, submissions and evidence in D1)

The OAuth scope set is intentionally explicit: Gmail read/send/modify (including replies and mailbox organisation), Calendar events, Drive file access and Docs. Review these scopes and the Google verification/restricted-scope requirements before public launch. Users must consent themselves.

Apply `migrations/0013_universal_execution_google.sql` before enabling the connector. The deployment workflow applies pending D1 migrations before deploying. OAuth state is random, expires
after ten minutes and is atomically consumed. Refresh/access tokens are AES-GCM
encrypted at rest. User IDs must come from an authenticated mrAI WhatsApp identity;
never accept arbitrary user IDs from an unauthenticated public request.

Supported prepared actions:
- gmail.send — new outbound email
- gmail.reply — reply in the original Gmail thread, with RFC 822 reply headers
- gmail.archive — remove the INBOX label from a selected message
- gmail.trash — move a selected message to Gmail Trash
- calendar.create
- docs.create
- drive.create

Gmail search and message reading are read-only retrieval operations. New emails and
replies return an exact preview and operation; only ExecutionService approval can
invoke Gmail send. The WhatsApp reply flow uses the selected message's sender,
thread ID and Message-ID, then requires explicit YES approval of the exact reply.
Provider message lookup verifies the send result. WhatsApp exposes archive and move-to-Trash only for the currently selected email. Both actions show the exact sender and subject, require explicit YES, and verify the resulting Gmail labels. Labels and spam management are not exposed yet.

The WhatsApp connect route derives the user ID from the authenticated inbound WhatsApp sender. The public callback accepts only a short-lived, single-use state created by that route; it does not accept a user ID from the browser. Keep this invariant in place when extending OAuth. Never log OAuth codes, tokens or secrets.

Execution storage is deliberately disabled until EXECUTION_DATA_ENCRYPTION_KEY is
configured. This prevents email bodies, document content, and provider payloads
from being written to D1 in plaintext. Use a different random secret from the
Google OAuth token encryption key. Keep both in Cloudflare Worker secrets only.
