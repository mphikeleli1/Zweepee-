export class NetworkDiscovery {
  constructor(registry = []) {
    this.registry = registry;
  }

  registerAgent(agent) {
    this.registry.push(agent);
  }

  calculateDistanceKm(lat1, lon1, lat2, lon2) {
    const coordinates = [lat1, lon1, lat2, lon2].map(Number);
    if (coordinates.some(value => !Number.isFinite(value))) return Number.NaN;
    const [fromLat, fromLng, toLat, toLng] = coordinates;
    if (fromLat < -90 || fromLat > 90 || toLat < -90 || toLat > 90 ||
        fromLng < -180 || fromLng > 180 || toLng < -180 || toLng > 180) return Number.NaN;
    const R = 6371;
    const dLat = (toLat - fromLat) * (Math.PI / 180);
    const dLon = (toLng - fromLng) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(fromLat * (Math.PI / 180)) * Math.cos(toLat * (Math.PI / 180)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  discover({ query, category, location, maxDistanceKm = 50 }) {
    const q = String(query || '').trim().toLowerCase();
    const requestedCategory = String(category || '').trim().toLowerCase();
    const hasLocationFilter = location !== null && location !== undefined;
    const validCoordinates = (point) => point &&
      point.lat !== null && point.lat !== undefined && point.lat !== '' &&
      point.lng !== null && point.lng !== undefined && point.lng !== '' &&
      Number.isFinite(Number(point.lat)) && Number.isFinite(Number(point.lng)) &&
      Number(point.lat) >= -90 && Number(point.lat) <= 90 &&
      Number(point.lng) >= -180 && Number(point.lng) <= 180;

    if (hasLocationFilter && !validCoordinates(location)) return [];
    if (!Number.isFinite(maxDistanceKm) || maxDistanceKm < 0) return [];

    return this.registry.filter(agent => {
      if (!agent || (agent.status && agent.status !== 'ACTIVE')) return false;

      if (requestedCategory &&
          String(agent.category || '').trim().toLowerCase() !== requestedCategory) {
        return false;
      }

      if (hasLocationFilter) {
        // A provider with no usable coordinates cannot be presented as nearby.
        if (!validCoordinates(agent.location)) return false;
        const dist = this.calculateDistanceKm(
          Number(location.lat), Number(location.lng),
          Number(agent.location.lat), Number(agent.location.lng)
        );
        if (!Number.isFinite(dist) || dist > maxDistanceKm) return false;
      }

      if (q) {
        const nameMatch = String(agent.name || '').toLowerCase().includes(q);
        const itemMatch = Array.isArray(agent.catalog) && agent.catalog.some(item =>
          String(item?.name || '').toLowerCase().includes(q) ||
          String(item?.category || '').toLowerCase().includes(q)
        );
        if (!nameMatch && !itemMatch) return false;
      }

      return true;
    });
  }
}
