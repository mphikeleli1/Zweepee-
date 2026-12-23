# Live courier booking adapter

A live quote is not a courier reservation. mrAI keeps quote retrieval and booking as separate operations.

Configure these Cloudflare Worker secrets only when a real courier booking aggregator/provider is ready:

- `COURIER_BOOKINGS_URL`: HTTPS booking endpoint.
- `COURIER_BOOKINGS_TOKEN`: bearer token.\n- `COURIER_PROVIDER_ID`: the exact uppercase provider ID used by the quote response and Core order.\n- `COURIER_BOOKING_LOOKUP_URL`: HTTPS endpoint that definitively looks up a booking by idempotency key, order ID, quote ID and provider ID.

mrAI sends an authenticated POST with the deterministic Core courier idempotency key:

```json
{
  "orderId": "food-order-123",
  "providerId": "pingo",
  "quoteId": "provider-quote-123",
  "pickupLocation": "Restaurant street address",
  "dropoffLocation": "Customer delivery address",
  "items": [{ "name": "Burger", "category": "Food", "quantity": 1 }],
  "currency": "ZAR"
}
```

The provider must return a confirmed booking:

```json
{
  "status": true,
  "booking": {
    "bookingId": "provider-booking-123",
    "providerId": "pingo",
    "status": "CONFIRMED",
    "etaMinutes": 32,
    "trackingUrl": "https://provider.example/track/123",
    "bookedAt": "2030-01-01T12:00:00.000Z"
  }
}
```

Only a matching provider ID, booking ID, explicit `BOOKED` or `CONFIRMED` status, and positive integer ETA are accepted. Tracking links are retained only when HTTPS. Provider errors and malformed responses fail closed.

For a retryable rejection, the provider may return HTTP 409, 429, or 503 with this exact evidence:

```json
{
  "bookingCreated": false,
  "retryable": true
}
```

mrAI retries only when both fields are the boolean value `false` and `true` respectively. A status code by itself, a timeout, a network error, a 5xx response without this evidence, or a malformed response is **uncertain** and is quarantined for reconciliation. The provider must guarantee that `bookingCreated: false` means no booking was created for the supplied order/idempotency key.


Before any booking attempt or recovery retry, Core calls the lookup endpoint with GET query parameters `idempotencyKey`, `orderId`, `quoteId`, and `providerId` (plus `bookingId` during tracking). It must return one of:

```json
{ "status": true, "found": false, "definitive": true }
```

or

```json
{
  "status": true,
  "found": true,
  "booking": {
    "providerId": "PINGO",
    "bookingId": "provider-booking-123",
    "status": "CONFIRMED",
    "trackingUrl": "https://provider.example/track/123"
  }
}
```

A timeout, non-2xx response, malformed response, or `definitive: false` is uncertain and prevents a new booking. The booking POST carries the same deterministic Core idempotency key in its `Idempotency-Key` header. The lookup endpoint must be strongly consistent with the booking endpoint; do not configure a lookup endpoint that can return a false negative immediately after a successful booking.

**Important:** This is an adapter contract and validation layer, not a live connection to a courier. Do not configure it with a quote-only endpoint. Call booking only after the customer payment has been verified against the stored order amount and reference. Use the same order ID for retries so the provider can deduplicate requests.

## Authoritative lookup response contract

The lookup endpoint is a trusted provider-specific gateway, not a local cache or a fabricated "not found" response. It must query the courier provider's authoritative booking records using the exact mrAI order reference (and the provider's stable customer reference where supported).

A definitive absence is allowed only when the provider has completed that lookup and confirms no booking exists for that exact request:

```json
{
  "status": true,
  "found": false,
  "definitive": true
}
```

A found booking must echo all request correlation fields. The adapter rejects a result that omits or mismatches any of them:

```json
{
  "status": true,
  "found": true,
  "booking": {
    "providerId": "PICUP",
    "orderId": "food-order-123",
    "quoteId": "provider-quote-123",
    "idempotencyKey": "MRAI_COURIER_...",
    "bookingId": "provider-booking-123",
    "status": "CONFIRMED",
    "trackingUrl": "https://provider.example/track/provider-booking-123"
  }
}
```

Any timeout, authentication failure, malformed response, eventual-consistency delay, missing correlation field or ambiguous result is non-definitive. mrAI must keep the booking UNCERTAIN and must not submit another booking.

The generic endpoint contract is now strict about matching provider, order, quote, idempotency key, booking ID, status and HTTPS tracking URL. This does **not** mean a Picup-specific endpoint exists. Picup's private API specification and sandbox access are still required before implementing its actual wire protocol.
