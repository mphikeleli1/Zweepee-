# Picup courier integration — readiness and implementation contract

## Decision
Picup is the selected first courier integration for mrAI food delivery. Picup publicly advertises on-demand delivery, QSR/food-delivery support, API integration, live tracking and automated customer notifications.

## Verified from Picup's public material
- Picup's integration portal is https://integrate.picup.co.za/.
- Picup says an active business account with API access enabled is required.
- Its published integration guide says credentials include an API key and secret, obtained from account settings or Picup support.
- Picup describes API capabilities for order placement, real-time tracking, and delivery management (including cancel/modify).
- Picup says a sandbox/testing environment is available.
- Its on-demand operational guide requires collection and delivery details, collection time, fleet/vehicle selection, parcel size/dimensions, a customer reference, a quote, then explicit confirmation/dispatch.
- Picup's help material describes searching orders by customer reference or waybill and viewing trip status and proof of delivery.

Sources:
- https://picuptechnologies.freshdesk.com/support/solutions/articles/153000142211-integrating-your-system-with-picup-a-step-by-step-guide
- https://picuptechnologies.freshdesk.com/support/solutions/articles/153000178397-on-demand-placing-an-order
- https://picuptechnologies.freshdesk.com/support/solutions/articles/153000142593-searching-for-an-order
- https://home.picup.co.za/contact-us/

## Do not invent the wire protocol
The public integration portal did not expose its API specification during this review. No endpoint paths, HTTP verbs, request schemas, auth header format, signature scheme, webhook event names, idempotency semantics, or sandbox base URL are asserted here. Do not implement guessed Picup endpoints or treat generic courier adapter fields as Picup's actual API.

## Current mrAI callback implementation — not yet Picup-verified

The current Worker exposes `POST /api/v25/webhook/picup`. It authenticates the request with the static shared secret in `COURIER_WEBHOOK_TOKEN`, supplied in the `x-mrai-courier-token` header. It accepts a JSON booking identifier from `bookingId`, `booking_id`, or `waybill_number`, plus a normalized `status`, then applies the existing monotonic delivery state transition and queues notifications.

This is a temporary generic callback boundary, **not evidence that Picup's actual webhook contract matches it**. The current handler does not verify a Picup HMAC/signature, timestamp freshness, or provider event ID; it therefore cannot provide provider-event-level replay detection or event audit deduplication. Duplicate and stale normalized statuses are handled by the local order state machine, which is not a substitute for authenticating the provider's signed event and recording its unique event ID.

Before enabling the callback for Picup production traffic, obtain Picup's documented signing method and event schema. Implement raw-body signature verification (if supported by Picup), timestamp/replay controls, durable provider event-ID deduplication, strict event-to-booking correlation, and provider retry/acknowledgement behaviour exactly as their specification requires. If Picup does not support signed callbacks or unique event IDs, document the compensating controls and require authoritative status polling/reconciliation before launch.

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
11. Written confirmation that the account may be used for mrAI's third-party food-delivery marketplace flows and the intended volumes/operating areas.

Picup's public contact page lists info@picup.co.za and offers a software/API integration discussion: https://home.picup.co.za/contact-us/

## mrAI adapter acceptance contract
Implement the Picup adapter only after receiving the real spec. Map provider-specific operations into the existing courier boundary:
- quote: validate pickup/drop-off, parcel data, service availability, full price and quote expiry;
- book: submit only after payment is verified and the restaurant order is accepted; send a stable mrAI order reference if Picup supports it;
- reconcile: after any ambiguous booking timeout, query Picup by that stable reference before any retry;
- cancel: only report cancellation after Picup confirms it;
- status: normalize provider states into mrAI's durable delivery lifecycle;
- webhook: authenticate, deduplicate by provider event ID, validate booking/order correlation, and persist before acknowledging;
- proof of delivery: retain provider reference and timestamp/evidence metadata.

## Non-negotiable safety rules
- Never blindly retry a booking after timeout or lost acknowledgement.
- An idempotency header is not proof that Picup enforces idempotency. Verify provider behaviour in sandbox and contract.
- If Picup cannot authoritatively reconcile an ambiguous booking, keep it UNCERTAIN and require operator review.
- A quote is not a booking. A booking acknowledgement is not proof of pickup or delivery.
- Do not tell a customer the courier is booked until the booking ID is durably stored.
- Keep API credentials in Cloudflare secrets; never commit them or expose them in logs.
- Keep production checkout disabled until sandbox tests pass and a controlled production pilot confirms quote, booking, reconciliation, tracking, cancellation and POD.

## Current status
SELECTED — public capabilities verified — private API specification and credentials not yet available to this repository — no Picup connection or live booking claimed.


## mrAI configuration gate

After Picup supplies the real API contract and the adapter is mapped and sandbox-tested, the Worker configuration must include COURIER_EXPECTED_PROVIDER_ID set to the exact stable providerId returned by the authenticated quote adapter. Replacement quotes are rejected if that ID does not match. Do not guess this value or copy a display name into it. The current generic adapter variables (COURIER_QUOTES_URL, COURIER_QUOTES_TOKEN, COURIER_BOOKINGS_URL, COURIER_BOOKINGS_TOKEN) are not Picup credentials or proof of a Picup connection.

The paid-order recovery flow can create a separate delivery-only Paystack charge and book only against the exact replacement quote, but it remains disabled for practical production use until Picup's provider ID, quote and booking contracts, reconciliation lookup, webhook verification, and sandbox tests are complete.
