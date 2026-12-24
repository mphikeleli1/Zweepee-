# mrAI Clean Architecture

## Authority

The Core is the only authority for:
1. actor identity and task ownership;
2. durable task and journey state;
3. consent evidence and exact action approvals;
4. policy validation and execution eligibility;
5. idempotency, retries, uncertain-outcome recovery and receipts;
6. audit history and user-visible status.

Transport, interpretation models and provider adapters are untrusted ports. None may mutate task state or perform consequential actions independently.

## Ingress contract

- Free-form text and voice transcripts enter the same interpretation port. WhatsApp voice-note media is fetched by media ID, size/MIME/host/SHA-256 checked, transcribed in-memory, then submitted as a VOICE_TRANSCRIPT to that same port; raw audio is not stored in task records. Complete interpreted task context—including intent, entities, missing-information fields and clarification text—plus action-plan payloads and verified provider receipts are encrypted through the actor-scoped Vault. D1 task/plan/receipt rows retain only encrypted-object references and non-sensitive routing metadata. Every free-form interpretation requires Vault; missing Vault configuration blocks the request before interpretation rather than falling back to plaintext.
- Images and supported documents are downloaded by media ID, integrity-checked, converted to bounded Markdown in memory, then sent through the same interpretation gateway. Location enters a typed modality port and the same Core task lifecycle. Raw media bytes are not persisted.
- Authenticated buttons, lists, payment and provider callbacks may enter typed protocol ports.
- A typed event is not permission. Core must verify signature/authentication, actor, task, expected state, expiry and replay/idempotency before acting.
- There is no legacy fallback.

## Interpretation contract

The interpreter returns a proposal only: intent, CONTINUE/NEW_TASK disposition, an optional capability/action key pair, entities, missing information and a reference to the exact actor-owned task context supplied to it. A NEW_TASK classification switches the conversation's single active-task pointer with compare-and-swap and records the switch in audit history; the prior task remains preserved. Capability/action labels are lookup hints, not provider readiness or permission. The Core resolves the pair against the provider registry and may create an immutable, hashed review plan only after a provider's preparation adapter returns a valid proposal. It cannot call tools, write records, send messages or approve actions.

Core rejects malformed, ungrounded, stale or mismatched proposals and asks a safe clarification.

## Read-only provider contract

Read-only retrieval is explicitly classified as READ_ONLY in the provider capability registry. It uses a provider read port and returns source-backed results without creating an execution plan, consuming consent, or requesting approval. Consequential actions remain on the separate prepare/review/exact-approval/execute/verify path. A provider cannot change its execution mode at runtime.

## Consequential action contract

Approval must bind actor, task, action, target, canonical payload hash, state version and expiry. Approval is single-use and atomically consumed. Generic YES is never sufficient. The clean branch now contains the generic secure action-approval Flow callback: a one-use token is bound to actor, identity, task, plan, action, target, payload hash, state version and expiry; approval plus consent are committed together only while the authenticated session and task version remain valid. The published Flow and its secret/configuration are still external setup requirements.

Execution is idempotent and records an immutable attempt before calling a provider. Timeouts and ambiguous provider responses enter reconciliation; they are never reported as success without a verified receipt.

## Data and migration

The rebuild starts with a new schema and new identifiers. Existing production databases remain read-only reference sources until a separately reviewed, typed migration plan proves ownership, completeness, conflict handling and rollback. Never copy opaque session blobs as authoritative state.

## Service model

Services are capabilities and configuration over shared Core primitives. Merchant, employer, government, travel and professional integrations are provider adapters implementing one contract. Readiness is explicit: PREPARATION_ONLY, NOT_CONFIGURED, CONFIGURED, VERIFIED, UNAVAILABLE or RETIRED.

## Security

No secrets in source control. No raw document bytes or public media URLs in task records. Sensitive artifacts live in an encrypted Vault. Consent and retention are purpose-bound. Account erasure covers Core records, indexes and Vault objects subject to lawful retention.

## Delivery sequence

1. Core contracts and invariant tests.
2. Durable D1 repositories, transactional claims and audit.
3. One authenticated WhatsApp ingress and one interpretation gateway.
4. Exact consent/approval and execution/reconciliation.
5. Shared modality and provider adapter contracts.
6. One end-to-end capability proof.
7. Typed, reversible data migration and staged cutover.
8. Retire old execution paths only after parity and rollback evidence.

No production deploy, migration, cutover or deletion is authorised by this branch creation.
