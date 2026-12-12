# Recovery quote persistence crash window can strand order state

## Scope

Documentation-only finding. No runtime state transitions, approval behavior, payment, refund, or courier behavior are changed.

## Verified sequence

In `RestaurantMenuService.createFoodDeliveryRecoveryOffer`:

1. The method reserves the customer's central action approval using `reserveActionApproval`.
2. It then inserts the recovery offer row in `restaurant_food_delivery_recovery_quotes`.
3. After this method returns, the scheduled Worker separately calls `finishFoodDeliveryRecoveryQuote(orderId, 'OFFERED')` to move the order-level state from `PROCESSING` to `OFFERED`.

These are separate durable operations, not one D1 batch transaction.

## Crash window and consequence

If the Worker stops after the recovery offer insert succeeds but before `finishFoodDeliveryRecoveryQuote` runs:

- the offer row exists in `PENDING_APPROVAL`;
- the order remains `recovery_quote_state='PROCESSING'`;
- stale quote recovery deliberately refuses to reset the order because it sees the active `PENDING_APPROVAL` offer;
- scheduled quote discovery only selects orders with `recovery_quote_state='NOT_STARTED'`;
- no operation repairs the order-level state to `OFFERED`.

The offer notification worker can still find and send the pending offer, and the customer approval/payment path does not rely on the order-level recovery quote state. So this does not necessarily block the current offer. But it leaves the order's state inconsistent and, after the offer is declined or expires, the order cannot re-enter quote discovery because the state remains `PROCESSING`. This compounds the declined/expired offer retry gap documented separately.

## Additional reservation window

The approval reservation occurs before the offer insert. If the Worker stops after reserving approval but before inserting the offer, there may be a live approval-ledger reservation with no corresponding recovery offer. The reservation is time-limited, but the current scheduled flow does not explicitly reconcile or release an orphan reservation. The offer insert failure path releases the reservation only when execution reaches that failure handling.

## Required closure

Prefer a crash-consistent design with explicit durable phases and reconciliation:

1. Make order state and offer insertion atomic in a D1 batch, or make the scheduler repair order state from the authoritative offer row.
2. On every scheduled pass, reconcile `recovery_quote_state='PROCESSING'` against the order's recovery-offer rows:
   - active `PENDING_APPROVAL` offer → repair order state to `OFFERED`;
   - no offer after stale lease → return to `NOT_STARTED`, but only after safely resolving any approval reservation;
   - declined/expired unpaid offer → apply the separately approved bounded retry policy.
3. Add a way to identify and safely release an expired orphan approval reservation only when no corresponding offer/payment/booking exists.
4. Add crash-point tests after approval reservation, after offer insert, and before order-state finalization. Assert the next scheduled pass converges to one valid state without duplicate offers or approvals.

## Decision

Treat as a recovery consistency gap. Do not blindly reset all stale `PROCESSING` orders: an active offer or payment/booking state must remain protected. Documentation only; no automatic approval release, quote retry, payment, or refund is introduced.
