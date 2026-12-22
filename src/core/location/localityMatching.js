/**
 * Shared locality matching for merchants, food pickup points and service providers.
 * This is textual locality matching only: it never infers a radius or nearby suburb.
 */
export function normaliseLocality(value) {
  return String(value || '').normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export function locationComponents(value) {
  return String(value || '').split(',').map(normaliseLocality).filter(Boolean);
}

export function matchesAnyLocationComponent(requestedLocation, declaredLocation) {
  const requested = new Set(locationComponents(requestedLocation));
  return locationComponents(declaredLocation).some((component) => requested.has(component));
}

export function matchesPrimaryLocality(requestedLocation, verifiedAddress) {
  const primary = locationComponents(requestedLocation)[0];
  const address = normaliseLocality(verifiedAddress);
  if (!primary || primary.length < 2 || !address) return false;
  return (' ' + address + ' ').includes(' ' + primary + ' ');
}
