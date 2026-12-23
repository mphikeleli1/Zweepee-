# mrAI courier network strategy

## Decision

Build direct carrier integrations as the default wherever a carrier offers an authorised, commercially viable API for the required route and service. Use a multi-carrier aggregator only as a last resort for routes or fulfilment needs that cannot be covered reliably through direct carrier integrations. Do not choose an aggregator merely to reduce integration effort.

Price is a tie-breaker, not the primary routing objective. A difference of a few rand is not worth sacrificing delivery success, coverage, collection reliability or customer experience. All options must still meet mrAI's no-float and customer-protection requirements.

## Provider qualification order

1. **Direct carrier APIs — first evaluation.** Evaluate each carrier against actual coverage, service types, live quote, booking, cancellation, tracking, proof of delivery, authoritative lookup and post-paid terms. Connect the carrier directly when its API meets the required route and service.
2. **Additional direct carriers — extend coverage.** Add more direct carrier adapters where they fill geographic, vehicle, parcel or service-window gaps. Core retains one unified booking and tracking lifecycle.
3. **Picup / Veloryx or another multi-carrier platform — last-resort coverage layer.** Evaluate only where no suitable authorised direct carrier integration can serve the required route or operational need. Their aggregator convenience does not override the direct-first policy. Confirm API access, pricing, minimum volumes, post-paid terms, wallet/deposit requirements and authoritative booking lookup before activation.

## Non-negotiable commercial gates

Do not enable production booking until the provider confirms in writing:

- No mandatory prepaid wallet, per-shipment prepayment, deposit, minimum balance or bank guarantee.
- A post-paid invoice or settlement arrangement that allows customer funds to clear before mrAI's courier liability falls due.
- No setup fee, integration fee, monthly minimum or volume commitment for the initial launch.
- API access for live quotes, booking, cancellation/exception handling, tracking and proof of delivery.
- Actual route-level serviceability, vehicle/load compatibility, quote expiry, surcharges and delivery SLA in API responses.
- Clear responsibility for failed collection, failed delivery, loss, damage, insurance, cancellation and refunds.
- A sandbox and written production onboarding requirements.

A free account or free API does not, by itself, prove that bookings can be made without pre-funding. An invoiced business account does not, by itself, prove that no deposit or credit guarantee is required.

## Routing policy

The routing engine must:

1. Reject quotes that do not cover the full route, parcel/load class, requested service window or collection requirements.
2. Reject estimates, expired quotes, missing quote IDs and quotes with undisclosed/uncapped surcharges.
3. Prefer providers with proven service performance using mrAI's own observed delivery history: successful delivery rate, on-time rate, collection success, exception rate and proof-of-delivery completeness.
4. Use ETA and then total courier cost as tie-breakers among providers that meet the reliability threshold.
5. Until enough mrAI delivery history exists, use provider-published service commitments and operational fit, and do not pretend an unverified reliability score exists.
6. Record the selected provider, rejected alternatives, quote IDs, quoted costs, SLA, reason for selection, booking result, tracking events and proof of delivery. Use those outcomes to improve future routing deterministically.

The system must not choose a marginally cheaper provider if that provider is less suitable for the route or has materially worse observed performance.

## Payment and settlement sequence

1. Obtain a valid live courier quote and calculate the customer-facing delivery price as courier cost plus 20% of that cost.
2. Show the customer one delivery charge; do not expose the courier's base price or mrAI's margin breakdown.
3. Obtain explicit customer approval and collect the full customer payment through the configured payment gateway.
4. Verify payment server-side. Only then request the courier booking using the exact quote reference.
5. Confirm the booking and persist its provider booking ID before telling the customer it is booked.
6. Settle the courier base cost from cleared customer-funded proceeds under the approved provider billing terms. mrAI must not advance funds or top up a wallet.
7. Keep the 20% courier-cost markup as mrAI's delivery revenue, subject to payment processing costs and any disclosed aggregator platform fees.

If the provider requires funds before the customer payment clears, the integration fails the no-float requirement and must not be enabled.

## Current implementation boundary

The transport aggregator adapter remains available as a technical fallback boundary; its existence does not make an aggregator the default provider. Core should expose direct-carrier adapters through the same quote/booking/tracking lifecycle and select a direct carrier whenever it can satisfy the route and service requirements. An aggregator may be selected only when the direct carrier set has no viable authorised option.

The current adapter is not evidence that Picup, Veloryx or any direct carrier has been connected. Production activation requires signed commercial terms, credentials, authoritative lookup, sandbox tests and successful end-to-end tests.
