# ADR-0001: Single authoritative Core

- **Status:** Proposed
- **Date:** 2026-12-23
- **Context:** The current application has a Core runtime but still routes ordinary WhatsApp journeys through legacy session infrastructure. Core typed-event adapters and state migration are not universally connected. This creates competing state and execution authorities.
- **Decision:** The replacement runtime has one Core ingress, one task/journey coordinator, one policy/approval boundary, one execution orchestrator and one persistence authority for new tasks. Transport and provider adapters are subordinate boundaries only.
- **Consequences:** Existing domain logic may be selectively ported after review. Legacy engines may be used as read-only references during migration, never as new-task owners or execution fallbacks. Every free-form message uses one interpretation gateway. Typed authenticated protocol events use Core typed handlers but still obey Core ownership and policy.
- **Rejected:** Wrapping or renaming the existing session engine; parallel Core/legacy routing; separate service-specific assistants; direct model-to-provider tool execution; dual-write task ownership.
- **Acceptance:** Architecture tests demonstrate a single ingress and coordinator, no legacy orchestration imports/calls, actor-scoped versioned state, exact approval, idempotent execution and reconciliation of uncertain outcomes.
- **Safety:** This ADR authorises design only. Production migrations, deployment, traffic cutover and data mutation require separate explicit approval.
