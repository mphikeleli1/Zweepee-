# External action coverage audit

Audit date: 2026-12-10
Audited branch: `security/critical-hardening`

This inventory distinguishes active production paths from adapter code that is not wired into the Worker. A successful database claim is not the same as provider confirmation; uncertain provider outcomes must remain quarantined.

## Active external side-effect paths

| Path | Durable control found | Ambiguous outcome handling | Assessment |
|---|---|---|---|
| WhatsApp replies emitted while processing an inbound message | `whatsapp_inbound_actions`, unique by provider + inbound message ID + action key; claim before send; provider reference recorded after acknowledgement | `UNCERTAIN`; no automatic resend; individual evidence-based reconciliation route | Covered by migration 0042 and the tracked transport wrapper. |
| Food payment initialization | Order-level payment initialization claim/state and stable order payment reference; scheduled stale-claim quarantine | Stale `PROCESSING` becomes `UNCERTAIN`; no second checkout initialization | Covered at the food-order workflow level. |
| Paystack payment webhook | Provider event idempotency key and durable payment/order state; payment reconciliation event for unmatched or unapplied verified charges | Event is not silently discarded; reconciliation record is persisted before acknowledgement | Covered. |
| Courier booking after food payment | Order-level atomic booking claim plus provider `Idempotency-Key: orderId`; booking reference persisted | Only provider response explicitly proving no booking and safe retry permits another attempt; otherwise `UNCERTAIN` | Covered. |
| Restaurant/courier/customer food notifications | Per-recipient/per-purpose notification state and claims in the food order/outbox workflow | Stale or ambiguous sends are quarantined; no blind resend | Covered by domain-specific notification state, separate from inbound message ledger. |
| Food refunds | Refund claim/record, stable refund reference, one-shot Paystack call, finish/uncertain state and provider lookup by reference | Ambiguous result is retained for reconciliation; duplicate request does not create another refund | Covered by the refund workflow. |
| Google Workspace writes (Gmail send, Calendar create, Docs create, Drive create/update/rename/move/share/trash) | D1-backed execution service; exact preview approval; atomic state transition keyed by execution ID; encrypted operation/submission/evidence | Provider exception or failed verification becomes `UNKNOWN`; execution is not run again from the prepared state | Covered against automatic duplicate execution. The execution ID is an internal deduplication key, not a provider idempotency header. Google APIs do not all accept a true provider idempotency key, so `UNKNOWN` still requires provider-side reconciliation. |
| Employment application submission (Lever) | Individual candidate approval; atomic `QUEUED -> SUBMITTING` claim; stale `SUBMITTING` claims are now changed to `SUBMISSION_UNCERTAIN` with an event record | Timeout/unknown response or a worker crash becomes `SUBMISSION_UNCERTAIN`; never automatically resubmitted | Covered against automatic duplicate applications; stale crash claims are now visible. |
| Employment candidate notifications | Durable notification row, `QUEUED -> SENDING` claim, attempt count | Stale `SENDING` becomes `UNCERTAIN`; no automatic resend | Covered. |
| Employment employer outreach | Query is deliberately hard-disabled (`WHERE 1 = 0`) | No external send currently occurs through this queue | Safely disabled, not an active integration. |

## Adapter code not currently wired into a live Worker path

The following code exists but no call site was found in the Worker/session-engine paths audited on this branch. Do not treat it as production-ready or covered by the active workflow controls until it is wired and tested:

- Flight ticket issue / auto-check-in adapter (`FlightIssueService`, Aeronology/OneCheckin): no Worker instantiation or call to `processAndIssueTicket` was found. The adapter itself does not implement a durable pre-issue claim. It must receive a booking-level idempotency/reconciliation ledger before activation.
- Paystack payout subaccount creation: adapter method exists, but no production call site was found.
- PayShap/Stitch payment initiation and refund methods: adapter methods exist, but no production call site was found. Refund is explicitly not implemented.
- Paystack generic payment-session/payment-request methods: explicitly throw as unimplemented.

## Important limits and follow-up controls

1. The inbound WhatsApp action ledger tracks outbound WhatsApp sends made through the transport wrapper in the inbound handler. Scheduled food and employment notifications use their own durable outboxes and are not silently assumed to be covered by that wrapper.
2. Whole-event WhatsApp replay is permitted only when the event has no recorded outbound action rows. If any action exists, operators must reconcile each action individually before the inbound event can be marked RETRYABLE; this prevents replaying a message after a send may already have occurred.
2. The inbound send action key uses deterministic send order plus a request fingerprint. If a future code change reorders multiple sends in the same inbound handler, replay identity may change. Before changing send order in a handler, add explicit semantic action keys or preserve the existing order; do not assume an ordinal is stable across refactors.
3. Google Workspace's execution record prevents mrAI from automatically repeating a write, but Google endpoints do not uniformly support idempotency keys. An `UNKNOWN` execution must be reconciled against Google before any operator-authorised new attempt.
4. A verified provider response followed by a D1 persistence failure can leave an action in a stale processing state. Stale claims must remain visible and be reconciled against provider evidence; never reset them to pending just because the lease expired.
5. Generic execution reconciliation is now exposed through authenticated `GET /api/v26/execution/operations/review` and evidence-backed `POST /api/v26/execution/operations/review/resolve`. The queue lists Google/universal `UNKNOWN` records and legacy `EXECUTION_UNCERTAIN` plus stale `EXECUTING` records. It exposes only safe metadata, never encrypted operation/submission payloads. Resolution is conditional and audited in the same D1 batch; it can mark an action completed or failed, but never replays it. Configure the dedicated `EXECUTION_OPERATIONS_REVIEW_TOKEN` and apply migration 0044 before use.
6. No production deployment is implied by this audit. Migrations 0042–0044 are on the draft PR branch and must be applied through the controlled main-branch deployment process before these controls are live.

## Follow-up fix (2026-12-10)

- Whole-event WhatsApp retry now checks the outbound action ledger in the correct `WHATSAPP_INBOUND` branch. If any outbound action exists, whole-event replay is rejected with HTTP 409 until each action is reconciled individually. The check fails closed for missing or malformed counts. This closes a misplaced-guard defect that previously left the intended protection unreachable.

## Audit conclusion

The active food transaction, Google Workspace, employment application, and notification paths have domain-specific durable claims and fail-closed uncertainty handling. The new inbound action ledger closes the previously identified gap for WhatsApp sends made during inbound handling. Dormant payment/travel adapters are explicitly not counted as covered. This inventory is a branch-level code audit, not a claim that every future integration or provider has been live-tested.
