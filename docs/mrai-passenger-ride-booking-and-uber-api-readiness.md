# mrAI passenger ride-booking source and integration readiness audit

Audit date: 2026-12-18  
Branch: `core2-final-selection-contract-ci`

## Executive finding

The current repository does **not** implement passenger ride booking through Uber, Bolt or inDrive. It deliberately retired mrAI's own e-hailing fleet and passenger marketplace, and the remaining ground-transfer method returns `SERVICE_RETIRED`.

That retirement must remain in place for an mrAI-owned fleet. It does not rule out a separate, permissioned integration that uses a rider's own third-party account, subject to that provider's terms and approval.

The desired product is a WhatsApp-native assistant that can help an account holder request an authorised ride for a family member, such as an elderly parent. It must not collect the account password, operate the rider's mobile app by screen automation, impersonate the account holder, or claim a ride is booked until the provider confirms it.

## Repository evidence

### 1. Product retirement boundary

`docs/discontinued-product-audit.md` explicitly retires:

- Mr Lift / mrAI's own e-hailing fleet / passenger ride marketplace.
- Driver onboarding, dispatch, fare quoting, ride booking, driver ETA and fleet-status claims.
- mrAI-created airport transfer vouchers and invented driver bookings.

It also states that retained courier fulfilment is provider-led and that moving/furniture transport may prepare a request but cannot claim a driver or truck is booked without provider confirmation.

This is a product-safety boundary, not a prohibition on an official third-party API integration.

### 2. Current transport adapter is for goods/courier, not passengers

`src/transport/aggregator.js` implements:

- Authenticated courier quote retrieval through `COURIER_QUOTES_URL` and `COURIER_QUOTES_TOKEN`.
- Courier booking through `COURIER_BOOKINGS_URL` and `COURIER_BOOKINGS_TOKEN`.
- Validation of identified, unexpired courier quotes.
- A separate booking operation after payment verification.
- Explicit safe-to-retry, rejected and outcome-uncertain results.
- No local fleet, sample rate card or synthetic quote.

Its payloads contain goods items, weight, pickup/dropoff and ZAR currency. It is not a passenger ride adapter and must not be reused as one.

### 3. Ground-transfer method is intentionally retired

`src/commerce/tripManagement.js` exposes `arrangeGroundTransfer()`, but it always returns:

- `success: false`
- `executed: false`
- `status: SERVICE_RETIRED`
- `driverStatus: NOT_BOOKED`

The message explicitly says mrAI does not operate an e-hailing fleet or arrange ground transport. `tests/all.test.js` asserts this retired result.

### 4. Worker/session runtime has no passenger ride path

`src/whatsapp/sessionEngine.js` constructs `TransportAggregator` for courier delivery and `TripManagementEngine` for flight/check-in support. The flight path is explicitly gated by a verified Core travel interpretation and `flightsLive = false` returns an honest not-live message.

The inspected session engine contains no Uber, Bolt or inDrive rider OAuth flow, passenger ride estimate/request/status/cancel adapter, or persisted passenger trip aggregate. The current Core feature catalogue lists `transport.ground` as a migration feature, not a completed passenger booking integration.

### 5. State ownership

The generic session checkpoint includes courier checkout fields such as `cart`, `deliveryQuote`, `transactionId`, `restaurantOrderId`, `activeAddress` and `step`. These are not a passenger ride record.

A passenger integration needs its own durable trip resource, linked to:
- the authenticated account owner / principal;
- the person requesting the ride;
- the passenger / person being collected (where provider rules allow);
- pickup and destination place identities;
- selected product/vehicle and exact estimate;
- approval to request this particular ride;
- provider request ID and provider-confirmed state;
- cancellation and support state;
- audit and reconciliation events.

Do not store the ride only in a transient WhatsApp session or reuse food/courier order fields.

## Official Uber Riders API research

Official Uber developer documentation reviewed on 2026-12-18:

- Riders API introduction: https://developer.uber.com/docs/riders/introduction
- Scopes: https://developer.uber.com/docs/riders/guides/scopes
- Ride request best practices: https://developer.uber.com/docs/riders/ride-requests/tutorials/api/best-practices
- Request creation reference: https://developer.uber.com/docs/riders/references/api/v1.2/requests-post
- OAuth user access token: https://developer.uber.com/docs/riders/guides/authentication/user-access-token
- API sandbox/reference: https://developer.uber.com/docs/riders/references/api

The official documentation describes a real Riders API flow:
1. The rider authorises the app through OAuth.
2. The app uses the rider's bearer token, not the user's Uber password.
3. The app retrieves eligible products and an estimate.
4. For an upfront fare, the request flow uses the product and fare estimate identifier.
5. The app sends a ride request through the documented request endpoint.
6. The app handles provider responses and retrieves request/trip status.

The ride-request endpoint is privileged and requires the `request` OAuth scope. Uber's documentation says this scope is limited to the developer and invited app admins by default; production use by the general public requires Full Access approval. Uber also requires the app to be complete for review and a public privacy policy before Full Access is granted. The Riders API introduction separately says API access requires approval and directs developers to an Uber Business Development representative or point of contact.

This means a developer app existing in the dashboard is not proof that mrAI can book rides for the public. The user reports that the mrAI test app was created on 13 December 2026, but has no agreement or scopes configured. The app must not be treated as authorised.

### Important distinction: estimate is not booking

The Rides API has distinct estimate and request operations. An estimate-only integration or MCP tool cannot create a ride. Do not let an estimate response produce a booked/confirmed state or a driver ETA.

### Family member as passenger

The requested use case is the account holder authorising mrAI with their own Uber rider account and asking for a ride for their father. The source material reviewed here does not establish the exact permitted guest-passenger semantics for the account's country, product and API agreement.

Before implementation, obtain written confirmation from Uber on:
- whether the authorised rider may request a ride where the account holder is not the passenger;
- whether the API supports guest/passenger identity or contact details for this use case;
- what the driver and passenger are shown;
- who receives trip communications and can cancel;
- whether the feature is available in South Africa for the relevant products;
- whether any additional Uber for Business / Guest Rides product is required.

Do not assume that the standard rider request endpoint is equivalent to Uber for Business Guest Rides.

## Required mrAI product behaviour

The user should be able to say naturally: "Please get my father an Uber from home to the clinic."

mrAI should:
1. Understand this as a passenger ride request, not a courier or food delivery.
2. Confirm the account owner and whether the intended passenger is the account holder or a permitted guest.
3. Capture the pickup and destination, resolve ambiguous addresses and verify the pickup point.
4. Retrieve only live, provider-sourced products, fare estimates and pickup ETAs available to the authorised account.
5. Explain the actual provider estimate and any uncertainty in plain language.
6. Ask for an explicit, ride-specific approval immediately before creating the request. Approval must bind to the account principal, passenger, route, selected product, fare/estimate, and current request version.
7. Submit once using a stable idempotency strategy if supported by the provider.
8. Store the provider request ID and exact response.
9. Tell the user "request submitted" only when the provider confirms acceptance; distinguish a request accepted/processing state from a driver assigned / trip confirmed state.
10. Reconcile status from the provider. Never invent a driver, vehicle, plate, ETA, pickup or completed trip.
11. Treat timeouts and ambiguous responses as `OUTCOME_UNCERTAIN`; query the provider before retrying so a second driver is not accidentally requested.
12. Support explicit cancellation only through a documented, authorised provider endpoint and report its confirmed result.
13. Send concise updates to the account holder and, only where authorised and supported, the passenger.

If Uber does not approve the API, mrAI may offer a clearly labelled official Uber deep link or handoff if permitted. That is not the same as booking inside WhatsApp. Do not automate the Uber app UI or scrape it.

## Security and architecture requirements before any live request

- Use OAuth 2.0 authorisation-code flow and least-privilege scopes. Never ask for or store an Uber password.
- Keep client secrets and access/refresh tokens server-side, encrypted at rest, with rotation, revocation and access audit.
- Bind each token to the actual Uber account owner and mrAI actor; do not share one user's token with another WhatsApp user.
- Make the distinction between account owner, person requesting, and passenger explicit.
- Check provider permission and country/product availability at runtime.
- Separate quote/estimate, prepared request, approved request, provider-accepted request, driver-assigned trip, in-progress trip, completed trip, cancelled trip and uncertain outcome.
- Persist provider request IDs and raw evidence in a minimised, protected record; never log bearer tokens or unnecessary passenger data.
- Require explicit approval for every ride request and cancellation; no generic YES reuse.
- Make the provider authoritative for price, driver assignment, ETA, trip state and cancellation.
- Reconcile callbacks/polling idempotently and preserve uncertainty on ambiguous timeouts.
- Provide an accessible WhatsApp interaction suitable for a person arranging a ride for an elderly family member.

## Build sequence

**P0 — Access confirmation (no code execution):**
- Confirm the exact Uber app and account ownership.
- Ask Uber for access to Riders API and the privileged `request` scope, and get written confirmation for South African availability and the family-member/guest passenger use case.
- Obtain the required agreement, callback/redirect configuration, scope list and production approval path.
- Confirm whether the existing test app can be used or needs reconfiguration. Never publish or send secrets in chat or GitHub.

**P1 — Safe sandbox prototype:**
- Implement OAuth state/PKCE as required by Uber's current app configuration, callback validation, token encryption and revocation.
- Implement read-only profile/product/estimate calls first.
- Implement sandbox ride request/status/cancel only after the sandbox supports the exact endpoint and test credentials are approved.
- Add contract tests for scope denial, revoked token, invalid route, duplicate request, timeout after provider acceptance, delayed driver assignment, cancellation races and provider outage.

**P2 — Durable Core integration:**
- Add a typed passenger-trip aggregate and provider capability manifest.
- Add a deterministic Uber adapter; no AI in provider execution.
- Bind exact ride approval to the prepared trip and current version.
- Add inbound provider event authentication, dedupe, status reconciliation and an operator-visible uncertainty queue.
- Keep passenger transport separate from courier/freight delivery and from the retired mrAI fleet concept.

**P3 — Production approval:**
- Complete Uber's Full Access review, public privacy policy and any required commercial/legal agreement.
- Prove end-to-end production behaviour with approved accounts and South African products.
- Run security/privacy review, full regression suite and migration rehearsal on the exact commit.
- Request explicit owner approval before any production routing or deployment.

## Current capability truth

| Capability | Status |
|---|---|
| mrAI-owned passenger fleet | Retired; must stay retired |
| Courier quotes/bookings for goods | Separate provider-led interface; not passenger rides |
| Passenger ride discovery / estimate in mrAI Worker | Not implemented |
| Uber OAuth account linking in mrAI | Not implemented |
| Uber request / status / cancel in mrAI | Not implemented |
| Uber Rides API capability in the developer ecosystem | Documented API; privileged scope and production approval required |
| mrAI Uber app | User reports app created; no agreement/scopes configured |
| Uber Rides MCP | User's prior review indicates estimates only; not a booking/account-linking path yet |
| Live South African ride booking by mrAI | Not available / not proven |

## Release boundary

This document is a source and integration-readiness audit. It changes no runtime code, database schema, credentials, Uber app settings, scopes, agreements, user account, provider request, production routing or deployment. It does not book or request a ride.
