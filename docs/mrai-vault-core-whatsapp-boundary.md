# mrAI Vault: Core 2.0 WhatsApp integration boundary

## Status

**DESIGN / IMPLEMENTATION GATE ONLY — NOT ENABLED**

The encrypted Vault store and private R2 binding are repository foundations. They are not a production WhatsApp document service. This document defines the safe integration boundary and release gates. It deliberately does not register an executable Vault capability or add WhatsApp upload/download routes.

## Verified repository constraints

- `src/vault/encryptedVaultStore.js` requires a D1 binding, an R2 bucket, and a dedicated `VAULT_DATA_ENCRYPTION_KEY` of at least 32 characters. It encrypts file bytes and metadata with AES-GCM and scopes lookup using an HMAC-derived owner key.
- The Vault store accepts the authenticated actor ID as an argument. Callers must never take this value from model output, message text, document metadata, or a client-supplied owner field.
- The Core runtime in `src/core/runtime.js` is not imported by the production Worker. Registering an adapter in that runtime alone would not create a live WhatsApp feature.
- `src/core/journeys/d1JourneyStore.js`, `src/core/tasks/d1TaskStore.js`, and `src/core/policy/d1ApprovalStore.js` now encrypt complete `record_json` records with AES-GCM using a dedicated `CORE_STATE_ENCRYPTION_KEY`; the table columns retain only indexed ownership/routing/lifecycle fields. The runtime refuses to compose without a key of at least 32 characters. Existing plaintext rows are not silently accepted by these readers and require a controlled migration/reconciliation plan.
- `src/core/orchestration/d1InboundEventStore.js` now encrypts inbound message text, typed payloads, and prepared/completed/recovery result JSON using the same dedicated Core key, with field-specific authenticated context. Indexed provider/event/actor/hash and lifecycle columns remain queryable. Existing plaintext inbound-event rows are not silently accepted by the encrypted reader and require a controlled migration/reconciliation plan.
- The Core runtime currently derives executable capability availability from registered adapters. A catalogue entry is not evidence that a capability is live.
- The private R2 bucket is provisioned by a separate manual workflow. Its declaration in `wrangler.json` is not proof that the bucket exists.
- Existing `RESUMES_KV` CV storage is a separate legacy path and is not made encrypted by the new Vault.
- **Scope warning:** this Core encryption work does not encrypt the existing employment journey table (`mrai_journey_state.state_json`), WhatsApp session KV records, or the personal-agent Durable Object passport. Those are separate legacy persistence paths and need their own audit and remediation before claiming mrAI user data is encrypted end-to-end.

## Required architecture

### Identity and authority

1. The Worker must derive the actor from the authenticated WhatsApp provider sender after webhook authentication and inbound-event validation.
2. The actor ID passed to the Vault store must be the server-resolved canonical actor identity. Model-generated entities and user-supplied phone numbers are never identity authorities.
3. A guardian and each learner must have distinct owner-scoped records. A guardian may act for a learner only after the education domain confirms the guardian relationship, authority, and recorded consent for that exact learner and action.
4. A document must not be copied between a guardian's Vault and a learner's Vault implicitly.

### Core intent and deterministic execution

1. All free-text requests must enter through the sole Core 2.0 interpretation gate. The model may classify intent and extract bounded fields only.
2. The validated canonical intent selects a registered capability. No raw-text phrase routing or legacy session fallback may initiate a Vault operation.
3. The deterministic Vault adapter validates the task, operation, actor, item identifier, and state transition. It must not accept an arbitrary owner identifier or R2 object key.
4. The adapter remains unregistered and the capability remains disabled until all release gates below pass.
5. No Core journey, task, approval, inbound-event, KV, or Durable Object record may contain document bytes, extracted document text, identity numbers, filenames, or descriptions unless that storage path has separately been encrypted and reviewed.

### Operation contracts

| Operation | Required boundary |
|---|---|
| Upload | Accept only an authenticated WhatsApp document attachment; enforce the Vault store's 10 MiB limit, allowlisted extension/MIME/signature checks, and bounded streaming before buffering. Derive owner server-side. Return an opaque item ID only after both R2 and D1 writes succeed. |
| List | Query by authenticated owner only. Return a minimal, safe display projection. Do not expose object keys, ciphertext, internal owner keys, or sensitive document descriptions. |
| Retrieve | Resolve an opaque item ID through the owner-scoped D1 lookup. Never accept an object key or arbitrary URL. Decrypt only in memory and deliver through a private, short-lived, authenticated transport response. Do not create a public R2 object or reusable public URL. |
| Delete | Show a minimal preview and request an action-specific, one-use approval bound to actor, exact item ID, exact operation, item version/hash, and a short expiry. Consume approval atomically before deletion. Reject replay, expired approval, changed item, or actor mismatch. |
| Reconcile | Handle partial R2/D1 failure idempotently. Never claim upload or deletion succeeded without durable evidence. Preserve a safe recovery record containing opaque identifiers only. |

### Approval rules

- A generic YES or approval from another workflow must never authorize a Vault action.
- The approval record must bind the actor, capability, operation, item ID, immutable preview hash, and expiry.
- The approval must be one-use and atomically consumed.
- Delete must be explicitly confirmed after the exact item is identified.
- Upload must not be approved based only on a model-generated filename or category; attachment evidence and content validation are mandatory.
- Retrieval must be owner-authorized and must not rely on a prior approval for a different document.

## Release gates — all required

1. **Core persistence confidentiality:** journey, task, approval, and inbound-event payloads now use authenticated encryption with `CORE_STATE_ENCRYPTION_KEY`. Still outstanding: define key versioning/rotation; migrate or safely retire pre-existing plaintext Core rows; review residual indexed metadata (including message hashes); prove all protected fields are absent from D1 plaintext. This does not cover legacy employment journey, WhatsApp session KV, or Durable Object passport storage.
2. **Production Core integration:** wire Core 2.0 into the authenticated production Worker inbound path, with one universal intent gate and no legacy phrase-routing fallback for Vault operations. Prove this with integration tests and production-path audit.
3. **Actor binding:** tests prove sender A cannot list, retrieve, or delete sender B's item, including forged model entities and replayed events.
4. **Infrastructure:** manually provision and verify the private R2 bucket; securely provision `VAULT_DATA_ENCRYPTION_KEY` and any separate Core-state key. Never commit secrets or print them in workflow logs.
5. **Attachment pipeline:** verify provider media download authentication, bounded streaming, file signatures, MIME/extension agreement, malware/content scanning strategy, timeout limits, and safe failure cleanup.
6. **Private delivery:** implement and test authenticated document delivery with correct content type and safe content disposition; no public bucket access or long-lived links.
7. **Approval/replay:** test action-specific binding, expiry, one-use consumption, duplicate webhook delivery, changed preview, wrong actor, and concurrent attempts.
8. **Operational recovery:** test R2 put followed by D1 failure, missing R2 object, corrupt ciphertext, unavailable encryption key, deletion failure, and retry reconciliation.
9. **Privacy and retention:** define deletion/retention for Vault metadata, R2 objects, audit events, backups, and provider media caches. Logs must contain no file content, filenames, identity data, or extracted text.
10. **Independent review and release:** security review, complete tests, Worker dry-run, and explicit production deployment approval.

## Required test matrix

- Correct owner can upload, list, retrieve, and delete their own supported file.
- Wrong owner cannot infer item existence or access metadata, object bytes, or delete.
- Model-supplied owner IDs, phone numbers, item IDs, and object keys cannot override server identity or authorization.
- Unsupported extension, MIME mismatch, invalid signature, zero-byte file, oversized file, malformed attachment, and path-like filename are rejected.
- No bucket, no D1, missing/weak key, wrong key, corrupt ciphertext, or missing object fails closed.
- D1 insert failure after R2 upload triggers safe orphan cleanup; cleanup failure is observable without leaking document data.
- No operation can be started by a legacy phrase handler or while capability is disabled.
- Delete approval is exact-action, exact-item, exact-owner, preview-bound, expiring, and single-use.
- Replayed inbound event cannot repeat a write or bypass approval.
- User-visible response never claims success before durable store confirmation.
- Core journey and approval records contain no Vault filename, description, bytes, extracted text, or identity fields.

## Rollout sequence

1. Complete Core persistence rollout: define key rotation/versioning, reconcile historical plaintext records across all Core tables, and review indexed metadata for inference risks.
2. Complete authenticated Core 2.0 production wiring and prove the sole intent gate.
3. Implement and test the deterministic Vault adapter while feature-disabled.
4. Provision and verify R2 and secrets through protected operational workflows.
5. Complete attachment ingress and private retrieval delivery.
6. Complete adversarial authorization, approval, replay, privacy, and recovery tests.
7. Independent security review.
8. Enable only after explicit production approval.

## Explicit exclusions

- No automatic migration from `RESUMES_KV`.
- No public document URLs.
- No storing child documents under a guardian's general profile.
- No OCR or document-content extraction as part of this integration phase.
- No live WhatsApp Vault capability until every release gate passes.
