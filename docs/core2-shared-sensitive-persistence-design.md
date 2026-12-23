# Core 2.0 shared sensitive persistence design

Status: design decision, cryptographic primitive, additive schema migration, encrypted task/journey store integration, and bounded legacy-row conversion methods are present. Store-level security tests have been authored but NOT run. No migration has been run against a live database; Worker secrets are not configured or verified; production enablement is NOT approved.

## Decision

Extend the existing Core 2.0 task and journey stores with an encrypted private-record payload while retaining a small, non-sensitive, queryable index envelope. Reuse the existing Web Crypto AES-GCM approach already present in the shared execution store and encrypted user vault. Do not create a WorkLife-specific database, vault, or persistence engine.

## Implemented foundation (tests and operational rollout still outstanding)

- Added `src/core/persistence/recordEncryption.js`: AES-GCM encryption with fresh 96-bit IVs, versioned key-ring selection, and authenticated additional data bound to table purpose, actor ID, record ID and schema version.
- Added `tests/core-v2-record-encryption.test.js` for round-trip, actor/record/table/schema substitution, retained prior-key reads, unavailable keys and tampering.
- Added `migrations/core/0025_core_v2_sensitive_record_ciphertext.sql`: nullable ciphertext and key-version columns plus an explicit crypto-version marker for the shared task and journey tables. Existing rows default to version 0 (plaintext); the migration does not claim to encrypt or sanitise them.
- Wired the shared key ring into `createD1TaskStore` and `createD1JourneyStore` at the Core runtime composition root. With a key ring, full task/journey records are encrypted and `record_json` is reduced to a reviewed envelope. WorkLife writes fail closed when the key ring is absent.
- Added bounded, explicit `migrateLegacyBatch` methods to both stores. Each validates row/index identity, encrypts, verifies a decrypt round-trip, then uses a compare-and-swap update before replacing plaintext JSON. They are not run automatically.
- Added `runtime.migrateSensitivePersistenceBatch({limit})` as a gated operator entry point. It requires `CORE_RECORD_MIGRATION_ENABLED=true`, a configured key ring, a sender ownership fence, and a batch limit of 1–100. It runs one task batch and one journey batch; it is disabled by default and never runs during normal WhatsApp handling.
- Added fail-closed list behaviour: if any row cannot be decrypted or authenticated, the store throws instead of silently filtering the row. This prevents orchestration from overlooking an unreadable active journey or task.
- Added store-level tests for encrypted WorkLife task/journey writes, key absence, and unreadable-list failure. These tests and the migration validator have NOT been run.

## Why whole-column encryption is unsafe

The current task store uses `record_json` for more than display:
- immutable task identity comparison during duplicate inbound-event replay;
- SQL `json_extract(record_json, '$.executionId')` in the atomic task/response-outbox transaction;
- decode-time consistency checks against indexed actor, task, status, version, and event columns.

The journey store similarly validates the JSON record against indexed actor, journey, task, status and version columns. Replacing these JSON documents with opaque ciphertext would silently break deduplication, atomic outbox linking, and state integrity.

## Storage shape

Keep `record_json` as a deliberately allow-listed index envelope, never a serialized copy of the full record. Store the complete authoritative record in `record_ciphertext`.

Task envelope fields currently retained: schema version, task ID, actor ID, interpretation ID, inbound event ID/hash, interrupted journey identity/version/disposition, task status, lifecycle version, execution ID (only because the existing atomic outbox SQL requires it), and timestamps. Other task fields—including intent, capability, availability, evidence, entities, confirmed inputs and prepared action data—remain inside ciphertext. Review every field against data-minimisation requirements before shipping.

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

Migration `0025` is additive only. It adds nullable ciphertext/key-version columns and marks all pre-existing records with `record_crypto_version=0`. It does not alter existing record JSON, migrate data, or enable encryption.

Before enabling sensitive WorkLife journeys:
1. Take and verify a recoverable D1 backup.
2. Apply the additive Core migration to the isolated Core database only.
3. Configure `CORE_RECORD_ENCRYPTION_KEY` and `CORE_RECORD_ENCRYPTION_KEY_VERSION` as server-side Worker secrets; configure `CORE_RECORD_ENCRYPTION_PREVIOUS_KEYS_JSON` only when retaining old keys during rotation. The runtime reads these settings, but they have not been configured or verified.
4. Enable `CORE_RECORD_MIGRATION_ENABLED=true` only for a controlled maintenance window, then call the gated `runtime.migrateSensitivePersistenceBatch({limit})` repeatedly through a reviewed operator-only route. Each call processes at most the requested number of task rows and journey rows, validates identity, encrypts with table/record AAD, verifies a decrypt round-trip, and uses compare-and-swap.
5. Continue until both stores report zero remaining plaintext rows and zero failed rows. Investigate every failed row; do not skip it or treat it as encrypted.
6. Verify task/outbox links, counts, actor isolation, recovery and logs; retain a secure rollback/recovery plan. Disable the migration flag after completion.
7. Do not enable sensitive WorkLife journeys while any relevant row remains plaintext, unverified, or unreadable.

The migration must not alter production legacy session tables or unrelated domain tables. Do not apply it to production without explicit owner approval.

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
