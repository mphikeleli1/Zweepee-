# Core execution boundary audit

Status: source inspection only; not a runtime or deployment sign-off.

Branch: `fix/whatsapp-greeting-capability-and-pending-owner`

## Confirmed remaining boundaries

| Area | Current source evidence | Required consolidation |
|---|---|---|
| WhatsApp orchestration | `src/worker.js` constructs `WhatsAppSessionEngine` and still dispatches substantial inbound work through it. | Move each remaining journey behind the existing Core inbound coordinator and capability adapters before retiring the session engine. |
| Employment | `src/worker.js` and `src/whatsapp/sessionEngine.js` still construct/use `JobSeekerOnboardingEngine` and `EmploymentJourneyEngine`. | Move durable employment journey state and transitions behind the existing Core employment capability; preserve existing candidate data and consent records. |
| Legacy execution compatibility | `src/whatsapp/sessionEngine.js` still imports `AgentExecutionEngine` from `src/lib/executionEngine.js`, while that module was retired. The session engine still calls `this.executionEngine.get`, `executeApproved`, `beginPortalHandoff`, `recordUserReportedSubmission`, and `prepare`. | Migrate these exact operations to Core's execution/task/approval APIs and compatibility store. Do not restore a second execution engine or simply delete the calls. |
| Universal execution composition | `src/whatsapp/sessionEngine.js` constructs `createUniversalExecutionRuntime(env)`; Worker obtains the service through `sessionEngine.universalExecution`. | Move runtime composition to the Worker/Core composition boundary and inject the one shared service where compatibility is still required. Then remove session-engine ownership. |
| Food fulfilment | `src/worker.js` retains `fulfillVerifiedFoodOrder` and direct orchestration around legacy restaurant order state. | Route fulfilment and tracking through the existing universal merchant order, payment and courier coordinators; retain only a thin provider adapter at the edge. |
| Core compatibility state | `src/core/runtime.js` still composes `createLegacyStateReader` and `createLegacyFoodStateStore` over Worker DB. | Treat these as temporary, explicitly fenced compatibility reads/writes. Migrate data only through the established ownership-checked handover; do not point Core task state at Worker DB. |

## Immediate build blocker

The retired `src/lib/executionEngine.js` is still imported and instantiated by `src/whatsapp/sessionEngine.js`. The same file retains live calls to its old method contract. Removing the import/constructor alone would leave runtime failures; restoring the retired engine would recreate the duplicate execution authority. This boundary must be migrated deliberately before the old session-engine execution path can be considered retired.

## Recovered legacy submission contract

The original implementation was recovered from the repository history (not restored to the branch). Its exact lifecycle is:

- `prepare` creates an actor-owned `agent_executions` row in `AWAITING_APPROVAL` with a SHA-256 hash of the full payload and a ten-minute approval expiry.
- `executeApproved` checks actor identity, explicit approval, exact payload hash and expiry; atomically claims the row before invoking a destination adapter with the execution ID as idempotency key.
- A verified provider receipt alone moves the record to `COMPLETED`. Ambiguous exceptions become `EXECUTION_UNCERTAIN` and must not be retried blindly.
- If no provider adapter is configured, the state remains unsubmitted and the user may be offered an allowlisted official-portal handoff. Handoff records `AWAITING_USER_PORTAL` and extends the reference-tracking window.
- A user-supplied reference is recorded as `USER_REPORTED_SUBMISSION` / `AWAITING_PROVIDER_VERIFICATION`, never as provider-confirmed completion.
- A signed, fresh provider callback may move only a matching actor-owned portal submission to `COMPLETED` with `PROVIDER_VERIFIED` evidence.
- Status lookup is actor-scoped and returns the user-facing reference, portal and proof status without exposing another actor's record.

The current Core `mrai_executions` lifecycle uses a different state model (`PREPARED/APPROVED/SUBMITTED/SUCCEEDED/FAILED/UNKNOWN`) and cannot be substituted by renaming methods. The old configured submission adapter is also not equivalent to the current Core connector registration: the current partner adapter is registered by provider ID/domain, while the retired engine looked up adapters by destination. A correct migration must bridge these differences explicitly, preserve existing `agent_executions` rows and use the shared Core approval gate. No execution route should be enabled until this is implemented and tested.

## Required order

1. Replace the old session-engine submission methods with Core-owned task/execution operations, including status, approval, portal handoff and user-reported-reference capture.
2. Move universal execution runtime construction out of `WhatsAppSessionEngine`; inject a single instance from the composition root.
3. Migrate employment journeys and durable candidate state to the existing Core employment adapter without losing consent or profile records.
4. Migrate food fulfilment to the existing universal merchant order lifecycle and remove Worker-level duplicate orchestration.
5. Complete compatibility data handover only after actor ownership, row counts, checksums and recovery behaviour are proven.
6. Retire the remaining session engine only after every live inbound journey is Core-routed and regression-tested.

## Verification status

- Source files inspected on the authorised branch.
- Recovered the original execution engine implementation from Git history to establish the exact legacy payload-hash, expiry, approval, portal-handoff, user-reference and provider-proof contract; the historical file was not restored.
- A static architecture-audit guard was added to report unresolved relative JavaScript imports.
- The audit script has not been run.
- Tests, builds, database migrations, merges and deployments have not been run or performed.
- No claim is made that the deployed Worker matches this branch.
