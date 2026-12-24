# mrAI — Clean Rebuild

This branch is a fresh implementation. The previous Worker is isolated and is not imported as a runtime, fallback or execution authority.

## Architecture rules

- One Core owns actors, tasks, interpretation, permissions, approvals, execution, audit and recovery.
- All free-form text and transcribed voice use one interpretation gateway. Authenticated structured protocol events use typed handlers under the same Core.
- AI proposes intent, entities and clarification only. Deterministic Core validates ownership, task state, capability readiness, consent and exact approval before execution.
- One active task pointer per conversation; distinct requests switch that pointer while preserving prior task history. No service-specific orchestration engines, parallel task lifecycles, phrase routers or legacy fallbacks.
- Legacy engines, routers, session managers, journey orchestrators and execution services are forbidden from the clean runtime. No import, wrapper, bridge, delegation or renamed reuse is permitted.
- Providers are thin adapters. Direct APIs and official portal workflows take priority over third parties.
- Uncertain provider outcomes are reconciled; completion requires a verified receipt.
- Raw user media is processed in memory and not persisted by the modality handlers. Interpreted entities, action payloads and receipts are encrypted in the actor-scoped Vault; D1 task records contain encrypted-object references, not extracted personal values.
- Preserve all existing production data. No cutover or production mutation is part of this rebuild.

## Current state

The branch contains the clean Core, D1 schema, WhatsApp webhook/Worker composition, PIN-gated identity/session foundation, structured interpretation gateway, WhatsApp voice-note transcription through the same gateway, generic capability resolution and provider-preparation pipeline, immutable hashed review plans, actor-scoped encrypted Vault wired for task entities, action payloads and receipts, provider capability registry and execution/recovery boundary. An automated architecture-boundary test has been added, but has not yet been run.

The first 11 SQL migrations and critical approval/consent, inbound-lease and completion statements have been checked locally against SQLite. Migrations 0012–0016 have not been validated as a complete migration chain. The latest source and test changes have not been syntax-checked or test-run. Cloudflare D1 behaviour, published PIN and action-approval Flow setup, AI model binding, live two-way voice and service-provider integrations are not yet verified. Image/document extraction is implemented but not runtime-tested. No provider adapters are registered for consequential execution, so there is no end-to-end service execution yet. This is not production-ready.
