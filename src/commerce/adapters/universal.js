import { CommerceAdapterInterface } from './interface.js';

export class UniversalClickCollectAdapter extends CommerceAdapterInterface {
  constructor(storeName = 'Universal Store', category = 'Retail') {
    super({ storeName, category });
    this.storeId = storeName.toLowerCase().replace(/[^a-z0-9]/g, '_');
    this.storeName = storeName;
    this.category = category;
  }

  /**
   * Universal dynamic catalog generator for ANY store accepting Click & Collect
   * (Makro, Walmart, Dischem, Game, Specsavers, Builders, Vets, Boutiques).
   */
  async fetchCatalog() {
    // No universal retailer feed is connected. Unknown shops must never get fabricated offers.
    return [];
  }

  async placeOrder() {
    throw new Error('Retailer ordering is not connected.');
  }

  async getStatus() {
    throw new Error('Retailer order tracking is not connected.');
  }
}
