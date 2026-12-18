# Professional work items in durable project workspaces

Professional work items now use the existing universal project aggregate rather than a parallel, disconnected task database. The D1 project store encrypts and persists the aggregate; updates are version-checked through compare-and-swap, and project commands are authorised against the actor's current organisation grants.

## Specialist fields

A work item can carry its declared workstream, description, priority, accountable owner, creator, due date, dependencies, acceptance criteria, evidence references and an explicit `requiresReview` policy. Owners, due dates, priority, description and acceptance criteria can be updated through a typed command. Initial assignment and reassignment both require an active member of the same workspace. Reassignment is recorded with the assigning actor, previous owner, new owner and timestamp; unassignment is explicit. The project itself remains bound to its registered professional profile. Workstream IDs are bounded slugs; the specialist profile layer supplies the allowed workstream definitions.

## Independent review gate

For items marked `requiresReview`:

1. Work must be in progress and have evidence references before review can be requested.
2. The requester must name a different reviewer.
3. The reviewer must be an active member of the same workspace, checked by trusted application context.
4. Only that named reviewer can decide `APPROVED` or `CHANGES_REQUIRED`.
5. A deliverable cannot be marked done until its review is approved and its evidence references resolve to registered project evidence.

Review request and decision are separate typed, versioned project commands with dedicated permissions. The review request captures the exact evidence-reference set being reviewed; acceptance must present that same set, preventing a reviewer-approved item from being completed against substituted evidence. Evidence cannot be added or unregistered while review is pending or approved, and evidence supporting completed work cannot be unregistered. Self-review and non-member review fail closed. Work status transitions are explicit: work cannot jump from not-started directly to done, bypass review, or reopen a completed/cancelled item.

## Persistence and boundaries

These fields and review decisions live inside the encrypted project aggregate and are saved through the existing D1 compare-and-swap application service. The separate pure professional work-item kernel is a storage-agnostic domain contract and is not itself a production endpoint.

The project service still requires authenticated actor identity, active membership and permission checks. This extension does not provide specialist judgement, certification, professional advice, evidence-content verification, calendar invitations, reminders, external integrations or automated sign-off. Qualified humans remain responsible for regulated or safety-critical decisions.


## Read-only operational work queue

The project work-queue projection derives open work, overdue items, upcoming deadlines, dependency blockers, unassigned tasks and per-owner open workload from an authorised project aggregate. It is deterministic, time-injected for repeatable tests, and read-only. It does not send reminders, create calendar events, reassign work or make professional decisions. Those require separate authenticated, permissioned runtime workflows.

## Authorised project queue access

The D1 project application service exposes the queue through `readWorkQueue`. It resolves the project from encrypted storage, resolves the actor's workspace authority server-side, and requires the explicit `project.read` grant before returning the projection. The clock is server-supplied. The response is a narrow project summary plus work-queue projection; it does not return the aggregate, evidence records, storage references, financial data, governance records or internal event fingerprints. An absent or denied grant fails closed. This remains a read path only: it cannot update tasks, notify team members or schedule external events.

## Delivery calendar projection

The application service exposes `readScheduleCalendar` under the same server-resolved `project.read` authority check as the work queue. It projects open work-item due dates into timezone-aware local date keys while preserving the original absolute timestamp. Date windows support bounded views; overdue and unscheduled open work are counted explicitly. Completed and cancelled work is not shown as upcoming delivery. These are work deadlines, not meetings, invitations or external calendar events. No reminder, notification or external calendar write is performed.

## Consent-scoped reminders and durable outbox

Project reminders now have a separate actor-scoped preference record and a durable D1 outbox. Enabling reminders requires the actor's explicit consent and the dedicated `project.reminder.manage` permission. The preference stores only the project/actor scope, WhatsApp channel selection, timezone, bounded lead-time offsets and consent/revocation timestamps; it does not store phone numbers or message bodies. Disabling reminders revokes the active preference and cancels pending reminders for that actor and project.

The pure planner creates reminders only for open work assigned to the consenting actor. It skips closed, unassigned and past-due work. If reconciliation runs late but the task deadline is still upcoming, a missed lead-time reminder remains due and is queued immediately rather than silently lost. Stable deduplication keys include the project, work item, recipient, due timestamp and lead time, so a changed deadline produces a new plan while duplicate reconciliation does not create duplicate rows. Stale pending entries are cancelled during reconciliation.

The outbox has explicit PENDING, CLAIMED, SENT, UNCERTAIN, FAILED and CANCELLED states. A due reminder is claimed atomically with a lease. An expired lease becomes UNCERTAIN rather than being automatically retried, because the previous delivery may have succeeded even if its receipt was lost. Only a claimed row can be marked sent or uncertain. System queue methods require the configured server-side system actor.

**Delivery boundary:** this implements consent, planning, durable idempotency, claiming and outcome recording. It does not yet connect a WhatsApp sender or send any notification. The five-minute Worker cron only reconciles D1 outbox records; no user is messaged by this code. A deterministic last-moment dispatch guard rechecks the current project, task status, assignment, consent, due timestamp and reminder identity; the sender must additionally re-authorize current project.read permission for an escalation recipient immediately before sending; uncertain outcomes require reconciliation rather than blind retry.

### Explicit overdue escalation

The project owner can manage their own project reminder preferences through project ownership; other team members require explicit delegated grants. An escalation is distinct from an ordinary assignee reminder. A project actor must separately opt in to receive escalations and must hold `project.read` as well as `project.reminder.manage` when configuring that preference. The planner does not infer a manager, supervisor or escalation recipient from titles or reporting lines. Only an explicitly opted-in actor can receive the escalation projection. The current policy schedules an escalation 24 hours after an open work item becomes overdue. Paused, proposed, closing, completed and cancelled projects do not generate reminders or escalations. The escalation is a work-status notification candidate, not a professional judgement or automatic disciplinary action.

### Scheduled reconciliation

The existing five-minute Worker cron now runs a bounded reminder-reconciliation page after WhatsApp inbound recovery. It walks active project IDs through a durable compare-and-swap cursor, processing at most 50 projects per invocation. A failed project does not advance the cursor, so the page is safely retried; stable outbox keys make successful projects idempotent when a page is replayed. Once the end of the active-project list is reached, the cursor resets for the next cycle. This scheduled path only prepares and cancels D1 outbox rows. It does not claim or send them, and it does not contact any user.

### One-attempt WhatsApp delivery contract — not yet connected

A separate, tested delivery boundary has now been added in `projectReminderDelivery.js`. It accepts only an already-claimed reminder and requires injected trusted services for fresh D1-backed preflight validation, actor-to-WhatsApp identity resolution, escalation authority, message formatting, provider delivery and durable receipt recording.

Before a provider call it requires a verified, active, actor-matched WhatsApp identity. It repeats the project/task/assignment/consent validation and identity resolution immediately before sending, and rejects a changed identity version or address. Escalations additionally require the recipient's current explicit escalation consent and a fresh project-read authority check. Recipient addresses are passed in memory to the provider adapter; they are not written to the reminder preference or outbox by this contract.

A provider response without a message ID, a network timeout, or a failure to persist the delivery receipt is treated as uncertain. The dispatcher never automatically retries an ambiguous send. Focused tests cover consent revocation, assignment changes, identity changes, escalation authority, missing receipts and ambiguous provider outcomes.

**This is a delivery contract, not a live sender.** It is deliberately not wired into the Worker or scheduled cron. There is not yet a verified provider-specific actor identity resolver and production WhatsApp delivery adapter for project reminders. No project reminder has been sent by this feature. Production delivery remains disabled until those dependencies are implemented, independently tested and wired with current-permission checks.

### Verified WhatsApp recipient proof and safe delivery release

A provider-authenticated inbound event can now be marked as identity proof only while its exact Worker claim token is current. Legacy inbound records default to unverified. Recipient resolution is deliberately narrow: it accepts only an exact canonical phone-digit actor ID matched to a recently completed, identity-verified Green-API direct-chat event. It does not infer a country code, search a contact book, map candidate records, or use a different person's number. Proof expires after 90 days. Meta webhook proof is recorded but is not eligible for this sender because the existing Meta outbound transport is not a real provider adapter.

The Green-API reminder sender accepts only direct-chat addresses and returns the provider message ID. Green-API does not expose an idempotency-key contract through this adapter; a timeout or missing receipt is therefore quarantined as UNCERTAIN and is never automatically resent.

Known pre-send failures are distinguished from ambiguous delivery. If consent, current project/task state, authority or recipient proof is unavailable, no provider call has happened: the claimed row is safely released to PENDING with a bounded five-minute delay. The normal reconciliation cycle can cancel stale work or retry after identity/authority becomes available. Only outcomes after the provider call, or a failure to persist its receipt, enter UNCERTAIN.

**Still not enabled in the Worker:** this identity resolver and provider sender are tested components, not a production dispatch path. Project actor IDs must match the verified canonical phone identity; opaque actor IDs require a separate explicit account-linking workflow before they can receive WhatsApp reminders. No project reminders are sent until the full runtime composition and actor-linking path are implemented and reviewed.

A bounded callable runner now composes the D1 application service, verified-recipient resolver and Green-API sender. It claims a limited number of due reminders, performs fresh preflight checks against the encrypted project aggregate and exact CLAIMED outbox row, rechecks escalation access, sends a minimal message, and persists the provider receipt. It stops the page on an ambiguous provider outcome. The runner is callable by a trusted server composition but is not registered in the Worker cron or exposed as a user endpoint.

### Explicit internal-actor to WhatsApp account linking

Opaque internal actor IDs are no longer treated as phone numbers. A project owner, or a team member with explicit `project.reminder.manage`, can issue a short-lived one-time invitation only for an actor who owns or is assigned work in that project. The inviter must share the generated high-entropy code privately with that person. mrAI does not send an unsolicited message to an unverified number.

The invitee redeems the code by sending it from their own authenticated Green-API WhatsApp direct chat. Redemption requires the exact current Worker inbound claim token and an inbound event marked `identity_verified=1`; group chats, stale claims, unverified events and expired codes fail closed. The link stores a reference to the verified inbound event rather than copying the phone number into the account-link table. Delivery resolves the actor ID through that link and the completed provider event. A linked actor can revoke their own link. Project managers cannot revoke another person's global identity binding; they must instead change that person's project assignment or reminder consent. Revocation also cancels open invitations.

The invitation/redeem/revoke primitives are implemented in the D1 identity store and project application service. **The natural-language WhatsApp command flow for issuing and redeeming codes is not yet wired**, so the feature is not user-operable end-to-end. The reminder delivery runner remains unregistered in the Worker schedule. Identity proof is refreshed by a new explicit link; old links stop resolving when the underlying verified inbound proof exceeds its 90-day freshness window.

### WhatsApp account linking, scheduled delivery and provider receipts

Core now classifies WhatsApp account-link, unlink and project reminder-status requests as dedicated intents. The Worker executes only a single high-confidence validated intent bound to the authenticated inbound event claim. A one-time invitation is issued only for an existing project actor (owner or assigned work-item owner), by the project owner or a delegated actor with the required permission. The invitee redeems the 96-bit code from their own authenticated Green-API direct chat. Code plaintext is excluded from interpretation debug history; redemption confirmations never echo the code. Self-unlink is supported. Meta webhook account linking is not enabled by this flow.

The five-minute Worker schedule now runs a bounded reminder delivery page after successful reconciliation, but only when Green-API send credentials and a strong webhook bearer secret are configured. It sends only previously consented reminders to actors with a fresh verified account link. Fresh project/task/assignment/consent checks and escalation read-authority checks run immediately before sending. Green-API has no idempotency-key contract; ambiguous outcomes remain UNCERTAIN and are never automatically resent.

Green-API `outgoingMessageStatus` callbacks are accepted only when the webhook is authenticated, `sendByApi=true`, and the provider message ID matches an mrAI reminder. The outbox distinguishes provider acceptance from SENT, DELIVERED, READ and delivery failure states. Receipt events are deduplicated; out-of-order failure callbacks cannot downgrade a confirmed DELIVERED or READ status. Raw provider descriptions and contact addresses are not persisted. Delivery/read status is a provider report, not proof that a human understood or acted on the message.

Project owners and authorised project readers can request an aggregate reminder-status view. It exposes counts, reminder types, delivery states and timestamps only—not phone numbers, message bodies or provider descriptions.

Operational prerequisites remain: the Green-API instance must have outgoing status webhooks enabled in its settings. If webhook authentication or sender identity proof is unavailable, account linking and delivery fail closed. These changes are code on the draft branch only; no production deployment or external Green-API setting change has been made.
