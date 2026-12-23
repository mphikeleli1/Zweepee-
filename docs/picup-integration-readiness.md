# Picup courier integration — readiness and implementation contract

## Decision

Picup is mrAI's selected **first courier integration** and the default commercial path for universal merchant delivery, subject to technical onboarding and commercial approval. This is not limited to restaurants: the target use cases include food, groceries, pharmacy, flowers, liquor, hardware and general retail where a merchant has confirmed a pickup/collection order.

The operating strategy is one credible primary provider first. Price is a tie-breaker, not the optimisation objective; reliable collection, delivery coverage, serviceability, tracking and proof of delivery matter more than saving a few rand. A second courier is deferred until Picup's coverage, capacity, pricing or reliability demonstrates a real need.

## Verified from Picup's public material

- Picup's integration portal is https://integrate.picup.co.za/.
- Picup says an active business account with API access enabled is required.
- Its published integration guide says credentials include an API key and secret, obtained from account settings or Picup support.
- Picup describes API capabilities for order placement, real-time tracking, and delivery management (including cancel/modify).
- Picup says a sandbox/testing environment is available.
- Its public material describes on-demand delivery, retail, grocery, pharmacy and QSR use cases, plus multi-courier management.
- Its on-demand operational guide requires collection and delivery details, collection time, fleet/vehicle selection, parcel size/dimensions, a customer reference, a quote, then explicit confirmation/dispatch.
- Picup's help material describes searching orders by customer reference or waybill and viewing trip status and proof of delivery.
- Picup's public help article, "Searching for an order" (18 June 2024), documents a **manual dashboard** search by reference or waybill, followed by trip status and POD review: https://picuptechnologies.freshdesk.com/support/solutions/articles/153000178400-searching-for-an-order. It does not publish an API lookup path, authentication contract, or machine-readable definitive-absence response.

Sources:
- https://picuptechnologies.freshdesk.com/support/solutions/articles/153000142211-integrating-your-system-with-picup-a-step-by-step-guide
- https://picuptechnologies.freshdesk.com/support/solutions/articles/153000178397-on-demand-placing-an-order
- https://picuptechnologies.freshdesk.com/support/solutions/articles/153000142593-searching-for-an-order
- https://home.picup.co.za/contact-us/
- https://home.picup.co.za/industries/retail/
- https://home.picup.co.za/industries/grocery-perishables/
- https://home.picup.co.za/industries/quick-service-restaurants/

## Existing mrAI groundwork

- The universal merchant order lifecycle is Core-owned and covers customer approval, payment state, merchant acceptance, courier booking and delivery completion.
- The universal courier coordinator requires a provider adapter with authoritative booking lookup and booking operations. It binds booking to the exact quoted provider and refuses to book before verified payment and merchant acceptance.
- Core stores courier provider/booking identity and verified delivery lifecycle events for later performance reporting.
- A Picup-named webhook route already exists in the legacy Worker, but it updates restaurant-order tables through RestaurantMenuService. It is **not** the universal Core merchant webhook and must not be mistaken for a completed Picup integration.
- The generic transport aggregator is only an authenticated adapter boundary. Its configured endpoint is not proof that Picup is connected.

## Do not invent the wire protocol

The public integration portal did not expose its API specification during this review. No endpoint paths, HTTP verbs, request schemas, auth header format, signature scheme, webhook event names, idempotency semantics, or sandbox base URL are asserted here. Do not implement guessed Picup endpoints or treat generic courier adapter fields as Picup's actual API.

## Required Picup onboarding package

Obtain from Picup:
1. API specification/OpenAPI or complete endpoint documentation.
2. Sandbox base URL, production base URL, API key/secret issuance and rotation procedure.
3. Authentication/signing requirements and webhook signature verification details.
4. Quote request/response examples, including service area, vehicle/fleet, dimensions, weight, pickup window, VAT/fees and quote expiry.
5. Booking request/response examples and the provider's duplicate-submission/idempotency behaviour.
6. A lookup endpoint that can authoritatively find a booking by mrAI's stable customer reference/order ID after a timeout.
7. Cancellation semantics and whether cancellation is confirmed synchronously.
8. Tracking/status endpoint and webhook event catalogue, retry policy, event IDs and ordering guarantees.
9. Proof-of-delivery fields and retrieval method.
10. Sandbox test credentials and test cases for timeout-after-acceptance, duplicate requests, cancellation, no-driver-available and failed delivery.
11. Written confirmation that the account may be used for mrAI's third-party merchant marketplace flows (not only a single restaurant), intended volumes and operating areas.
12. Commercial confirmation of onboarding/setup fees, monthly or volume minimums, wallet/deposit/prepayment requirements, invoicing/post-paid terms, surcharges and liability for failed/lost/damaged deliveries.

## mrAI adapter acceptance contract

Implement the Picup-specific client only after receiving the real spec. Map provider-specific operations into the existing universal courier boundary:
- quote: validate pickup/drop-off, parcel data, service availability, full price and quote expiry;
- book: submit only after payment is verified and the merchant has accepted the order; send a stable mrAI order reference if Picup supports it;
- reconcile: after any ambiguous booking timeout, query Picup by that stable reference before any retry;
- cancel: only report cancellation after Picup confirms it;
- status: normalize provider states into mrAI's durable delivery lifecycle;
- webhook: authenticate using Picup's documented signing method, deduplicate by provider event ID, validate booking/order correlation, and persist before acknowledging;
- proof of delivery: retain provider reference and timestamp/evidence metadata.

The adapter must feed the existing universal Core order lifecycle. Do not create a second Picup-specific order engine or bypass approval, payment verification, merchant acceptance, idempotency or sender ownership.

## Non-negotiable safety and commercial rules

- Never blindly retry a booking after timeout or lost acknowledgement.
- An idempotency header is not proof that Picup enforces idempotency. Verify provider behaviour in sandbox and contract.
- If Picup cannot authoritatively reconcile an ambiguous booking, keep it UNCERTAIN and require operator review.
- A quote is not a booking. A booking acknowledgement is not proof of pickup or delivery.
- Do not tell a customer the courier is booked until the booking ID is durably stored.
- Keep API credentials in Cloudflare secrets; never commit them or expose them in logs.
- No provider requiring mrAI to pre-fund a wallet, deposit or shipment may be enabled under the no-working-capital model.
- Keep production checkout disabled until sandbox tests pass and a controlled production pilot confirms quote, booking, reconciliation, tracking, cancellation and proof of delivery.

## Current status (reviewed 2026-12-23)

SELECTED AS FIRST PROVIDER — public capabilities and manual order search by reference/waybill verified — universal Core order/approval/booking lifecycle prepared — generic lookup gateway now requires exact provider/order/quote/idempotency correlation for found bookings — Core will not treat dashboard search or a local cache as authoritative absence — Picup private API specification, machine lookup endpoint, sandbox credentials and commercial terms are still not available to this repository — no live Picup connection or booking claimed.
