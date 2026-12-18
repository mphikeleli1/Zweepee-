> **Scope clarification — 18 December 2026:** This is an operational truth and retired-prototype audit, not a final commercial decision to abandon every market named below. A retired prototype or unverified provider path must remain disabled until safe, lawful, evidence-backed implementation exists. The underlying customer opportunity may be reassessed under [the authoritative WhatsApp-first Product Constitution](MRAI_PRODUCT_CONSTITUTION_WHATSAPP_FIRST.md). Keep it on the portfolio when a credible fighting chance exists; do not revive fabricated bookings, providers, prices, drivers or success claims.

# mrAI discontinued-product and legacy-capability audit

**Purpose:** prevent abandoned product ideas and prototype code from appearing as active mrAI services. This is a source-code audit, not proof that any provider is connected.

## Product direction (current)

mrAI is a WhatsApp-native personal-agent execution engine. It helps users understand a request, locate a credible destination, prepare the required information, submit only through an authorised and actually connected channel, and track evidence-backed outcomes.

mrAI does **not** operate its own transport fleet, e-hailing marketplace, courier company, travel agency, grocery retailer, payment institution, escrow custodian, or property agency.

## Retired product behaviour

| Legacy concept | Decision | Required behaviour |
|---|---|---|
| Mr Lift / own e-hailing fleet / passenger ride marketplace | **RETIRED** | No driver onboarding, dispatch, fare quote, ride booking, driver ETA, or fleet-status claim. |
| mrAI-created Uber/Mozio airport vouchers | **RETIRED** | No generated voucher, invented provider booking, or driver-dispatched status. |
| Face-to-face self-collection and seller PIN handover | **RETIRED** | Courier-fulfilled Pay & Collect only. No self-collection PIN may release funds. |
| Direct custody of customer funds / mrAI-operated escrow | **NOT A PRODUCT** | Payments must be provider-led; no claim that mrAI holds or transfers funds. |
| Property-agent network / automatic viewing scheduling | **NOT LIVE; no false success** | Preparation or a request pack only until a verified directory and provider acknowledgement exist. |

## Retained only as conditional / provider-led capabilities

| Capability | Retention rule |
|---|---|
| Courier fulfilment for goods | Retain the orchestration interface only. A real quote, booking and tracking event must come from a configured courier provider. No mrAI-owned runners or fleet. |
| Moving / furniture transport | May prepare a request; must not claim a truck or driver is booked without provider confirmation. |
| Travel search, flights, hotels and car hire | Keep preparation/handoff code where useful, but no sample fares, inventory, bookings, check-in or rebooking claims without live provider evidence. |
| Retail, grocery and restaurant ordering | Keep reusable catalogue/order plumbing only where real merchant and fulfilment integrations are configured and verified. No sample catalogue/price as live data. |
| P2P / agent commerce | Keep only with explicit approval by both parties, provider-led payment, courier fulfilment and verifiable transaction states. |
| Transport permits and regulatory help | A user asking for their own permit/licence assistance is distinct from mrAI operating a ride-hailing business. Preparation is allowed; filing requires a verified official channel. |

## Current code changes in this audit

- Removed the Airport Transfer button from the flight confirmation screen.
- Replaced the legacy airport transfer booking handler with a clear retired-service response.
- Made the legacy ground-transfer method fail closed: no voucher code, provider name, fare, or driver dispatch.
- Removed face-to-face self-collection PIN handling from WhatsApp.
- Removed PIN generation/release from the P2P escrow prototype and updated its user-facing instructions to courier-only fulfilment.
- Added regression expectations for the retired ground-transfer and self-collection paths.
- Removed the hard-coded sample job-seeker profiles from runtime initialisation; test fixtures now exist only inside the test suite.
- Replaced the employer button's hard-coded candidate unlock with a no-match/no-contact response.
- Removed the fabricated courier name, driver name and ETA from accepted A2A counter-offers; acceptance no longer claims a dispatch.
- Changed marketplace listing feedback from 'published and matched' to a draft-only acknowledgement because no live marketplace publication/matching proof exists.
- Removed the runtime's seeded sample job candidates; candidate matching now starts empty and requires actual candidate records.
- Removed hard-coded sample property, travel-ticket and holiday-bundle offers from AgentMatchingEngine; those searches now return no verified matches until a real directory/feed is connected.
- Deleted three unreferenced duplicate source snapshots (`sessionEngine (1).js`, `sessionEngine (2).js`, `worker (1).js`) so retired prototype paths cannot be mistaken for active entry points. The deployed entry point remains `src/worker.js`.
- Removed fabricated remittance recipient, amount, exchange-rate and fee details; remittance now only offers authorised-provider preparation and no money movement.
- Replaced the fake e-hailing vehicle/insurance/permit pack with personal permit-preparation guidance, explicitly stating mrAI does not run a passenger fleet.
- Added a universal fail-closed boundary around all legacy scenario render-shapes: unless the scenario carries a complete verified provider receipt and evidence URL, its demo payload cannot be returned as a live price, recipient, order, booking, filing or dispatch. Guided multi-step journeys are preserved.
- Replaced the fictional spaza bakkie-fleet, wholesaler prices and order total with a preparation-only stock enquiry; no local fleet or supplier quote is claimed.
- Removed default PicUp/WumDrop/Pargo/Droppa/Pingo/TruckIn/Muvr sample rate cards and the fabricated 'local network failover' quote. Courier quoting now requires an authenticated configured provider endpoint and returns no quote otherwise.

## Audit boundaries and remaining work

This audit does not delete all commerce, courier, travel, or payment source files. Some contain reusable code or provider-led flows that may become legitimate after integration. Deleting them wholesale would damage retained mrAI capabilities.

The remaining repository-wide review must classify every legacy vertical as:
1. retained and verified live;
2. retained but preparation-only / provider not connected;
3. retired and blocked;
4. reusable infrastructure only.

No capability may be described as live merely because a class, adapter, API name, test fixture, or sample method exists. Tests must assert that retired routes cannot produce success, and deployment must be separately verified.
