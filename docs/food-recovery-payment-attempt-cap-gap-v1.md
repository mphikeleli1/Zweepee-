# Recovery payment can be accepted after courier attempt cap is exhausted

## Scope

Documentation-only production audit finding. No payment, courier, refund, or retry behavior is changed.

## Verified code path

1. Original courier booking claims increment `restaurant_orders.courier_booking_attempt_count`.
2. Original booking claims are allowed only while `courier_booking_attempt_count < 3`.
3. When the third attempt is exhausted, `markCourierBookingRetryExhausted` leaves the order in `courier_booking_state='REJECTED'`.
4. The recovery quote candidate query selects paid, split-verified, READY orders with no booking and `courier_booking_state='REJECTED'`; it does not exclude orders whose booking attempt count has reached three.
5. Recovery payment initialization claims an approved offer based on payment/offer state and quote expiry. It does not check the order's courier attempt count.
6. The recovery booking claim increments the same `courier_booking_attempt_count` and requires it to be less than three.
7. Therefore, an order already at three attempts can receive a replacement quote and accept the separate delivery payment, but the recovery booking claim cannot succeed. The scheduled recovery booking candidate remains `PAYMENT_VERIFIED` and is selected again, while each claim fails its conditional update. No courier booking is attempted and the customer has already paid.

## Customer and operational impact

This is a charge-before-fulfilment dead end. A customer can pay for replacement delivery when the system already knows its shared booking-attempt limit prevents the replacement booking. The existing claim correctly prevents a fourth attempt, but the payment path does not preflight that constraint and the scheduler does not terminalize or alert on this specific claim failure.

## Required closure

Choose and enforce one consistent policy before accepting replacement-delivery payment:

- Preferred: give recovery booking its own explicit, bounded attempt counter and policy, separate from the original booking counter; or
- If the shared cap is intentional, exclude exhausted orders before offering/approving/initializing replacement delivery payment and surface a clear support-only path without charging.

Additionally:
1. Make the recovery booking scheduler detect a permanently ineligible verified-payment candidate instead of silently selecting it forever.
2. Never reset the original attempt counter or bypass the cap implicitly.
3. If a recovery payment has already been verified but booking is impossible due to the cap, keep it non-bookable, create a durable operations/payment reconciliation item, and allow the existing separately approved refund process where eligible. Do not issue an automatic refund.
4. Add regression tests proving an exhausted order cannot receive a payable recovery offer under the shared-cap policy, or that a separately bounded recovery attempt can be claimed under the chosen policy.

## Decision

Treat as a production blocker for replacement-delivery payments until the attempt-cap policy is made consistent across quote eligibility, payment initialization, booking claims, and scheduled recovery. This document does not authorize a new charge, retry, or refund policy.
