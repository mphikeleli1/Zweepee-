# Verified recovery payment after quote expiry has no supported refund route

## Scope

Documentation-only audit finding. No refund eligibility, payment settlement, booking, or automatic refund behavior is changed.

## Verified behavior

1. Recovery payment initialization requires the approved Picup quote to be unexpired.
2. A customer can complete a Paystack checkout that was initialized while the quote was valid, but the payment webhook can be processed after the quote expires.
3. `markFoodDeliveryRecoveryPaymentVerified` verifies the exact payment evidence and records `payment_state='VERIFIED'`, but sets the offer state to `UNCERTAIN` unless both the recorded paid timestamp and the current processing time are before quote expiry.
4. For this expired-quote case, the order is marked `courier_booking_state='UNCERTAIN'` with `RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY`. No courier booking is attempted, and a payment reconciliation event is recorded.
5. `FoodDeliveryRecoveryRefundService.requestRefund` currently accepts a verified recovery payment only when:
   - the offer is `REJECTED`, the original order remains paid, and courier booking is `REJECTED` with no booking ID; or
   - the offer is `BOOKED` and its delivery is `FAILED`, with matching booking IDs.
6. The `UNCERTAIN` expired-quote state satisfies neither refund eligibility branch. The independent reviewer claim repeats the same restrictions.

## Impact

The customer can be charged for replacement delivery, while the expired quote correctly prevents dispatch. The payment is durably flagged for reconciliation, but the existing controlled recovery-refund workflow cannot accept a refund request for this exact state. The charge can therefore remain unresolved without an available supported refund route.

This is distinct from the recovery payment initialization crash gap: here the payment itself is verified, but the quote has expired before webhook processing completes.

## Required closure

Add a narrowly scoped, controlled refund eligibility branch for the exact expired-quote state, subject to fresh atomic checks:

- recovery payment is VERIFIED and its reference, amount, currency, transaction ID, and split evidence match the persisted payment;
- offer is UNCERTAIN specifically because the quote expired (`RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY`), not because the provider booking outcome is uncertain;
- no recovery courier booking ID exists on the offer or order;
- no courier booking is processing, booked, or otherwise potentially created;
- the original order remains paid and split-verified;
- no existing refund ledger entry or conflicting reconciliation resolution exists.

Keep the existing two-person approval/review separation, one-shot Paystack submission, and provider-backed refund reconciliation. Do not make this an automatic refund. Add tests for webhook processed after expiry, paidAt before expiry but webhook after expiry, paidAt after expiry, booking ID present, and booking outcome uncertain for a different reason. The latter must remain ineligible until courier evidence is reconciled.

## Decision

Treat this as a production blocker for the recovery-payment expiry path until a supported manual resolution is available. Do not broaden all `UNCERTAIN` offers into refund eligibility; distinguish expired-quote payment from uncertain courier-booking outcomes.
