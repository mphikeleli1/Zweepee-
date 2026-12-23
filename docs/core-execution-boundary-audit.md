# Core execution boundary audit

Status: source inspection only; not a runtime or deployment sign-off.

Branch: `fix/whatsapp-greeting-capability-and-pending-owner`

## Confirmed remaining boundaries

| Area | Current source evidence | Required consolidation |
|---|---|---|
| WhatsApp orchestration | `src/worker.js` constructs `WhatsAppSessionEngine` and still dispatches substantial inbound work through it. | Move each remaining journey behind the existing Core inbound coordinator and capability adapters before retiring the session engine. |
| Employment | `src/worker.js` and `src/whatsapp/sessionEngine.js` still construct/use `JobSeekerOnboardingEngine` and `EmploymentJourneyEngine`. | Move durable employment journey state and transitions behind the existing Core employment capability; preserve existing candidate data and consent records. |
| Legacy execution compatibility | `src/whatsapp/sessionEngine.js` still imports `AgentExecutionEngine` from `src/lib/executionEngine.js`, while that module was retired. The session engine still calls `this.executionEngine.get`, `executeApproved`, `beginPortalHandoff`, `recordUserReportedSubmission`, and `prepare`. | Migrate these exact operations to Core's execution/task/approval APIs and compatibility store. Do not restore a second execution engine or simply delete the calls. |
| Universal execution composition | The inbound Worker constructs one Core execution runtime and injects it into `WhatsAppSessionEngine`; session code no longer creates a separate runtime when invoked through the Worker. | Keep all request paths on the same composition boundary and remove the constructor fallback once all callers inject Core runtime. |
| Food fulfilment | `src/worker.js` retains `fulfillVerifiedFoodOrder` and direct orchestration around legacy restaurant order state. | Route fulfilment and tracking through the existing universal merchant order, payment and courier coordinators; retain only a thin provider adapter at the edge. |
| Core compatibility state | `src/core/runtime.js` still composes `createLegacyStateReader` and `createLegacyFoodStateStore` over Worker DB. | Treat these as temporary, explicitly fenced compatibility reads/writes. Migrate data only through the established ownership-checked handover; do not point Core task state at Worker DB. |

## Immediate build blocker

The retired `src/lib/executionEngine.js` is no longer imported by `src/whatsapp/sessionEngine.js`. Its submission lifecycle is now exposed through Core `ExecutionService` methods and Core's D1 compatibility store. The existing rows are retained; there is no parallel engine. Partner execution is a fallback after a destination-specific direct Core provider, and official portal handoff is restricted to the destination's configured submission-channel URLs. The migration remains unverified until tests/build and runtime configuration are checked.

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

1. Verify the Core-owned submission compatibility lifecycle, including status, payload-hash approval, single-use execution claim, provider receipt, portal handoff and user-reported-reference capture.
2. Ensure every Worker caller injects the single Core execution runtime; remove the temporary constructor fallback.
3. Migrate employment journeys and durable candidate state to the existing Core employment adapter without losing consent or profile records.
4. Migrate food fulfilment to the existing universal merchant order lifecycle and remove Worker-level duplicate orchestration.
5. Complete compatibility data handover only after actor ownership, row counts, checksums and recovery behaviour are proven.
6. Retire the remaining session engine only after every live inbound journey is Core-routed and regression-tested.

## Verification status

- Source files inspected on the authorised branch.
- The stale `AgentExecutionEngine` import and constructor were removed from WhatsApp; the session path now uses Core `ExecutionService` only.
- Core `ExecutionService` and `D1ExecutionStore` now own the legacy submission lifecycle over existing rows, with payload-hash approval, actor ownership, atomic claim, verified provider receipt, exact official-channel portal URL validation and unverified user-reference capture.
- The Worker inbound composition root now creates and injects the Core execution runtime.
- Regression tests were added for preparation, provider execution, portal URL rejection and user-reference capture; they have not been run.
- Recovered the original execution engine implementation from Git history to establish the exact legacy payload-hash, expiry, approval, portal-handoff, user-reference and provider-proof contract; the historical file was not restored.
- A static architecture-audit guard was added to report unresolved relative JavaScript imports.
- The audit script has not been run.
- Tests, builds, database migrations, merges and deployments have not been run or performed.
- No claim is made that the deployed Worker matches this branch.
