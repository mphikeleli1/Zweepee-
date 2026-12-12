# Live courier quote adapter

The transport layer supports a trusted, server-side quote aggregator through two Cloudflare Worker secrets:

- `COURIER_QUOTES_URL`: HTTPS endpoint for the configured courier aggregator.
- `COURIER_QUOTES_TOKEN`: bearer token used to authenticate mrAI to that endpoint.

The endpoint is called with POST and JSON:

```json
{
  "pickupLocation": "Merchant street address",
  "dropoffLocation": "Customer delivery address",
  "items": [{ "name": "Item", "category": "Food", "quantity": 1 }],
  "totalWeightKg": 1,
  "requiredVehicleClass": "BIKE",
  "currency": "ZAR"
}
```

It must return:

```json
{
  "status": true,
  "quotes": [
    {
      "providerId": "provider-id",
      "providerName": "Courier provider",
      "quoteId": "provider-quote-reference",
      "amountCents": 5200,
      "etaMinutes": 35,
      "expiresAt": "2030-01-01T12:15:00.000Z"
    }
  ]
}
```

Only quotes with a provider identity, quote reference, positive integer amount, positive ETA, and expiry between now and two hours from now are accepted as live. Invalid responses, expired quotes, missing route addresses, insecure URLs, and provider errors fail closed; no estimated quote is promoted to live.

## Provider selection policy

Do not route on price alone. First reject quotes that fail route coverage, vehicle/load compatibility, collection requirements, delivery window, serviceability or quote validity. Prefer providers that meet mrAI's verified reliability threshold based on observed successful deliveries, on-time delivery, collection success, exception rate and proof-of-delivery completeness. Among providers that meet the threshold, use ETA and then price as tie-breakers. A few rand of savings must never outweigh materially better delivery reliability.

Reliability data must come from mrAI's own persisted delivery outcomes or another explicitly verified source. Never accept a provider's self-reported score as mrAI's observed performance, and never invent a score. Until sufficient performance history exists, use verified service commitments and operational suitability, and mark reliability as unknown.

The current implementation validates quotes and sorts by price. The reliability-aware selection policy is the required next code change before connecting a production aggregator; do not represent it as implemented yet.

## Customer price rule

After a suitable provider is selected, mrAI adds a fixed 20% markup to that courier's verified quote. Example: R100 courier quote becomes R120 delivery charge. The customer is shown one delivery price; the courier's base quote and mrAI's markup remain internal settlement allocations. Never substitute a simulated quote when no suitable live quote exists.

## Payment and booking boundary

A quote is not a reservation. Obtain explicit customer approval, collect and verify the customer's payment server-side, then submit the exact quote reference for booking. Persist and verify the provider booking ID before telling the customer the delivery is booked. No booking may occur before verified payment. No provider requiring mrAI to pre-fund a wallet, deposit or shipment may be enabled under the no-working-capital model.

## Provider connection status

This is an adapter contract, not a claim that Picup, Veloryx, Internet Express, or another carrier has been connected. A real provider must pass the commercial gates in `docs/courier-network-strategy.md`, supply credentials and sandbox access, and pass end-to-end quote, payment, booking, tracking and exception tests before production checkout is enabled. Keep tokens in Cloudflare secrets, never in source code or WhatsApp messages.


For the current mrAI launch, the adapter also requires COURIER_EXPECTED_PROVIDER_ID to be configured to the exact stable ID of the contracted first partner (Picup). It rejects quotes from any other provider and refuses to quote when the expected ID is missing. The provider ID must come from the authenticated provider response and Picup onboarding; never guess it.
