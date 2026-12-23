# Build status

Implemented on the clean rebuild branch: Core task and inbound contracts; actor/task, inbound-idempotency, audit, consent and exact-approval D1 schema; SHA-256-bound action plans; consent-and-exact-approval-gated execution; unique idempotency keys; definitive failure and uncertain reconciliation states; guarded verified-receipt completion; leased/fenced recovery; WhatsApp webhook signature verification and shared Core ingress; one bounded interpretation gateway; and an encrypted Vault service with actor-scoped metadata, AES-GCM encryption, integrity checks, encrypted metadata, and soft-delete/tombstone handling. Unit tests are authored for core, execution, interpretation and Vault invariants.

Not yet implemented or verified: tests have not been executed; migrations and D1 transaction behaviour have not been run against SQLite/D1; webhook is not wired into a Worker entrypoint; actor/PIN onboarding, media retrieval/transcription, authenticated outbound messaging, actual model adapter, real provider adapters and end-to-end journeys remain outstanding. No database has been provisioned or migrated. No production system has been changed.

Vault plaintext is encrypted before object storage. Task records contain references, not document bytes or public media URLs. Encryption keys are supplied through a versioned actor-key provider; production key custody and rotation configuration still need implementation and verification.

Next: implement actor identity and PIN-gated onboarding, then wire the Core to a Worker entrypoint. Tests remain unrun.
