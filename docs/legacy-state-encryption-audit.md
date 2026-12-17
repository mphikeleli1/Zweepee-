# Legacy user-state confidentiality audit and migration plan

**Status: AUDIT / DESIGN ONLY — no data migration, runtime cutover, secret provisioning, or production deployment is authorised by this document.**

## Why this audit exists

Core 2.0 journey, task, approval, and inbound-event D1 payload encryption is being implemented separately. That work does not automatically protect state owned by the existing WhatsApp session engine, employment journey engine, or Durable Object passport.

The following findings were verified against the current `main` source during the 2026-12-17 audit.

## Confirmed plaintext persistence paths

### 1. WhatsApp session KV — active production path

Files:
- `src/whatsapp/sessionEngine.js`
- `src/worker.js`

Observed behaviour:
- `WhatsAppSessionEngine.getSession(waId)` reads `session:<waId>` from `SESSIONS_KV` and parses the value as JSON.
- `WhatsAppSessionEngine.saveSession(waId, session)` writes the complete session object using `JSON.stringify(session)` with a 24-hour TTL.
- The session object includes sensitive or potentially sensitive workflow state: candidate onboarding and CV/application drafts, email and Drive drafts/results, pending execution/approval state, restaurant basket and delivery state, addresses, and other feature-owned session fields.
- The Worker constructs the session engine with `SESSIONS_KV`, user/catalogue KV, D1, and the Worker environment. There is currently no session encryption codec in this read/write path.

Risk:
- Session KV is not encrypted by the Core D1 record encryption change.
- Encrypting only a hand-picked list of fields is unsafe because feature handlers may add fields over time. The persisted session snapshot should be encrypted as one bounded record.

### 2. Employment journey D1 — active durable checkpoint

File:
- `src/employment/journeyEngine.js`

Observed behaviour:
- `saveUniversalJourneyState(phone, state)` selects a bounded set of resumable session fields and stores `JSON.stringify(durable)` in `mrai_journey_state.state_json`.
- `getUniversalJourneyState(phone)` reads and parses `state_json`.
- `claimBlockedOperation` and `renewBlockedOperationClaim` also read, mutate, and write `state_json`; all read-modify-write paths must use the same codec or ciphertext could be overwritten or misinterpreted.
- The table uses `phone_number` as its owner lookup key. Encrypting only `state_json` will not conceal that phone number from a D1 reader.

Risk:
- This is the durable source for resumable journeys and contains data duplicated from the KV session cache.
- It must be encrypted consistently across normal saves, claim/renew mutations, and reads.
- The phone-number primary/lookup key remains a separate PII exposure and needs an owner-key migration design (e.g. keyed HMAC index) before claiming full confidentiality.

### 3. Personal-agent Durable Object passport — separate legacy store

File:
- `src/agents/personalAgent.js`

Observed behaviour:
- `UserPassportDO` stores a `passport` object directly in Durable Object storage using `storage.put('passport', passport)`.
- The `/passport` route accepts GET and POST. GET returns the entire passport JSON; POST merges arbitrary object fields into the existing passport.
- The Worker callsite audit found uses of this Durable Object for inbound sender locks. No `/passport` callsite was found in the current `src/worker.js` search. This makes the passport route a legacy surface that needs usage confirmation before changing or deleting it.
- Lock/fence records are operational coordination state and should remain separate from personal passport data.

Risk:
- Passport data is plaintext at rest.
- The route has no explicit caller authentication/authorization check inside the Durable Object. DO service bindings are internal, but any Worker code with the namespace can address it; route-level access must not be assumed safe merely because it is a DO.
- Encrypting passport storage alone does not fix an over-broad GET/POST contract. Replace it with narrowly scoped authenticated operations or retire it only after proving there are no consumers.

## Related state not covered by this three-path audit

The Core encryption work and the proposed remediation below must not be represented as end-to-end user-data encryption. Other independent stores require their own inventory, including:
- `AgentSelfAwareness` checkpoint storage.
- User profile and preference KV records.
- Existing CV/resume storage in `RESUMES_KV`.
- Commerce, employment application, recruitment, Google credential, and execution records (some of these have separate encryption or access controls already).
- Historic WhatsApp inbound rows written before inbound-payload encryption.
- Backups, exports, observability logs, queues, and dead-letter records.

Each store must be checked by actual write/read code, not assumed safe because a feature catalogue or security document mentions it.

## Safe implementation sequence

### Phase A — inventory and invariants

1. Enumerate every read/write path, caller, test fixture, schema, TTL, and deletion path for each state family.
2. Record which fields are authoritative, duplicated, or derived. Keep one authoritative writer per state family.
3. Identify whether the current production deployment has any active `/passport` consumer before changing the DO API.
4. Define explicit maximum record sizes and serialization constraints. Reject unsupported values before encryption.
5. Add tests that inspect raw KV/D1/DO storage and prove sensitive plaintext is absent.

### Phase B — versioned encryption design

1. Use separate purpose-specific secrets: do not reuse Vault, education, execution, or Core-state keys for session state.
2. Use AES-GCM with a versioned envelope and authenticated additional data (AAD) bound to the storage purpose, authenticated actor, and record identifier.
3. Keep only minimum lookup/lifecycle metadata outside ciphertext. Review phone-number and message-hash indexes as PII or inference surfaces.
4. Fail closed on missing/weak keys, unknown envelope versions, authentication failure, or ciphertext tampering.
5. Define rotation before rollout: key version identifiers, active write key, retained read keys, rotation progress, rollback rules, and key-loss recovery.
6. Do not log plaintext, ciphertext, keys, session bodies, passport contents, or document data.

### Phase C — historical data migration

1. Take a verified encrypted backup and record row/key counts before migration.
2. Use a bounded, resumable migration process with explicit dry-run and per-record outcome reporting. Never print values.
3. For each record, authenticate its owner and record identity, parse and validate the legacy payload, encrypt with the new versioned envelope, then verify the stored ciphertext can be decrypted.
4. Make migration idempotent. Skip already-encrypted records only after validating their envelope; quarantine malformed records without deleting them.
5. Do not deploy a reader that rejects existing plaintext until the migration is complete and verified, or a reviewed dual-read transition has an explicit anti-downgrade mechanism.
6. Preserve the existing 24-hour KV expiry and all D1 journey semantics unless a separately approved retention change is made.
7. Compare counts, owner coverage, hashes, referential integrity, and recovery behaviour before and after. Provide a rollback plan that does not reintroduce plaintext writes.

### Phase D — cutover and hardening

1. Deploy encrypted writers and readers only after migration and secret provisioning are complete.
2. Test cold start, restart, duplicate inbound delivery, interrupted writes, stale claims, claim renewal, recovery, and key-unavailable behaviour.
3. Replace or retire the DO passport's broad GET/POST API after proving all consumers and migrating any retained data.
4. Add operational alerts for decryption failures and migration backlog without logging personal content.
5. Obtain an independent security review and explicit production approval before enabling any new data path.

## Required tests

- Raw KV session value contains no session fields or plaintext markers.
- Raw D1 `state_json` contains no candidate, contact, draft, address, order, or approval payload values.
- Correct actor and record identity decrypt successfully; wrong actor, wrong key, wrong purpose, wrong record ID, and modified ciphertext fail.
- Session save/read preserves the complete session object and existing 24-hour TTL.
- Employment save/get/claim/renew operations all use the same encrypted codec and retain optimistic concurrency semantics.
- Migration resumes after interruption, does not double-encrypt, quarantines corrupt rows, and never drops unprocessed records.
- Durable Object passport API denies unauthorised callers and does not expose full passport data; lock/fence operations continue independently.
- Missing or rotated keys fail safely and do not trigger plaintext fallback writes.

## Current decision

No legacy state has been changed by this audit. The next implementation should begin with the shared, versioned state-encryption and migration framework, then migrate session KV and employment journey D1 together because they duplicate the same resumable session data. The Durable Object passport should be handled separately after confirming whether its personal-data API is still used.