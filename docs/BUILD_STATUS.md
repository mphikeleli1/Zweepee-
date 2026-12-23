# Build status

Implemented on the clean rebuild branch: one Core task and inbound contracts; actor/task, inbound-idempotency, audit, consent and exact-approval D1 schema; SHA-256-bound action plans; consent-and-exact-approval-gated execution; unique idempotency keys; definitive failure and uncertain reconciliation states; guarded verified-receipt completion; leased/fenced recovery claims and lease release; WhatsApp webhook signature verification and message normalization into the shared Core ingress; voice notes routed to modality processing before transcription; recovery sweep orchestration; and execution-boundary unit tests.

Not yet implemented or verified: tests have not been executed; migrations and D1 transaction behaviour have not been run against SQLite/D1; webhook module is not wired into a Worker entrypoint; WhatsApp actor resolution, media retrieval/transcription, authenticated outbound messaging, encrypted Vault, production AI interpretation, real provider adapters and end-to-end journeys remain outstanding. No database has been provisioned or migrated. No production system has been changed.

Text and transcribed voice must enter the same natural-language gateway. Raw voice media first enters modality processing; it is not misrepresented as an already-transcribed voice transcript. Interactive callbacks enter the typed protocol verifier. Transport does not approve or execute actions. Duplicate inbound provider message IDs are claimed through the Core inbound idempotency store.

Next: implement Worker entrypoint and authenticated actor mapping, then the shared AI interpretation gateway and encrypted Vault. Tests remain unrun.
