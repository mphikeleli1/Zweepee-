import { CommerceAdapterInterface } from './adapters/interface.js';

export const CLICK_COLLECT_BRANDS = Object.freeze({
  kfc: { name: 'KFC', hosts: ['kfc.co.za'], category: 'Food' },
  burger_king: { name: 'Burger King', hosts: ['burgerking.co.za'], category: 'Food' },
  hungry_lion: { name: 'Hungry Lion', hosts: ['hungrylion.co.za'], category: 'Food' },
  steers: { name: 'Steers', hosts: ['steers.co.za'], category: 'Food' },
  nandos: { name: "Nando's", hosts: ['nandos.co.za'], category: 'Food' },
  mcdonalds: { name: "McDonald's", hosts: ['mcdonalds.co.za'], category: 'Food' }
});

const safeHttpsUrl = (value, allowedHosts) => {
  try {
    const url = new URL(String(value || ''));
    return url.protocol === 'https:' &&
      allowedHosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host))
      ? url.toString() : null;
  } catch { return null; }
};

const validMoney = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;

export class PublicClickCollectAdapter extends CommerceAdapterInterface {
  constructor(brandId, { env = {}, fetchImpl = globalThis.fetch } = {}) {
    const brand = CLICK_COLLECT_BRANDS[brandId];
    if (!brand) throw new TypeError('Unsupported restaurant brand.');
    super({ storeId: brandId, storeName: brand.name, category: brand.category });
    this.brandId = brandId;
    this.brand = brand;
    this.env = env;
    this.fetchImpl = fetchImpl;
  }

  isConfigured() {
    return Boolean(this.env.CLICK_COLLECT_AUTOMATION_URL &&
      this.env.CLICK_COLLECT_AUTOMATION_TOKEN);
  }

  async call(operation, payload = {}) {
    if (!this.isConfigured()) {
      return { ok: false, code: 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED' };
    }
    let endpoint;
    try { endpoint = new URL(this.env.CLICK_COLLECT_AUTOMATION_URL); }
    catch { return { ok: false, code: 'AUTOMATION_ENDPOINT_INVALID' }; }
    if (endpoint.protocol !== 'https:') return { ok: false, code: 'AUTOMATION_ENDPOINT_INSECURE' };

    const response = await this.fetchImpl(endpoint.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.env.CLICK_COLLECT_AUTOMATION_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        contract: 'mrai.public-click-collect.v1',
        operation,
        brandId: this.brandId,
        brandName: this.brand.name,
        allowedHosts: this.brand.hosts,
        ...payload
      })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result?.ok !== true) {
      return { ok: false, code: result?.code || 'PUBLIC_CHECKOUT_AUTOMATION_FAILED' };
    }
    return result;
  }

  async discover({ area, branchQuery } = {}) {
    if (!String(area || '').trim()) return { available: false, code: 'AREA_REQUIRED' };
    const result = await this.call('discover', { area: String(area).trim(), branchQuery: String(branchQuery || '').trim() });
    if (!result.ok) return { available: false, code: result.code };
    const channelUrl = safeHttpsUrl(result.channelUrl, this.brand.hosts);
    if (!channelUrl) return { available: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    return {
      available: true,
      brandId: this.brandId,
      brandName: this.brand.name,
      branch: String(result.branch || '').trim() || null,
      channelUrl,
      channelType: ['WEB', 'APP_WEBVIEW'].includes(result.channelType) ? result.channelType : 'WEB'
    };
  }

  async fetchCatalog({ area, branchQuery, channelUrl } = {}) {
    const verifiedUrl = safeHttpsUrl(channelUrl, this.brand.hosts);
    if (!verifiedUrl) return [];
    const result = await this.call('catalog', { area, branchQuery, channelUrl: verifiedUrl });
    if (!result.ok || !Array.isArray(result.items)) return [];
    return result.items.filter(item =>
      item && String(item.name || '').trim() && validMoney(item.priceCents) &&
      Number(item.priceCents) <= 10000000 &&
      (!item.available || item.available === true)
    ).map(item => ({
      id: String(item.id || ''),
      name: String(item.name).trim(),
      priceCents: Number(item.priceCents),
      category: 'Food',
      storeId: this.brandId,
      storeName: this.brand.name,
      available: item.available !== false,
      source: 'LIVE_PUBLIC_CHANNEL',
      checkedAt: Number(result.checkedAt) || Date.now()
    })).filter(item => item.id);
  }

  async placeOrder(orderData = {}) {
    const channelUrl = safeHttpsUrl(orderData.channelUrl, this.brand.hosts);
    if (!channelUrl) return { success: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    if (!String(orderData.customerApprovalId || '').trim() ||
        !Array.isArray(orderData.items) || !orderData.items.length ||
        orderData.items.some(item => !String(item.id || '').trim() ||
          !Number.isSafeInteger(Number(item.quantity)) || Number(item.quantity) < 1)) {
      return { success: false, code: 'CUSTOMER_APPROVAL_AND_VALID_ITEMS_REQUIRED' };
    }
    const result = await this.call('place_order', {
      channelUrl,
      branchId: String(orderData.branchId || ''),
      items: orderData.items,
      customerApprovalId: String(orderData.customerApprovalId),
      customer: orderData.customer || {},
      fulfilment: 'CLICK_AND_COLLECT',
      idempotencyKey: String(orderData.idempotencyKey || '')
    });
    if (!result.ok) return { success: false, code: result.code };
    if (!String(result.orderReference || '').trim() ||
        !['SUBMITTED', 'ACCEPTED', 'READY_FOR_COLLECTION'].includes(result.status)) {
      return { success: false, code: 'ORDER_CONFIRMATION_NOT_VERIFIED' };
    }
    return {
      success: true,
      brandId: this.brandId,
      orderReference: String(result.orderReference),
      status: result.status,
      collectionCode: result.collectionCode ? String(result.collectionCode) : null,
      receiptUrl: safeHttpsUrl(result.receiptUrl, this.brand.hosts),
      confirmedAt: Number(result.confirmedAt) || Date.now(),
      evidenceId: String(result.evidenceId || '')
    };
  }

  async getStatus({ channelUrl, orderReference } = {}) {
    const verifiedUrl = safeHttpsUrl(channelUrl, this.brand.hosts);
    if (!verifiedUrl || !String(orderReference || '').trim()) {
      return { verified: false, code: 'STATUS_LOOKUP_INPUT_INVALID' };
    }
    const result = await this.call('status', { channelUrl: verifiedUrl, orderReference });
    if (!result.ok || !String(result.status || '').trim() || !String(result.evidenceId || '').trim()) {
      return { verified: false, code: result.code || 'ORDER_STATUS_UNVERIFIED' };
    }
    return {
      verified: true,
      status: String(result.status),
      collectionCode: result.collectionCode ? String(result.collectionCode) : null,
      evidenceId: String(result.evidenceId)
    };
  }
}

export class PublicClickCollectNetwork {
  constructor(options = {}) {
    this.adapters = new Map(Object.keys(CLICK_COLLECT_BRANDS)
      .map(id => [id, new PublicClickCollectAdapter(id, options)]));
  }

  get(brandId) { return this.adapters.get(String(brandId)); }

  async discoverAll({ area, branchQuery } = {}) {
    return Promise.all([...this.adapters.values()].map(async adapter => ({
      brandId: adapter.brandId,
      brandName: adapter.brand.name,
      ...(await adapter.discover({ area, branchQuery }))
    })));
  }
}
