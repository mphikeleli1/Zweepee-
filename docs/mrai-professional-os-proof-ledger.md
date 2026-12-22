# mrAI Professional Operating System — Proof Ledger

This ledger distinguishes source implementation from verified runtime behaviour. A capability is not production-complete until its end-to-end evidence is recorded.

## Current implementation slice: daily operating intelligence

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Daily chief-of-staff briefing | `src/core/profession/professionalGrowthIntelligence.js` → `professionalWorkOperations.js` → `professionalWorkTaskAdapter.js` → `runtime.js` | `tests/professional-growth-intelligence.test.js` | Test authored; not run. WhatsApp end-to-end not verified. |
| Evidence-backed client follow-up signals | Same growth-intelligence module; uses recorded client interaction follow-up text/date and exact interaction ID | Same test file | Test authored; not run. No message is sent. |
| Upcoming project/engagement milestone signals | Same growth-intelligence module; uses recorded unresolved milestone and due date | Same test file | Test authored; not run. No demand or revenue is predicted. |
| Natural-language routing | `src/core/interpretation/interpreter.js` routes daily priorities, follow-ups and opportunity questions to `SHOW_DASHBOARD` | Existing interpreter tests not extended in this slice | Not run; live WhatsApp routing not verified. |
| Dashboard exposure | `buildProfessionalOperatingDashboard()` returns `dailyBriefing` and `growthOpportunities` | Dashboard integration assertion in same test file | Test authored; not run. |
| Actor-scoped direct runtime APIs | `getProfessionalDailyBriefing()`, `getProfessionalGrowthOpportunities()` | No adapter/runtime actor-isolation test added in this slice | Source path added; not run. |

### Behaviour and safety boundaries

- Uses only the professional work record loaded for the authenticated actor.
- Prioritises explicitly recorded overdue actions, next-24-hour commitments, blockers, missing evidence, pending decisions, change confirmations, client follow-ups, engagement deadlines and draft work products.
- Opportunity signals are limited to explicitly recorded client follow-ups and dated unresolved milestones.
- Does not infer client demand, predict revenue, contact clients, schedule reminders, create proposals, or make commitments.
- Dates are evaluated as absolute timestamps or parsed date strings. The briefing uses a rolling 24-hour window rather than claiming a user's local calendar-day boundary.
- The output is an operational prompt for the professional, not a substitute for their judgement.

### Outstanding proof

1. Run the new unit and dashboard tests.
2. Add actor-isolation and invalid-target tests for the direct adapter/runtime APIs.
3. Add Core inbound tests proving ordinary-language requests reach `SHOW_DASHBOARD` through the shared AI interpretation gate.
4. Add WhatsApp end-to-end tests for daily briefing and follow-up/milestone signals.
5. Verify actual scheduled reminders separately; this implementation does not schedule or deliver reminders.
6. Verify deployment and live provider configuration before claiming production availability.

## Overall status

**IN PROGRESS — NOT PRODUCTION VERIFIED.** No tests, builds, migrations or deployments were run as part of this implementation slice.

## Implementation slice: consented reminders and voice transcript continuity

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Explicit reminder opt-in and revocation | `professionalReminderPolicy.js` → actor-scoped prepared work record update in `professionalWorkTaskAdapter.js` → `runtime.js` public APIs | `tests/professional-reminder-policy.test.js` | Tests authored; not run. API source wired; no natural-language action yet. |
| Reminder candidates for assigned actions and engagement milestones | `planProfessionalWorkReminders()`; dashboard exposes the candidate plan | Reminder policy tests | Candidate planning only. No scheduled outbox, cron delivery or WhatsApp send is claimed. |
| Voice transcript provenance through Core | Worker transcribes Green-API audio before the shared AI gate; marks `VOICE_TRANSCRIPT`; transport envelope validates and preserves modality; inbound coordinator supplies modality to professional context | `tests/core-v2-inbound-envelope.test.js`, `tests/whatsapp-core-bridge.test.js` | Tests authored; not run. Source path inspected; live WhatsApp/Core operation not verified. |
| Voice transcript interpretation safety | Interpreter prompt distinguishes voice transcripts and asks for confirmation when critical names, amounts, dates or work targets are uncertain | Existing interpreter test suite not extended in this slice | Not run. |

### Reminder boundaries

- Enabling reminders requires `consentConfirmed: true` from the caller and stores the consent timestamp, actor, channel, timezone and lead-time settings.
- Revocation disables future planning.
- The planner only uses explicitly recorded open actions and unresolved dated engagement milestones, excluding actions owned by another actor.
- These are reminder candidates, not scheduled deliveries. A trusted scheduler, durable outbox, recipient resolution, WhatsApp delivery and provider receipt reconciliation remain outstanding.
- The existing project reminder tables are project-scoped and were not falsely reused as a professional-work reminder delivery backend.

### Voice boundaries

- Existing Green-API voice transcription uses the configured Workers AI Whisper model and a bounded, allow-listed media download.
- The transcribed words are interpreted by the same shared AI front door as typed messages; the Core bridge now preserves that the source was a voice transcript.
- No raw audio bytes, provider credentials or media URLs are copied into the Core input-modality field.
- This slice does not add Meta Cloud API audio download support or claim that a voice recording is automatically attached to a client/project. The interpreter receives the transcript and professional context, and must resolve the work target safely.

### Outstanding proof and next wiring

1. Run the new reminder and voice transport tests when testing is authorised.
2. Add Core inbound tests proving voice transcript modality reaches professional interpretation context without creating a second interpretation.
3. Natural-language reminder controls are now wired through the existing shared AI gate: explicit ENABLE_REMINDERS, DISABLE_REMINDERS and SHOW_REMINDER_PLAN commands, actor-scoped target selection, explicit opt-in, versioned persistence and command receipts. Interpreter tests are authored but not run.
4. A durable professional reminder outbox and scheduled dispatcher remain outstanding. Existing project reminder tables cannot safely serve this purpose: their outbox has a foreign key to core_v2_projects, while professional work lives in actor-owned task records. A separate professional reminder schema/migration is required. No migration was created or applied because migrations remain separately gated. Delivery therefore remains NOT_SCHEDULED.
5. Add end-to-end tests for voice notes being attached to the correct client/project only after unambiguous targeting or clarification.
6. Add Meta Cloud API voice download only after secure media-token handling and host/redirect constraints are implemented.

**Status: IN PROGRESS — NOT PRODUCTION VERIFIED.** No tests, builds, migrations or deployments were run for this slice.

## Implementation slice: natural-language reminder controls

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Natural-language explicit opt-in | `schema.js` action `ENABLE_REMINDERS`; interpreter instruction; professional task adapter | `tests/core-v2-interpreter.test.js` | Test authored; not run. |
| Natural-language revocation | `DISABLE_REMINDERS`; actor-owned versioned preference update | `tests/core-v2-interpreter.test.js`, reminder policy test | Tests authored; not run. |
| Inspect reminder candidates | `SHOW_REMINDER_PLAN`; reads current actor-owned plan | `tests/core-v2-interpreter.test.js` | Test authored; not run. |
| Select the correct workstream | Uses validated `workTargetTaskId` or one unambiguous active workstream; asks if multiple or none | Existing validator target binding plus new interpreter tests | Adapter execution tests still outstanding. |

### Delivery schema decision

The existing project reminder outbox is not reused for professional work. Its outbox rows reference `core_v2_projects(project_id)` through a foreign key; professional work records are stored in actor-owned Core task records and are not guaranteed to have a corresponding project row. Reusing those tables would either fail writes or create misleading project identities. A dedicated professional reminder outbox migration is required before any scheduled delivery can be claimed or enabled.

**Current reminder status: preference and candidate planning are connected; delivery is explicitly NOT_SCHEDULED.**

## Implementation slice: professional voice-note capture

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Preserve transcript source modality | Worker transcription → validated Core inbound envelope → professional context `inputModality: VOICE_TRANSCRIPT` | `tests/core-v2-inbound-envelope.test.js`, `tests/whatsapp-core-bridge.test.js` | Tests authored; not run. |
| Recognise dictated professional notes | Interpreter action `CAPTURE_VOICE_NOTE`, only for voice-derived dictation and not ordinary voice questions | `tests/core-v2-interpreter.test.js` | Test authored; not run. |
| Attach to correct workstream | Existing actor-owned active workstream selection; explicit project/client/work references can disambiguate; no active or ambiguous workstream asks a question | Adapter command path | Adapter end-to-end test still outstanding. |
| Verify client/project references | `professionalVoiceNotePolicy.js` requires any supplied client or project reference to match an existing record in that actor's work record | `tests/professional-voice-note-policy.test.js` | Tests authored; not run. |
| Preserve note in professional memory | Actor-scoped `voiceNotes` register, versioned update, dashboard visibility and provenance metadata | Policy tests; adapter tests outstanding | Source wired; not production verified. |

Voice notes preserve the transcript only; raw audio is not stored by this register. The transcript is marked `NOT_HUMAN_VERIFIED`. A note is never attached to another actor's work record. If the target client or project cannot be matched, no note is saved and a clarification is requested.

**Status: voice-note capture is implemented in source; automated tests have not been run and live WhatsApp end-to-end behavior is not verified.**


## Implementation slice: connected external read-only professional tools

| Requirement | Implementation path | Status |
|---|---|---|
| Discover actor-connected tools before interpretation | `professionalToolRegistry.list()` → inbound coordinator → `connectedProfessionalTools` | Source connected; not tested. |
| Invoke external read-only tools from natural-language work commands | `RUN_PROFESSIONAL_TOOL` → registry → external gateway → provider | Source connected; not tested. |
| Enforce provider connection and server-side authorization | `professionalExternalToolGateway.invoke()` | Existing gate reused; no provider configuration assumed. |
| Block external write tools from ordinary AI action | Descriptor must be `readOnly=true` and `requiresApproval=false`; otherwise returns an explicit approval-workflow-required result before invocation | Source connected; not tested. |
| Keep an actor-owned execution trace | `toolRuns` stores provider/tool, provider receipt and authorization receipt, not provider credentials | Source connected; not tested. |

**Limitations:** no external provider is claimed connected merely because the gateway exists. External write actions still need a separate trusted approval workflow. No tests/builds/deployments were run.


## Implementation slice: daily briefing defect correction

- Corrected the rolling 24-hour boundary in `professionalGrowthIntelligence.js`. The prior source referenced an undefined `within24Hours` variable; the module now defines the rolling boundary directly from the supplied clock.
- Existing `professional-growth-intelligence.test.js` includes upcoming action and milestone assertions that exercise this path.
- Test execution remains intentionally deferred; the correction is source-inspected, not runtime-verified.

## Implementation slice: connected external professional tools

- Added actor-scoped connected-tool discovery to inbound professional context.
- Added exact provider/tool selection for natural-language professional tool actions.
- External tools are eligible for ordinary invocation only when their live descriptor says `readOnly=true` and `requiresApproval=false`.
- Invocation routes through the existing registry and external gateway, which rechecks provider connection and requires trusted server-side authorization.
- External write tools or tools requiring approval are rejected before provider invocation; a separate trusted approval workflow remains outstanding.
- Added `tests/professional-tool-registry.test.js` for actor scoping, read-only invocation, approval denial and missing authorization. Tests are authored but not run.
- No external provider is claimed connected. No tests, builds, migrations or deployments were run.


## Implementation slice: export real professional work-product files to encrypted Vault

- Added explicit EXPORT_WORK_PRODUCT_TO_VAULT action through the shared professional-work interpretation contract.
- The action requires an exact saved work-product ID and an explicit Markdown, plain-text, PDF or DOCX format; it never exports implicitly when a draft is created.
- The adapter exports the exact saved content with an explicit DRAFT / not approved / not signed / not issued notice, then routes bytes through the existing owner-scoped encrypted Vault upload method.
- Existing Vault PIN, consent and action-approval gates remain mandatory. If any gate or Vault dependency is unavailable, export fails closed.
- The file is indexed in the professional document register and linked to the source work-product ID.
- Supported output in source: .md, .txt, .pdf and .docx. PDF/DOCX use dependency-free renderers compatible with the existing Cloudflare Worker document-generation approach. Direct client delivery remains outstanding.
- Automated tests have not been run; a dedicated export integration test is still required. No migrations, builds or deployments were performed.


### Export delivery response proof

- WhatsApp Core response renderer now confirms the encrypted Vault reference only after the adapter reports successful storage and explicitly says the file remains an unapproved, unsigned draft.
- Added a renderer test for this success response. Test is authored but not run.
- Corrected upload rollback to use the resolved Vault owner ID, preventing a wrong-owner delete attempt when the Core actor ID differs from the Vault owner identity.


### Vault text-format support

- Extended encrypted Vault validation to accept UTF-8 Markdown (.md) and plain text (.txt) files in addition to its existing supported formats.
- Text files are checked for valid UTF-8, non-empty content and embedded NUL bytes before encryption; all existing owner-scoped encryption and metadata protection remain in force.
- Added a Vault round-trip test for Markdown and rejection test for invalid UTF-8. Test authored, not run.


## Implementation slice: natural-language client intake

- Added START_CLIENT_INTAKE through the shared professional-work action contract.
- Requires an explicit client label and engagement purpose; asks for clarification rather than creating incomplete or guessed client/mandate records.
- Creates an actor-owned client record and a linked draft mandate, preserving stated scope/deliverable only. Consent defaults to NOT_RECORDED; no contract or client acceptance is implied.
- Uses deterministic references derived from the inbound task to make retries idempotent for this intake command. If the second record cannot be written after client creation, returns an explicit partial/recovery result rather than claiming success.
- WhatsApp renderer reports the client reference, draft mandate and consent status.
- Client-facing secure intake links, document requests and automated follow-up are not yet implemented. Tests are not run; dedicated intake tests remain required.


### Client intake implementation notes

- Client and mandate references are now derived from the stable professional workstream ID rather than the individual inbound command ID, so a repeated intake request can detect and reuse the same records.
- Client intake is limited to a minimal label/reference and draft mandate. It does not collect identity documents, sensitive client details, or imply consent. Consent remains NOT_RECORDED unless explicitly supplied.
- Added a WhatsApp response test for draft mandate and consent boundaries. Test authored, not run.


## Implementation slice: work-to-income intelligence

- Growth intelligence now surfaces explicitly recorded billable time that has no invoice draft linked to the same client and engagement, including an estimate only when duration, hourly rate and currency were all recorded.
- It also surfaces unissued invoice drafts awaiting review and user-reported payments awaiting reconciliation.
- The operating dashboard exposes potentially unbilled billable activities, invoice-draft count and unreconciled payment count.
- No invoice is issued, no payment is reconciled, no client is contacted and no profit/cash position is claimed. Profitability remains NOT_ASSESSED until complete, verified cost and revenue data is connected.
- Added test coverage for unbilled time and invoice-draft signals; tests authored, not run.

- Natural-language dashboard routing now explicitly recognises billable work without invoice drafts, invoice drafts awaiting review and reported payments requiring reconciliation.


## Implementation slice: PDF and DOCX work-product export

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Export saved draft as PDF | `professionalWorkTaskAdapter.js` → `professionalDocumentRenderers.js` → existing dependency-free PDF renderer → encrypted Vault upload | Dedicated format/round-trip integration test still required | Source wired; not run. |
| Export saved draft as DOCX | Same adapter → dependency-free DOCX renderer → encrypted Vault upload | Dedicated format/round-trip integration test still required | Source wired; not run. |
| Preserve draft status | Export content is wrapped with a visible DRAFT heading and explicit not-approved/not-signed/not-issued notice before rendering | Existing Vault export response test covers wording only | Source inspected; binary content not validated. |
| Preserve Vault security | Existing owner-scoped upload method, PIN, consent and action-approval gates remain in force | Existing Vault tests authored; not run | No live Vault configuration or production export verified. |

- PDF and DOCX are now accepted by the natural-language export contract and the deterministic adapter.
- Corrected the shared DOCX renderer's newline and bullet parsing so multiline documents are represented as separate paragraphs.
- The renderers format supplied draft text only. They do not add professional conclusions, approval, signature or issue status.
- No client-facing link or direct external delivery is created.
- No tests, builds, migrations or deployments were run for this slice.

**Status: SOURCE IMPLEMENTED — NOT RUNTIME OR PRODUCTION VERIFIED.**


## Implementation slice: WhatsApp reminder and voice-note confirmations

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Reminder opt-in status | Existing explicit ENABLE_REMINDERS action and actor-owned preference record → WhatsApp Core response | Added opt-in response test | Source wired; tests not run. |
| Reminder revocation status | Existing DISABLE_REMINDERS action and actor-owned preference record → WhatsApp Core response | Added revocation response test | Source wired; tests not run. |
| Honest delivery status | WhatsApp response explicitly distinguishes saved preference/planned candidates from scheduled or sent messages | Same response tests | No reminder scheduler/outbox delivery connected for professional work records. |
| Voice-note capture confirmation | CAPTURE_VOICE_NOTE result → saved actor-owned voiceNotes register → WhatsApp Core response | Added voice-note response test | Source wired; tests not run. |
| Voice transcript provenance | Response identifies the transcript as captured, not human-verified or an executed instruction | Same response test | Transcription/provider live operation remains unverified. |

- Reminder confirmations now state clearly that enabling a preference does not schedule or send WhatsApp messages. Disabling reminders also does not claim to cancel an already queued delivery.
- Voice-note confirmations include only the saved transcript and explicit client/project references and state that the transcript is not human-verified or an instruction already executed.
- No scheduler, delivery outbox, client-facing intake token store, or public client document-submission route was created in this slice.
- No tests, builds, migrations or deployments were run.

**Status: SOURCE IMPLEMENTED — NOT RUNTIME OR PRODUCTION VERIFIED.**


## Implementation slice: secure professional client intake token foundation

- Added migration `0087_mrai_professional_client_intake_tokens.sql` for actor/workstream-bound intake tokens, expiry, bounded submission counts and revocation.
- Added `professionalClientIntakeTokenStore.js`: generates 256-bit random bearer tokens, persists only SHA-256 digests, supports bounded expiry (1 minute to 30 days), atomic D1 claim/counting and actor-scoped revocation.
- The raw token is returned only at issue time; it is not written into professional work records or token-table columns.
- This is the secure token-store foundation only. Public form rendering, issue/revoke natural-language actions, document upload handling, Vault association, client consent capture and submission audit records remain to be connected.
- Migration 0087 is source only and has NOT been applied. No tests/builds/merges/deployments were run.
- Security boundary: claim consumes a bounded submission slot before any later upload processing; the future submission route must add idempotent submission receipts/recovery before accepting documents, and must never expose owner/task identifiers from untrusted form fields.

**Status: TOKEN STORE SOURCE IMPLEMENTED — NOT CONNECTED OR VERIFIED.**


### Secure intake token store hardening

- The token migration is explicitly scoped to the Worker-owned D1 database, matching the public Worker route and the existing cross-database ownership boundary.
- Added actor + workstream scoped revocation so a professional can invalidate outstanding links without retaining the bearer secret.
- Token claims use a conditional D1 update, so expiry, revocation and the configured submission limit are enforced atomically under concurrent requests.
- This remains an isolated foundation: no issue action or public submission route is connected yet. The route must bridge the Worker token record to Core using the existing verified actor/workstream boundary and must use an idempotent submission receipt before document upload.


### Secure client intake token operations connected to the existing Core/Worker boundary

- The Worker Core bridge constructs the intake token store on the existing ownership-guarded Worker D1 connection. Token records remain Worker-owned; professional client and engagement records remain Core-owned.
- The Core runtime injects the token store into the existing professional work adapter. No second database, token service or Vault was introduced.
- Added actor/workstream-scoped issuance and revocation methods. Issuance verifies that the exact client and engagement exist in the authenticated professional's saved work record, that the engagement belongs to that client, and that consent has not been declined or withdrawn.
- The raw bearer token is returned only to the authenticated professional in the operation result; only token hashes are persisted.
- This is an internal service connection only. Natural-language actions, a public client form/route, submission receipts, document upload into Vault and client consent capture remain outstanding. No usable client link is delivered yet.
- Source integration was re-fetched and inspected after the commits. No tests/builds/migrations/merges/deployments were run. Migration 0087 remains unapplied.

**Status: TOKEN STORE CONNECTED TO GUARDED CORE SERVICE API — NOT A COMPLETE CLIENT INTAKE FLOW; NOT RUNTIME OR PRODUCTION VERIFIED.**


## Two-sided professional/client WhatsApp foundation (2026-12-22)

- Added `migrations/0088_mrai_professional_client_whatsapp_identity.sql` for separate professional-client WhatsApp invitations and relationship links. This is distinct from professional actor linking and from the client web-intake bearer-token store.
- Added `src/core/profession/professionalClientWhatsAppIdentityStore.js`.
- Invitation records persist only a SHA-256 invitation-token digest and keyed HMAC phone digest; raw phone numbers and raw invitation tokens are not persisted.
- Client relationship activation requires a provider-authenticated inbound event, matching sender phone digest, the one-time invitation token, and an explicit ACCEPT decision. DECLINE is recorded without creating a relationship. Revocation is scoped to professional + client + engagement + phone.
- Multiple active professional relationships for one client are returned as separate contexts; caller must require explicit context selection rather than merging or cross-sharing records.
- The HMAC secret is a required constructor input (minimum 32 characters); runtime/Worker binding, natural-language invitation delivery, inbound client-mode routing, client consent UX, and context isolation are NOT YET integrated.
- The earlier intake bearer-token service remains separate and currently supports internal issue/claim/revoke only. Public intake pages, document submission, retry-safe submission receipts, and secure Vault handoff are NOT YET implemented.
- No tests/builds run. Migration 0088 is source-only and unapplied. No merge/deployment/production activation.


### WhatsApp client identity proof-boundary correction

- Re-inspected the actual Worker inbound event writer and existing actor-link resolver before wiring the new client relationship store.
- Confirmed the Worker writes the canonical verified sender into `whatsapp_inbound_events.actor_id` as digits only (for example, `2782...`), with `identity_verified=1`, and binds the exact provider, message ID and processing token.
- Corrected both client invitation-response and client-relationship lookup queries to require that exact canonical digits-only `actor_id`; the previous query accepted alternate WhatsApp address formats that the Worker does not persist and would therefore fail to resolve legitimate clients.
- The check remains bound to the exact currently PROCESSING inbound event and its claim token. It does not accept phone identity from message text or caller-supplied sender data alone.
- This corrects the ledger-format mismatch only. The client identity store is still not instantiated by the Worker bridge; invitation delivery, explicit consent wording/UX, client-mode AI routing, client-owned memory and strict professional/client context isolation remain unimplemented.
- No tests/builds were run. Migration 0088 remains unapplied. No merge, deployment or production activation.

**Status: IDENTITY-PROOF QUERY CORRECTED IN SOURCE — NOT CONNECTED OR VERIFIED.**


### Client WhatsApp identity connected to the guarded professional service boundary

- The Worker Core bridge now conditionally constructs the client WhatsApp identity store on the existing ownership-guarded Worker D1 connection.
- The store is enabled only when the dedicated `MRAI_CLIENT_PHONE_HASH_SECRET` binding is present and at least 32 characters. Without it, the client identity capability returns an explicit not-configured result; the bridge does not fail open or invent a secret.
- Core runtime injects the store into the existing professional work adapter.
- Added professional-side invitation issuance. It checks the authenticated actor's exact prepared professional workstream, client record, matching engagement, and declined/withdrawn consent before issuing an invitation.
- Added bridge methods to resolve a client's active professional relationships and accept/decline a pending invitation. Both methods use the sender phone already authenticated by the Worker and the exact inbound provider/message/processing-token proof. They recheck the sender ownership fence.
- Corrected and re-inspected the phone-number validation expression in the professional invitation operation.
- Invitation creation currently returns a one-time token with `deliveryStatus: NOT_SENT`. No invitation message is sent, and no AI client-mode routing or client workspace is active yet.
- The invitation/relationship schema migration 0088 remains unapplied. The dedicated secret is not configured or verified. No tests/builds run; no merge/deployment/production activation.

**Status: GUARDED IDENTITY SERVICE AND PROFESSIONAL INVITATION API CONNECTED IN SOURCE — CLIENT CONVERSATION EXPERIENCE NOT YET CONNECTED OR VERIFIED.**


### Separate client workspace view and explicit sharing boundary

- Extended the pending 0088 relationship schema so each accepted client relationship retains its exact professional `work_task_id`; the identity store now returns that workstream reference when resolving the authenticated client's relationship.
- Added an actor-scoped professional operation to record a client-visible item against one exact client and engagement. Supported item types are update, document request, appointment, deliverable, decision and general message. The professional must have an existing client/engagement record and the client's consent status must be `CONSENTED`. Items are explicitly marked `CLIENT_VISIBLE`; they are not copied from private professional notes.
- Added a client workspace projection that returns only the client's display label, the selected engagement's limited title/status/due date, and explicitly shared non-revoked items. It does not return the professional's work plan, private notes, other clients, financial registers, internal evidence, or unshared work products.
- Added consent synchronisation: an active relationship resolved from a provider-authenticated inbound event carries the original accepted consent version/provider/message receipt into the exact actor-owned professional workstream. This marks the matching client record CONSENTED before the client workspace is returned.
- Added a bridge method that resolves the authenticated sender's active client relationship, requires an exact client + engagement selection, synchronises the consent receipt, then requests the filtered client workspace.
- The professional share and client workspace operations are source-level service/runtime/bridge APIs. They are not yet exposed as natural-language WhatsApp actions or wired into a client-specific AI conversation route. Client uploads, client-owned memory, inbound client requests, and invitation message delivery remain outstanding.
- Migration 0088 remains unapplied; no secret configured/verified; no tests/builds run; no merge/deployment.

**Status: ISOLATED CLIENT WORKSPACE PROJECTION + EXPLICIT PROFESSIONAL SHARING API IMPLEMENTED IN SOURCE — NOT YET A LIVE CLIENT CHAT EXPERIENCE.**


## Implementation slice: multi-member client teams and role-based access

| Requirement | Implementation path | Status |
|---|---|---|
| Multiple people in one client engagement | Existing engagement-scoped WhatsApp links already permit multiple independently verified phone hashes; each invitation now records an individual member role | Source updated; not tested |
| Individual roles | `CLIENT_LEAD`, `CONTRIBUTOR`, `VIEWER`, `CLIENT_DECISION_MAKER`; role permissions are explicit and returned per member | Source updated; not tested |
| Individual invitation | Each invite is still bound to one pre-verified phone number, one client, one engagement and one role; consent is required from that number | Source updated; invitation delivery remains NOT_SENT |
| Team roster | Actor/workstream/client/engagement-scoped roster exposes opaque member IDs, roles, consent metadata and status; raw phone numbers are never returned | Source updated; not tested |
| Remove one team member | Professional can revoke one opaque member ID for the exact client engagement without revoking other members | Source updated; not tested |
| Permission separation | Viewer cannot submit; contributor can submit information and documents; client lead can coordinate; decision-maker can acknowledge client decisions. These roles do not grant professional approval or regulated sign-off | Source-level role map only; enforcement in the client conversation/action path remains outstanding |

### Boundaries

- The client organisation is represented by the existing client record and engagement; no duplicate organisation entity or parallel invitation system was introduced.
- A member is a separate verified WhatsApp identity. Multiple people can be linked to the same engagement; one member's revocation does not remove the others.
- Role assignment is performed by the professional when issuing each invitation. A client lead cannot silently grant another person access.
- Invitation tokens remain single-use and tied to the intended phone number. The invitation is not sent by this change.
- The role permission map is not yet an end-to-end enforcement gate. Client-side AI routing, uploads, message sending and explicit decision acknowledgements must consult it before those actions are enabled.
- Migration 0089 is source-only and has not been applied. No tests, builds, merges or deployments were run.


## Client team permission enforcement boundary

- Added a single member-action authorization check that requires the current authenticated inbound WhatsApp event, active non-revoked member link, exact client and engagement, and the requested permission.
- The check derives permissions from the member's stored role on every request; it does not trust a role or permission supplied by the message.
- The bridge exposes this check behind the existing sender-ownership fence.
- Denied and unavailable checks fail closed. No action is performed by the authorization check itself.
- This is the enforcement primitive for future client submissions, uploads, messages, appointment coordination and client decision acknowledgements. Those action handlers must call it immediately before their respective write or external side effect; those handlers are not yet connected.
- No tests/builds run; migration 0089 remains unapplied; no deployment.

## Shared Engagement Room — secure browser access foundation

- Reused the existing actor-owned client/engagement records, explicit CLIENT_VISIBLE share register, filtered client workspace projection, WhatsApp member identity and role links. No parallel client record or duplicate workspace was created.
- Added Worker-D1 migration 0090_mrai_professional_client_room_access.sql and professionalClientRoomAccessStore.js.
- Room grants are scoped to one professional, workstream, client, engagement and already-active team member. Only SHA-256 digests are stored; raw bearer tokens are returned once.
- Grant exchange is POST-based and single-use, avoiding consumption by ordinary GET link-preview crawlers. It creates a short-lived browser session whose digest is stored; the default session lifetime is 30 minutes and is bounded to four hours.
- Every session lookup joins the current active WhatsApp member relationship. Revoking a team member also revokes their room sessions; a revoked or missing membership fails closed.
- The bridge now exposes professional-authenticated grant issuance after verifying the exact consented client workspace. Individual member revocation also invalidates that member's room access.
- The grant currently returns deliveryStatus: NOT_SENT. The browser room page/API, cookie exchange endpoint, live refresh, room-link delivery, and full client-side AI conversation remain to be implemented. The grant is possession-based; a recipient should treat the private link as confidential.
- Migration 0090 is source-only and NOT applied. No tests/builds run. No merge, deployment or production activation.

**Status: MEMBER-BOUND ROOM ACCESS GRANT + SESSION SERVICE IMPLEMENTED IN SOURCE — BROWSER EXPERIENCE NOT YET CONNECTED OR VERIFIED.**

## Shared Engagement Room — browser screen and read-only data route

- Added GET /client-room, a responsive browser screen opened from a WhatsApp link. The one-time grant is read from the URL fragment and immediately removed from browser history before exchange.
- Added POST /api/v25/client-room/exchange. It consumes the single-use grant and sets a Secure, HttpOnly, SameSite=Strict, 30-minute cookie; the raw session token is not exposed to page JavaScript.
- Added GET /api/v25/client-room/data. It resolves the current session against active member identity in Worker D1, loads the exact actor-owned Core task from CORE_DB, checks the task/workstream identity, client consent and exact engagement, then returns only non-revoked CLIENT_VISIBLE items.
- The page refreshes visible room data every 15 seconds and when the browser tab becomes active again. This is periodic refresh, not WebSocket-grade instant collaboration.
- Member revocation is checked on every data request through the session/member join. Consent withdrawal is checked against the current professional client record on every data request.
- The browser view currently supports reading shared items only. It does not yet support shared editing, comments, uploads, meeting controls, realtime push, or client-side AI conversation. The professional still needs an authorised path to issue and deliver room grants to each member.
- Requires migrations 0088, 0089 and 0090 applied to Worker D1 and existing Core task data in CORE_DB. These migrations remain unapplied. No tests/builds run; no merge or deployment.

**Status: READ-ONLY SHARED ROOM SCREEN + SECURE SESSION/DATA ROUTES IMPLEMENTED IN SOURCE — NOT LIVE OR VERIFIED.**

## Product architecture direction — mrAI as one orchestrating worker

- The product target is one persistent assistant/orchestrator that understands the user's outcome, maintains context and commitments, plans the work, selects specialist capabilities/tools, checks permissions and approvals, coordinates execution, verifies results, and reports completion or blockers.
- Specialist tools and adapters are subordinate capabilities invoked by the orchestrator; they must not become separate disconnected user experiences or claim success without returned evidence.
- Each workflow should have one durable work record, one clear owner, explicit next step, dependencies, permissions, execution state, evidence, quality/review gates and follow-through. The orchestrator should resume work across WhatsApp and the Shared Engagement Room.
- This is a target architecture statement, not proof that every existing vertical has already been unified. The next implementation work must inspect current Core orchestration and capability dispatch, identify the actual fragmentation boundary, and connect the shared orchestration layer without duplicating existing engines.

## Unified assistant orchestration — cross-service work continuity

- Extended the existing Core inbound coordinator's actor-owned task-store read to build a compact activeAssistantTasks view across all capabilities, not only the professional work assistant.
- Each entry contains only the exact task ID, canonical intent, capability ID, recorded status, availability, approval requirement, update time, failure code and missing-field count. It does not expose raw task evidence, client details, provider payloads or private work products.
- Added activeAssistantTasks to the interpreter's bounded safe context and instructed the single AI interpretation gate to use it for natural-language questions such as what is pending, what is blocked, what the user is waiting for, and which task to continue. Ambiguous matches must be clarified; status is not treated as proof of completion or provider success.
- This reuses the existing Core task store, inbound coordinator and interpreter. No second orchestrator, second AI gate or duplicate task database was created.
- This is a continuity improvement, not proof that all service capabilities are executable. Runtime currently registers deterministic adapters only for selected capability domains; domains without adapters remain DISABLED and must not be represented as live.
- No tests/builds run. No merge, migration or deployment.

**Status: CROSS-CAPABILITY ACTOR-OWNED WORK CONTEXT CONNECTED TO THE SINGLE INTERPRETATION GATE — PARTIAL ORCHESTRATION FOUNDATION.**

## Unified assistant command dashboard

- Added a pure actor-scoped assistant dashboard projection over all Core tasks and active journeys, separate from the profession-specific dashboard.
- The projection reports active work, state counts, active journey questions and attention items requiring user input, explicit approval, reconciliation or review. It does not infer provider success or approval.
- Exposed runtime.getAssistantOperatingDashboard({actorId}) for other authenticated product surfaces.
- The inbound coordinator now attaches this dashboard to the existing interpreter context. mrAI can use the same saved command view across services and channels, rather than remembering only the current vertical's task.
- The dashboard is bounded to 40 active task summaries, 20 active journeys and 12 attention items to keep context controlled.
- No tests/builds run. This remains source-only and has not been deployed.

**Status: UNIFIED CROSS-CAPABILITY COMMAND DASHBOARD CONNECTED TO CORE RUNTIME AND INTERPRETATION CONTEXT — NOT YET A COMPLETE END-TO-END ORCHESTRATION EXPERIENCE.**

## Unified assistant capability readiness

- The inbound coordinator now passes the current deterministic capability registry to the single interpretation gate, including each capability's canonical intents, supported intents, availability and approval requirement.
- The interpreter is instructed to respect this readiness map: PREPARATION_ONLY is not live execution; DISABLED must not be promised; provider bookings, payments, submissions and other external actions require exact connected-provider evidence.
- Exposed runtime.getAssistantCapabilityReadiness() for product surfaces and diagnostics.
- This prevents the AI layer from treating the existence of a feature catalogue entry or old vertical code as proof that the Core can execute it. It also makes the remaining disabled capability domains explicit for the next build stages.
- No tests/builds run. Source-only; no deployment.

**Status: ORCHESTRATOR NOW RECEIVES LIVE CORE CAPABILITY READINESS — DOMAIN COVERAGE STILL INCOMPLETE.**


## Implementation slice: explicit client-visible sharing action

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Natural-language client sharing action | `SHARE_CLIENT_ITEM` added to the validated professional action allowlist, intent entities, interpreter instructions and `professionalWorkTaskAdapter.js` | Not added or run in this slice | Source wired through the existing WORK_ASSISTANT action path; not WhatsApp-verified. |
| Client and engagement isolation | Resolves exactly one consented client and one matching engagement from the actor-owned professional work record before calling existing `shareClientItem()` | Not added or run in this slice | Reuses existing actor-scoped validation and consent check. |
| Explicit content boundary | Requires user-stated title and content; allows only the existing shared-item types | Not added or run in this slice | Records `CLIENT_VISIBLE`; no private records are copied. |
| Delivery boundary | No automatic WhatsApp send or room invitation is triggered | Not added or run in this slice | Explicitly NOT DELIVERED; room grant issuance and delivery remain separate work. |

**Status:** source implementation only. No tests/builds run, no migrations applied, no merge or deployment.

## Implementation slice: durable professional profile storage

| Requirement | Implementation path | Automated test | Execution / integration status |
|---|---|---|---|
| Persistent professional profiles | `src/core/profession/d1ProfessionalProfileStore.js` stores validated profile JSON in Core D1, keyed by owner and profile ID | Not added or run in this slice | Source implemented; Core migration `migrations/core/0006_mrai_professional_profiles.sql` is required and remains unapplied. |
| Multiple professions per person | Each profile is independently stored; one selected profile per owner is enforced by a partial unique index | Not added or run in this slice | Selection is separate from profile lifecycle status. |
| Explicit profile selection | Store supports actor-scoped `setActiveProfile()` and `getActiveProfileId()`; existing profile service validates ownership and profile existence | Not added or run in this slice | Wired as the default Core runtime store; injected stores remain supported. |
| Session context | Existing runtime resolver now always uses the profile service unless an explicit trusted resolver is injected | Not added or run in this slice | Runtime source wired; WhatsApp profile setup/selection journey and persistence not yet end-to-end verified. |

**Status:** source implementation only. Core migration `migrations/core/0006_mrai_professional_profiles.sql` not applied. No tests/builds run, no merge or deployment.


### Profile availability boundary

The default profile resolver treats `PROFESSIONAL_PROFILE_NOT_CONFIGURED` as an absent optional professional context, not a global inbound failure. Users without a professional profile must remain able to use other mrAI services. Profile setup and multi-profile selection still need a complete natural-language WhatsApp journey and end-to-end proof.


## Implementation slice: encrypted client contact and room-link delivery

- Client WhatsApp member phone numbers remain encrypted at rest using AES-GCM with a key derived from the dedicated `MRAI_CLIENT_PHONE_HASH_SECRET`; HMAC phone hashes remain the lookup key. The raw number is returned only by a narrowly scoped server-side delivery lookup for an active member; member listings continue to expose only opaque hashes.
- Migration 0092 adds encrypted phone ciphertext to invitation and accepted-link rows. Acceptance carries the encrypted value into the active member link; revocation still removes delivery eligibility.
- The authenticated professional room-access bridge now resolves the active member's contact server-side, creates a single-use room grant, and sends the link via the existing WhatsApp transport. It requires `MRAI_PUBLIC_BASE_URL` to be a valid HTTPS origin and a configured live send transport. Failed delivery revokes the unused grant.
- This closes room-link delivery for already-consented, already-linked members. It does not yet implement client document uploads, client conversation routing, or client invitation sending/consent capture.
- Source only: migration 0092 unapplied; no tests/builds, merge or deployment performed.

## Implementation slice: AI-gated client invitation consent response

- Added `CLIENT_WHATSAPP_INVITATION_RESPONSE` to the existing Core interpretation contract. Client replies still pass through the same front-door AI interpretation and exact-message validation; no regex or command bypass was added.
- The bridge handles only a single validated invitation-response task with an exact one-time token and explicit ACCEPT/DECLINE operation. The identity store independently verifies the authenticated sender phone against the exact Worker inbound event and pending invitation's phone hash.
- Acceptance creates the active member relationship and synchronises the consent receipt into the exact actor-owned professional client record. If the Core consent write fails, the newly created member link is revoked. Decline creates no member link. Both outcomes send a confirmation only when the provider confirms delivery.
- No generic YES is accepted. No professional actor account is created for the client. No professional-private workspace data is exposed by this response.
- Source only: no invitation-send natural-language action, tests/builds, migrations applied, merge or deployment. Migration 0092 remains unapplied.

## Implementation slice: professional-issued client WhatsApp invitations

- Added `INVITE_CLIENT_MEMBER` to the existing professional WORK_ASSISTANT action path. It requires an existing exact client/engagement and a phone number explicitly supplied by the professional; role is least-privileged CONTRIBUTOR unless explicitly selected.
- The adapter creates a phone-bound one-time invitation. The authenticated professional bridge sends the consent request to that number through the existing WhatsApp transport and returns only a delivery receipt to the professional; it does not expose the invitation token in the professional response.
- The client must reply with `ACCEPT <token>` or `DECLINE <token>`. That reply is interpreted by the shared AI gate as `CLIENT_WHATSAPP_INVITATION_RESPONSE`; the identity store verifies the exact sender phone and inbound event. Acceptance activates only the exact engagement link and synchronises consent; decline creates no active link.
- Unconfirmed invitation delivery revokes the pending token; provider success is required before reporting SENT.
- Source only: migrations 0088/0089/0092 unapplied; no tests/builds, merge or deployment.

## Implementation slice: client-to-professional WhatsApp inbox

- Added `CLIENT_ENGAGEMENT_MESSAGE` to the shared AI interpretation contract. The client message is not handled by regex or a separate classifier; the same Worker front-door interpretation and exact-message validator run first.
- For this intent, the bridge resolves the sender's provider-authenticated active client relationships. It requires exactly one active engagement; zero or multiple relationships receive a safe clarification and no message is written.
- Before recording, the bridge rechecks the member's current stored role for `MESSAGE_PROFESSIONAL`. VIEWER and revoked members cannot write. The actor-owned professional work record receives the exact inbound message, engagement, opaque member ID, role, provider and inbound message ID in its client interaction register.
- The client receives a confirmation only after the record is saved and the WhatsApp provider confirms the reply. No claim is made that the professional has read or answered it.
- This is a secure message-to-inbox path, not yet a conversational AI response or client document-upload flow. Source only: no tests/builds, migrations applied, merge or deployment.

## Implementation slice: natural-language professional profile setup and selection

- Added `CREATE_PROFESSIONAL_PROFILE` and `ACTIVATE_PROFESSIONAL_PROFILE` to the existing WORK_ASSISTANT action contract.
- The setup action requires an explicit profession title; captures only supplied specialisations, responsibilities, deliverables, workflows, standards, tools, experience, team and jurisdiction; leaves unknown fields empty/UNSPECIFIED; and never invents credentials or qualifications.
- A second specialisation for an existing profession updates that profession's profile rather than creating a duplicate. A different profession is stored separately and does not silently replace the currently selected profile. The first profile is activated automatically; later switches require an explicit named request.
- The existing persistent D1 profile service is injected into the professional adapter. The profile command itself is recorded as an actor-owned Core task receipt.
- Source only: migration 0091 must be applied to Core D1; no tests/builds, merge or deployment.

## Implementation slice: natural-language shared-room distribution

- Added `SEND_CLIENT_ROOM_INVITATION` as an explicit WORK_ASSISTANT action. It resolves one consented client and one exact engagement; it never broadcasts across clients.
- The authenticated bridge lists only that engagement's active members and sends each member an individual single-use room grant through the existing WhatsApp transport. Member phone numbers are decrypted server-side only for delivery; they are not returned in member listings or professional responses.
- Every link is read-only and scoped to the same engagement's CLIENT_VISIBLE items. Delivery requires provider confirmation; uncertain/failed grants are revoked. Partial team delivery is reported with delivered/failed counts rather than claiming all members received it.
- Requires `MRAI_PUBLIC_BASE_URL` HTTPS configuration, Worker D1 migrations 0088/0089/0090/0092 and configured WhatsApp transport. Source only; no tests/builds, migrations applied, merge or deployment.

## Security hardening: exact workstream-bound client permissions

- Client permission checks now require the exact professional actor ID, work-task ID, client reference and engagement ID in addition to the authenticated sender and inbound event. A matching phone/client/engagement link on another workstream cannot authorise the current action.
- Team member listing, phone decryption for delivery, individual member revocation, room-grant revocation and room-session revocation are all scoped to the exact workstream as well as client and engagement.
- Client message inbox writes use a stable digest of provider + inbound message ID as their interaction ID, preventing duplicate entries if the same provider event is retried.
- This is source-level hardening; no tests/builds run and no migrations applied.

## Implementation slice: traceable invoice draft from recorded billable time

- Added `PREPARE_INVOICE_DRAFT` to the professional WORK_ASSISTANT action contract.
- It requires one exact client and engagement, calculates only from recorded TIME_ENTRY activities explicitly marked BILLABLE, requires each entry's stated hourly rate and one consistent currency, and excludes activity IDs already linked to an invoice draft.
- The resulting invoice remains `DRAFT_NOT_ISSUED`, stores its source activity IDs, excludes expenses unless separately addressed, and does not calculate tax, send/issue an invoice, confirm payment or claim a balance.
- Missing rates, mixed currencies, no billable entries or already-invoiced time trigger clarification with no invoice write.
- Source only: no tests/builds, merge or deployment.

## Implementation slice: client document submissions to the professional Vault

- Added an actor-owned `clientDocuments` register and dashboard projection. Each submission records exact client/engagement, opaque member identity, provider event, Vault item reference, file metadata, and unverified/review-pending status.
- The Worker inbound media route now accepts PDF, DOC, DOCX, JPG, JPEG and PNG when Core WhatsApp is enabled. It resolves the sender against the exact active client relationship and checks the stored `UPLOAD_DOCUMENTS` role before downloading or saving anything.
- Supported files are encrypted into the professional's existing owner-scoped Vault. The professional's Vault PIN/consent/approval gates still protect retrieval and linking. The client cannot read the professional Vault. The exact submission metadata is recorded in the actor-owned `clientDocuments` register and dashboard.
- If identity, engagement, role, Vault storage or Core persistence cannot be verified, the file is not saved. A failed record write triggers best-effort deletion of the unlinked Vault item. Preview and side-effect-disabled environments fail closed.
- The Worker route is source-wired, but has not been exercised. Tests, actual provider delivery, Vault bindings/secrets, migrations and end-to-end retrieval still require verification; do not claim production operation.
- Source only: no tests/builds, no migrations applied, no merge or deployment.

### Client document upload route prerequisites

The route requires `CORE_V2_WHATSAPP_ENABLED=true`, `CORE_DB`, a 32+ character `MRAI_CLIENT_PHONE_HASH_SECRET`, Worker D1 migrations 0088/0089/0092, `MRAI_VAULT_BUCKET`, and `VAULT_DATA_ENCRYPTION_KEY`. It intentionally refuses uploads in `APP_ENV=preview` or when `DISABLE_EXTERNAL_SIDE_EFFECTS=true`.


## Implementation slice: client appointment coordination requests

- Added `CLIENT_APPOINTMENT_REQUEST` to the same AI-gated client message route. The sender's exact active relationship and stored `COORDINATE_APPOINTMENTS` role are checked before the request is recorded.
- Appointment requests are stored as inbound `APPOINTMENT_REQUEST` client interactions with the exact message and any AI-extracted date/time/availability evidence retained by the inbound task. The client is told explicitly that no appointment is booked or changed until the professional confirms it.
- This is request capture and professional follow-up, not calendar booking or schedule mutation. Calendar integration and confirmation remain unconnected/unverified.


## Implementation slice: client decision acknowledgement

- `CLIENT_DECISION_MAKER` now has an enforced `ACKNOWLEDGE_CLIENT_DECISIONS` permission. The shared AI gate requires an explicit ACKNOWLEDGE, DECLINE or CLARIFICATION response and an exact reference to a currently shared, non-revoked DECISION item in the same engagement.
- The response is recorded separately in `clientDecisionAcknowledgements`, tied to the exact shared item, client, engagement, sender member and inbound event. It does not modify the professional's decision, constitute professional approval or sign-off, or execute a change.
- Ambiguous/missing decision references and non-authorised roles fail closed. Source only; no tests/builds or live WhatsApp verification.

## Client identity isolation

- A client who has not linked an existing project actor resolves to their own canonical phone actor through the existing `d1WhatsAppActorLinkStore.resolveActorForInbound()` path. Their ordinary Core tasks and services remain under their own phone actor ID.
- The professional/client relationship is a separate, scoped membership record containing the professional actor, workstream, client, engagement and phone hash. It does not convert the client into the professional actor or expose the professional's private task list.
- Client-specific special routes use that membership record and current role to access only the exact engagement. General client requests continue through the ordinary shared Core front door under the client's own actor identity.


## Implementation slice: scheduled WhatsApp reminder delivery

- Added a durable Core-D1 reminder outbox and dispatcher, invoked by the existing five-minute Worker cron. It derives candidates only from actor-owned work records with explicit WhatsApp reminder consent.
- Future reminders are persisted; disabled, revoked, completed, changed or no-longer-valid candidates are cancelled. Re-enabling creates new consent-versioned dedupe keys. Claims expire safely before send; once a send starts, an interrupted/uncertain result is never automatically retried.
- Before delivery, the dispatcher re-reads the work record, verifies the same consent timestamp and candidate, resolves a verified WhatsApp recipient, acquires the sender Durable Object lock and checks ownership. It marks SENT only on provider-confirmed success.
- Canonical phone actors can receive reminders only through a recent completed, identity-verified Green-API inbound event; linked actors use their verified actor-link recipient. No guessed phone destinations.
- Requires Core D1 migration `migrations/core/0007_mrai_professional_reminder_outbox.sql`, Worker D1 inbound identity data, `USER_PASSPORT_DO`, Core WhatsApp enabled and configured provider transport. Source only; no tests/builds, migration application or live delivery verification.

## Core D1 migration separation

- Added `migrations/core/0001`–`0007` as a separate Core D1 migration chain for journeys, approvals, tasks, inbound events, profile persistence and reminder outbox.
- The Core task migration deliberately omits the Worker-side `ALTER TABLE whatsapp_inbound_events` statement; that belongs to the Worker D1 chain.
- Added `docs/core-d1-setup-and-migrations.md` with the exact target split and prerequisites.
- Current `wrangler.json` still has no `CORE_DB` binding or database ID. The binding cannot be fabricated. Core 2.0 remains unavailable until a separate Core D1 is provisioned, bound and migrated. No migrations were applied.


### Migration target correction

The earlier root-level `migrations/0091_mrai_professional_profiles.sql` and `migrations/0093_mrai_professional_reminder_outbox.sql` files were removed to prevent accidental application to Worker D1. Their canonical replacements are `migrations/core/0006_mrai_professional_profiles.sql` and `migrations/core/0007_mrai_professional_reminder_outbox.sql` for the separate Core D1 chain.


## Implementation slice: secure professional-to-client document sharing

- Added `SHARE_CLIENT_DOCUMENT` to the professional WORK_ASSISTANT action path. It requires one consented client and exact engagement, a document already linked to that engagement, and the professional Vault PIN/consent/action-approval gate.
- The client room receives only a `downloadAvailable` flag and share reference, never the Vault owner ID or raw Vault item ID. The document remains encrypted in the professional Vault.
- The Worker now serves the document only through the member's active room session, exact client/engagement, non-revoked CLIENT_VISIBLE share item and encrypted Vault metadata check. The page displays a download link without exposing the raw Vault owner or item ID. Source only; no tests/builds or deployment.

### Client document download boundary

- `GET /api/v25/client-room/document/:shareId` requires the room's HttpOnly session cookie, a currently active member link, active client consent, the exact engagement, and a currently shared non-revoked document item.
- The route reads bytes only from the encrypted professional Vault and verifies content type and size against the share record. It returns an attachment with `no-store` and `nosniff`; no public file URL is created.


## Implementation slice: professional-to-client WhatsApp replies

- Added `REPLY_TO_CLIENT` as an explicit professional action. It requires one consented client/engagement and exact message content. Default audience is one unique CLIENT_LEAD (or the only active member); the whole team is contacted only when explicitly requested.
- The authenticated bridge sends through the professional's current WhatsApp provider only when each member's stored provider matches, checks sender ownership before each send, and records each recipient outcome in the client interaction register. Failed/uncertain sends are not automatically retried.
- This creates a real outbound WhatsApp reply path, not merely a room update. Provider delivery and audit persistence still need runtime verification.

## Implementation slice: client invitation delivery

- The professional `INVITE_CLIENT_MEMBER` action now delivers the one-time invitation token to the exact client phone through the professional's authenticated WhatsApp provider. The client must explicitly reply `ACCEPT <token>` or `DECLINE <token>`; access is not granted before acceptance.
- If provider delivery is not confirmed, the pending invitation is revoked and the bridge returns an uncertain-delivery result. The raw token is not returned to the professional's workspace.
- Role names are normalized from ordinary language (client lead, contributor, viewer, decision maker); unspecified roles default to least-privileged CONTRIBUTOR.
- Source only; no live WhatsApp delivery verification or tests.

## Implementation correction: client member identity lookup

- Corrected the active client-relationship query in `professionalClientWhatsAppIdentityStore.js` to return the `phone_hash` used as the opaque member ID by downstream client-message and document-submission records.
- The query now also requires `revoked_at IS NULL`, in addition to `status='ACTIVE'`, so a stale or inconsistent revoked row cannot be treated as an active relationship.
- This restores the member reference needed by existing role-checked client message, appointment-request and document-submission routes. It does not widen any role permissions.
- The existing phone-ciphertext migration is `0092_mrai_client_member_phone_ciphertext.sql`; it is source-only and has not been applied.
- No tests/builds were run. No migrations were applied and no deployment occurred.

**Status: source correction committed; runtime behaviour remains unverified.**

## Implementation correction: professional reminder dispatch status

- Reconciled the professional reminder response with the existing Core D1 outbox, five-minute Worker cron and `dispatchProfessionalReminders()` implementation.
- Enabling reminders now reports `AWAITING_SCHEDULED_DISPATCH`, not the inaccurate claim that automatic delivery is unconnected.
- The response explicitly says dispatch depends on Core reminder delivery being enabled and does not claim a message was sent without a provider confirmation.
- Disabling reminders reports `DISABLED`; inspecting a plan reports `PLAN_ONLY`.
- This is a response/status correction, not evidence that the cron is configured or running in production. Migration `migrations/core/0007_mrai_professional_reminder_outbox.sql` remains unapplied unless separately confirmed.
- No tests/builds were run; no migration or deployment occurred.

**Status: source correction committed; scheduled delivery remains unverified in the deployed environment.**

## Implementation correction: current professional/client journey wiring

Earlier entries in this ledger describe intermediate stages before the latest source wiring. The current branch now contains these additional paths:

- Natural-language profile creation and explicit profile activation are in the existing `WORK_ASSISTANT` interpretation/action path and use the default actor-owned Core D1 profile store.
- Client invitations are sent through the authenticated WhatsApp bridge. Acceptance/decline is bound to the exact inbound provider event and invited phone; acceptance synchronises consent before room access is issued.
- Client-to-professional messages and appointment requests use the shared AI interpretation gate, resolve exactly one active engagement, check the stored member role, and persist the request in the professional work record. Appointment requests are not calendar bookings.
- Client document submissions use the existing encrypted professional Vault, require an active engagement and `UPLOAD_DOCUMENTS` permission, verify the saved Vault metadata, and record the exact document reference in the client-document register. Failed attachment attempts remove the unlinked upload.
- Professional replies, client-visible shared items, document sharing, decision acknowledgements and shared-room invitations have source paths in the existing professional adapter/bridge.
- Shared Engagement Room remains a read-only browser projection of deliberately shared items, with short-lived member-bound sessions and revocation checks.

**Important:** this corrects the source inventory only. The Core profile migration and Worker migrations 0087–0092 are still source files, not evidence of applied database schema. No tests/builds have been run, and no production deployment or provider configuration has been verified. Appointment booking, external document delivery, and other provider-backed actions remain subject to their actual connection and approval gates.
