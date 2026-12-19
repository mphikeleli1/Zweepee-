# Core 3.0 production gap register

Status: OPEN. This register is a release blocker list, not a claim of production readiness.

## P0 — must be closed before production cutover or widening the canary

1. **Complete deterministic capability parity.** Implement and contract-test a real adapter for every canonical intent in `src/core3/intentManifest.js`. Reuse proven domain operations behind Core 3 adapters; do not route to the legacy natural-language dispatcher. A mapped name is not implementation evidence.
2. **Typed WhatsApp controls.** Implement and test button-ID actions, exact approval buttons, location handling, and their provider-specific provenance. Until then, Core 3 intentionally asks for clarification on button/location input.
3. **Legacy state continuity.** Inventory all active `mrai_journey_state`, session KV, Durable Object, domain tables and queue state. Build reviewed, idempotent, versioned imports for each supported state shape. Unknown fields or ambiguous active journeys block that actor's cutover; never clear the legacy source during import.
4. **Single Worker ingress.** The exact-allowlist canary now calls `createCore3Runtime().handleInbound()` after the existing D1 event claim and sender-lock acquisition. The current cutover is deliberately narrow: typed Green-API text only. Voice, buttons, locations, media and other providers fail closed as retryable; they do not fall through to legacy dispatch. Before widening, every message type in scope must enter Core 3 and legacy natural-language routing must remain unreachable for those actors.
5. **Outbound response and approval rendering.** A D1-backed encrypted outbound ledger now persists canary replies before delivery, claims each reply once, records provider acceptance, and quarantines ambiguous or expired sends instead of blindly retrying. Approval rendering is not yet integrated into the Worker: before task execution is enabled, render exact action, target, amount/recipient and expiry; bind buttons to one approval ID/task hash. Never treat a plain YES as a general approval.
6. **Background scheduling ownership.** Immediate request dispatch is actor/event scoped. Any scheduled retry or recovery worker must acquire a fresh sender/actor execution lease, use the same durable outbox, and reconcile before retry. No global sweep may execute work without actor-level fencing.
7. **D1 and secrets.** Validate migrations 0065 and 0066 against a production-like copy of the current schema. Confirm the live `EXECUTION_DATA_ENCRYPTION_KEY`, stable `CORE3_IDENTITY_HMAC_KEY` and `USER_PASSPORT_DO` binding exist before runtime activation. The identity HMAC key must not be rotated without a full actor/operation re-key migration. Never rotate the encryption key without a data re-encryption plan.
8. **Evidence.** Run the full Core 3 suite, full repository suite, migration validator, static boundary audit, Worker build/dry-run and failure-injection tests. Capture actual outputs; no static-source check substitutes for execution.

## P1 — before expanding beyond the first canary

- Exercise duplicate webhooks, altered duplicate payloads, out-of-order messages, expired sender leases, concurrent approvals, crashes before/after provider side effects, queue retries and provider timeouts.
- Exercise partial completion of multi-intent plans, dependency failure, cancellation, corrections, stale approval buttons and journey version conflicts.
- Verify outbound delivery replay, recovery notifications, operator reconciliation and audit traceability.
- Import and compare representative existing user journeys without mutating their legacy records; obtain explicit evidence of parity before actor cutover.
- Exercise rollback with a real production backup and prove that the previous Worker can resume safely without duplicate side effects.

## Current verified state

- Branch is based directly on production `main` at `21bf80b5bd3bb4198c113835b77d9fa35abf38c4`.
- Core 3 foundation modules, migration, focused tests, and static release audit exist on the branch.
- Production Worker has not been switched to Core 3; no PR has been merged and no deployment is claimed.
- The exact-allowlist canary Worker path now invokes Core 3 for Green-API text, uses the existing inbound D1 claim and sender-lock fence, and writes replies to the encrypted outbound ledger before provider delivery. It remains branch-only and has not been deployed or exercised against a live canary. Non-canary actors continue through the existing production path.
- Journey answers now persist their exact next-response text with the event-fenced advance. On a retried inbound event, Core 3 looks up that prior advance before reinterpreting the text, allowing the Worker to recreate the missing outbound reply without advancing the journey twice. This path has focused regression tests, not executed test evidence.
- A saved task plan that is replayed after a transient scheduler or delivery failure now receives an honest recorded-but-not-completed acknowledgement instead of leaving the inbound webhook in an endless retry loop.
- Expired execution-lease promotion is now scoped to the actor whose sender fence is held; the executor rejects unscoped recovery requests. Focused regression coverage was added, but has not been executed.
- The first runtime-assembly inspection exposed a missing `dispatchPending()` executor method, which made scheduler construction fail. The durable outbox dispatcher is now implemented; sender-fence callbacks are required and rechecked before operation claims, provider execution, reconciliation and scheduler staging. Regression tests were added but not executed.
- Automated tests and migration validation have not been executed in this environment.
