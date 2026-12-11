import { buildUberPassengerRideLink, geocodePassengerDestination, parsePassengerRideRequest } from './passengerRide.js';

const CANCEL_RE = /^(?:no|cancel|stop)[.! ]*$/i;
const CONFIRM_RE = /^(?:yes|confirm|go ahead|proceed)[.! ]*$/i;

/**
 * Deterministic WhatsApp conversation step for passenger ride hand-off.
 * Caller owns session persistence and sends the returned text to WhatsApp.
 * This only prepares an Uber app hand-off; it never books a ride.
 */
export async function handlePassengerRideMessage({ text, session, env = {}, fetchImpl = fetch } = {}) {
  const incoming = String(text || '').trim();
  if (!session || typeof session !== 'object') return null;

  if (session.pendingPassengerRide) {
    if (CANCEL_RE.test(incoming)) {
      delete session.pendingPassengerRide;
      return { handled: true, text: 'Ride request cancelled. No ride was booked or requested.', action: 'CANCELLED' };
    }
    if (!CONFIRM_RE.test(incoming)) {
      return {
        handled: true,
        text: 'I have not opened the ride app. Reply YES to continue, or NO to cancel.',
        action: 'AWAITING_CONFIRMATION'
      };
    }

    const pending = session.pendingPassengerRide;
    delete session.pendingPassengerRide;
    if (pending.provider !== 'uber') {
      return {
        handled: true,
        text: 'This provider hand-off is not configured. No ride was booked or requested.',
        action: 'PROVIDER_UNAVAILABLE'
      };
    }
    const link = buildUberPassengerRideLink({
      clientId: env.UBER_CLIENT_ID,
      destination: pending.destination,
      pickup: 'my_location'
    });
    if (!link.ok) {
      return {
        handled: true,
        text: 'Uber hand-off is not configured yet. No ride was booked or requested. Please try again later.',
        action: 'CONFIGURATION_REQUIRED'
      };
    }
    return {
      handled: true,
      action: 'HANDOFF_READY',
      url: link.url,
      text: `Your Uber journey is ready to continue. Open this link to review the pickup, destination and fare in Uber:\n${link.url}\n\nUber must confirm the booking in its app. This link is not a booking confirmation.`
    };
  }

  const request = parsePassengerRideRequest(incoming);
  if (!request) return null;

  if (request.provider !== 'uber') {
    return {
      handled: true,
      action: 'PROVIDER_UNAVAILABLE',
      text: `${request.provider === 'bolt' ? 'Bolt' : 'inDrive'} hand-off is not configured or verified for mrAI yet. I will not invent a link. No ride was booked or requested.`
    };
  }

  const geocoded = await geocodePassengerDestination(request.destination, env.GOOGLE_MAPS_API_KEY, fetchImpl);
  if (!geocoded.ok) {
    const message = geocoded.code === 'GEOCODING_NOT_CONFIGURED'
      ? 'Destination lookup is not configured yet. No ride was booked. We can finish setup when the Google Maps key is available.'
      : geocoded.code === 'DESTINATION_NOT_FOUND'
        ? 'I could not verify that destination. Please send its full place name or street address. No ride was booked.'
        : 'I could not verify the destination just now. Please try again later. No ride was booked.';
    return { handled: true, action: 'DESTINATION_LOOKUP_FAILED', text: message };
  }

  session.pendingPassengerRide = {
    provider: request.provider,
    destination: geocoded.location,
    requestedDestination: request.destination,
    preparedAt: new Date().toISOString()
  };
  return {
    handled: true,
    action: 'AWAITING_CONFIRMATION',
    text: `🚕 *Please confirm your Uber journey*\n\nPickup: Your current location (Uber will determine it)\nDestination: ${geocoded.location.address}\nApp: Uber\n\nReply *YES* to open Uber and review the ride, or *NO* to cancel.\n\nNo ride has been booked. Uber will show the fare and ask you to confirm there.`
  };
}
