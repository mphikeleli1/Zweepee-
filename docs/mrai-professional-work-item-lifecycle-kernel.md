# Professional work-item lifecycle kernel

## Purpose

`src/core/planning/professionalWorkItemKernel.js` provides a deterministic domain contract for work items inside profession-specific workspaces. It binds each item to a registered professional profile and one of that profile's declared workstreams.

## Lifecycle

- `DRAFT`: created with an accountable owner and creator.
- `READY`: ready for work to begin.
- `IN_PROGRESS`: owned work is underway.
- `BLOCKED`: work cannot proceed until a blocker is resolved.
- `IN_REVIEW`: entered only through an explicit review request naming a different reviewer.
- `ACCEPTED`: only after that named reviewer records an approval; acceptance is a separate transition.
- `CANCELLED`: closed without acceptance.

The transition table is explicit. Terminal states cannot be reopened through this kernel.

## Evidence and review

Evidence is represented by a bounded reference, purpose, recording actor and timestamp. The kernel does not ingest evidence bytes, verify the referenced object, or mark evidence as verified. Duplicate evidence identifiers are rejected.

Review requires at least one evidence reference and a reviewer distinct from the requester. Only the named reviewer can record an approval or request changes. Acceptance is a separate action and cannot be performed by the reviewer who approved the work.

Every domain mutation returns a new immutable aggregate version and appends an ordered event. The event list is an application-level audit trail, not a cryptographic ledger.

## Explicit non-claims and production prerequisites

This is a pure, storage-agnostic domain kernel. It is not yet wired into the WhatsApp Worker, a durable D1 repository, a team workspace UI or a provider integration. It does not authenticate actors or enforce resource-level permissions. Production use requires:

1. Durable, transactional persistence and concurrency/version checks.
2. Authenticated actor identity and workspace/project membership checks on every command.
3. Resource- and data-class-level authorisation before reading or mutating records.
4. Action-specific approval, idempotency and reconciliation for consequential external actions.
5. Evidence-reference resolution, malware/content handling and retention controls in the storage layer.
6. Recovery, replay, notification, escalation and end-to-end tests across WhatsApp interruptions and retries.

The kernel performs no external actions and provides no regulated professional advice or sign-off.
