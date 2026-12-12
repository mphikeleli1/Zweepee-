# Recovery payment exceptions are recorded but not operationally resolvable

## Finding

The recovery-payment webhook persists several exceptional outcomes in `payment_reconciliation_events`, but the current operator workflow does not expose or resolve those rows. This leaves a durable audit record without a complete operational recovery path.

## Verified code path

In `src/worker.js`, the Paystack charge-success handler first looks up a replacement-delivery offer by its payment reference.

It inserts a `NEEDS_RECONCILIATION` row when:

1. The signed charge does not match the exact recovery amount, ZAR currency, or one-courier split (around lines 2266–2294).
2. The recovery payment evidence cannot be committed to the recovery offer (around lines 2296–2319).
3. The payment is verified but the Picup quote has expired, so no courier booking is attempted (around lines 2321–2328).

The schema in `migrations/0019_payment_reconciliation.sql` stores provider, provider event ID, payment reference, amount, currency, status, received time, and a resolution note. It has no recovery-offer identifier, transaction ID, structured exception type, or operator-resolution evidence fields.

The existing recovery refund reconciliation route, `GET /api/v25/food/recovery-refunds/reconcile`, reconciles a refund by approval ID; it does not resolve a payment exception or restore a recovery payment to a dispatchable state.

The operations review queue in `src/worker.js` loads orders, inbound events, actions, recovery refunds, notifications, and other work queues, but does not query `payment_reconciliation_events`. Therefore these recovery-payment exceptions are not surfaced in that queue.

The original-order payment endpoints `/api/v25/food/payments/reconcile` and `/api/v25/food/payments/reconcile/evidence` operate on `restaurant_orders` and the original food payment reference. They do not reconcile a `restaurant_food_delivery_recovery_quotes` payment reference.

## Customer and operational impact

A customer can pay a replacement-delivery charge and then have the payment recorded as exceptional, while the exception is not available in the normal operations queue and has no dedicated evidence-based resolution path. In the expired-quote case, the system correctly blocks courier booking, but the payment remains in a manual dead end unless staff can discover the database record outside the supported workflow.

This is distinct from the previously documented orphaned checkout initialization gap: this finding concerns a charge-success event that has arrived, but whose recovery-payment exception cannot be worked through the supported operator interface.

## Required closure

- Surface unresolved recovery-payment exceptions in the authenticated operations queue, with strict pagination/limits and no sensitive payment credentials.
- Persist enough structured linkage to identify the exact recovery offer, provider transaction, expected amount/split, and exception reason.
- Add a dedicated operator reconciliation workflow that fetches fresh Paystack evidence for the exact saved reference and validates transaction ID, amount, currency, paid timestamp, and one-courier/platform split.
- Do not turn an expired quote back into a dispatchable offer. A verified late payment must remain non-bookable until a new quote is obtained and explicitly approved by the customer, or a separately approved refund path is completed.
- For mismatched payment evidence, preserve quarantine and require explicit human review; never infer that the payment is valid from the webhook record alone.
- Make resolution atomic, idempotent, auditable, and protected by the appropriate independent reviewer controls. Add tests for each exception branch, duplicate webhooks, stale offers, and concurrent operator actions.

## Scope and safety

Documentation only. No runtime code, payment state, refund eligibility, refund execution, courier dispatch, or customer messaging behavior is changed by this finding. No automatic refund or automatic rebooking is proposed.
