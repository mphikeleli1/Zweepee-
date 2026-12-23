# Build status

Implemented on the clean rebuild branch: Core task and inbound contracts; actor/task, inbound-idempotency, audit, consent and exact-approval D1 schema; SHA-256-bound action plans; consent-and-exact-approval-gated execution; unique idempotency keys; definitive failure and uncertain reconciliation states; guarded verified-receipt completion; recovery lease schema, claim fencing and release; WhatsApp webhook signature verification and normalization into shared Core ingress; voice-note modality routing; recovery sweep orchestration; and a single structured interpretation gateway that binds model output to trusted task identity/version and rejects extra approval/execution fields. Unit tests have been authored for Core routing, execution safety and interpretation invariants.

Not yet implemented or verified: tests have not been executed; migrations and D1 transaction behaviour have not been run against SQLite/D1; webhook module is not wired into a Worker entrypoint; WhatsApp actor resolution, media retrieval/transcription, authenticated outbound messaging, encrypted Vault, actual model adapter, real provider adapters and end-to-end journeys remain outstanding. No database has been provisioned or migrated. No production system has been changed.

AI only returns bounded intent/entities/missing-information/clarification proposals. It cannot decide consent, approval, eligibility, provider readiness or execute. Text and transcribed voice use the same gateway. Raw voice media first enters modality processing. Interactive callbacks enter the typed protocol verifier.

Next: connect the gateway to persistent task context and implement secure actor/PIN onboarding plus encrypted Vault. Tests remain unrun.
