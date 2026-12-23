# Core 2.0 shared sensitive persistence design

Status: design decision plus an isolated shared cryptographic primitive and tests. Store integration, migration, runtime key configuration and production enablement are NOT implemented.

## Decision

Extend the existing Core 2.0 task and journey stores with an encrypted private-record payload while retaining a small, non-sensitive, queryable index envelope. Reuse the existing Web Crypto AES-GCM approach already present in the shared execution store and encrypted user vault. Do not create a WorkLife-specific database, vault, or persistence engine.

## Implemented foundation (not yet wired into stores)\n\n- Added `src/core/persistence/recordEncryption.js`: AES-GCM encryption with fresh 96-bit IVs, versioned key-ring selection, and authenticated additional data bound to table purpose, actor ID, record ID and schema version.\n- Added `tests/core-v2-record-encryption.test.js` for round-trip, actor/record/table/schema substitution, retained prior-key reads, unavailable keys and tampering.\n- These tests are authored but have NOT been run. The helper is not yet connected to task/journey stores or runtime configuration.\n\n## Why whole-column encryption is unsafe

The current task store uses `record_json` for more than display:
- immutable task identity comparison during duplicate inbound-event replay;
- SQL `json_extract(record_json, '$.executionId')` in the atomic task/response-outbox transaction;
- decode-time consistency checks against indexed actor, task, status, version, and event columns.

The journey store similarly validates the JSON record against indexed actor, journey, task, status and version columns. Replacing these JSON documents with opaque ciphertext would silently break deduplication, atomic outbox linking, and state integrity.

## Storage shape

Add nullable `record_ciphertext` columns to `core_v2_tasks` and `core_v2_journeys` through a new forward-only Core migration. Keep `record_json` as a deliberately allow-listed index envelope, never a serialized copy of the full record.

Task envelope fields: schema version, task ID, actor ID, interpretation ID, inbound event ID/hash, interrupted journey identity/version/disposition, order, intent, capability ID, availability, approval requirement, feature IDs, task status, lifecycle version, execution ID (only where the existing atomic outbox SQL requires it), and timestamps. Review every field against data-minimisation requirements before shipping.

Journey envelope fields: schema version, journey ID, actor ID, task ID, capability, status, version, and timestamps. Do not place `data`, `confirmedAnswers`, pending action payloads, or user-provided answers in the envelope.

The complete authoritative record is encrypted in `record_ciphertext`. On read, decrypt and authenticate it, then compare every indexed identity/lifecycle field with the envelope and SQL columns. Any missing ciphertext, failed authentication, mismatched owner, mismatched AAD, or unsupported key version fails closed; never silently return an empty record.

## Cryptography and key lifecycle

- AES-256-GCM via Workers Web Crypto; fresh 96-bit random IV for every write.
- Bind ciphertext with AAD containing a fixed format/version label, table purpose, actor ID, record ID, and schema version. This prevents cross-actor, cross-record and cross-purpose ciphertext substitution.
- Store a key-version identifier with the ciphertext envelope. Resolve keys from a server-side key ring; never store key material in D1, task/journey JSON, logs, WhatsApp messages, or source control.
- New writes always use the active key version. Reads may accept explicitly configured prior key versions only.
- Rotation is an explicit, resumable, actor-scoped re-encryption job: decrypt with the recorded old key version, authenticate AAD, encrypt with the active key, compare-and-swap on record version, and record progress without exposing plaintext. Retain old keys until verification and backup-retention windows pass.
- Missing key configuration disables sensitive WorkLife intake and persistence. It must not fall back to plaintext or legacy plaintext compatibility for sensitive records.

## Migration and existing rows

Do not simply add a column and assume old rows are safe. Existing Core task/journey rows currently contain plaintext JSON. Before enabling WorkLife sensitive journeys:
1. Take and verify a recoverable D1 backup.
2. Add the ciphertext columns and a schema/crypto version marker.
3. Run a bounded, resumable migration that reads each existing row, validates actor and record identity, encrypts with the correct table/record AAD, writes ciphertext using compare-and-swap, and verifies a decrypt round-trip.
4. Replace the old full `record_json` with its allow-listed envelope only after ciphertext verification.
5. Reconcile counts, failed rows, duplicate identities and outbox links; retain a secure rollback/recovery plan.
6. Do not enable sensitive WorkLife journeys while any relevant row remains plaintext, unverified, or unreadable.

The migration must not alter production legacy session tables or unrelated domain tables.

## Atomicity and compatibility

- Preserve task batch atomicity and replay identity checks by decrypting existing records before comparing immutable fields.
- Preserve the response-outbox transaction: the small envelope must retain only the execution identity field required by its existing SQL predicate, while the actual execution payload remains encrypted.
- Preserve optimistic compare-and-swap semantics and all existing indexed identity/status/version consistency checks.
- Keep existing public store method contracts stable. Inject the encryption/key-ring dependency at the shared Core runtime boundary, not from WorkLife.
- Any operation that cannot decrypt or verify must return a typed persistence failure and perform no state transition or outbound side effect.

## Required tests before enabling

1. D1 contains no plaintext for grievance narratives, disciplinary details, pay information, pension/beneficiary information, uploaded-document metadata, or user answers.
2. Correct actor/table/record decrypts; a different actor, record ID, table purpose, schema version, IV, ciphertext or key version fails authentication.
3. Tampered envelope and SQL-column mismatch are rejected.
4. Duplicate task creation still compares immutable identity correctly after encryption.
5. Atomic task completion plus response-outbox insertion still succeeds and cannot link a different execution.
6. Journey insert, advance, park, resume, cancellation and reconciliation preserve CAS/version behaviour.
7. Key rotation is resumable, idempotent and safe under concurrent updates; old keys are not retired prematurely.
8. Legacy plaintext migration is resumable and leaves failed rows disabled, never silently treating them as encrypted.
9. Logs, traces, errors and metrics contain no decrypted payloads, credentials, OTPs or sensitive answer text.
10. Actor isolation, expiry, retention, export and deletion are covered.

## Scope boundary

This is shared Core persistence, not a WorkLife-specific storage implementation. Employment, education, government services and other Core capabilities must reuse it. WorkLife remains preparation-only and must not collect sensitive case narratives into the current plaintext task/journey stores until the implementation, migration, configuration and tests are complete.
