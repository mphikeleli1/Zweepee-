/**
 * Builds an official Uber universal deep link. It prepares the ride request only;
 * Uber remains responsible for showing the fare and collecting the rider's final confirmation.
 */
export function buildUberRideDeepLink({ latitude, longitude, address, name } = {}) {
  const hasCoordinate = value => value !== null && value !== undefined && String(value).trim() !== '' && Number.isFinite(Number(value));
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!hasCoordinate(latitude) || lat < -90 || lat > 90 ||
      !hasCoordinate(longitude) || lng < -180 || lng > 180) {
    return { ok: false, code: 'INVALID_DESTINATION_COORDINATES' };
  }

  const label = String(address || name || 'Shared destination').trim().slice(0, 180);
  if (!label) return { ok: false, code: 'DESTINATION_LABEL_REQUIRED' };

  const dropoff = {
    latitude: lat,
    longitude: lng,
    addressLine1: label.slice(0, 80),
    addressLine2: label
  };
  const url = new URL('https://m.uber.com/looking');
  url.searchParams.set('pickup', 'my_location');
  url.searchParams.set('drop[0]', JSON.stringify(dropoff));

  return { ok: true, url: url.toString(), destinationLabel: label };
}
