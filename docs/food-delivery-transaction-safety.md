# Food delivery transaction safety

This document describes the food-delivery path currently implemented in mrAI. It is deliberately conservative: an ambiguous external result is quarantined instead of retried.

## Customer basket

- A basket contains 1–20 distinct menu lines from one restaurant.
- Every line must still match the restaurant's current owner-confirmed menu, price, availability and pickup address when the order is persisted.
- The basket subtotal is the sum of its verified line prices. Goods carry 0% markup.
- Courier margin is 10% when the goods subtotal is below R100 and 20% at or above R100. The boundary is exactly 10,000 cents.
- A live, identified and unexpired courier quote is required. The quote is not a booking.
- Public click-and-collect catalogue prices are accepted only with a provider timestamp no older than five minutes and no more than 30 seconds in the future.
- Public click-and-collect baskets are limited to 20 distinct lines and 20 units per line. Every order submission requires a bounded, stable idempotency key as well as customer approval.
- The customer approves the final all-inclusive total before a restaurant request is created.

## Restaurant decision and payment

1. The order is inserted once using a unique order/transaction ID. A reused transaction ID must match the same customer, restaurant, basket, addresses, courier quote, expiry and amounts.
2. The restaurant owner registered to that restaurant must accept or reject the order. Expired quote requests cannot be accepted.
3. Paystack initialization has a durable single-use claim. A repeated command reuses a saved checkout URL or refuses to create another session. An interrupted/ambiguous initialization is quarantined.
4. The Paystack webhook must have a valid signature and exact reference, amount, ZAR currency, successful status and event ID. A verified mismatch is placed in the reconciliation table.
5. The restaurant and courier split is computed from the verified goods subtotal, courier quote and tiered margin. Paystack's returned reference and checkout host are checked; provider response bodies are bounded.
6. The exact restaurant and courier subaccount codes and expected flat shares are persisted with the payment session. The signed `charge.success` event must confirm the same formula, both actual subaccount credits, and the exact platform remainder (`integration + paystack`). A mismatch records the charge as paid, quarantines fulfillment, and opens reconciliation; it never books a courier.
7. On a verified charge, mrAI persists the provider-reported restaurant credit, courier credit, integration share, Paystack share and transaction fee in integer cents. The Paystack transaction fee is recorded separately from the platform split; it is never silently deducted from restaurant or courier entitlements. If the signed event does not contain a valid non-negative `fees` value, fee state is `UNKNOWN`, not zero, and finance reconciliation remains outstanding.
- `payment_split_state='VERIFIED'` means Paystack-verified evidence matched the configured split and its reported allocations. It is not proof that funds have reached the restaurant's or courier's bank account. Bank payout/settlement statements are not currently connected, so final cash settlement still requires external reconciliation.

## Ambiguous Paystack initialization recovery

- `GET /api/v25/food/payments/reconcile?orderId=...` remains read-only. It independently verifies the saved reference and exact amount with Paystack but does not change order state.
- `POST /api/v25/food/payments/reconcile/evidence` is the audited recovery action. It requires `FOOD_OPERATIONS_REVIEW_TOKEN`, a reviewer identity and an evidence reference. The Worker performs a fresh Paystack verification against the exact saved reference, amount and ZAR currency; it never trusts payment facts supplied by the operator.
- `POST /api/v25/food/recovery-payments/reconcile` is a separate delivery-only recovery path. It requires `FOOD_OPERATIONS_REVIEW_TOKEN` plus the server-configured `FOOD_OPERATIONS_REVIEWER_ID`, performs a fresh Paystack lookup for the exact recovery reference, and checks amount, ZAR currency, recovery metadata and the one-courier split before recording payment. It never submits a courier booking or refund itself; a live customer-approved quote may enter the existing scheduled booking flow, while an expired quote remains in two-person refund review.
- Recovery webhook exceptions are linked to the exact recovery approval ID and provider transaction in the operations queue. Migration `0066_food_recovery_payment_reconciliation.sql` adds structured exception and reviewer evidence. Do not enable the endpoint until the new migration and `FOOD_OPERATIONS_REVIEWER_ID` are configured.
- The read-only original-payment reconciliation cannot recover an unpaid Paystack checkout URL or prove no checkout session exists. Do not create a second session against an ambiguous reference; this remains a Paystack capability/support dependency.
- Signed webhook handling and operator recovery call the same `settleVerifiedFoodOrder` coordinator. It validates the exact saved split, records provider transaction evidence, applies the payment with the order's compare-and-set guard, and then uses the same durable one-time courier claim and order-ID provider idempotency key.
- The Paystack transaction ID is stored separately from the source-scoped idempotency key: webhook deliveries use `CHARGE_<transactionId>`; operator recovery uses `VERIFY_<transactionId>`. A late webhook after operator recovery recognises the same verified transaction, and an operator retry after a webhook does the same. Neither path can create a second courier claim.
- Missing or mismatched split evidence records the verified charge as paid-but-quarantined and never starts courier booking. Courier timeouts, ambiguous acknowledgements and persistence failures remain quarantined. A retry is released only when the courier adapter explicitly proves no booking was created; the three-attempt cap remains in force.
- Operator actions write a durable `FOOD_ORDER` reconciliation audit row with reviewer and evidence reference. The audit identity is deterministic per provider transaction and resolved outcome: identical retries do not duplicate an audit row, while a later safe-retry or fulfillment outcome is preserved as a separate state transition.


## Paystack settlement reconciliation

- The privileged read-only endpoint is `GET /api/v25/food/settlements/reconcile?orderId=...&account=restaurant|courier|platform`. It requires the separate `x-mrai-settlement-review-token` header backed by `FOOD_SETTLEMENT_REVIEW_TOKEN`.
- The endpoint has a persistent D1 rate limit of six requests per minute per source IP and per review credential. If D1 rate limiting is unavailable, the request is rejected; repeated calls cannot bypass the limit by switching Worker isolates.
- Run it separately for each of the three payout accounts. The platform account is queried with Paystack's `subaccount=none` filter. For restaurant and courier, mrAI first resolves the saved `ACCT_...` code to exactly one Paystack subaccount record, then uses that record's numeric ID in the settlement query. Missing or duplicate mappings fail closed.
- Each check lists Paystack settlements for the paid order's date window and pages through settlement transactions. It requires both the exact stored Paystack transaction ID and exact payment reference, plus ZAR currency and a valid transaction status. Each provider request has a 10-second timeout; scans are capped at 10 settlements and five transaction pages per settlement to bound work.
- A role is marked SETTLED only when exactly one matching transaction is found in a successful settlement and the relevant scan is complete. Even an exact match is UNKNOWN if any part of the scan is incomplete. Pending/failed settlements are not treated as successful. Duplicate matches, reference conflicts, unsafe 64-bit IDs, inconsistent pagination metadata, provider errors, or pagination limits are UNKNOWN.
- The order becomes SETTLED only after restaurant, courier and platform each have one complete successful settlement match. One or two successful accounts produce PARTIALLY_SETTLED. No matching payout yet remains PENDING. These checks are read-only: they never initiate a transfer, refund or courier booking.
- This proves Paystack included the transaction in a successful payout record for the filtered account. It is not independent proof that the beneficiary bank credited the funds. The bank-side statement/receipt check remains an external control.
- Configure a separate high-entropy `FOOD_SETTLEMENT_REVIEW_TOKEN`. Do not reuse either refund token. Apply migration 0035 before using the endpoint. The endpoint is not enabled by default when the secret is absent.

## Courier booking

- Booking starts only after the payment event is verified and recorded.
- A D1 compare-and-set claim serializes booking attempts and a durable counter caps automatic submissions at three per order.
- A provider timeout, 5xx without explicit no-booking evidence, oversized/malformed acknowledgement, missing booking evidence or persistence failure is not treated as a safe retry.
- Both the payment webhook and scheduled recovery path retry only when the authenticated adapter explicitly proves that no booking was created and the failure is retryable (HTTP 409, 429 or 503 with `bookingCreated: false` and `retryable: true`). The durable claim is reset before retry. After three submissions, the order is marked REJECTED for human reconciliation; time passing alone never authorizes another booking.
- Stale PROCESSING claims become UNCERTAIN. They are not replayed.
- A confirmed booking is stored before the order is reported as courier-booked.
- Customer and restaurant booking confirmations have separate durable one-attempt states. The scheduled worker sends only PENDING notices after a booking ID is stored. Successful sends become SENT; ambiguous send outcomes or stale PROCESSING claims become UNCERTAIN and are not blindly resent. A missing restaurant contact is REJECTED for human correction.
- Paid orders with expired quotes, rejected bookings or uncertain outcomes use separate durable customer/restaurant failure-notice states. A notice is claimed before sending; successful sends become SENT, ambiguous outcomes and stale claims become UNCERTAIN, and missing owner contacts become REJECTED. No blind resend occurs. Neither party is told to dispatch without a confirmed booking.

The Idempotency-Key is sent as the order ID, but mrAI does not assume that a generic courier endpoint honours it. Local compare-and-set locking plus the capped attempt counter is the duplicate-prevention boundary.

## Restaurant order notification

- New order notices have a durable PENDING → PROCESSING → SENT / UNCERTAIN / REJECTED state.
- The live webhook claims before sending. The scheduled worker can recover a notice left PENDING if the original request died before dispatch.
- Stale PROCESSING notices become UNCERTAIN rather than being sent again. This avoids duplicate order requests after an ambiguous WhatsApp send.

## Operational review queue

- The authenticated, read-only endpoint `GET /api/v25/food/operations/review` lists unresolved food-order notifications, uncertain courier outcomes, customer-requested cancellations after the configured preparation target and escalation window, and uncertain/stale WhatsApp inbound events. It includes separate restaurant-owner and customer courier-status notification states, including pending, rejected, uncertain and stale processing claims. For a customer-requested cancellation where no restaurant contact exists, the order review also exposes `cancellation_notification_error=RESTAURANT_CONTACT_MISSING` so support can act even though no sendable outbox row could be created. It returns order/event status and recorded error codes, not customer or owner phone numbers or message bodies. Customer cancellation requests are surfaced for an operator to initiate the existing two-person refund review; they do not trigger a refund automatically.
- It requires a separate high-entropy `FOOD_OPERATIONS_REVIEW_TOKEN` in the `x-mrai-food-operations-token` header and applies a persistent D1 limit of six requests per minute per source IP and review credential. If rate limiting or D1 is unavailable, the request fails closed.
- The read-only endpoint now returns the original normalized inbound payload and the per-action execution records for unresolved inbound events. Action rows contain action type, request hash, state, provider reference and error code; they do not expose message bodies or recipient numbers.
- Migration 0042 creates `whatsapp_inbound_actions`. Every outbound WhatsApp send made while handling an inbound event is claimed before provider dispatch and marked COMPLETED only after the provider adapter returns a success acknowledgement. A timeout, transport exception, or failure to persist the completion marker leaves the action UNCERTAIN. A completed action is not sent again; an uncertain action blocks another send.
- The action key is scoped to provider message ID and send sequence plus a request fingerprint. A changed request under an existing action identity fails closed. Provider message references are retained for evidence.
- Operators can resolve an individual action with `POST /api/v25/food/operations/review/action/resolve`, using the same `FOOD_OPERATIONS_REVIEW_TOKEN`. The request must identify provider, message ID and action key, provide a reviewer and evidence reference, and select COMPLETED or REJECTED. The action update and its separate audit record are committed together. This records evidence only; it never sends anything.
- Whole-event resolution to RETRYABLE is blocked whenever any per-action record exists. This prevents a reviewer from resetting the whole message after an earlier outbound side effect. Individual action resolution does not automatically resume the inbound handler.
- Failed paid orders remain in the review queue while either the original food-payment refund or a separately paid replacement-delivery refund is unresolved. This includes rejected recovery offers when their delivery-only payment is verified; the queue must not hide a paid recovery leg merely because the offer is no longer BOOKED.
- Food payments, courier bookings, restaurant notices and refunds continue to use their existing domain-specific idempotency/claim/state ledgers. They are not replaced by the WhatsApp outbound-send ledger.
- This is controlled reconciliation, not automatic replay. An uncertain action must be checked against provider evidence and resolved by an operator. A COMPLETED action means the provider acknowledged the send; it does not prove the recipient read the message.

## Explicit launch blockers

This code hardens the local transaction path; it does not create missing provider capabilities.

- Refunds are supported only through a controlled, two-person approval workflow. It is not an automatic refund on courier failure. If payment succeeds but courier booking cannot be confirmed, the order needs human reconciliation and an explicitly approved refund.
- A full food-order refund may be requested through the two-person review workflow in three verified failure states: (1) the order remains PAID, the Paystack split is VERIFIED, courier booking is REJECTED and no booking ID exists; (2) the order is DELIVERY_FAILED, delivery status is FAILED, the Paystack split is VERIFIED, courier booking state is BOOKED and a booking ID exists; or (3) the order remains PAID with prep_status='UNRESOLVED', the customer has explicitly requested cancellation, courier state is NOT_STARTED with no booking ID, and no replacement-delivery payment or live recovery leg exists. In all cases the original payment must be within Paystack's one-year refund window. The preparation-escalation notice uses the configured preparation target/window, not a hard-coded 45-minute promise. It offers the customer a choice to keep waiting or reply `CANCEL ORDER <exact-order-ID>`. The customer cancellation request is durably recorded and does not itself issue a refund or cancel provider settlement. This is not automatic: an operator must provide an auditable reason and split-recovery evidence, and a different configured reviewer must claim execution. Both the initial request and the execution claim re-check eligibility atomically.
- Refund approval is a two-step process using two separately held secrets and two server-configured identities: the first operator uses `FOOD_REFUNDS_TOKEN` and `FOOD_REFUNDS_APPROVER_ID` to create an `AWAITING_REVIEW` request; a different operator uses `FOOD_REFUNDS_REVIEW_TOKEN` and `FOOD_REFUNDS_REVIEWER_ID` to claim and execute it. Both secrets and both identity variables must be configured in Cloudflare. The Worker ignores operator identities supplied in request bodies.
- The operator must supply an auditable reason and a split-recovery reference confirming the restaurant/courier settlement has been recovered or otherwise reconciled. Paystack split payouts and transaction fees are not assumed to reverse automatically; this control is deliberately human-gated.
- One refund row per order is claimed durably before the Paystack call. A SHA-256-derived stable 60-character refund reference is generated from the exact order ID and sent to Paystack, whose API rejects duplicate references. Reference generation fails closed if Web Crypto is unavailable. Any timeout or unverifiable response becomes UNCERTAIN; mrAI never blindly resubmits.
- Replacement-delivery fee refunds use a separate two-person workflow. They are limited to a verified delivery-only recovery payment where the replacement booking was rejected without a booking ID, a confirmed booked delivery failed, or the exact verified-payment/expired-quote marker proves the customer paid but the approved quote expired before any booking. The latter two expired-quote markers are `RECOVERY_PAYMENT_AFTER_QUOTE_EXPIRY` and `RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED`; both require `payment_state='VERIFIED'` and no booking ID on either record. A generic UNCERTAIN courier booking, an unverified payment, or a split mismatch is not eligible. No refund is submitted automatically.
- The read-only reconciliation endpoint queries Paystack by the same unique refund reference. Refund lifecycle webhooks are accepted only when their transaction, amount, currency and refund reference match the ledger. A `refund.pending` event without a refund reference is ignored because it cannot be safely correlated.
- A Paystack `pending` or `processing` response is not a completed refund. Only `refund.processed` means Paystack has processed it; customer bank receipt may still take up to 10 business days. A `needs-attention` or `failed` refund requires human handling; it is never automatically retried.
- The generic courier adapter contract still needs to be proven against the actual courier partner, including whether it supports lookup/reconciliation by order ID, cancellation, and a guaranteed no-booking response.
- There is no live end-to-end test against production Paystack, restaurant accounts, courier APIs or WhatsApp. Automated tests are not proof of provider settlement or delivery.
- The deployed configuration includes a Cloudflare Browser Run binding. The open-world click-and-collect adapter therefore selects Browser Run first; its catalogue, checkout and order-status methods currently fail closed. KFC, McDonald's and other public-chain ordering must not be represented as operational until the DNS/IP egress boundary and a real checkout/status flow are implemented and verified. Fixed-brand automation is a separate integration and also requires its own configured endpoint/token and live tests.
- Current baskets support distinct items from one restaurant, one unit per line. Multi-restaurant checkout, quantity editing and menu pagination are not yet implemented.

## Required migrations

Apply every required D1 migration in numeric order after the existing migrations, including the current food-delivery additions `0065_food_delivery_owner_status_notifications.sql`, `0066_food_recovery_payment_reconciliation.sql` and `0067_food_unresolved_prep_customer_cancellation.sql`. Do not deploy the Worker before all required migrations are applied and verified against the target D1 database.


## Paid-order replacement delivery recovery

- A fresh courier quote is requested only after the restaurant confirms READY and the original paid quote has expired. The recovery quote attempt is one-shot and bound to the single configured provider ID.
- The customer is shown the exact new courier price, margin, ETA and expiry. Approval is a separate, single-use FOOD_DELIVERY_RECOVERY action bound to the exact order, provider, provider quote ID, price, currency, ETA and quote expiry. A generic YES cannot approve it.
- The original food payment is never reused or charged again. The customer must approve the replacement delivery quote before mrAI creates a separate Paystack delivery-only payment session.
- The separate payment is checked against its exact reference, ZAR amount, one courier subaccount and actual platform remainder. Verified payment evidence is stored independently from the original food payment.
- A replacement courier booking is attempted only after that separate payment is verified and the exact replacement quote is still valid. Its provider idempotency key is distinct from the original failed booking. The confirmed booking ID is persisted against both the order and recovery quote before booking notifications are queued.
- Payment received after quote expiry is recorded as verified-but-uncertain and sent to reconciliation. No courier booking is attempted. A rejected or ambiguous replacement booking is quarantined; no blind retry occurs. Customer and restaurant receive an explicit support notice.
- Expired approval/quote offers are terminalized and notified. Stale payment, quote, notice and booking claims become UNCERTAIN and are never blindly replayed.
- This remains a generic authenticated courier-adapter boundary, not a live Picup integration. The Picup API contract, credentials, provider ID and sandbox evidence are still required before production activation.


## Scheduled execution cadence

The Worker has a dedicated every-minute cron for food delivery operations (preparation reminders, quote expiry, recovery offers, courier booking, delivery-status and customer/restaurant notifications). The existing six-hour cron remains responsible for employment feeds, draft cleanup and Sentinel health. Both cron paths share a minute-bucketed durable claim for courier work so coincident triggers cannot run the food dispatcher twice in the same minute.
