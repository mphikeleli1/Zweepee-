# Project evidence and procurement controls

Status: implemented as provider-neutral domain commands and tests on the Core 2.0 development branch. This is not a production procurement service or document-management integration.

## Evidence register

`EVIDENCE_REGISTER` records an opaque storage reference, SHA-256 digest, title, evidence kind, classification and optional linked work item. The command stores metadata in the encrypted project aggregate.

The command does not upload, download, share, scan, sign, certify or independently verify a file. The digest is supplied by the trusted caller and must be computed against the actual stored bytes by a future storage adapter. Public URLs are rejected as storage references. Project responses now redact CONFIDENTIAL and RESTRICTED evidence metadata unless the caller has the separate `project.evidence.read.confidential` or `project.evidence.read.restricted` grant. Internal event fingerprints are never returned in read responses. The general `project.read` grant does not expose risk/issue registers, governance decisions/change requests, resource allocations, budgets/costs or procurement records. Those require their own `project.risk.read`, `project.governance.read`, `project.resource.read`, `project.finance.read` and `project.procurement.read` grants respectively.

## Procurement lifecycle foundation

- `PROCUREMENT_REQUEST_CREATE` creates a draft requirement, quantity, specification, optional budget-line link and required-by date.
- `PROCUREMENT_BID_RECORD` records a supplier reference, amount, currency and mandatory registered evidence reference.
- `PROCUREMENT_AWARD_PROPOSE` creates a proposal only after the application supplies a valid action-specific approval verifier for `project.procurement.award`.

No command contacts suppliers, issues an RFQ, evaluates statutory tender compliance, signs a contract, creates a purchase order, commits funds, pays a supplier or confirms delivery. Those require separately authorised adapters, verified identities, policy checks, one-time approvals and reconciliation. The project application service now accepts an optional verifier injected only by trusted server composition; it passes actor, workspace, organisation, project, action, approval reference and expected project version to that verifier. A missing or rejecting verifier fails closed. The Worker/runtime is not yet wired to consume the Core approval ledger for these project commands, so schedule baselines and award proposals remain unavailable through the application service until that composition is completed.

## Authority and compatibility

Each command maps to a distinct project permission. Existing project records receive empty defaults for the newly introduced collections, so older encrypted aggregates remain readable. The D1 application service supports a trusted approval-verifier injection point but the Worker/runtime does not yet connect it to the single-use Core approval ledger. The organisation store also does not automatically provision the new project/evidence/procurement grants; operational access therefore requires explicit grants and remains fail-closed by default. Resource assignments additionally require the target person to have an active membership in the project’s resolved organisation; a display name or arbitrary actor ID is not enough. Cross-project capacity calendars and organisation-wide workload balancing are still future work.

## Next engineering gates

1. Add secure R2 evidence storage with content hashing, malware scanning, immutable version references and scoped reads.
2. Add workspace membership and classification-aware access checks for evidence retrieval and sharing.
3. Integrate the approval ledger with actor, workspace, project, action, supplier, amount, currency, quote version, expiry and one-time consumption.
4. Add deterministic procurement policies: competition thresholds, conflict declarations, supplier onboarding and audit requirements, configured by jurisdiction and organisation.
5. Add supplier communication adapters only after explicit per-channel permission and send approval.
6. Add purchase-order, delivery, invoice and accounting reconciliation as separate state machines; never infer payment or receipt from a user message.

This increment is a safe domain foundation, not a claim that procurement or document management is live.

## Authoritative project approval ledger integration

- Project baseline and procurement-award approvals now use the isolated Core 2.0 D1 single-use approval ledger by default; the previous verifier hook remains available only as a trusted server-composition override.
- `issueApproval` checks active organisation authority, exact action/command pairing and the current project version, then creates a PENDING approval bound to actor, workspace, project, action, complete command payload and version. It does not itself approve or execute anything.
- The application must present the exact command preview and obtain the user's explicit action-specific confirmation before applying the command. Applying it atomically consumes the matching pending approval; replay, changed payload, different actor/project/action or stale version is rejected.
- Approval consumption and project persistence are separate D1 operations. If project compare-and-swap fails after consumption, the result is explicitly non-retryable and requires reconciliation; mrAI must not silently issue a replacement approval or retry the side effect.
- This closes the project application-service verifier gap, but does not make procurement execution live. Supplier communications, RFQs, contract/PO creation, fund commitment, payment and delivery confirmation remain outside the implemented workflow.

## Private evidence object storage adapter

- Added a provider-neutral project evidence adapter for a private Cloudflare R2-compatible bucket. It encrypts uploaded bytes with AES-GCM using a key derived separately from the Core record-encryption key domain, and authenticates actor, workspace, project, evidence ID and classification as additional authenticated data.
- Uploads are limited to 20 MiB and an explicit MIME allowlist. The adapter checks PDF, JPEG, PNG and WebP signatures and validates UTF-8 text before accepting declared text/plain or CSV. It rejects declared MIME mismatches and currently rejects OOXML office files until a package-aware validator is added. This is basic type validation, not malware scanning or content sanitisation. Object IDs are generated server-side; writes are create-only to prevent accidental overwrite. No public URL is issued.
- Retrieval requires the caller to supply the expected SHA-256 digest and exact identity/classification from authorized project metadata. Metadata mismatch, decryption failure or digest mismatch fails closed.
- The adapter is tested with a bucket mock but is **not yet wired to the Worker, upload intake, project application service, or a configured R2 binding**. The caller must authorize the requested evidence classification before invoking retrieval. Evidence metadata registration remains a separate project command; a storage write alone does not mark a deliverable complete.
- Operational rollout still requires a private R2 bucket binding, secret provisioning/rotation, authorization-enforced application endpoints, malware scanning and quarantine, retention/deletion rules, audit events and end-to-end tests. Until then, do not claim project file uploads or downloads are live.
- The D1 project application service now exposes `readEvidence({actorId, projectId, evidenceId})`. It resolves the project from authoritative storage, checks active organisation authority for `project.read`, then enforces the separate confidential/restricted evidence grants. The caller cannot supply a storage key or override classification. The method is available only when a private evidence bucket is supplied at trusted service composition.
- This is an application-service retrieval path, not yet a WhatsApp attachment workflow or public upload endpoint. It does not issue a public URL. The Worker still needs trusted composition and a user-facing upload/download flow.


## Durable evidence lifecycle ledger

- Added migration `0070_core_v2_project_evidence_lifecycle.sql` and `createD1ProjectEvidenceLedger` for durable, versioned evidence state.
- The allowed lifecycle is `INITIATED → QUARANTINED → SCANNING → AVAILABLE`; scanner failures may return to `QUARANTINED`, and unsafe or unscannable content is `REJECTED`. Available or rejected objects may move through `DELETE_PENDING → DELETED`.
- Availability requires a clean scan result, a named scanner provider, an opaque final storage reference, SHA-256 digest, detected content type and byte length. A direct transition from INITIATED to AVAILABLE is rejected.
- Every transition uses an expected-version compare-and-swap. Cross-project/workspace lookups are scoped, and the ledger does not expose public URLs or accept a caller-supplied storage key for reads.
- This is lifecycle persistence and state validation only. It does not yet perform quarantine uploads, call a malware scanner, promote objects between R2 buckets, register an AVAILABLE record into the encrypted project aggregate, enforce retention schedules, or delete R2 objects. Those steps need a trusted orchestrator with retry/reconciliation and audit logging before any user-facing upload flow is enabled.
- The lifecycle ledger is covered by focused tests; CI for the latest branch head is pending.


## Quarantine and scan orchestration foundation

- Added `createProjectEvidenceIntake`: a trusted server-side orchestrator that creates a D1 lifecycle record, writes encrypted bytes to a separately configured quarantine storage adapter, transitions through QUARANTINED and SCANNING, reads the staged bytes back with integrity verification, and invokes an injected malware scanner.
- Only a scanner response explicitly marked clean, with a non-empty provider identity, permits encrypted promotion into the final private evidence bucket and transition to AVAILABLE. Malicious, unavailable, ambiguous or failed scans never become available.
- The orchestrator compares the promoted object's digest, length and detected content type with the quarantined object before final registration. Lifecycle transitions remain version-checked.
- The D1 ledger now rejects unexpected transition fields so callers cannot alter owner, workspace, project or classification metadata through a state transition.
- This is an integration-ready foundation, not a live upload service: no quarantine/final R2 bindings, malware-scanning provider, WhatsApp attachment handler, project aggregate registration, audit event pipeline, retention worker or orphan-object reconciler has been configured. A failure after final-object promotion but before D1 AVAILABLE persistence is explicitly reported as uncertain and requires reconciliation; it is not silently retried or declared successful.
- The scanner adapter must be selected and configured by trusted server composition. No scanner vendor or successful malware scanning is claimed at this stage.


### Intake hardening follow-up

- Intake now requires a trusted authorization callback and denies the upload before creating any evidence record when `project.evidence.upload` is not granted.
- File signatures are checked against the claimed content type before storage; unsupported, spoofed or malformed content is rejected. The storage adapter independently repeats content-type detection.
- Quarantine readback is checked for byte length, type and SHA-256 before the scanner receives the bytes.
- After encrypted promotion, the final object is read back and its type, length and digest are checked again before the D1 state may become AVAILABLE.
- The authorization callback, scanner and both storage adapters must be injected by trusted server composition. No WhatsApp caller can select them.
- Remaining gaps: this intake module is not yet composed into the D1 application service or Worker; no scanner provider or R2 buckets are configured; no durable audit outbox, retention/deletion worker, object-orphan reconciler, evidence aggregate registration, or WhatsApp attachment flow exists. Do not enable user-facing uploads until those are complete.


### Durable lifecycle audit

- Migration `0071_core_v2_project_evidence_audit.sql` adds a scoped append-only event table. Each evidence version has one deterministic event identity (`evidenceId:version`), allowing exact retries while rejecting conflicting event reuse.
- The D1 evidence ledger can be composed with the audit store. When enabled, record creation and each accepted lifecycle transition append an event containing actor, prior/new state, version, reason code and timestamp.
- If the audit append cannot be confirmed after a metadata write, the ledger returns `PROJECT_EVIDENCE_AUDIT_UNCERTAIN`; it does not report success. The evidence record may already have advanced, so an operator/reconciliation process must inspect it.
- The audit store is implemented and tested, but production composition, audit-read authorization/API, integrity monitoring and automated reconciliation are still outstanding. Do not claim a complete audit/recovery pipeline yet.


### Project aggregate registration boundary

- The D1 application service now exposes `registerAvailableEvidence`. It resolves the evidence row from the trusted lifecycle ledger using the project/workspace scope and refuses anything not in `AVAILABLE`.
- Only then does it build the typed `EVIDENCE_REGISTER` project command, using the ledger's storage reference, digest and classification. The caller cannot supply or substitute a storage reference.
- Normal project authority checks still govern `project.evidence.register`; the project aggregate's version check and command idempotency remain in force.
- Project read projections now omit internal storage references. Actual evidence retrieval continues through the classification-aware read service.
- This is a registration bridge, not a complete upload workflow: the intake orchestrator still needs trusted Worker composition, separate private quarantine/final R2 bindings, a real scanner, durable recovery and WhatsApp attachment handling.


### Authorized deletion and bounded recovery

- Storage adapters expose identity-scoped deletion. Before deleting an R2 object they verify its evidence, project, workspace, classification and original uploader metadata; an absent object is treated as an idempotent success.
- Evidence may enter `DELETE_PENDING` from any nonterminal intake state. The deletion coordinator requires the explicit `project.evidence.delete` permission and records the lifecycle transition through the audited D1 ledger.
- Both quarantine and final objects are deleted. If either deletion fails, the record remains `DELETE_PENDING`; retry safely rechecks both objects. After storage deletion, a required aggregate-unlink callback removes the project reference under the normal `project.evidence.delete` authority check. If unlink fails, the ledger remains `DELETE_PENDING`; retry repeats the idempotent object deletion and safely retries unlink. Only after aggregate unlink succeeds does the ledger transition to `DELETED` and clear storage references and content metadata.
- A bounded ledger query and recovery method process at most 200 pending deletions per call. The scheduled Worker must supply a trusted system actor whose authority callback grants only the required deletion permission.
- The coordinator now requires a recoverable aggregate-unlink callback and will not mark an item `DELETED` until the project reference is removed. The D1 application service exposes `finalizePendingEvidenceDeletion`, which only acts while the ledger is `DELETE_PENDING`, applies the dedicated `EVIDENCE_UNREGISTER` command under normal project authority, and treats an already-absent reference as an idempotent success. The server composition must pass this method as the coordinator callback.
- Retention periods, legal holds, immutable audit retention, and verified backup/purge policies still require explicit policy decisions. No automatic retention policy is assumed.



### Evidence lifecycle actor attribution and transition failures

- The intake orchestrator now requires a trusted `systemActorId` from server composition. Automated transitions after upload initiation are attributed to that system actor, rather than incorrectly attributing scanner, quarantine, promotion or recovery work to the uploading user.
- The initial evidence record still identifies the actual uploader as owner/creator. System attribution applies only to automated lifecycle transitions.
- Intake now checks transition results before proceeding. If rejection or recovery-state persistence cannot be confirmed, it returns an explicit uncertain, non-retry-safe outcome instead of presenting a normal upload failure or retryable result that could conceal an inconsistent ledger state.
- This remains a composition requirement: no production system actor has been configured because the intake service is not yet wired into the Worker. Do not enable uploads until the trusted actor, scanner, storage, audit store and recovery path are composed and tested together.


- Deletion now converts storage-adapter exceptions, D1 read failures, D1 transition exceptions and aggregate-unlink failures into explicit retryable/uncertain results. It does not let an exception masquerade as successful deletion or clear ledger metadata prematurely. Regression tests cover storage and ledger outages.


### Evidence audit read access

- The D1 application service now exposes scoped evidence lifecycle history. It requires both `project.read` and organisation-level `audit.read`, validates the actor/project/evidence scope and bounds the query to 500 events.
- The API returns lifecycle metadata only; it does not expose storage references or evidence contents. The owner receives `audit.read` by default in the existing organisation authority model. Delegated audit access requires an explicit grant.
- This is a service-layer read boundary, not yet a WhatsApp/user-facing audit experience or a production Worker route.


- Intake now catches D1 create/transition exceptions and validates the complete versioned transition result before proceeding to the next external side effect. An uncertain database response is surfaced as an explicit non-retry-safe uncertainty instead of allowing the pipeline to continue on an assumed state. Regression tests cover D1 create and transition timeouts.


### Evidence lifecycle composition

- `createProjectEvidenceRuntime` is now the dependency-injected composition root for the D1 audit/ledger, encrypted quarantine/final R2 adapters, trusted scanner, upload/delete authorization callbacks, aggregate unlink and bounded recovery operations.
- It refuses to construct without explicit private bucket bindings (including delete support), a dedicated encryption secret, a trusted scanner, both authorization callbacks, a project application service and a system actor ID.
- This is a tested composition boundary, not a production Worker route. `src/worker.js` does not instantiate it; no scanner provider, dedicated quarantine R2 binding, project evidence key, cron recovery binding or WhatsApp attachment handler has been configured. User-facing evidence upload remains disabled until those are supplied and reviewed.

- Upload and deletion permission checks are now resolved inside the D1 project application service. The actor cannot supply an organisation/business scope: the service loads the project, verifies its workspace, resolves the trusted workspace-to-authority context, and checks only the specific `project.evidence.upload` or `project.evidence.delete` permission. The evidence runtime uses these central checks for both operations.


### Atomic lifecycle audit

- Evidence ledger creation and every lifecycle transition now prepare the matching append-only audit insert and execute both statements in one D1 `batch()` transaction when using the production D1 audit store. The audit insert uses a uniqueness constraint and a plain `INSERT`, so a duplicate/conflicting event aborts the transaction rather than allowing state to advance without its audit event.
- The ledger fails closed if the production audit store is present but D1 transactional batching is unavailable. The legacy append callback remains only for isolated test/adapter compatibility; production composition uses the D1 audit store's transactional statement preparation.
- Regression coverage simulates audit-write failure during both creation and transition and verifies that neither the evidence state nor its event advances independently.

- Automated deletion recovery now has a separate trusted system-actor path. It verifies the configured system actor and exact pending evidence/project/workspace scope; it does not pretend the system worker is an ordinary organisation member. Only the fixed `EVIDENCE_UNREGISTER` command is permitted through this internal path, and normal user deletion still requires the explicit `project.evidence.delete` grant. The runtime requires the recovery authorizer callback; recovery is not exposed as a public route.


### Audit atomicity and trusted deletion identity

- Evidence state and its append-only lifecycle event must be committed in the same D1 batch. The ledger now rejects append-only audit adapters that cannot provide a prepared statement and D1 batch; it never falls back to a state-first/audit-later write. Transition batch exceptions return an explicit uncertain result and do not report success.
- A user deletion request is authorised as the requesting actor, but the internal project aggregate unlink is executed using the configured system actor. The runtime now requires a valid system actor identity and binds aggregate unlink to it; bounded recovery separately verifies that same system identity and pending ledger state.


### Durable project registration recovery

- The evidence ledger now persists the intended project-registration title, kind and optional work-item link before any file bytes are staged. Registration starts as `PENDING`; older rows default to `NOT_REQUIRED` and are not silently reinterpreted.
- Only clean, `AVAILABLE` records enter the bounded registration-recovery query. The retry reuses the original uploader identity and original registration intent; the application service rechecks current `project.read` and `project.evidence.register` authority before changing the project aggregate. The recovery worker does not grant permissions or bypass a revoked grant.
- After the aggregate command succeeds, the ledger marks registration `REGISTERED`. If that final marker write is uncertain, the next retry is safe: the application service recognises an exact matching aggregate record as an idempotent duplicate, rechecks authority, and the ledger marker can then be completed.
- Registration metadata and status are persisted in migration `0072_core_v2_project_evidence_registration_recovery.sql`. This provides a durable bounded recovery surface, not a configured scheduled Worker job. The evidence runtime is still not instantiated by the production Worker; user-facing uploads remain disabled.


### Read-only evidence consistency inspection

- The evidence ledger now exposes a project/workspace-scoped listing capped at 200 records and reports when the result is truncated.
- The application service exposes `inspectEvidenceConsistency`, requiring `project.read`, `audit.read`, and read authority for both CONFIDENTIAL and RESTRICTED evidence. This avoids leaking the existence or count of records the caller cannot inspect. It compares project references with lifecycle ledger identity/status/digest/classification checks each event's evidence/project/workspace identity, version sequence and permitted lifecycle transition, and compares the final event state with the current ledger state.
- Results contain evidence IDs and discrepancy codes only. They do not expose storage references, file contents or confidential evidence payloads.
- The inspection is read-only: it does not repair, delete, re-register or otherwise mutate evidence. A truncated inspection is explicitly marked incomplete; operators must not treat it as a full-project clearance.
- This is a service-layer diagnostic, not a scheduled reconciliation job or user-facing Worker route. It does not make evidence upload live.
