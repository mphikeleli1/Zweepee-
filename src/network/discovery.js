export class NetworkDiscovery {
  constructor(registry = []) {
    this.registry = registry;
  }

  registerAgent(agent) {
    this.registry.push(agent);
  }

  calculateDistanceKm(lat1, lon1, lat2, lon2) {
    if (!lat1 || !lon1 || !lat2 || !lon2) return 0;
    const R = 6371;
    const dLat = (lat2 - lat1) * (Math.PI / 180);
    const dLon = (lon2 - lon1) * (Math.PI / 180);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(lat1 * (Math.PI / 180)) * Math.cos(lat2 * (Math.PI / 180)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  discover({ query, category, location, maxDistanceKm = 50 }) {
    const q = String(query || '').trim().toLowerCase();
    const requestedCategory = String(category || '').trim().toLowerCase();
    const hasLocationFilter = location !== null && location !== undefined;
    const validCoordinates = (point) => point && Number.isFinite(Number(point.lat)) &&
      Number.isFinite(Number(point.lng)) &&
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
