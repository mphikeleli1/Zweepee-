# mrAI courier network strategy

## Decision

Build around one primary multi-carrier logistics platform, not a price-shopping engine. The objective is dependable delivery across South Africa with a single integration, one booking lifecycle, unified tracking and a commercially workable post-paid account.

Price is a tie-breaker, not the primary routing objective. A difference of a few rand is not worth sacrificing delivery success, coverage, collection reliability or customer experience.

## Provider qualification order

1. **Picup — first commercial/API evaluation.** Its published Multi Courier Management offering describes one integration to national and regional courier partners, configurable allocation rules, automated waybills, unified tracking and SLA/performance analytics. It also offers on-demand delivery and has pharmacy, grocery, QSR and retail experience. Public materials do not establish mrAI's API pricing, minimum volumes, post-paid terms or whether a deposit/wallet is required. These are hard commercial gates, not assumptions.
2. **Veloryx — second evaluation / alternative.** Its public site describes a live South African marketplace with live courier quotes, booking and tracking; its help centre says business accounts can use invoiced billing and that public API/webhooks exist. Public materials do not confirm API access terms, a no-wallet booking flow, credit approval requirements or the exact invoice settlement cycle.
3. **Internet Express / Ship Logic — direct-carrier fallback.** Its integration page advertises free API integration and a 30-day post-paid account option, subject to application. It is a direct carrier integration, not proven multi-carrier orchestration, so use it as an additional network option rather than the primary aggregator.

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

The transport aggregator already provides a single authenticated quote/booking adapter boundary and validates live quote identity, price, ETA and expiry. It currently sorts valid quotes by price. Before a real aggregator is connected, extend the response contract and selection logic to incorporate verified serviceability and reliability data; do not invent reliability scores or hard-code a provider as approved.

The current adapter is not evidence that Picup, Veloryx or any courier has been connected. Production activation requires signed commercial terms, credentials, sandbox tests and successful end-to-end tests.
