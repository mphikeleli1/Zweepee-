# Recovery payment mismatch leaves the offer in PAYMENT_PENDING

## Finding

When a signed Paystack recovery charge-success webhook fails the exact amount, currency, split, or paid-timestamp checks, the Worker records a `NEEDS_RECONCILIATION` event and acknowledges the webhook, but does not transition the associated recovery offer out of `PAYMENT_PENDING`.

## Verified path

In `src/worker.js`, the recovery payment handler:

1. Loads the offer by its saved payment reference.
2. Checks ZAR currency, exact expected courier-plus-platform amount, verified one-courier split, and a valid paid timestamp.
3. On any mismatch, inserts a `payment_reconciliation_events` row with `NEEDS_RECONCILIATION`.
4. Completes the webhook idempotency record and returns HTTP 202 with `paymentRecorded:false`.

That branch does not call `markFoodDeliveryRecoveryPaymentVerified`, nor does it update the offer's `payment_state`, `offer_state`, or payment initialization state.

The offer therefore remains `payment_state='PENDING'`, `offer_state='PAYMENT_PENDING'`, and normally `payment_initialization_state='READY'`, despite a charge-success event requiring investigation.

The payment claim method only allows initialization from `APPROVED` with `NOT_STARTED` initialization/payment states, so it does not simply create a new checkout. However, the persisted offer remains presented internally as awaiting payment, with no explicit quarantined mismatch state.

The operations review queue's recovery-offer join only selects latest offers in `UNCERTAIN`, `BOOKED`, or `REJECTED`; it excludes `PAYMENT_PENDING`. The queue also does not list `payment_reconciliation_events`. Thus this exact mismatch can be absent from the recovery details shown to operators, even though its parent order may appear for an unrelated rejected courier state.

## Risk

A real charge-success event with an amount/split mismatch can leave the recovery journey looking like an ordinary unpaid checkout. Staff lack a reliable in-product signal that the provider reported a charge requiring reconciliation. This risks confusion, inappropriate customer prompts, and delayed handling of money already taken.

This finding does not assert that a second payment is automatically created: the single-use initialization claim prevents a fresh initialization from this state. The defect is the missing quarantine transition and missing operator visibility.

## Required closure

- Atomically mark the recovery offer and payment as an explicit mismatch/quarantined state when a signed charge-success event fails amount, currency, split, or timestamp validation.
- Persist the provider transaction ID and structured mismatch reason, linked to the exact approval ID and payment reference.
- Ensure the offer cannot be treated as unpaid, reinitialized, or dispatchable while quarantined.
- Surface the exception in the authenticated operations queue with safe metadata.
- Add an evidence-based operator path that fetches fresh Paystack data and validates exact transaction, amount, currency, timestamp, and split. Do not infer validity from the webhook alone.
- Require independent review for any state resolution; keep mismatched payment quarantined until resolved. No automatic refund or courier booking.
- Add regression tests for each mismatch type, duplicate webhook delivery, stale offer handling, and queue visibility.

## Scope

Documentation only. No runtime code, payment/refund policy, customer messaging, or courier behavior changed.
