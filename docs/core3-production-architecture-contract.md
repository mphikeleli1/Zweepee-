# Core 3.0 production architecture contract

Status: implementation contract for the production-based Core 3.0 rebuild. This document is a gate, not evidence that the gates have passed.

## Authority boundary

1. Every inbound user event from every connected channel enters one canonical ingress adapter and is converted to a versioned, provider-neutral envelope.
2. Exactly one Core 3.0 coordinator owns routing, intent interpretation, active-journey resolution, multi-intent planning, policy evaluation, approval state, execution dispatch, response selection, and recovery.
3. No capability, legacy service, journey engine, session engine, phrase router, or provider webhook may independently interpret a user's natural-language message or advance a journey.
4. Existing services may remain as capability implementations. They receive only typed, validated task commands from Core; they do not receive raw inbound messages as a competing orchestrator.
5. There is no silent legacy fallback after Core claims an event. A capability that has not passed parity is explicitly unavailable or safely asks for clarification. It must not bypass Core.
6. A single explicit compatibility adapter may temporarily call a legacy implementation, but only after Core has selected a typed capability command and the adapter has passed the same authorization, idempotency, audit, and result contract. The adapter cannot re-interpret text.

## Interpretation and planning

7. Model output is untrusted proposal data. It cannot call tools, select arbitrary functions, create permissions, approve actions, or execute side effects.
8. The interpreter may classify intent, extract entities, identify candidate journey answers, and request clarification. It may not decide policy or execution eligibility.
9. Every task is resolved against a versioned capability registry. Unknown, disabled, unverified, unauthorized, malformed, unsupported, or schema-invalid tasks fail closed.
10. Each capability owns a strict input schema, deterministic validator, permission requirements, risk class, approval policy, idempotency policy, handler, and response contract.
11. The entire multi-intent plan is validated and prepared before any side effect. Dependencies and ordering are explicit. A missing or invalid task blocks the whole plan unless a declared independent-task policy explicitly permits partial execution.
12. Evidence is traceable to the source envelope or a trusted media-transcription/extraction adapter. Model-generated quotations are not accepted as proof of user intent.
13. Confidence is advisory only. It never substitutes for schema validation, permission, policy, or approval.

## Journeys, consent, and approvals

14. Active journey state is resolved centrally using actor, journey ID, version, expected question ID, and state transition rules. Raw "yes/no" text never advances a journey without an exact pending question/approval context.
15. A new intent, correction, cancellation, help request, and answer to an existing question are distinct typed outcomes. Ambiguous mixtures require clarification; they never dispatch both paths.
16. Every consequential action requires an approval policy bound to actor, exact task hash, capability, parameters, plan version, expiry, and one-time use. Approval cannot be reused for a changed task or another service.
17. Multi-task plans with approvals have a plan-wide approval barrier. No task executes until every required approval is valid and atomically consumed, unless the plan explicitly declares an independently safe execution policy.
18. Approval creation, delivery, expiry, revocation, consumption, and audit are durable. The approval prompt must state the exact action and material parameters in human-readable form.

## Execution, persistence, and recovery

19. The durable event claim is idempotent on provider + provider event ID and binds actor + canonical payload hash. Concurrent duplicates cannot execute twice.
20. A durable plan is written before execution. Each task has a stable idempotency key and a persisted state transition.
21. Execution is deterministic code only. No model call is permitted inside a capability handler's execution path.
22. A timeout after a side effect is an uncertain outcome, not a failure that may be blindly retried. Reconciliation must query the downstream system or require safe human resolution.
23. Retry, lease expiry, dead-letter handling, cancellation, and recovery are explicit state transitions. Recovery resumes the persisted plan; it does not reinterpret and replay the original message.
24. Every transition is actor-scoped, claim-token-fenced, auditable, and protected against stale workers.
25. User-facing responses are rendered from typed execution outcomes. A sent message is not proof that the downstream action succeeded.

## Security and privacy

26. Provider signatures and webhook authentication are verified before Core sees an event. Actor identity is derived from authenticated provider data, never model output.
27. Tenant isolation is enforced on every database read/write and capability call. A task cannot name another actor's resources without a separately validated delegated permission.
28. Secrets, credentials, raw media, and sensitive personal data are not copied into prompts, logs, plans, or audit records unless strictly necessary and explicitly governed.
29. External writes require least-privilege connected-account scopes and exact, purpose-bound consent. Revocation is enforced at execution time.
30. All inbound text, media, documents, URLs, and model output are untrusted data. Prompt injection is never treated as policy or authority.

## Production rollout and proof

31. Core is introduced through one explicit, server-side, actor-scoped canary. Wildcard/global activation is prohibited during rollout.
32. No global cutover occurs until parity tests cover every existing production capability and all inbound message types, including text, voice, images, documents, interactive replies, retries, duplicates, and concurrent delivery.
33. The legacy route is not retained as a parallel natural-language orchestrator. Rollback switches the ingress deployment to a known-good prior Worker version; it does not route the same event through two decision engines.
34. Production proof includes deployed commit SHA, active Core version, migration state, provider webhook health, canary event IDs, downstream action receipts, and duplicate/retry tests.
35. Every capability is explicitly marked LIVE_VERIFIED, LIMITED, or DISABLED. Unverified integrations cannot be presented as operational.

## Required release gates

- Schema and type contract tests for every inbound envelope and capability command.
- Adversarial interpreter tests: prompt injection, invented entities, wrong actor, false confidence, mixed intents, and unsupported capabilities.
- Journey tests: stale answer, generic YES, wrong question ID, expired approval, correction, cancellation, and new intent during a paused journey.
- Approval tests: changed parameters, cross-capability replay, cross-actor replay, expiry, revocation, duplicate confirmation, and atomic multi-approval failure.
- Reliability tests: duplicate webhook, concurrent claim, lease expiry, stale claim token, process crash before/after side effect, downstream timeout, and reconciliation.
- Compatibility tests: every existing mrAI capability remains reachable only through Core and has no independent natural-language entry point.
- Security tests: webhook signature, tenant isolation, least privilege, data minimization, and log redaction.
- Build, migration replay, unit, integration, and production dry-run must pass before deployment.
- Canary must be explicitly approved and verified before expanding actor scope.

A release is blocked if any required gate is untested, failing, or cannot produce evidence. A green unit-test suite alone is not proof of production readiness.
