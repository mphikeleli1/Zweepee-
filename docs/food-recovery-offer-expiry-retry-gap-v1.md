# Food delivery recovery offer expiry and decline retry gap

## Scope

Documentation-only audit finding. No runtime recovery, payment, refund, approval, or courier behavior is changed.

## Verified behavior

- The recovery quote worker selects eligible orders only when `recovery_quote_state='NOT_STARTED'`.
- Once a replacement quote is created, `finishFoodDeliveryRecoveryQuote(orderId, 'OFFERED')` changes the order-level recovery state from `PROCESSING` to `OFFERED`.
- Customer decline changes the individual recovery offer to `DECLINED`; it does not reset the order-level recovery state.
- `expireFoodDeliveryRecoveryOffers` changes only `PENDING_APPROVAL` offers to `EXPIRED`; it does not reset the order-level recovery state.
- The next scheduled quote search still requires `recovery_quote_state='NOT_STARTED'`.
- The candidate exclusion list ignores `DECLINED` and `EXPIRED` offer rows, but that does not help because the order-level state remains `OFFERED`.

## Impact

If a customer declines a replacement courier quote, or allows it to expire before approval, the original order remains paid, split-verified, READY, and without a courier booking. However, the scheduled recovery quote worker will not generate another offer because the order remains `recovery_quote_state='OFFERED'`.

This can leave a legitimate paid order permanently stuck without another replacement-delivery quote, even though the previous offer was declined or expired and no recovery payment was taken.

The same gap applies when an approval is consumed but payment is not initialized before the quote expires: the offer can remain `APPROVED`, and the order-level state remains `OFFERED`. The payment claim correctly refuses an expired quote, but no safe transition returns the order to quote discovery.

## Existing safeguards

- Quote generation requires the original food order to be paid, split-verified, restaurant READY, and without a courier booking.
- Approval is bound to the exact order, quote payload hash, customer, and expiry.
- Payment initialization requires a current unexpired quote.
- No replacement booking can occur without verified recovery payment and a valid quote.
- The failure is fail-closed: it does not create a duplicate payment or courier booking.

## Required product/engineering decision

Define the intended retry policy for a declined or expired replacement-delivery offer. Recommended safe behavior:

1. For `DECLINED` or expired unpaid offers only, atomically return the order-level recovery quote state to `NOT_STARTED` after confirming the order remains paid, split-verified, READY, has no courier booking, and no recovery offer/payment is in an active or uncertain state.
2. Do not reset after `APPROVED` while its quote remains valid, after payment initialization begins, or for `PAYMENT_VERIFIED`, `BOOKING_PROCESSING`, `BOOKED`, or `UNCERTAIN` states.
3. For an approved but expired unpaid offer, first transition the offer to an explicit expired state only if payment initialization is still `NOT_STARTED`, payment is `NOT_STARTED`, and no payment reference exists. Then apply the same guarded reset.
4. Bound retries (for example, a small maximum number of replacement quotes per order) and record each attempt; otherwise repeated decline/expiry can create an unbounded quote loop.
5. Add tests for decline → new quote eligibility, pending expiry → new quote eligibility, approved-but-unpaid expiry → new quote eligibility, and proof that payment-started/uncertain/verified offers never reset.

## Decision

Treat this as a production-readiness gap in replacement-delivery recovery. Keep current fail-closed behavior until a retry limit and guarded reset policy are approved and tested. Do not reset the order state broadly or allow a new quote while any prior payment or booking outcome is uncertain.
