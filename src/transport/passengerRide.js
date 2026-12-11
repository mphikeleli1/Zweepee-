const UBER_DEEPLINK_BASE = 'https://m.uber.com/looking';

function validCoordinates(value) {
  const lat = Number(value?.latitude ?? value?.lat);
  const lng = Number(value?.longitude ?? value?.lng);
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180
    ? { latitude: lat, longitude: lng } : null;
}

function locationPayload(location, fallbackLabel = '') {
  const coordinates = validCoordinates(location);
  if (!coordinates) return null;
  const label = String(location?.label || location?.address || fallbackLabel).trim();
  return { ...coordinates, ...(label ? { addressLine1: label.slice(0, 100), addressLine2: label.slice(0, 200) } : {}) };
}

/**
 * Resolve a passenger-entered destination using Google's Geocoding API.
 * The API key must be configured as a Worker secret/variable; no coordinates are guessed.
 */
export async function geocodePassengerDestination(destination, apiKey, fetchImpl = fetch) {
  const query = String(destination || '').trim();
  if (query.length < 2 || query.length > 180) return { ok: false, code: 'INVALID_DESTINATION' };
  if (!apiKey) return { ok: false, code: 'GEOCODING_NOT_CONFIGURED' };
  const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
  url.searchParams.set('address', query);
  url.searchParams.set('components', 'country:ZA');
  url.searchParams.set('key', apiKey);
  let response;
  try { response = await fetchImpl(url.toString()); } catch (_) { return { ok: false, code: 'GEOCODING_UNAVAILABLE' }; }
  if (!response?.ok) return { ok: false, code: 'GEOCODING_UNAVAILABLE' };
  let payload;
  try { payload = await response.json(); } catch (_) { return { ok: false, code: 'GEOCODING_UNAVAILABLE' }; }
  if (payload?.status !== 'OK' || !Array.isArray(payload.results) || !payload.results.length) {
    return { ok: false, code: payload?.status === 'ZERO_RESULTS' ? 'DESTINATION_NOT_FOUND' : 'GEOCODING_UNAVAILABLE' };
  }
  const result = payload.results[0];
  const point = validCoordinates(result?.geometry?.location);
  if (!point || !result?.formatted_address) return { ok: false, code: 'DESTINATION_NOT_FOUND' };
  return { ok: true, location: { ...point, label: query, address: result.formatted_address } };
}

/** Build Uber's documented universal ride-request URL. This opens Uber; it does not book. */
export function buildUberPassengerRideLink({ clientId, destination, pickup = 'my_location' } = {}) {
  if (!String(clientId || '').trim()) return { ok: false, code: 'UBER_NOT_CONFIGURED' };
  const drop = locationPayload(destination);
  if (!drop) return { ok: false, code: 'INVALID_DESTINATION_COORDINATES' };
  const url = new URL(UBER_DEEPLINK_BASE);
  url.searchParams.set('client_id', String(clientId).trim());
  if (pickup === 'my_location' || pickup == null) {
    url.searchParams.set('pickup', 'my_location');
  } else {
    const pick = locationPayload(pickup, 'Pickup');
    if (!pick) return { ok: false, code: 'INVALID_PICKUP_COORDINATES' };
    url.searchParams.set('pickup', JSON.stringify(pick));
  }
  url.searchParams.set('drop[0]', JSON.stringify(drop));
  return { ok: true, url: url.toString() };
}

export function parsePassengerRideRequest(text) {
  const value = String(text || '').trim();
  if (!value) return null;
  const match = value.match(/^(?:please\s+)?(?:book|get|order)\s+(?:(?:me|my)\\s+)?(?:a\s+)?(uber|bolt|indrive|in\s*drive)(?:\s+ride)?\s+(?:to|for)\s+(.+?)[.!?]*$/i);
  if (!match) return null;
  const provider = /^in/i.test(match[1]) ? 'indrive' : match[1].toLowerCase();
  return { provider, destination: match[2].trim() };
}
