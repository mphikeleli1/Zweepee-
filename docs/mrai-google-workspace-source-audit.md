# mrAI Google Workspace integration source audit

**Audit date:** 18 December 2026  
**Repository branch reviewed:** `core2-final-selection-contract-ci`  
**Reviewed head:** `6c5a78e1fb6e1d111d73af3060dd9e6cd60aebf9`  
**Scope:** Google OAuth, Drive, Docs, Gmail, Calendar, universal execution controls, Worker integration and regression coverage.  
**This is a source audit, not a production security certification.**

## Executive finding

Google Workspace is more than a catalogue entry: the repository contains OAuth account linking, encrypted token storage, Drive and Gmail reads, Calendar reads/creation, Gmail send/reply/archive/trash, Docs creation and several Drive mutations. The adapter has deterministic prepare/execute/verify stages and an encrypted D1 execution store.

However, the integration is not yet a safe foundation for delegated organisational/project work. Its OAuth request is over-broad for the implemented workflows; the token's granted scopes are not enforced at each operation; the execution approval is tied to one WhatsApp user and preview version rather than the full organisation/resource authority model; and Google Docs verification does not prove that requested document content was written.

No code, credentials, Google account, OAuth grant, production configuration, or live Google data was changed by this audit.

## Source map

- `src/integrations/googleWorkspace.js`: OAuth authorization/callback, token encryption/refresh/revocation, Drive/Gmail/Calendar operations, typed preparation, provider execution and verification.
- `src/integrations/gmail.js`: Gmail MIME message construction, draft creation and approved-draft send helper.
- `src/execution/runtime.js`: registers the Google Workspace connector when the required bindings are configured.
- `src/execution/index.js`: universal execution state machine and adapter contract.
- `src/execution/d1Store.js`: durable execution records.
- `migrations/0013_universal_execution_google.sql`: OAuth state/account storage.
- `src/worker.js`: Google OAuth callback and WhatsApp session integration.
- `src/intentLayer.js`, `src/core/interpretation/*`: structured Google intent contracts.
- `tests/google-workspace.test.js`, `tests/gmail.test.js`, `tests/google-oauth-state.test.js`, `tests/execution.test.js`: provider, intent, OAuth and execution regression coverage.

## What is implemented

### OAuth and token lifecycle

- OAuth state is a random opaque value; only its SHA-256 hash is stored with the WhatsApp user ID and a ten-minute expiry.
- Callback consumes the state with a single-use D1 `DELETE ... RETURNING`.
- Tokens are encrypted in D1 with AES-GCM and a Worker secret. Refresh tokens are retained when a later authorization response omits one.
- Account records are keyed by WhatsApp `user_id` and Google email.
- Token revocation calls Google's revocation endpoint before deleting the local account row.
- The callback records bounded stage/error diagnostics and does not intentionally log tokens or authorization codes.

### Read operations

- Drive: list/search files, list folders, retrieve file metadata and bounded text previews; Google Docs export as text and Sheets export as CSV.
- Gmail: list/search messages and retrieve message content/attachment metadata.
- Calendar: list upcoming events.
- Read paths use GET requests and are not sent through the write approval queue.

### Prepared write operations

The adapter has explicit preparation and execution paths for:

- Gmail send and reply.
- Gmail archive and move-to-Trash.
- Calendar event creation.
- Google Docs creation.
- Drive file creation and content replacement.
- Drive folder creation, rename, move, share and move-to-Trash.

Preparation creates a human-readable preview and typed operation. The generic execution service persists PREPARED state, requires explicit approval for the exact preview version, claims execution atomically, and records provider submission/verification outcomes. Uncertain outcomes are not blindly replayed. Calendar creation is the only Google operation with a provider lookup/recovery implementation, using a client-generated event ID.

## Findings and required work

### P0 — Reduce and enforce OAuth scopes

The single authorization URL requests all of these at once:

- `gmail.send`
- `gmail.modify`
- `calendar`
- `drive`
- `documents`
- `spreadsheets`
- `presentations`
- `contacts`
- `tasks`
- plus OpenID/profile/email.

This does not match the comment describing incremental authorization. Several requested permissions have no corresponding implemented adapter operations (including contacts and tasks), and the Drive/Docs/Calendar scopes are broader than necessary for many workflows. Google classifies full Drive access as restricted and recommends the narrowest applicable scope; public apps using restricted scopes face additional verification and, where restricted data is stored/transmitted, a security assessment.

More importantly, the callback stores `tokens.scope` but does not validate the actual granted scope set. If the response omits `scope`, it stores the entire requested scope list as a fallback. `getAccessToken` returns a token without checking whether the requested operation is permitted by the scopes actually granted. This makes the stored scope metadata unsuitable as an authorization control.

**Required:** separate consent into capability-specific grants; request no scope for a capability until the user invokes it; validate the returned granted scopes; store them as authoritative; enforce required scopes before every provider call; fail closed if the required scope is absent. Do not infer that requested scopes were granted. Prefer per-file Drive access where the workflow can use user-selected/app-created files; use broader Drive access only where the product genuinely requires it and after the applicable Google verification path is completed.

### P0 — Google Docs creation can report success without verifying the requested content

For `docs.create`, execution first creates a document, then makes a separate `batchUpdate` request to insert the requested text. Verification later checks only that the document exists and has a document ID. It does not read back and compare the requested content.

If the create call succeeds but text insertion fails or produces incomplete content, the system can verify the document's existence without proving the requested document was completed. The two-step provider operation can also leave an orphaned empty document when the second call fails. The generic execution record then becomes UNKNOWN on an execution error, but this operation has no provider idempotency lookup/recovery implementation.

**Required:** make the operation recoverable by persisting the created document ID as soon as it is known; verify title and inserted content (or a deterministic content fingerprint) by reading the document structure; reconcile partial creation/update; never report completion based only on document existence. Add tests for create-success/insert-failure, timeout after create acceptance, timeout after insert acceptance, partial content, and recovery without duplicate documents.

### P1 — Approval is not yet organisation/resource authority

`ExecutionService.prepare` stores `userId`, provider, domain, action, account ID, preview version and the typed operation. `approveAndExecute` checks that the same `userId` owns the execution and that the approved preview version matches. This is a useful single-user, action-specific execution fence, but it does not establish:

- which organisation, legal entity, business unit, team or project owns the document/event/email;
- whether the actor has authority over that exact resource;
- whether the actor is acting personally or on behalf of another principal;
- whether the grant is still active at execution time;
- whether a second approval or monetary/data-sharing limit applies;
- whether a delegated manager can act without gaining unrelated private mailbox or Drive access.

The Google OAuth account is selected by email and the execution record, but this is not a substitute for mrAI's organisation membership and resource-level authority model.

**Required:** before organisational use, bind every execution to actor, principal, connected Google account, organisation, resource, project/work item, operation, exact preview hash/version and applicable policy version. Revalidate authority immediately before execution. Keep Google account ownership separate from the right to act on an organisation's resources. A project manager's project authority must not silently grant access to a user's private Gmail or unrelated Drive files.

### P1 — Drive sharing needs policy and recipient safeguards

The `drive.share` operation accepts a recipient email and a role (reader/commenter/writer), then creates a permission with notification email enabled. The preview shows the recipient and role, but the adapter does not itself apply an organisation policy, approved-domain restriction, external-sharing rule, sensitivity check, or second-person approval requirement.

**Required:** classify the file/resource, display the exact recipient and permission in the approval, enforce organisation sharing policy and current resource authority, and support stronger approval for sensitive or external sharing. Verify the resulting permission against the exact recipient and role.

### P1 — Recovery coverage differs by action

Only Calendar creation advertises idempotency lookup. Gmail sends, replies, archive/trash, Docs creation and Drive writes are deliberately not automatically retried, which is safer than blind replay. But several operations can still end in UNKNOWN after a provider timeout or partial result, with no automatic provider reconciliation path.

**Required:** define a per-action outcome contract: provider lookup key, safe retry proof, reconciliation route, compensation where possible, and human resolution where not. Never enable automatic retry merely because a request timed out. Add tests for provider acceptance followed by lost response and for partial success across multi-call actions.

### P1 — Read-path privacy and content handling

Gmail message reading returns message body text and attachment metadata; Drive reading returns bounded previews. The byte caps are helpful, but the audit did not find a universal resource classification/retention policy or project-level visibility filter in this adapter. The generic execution model is user-scoped, not yet organisation/project-scoped.

**Required:** pass a validated resource-access decision into each read, apply purpose limitation and minimum necessary retrieval, keep private mailbox data private by default, define retention/deletion for cached or copied content, and avoid placing full message/document bodies in broad audit logs or project status summaries.

### P2 — Capability catalogue must reflect real provider operations

The OAuth request includes Sheets, Slides, Contacts and Tasks, while the inspected adapter provides only partial Drive/Docs/Sheets reading and does not implement complete Sheets/Slides/Contacts/Tasks workflows. Drive/Docs, Gmail and Calendar also have materially different write/recovery capabilities.

**Required:** advertise each operation independently (connected, scope-granted, adapter-present, prepared, approved, submitted, provider-verified, recoverable). Do not mark a whole Google Workspace suite as live because one API works.

## Recommended implementation order

1. Build an explicit scope-to-operation matrix and split OAuth grants by capability; validate actual grants and enforce them per request.
2. Fix Docs create/insert verification and partial-operation recovery.
3. Bind Google executions to mrAI's organisation/resource authority and exact immutable preview, then revalidate before execution.
4. Add sharing policy controls and per-operation reconciliation tests.
5. Update feature catalogue/runtime truth so every Google operation reports its real readiness independently.
6. Only then consider enabling Google Workspace actions for delegated teams and project workflows.

## Regression tests to add

- OAuth grants only the scope set required for the selected capability.
- Missing, reduced, malformed or revoked scope fails closed.
- A token whose stored scope omits the operation's required scope cannot be used for that operation.
- Existing grants remain intact when a user adds one new capability.
- Docs creation verifies the inserted text and reconciles partial provider success.
- Drive sharing is denied for unauthorised external recipients or sensitive resources.
- Revoked organisation authority blocks an already-prepared but not-yet-executed operation.
- A manager's project grant cannot read the owner's unrelated Gmail or Drive resources.
- Each provider timeout yields either verified reconciliation, proven safe retry, or a durable UNKNOWN state; never a false success or blind duplicate.

## External Google policy references

- Drive scope selection and restricted-scope guidance: https://developers.google.com/workspace/drive/api/guides/api-specific-auth
- Docs API scope selection: https://developers.google.com/workspace/docs/api/auth
- Google Workspace user-data and developer policy: https://developers.google.com/workspace/workspace-api-user-data-developer-policy
- OAuth scope catalogue: https://developers.google.com/identity/protocols/oauth2/scopes

## Validation and release boundary

This document records source inspection and design findings only. It does not change OAuth scopes, revoke grants, alter connected accounts, migrate user data, change production routing, or deploy the Worker. The reviewed PR remains draft/open/unmerged. Any code remediation must be separately tested on the branch; no merge or deployment is authorised by this audit.


## Implementation follow-up — 18 December 2026

The first remediation pass is now committed in the same draft PR:

- The default OAuth request now asks only for identity, Gmail `gmail.modify`, Calendar `calendar.events`, and Drive `drive.file`. Unimplemented Contacts, Tasks, Sheets and Slides scopes were removed. The broad Drive `drive` scope and separate redundant Gmail `gmail.send` scope were removed.
- The OAuth state now stores the exact requested scope set in migration `0069_google_oauth_requested_scopes.sql`.
- The callback stores the scope set returned by Google. If Google omits the optional scope field, it uses only the exact scope set recorded for that authorization request; it no longer substitutes the product's full scope catalogue.
- Tokens are marked with a verified scope set. Legacy token records without trustworthy scope metadata fail closed and need a fresh Google authorization before mrAI can use them.
- Every Gmail, Calendar, Drive and Docs read/write/verification call now checks the relevant stored grant before calling the provider.
- Docs creation verification now reads the document body and checks the requested text hash as well as the document title and ID. If the content-insertion response fails or is lost, the adapter retains the created document ID and attempts provider read-back; a document that merely exists cannot be marked successful.
- Tests cover reduced OAuth scopes, rejected ungranted scopes, the OAuth no-scope-field fallback, successful Docs content verification and a partial Docs write that must remain unverified.

### Scope limitations and remaining work

- Gmail `gmail.modify` remains a restricted scope because the current feature set reads, sends, archives and trashes messages. Google lists `gmail.modify` as restricted; if mrAI stores or transmits restricted-scope data, the applicable Google security assessment requirements remain relevant.
- Calendar `calendar.events` is narrower than full-calendar access but still grants event read/write access across the user's calendars. A future read-only Calendar connection can use `calendar.events.readonly` separately.
- Drive `drive.file` limits access to files the user opens/shares with the app or that the app creates. It does not provide unrestricted whole-Drive search. The WhatsApp flow does not yet provide a Google Picker-based file selection experience, so mrAI must not imply it can search every existing Drive file under this scope.
- The current WhatsApp connect entry point requests the three implemented service scopes together. The `createAuthorizationUrl` method accepts an explicit scope subset, but the user-facing flow does not yet choose and request one service at a time. Per-capability consent is still required before treating the scope work as complete.
- A lost response during the initial `documents.create` request can still leave an unlocated document because Google assigns its ID in the response. The current remediation handles the subsequent batchUpdate uncertainty only. Stable preallocated Drive file IDs or a durable two-stage create protocol should be evaluated before enabling automatic Docs recovery.
- This work does not solve organisation/project resource authority, delegated access to private mailboxes, external Drive-sharing policy, or per-operation reconciliation for Gmail/Drive writes.

### Validation

For commit `f28b0779fcef3aef05db986634f760820118a70e`:

- Tests workflow #6381: **1,482 passed, 0 failed**.
- Full SQL migration history: **all 70 migrations applied; foreign-key check clean**.
- Cloudflare Worker dry-run build #1127: **success**.

These are branch CI results only. No live Google OAuth grant, production data, production Worker, or deployment was changed. The PR remains draft/open/unmerged.


## User-choice follow-up — 18 December 2026

The WhatsApp connection flow now supports explicit choice rather than forcing one fixed bundle:

- A user can connect Gmail, Drive/Docs, Calendar, any combination they request, or all currently supported Google Workspace services.
- The default remains no optional service access until the user chooses. An unspecified request asks which services they want.
- The OAuth builder accepts a list of capabilities and requests the union of only those scopes. The explicit all-services option is opt-in and still uses the narrow `drive.file` scope rather than unrestricted Drive access.
- Existing `include_granted_scopes=true` behaviour remains, so a later capability connection can build on previously granted Google access; each provider operation still checks its required stored scope.
- The WhatsApp prompt explains that users can add services later.

Regression coverage now checks multi-service selection, the all-services scope bundle, and that choosing Gmail plus Drive/Docs does not silently add Calendar or unrestricted Drive access.

This follow-up is committed on the draft PR. CI must finish against the latest branch head before the change is considered validated. No merge, production deployment, live OAuth grant or connected-account change was performed.
