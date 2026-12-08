import { CommerceAdapterInterface } from './interface.js';

export class OneCartAggregatorAdapter extends CommerceAdapterInterface {
  constructor(apiKey) {
    super({ provider: 'OneCart' });
    this.apiKey = apiKey || 'onecart_mock_key';
  }

  /**
   * OneCart API & Hybrid Scraper Fallback
   * Fetches live store prices, stock, and Click & Collect availability across SA retailers
   * (Pick n Pay, Woolworths, Checkers, Dischem, Clicks, Makro, Game).
   */
  async fetchCatalog() {
    // OneCart credentials/API are not connected. Return no invented catalogue entries.
    return [];
  }

  async scrapeLiveWebsiteCatalog() {
    // No browser scraper is deployed; do not simulate a live result.
    return [];
  }

  async placeOrder() {
    throw new Error('OneCart ordering is not connected.');
  }

  async getStatus() {
    throw new Error('OneCart order tracking is not connected.');
  }
}
