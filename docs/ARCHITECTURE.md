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
- There is no legacy fallback, bridge, wrapper, delegated execution authority or parallel task lifecycle. When the interpreter classifies a message as NEW_TASK, the Core gateway performs a clean second interpretation pass with prior task, profile and contextual data removed; only the latest message supplies facts for the new task.

## Legacy isolation (non-negotiable)

- The clean runtime is a new implementation with its own source tree, schemas, task identifiers, repositories and authority boundaries.
- No legacy engine, router, session manager, journey orchestrator, interpreter, execution service or fallback may be imported, invoked, wrapped, renamed, delegated to or treated as an authority.
- The previous production runtime is isolated from this Core. It is not a runtime dependency, execution authority, fallback or migration shortcut. Only individually reviewed provider-only adapters and validated data may be considered for reuse.
- Legacy execution paths are forbidden from the first clean-runtime commit; there is no parity period in which the new Core calls or delegates to them.
- Automated architecture-boundary tests scan runtime source for forbidden legacy symbols, reject non-local/dynamic runtime imports, and assert the single ingress/shared natural-language route. These tests are release gates and must be extended whenever a legacy path or new runtime boundary is identified.
- A future production cutover is a separate, explicitly approved operation. Until then, the existing production system remains untouched and isolated; this does not grant its legacy components any authority inside the rebuild.

## Interpretation contract

The interpreter returns a proposal only: intent, CONTINUE/NEW_TASK disposition, an optional capability/action key pair, entities, missing information and a reference to the exact actor-owned task context supplied to it. A NEW_TASK classification switches the conversation's single active-task pointer with compare-and-swap and records the switch in audit history; the prior task remains preserved. Capability/action labels are lookup hints, not provider readiness or permission. The pure task transition also refuses to change its capability from interpreter output unless the Core supplies an exact registry-validated capability; special service branches and provider preparation are unreachable without that validation. The Core resolves the pair against the provider registry and may create an immutable, hashed review plan only after a provider's preparation adapter returns a valid proposal. It cannot call tools, write records, send messages or approve actions.

Core rejects malformed, ungrounded, stale or mismatched proposals and asks a safe clarification.

## Read-only provider contract

Read-only retrieval is explicitly classified as READ_ONLY in the provider capability registry. It uses a provider read port and returns source-backed results without creating an execution plan, consuming consent, or requesting approval. Consequential actions remain on the separate prepare/review/exact-approval/execute/verify path. A provider cannot change its execution mode at runtime.

## Consequential action contract

Approval must bind actor, authenticated channel identity, the currently active conversation task, action, target, canonical payload hash, state version and expiry. Challenge issuance and approval consumption both verify that the task remains the active task for that identity. Execution independently verifies that the approved task remains active for the actor before consuming approval and consent. Approval is single-use and atomically consumed. Generic YES is never sufficient. The clean branch now contains the generic secure action-approval Flow callback: a one-use token is bound to actor, identity, task, plan, action, target, payload hash, state version and expiry; approval plus consent are committed together only while the authenticated session and task version remain valid. The published Flow and its secret/configuration are still external setup requirements.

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
8. Cut over only to the clean runtime after all release gates and explicit approval. Legacy execution paths are never imported, wrapped, bridged or delegated to at any stage.

No production deploy, migration, cutover or deletion is authorised by this branch creation.

## Architectural locks

- Capability is authority-bearing routing state, not an AI-controlled field. Only a capability/action pair found in the Core registry may change the task capability. Unknown pairs remain untrusted interpretation context and cannot enter service-specific branches or provider preparation.
- Layer direction is enforced: the Core may depend only on Core modules; AI, provider, security, transport and Vault adapters may depend on their own layer and the Core contracts, but may not import each other. The Worker is the sole composition root.
- Runtime source imports must remain local, static and inside the clean source tree. Dynamic imports, external runtime packages and source-tree escape imports fail the architecture gate.
- Every new runtime layer, service-specific branch, provider or protocol must extend the architecture tests before it can be considered accepted.
- These are automated release gates, not a claim of absolute or unbreakable security. Production protection additionally requires reviewed configuration, secrets, D1 constraints, deployment controls and runtime validation.
