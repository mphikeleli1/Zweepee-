import { CLICK_COLLECT_BRANDS } from './publicClickCollect.js';

const normalise = value => String(value || '').trim().replace(/[.!?]+$/, '').trim().toLowerCase();

/**
 * Parse a deterministic public restaurant request or its pending area reply.
 * Examples: "get me KFC", "order from Steers in Sandton", then "Rosebank".
 */
export function parsePublicRestaurantRequest(text, { pendingBrandId = null, savedArea = '', store = '' } = {}) {
  const input = normalise(text);
  if (pendingBrandId && CLICK_COLLECT_BRANDS[pendingBrandId]) {
    const area = input.replace(/^(?:in|near)\s+/, '').trim();
    return area
      ? { brandId: pendingBrandId, area, needsArea: false, resumed: true }
      : { brandId: pendingBrandId, area: '', needsArea: true, resumed: true };
  }

  // Prefer the store entity already grounded by Core 2.0. This is catalogue
  // resolution only; it cannot create an order or bypass branch/menu verification.
  const validatedStore = normalise(store);
  if (validatedStore) {
    const match = Object.entries(CLICK_COLLECT_BRANDS).find(([, brand]) =>
      (brand.aliases || [brand.name]).some(alias => normalise(alias) === validatedStore)
    );
    if (match) {
      const [brandId] = match;
      const area = String(savedArea || '').trim();
      return { brandId, area, needsArea: !area, resumed: false };
    }
  }

  // A standalone chain name is a complete WhatsApp ordering intent.
  const request = input.match(/^(?:(?:get me|can i get|could i get|find|order(?: from)?|click and collect at|click & collect at)\s+)?(.+)$/i);
  if (!request) return null;

  const remainder = request[1].trim().replace(/\s+please$/i, '');
  const aliases = Object.entries(CLICK_COLLECT_BRANDS)
    .flatMap(([brandId, brand]) => (brand.aliases || [brand.name]).map(alias => ({ brandId, alias: normalise(alias) })))
    .sort((a, b) => b.alias.length - a.alias.length);

  for (const { brandId, alias } of aliases) {
    if (remainder !== alias && !remainder.startsWith(alias + ' in ') && !remainder.startsWith(alias + ' near ')) continue;
    const suffix = remainder.slice(alias.length).trim();
    const areaMatch = suffix.match(/^(?:in|near)\s+(.+)$/i);
    const area = String(areaMatch?.[1] || savedArea || '').trim();
    return { brandId, area, needsArea: !area, resumed: false };
  }
  return null;
}

