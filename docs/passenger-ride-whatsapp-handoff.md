# Passenger ride-hailing hand-off (WhatsApp-first)

## Product intent

mrAI is a simpler conversational control surface for a passenger's existing ride-hailing apps. It is not a ride marketplace, fleet, price-comparison service, payment intermediary or replacement ride-hailing app.

A passenger may choose whichever supported apps they already use. They can type or send a voice note such as:
- Book my Uber to Sandton City.
- Get me a Bolt to the doctor.
- Take me home.

The existing WhatsApp voice-note transcription path remains the input path. Do not build a second voice feature.

## Required user experience

1. Passenger explicitly chooses a preferred ride app (one or more) and may set a default. This is a preference, not an OAuth account connection.
2. Passenger may save pickup places and destination shortcuts. A current pickup location must be explicitly available from a WhatsApp location pin or the destination app's own current-location feature.
3. mrAI extracts only grounded facts: selected provider, destination, pickup (if supplied), and any requested time. Ask one concise question for missing essential information.
4. Before handing off, show the provider and journey details and ask for confirmation.
5. Open the selected provider's official app flow with the journey prefilled where the provider supports it.
6. The provider app remains responsible for account authentication, fare display, driver matching, payment and final booking confirmation.
7. mrAI must never say a ride is booked merely because it generated or sent a link. If the provider does not send a verified callback, ask the passenger to return to WhatsApp and confirm what happened.
8. No fare comparison, alternative-provider recommendations or upselling unless the passenger explicitly asks.

## Provider capability truth

### Uber

Uber officially documents universal ride-request links for messaging apps. Its https://m.uber.com/looking flow can open the installed Uber app and accept prefilled pickup/drop-off location objects. The official documentation describes pickup and drop[0] objects with latitude/longitude and display labels. A client ID is part of the documented integration parameters.

Implementation prerequisites:
- Register mrAI as an Uber developer application and obtain an approved client ID.
- Provide a compliant, reliable geocoding source to resolve a passenger's typed destination to coordinates. Never send made-up coordinates. A destination's display name alone is not a verified coordinate.
- Confirm Android/WhatsApp universal-link behavior on a physical device.
- Use the app's current-location option for pickup when no saved or shared pickup coordinates exist.
- Do not request or store Uber passwords. A deep link is not OAuth account linking.

A universal link only hands the user to Uber. It does not itself prove that Uber accepted or completed a booking. Full in-WhatsApp booking and status require Uber's separately approved Rider API permissions and verified callbacks.

### Bolt

Bolt's rider support documentation currently says it does not offer public or private APIs. Do not invent an API, OAuth flow, URL scheme or deep-link parameters. Contact Bolt for an authorised partner route. Until verified, only offer a clearly labelled manual app hand-off if a supported, provider-approved link is confirmed.

### inDrive

No public passenger OAuth/API or officially documented ride-request deep-link contract has been verified for this integration. Do not guess URL schemes or fabricate a booking URL. Seek written technical/partner confirmation first.

## Security and consent

- The passenger chooses which provider(s) to use; do not force all three.
- A saved provider preference does not grant permission to book.
- Require fresh, explicit confirmation for each ride hand-off.
- Never collect provider passwords, OTPs, payment credentials or card details in WhatsApp.
- Do not store provider session cookies or reverse-engineer private app endpoints.
- Only store pickup/destination shortcuts when the passenger explicitly asks.
- Provide a clear way to change the default provider and delete saved places.

## Release gates

Do not advertise this as live until:
- provider-specific route is documented and authorised;
- destination geocoding is configured and tested;
- missing-location and invalid-location cases fail safely;
- WhatsApp message/voice-note → journey preview → explicit approval → app hand-off is tested on a physical Android device;
- tests prove that a generated link is never represented as a confirmed booking.

## Official references checked (11 December 2026)

- Uber rider deep links: https://developer.uber.com/docs/riders/ride-requests/tutorials/deep-links/introduction
- Uber Ride Requests API and approval: https://developer.uber.com/docs/riders/ride-requests/introduction
- Uber Rider API approval: https://developer.uber.com/docs/riders/introduction
- Bolt rider API statement: https://bolt.eu/en-za/support/articles/360017256060/
