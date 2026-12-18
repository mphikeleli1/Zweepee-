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
