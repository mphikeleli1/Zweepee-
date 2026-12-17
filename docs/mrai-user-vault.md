# mrAI User Vault — foundation

## Purpose

A single, user-owned document vault reusable by employment, education and other mrAI journeys. This is a storage foundation, not a live WhatsApp feature or a claim that the production R2 bucket is configured.

## Security model

- Authenticated actor ID is supplied by the trusted caller; a user cannot select another owner.
- File bytes are encrypted with AES-GCM before upload to private Cloudflare R2.
- File metadata (name, category, content type, size, optional description and timestamps) is separately encrypted before D1 storage.
- AES-GCM additional authenticated data binds ciphertext to the owner, item ID and purpose. Copying another user's ciphertext or swapping metadata/file ciphertext fails authentication.
- D1 exposes only a keyed HMAC pseudonym for the owner, opaque item ID, opaque R2 object key and timestamps for indexing. The phone/actor ID itself is not stored in the Vault index.
- Dedicated `VAULT_DATA_ENCRYPTION_KEY` is required. It must be a strong secret of at least 32 characters and must never be committed or pasted into chat.
- No public object URLs are created. Reads and deletes require owner-scoped D1 lookups.
- Deletion removes the private R2 object and then its D1 index row. Failed database deletion leaves an orphaned encrypted object rather than an accessible index entry; an orphan cleanup process is a later operational requirement.

## Supported categories

CV, identity document, qualification, transcript, school record, proof of address, certificate, reference, application document and other. Categories and descriptive metadata are not exposed in plaintext in D1.

## Deliberate rollout boundary

This PR adds the encrypted store, D1 schema and tests only. It does not:
- bind a bucket name that has not yet been provisioned;
- enable a WhatsApp upload/download/list/delete route;
- move existing CVs from `RESUMES_KV` or migrate existing user files;
- enable education or write child records into general WhatsApp session state;
- claim encryption for legacy CVs or existing R2/KV objects.

Before enabling user-facing Vault actions:
1. Create a private R2 bucket and bind it as `MRAI_VAULT_BUCKET` in Wrangler/Cloudflare.
2. Provision `VAULT_DATA_ENCRYPTION_KEY` as a Worker secret. Do not reuse the Lever or education key.
3. Apply migration `0064_mrai_user_vault.sql`.
4. Add Core-authorised, owner-bound WhatsApp actions and per-action approval for sharing/submitting documents.
5. Migrate existing CVs only through an explicit, tested, owner-verified migration; retain rollback and reconciliation.
6. Add retention, export, audit, malware scanning, backup/key-rotation and orphan cleanup policies before broad rollout.

## API

`createEncryptedVaultStore({ db, bucket, encryptionSecret })` returns:
- `put(authenticatedActorId, { fileName, contentType, category, bytes, description? })`
- `get(authenticatedActorId, itemId)` — returns decrypted bytes only after an owner-scoped lookup.
- `list(authenticatedActorId, limit?)` — returns decrypted metadata for that owner only.
- `delete(authenticatedActorId, itemId)` — owner-scoped deletion.

Maximum file size is 10 MiB. The store deliberately does not infer an owner from message content or accept arbitrary storage keys.
