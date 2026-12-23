# Build status

Implemented on the clean rebuild branch: Core task/inbound contracts; actor/task, inbound-idempotency, audit, consent and exact-approval schema; SHA-256-bound action plans; consent-and-exact-approval-gated execution; unique idempotency keys; definitive failure and uncertain reconciliation; guarded verified-receipt completion; leased/fenced recovery; WhatsApp webhook signature verification and shared Core ingress; bounded universal interpretation; encrypted actor-scoped Vault; keyed-hash WhatsApp identity mapping; PBKDF2 PIN enrollment/verification with persistent lockout and expiring channel sessions; and one-time actor/identity-bound PIN Flow challenges with replay protection plus a protocol handler.

Not yet implemented or verified: tests have not been executed; migrations and D1 transaction behaviour have not been run against SQLite/D1; webhook is not wired into a Worker entrypoint; outbound WhatsApp Flow delivery and the protocol handler are not wired into the Worker; media retrieval/transcription, actual model adapter, real provider adapters and end-to-end journeys remain outstanding. No database has been provisioned or migrated. No production system has been changed.

Unauthenticated free-form messages are not sent to AI. PIN input is accepted only through a one-time structured Flow challenge bound to actor and channel identity. Ordinary text cannot enroll or verify a PIN. The Flow protocol handler validates the one-time challenge before calling the PIN service.

Next: wire outbound Flow delivery and protocol verification, then finish the Worker entrypoint and run tests/migration checks in a local build environment. Tests remain unrun.
