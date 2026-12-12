# Live courier booking adapter

A live quote is not a courier reservation. mrAI keeps quote retrieval and booking as separate operations.

Configure these Cloudflare Worker secrets only when a real courier booking aggregator/provider is ready:

- `COURIER_BOOKINGS_URL`: HTTPS booking endpoint.
- `COURIER_BOOKINGS_TOKEN`: bearer token.

mrAI sends an authenticated POST with an idempotency key equal to the mrAI order ID:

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

**Important:** This is an adapter contract and validation layer, not a live connection to a courier. Do not configure it with a quote-only endpoint. Call booking only after the customer payment has been verified against the stored order amount and reference. Use the same order ID for retries so the provider can deduplicate requests.


For a separately approved and separately paid replacement delivery quote, mrAI uses a distinct idempotency key derived from the original order ID and the unique recovery approval ID. This prevents a provider from conflating the replacement quote with the original expired booking attempt. The provider must still document and prove its idempotency and lookup semantics in sandbox; sending a header alone is not proof of provider-side deduplication.
