# Recovery approval can be consumed or released before offer state is persisted

## Scope

Documentation-only finding. No approval, offer, payment, or retry behavior is changed.

## Verified behavior

`approveFoodDeliveryRecoveryOffer` currently performs two separate durable operations:

1. Calls `consumeActionApproval`, which writes a permanent `CONSUMED` tombstone and removes the active approval lock in its own D1 batch.
2. Separately updates `restaurant_food_delivery_recovery_quotes.offer_state` from `PENDING_APPROVAL` to `APPROVED`.

`declineFoodDeliveryRecoveryOffer` has the same split pattern:

1. Calls `releaseActionApproval`, which writes a permanent `RELEASED` tombstone and removes the active approval lock in its own D1 batch.
2. Separately updates the offer row from `PENDING_APPROVAL` to `DECLINED`.

The approval ledger intentionally retains terminal tombstones so an approval ID can never be reused.

## Crash windows

- If the Worker stops after the approval is consumed but before the offer update, the offer remains `PENDING_APPROVAL`, but its approval lock is gone and its ID is permanently tombstoned as `CONSUMED`. A retry cannot consume the approval again. The customer may be unable to complete the approval, while the offer later expires.
- If the Worker stops after the approval is released but before the decline update, the offer remains `PENDING_APPROVAL`, but the approval is permanently tombstoned as `RELEASED`. The customer can neither approve nor successfully decline it again; it can only expire.

The second operation's normal conditional update failure is also returned after terminalizing the approval. The code does not restore the approval (and correctly cannot reuse a tombstoned ID), so any state race can leave the offer and approval ledger disagreeing.

## Impact

A customer action can be durably recorded in the central approval ledger without the corresponding offer state transition. The offer can appear pending while its approval is no longer actionable. This is a crash-consistency defect in a payment-sensitive step: a valid customer approval may fail to move the order toward payment, or a declined offer may remain displayed as awaiting approval.

## Required closure

1. Make the offer-state transition and approval-ledger terminalization one atomic D1 batch/transaction, with exact actor, approval ID, domain, action, resource, payload hash, expiry, and order/offer eligibility checks in the same transaction.
2. If atomic cross-table terminalization cannot be implemented safely, introduce an explicit durable intermediate state and an idempotent reconciler that can finish the exact intended transition from the tombstone without reusing the approval ID.
3. For decline, ensure the offer cannot remain actionable after its approval has been released; for approval, ensure a consumed approval always corresponds to an `APPROVED` offer or a deterministic terminal failure state visible to the customer.
4. Add crash-point tests after terminalization and before offer update, plus concurrent approve/decline tests. Assert there is never a `PENDING_APPROVAL` offer with a terminal approval tombstone.

## Decision

Treat as a high-priority recovery correctness issue. Preserve single-use tombstones and do not reissue the same approval ID. Documentation only; no runtime behavior changed.
