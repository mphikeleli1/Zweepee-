# Live courier quote adapter

The transport layer supports a trusted, server-side quote aggregator through two Cloudflare Worker secrets:

- `COURIER_QUOTES_URL`: HTTPS endpoint for the configured courier aggregator.
- `COURIER_QUOTES_TOKEN`: bearer token used to authenticate mrAI to that endpoint.

The endpoint is called with POST and JSON:

```json
{
  "pickupLocation": "Restaurant street address",
  "dropoffLocation": "Customer delivery address",
  "items": [{ "name": "Chicken burger", "category": "Food", "quantity": 1 }],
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

Only quotes with a provider identity, quote reference, positive integer amount, positive ETA, and expiry between now and two hours from now are accepted as live. The cheapest valid quote is selected. Invalid responses, expired quotes, missing route addresses, insecure URLs, and provider errors fail closed; no estimated quote is promoted to live.

## Important integration boundary

This is an adapter contract, not a claim that PicUp, WumDrop, Pingo, Droppa, Pargo, or another carrier has been connected. A real courier aggregator/provider endpoint and its credentials must be supplied and tested before checkout can be enabled. Keep the token in Cloudflare secrets, never in source code or WhatsApp messages.


## Customer price rule

After valid quotes are filtered, mrAI selects the lowest-cost quote that satisfies the requested route, vehicle/load class and delivery requirements. The customer price is the merchant's verified goods subtotal plus the selected courier's quoted amount plus a fixed 20% markup on that courier amount. Example: R100 courier quote becomes R120 delivery charge. The customer is shown one combined payable total; the courier's base quote and mrAI's markup remain internal settlement allocations. Never substitute a simulated quote when no suitable live quote exists.
