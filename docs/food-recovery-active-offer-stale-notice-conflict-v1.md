# Stale recovery-quote quarantine can send a false failure notice beside a live offer

## Scope

Documentation-only finding. No notification, recovery, payment, or booking behavior is changed.

## Verified behavior

- The scheduled recovery quote flow first claims an order by setting `recovery_quote_state='PROCESSING'`.
- `createFoodDeliveryRecoveryOffer` separately inserts a `PENDING_APPROVAL` offer row.
- The Worker later calls `finishFoodDeliveryRecoveryQuote(orderId, 'OFFERED')` as a separate operation.
- The stale-claim SQL in `src/worker.js` changes every order with `recovery_quote_state='PROCESSING'` and an old `recovery_quote_attempted_at` to `recovery_quote_state='UNCERTAIN'`. Unlike `recoverStaleFoodDeliveryRecoveryQuoteClaims`, this update does not exclude orders with an existing active `PENDING_APPROVAL` offer.
- That stale update also sets `courier_failure_customer_notice_state='PENDING'` and `courier_failure_owner_notice_state='PENDING'`.
- The later courier failure notification loop classifies `RECOVERY_QUOTE_UNCERTAIN` as a recovery quote failure and tells the customer that no replacement quote could be obtained and support must arrange the next step.
- Separately, `listPendingFoodDeliveryRecoveryNotices` still returns the active `PENDING_APPROVAL` offer, which can send the customer a valid replacement quote and ask them to approve it.

## Impact

If the Worker crashes after inserting the offer but before finalizing the order state, then resumes after the stale lease:

- the valid offer remains pending and can still be sent/approved;
- the order is marked uncertain and failure notices are queued;
- the customer may receive both a valid offer requiring approval/payment and a failure message saying no quote was obtained and support must intervene.

This is a contradictory customer journey and can cause customers to abandon a valid offer, contact support unnecessarily, or misunderstand whether payment is expected.

## Required closure

1. Make the stale recovery-quote quarantine conditional on there being no active offer row for that order, or reconcile the order state from the authoritative offer row before queuing failure notices.
2. If a valid `PENDING_APPROVAL` offer exists, repair order state to `OFFERED` and do not queue quote-failure notices.
3. If no offer exists, retain fail-closed stale handling and support notices.
4. Add a crash-point regression test: insert a pending offer, leave the order state PROCESSING, run stale recovery, and prove the order is repaired without failure notices while the offer remains actionable.
5. Test the no-offer stale case still quarantines and notifies.

## Decision

Treat as a customer communication and recovery consistency defect. Do not suppress notices for all stale claims; distinguish an active valid offer from a quote request that truly failed. Documentation only; draft, not merged or deployed.
