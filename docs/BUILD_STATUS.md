# Build status

Implemented on the clean rebuild branch: Core task/inbound contracts; actor/task, inbound-idempotency, audit, consent and exact-approval schema; SHA-256-bound action plans; consent-and-exact-approval-gated execution; unique idempotency keys; definitive failure and uncertain reconciliation; guarded verified-receipt completion; leased/fenced recovery; WhatsApp webhook signature verification and shared Core ingress; bounded universal interpretation; encrypted actor-scoped Vault; keyed-hash WhatsApp identity mapping; PBKDF2 PIN enrollment/verification, lockout and expiring sessions; one-time actor/identity-bound PIN Flow challenges and protocol handling; WhatsApp Cloud API Flow delivery adapter; and inbound processing leases with retryable failure/processed states.

Not yet implemented or verified: tests have not been executed; migrations and D1 transaction behaviour have not been run against SQLite/D1; the Worker entrypoint does not yet wire all dependencies; Flow callbacks still need end-to-end wiring/configuration; media retrieval/transcription, actual model adapter, real service-provider adapters and end-to-end journeys remain outstanding. No database has been provisioned or migrated. No production system has been changed.

Unauthenticated free-form messages are withheld from AI and trigger a secure PIN Flow. PIN input is accepted only through a one-time structured challenge bound to actor and channel identity. Inbound provider events are leased, marked processed only after successful Core handling, and returned to RETRYABLE on failure.

Next: wire the full Worker entrypoint and test transport/security/migration invariants. Tests remain unrun.
