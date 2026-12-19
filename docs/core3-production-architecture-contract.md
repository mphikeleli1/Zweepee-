# Core 3.0 production architecture contract

Status: mandatory engineering and release contract. This is not a claim that Core 3.0 is deployed or complete.

## What Core 3.0 is changing

Core 3.0 is not a second AI runtime and must not duplicate the existing Core 2.0 interpretation, planning, journey, task, approval or recovery systems.

Production `main` already contains substantial foundations that Core 3.0 must reuse:
- `src/core/interpretation/interpreter.js`: structured model output, strict JSON schema, exact source evidence spans, confidence thresholds and independent model agreement.
- `src/core/interpretation/validator.js`: intent allowlist, source-span validation, entity schemas, active-journey ownership/version checks and typed dispositions.
- `src/core/planning/planner.js`: plans only branded, validated interpretations and checks capability allowlists.
- `src/core/orchestration/inboundCoordinator.js`: event claim, active-journey handling, task planning/persistence, journey interruption and recovery.
- `src/core/tasks/taskManager.js` and `src/core/journeys/journeyManager.js`: durable state machines and compare-and-swap transitions.
- `src/core/policy/d1ApprovalStore.js` and `src/core/execution/executionGateway.js`: action-specific approval and deterministic execution controls.
- `src/core/transport/typedInboundCoordinator.js` and `src/core/transport/inboundEnvelope.js`: typed media/button/location event contracts.
- `src/core/transport/ownershipGuardedDatabase.js`: D1 operations fenced by the current WhatsApp sender lease.

The missing architectural step is the production boundary. The Worker already invokes `interpretWhatsAppWithCore` for its front-door text classification, but then continues to route many branches through Worker logic and `WhatsAppSessionEngine.handleIncomingMessage()`. The full Core runtime is not yet the single production coordinator. The Worker also owns sender locks, outbound action ledger entries, media intake, voice transcription, and provider recovery. Those controls must be preserved. The Core 2 D1 journey store is separate from legacy WhatsApp session/journey state; the compatibility bridge currently creates synthetic legacy journey references. Core 3.0 must not treat those as Core-owned journey IDs or advance them until a versioned state adapter has reconciled ownership.

## Non-negotiable authority boundary

1. Every inbound natural-language request from every supported channel enters one Core 3.0 coordinator after provider authentication and canonical event normalization.
2. Core 3.0 owns interpretation, active-journey resolution, multi-intent planning, capability selection, authorization, approval state, dispatch, response selection and recovery.
3. No legacy session engine, phrase router, service branch, journey engine or capability may independently interpret raw user text or advance a journey.
4. Existing services may remain as deterministic capability implementations. They receive typed, validated commands from Core, never raw inbound messages as a competing orchestrator.
5. No silent legacy fallback after Core claims an event. Unsupported or not-yet-migrated capabilities fail safely and explicitly. They must not bypass Core.
6. A temporary compatibility adapter may call an existing deterministic domain operation only after Core selects a typed command. It may not reinterpret text, choose a different intent, or reuse generic YES/NO state.
7. A single event must never be claimed in both `whatsapp_inbound_events` and `core_v2_inbound_events`. Core 3.0 binds its identity and lifecycle to the Worker's existing provider-event/action ledger using the exact Worker claim token. There is one claim/fencing authority.
8. The sender Durable Object lease remains authoritative. Every Core D1 read/write and every side-effect boundary must revalidate the current fencing token.

## Interpretation and multi-intent planning

9. Model output is untrusted proposal data. It cannot call tools, select arbitrary functions, create permissions, approve actions, or execute side effects.
10. The interpreter may classify, extract grounded entities, identify an answer to the exact pending journey question, or request clarification. It may not decide policy or execution eligibility.
11. Every task must be checked against a versioned capability descriptor and a strict intent/entity schema. Unknown, disabled, unverified, unauthorized, malformed or unsupported tasks fail closed.
12. Every entity and task must be grounded in exact source spans from the inbound message or a trusted media transcription/extraction result. Model-generated quotations are not evidence.
13. The complete multi-intent plan is validated and durably recorded before execution. Task ordering and dependencies are explicit. An invalid task blocks the plan unless an explicit, tested independent-task policy allows safe partial execution.
14. Confidence is advisory only. It never substitutes for schema validation, permission, policy or approval.
15. New request, answer, help, correction, cancellation, resume, mixed request and unclear request are distinct typed dispositions. A generic YES/NO never advances a journey or approves an action without exact pending ownership.

## Journeys, approvals and execution

16. Journey answers are bound to actor, journey ID, question ID, expected state version, answer schema and inbound event ID. Stale or repeated answers cannot advance a newer question.
17. Every consequential action requires approval bound to actor, exact task/action hash, capability, parameters, plan version, expiry and one-time use.
18. Multi-task plans with approvals have a plan-wide approval barrier. No task executes while another required approval is missing or invalid, unless a separately declared and tested independent-task policy permits it.
19. Approval creation, delivery, expiry, revocation, consumption and audit are durable. The WhatsApp prompt states the exact action and material parameters.
20. Execution is deterministic code only. No model call is allowed inside a capability execution handler.
21. A timeout after a possible side effect is UNCERTAIN, not a normal failure. Never blindly retry. Reconcile with the downstream provider or require safe human resolution.
22. Recovery resumes persisted task/journey/action state. It does not reinterpret and replay the original message after durable effects may have occurred.
23. Outbound WhatsApp sends remain tracked by the existing action ledger. A successful send is not proof that the downstream business action succeeded.

## Security, privacy and provider boundaries

24. Green-API authorization and Meta webhook signatures are verified before Core sees an event.
25. Actor identity is derived from authenticated provider data, never model output.
26. Tenant isolation is enforced on every database read/write and capability call.
27. Secrets, credentials, raw media and sensitive personal data are not copied into prompts, plans, logs or audit records unless strictly necessary and explicitly governed.
28. All inbound text, media, documents, URLs and model output are untrusted data. Prompt injection is never policy or authority.
29. Media remains typed. Voice transcription, document intake, menu-photo extraction, buttons and locations must be explicit modality adapters with their own validation and recovery; they must not be flattened into untrusted text without provenance.

## Production rollout

30. Core 3.0 is introduced through an explicit actor-scoped canary. Wildcard/global activation is prohibited during rollout.
31. No canary is enabled until the selected actor's complete inbound route and every capability it can invoke have passed parity tests.
32. No global cutover occurs until all existing production capabilities and message types are mapped to Core-owned deterministic adapters or explicitly disabled with a safe user response.
33. Rollback switches the ingress deployment to a known-good Worker version. It does not route the same event through two natural-language decision engines.
34. Production proof includes deployed commit SHA, active Core version, migration state, provider webhook health, canary event IDs, outbound action receipts, downstream action receipts, and duplicate/retry tests.

## Release gates

- Full inventory of every Worker early return, natural-language dispatch branch, direct provider action and session mutation.
- Capability matrix: intent, existing handler, state owner, permission, approval, idempotency, recovery, response renderer, tests and migration status.
- Tests for exact evidence, adversarial prompt injection, wrong actor, invented entities, low confidence, multi-intent requests, mixed journey answers and unsupported capabilities.
- Journey tests for stale answer, generic YES, wrong question ID, changed state version, correction, cancellation, resume and new intent during a paused journey.
- Approval tests for changed parameters, cross-capability replay, cross-actor replay, expiry, revocation, duplicate confirmation and atomic multi-approval failure.
- Reliability tests for duplicate webhook, concurrent claim, lease expiry, stale claim token, process crash before/after side effect, downstream timeout and reconciliation.
- Compatibility tests proving each retained legacy domain operation is invoked only through a typed Core capability and cannot independently route natural language.
- Security tests for webhook authentication, sender fencing, tenant isolation, least privilege, data minimization and log redaction.
- Full unit/integration tests, migration replay, Worker dry-run and independent review against one exact commit.
- Explicit canary approval and live WhatsApp verification before expanding actor scope.

A release is blocked if any gate is untested, failing or cannot produce evidence. A green unit-test suite alone is not production readiness.

## Current implementation boundary

The Core 3.0 branch now contains:
- A preclaimed-event facade that reuses the Worker claim token instead of creating a second claim.
- Additive columns on the existing Worker event ledger for Core actor/hash binding and encrypted prepared/completion/recovery results.
- D1 callbacks that bind, fence and complete the exact existing Worker event.
- A Core 3.0 composition root that reuses the existing validated Core runtime and exposes one inbound-envelope entry point with no fallback.
- Core task, journey and approval records are encrypted at rest with authenticated row identity (actor, record ID, version and status).
- The current default adapter set is deliberately limited to `JOB_SEEKING`, `CV_REQUEST`, `APPLICATION_ANSWER_CORRECTION`, `FOOD_GROCERY_ORDER` and `RETAIL_SHOPPING`; these are marked `PREPARATION_ONLY`. Food/retail adapters are discovery/preparation, not live checkout. Other capabilities remain `DISABLED` until a deterministic adapter and parity evidence exist. No full-service cutover is implied.
- Source-bound validated interpretations can be passed from the existing Worker front door into the coordinator without making a second model call. The validator binds each branded envelope to its exact source string in memory; a different message cannot reuse it.
- Core 3.0 rejects answer/help/mixed journey dispositions unless the exact Core-owned journey ID, question ID and version match. Legacy synthetic journey references are not accepted as Core state.

These are foundation components only. The Worker has not yet been changed to call this entry point. The current production Worker still contains legacy orchestration paths. No Core 3.0 production canary, test run, merge or deployment is claimed.

## Remaining implementation sequence

1. Wire the authenticated Worker ingress to build the canonical envelope and call the Core 3.0 entry point after the existing sender lock and provider event claim, passing the exact `coreEnvelope` already validated by the front-door interpreter so there is only one interpretation pass.
2. Reconcile or explicitly adapt legacy session journeys to Core's durable journey IDs/questions/versions. Until then, any request whose ownership depends on an unreconciled legacy journey must fail closed rather than advance either state engine.
3. Preserve and connect the outbound action ledger, event phases, voice/document/image/location preprocessing, and recovery callbacks without double-claiming or double-sending.
4. Move every Worker direct natural-language branch behind a typed capability adapter. The session engine must cease to be an independent request orchestrator.
5. Complete adapter parity for all existing mrAI services and their durable state owners. Keep incomplete capabilities disabled; do not silently fall back.
6. Add architecture tests that fail if the production Worker invokes legacy raw-message orchestration after Core owns the event.
6. Run the full test/migration/build gates when GitHub Actions capacity is available; then conduct a controlled canary and verify live WhatsApp behavior before expansion.
