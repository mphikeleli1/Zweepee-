# Legacy state encryption rollout and migration controls

**Status: implementation draft only. No production data has been migrated, no key has been provisioned, and strict mode remains disabled.**

## What is now covered in code

- WhatsApp session KV snapshots are encrypted on every save when `LEGACY_STATE_ENCRYPTION_KEY` is configured.
- Employment journey D1 snapshots are encrypted on every save and every blocked-operation claim/renewal mutation when the key is configured.
- The Core 2.0 legacy read bridge now decrypts D1 checkpoints using the same purpose/actor/record binding.
- The Core food continuity writer now decrypts before inspecting and encrypts every compare-and-swap write. It cannot silently turn an encrypted checkpoint back into plaintext when the key is configured.
- A bounded D1 migration helper is available in `src/privacy/legacyJourneyMigration.js`. It defaults to dry-run and requires both `dryRun:false` and `allowWrites:true` before it will update rows. Each write uses compare-and-swap against the original `phone_number`, `updated_at`, and `state_json`.

## D1 migration operation

The helper processes at most 100 rows per call, in phone-number order, and returns aggregate counts plus a continuation cursor. It does not return row contents. The caller must protect the cursor as personal data because it is a phone number.

Recommended sequence:
1. Provision the dedicated secret through the deployment secret manager. Never put it in source control, logs, workflow output, or a chat message.
2. Run a dry-run batch and record only aggregate counts.
3. Repeat using the returned cursor until `complete:true`. Re-run batches as needed to catch rows written during the inventory.
4. Review all invalid and conflict counts. Do not skip malformed or undecryptable rows; investigate them through a restricted process.
5. Take a verified encrypted backup and establish a maintenance/ownership plan before any write-enabled migration.
6. Run bounded write-enabled batches with both explicit flags. Preserve the cursor securely.
7. Re-run dry-run from the beginning. Expected outcome: no plaintext rows would be encrypted, valid ciphertext is counted as already encrypted, and invalid rows are zero.
8. Only after reconciliation, set `LEGACY_STATE_ENCRYPTION_REQUIRED=true` so plaintext reads and keyless writes fail closed.

The helper is not exposed through a public Worker route and must not be called from user-facing WhatsApp traffic. It is an operational primitive for a separately reviewed restricted migration runner.

## KV session migration

Cloudflare KV does not provide compare-and-swap for ordinary key writes. A bulk read-then-write migration can overwrite a newer live WhatsApp session if a user message is processed between the read and write. Therefore this PR intentionally does **not** bulk rewrite live KV sessions.

Safe transition:
- After the secret is provisioned, all new session saves are encrypted.
- Existing session values can still be read during the migration window.
- A user's next normal session save writes the current complete snapshot encrypted.
- Existing session keys already have a 24-hour TTL. Untouched legacy snapshots expire under their existing TTL; do not extend expiry just to migrate them.
- Before enabling strict mode, wait at least one full maximum session TTL after the last possible plaintext write, then run a restricted KV inventory to confirm no plaintext session keys remain. If any keys persist, do not enable strict mode until reconciled.
- If an emergency bulk migration is ever required, pause inbound processing and all session writers, take a verified backup, then migrate with a controlled quiescence window. No concurrent writers may run.

## Concurrency and continuity protections

- D1 writes use compare-and-swap and do not replace a newer checkpoint.
- The D1 migration preserves `updated_at` so it does not change application/claim freshness semantics.
- Encrypted records authenticate purpose, actor ID and record ID as AES-GCM additional data.
- Existing session KV TTL is unchanged by normal encrypted saves (24 hours).
- The Core compatibility bridge and its food writer must receive the same dedicated key and strict-mode flag. If Core is later activated without them, encrypted legacy state reads/writes fail safely rather than falling back to plaintext.

## Important remaining gaps

1. `mrai_journey_state.phone_number` remains a plaintext lookup key. Payload encryption does not conceal this identifier. Replacing it requires a separate keyed-HMAC index migration and dual-lookup compatibility plan.
2. The personal-agent Durable Object passport is still a separate plaintext store and broad GET/POST API. It is not covered by this PR.
3. Other KV profiles, self-awareness checkpoints, CV storage, queues, backups and observability require separate inventory and controls.
4. This key currently has one active version. Key IDs, retained read keys, rotation progress and recovery are not implemented. Do not rotate the secret in place: that would make existing ciphertext unreadable.
5. Existing old plaintext backups remain plaintext unless independently encrypted and access-controlled.

## Release gates

- Tests cover encrypted-at-rest and authenticated read/write paths for session KV, employment D1, Core legacy reader, Core food writer and the D1 migration helper.
- Worker dry-run must pass on the final commit.
- No production secret provisioning, migration, strict-mode activation, merge or deployment is authorised by this PR.
- A production rollout requires explicit approval after the dry-run report, backup verification, migration reconciliation, KV expiry wait, and independent review.
