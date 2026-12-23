# mrAI — Clean Rebuild

This branch is a clean-slate implementation. The previous Worker application is frozen as a reference and is not imported as an execution authority.

## Non-negotiable architecture

- One Core owns every actor, task, journey, permission, approval, execution and recovery decision.
- Every free-form message enters one interpretation port. Typed protocol events enter typed handlers but remain subject to Core policy.
- Interpretation proposes structured intent; Core validates ownership, state, policy and evidence before any side effect.
- No service-specific engines, legacy fallbacks, phrase routers or parallel task lifecycles.
- Providers are thin adapters. They never own user/task authority.
- Fail closed with an actionable clarification. Never silently drop a user request or guess an action.
- Preserve existing production data and history. No cutover or production mutation is part of this rebuild.

## Status

This is the initial clean foundation, not a production-ready service. Persistence, authenticated transport, provider integrations and end-to-end recovery are deliberately not claimed complete.
