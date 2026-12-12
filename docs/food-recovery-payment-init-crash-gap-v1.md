# Food delivery recovery payment initialization crash gap

## Scope

Documentation-only audit finding for replacement-courier checkout. No runtime code, refund eligibility, payment state, or courier behavior is changed.

## Verified flow

1. `claimFoodDeliveryRecoveryPaymentInitialization` durably saves the recovery payment reference and sets initialization `PROCESSING`, payment `PENDING`, and offer `PAYMENT_PENDING`.
2. The Worker calls Paystack to initialize checkout, then persists the authorization URL via `saveFoodDeliveryRecoveryPaymentInitialization`, which moves initialization to `READY`.
3. The scheduled Worker quarantines stale recovery initialization claims after five minutes by setting initialization to `UNCERTAIN`; it does not reset or blindly retry them.
4. The signed Paystack charge webhook routes recovery references to `markFoodDeliveryRecoveryPaymentVerified`. Settlement requires initialization `READY`, payment `PENDING`, and offer `PAYMENT_PENDING`.
5. The inspected recovery-refund reconciliation route handles refunds, not recovery checkout charges. No recovery-payment evidence-reconciliation route was found.

## Failure window

If Paystack creates a checkout session but the Worker crashes before saving its authorization URL, the row remains `PROCESSING` and later becomes `UNCERTAIN`. If the customer nevertheless pays through that session, the charge webhook finds the saved reference but settlement rejects the row because it is no longer in the required `READY/PENDING/PAYMENT_PENDING` state. The webhook records `NEEDS_RECONCILIATION`; it does not verify the recovery payment or authorize courier booking.

The customer may therefore have paid for replacement delivery while the system cannot automatically recognize the payment or proceed with booking.

## Existing containment

- The stable payment reference is persisted before the provider call.
- Stale claims are quarantined, not reset for blind retry.
- The webhook checks exact ZAR amount and verified split evidence.
- Failed settlement is recorded for reconciliation and does not trigger courier booking.
- No second checkout is automatically initialized.

These safeguards prevent duplicate charges and unauthorized dispatch, but do not recover a legitimate charge from the orphaned checkout session.

## Required closure

Before production reliance on replacement-courier payments:

1. Add a recovery-payment evidence-reconciliation route using the exact saved recovery reference.
2. Verify directly with Paystack: transaction identity, exact amount, currency, one-courier split, subaccount/platform allocations, and paid timestamp.
3. Allow deterministic settlement from `UNCERTAIN` only after fresh provider evidence matches the persisted claim.
4. Never create a second checkout unless Paystack authoritatively proves the first session is invalidated or incapable of payment.
5. Add crash-point tests before provider initialization, after session creation but before URL persistence, webhook before and after stale quarantine, and successful evidence reconciliation.
6. If the quote has expired, verified payment must remain non-bookable/manual-review until a new quote is explicitly approved. No booking against an expired quote.

## Decision

Treat this as a production blocker for replacement-courier checkout until provider-backed recovery and crash-point tests exist. Keep current fail-closed behavior: do not reset uncertain claims, create a second charge, or book a courier from an unverified recovery payment.
