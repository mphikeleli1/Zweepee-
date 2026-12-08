const clean = (value) => String(value || '').trim();
const MAX_MENU_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const SEARCH_FILLER = new Set(['a', 'an', 'the', 'i', 'me', 'my', 'we', 'us', 'get', 'order', 'buy', 'want', 'need', 'like', 'give', 'send', 'some', 'please', 'pls', 'from', 'at', 'for', 'to', 'and', 'can', 'could', 'would', 'you', 'of', 'on', 'in', 'with', 'meal', 'food']);
const searchTokens = (value) => String(value || '').toLowerCase().split(/[^a-z0-9]+/).filter(token => token && !SEARCH_FILLER.has(token));

export function parseRestaurantMenu(text) {
  const items = [];
  for (const line of String(text || '').split(/[\n;]+/)) {
    const normalizedLine = line.trim();
    // A negative price must never be reinterpreted as a positive number.
    if (/(?:-|:|—)\s*R?\s*-\s*\d/i.test(normalizedLine)) continue;
    const match = normalizedLine.match(/^(.+?)\s*(?:-|:|—)\s*R?\s*([0-9]+(?:[.,][0-9]{1,2})?)$/i)
      || line.trim().match(/^(.+?)\s+R\s*([0-9]+(?:[.,][0-9]{1,2})?)$/i);
    if (!match) continue;
    const name = clean(match[1]).replace(/^[•*-]\s*/, '');
    const price = Number(match[2].replace(',', '.'));
    if (!name || !Number.isFinite(price) || price <= 0 || price > 100000) continue;
    items.push({ id: `menu_${items.length + 1}`, name, priceCents: Math.round(price * 100), category: 'Food' });
  }
  return items.filter((item, index, all) => all.findIndex(other => other.name.toLowerCase() === item.name.toLowerCase()) === index);
}

export class RestaurantMenuService {
  constructor(db) { this.db = db; }

  async getOwnerMenu(ownerPhone) {
    if (!this.db) return null;
    const row = await this.db.prepare(`SELECT restaurant_name, items_json, status, pickup_address FROM restaurant_menus WHERE owner_phone=? LIMIT 1`)
      .bind(String(ownerPhone)).first();
    if (!row) return null;
    let items = [];
    try { items = JSON.parse(row.items_json || '[]'); } catch {}
    return { restaurantName: row.restaurant_name, items, status: row.status, pickupAddress: row.pickup_address || null };
  }

  async updatePickupAddress(ownerPhone, pickupAddress) {
    const address = clean(pickupAddress);
    if (!this.db || address.length < 8 || address.length > 240) return false;
    const result = await this.db.prepare('UPDATE restaurant_menus SET pickup_address=?, updated_at=? WHERE owner_phone=?')
      .bind(address, Date.now(), String(ownerPhone)).run();
    return Number(result?.meta?.changes || 0) > 0;
  }

  async setRestaurantStatus(ownerPhone, status) {
    if (!this.db || !['ACTIVE', 'PAUSED'].includes(status)) return false;
    const result = await this.db.prepare('UPDATE restaurant_menus SET status=?, updated_at=? WHERE owner_phone=?')
      .bind(status, Date.now(), String(ownerPhone)).run();
    return Number(result?.meta?.changes || 0) > 0;
  }

  async updateItemAvailability(ownerPhone, itemQuery, available) {
    if (!this.db) return { updated: false, itemName: null };
    const row = await this.db.prepare('SELECT items_json FROM restaurant_menus WHERE owner_phone=? LIMIT 1')
      .bind(String(ownerPhone)).first();
    if (!row) return { updated: false, itemName: null };
    let items = [];
    try { items = JSON.parse(row.items_json || '[]'); } catch { return { updated: false, itemName: null }; }
    const query = String(itemQuery || '').toLowerCase().trim();
    if (!query) return { updated: false, ambiguous: false, itemName: null };
    const exact = items.filter(entry => String(entry.name || '').toLowerCase() === query);
    const matches = exact.length ? exact : items.filter(entry => String(entry.name || '').toLowerCase().includes(query) && query.length >= 3);
    if (matches.length !== 1) return { updated: false, ambiguous: matches.length > 1, itemName: null };
    const item = matches[0];
    item.available = available;
    await this.db.prepare('UPDATE restaurant_menus SET items_json=?, updated_at=? WHERE owner_phone=?')
      .bind(JSON.stringify(items), Date.now(), String(ownerPhone)).run();
    return { updated: true, ambiguous: false, itemName: item.name };
  }

  async updateItemPrice(ownerPhone, itemQuery, priceCents) {
    if (!this.db) return { updated: false, ambiguous: false, itemName: null };
    if (!Number.isSafeInteger(priceCents) || priceCents <= 0 || priceCents > 10000000) {
      throw new TypeError('A valid positive price in cents is required.');
    }
    const row = await this.db.prepare('SELECT items_json FROM restaurant_menus WHERE owner_phone=? LIMIT 1')
      .bind(String(ownerPhone)).first();
    if (!row) return { updated: false, ambiguous: false, itemName: null };
    let items = [];
    try { items = JSON.parse(row.items_json || '[]'); } catch { return { updated: false, ambiguous: false, itemName: null }; }
    const query = String(itemQuery || '').toLowerCase().trim();
    if (!query) return { updated: false, ambiguous: false, itemName: null };
    const exact = items.filter(entry => String(entry.name || '').toLowerCase() === query);
    const matches = exact.length ? exact : items.filter(entry => String(entry.name || '').toLowerCase().includes(query) && query.length >= 3);
    if (matches.length !== 1) return { updated: false, ambiguous: matches.length > 1, itemName: null };
    const item = matches[0];
    item.priceCents = priceCents;
    const now = Date.now();
    await this.db.prepare('UPDATE restaurant_menus SET items_json=?, confirmed_at=?, updated_at=? WHERE owner_phone=?')
      .bind(JSON.stringify(items), now, now, String(ownerPhone)).run();
    return { updated: true, ambiguous: false, itemName: item.name, priceCents, confirmedAt: now };
  }

  async saveConfirmedMenu({ ownerPhone, restaurantName, items, pickupAddress = null }) {
    if (!this.db) throw new Error('Restaurant menu storage is not configured.');
    if (!String(ownerPhone || '').trim() || !String(restaurantName || '').trim() ||
        !Array.isArray(items) || items.length === 0 ||
        items.some(item => !String(item?.name || '').trim() || !Number.isInteger(item?.priceCents) || item.priceCents <= 0)) {
      throw new Error('A restaurant name and at least one valid, priced menu item are required.');
    }
    const now = Date.now();
    const id = `rest_${String(ownerPhone).replace(/\D/g, '')}`;
    await this.db.prepare(`INSERT INTO restaurant_menus (restaurant_id, owner_phone, restaurant_name, items_json, status, confirmed_at, updated_at, pickup_address)
      VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
      ON CONFLICT(owner_phone) DO UPDATE SET restaurant_name=excluded.restaurant_name, items_json=excluded.items_json,
      pickup_address=COALESCE(excluded.pickup_address, restaurant_menus.pickup_address),
      status='ACTIVE', confirmed_at=excluded.confirmed_at, updated_at=excluded.updated_at`)
      .bind(id, String(ownerPhone), restaurantName, JSON.stringify(items), now, now, pickupAddress).run();
    return { restaurantId: id, confirmedAt: now };
  }

  async search(query) {
    if (!this.db) return [];
    const rows = await this.db.prepare(`SELECT restaurant_id, restaurant_name, items_json, confirmed_at, pickup_address FROM restaurant_menus WHERE status='ACTIVE'`).all();
    const q = String(query || '').toLowerCase().trim();
    const tokens = searchTokens(q);
    const results = [];
    for (const row of rows.results || []) {
      const confirmedAt = Number(row.confirmed_at);
      // Prices older than 30 days are no longer treated as reliable customer offers.
      if (!Number.isFinite(confirmedAt) || confirmedAt <= 0 || Date.now() - confirmedAt > MAX_MENU_AGE_MS) continue;
      let items = [];
      try { items = JSON.parse(row.items_json || '[]'); } catch { continue; }
      for (const item of items) {
        // A sold-out item must never appear in customer search results.
        if (item.available === false) continue;
        const hay = String(item.name || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
        if (tokens.length && tokens.every(token => hay.some(word => word.startsWith(token)))) {
          results.push({ ...item, id: `${row.restaurant_id}_${item.id}`, storeName: row.restaurant_name, storeId: row.restaurant_id, pickupAddress: row.pickup_address || null, priceVerifiedAt: row.confirmed_at, priceStatus: 'OWNER_CONFIRMED' });
        }
      }
    }
    return results;
  }
}

export function renderMenuReview(restaurantName, items) {
  return `🍽️ *${restaurantName} — menu review*\n\n${items.map(item => `• ${item.name} — *R${(item.priceCents / 100).toFixed(2)}*`).join('\n')}\n\nPlease check every item and price. Reply *YES* to publish this menu, or send the corrected menu again. Nothing is visible to customers until you confirm.`;
}
