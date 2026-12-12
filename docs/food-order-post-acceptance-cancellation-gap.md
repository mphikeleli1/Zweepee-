# Food order post-acceptance cancellation audit

## Scope

This is a code-path audit of customer cancellation after a restaurant has accepted a food order. It does not change cancellation, refund, or payment policy.

## Verified current behavior

- `RestaurantMenuService.cancelPendingOrder(customerPhone, orderId)` selects only orders in `PENDING_RESTAURANT`.
- Its compare-and-set update also requires `status='PENDING_RESTAURANT'` and an unexpired quote. It cannot cancel `ACCEPTED_BY_RESTAURANT`, `PAYMENT_PENDING`, or paid orders.
- `decideOrder()` moves a pending order to `ACCEPTED_BY_RESTAURANT`; the customer is then instructed to initiate payment.
- The payment initialization state machine supports `NOT_STARTED`, `PROCESSING`, `READY`, and `UNCERTAIN`. Stale initialization claims become `UNCERTAIN`; a possibly-created Paystack checkout is not blindly recreated.
- The expiry worker deliberately does not expire an order whose payment initialization is `PROCESSING` or `UNCERTAIN`. When an already-created checkout link outlives the delivery quote, the customer is warned not to pay it; if payment has already occurred, support intervention is required.
- Refund eligibility is limited to verified paid orders with a rejected courier booking and no booking ID, or a confirmed failed delivery with a recorded booking ID. It does not provide a general customer cancellation/refund route for an accepted or paid order awaiting preparation.

## Risk / customer impact

There is no customer-initiated cancellation path once restaurant acceptance has occurred. In particular, a customer who changes their mind after acceptance, or whose order is paid but not yet ready, cannot use the existing pre-acceptance cancellation method. The existing refund service also cannot be assumed to cover those cases.

This creates a support-dependent gap. It must not be “fixed” by broadening cancellation or refund eligibility without defining how to handle:
- payment initialization in `PROCESSING` or `UNCERTAIN`;
- an active Paystack checkout link that cannot be cancelled locally;
- a payment arriving after the delivery quote expires;
- restaurant preparation already started;
- a courier booking already claimed, confirmed, or uncertain;
- Paystack split payouts and fees, which may require separate recovery before a refund.

## Required product decision before implementation

Define separate rules for:
1. Customer cancellation after restaurant acceptance but before payment initialization.
2. Cancellation while Paystack initialization is `PROCESSING` or `UNCERTAIN`.
3. Cancellation after a checkout link exists but before payment is verified.
4. Customer cancellation after payment but before preparation is complete.
5. Cancellation after courier booking or pickup.

For every state, specify whether cancellation is allowed, who must approve it, what customer/restaurant notices are sent, and whether a full or partial refund is possible. Refund execution must remain separately gated by verified payment and settlement evidence, two-person approval, a one-time refund claim, and Paystack reconciliation.

## Safety boundary

No automatic cancellation, refund, payment retry, or courier cancellation is introduced by this audit. Until the product rules and provider capabilities are verified, the existing fail-closed behavior is safer than a broad cancellation endpoint.
