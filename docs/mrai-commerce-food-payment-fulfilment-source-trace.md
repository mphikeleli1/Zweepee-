# Commerce, Food Fulfilment, Payment and Refund Source Trace
**Audited branch head:** `f6d883bf640371962cdd43b3917a53f91c137ac9`  
**Scope:** source-level trace of merchant/menu records, basket/order creation, restaurant acceptance, courier quote/booking, Paystack initialization/webhooks, split settlement, refund workflow and reconciliation.  
**Status:** documentation-only audit. No runtime, schema, provider, credential or production changes.

## Executive finding

mrAI has a substantial deterministic food-order transaction pipeline. It is not merely a menu demo: persisted orders, restaurant decisions, quote expiry, payment initialization claims, signed Paystack webhooks, split verification, courier booking claims, refund review, provider refund reconciliation and settlement evidence all exist.

However, this is **not yet a universal merchant commerce platform**. The current food ordering lifecycle is built around a restaurant-owned menu and a single restaurant per order. The generic click-and-collect / OneCart adapters explicitly return empty catalogues and throw for order placement. Merchant discovery, ordering capability and fulfilment capability must therefore be represented separately per merchant/provider. KFC is only one merchant case; it is not the architecture.

The food pipeline also remains a legacy domain flow behind the Worker/session engine. The Core V2 runtime has legacy-food state compatibility groundwork, but the Worker does not yet route all commerce execution through a complete Core task adapter.

## 1. Ingress and ownership

| Layer | Exact source | Finding |
|---|---|---|
| WhatsApp Worker | `src/worker.js` | Constructs `WhatsAppSessionEngine` and `RestaurantMenuService`; the Worker remains a production orchestration entry point. |
| Intent bridge | `src/core/compatibility/whatsappIntentBridge.js` via Worker | Core interprets WhatsApp intent, but legacy session/commerce handlers still own much of the execution and state. |
| Legacy food continuity | `src/core/compatibility/legacyFoodState.js`, `legacyFoodStateStore.js` | Compatibility mapping/store exists; tests cover state normalisation, persistence and runtime continuity. It is not proof that every food operation has migrated to Core. |
| Merchant menu | `src/commerce/restaurantMenus.js` | D1 `restaurant_menus`; restaurant is keyed by owner phone and has restaurant ID, menu JSON, status, pickup address, confirmation time and Paystack subaccount code. |
| Customer order | Same module | D1 `restaurant_orders`; order captures customer phone, restaurant, item snapshot, pickup/delivery addresses, courier provider/quote, courier amount, customer total, expiry, payment and fulfilment states. |
| Payment idempotency | `src/lib/idempotency.js` used by Worker | D1-backed event claim protects provider webhook processing across Worker isolates; KV is not trusted as the sole concurrency lock. |
| Refund ledger | `src/commerce/foodRefunds.js` | D1 `food_refunds`; one refund row per order with stable reference, amount, approval/review identities, provider refund identity and state. |
| Reconciliation ledger | Worker + D1 | `payment_reconciliation_events` and `operations_reconciliation_audit` record mismatches, uncertain outcomes and operator resolutions. |

## 2. Menu, basket and order creation

### 2.1 Merchant menu

- `RestaurantMenuService.saveConfirmedMenu` saves a restaurant menu and pickup address in D1, keyed by owner phone.
- `getOwnerMenu`, `updateMenuItem`, `updateItemAvailability`, `updateItemPrice` and `updatePickupAddress` manage the owner menu.
- Menu changes use compare-and-set against the previous JSON to avoid overwriting a concurrent update.
- Menu confirmation age is limited to 30 days for order creation; the order must match current item IDs, names, prices, availability and pickup address.
- This is a first-party restaurant menu/merchant model, not a live catalogue connector to every national chain.

### 2.2 Basket and order creation

`RestaurantMenuService.createPendingOrder` validates:
- One restaurant per order.
- A non-empty basket of up to 20 items; currently each item quantity must be 1.
- Integer-cent item prices and exact subtotal.
- A complete delivery address and matching pickup address.
- A courier provider and quote ID.
- A live, unexpired courier quote.
- Exact total formula: goods subtotal + courier quote + courier markup (10% for goods subtotal below R100; otherwise 20%).
- Menu still active, recently confirmed and unchanged.
- Durable insert followed by re-read and exact identity/amount/address/quote comparison.

The order is inserted as `PENDING_RESTAURANT`. This is a good transaction boundary: the customer has placed an order request, but the restaurant has not accepted it and no payment has yet been taken.

### 2.3 Restaurant acceptance

The restaurant decision path:
- Reads only a pending order.
- Checks that the replying owner phone matches the restaurant's saved owner.
- Checks quote expiry.
- On acceptance, revalidates menu freshness, active status, pickup address and every ordered item against the current menu.
- Uses a conditional D1 update so only one decision can win.
- Rejects a changed menu rather than silently accepting a stale price/item snapshot.

Order status operations include accept/reject and customer cancellation while the order is still pending. The current owner identity is still phone-based, not a general organisation membership or delegated manager grant.

## 3. Courier quote, booking and delivery lifecycle

- `src/commerce/foodPricing.js` computes totals in integer cents from the verified courier quote. The courier's verified quote is the cost basis; the platform remainder is the configured markup.
- The order stores courier provider ID, quote ID, quoted amount and quote expiry. A stale quote blocks order creation/payment.
- After payment verification, `fulfillVerifiedFoodOrder` in `src/worker.js` claims courier booking through `RestaurantMenuService.claimCourierBooking`. This is a durable one-time state transition; concurrent webhook/recovery attempts cannot both claim the same order.
- Courier booking states include NOT_STARTED, PROCESSING, BOOKED, UNCERTAIN and REJECTED. The booking attempt counter is bounded (maximum three).
- A booking is persisted only after a provider booking ID and valid ETA are returned. The system re-reads the order after the provider call to resolve a concurrent webhook or persistence race.
- Safe retry is permitted only when the courier adapter explicitly proves that no booking was created. An ambiguous timeout is UNCERTAIN, not a retry instruction.
- Customer/restaurant booking and failure notices have separate claim/finish states to prevent duplicate sends and preserve uncertain delivery outcomes.
- Delivery status updates are mapped against the saved courier booking ID and current status.

**Evidence boundary:** the code path supports a courier adapter contract, but this audit did not establish which production courier credentials are configured, which provider is live for all locations, or whether each provider operation has fresh production proof. The Picup integration-readiness and live-courier documents are readiness/design evidence, not proof of live nationwide booking. Do not call a courier booked until the provider booking ID is saved.

## 4. Paystack payment initialization and split

### 4.1 Payment preconditions

`RestaurantMenuService.claimPaymentInitialization` performs an atomic conditional update:
- Customer identity and order ID must match.
- Restaurant and courier subaccount codes must be valid and distinct.
- Exact expected restaurant, courier and platform split shares are stored.
- Total must equal the persisted order total.
- Restaurant must have accepted the order.
- Payment must not already have started.
- Courier quote must still be valid.
- Payment reference must be the order-specific `mrai-food-<orderId>`.

The row is moved to PAYMENT_PENDING / PROCESSING before the external initialization call. If the external outcome is unknown, the state is UNCERTAIN; it must not be blindly initialized again.

### 4.2 Provider call

`PaystackPaymentGateway.initializeFoodSplitPayment`:
- Requires a real Paystack secret; the placeholder test key is rejected.
- Requires a valid customer email and unique reference.
- Validates integer-cent goods, courier and margin values.
- Enforces the margin formula and distinct restaurant/courier subaccounts.
- Calls Paystack's transaction initialization endpoint with ZAR and a flat split.
- Verifies the returned checkout URL is HTTPS and hosted on `checkout.paystack.com`.
- Persists the authorization URL and exact expected split through the order service.

Paystack subaccount creation and transaction verification methods also exist. Manual split settlement is deliberately unimplemented; the code does not fabricate payout records.

## 5. Signed Paystack webhook and settlement

Worker route: `POST /api/v25/webhook/paystack` in `src/worker.js`.

1. Requires D1 durable storage; otherwise responds 503 so Paystack can retry.
2. Reads a size-limited raw body and validates the Paystack HMAC-SHA512 signature using the configured secret. Placeholder key never authenticates a real webhook.
3. Processes refund lifecycle events separately; only `charge.success` is treated as a payment signal.
4. Validates required event data and provider transaction ID.
5. Claims a durable idempotency key derived from the provider transaction ID.
6. Finds the persisted food order by exact payment reference.
7. Compares exact amount and allowed payment/order state. A real charge with no matching order or mismatched amount/state is recorded for reconciliation, not silently treated as an internal order payment.
8. Calls `settleVerifiedFoodOrder`, which re-reads the order, validates reference/amount/currency/transaction identity and derives actual split evidence.
9. Verifies actual restaurant, courier and platform shares against the saved expected split and Paystack split formula.
10. Marks the order paid only after the split is verified and the persisted order is re-read.
11. Only then starts the courier booking path.
12. Persists settlement/reconciliation outcomes and acknowledges with 200/202/503 depending on the state. A verified payment with courier booking still pending is not reported as fully fulfilled.

Split mismatch is quarantined: payment can be recorded as verified charge evidence while fulfilment remains blocked and reconciliation is required. This is the correct distinction between money received and the order being safe to fulfil.

## 6. Refund workflow

`FoodRefundService` implements a deliberately narrow automated refund path, not arbitrary refunds:
- Eligible order must be paid, split-verified, within the supported time window, courier booking explicitly rejected, and have no courier booking ID.
- Refund request requires an approver identity, reason and split-recovery evidence reference.
- Eligibility is rechecked inside the insert statement.
- Refund starts as AWAITING_REVIEW with a unique stable reference.
- A separate reviewer must claim the refund; reviewer and approver must differ.
- Eligibility is checked again atomically at claim time.
- Paystack refund submission uses the exact original transaction reference, stable refund reference and exact amount.
- Provider response is checked for refund ID, reference, transaction reference, amount and currency.
- If provider outcome is uncertain, state becomes UNCERTAIN and response explicitly says not to resubmit before reconciliation.
- Refund webhooks update only a matching saved refund reference/transaction/amount; they never trigger another refund submission.
- Reconciliation queries Paystack by the unique refund reference and validates amount/currency/status before updating the local record.

The Worker exposes protected operational routes for request, execute and reconcile. These use configured service tokens and separate approver/reviewer identities. This is a machine/operator control, not yet a user-facing universal Core approval flow bound to organisation, resource and policy version.

## 7. Settlement evidence

`fetchFoodSettlementEvidence` is a read-only Paystack settlement lookup:
- Requires a real secret and a paid order with provider transaction/reference evidence.
- Resolves the saved Paystack subaccount code to exactly one provider subaccount.
- Looks up settlement records and their transaction pages for the order's provider transaction ID and payment reference.
- Bounds pagination and returns UNKNOWN/incomplete when scan limits or unsafe provider data prevent a complete result.
- A successful result proves inclusion in Paystack's successful settlement record; it does **not** prove the beneficiary bank account has been credited.

This distinction must remain in customer and operator reporting: payment success, split verification, Paystack settlement inclusion and bank-credit confirmation are four different evidence levels.

## 8. Universal merchant scope — important gaps

The existing restaurant lifecycle must not be mistaken for a universal commerce adapter.

- `src/commerce/adapters/universal.js`: `UniversalClickCollectAdapter.fetchCatalog()` returns an empty list; `placeOrder()` and `getStatus()` throw “not connected”.
- `src/commerce/adapters/onecart.js`: OneCart API credentials are not connected; catalogue methods return empty lists and ordering/status throw.
- `src/commerce/saApiStack.js`: providers default to DECLARED_NOT_CONNECTED unless an adapter returns verified evidence with provider request ID, checked timestamp and HTTPS source URL.
- `src/commerce/aggregator.js` and `publicRestaurantIntent.js` cover discovery/ordering-page discovery separately from the restaurant-owned D1 order lifecycle.
- Public restaurant discovery or a merchant website link is not proof that mrAI can submit an order, pay, track fulfilment or handle a refund.
- Current food order schema is single-restaurant; it does not yet implement a multi-merchant cart, cross-merchant substitutions, consolidated courier tour, per-merchant split/approval or partial fulfilment/refund.
- The current basket validator limits item quantity to 1; a general commerce engine needs quantity, unit, variant, modifier, tax/fee, discount, stock reservation, substitution and cancellation contracts.
- Restaurant menu ownership and order customer identity are phone-number keyed; general businesses, branches, franchisees, managers and delegated staff need resource-scoped organisation authority.
- Different merchant categories have different order lifecycles: prepared food, groceries, pharmacy, flowers, fuel, retail goods, services, tickets and government payments cannot be treated as one hardcoded restaurant flow. They should share a commerce transaction framework with typed domain profiles and provider capabilities.

## 9. Existing test suites found

- `tests/foodCheckout.test.js`
- `tests/foodPaymentSettlement.test.js`
- `tests/foodPricing.test.js`
- `tests/foodRefunds.test.js`
- `tests/foodSettlementReconciliation.test.js`
- `tests/paystack-courier-retry.test.js`
- `tests/restaurantMenus.test.js`
- `tests/restaurantDiscovery.test.js`
- `tests/restaurantMenuImage.test.js`
- `tests/publicRestaurantIntent.test.js`
- `tests/saFoodLanguage.test.js`
- `tests/core-v2-legacy-food-state.test.js`
- `tests/core-v2-legacy-food-state-store.test.js`
- `tests/core-v2-runtime-food-continuity.test.js`

Test filenames are an index, not proof every failure mode passes. Required additional/explicit assertions include:
- concurrent restaurant accept/reject and cancellation vs acceptance;
- payment initialization timeout after provider accepted but before local URL persistence;
- duplicate/same transaction webhook under simultaneous Worker isolates;
- split mismatch, duplicate transaction IDs, wrong currency and partial settlement pages;
- courier provider timeout after booking creation, missing booking ID, duplicate booking callback and late provider response after expiry;
- provider callback authentication, signature rotation and webhook replay across all event types;
- refund request race, approver/reviewer identity changes, provider refund accepted then network timeout, refund webhook before HTTP response, amount/reference mismatch and status regression;
- multi-merchant cart, partial cancellation/refund, substitution and merchant-specific fulfilment contracts;
- organisation/branch/team scoping, delegated authority and revocation while an order is awaiting approval;
- customer notification delivery uncertainty and no false “delivered” state.

## 10. Prioritised work

### P0 — prove existing food transaction safety
1. Trace the exact WhatsApp checkout/acceptance and courier quote invocation call sites to each provider adapter and prove the deployed adapter configuration from environment/health evidence (without exposing secrets).
2. Exercise initialization uncertainty and courier booking uncertainty with fault injection. Never retry unless provider proves no transaction/booking exists.
3. Confirm all refund endpoints are private operational interfaces, rate-limited, audited and inaccessible to ordinary users; add actor/resource/action-bound controls before user-facing refunds.
4. Ensure the customer status surface reports the exact persisted stage: request, restaurant acceptance, payment, split verification, courier booking, collection, transit, delivery, refund and reconciliation.

### P1 — universal commerce domain model
1. Define merchant, legal entity, branch, catalogue, product, SKU/variant, price, stock, basket, quote, order, fulfilment, payment, settlement, refund and dispute as distinct resources.
2. Introduce a provider capability manifest: operation, geography, category, credentials/scopes, live evidence, request ID, idempotency, callback verification, receipt, reconciliation and compensation.
3. Support multiple merchant types through domain profiles, not brand-specific code branches.
4. Build multi-merchant order orchestration only after per-merchant acceptance, stock reservation, payment split, courier route, partial fulfilment and partial refund semantics are specified.
5. Bind merchant/branch actions to the general organisation/team authority model; a restaurant owner, store manager, pharmacist or courier operator receives only scoped authority.

### P2 — Core migration
1. Keep the existing food D1 tables as the authoritative food transaction source until a complete Core adapter/state bridge is proven.
2. Implement a typed Core commerce task adapter that references the exact persisted order/payment/refund resources; no shadow duplicate order ledger.
3. Bind every preparation, approval and execution to actor/principal, organisation/legal entity/branch, order version, payload hash, provider capability and action-specific approval.
4. Preserve provider callbacks as authenticated machine events, not user natural-language requests.
5. Move one operation at a time only after parity tests, replay/recovery tests, observability and owner approval.

## 11. Release boundary

This document records source findings only. No production order, payment, refund, merchant menu, provider credential, webhook setting, D1 data, migration, deployment, routing or PR merge was changed.
