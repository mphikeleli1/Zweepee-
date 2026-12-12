# Food courier dispatch queue can starve READY orders behind older unready orders

## Finding

The scheduled food courier task selects at most 20 paid orders ordered by `paid_at ASC`. Its selection predicate includes orders with an unexpired quote regardless of preparation state:

```sql
WHERE status='PAID'
  AND payment_status='PAID'
  AND courier_booking_id IS NULL
  AND courier_booking_state IN ('NOT_STARTED','REJECTED','UNCERTAIN')
  AND (
    quote_expires_at > ?
    OR (prep_status='READY' AND courier_booking_state='NOT_STARTED')
    OR courier_failure_customer_notice_state='PENDING'
    OR courier_failure_owner_notice_state='PENDING'
  )
ORDER BY paid_at ASC
LIMIT 20
```

The normal booking claim is stricter: `claimCourierBooking()` atomically requires `payment_split_state='VERIFIED'`, `prep_status='READY'`, `courier_booking_state='NOT_STARTED'`, no booking ID, and fewer than three attempts.

The worker loops over the selected rows but does not remove unready rows before attempting claims. A paid order still in PREPARING/DELAYED/OVERDUE can therefore occupy one of the 20 slots; its claim predictably fails. If the oldest 20 eligible-by-query orders remain unready, every scheduled pass can select the same 20 and never reach a later READY order. This is deterministic queue starvation, not merely a slow dispatch.

## Customer/business impact

A restaurant may have confirmed an order READY, but the customer can remain waiting because older paid orders that are not ready consume the fixed batch limit. The READY order's courier booking is delayed indefinitely under sustained backlog.

## Recommended correction

Make the dispatch candidate query match the actionable state: select normal booking candidates only when `prep_status='READY'`, `payment_split_state='VERIFIED'`, `courier_booking_state='NOT_STARTED'`, and the other booking prerequisites hold. Keep rejected/uncertain rows needed for failure notices in a separate bounded query so notice handling does not share the booking batch limit. Use stable ordering and bounded pagination/claiming so one unready or repeatedly failing order cannot monopolize the batch.

Do not weaken the atomic claim. It is the final safety boundary. Do not change payment, refund, or courier retry policy as part of this correction.

## Evidence reviewed

- `src/worker.js`: scheduled `pendingCourierOrders` query and loop in the food-delivery scheduled task.
- `src/commerce/restaurantMenus.js`: `claimCourierBooking()` requires `prep_status='READY'` and verified payment split.
- The query limit is 20 and ordering is oldest paid first; unready paid orders with live quotes satisfy the query but cannot pass the claim.

## Scope

Documentation-only audit finding. No runtime code, payment, refund, customer messaging, courier provider, or dispatch behavior changed. This PR does not enable Picup production traffic and does not authorize merge or deployment.
