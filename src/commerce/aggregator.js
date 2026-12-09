import { CommerceAdapterInterface } from './adapters/interface.js';
import { UniversalClickCollectAdapter } from './adapters/universal.js';
import { OneCartAggregatorAdapter } from './adapters/onecart.js';
import { RestaurantMenuService } from './restaurantMenus.js';
import { PublicClickCollectNetwork } from './publicClickCollect.js';

export class MockStoreAdapter extends CommerceAdapterInterface {
  constructor(storeId, storeName) {
    super({ storeId, storeName });
    this.storeId = storeId;
    this.storeName = storeName;
  }

  async fetchCatalog() {
    // No authenticated retailer feed is connected. Never expose sample prices as live offers.
    return [];
  }

  async placeOrder() {
    throw new Error('Retailer ordering is not connected.');
  }

  async getStatus() {
    throw new Error('Retailer order tracking is not connected.');
  }
}

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'i', 'me', 'my', 'we', 'us', 'get', 'order', 'buy', 'want', 'need', 'like', 'give', 'send',
  'some', 'please', 'pls', 'from', 'at', 'for', 'to', 'and', 'can', 'could', 'would', 'you', 'of', 'on', 'in', 'with', 'meal', 'food'
]);

// Which catalog categories each built-in store may sell. A store not listed here
// has no items yet and is never padded with another store's items.
const STORE_CATEGORIES = { kfc: ['Food'], pnp: ['Groceries'] };

export function queryTokens(query) {
  return String(query || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/[\s-]+/)
    .filter((t) => t && !STOP_WORDS.has(t));
}

function matchesTokens(item, storeName, tokens) {
  const words = tokens.filter((t) => !/^\d+$/.test(t));
  if (!words.length) return false;
  const hay = `${item.name} ${item.category || ''} ${storeName || ''} ${item.storeId || ''}`
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  return words.every((t) => hay.some((w) => w.startsWith(t)));
}

export class CommerceAggregator {
  constructor(db = null, options = {}) {
    this.db = db;
    this.publicClickCollect = new PublicClickCollectNetwork({ env: options.env || {} });
    this.restaurantMenus = new RestaurantMenuService(db);
    this.adapters = new Map();
    this.onecartAdapter = new OneCartAggregatorAdapter();
    this.registerAdapter('kfc', new MockStoreAdapter('kfc', 'KFC'));
    this.registerAdapter('steers', new MockStoreAdapter('steers', 'Steers'));
    this.registerAdapter('pnp', new MockStoreAdapter('pnp', 'Pick n Pay'));
    this.registerAdapter('woolworths', new MockStoreAdapter('woolworths', 'Woolworths'));
    this.registerAdapter('checkers', new MockStoreAdapter('checkers', 'Checkers'));
  }

  registerAdapter(storeId, adapter) {
    this.adapters.set(storeId, adapter);
  }

  /**
   * Deterministic catalog search. The query is split into words (filler words dropped);
   * an item matches only if every remaining word starts a word in its name, category or
   * store. Nothing is ever invented: no match means an empty result.
   */
  async searchCatalog(query) {
    const raw = String(query || '').toLowerCase().trim();
    const tokens = queryTokens(raw);
    if (raw && tokens.length === 0) return [];

    const results = [];
    const add = (item) => {
      if (!results.some((r) => r.id === item.id || (r.name === item.name && r.storeId === item.storeId))) results.push(item);
    };

    // 1. Direct store adapters (only the categories each store is declared to sell)
    for (const [storeId, adapter] of this.adapters.entries()) {
      const allowed = STORE_CATEGORIES[storeId];
      if (!allowed) continue;
      for (const item of await adapter.fetchCatalog()) {
        if (!allowed.includes(item.category)) continue;
        if (!raw || matchesTokens(item, adapter.storeName, tokens)) add(item);
      }
    }

    // 2. OneCart aggregator feed
    for (const item of await this.onecartAdapter.fetchCatalog('')) {
      if (!raw || matchesTokens(item, item.storeName, tokens)) add(item);
    }

    // 3. Owner-confirmed independent restaurant menus (long-tail restaurant coverage).
    // Only published menus are returned; no prices are inferred.
    for (const item of await this.restaurantMenus.search(raw)) add(item);

    // 4. Universal Click & Collect long-tail stores (known stores only, no invented items)
    const searchParam = tokens.join(' ') || 'groceries';
    const universalAdapter = new UniversalClickCollectAdapter(searchParam, 'Click & Collect Store');
    for (const item of await universalAdapter.fetchCatalog(searchParam)) {
      if (String(item.id).endsWith('_custom')) continue;
      add(item);
    }

    return results;
  }
}
