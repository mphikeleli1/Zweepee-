# Build status

Implemented on the clean rebuild branch: Core task/inbound contracts; actor/task, inbound-idempotency, audit, consent and exact-approval schema; SHA-256-bound action plans; consent-and-exact-approval-gated execution; unique idempotency keys; definitive failure and uncertain reconciliation states; guarded verified-receipt completion; leased/fenced recovery; WhatsApp webhook signature verification and shared Core ingress; one bounded interpretation gateway; encrypted actor-scoped Vault; keyed-hash WhatsApp identity mapping without storing raw sender IDs; and PBKDF2 PIN enrollment/verification with persistent failed-attempt lockout and expiring channel sessions.

Not yet implemented or verified: tests have not been executed; migrations and D1 transaction behaviour have not been run against SQLite/D1; webhook is not wired into a Worker entrypoint; WhatsApp Flow PIN screens and signed protocol verification are not yet connected; actor/PIN onboarding prompts, media retrieval/transcription, authenticated outbound messaging, actual model adapter, real provider adapters and end-to-end journeys remain outstanding. No database has been provisioned or migrated. No production system has been changed.

Raw free-form messages received before authentication are not sent to the AI gateway. PIN entry must arrive through a verified structured WhatsApp Flow/protocol event, never as ordinary AI-interpreted text. PIN storage uses salted PBKDF2 with a server-side pepper, and repeated failures trigger a persisted lockout.

Next: connect signed WhatsApp Flow callbacks to PIN verification, then complete the Worker entrypoint and provider adapters. Tests remain unrun.
