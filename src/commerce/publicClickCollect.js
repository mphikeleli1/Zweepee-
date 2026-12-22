import { CommerceAdapterInterface } from './adapters/interface.js';
import { CloudflareBrowserRunBridge, isPublicHttps, isRegistrablePublicHostname } from './cloudflareBrowserRun.js';

// High-priority South African chains. These are discovery targets, NOT claims of live
// ordering support. The browser must verify the actual brand, branch, customer channel,
// live catalogue and fulfilment before any offer or order is shown.
export const NATIONAL_CHAIN_TARGETS = Object.freeze([
  'KFC', "McDonald's", 'Steers', "Nando's", 'Debonairs Pizza', 'Burger King',
  'Hungry Lion', 'Chicken Licken', 'Fishaways', 'Ocean Basket', 'Spur',
  "Roman's Pizza", 'Pizza Hut', 'Panarottis', 'RocoMamas', 'Wimpy', 'Galito\'s',
  'Pedros', 'Mochachos', 'Barcelos', 'Simply Asia', 'Kauai',
  'Shoprite', 'Checkers', 'Checkers Hyper', 'Pick n Pay', 'Woolworths',
  'SPAR', 'Boxer Superstores', "Food Lover's Market", 'Makro',
  'Dis-Chem', 'Clicks', 'Medirite', 'Game', 'Builders Warehouse',
  'Cashbuild', 'PEP', 'Ackermans', 'Mr Price', 'Jet', 'Truworths',
  'Edgars', 'The Foschini Group', 'Incredible Connection', 'HiFi Corp',
  'Takealot', 'Decathlon', '@Home', 'Baby City', 'Toys R Us'
]);

export const CLICK_COLLECT_BRANDS = Object.freeze({
  kfc: { name: 'KFC', aliases: ['KFC', 'khc'], hosts: ['kfc.co.za'], orderUrl: 'https://order.kfc.co.za', category: 'Chicken' },
  burger_king: { name: 'Burger King', aliases: ['Burger King'], hosts: ['burgerking.co.za'], category: 'Burgers' },
  hungry_lion: { name: 'Hungry Lion', aliases: ['Hungry Lion'], hosts: ['hungrylion.co.za'], category: 'Chicken' },
  steers: { name: 'Steers', aliases: ['Steers'], hosts: ['steers.co.za'], category: 'Burgers' },
  nandos: { name: "Nando's", aliases: ["Nando's", 'Nandos'], hosts: ['nandos.co.za'], category: 'Chicken' },
  mcdonalds: { name: "McDonald's", aliases: ["McDonald's", 'McDonalds'], hosts: ['mcdonalds.co.za'], category: 'Burgers' },
  debonairs: { name: "Debonairs Pizza", aliases: ['Debonairs', 'Debonairs Pizza'], hosts: ['debonairspizza.co.za'], category: 'Pizza' },
  romans: { name: "Roman's Pizza", aliases: ["Roman's Pizza", 'Romans Pizza', 'Romans'], hosts: ['romanspizza.co.za'], category: 'Pizza' },
  pizzahut: { name: 'Pizza Hut', aliases: ['Pizza Hut'], hosts: ['pizzahut.co.za'], category: 'Pizza' },
  panarottis: { name: 'Panarottis', aliases: ['Panarottis'], hosts: ['panarottis.com'], category: 'Pizza' },
  colcacchio: { name: "Col'Cacchio", aliases: ["Col'Cacchio", 'Col Cacchio'], hosts: ['colcacchio.co.za'], category: 'Pizza' },
  fishaways: { name: 'Fishaways', aliases: ['Fishaways'], hosts: ['fishaways.co.za'], category: 'Seafood' },
  oceanbasket: { name: 'Ocean Basket', aliases: ['Ocean Basket'], hosts: ['oceanbasket.com'], category: 'Seafood' },
  spur: { name: 'Spur', aliases: ['Spur'], hosts: ['spursteakranches.com'], category: 'Grills' },
  rocomamas: { name: 'RocoMamas', aliases: ['RocoMamas', 'Roco Mamas'], hosts: ['rocomamas.com'], category: 'Burgers' },
  wimpy: { name: 'Wimpy', aliases: ['Wimpy'], hosts: ['wimpy.co.za'], category: 'Burgers' },
  chickenlicken: { name: 'Chicken Licken', aliases: ['Chicken Licken'], hosts: ['chickenlicken.co.za'], category: 'Chicken' },
  galitos: { name: "Galito's", aliases: ["Galito's", 'Galitos'], hosts: ['galitos.co.za'], category: 'Chicken' },
  pedros: { name: "Pedros", aliases: ['Pedros', "Pedro's"], hosts: ['pedroschicken.co.za'], category: 'Chicken' },
  mochachos: { name: 'Mochachos', aliases: ['Mochachos'], hosts: ['mochachos.com'], category: 'Chicken' },
  barcelos: { name: "Barcelos", aliases: ['Barcelos'], hosts: ['barcelos.co.za'], category: 'Chicken' },
  simplyasia: { name: 'Simply Asia', aliases: ['Simply Asia'], hosts: ['simplyasia.co.za'], category: 'Asian' },
  kauai: { name: 'Kauai', aliases: ['Kauai'], hosts: ['kauai.co.za'], category: 'Healthy' },
  muggandbean: { name: 'Mugg & Bean', aliases: ['Mugg and Bean', 'Mugg & Bean'], hosts: ['muggandbean.co.za'], category: 'Cafe' },
  vida: { name: 'vida e caffè', aliases: ['Vida', 'vida e caffe', 'vida e caffè'], hosts: ['vidaecaffe.com'], category: 'Cafe' },
  tashas: { name: "tashas", aliases: ['Tashas', "tashas"], hosts: ['tashascafe.com'], category: 'Cafe' },
  krispykreme: { name: 'Krispy Kreme', aliases: ['Krispy Kreme'], hosts: ['krispykreme.co.za'], category: 'Desserts' },
  spurwing: { name: 'Milky Lane', aliases: ['Milky Lane'], hosts: ['milkylane.co.za'], category: 'Desserts' },
  cappuccinos: { name: 'Cappuccinos', aliases: ['Cappuccinos'], hosts: ['cappuccinos.co.za'], category: 'Cafe' },
});

const safeHttpsUrl = (value, allowedHosts) => {
  try {
    const url = new URL(String(value || ''));
    return isPublicHttps(url.toString()) &&
      allowedHosts.some(host => url.hostname === host || url.hostname.endsWith('.' + host))
      ? url.toString() : null;
  } catch { return null; }
};

async function readPublicCheckoutJsonLimited(response, maxBytes = 256 * 1024) {
  const declared = Number(response?.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new Error('PUBLIC_CHECKOUT_RESPONSE_TOO_LARGE');
  let body;
  if (response?.body?.getReader) {
    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Error('PUBLIC_CHECKOUT_RESPONSE_TOO_LARGE');
        }
        chunks.push(value);
      }
    } finally {
      try { reader.releaseLock(); } catch {}
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    body = new TextDecoder().decode(bytes);
  } else {
    body = await response.text();
    if (new TextEncoder().encode(body).byteLength > maxBytes) {
      throw new Error('PUBLIC_CHECKOUT_RESPONSE_TOO_LARGE');
    }
  }
  const parsed = JSON.parse(body);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('PUBLIC_CHECKOUT_RESPONSE_INVALID');
  }
  return parsed;
}

const validMoney = value => Number.isSafeInteger(Number(value)) && Number(value) > 0;
const validIdempotencyKey = value => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,128}$/.test(value.trim());
const MAX_PUBLIC_CATALOG_AGE_MS = 5 * 60 * 1000;
const isFreshCatalog = checkedAt => Number.isSafeInteger(Number(checkedAt)) &&
  Number(checkedAt) > 0 && Number(checkedAt) <= Date.now() + 30 * 1000 &&
  Date.now() - Number(checkedAt) <= MAX_PUBLIC_CATALOG_AGE_MS;
const normalisePublicCatalog = (result, { storeId, storeName } = {}) => {
  if (!result?.ok || result.currency !== 'ZAR' || !isFreshCatalog(result.checkedAt) || !Array.isArray(result.items) ||
      result.items.length > 500) return [];
  const seen = new Set();
  const items = [];
  for (const raw of result.items) {
    const id = String(raw?.id || '').trim();
    const name = String(raw?.name || '').trim();
    const priceCents = Number(raw?.priceCents);
    if (!id || id.length > 128 || !name || name.length > 180 ||
        !Number.isSafeInteger(priceCents) || priceCents <= 0 ||
        raw.available !== true || seen.has(id)) continue;
    seen.add(id);
    items.push({
      id, name, priceCents, available: true,
      category: String(raw.category || 'General').slice(0, 80),
      storeId, storeName,
      source: 'PUBLIC_CLICK_COLLECT',
      checkedAt: Number(result.checkedAt)
    });
  }
  return items;
};
const validPublicOrderItems = items => Array.isArray(items) && items.length > 0 && items.length <= 20 &&
  items.every(item => typeof item?.id === 'string' && item.id.trim().length > 0 &&
    item.id.trim().length <= 128 && Number.isSafeInteger(Number(item.quantity)) &&
    Number(item.quantity) >= 1 && Number(item.quantity) <= 20) &&
  new Set(items.map(item => item.id.trim())).size === items.length;

export class PublicClickCollectAdapter extends CommerceAdapterInterface {
  constructor(brandId, { env = {}, fetchImpl = globalThis.fetch } = {}) {
    const brand = CLICK_COLLECT_BRANDS[brandId];
    if (!brand) throw new TypeError('Unsupported restaurant brand.');
    super({ storeId: brandId, storeName: brand.name, category: brand.category });
    this.brandId = brandId;
    this.brand = brand;
    this.env = env;
    this.fetchImpl = fetchImpl;
    // Browser Run is used for public discovery and guarded, read-only catalogue retrieval.
    this.browserRun = new CloudflareBrowserRunBridge(env);
  }

  isConfigured() {
    return this.browserRun.isConfigured() || Boolean(this.env.CLICK_COLLECT_AUTOMATION_URL &&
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

    let response;
    try {
      response = await this.fetchImpl(endpoint.toString(), {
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
      }),
      redirect: 'error',
        signal: AbortSignal.timeout(20_000)
      });
    } catch {
      return { ok: false, code: 'PUBLIC_CHECKOUT_AUTOMATION_UNAVAILABLE' };
    }
    let result;
    try { result = await readPublicCheckoutJsonLimited(response); }
    catch { return { ok: false, code: 'PUBLIC_CHECKOUT_RESPONSE_INVALID' }; }
    if (!response.ok || result?.ok !== true) {
      return { ok: false, code: result?.code || 'PUBLIC_CHECKOUT_AUTOMATION_FAILED' };
    }
    return result;
  }

  async discover({ area, branchQuery } = {}) {
    if (!String(area || '').trim()) return { available: false, code: 'AREA_REQUIRED' };
    if (this.browserRun.isConfigured()) {
      const found = await this.browserRun.discover({
        query: this.brand.name + (branchQuery ? ' ' + String(branchQuery).trim() : ''),
        area: String(area).trim()
      });
      if (!found.ok) return { available: false, code: found.code };
      const candidates = (found.candidates || []).filter(item => {
        try {
          const host = new URL(item.url).hostname.toLowerCase();
          return this.brand.hosts.some(allowed => host === allowed || host.endsWith('.' + allowed));
        } catch { return false; }
      }).slice(0, 5);
      return candidates.length
        ? { available: false, code: 'HUMAN_SELECTION_REQUIRED', candidates, brandId: this.brandId, brandName: this.brand.name }
        : { available: false, code: 'NO_VERIFIED_PUBLIC_CHANNEL_CANDIDATES' };
    }
    const result = await this.call('discover', { area: String(area).trim(), branchQuery: String(branchQuery || '').trim() });
    if (!result.ok) return { available: false, code: result.code };
    const channelUrl = safeHttpsUrl(result.channelUrl, this.brand.hosts);
    if (!channelUrl) return { available: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    return {
      available: true,
      brandId: this.brandId,
      brandName: this.brand.name,
      branch,
      branchId: String(result.branchId || '').trim() || null,
      channelUrl,
      channelType: ['WEB', 'APP_WEBVIEW'].includes(result.channelType) ? result.channelType : 'WEB'
    };
  }

  async fetchCatalog({ channelUrl, branchId, area } = {}) {
    const verifiedUrl = safeHttpsUrl(channelUrl, this.brand.hosts);
    if (!verifiedUrl) return [];
    const result = this.browserRun.isConfigured()
      ? await this.browserRun.catalog({
          channelUrl: verifiedUrl, verifiedHost: new URL(verifiedUrl).hostname,
          allowedHosts: this.brand.hosts, businessName: this.brand.name,
          branch: String(branchId || ''), area: String(area || '').split(',')[0].trim()
        })
      : await this.call('catalog', {
          channelUrl: verifiedUrl, branchId: String(branchId || ''), area: String(area || ''),
          fulfilment: 'CLICK_AND_COLLECT', currency: 'ZAR'
        });
    return normalisePublicCatalog(result, {
      storeId: this.brandId, storeName: this.brand.name
    });
  }

  async startCustomerCheckoutHandoff({ channelUrl, branchId, area } = {}) {
    const verifiedUrl = safeHttpsUrl(channelUrl, this.brand.hosts);
    if (!verifiedUrl) return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    if (!this.browserRun.isConfigured()) {
      return { ok: false, code: 'BROWSER_LIVE_VIEW_NOT_CONFIGURED' };
    }
    const result = await this.browserRun.startCustomerHandoff({
      channelUrl: verifiedUrl,
      verifiedHost: new URL(verifiedUrl).hostname,
      allowedHosts: this.brand.hosts
    });
    if (!result.ok) return result;
    return {
      ...result,
      brandId: this.brandId,
      brandName: this.brand.name,
      branchId: String(branchId || ''),
      area: String(area || ''),
      fulfilment: 'CLICK_AND_COLLECT'
    };
  }

  async placeOrder(orderData = {}) {
    const channelUrl = safeHttpsUrl(orderData.channelUrl, this.brand.hosts);
    if (!channelUrl) return { success: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    if (!validIdempotencyKey(orderData.idempotencyKey)) {
      return { success: false, code: 'IDEMPOTENCY_KEY_REQUIRED' };
    }
    if (!String(orderData.customerApprovalId || '').trim() ||
        !validPublicOrderItems(orderData.items)) {
      return { success: false, code: 'CUSTOMER_APPROVAL_AND_VALID_ITEMS_REQUIRED' };
    }
    // Automatic retailer checkout remains disabled until the complete customer approval, payment, idempotency and evidence path is independently verified.
    return { success: false, code: 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED' };
    const result = await this.call('place_order', {
      channelUrl,
      branchId: String(orderData.branchId || ''),
      items: orderData.items,
      customerApprovalId: String(orderData.customerApprovalId),
      customer: orderData.customer || {},
      fulfilment: 'CLICK_AND_COLLECT',
      idempotencyKey: orderData.idempotencyKey.trim()
    });
    if (!result.ok) return { success: false, code: result.code };
    if (!String(result.orderReference || '').trim() ||
        !['SUBMITTED', 'ACCEPTED', 'READY_FOR_COLLECTION'].includes(result.status) ||
        !String(result.evidenceId || '').trim()) {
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


const verifiedPublicChannel = (value, verifiedHost) => {
  try {
    const url = new URL(String(value || ''));
    const host = String(verifiedHost || '').toLowerCase();
    return isRegistrablePublicHostname(host) && isPublicHttps(url.toString()) && host &&
      (url.hostname.toLowerCase() === host || url.hostname.toLowerCase().endsWith('.' + host))
      ? url.toString() : null;
  } catch { return null; }
};

export function normaliseMerchantLocation(value) {
  return String(value || '').normalize('NFKD')
    .replace(/[\\u0300-\\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\\s+/g, ' ');
}

export function merchantLocationMatchesAddress(requestedArea, branchAddress) {
  const requested = String(requestedArea || '').trim();
  const address = normaliseMerchantLocation(branchAddress);
  if (!requested || !address) return false;
  // The first comma-separated component is the most specific locality
  // (normally suburb); do not silently accept a different branch in the city.
  const locality = normaliseMerchantLocation(requested.split(',')[0]);
  if (!locality || locality.length < 2) return false;
  return (' ' + address + ' ').includes(' ' + locality + ' ');
}

const verifiedBranch = (branch, evidence, fallbackEvidenceId = '', expectedHost = '') => {
  const name = String(branch?.name || '').trim();
  const address = String(branch?.address || '').trim();
  const id = String(branch?.id || '').trim();
  const evidenceId = String(branch?.evidenceId || fallbackEvidenceId || '').trim();
  let evidenceUrl;
  try { evidenceUrl = new URL(String(evidence?.finalUrl || '')); } catch { return null; }
  const host = String(expectedHost || '').toLowerCase().replace(/\.$/, '');
  if (!name || name.length > 160 || !address || address.length > 240 ||
      evidence?.branchVerified !== true || !isPublicHttps(evidenceUrl.toString()) ||
      !isRegistrablePublicHostname(evidenceUrl.hostname) ||
      (host && !(evidenceUrl.hostname.toLowerCase() === host ||
        evidenceUrl.hostname.toLowerCase().endsWith('.' + host))) ||
      !evidenceId) return null;
  if (String(evidence.branchName || '').trim().toLowerCase() !== name.toLowerCase() ||
      String(evidence.branchAddress || '').trim().toLowerCase() !== address.toLowerCase()) return null;
  return { id: id || null, name, address, evidenceId };
};

/**
 * Open-world adapter for independent restaurants, food trucks, home kitchens,
 * market stalls and any food business with a verifiable public customer channel.
 * The browser worker must verify business identity and the channel/domain before
 * returning a successful discovery result.
 */
export class AnyPublicBusinessAdapter {
  constructor({ env = {}, fetchImpl = globalThis.fetch } = {}) {
    this.env = env;
    this.fetchImpl = fetchImpl;
    this.browserRun = new CloudflareBrowserRunBridge(env);
  }

  async call(operation, payload = {}) {
    // Catalogue retrieval is delegated only to the explicitly configured,
    // server-controlled automation endpoint. Browser Run retailer navigation
    // remains fail-closed until DNS/IP egress controls are independently proven.
    if (operation !== 'catalog' && this.browserRun.isConfigured()) {
      if (operation === 'discover_any') return this.browserRun.discover(payload);
      if (operation === 'place_order') return this.browserRun.placeOrder(payload);
      if (operation === 'status') return this.browserRun.status(payload);
    }
    if (!this.env.CLICK_COLLECT_AUTOMATION_URL || !this.env.CLICK_COLLECT_AUTOMATION_TOKEN) {
      return { ok: false, code: 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED' };
    }
    let endpoint;
    try { endpoint = new URL(this.env.CLICK_COLLECT_AUTOMATION_URL); }
    catch { return { ok: false, code: 'AUTOMATION_ENDPOINT_INVALID' }; }
    if (endpoint.protocol !== 'https:') return { ok: false, code: 'AUTOMATION_ENDPOINT_INSECURE' };
    let response;
    try {
      response = await this.fetchImpl(endpoint.toString(), {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + this.env.CLICK_COLLECT_AUTOMATION_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        ...payload,
        contract: 'mrai.public-click-collect.v1',
        operation,
        discoveryMode: 'OPEN_WORLD',
        businessType: 'ANY',
        // Discovery hints only, never a merchant/category allowlist.
        // Unknown categories remain eligible after identity and channel verification.
        supportedCategories: [
          'FOOD_AND_BEVERAGE', 'GROCERIES', 'PHARMACY', 'HEALTH_AND_BEAUTY',
          'FLOWERS', 'FLOWERS_AND_GIFTS', 'LIQUOR_AND_ALCOHOL', 'PET_SUPPLIES',
          'HARDWARE_AND_BUILDING', 'ELECTRONICS', 'CLOTHING_AND_FOOTWEAR',
          'HOME_AND_GARDEN', 'SPORTS_AND_OUTDOORS', 'BOOKS_AND_STATIONERY',
          'BABY_AND_CHILDREN', 'AUTOMOTIVE_AND_PARTS', 'FURNITURE_AND_APPLIANCES',
          'GENERAL_RETAIL', 'OTHER'
        ],
        categoryPolicy: 'OPEN_WORLD',
        unlistedCategoriesAllowed: true,
        restrictedGoodsPolicy: 'CUSTOMER_MUST_COMPLETE_MERCHANT_AGE_OR_ELIGIBILITY_CHECKS'
      }),
      redirect: 'error',
        signal: AbortSignal.timeout(20_000)
      });
    } catch {
      return { ok: false, code: 'PUBLIC_CHECKOUT_AUTOMATION_UNAVAILABLE' };
    }
    let result;
    try { result = await readPublicCheckoutJsonLimited(response); }
    catch { return { ok: false, code: 'PUBLIC_CHECKOUT_RESPONSE_INVALID' }; }
    return response.ok && result?.ok === true
      ? result
      : { ok: false, code: result?.code || 'PUBLIC_CHECKOUT_AUTOMATION_FAILED' };
  }

  async discover({ query, area, fulfilment = 'CLICK_AND_COLLECT' } = {}) {
    if (!String(area || '').trim()) return { available: false, code: 'AREA_REQUIRED' };
    const result = await this.call('discover_any', {
      query: String(query || '').trim(),
      area: String(area).trim(),
      fulfilment,
      include: ['national_chains', 'regional_chains', 'independent_retailers', 'shopping_centres', 'local_shops', 'specialist_stores', 'online_retailers_with_branch_collection'],
      priorityChains: NATIONAL_CHAIN_TARGETS
    });
    if (!result.ok) return { available: false, code: result.code };
    if (result.needsHumanSelection) return { available: false, code: 'HUMAN_SELECTION_REQUIRED', candidates: result.candidates || [] };
    const channelUrl = verifiedPublicChannel(result.channelUrl, result.verifiedHost);
    const branch = verifiedBranch(result.branch, result.branchEvidence, result.branchEvidenceId, result.verifiedHost);
    if (!channelUrl || result.businessVerified !== true ||
        !String(result.identityEvidenceId || '').trim() ||
        !String(result.businessName || '').trim()) {
      return { available: false, code: 'BUSINESS_OR_CHANNEL_NOT_VERIFIED' };
    }
    if (!branch) return { available: false, code: 'EXACT_MERCHANT_BRANCH_NOT_VERIFIED' };\n    if (!merchantLocationMatchesAddress(area, branch.address)) return { available: false, code: 'MERCHANT_BRANCH_OUTSIDE_REQUESTED_AREA', retrySafe: true };
    if (result.fulfilment !== 'CLICK_AND_COLLECT') {
      return { available: false, code: 'CLICK_AND_COLLECT_NOT_VERIFIED' };
    }
    return {
      available: true,
      businessVerified: true,
      businessId: String(result.businessId || ''),
      businessName: String(result.businessName).trim(),
      branch: String(result.branch || '').trim() || null,
      category: String(result.category || 'General Retail'),
      collectionAddress: branch.address,
      area: String(area).trim(),
      channelUrl,
      verifiedHost: String(result.verifiedHost).toLowerCase(),
      channelType: ['WEB', 'APP_WEBVIEW', 'WHATSAPP', 'ORDERING_PLATFORM'].includes(result.channelType)
        ? result.channelType : 'WEB',
      identityEvidenceId: String(result.identityEvidenceId),
      branchEvidence: result.branchEvidence,
      fulfilment: 'CLICK_AND_COLLECT'
    };
  }

  async verifyCandidate({ query, area, candidate } = {}) {
    let candidateUrl;
    try { candidateUrl = new URL(String(candidate?.url || '')); } catch {
      return { available: false, code: 'MERCHANT_CANDIDATE_URL_INVALID' };
    }
    if (!isPublicHttps(candidateUrl.toString()) || !isRegistrablePublicHostname(candidateUrl.hostname) ||
        candidateUrl.username || candidateUrl.password) {
      return { available: false, code: 'MERCHANT_CANDIDATE_URL_NOT_PUBLIC' };
    }
    const cleanUrl = candidateUrl.toString();
    let result;
    if (this.browserRun.isConfigured()) {
      result = await this.browserRun.catalog({
        channelUrl: cleanUrl,
        verifiedHost: candidateUrl.hostname.toLowerCase(),
        businessName: String(query || '').trim(),
        branch: '',
        area: String(area || '').trim()
      });
      const branch = verifiedBranch(result?.branch, result?.evidence,
        'browser-run-branch:' + candidateUrl.hostname.toLowerCase() + ':' + String(result?.checkedAt || Date.now()),
        candidateUrl.hostname.toLowerCase());
      const requestedBusiness = String(query || '').trim();
      const observedBusiness = String(result?.evidence?.businessName || '').trim();
      if (!result?.ok || !result.evidence?.collectionVisible ||
          result.evidence?.businessIdentityVisible !== true ||
          result.evidence?.businessEvidenceType !== 'PUBLIC_PAGE_TITLE_AND_BODY_MATCH' ||
          !requestedBusiness || observedBusiness.toLowerCase() !== requestedBusiness.toLowerCase() ||
          !result.evidence?.finalUrl || !branch || !merchantLocationMatchesAddress(area, branch.address)) {
        return { available: false, code: result?.code || 'BUSINESS_OR_BRANCH_EVIDENCE_INCOMPLETE' };
      }
      return {
        available: true, businessVerified: true,
        businessId: null,
        businessName: observedBusiness,
        category: 'General Retail',
        branch,
        collectionAddress: branch.address,
        area: String(area || '').trim(),
        channelUrl: result.evidence.finalUrl,
        verifiedHost: candidateUrl.hostname.toLowerCase(),
        channelType: 'WEB',
        identityEvidenceId: 'browser-run:' + candidateUrl.hostname.toLowerCase() + ':' + String(result.checkedAt || Date.now()),
        fulfilment: 'CLICK_AND_COLLECT',
        catalogue: Array.isArray(result.items) ? result.items : [],
        evidence: result.evidence
      };
    }

    result = await this.call('verify_candidate', {
      query: String(query || '').trim(),
      area: String(area || '').trim(),
      candidateUrl: cleanUrl,
      candidateTitle: String(candidate?.title || candidate?.name || '').trim(),
      fulfilment: 'CLICK_AND_COLLECT'
    });
    const verifiedHost = String(result.verifiedHost || '').toLowerCase();
    const candidateHost = candidateUrl.hostname.toLowerCase();
    const selectedDomainMatches = candidateHost === verifiedHost ||
      candidateHost.endsWith('.' + verifiedHost);
    const verifiedUrl = verifiedPublicChannel(result.channelUrl, verifiedHost);
    const branch = verifiedBranch(result.branch, result.branchEvidence, result.branchEvidenceId, verifiedHost);
    if (!result.ok || result.businessVerified !== true || !verifiedUrl ||
        !selectedDomainMatches ||
        !String(result.identityEvidenceId || '').trim() ||
        result.fulfilment !== 'CLICK_AND_COLLECT' || !branch || !merchantLocationMatchesAddress(area, branch.address)) {
      return { available: false, code: result.code || 'MERCHANT_CANDIDATE_VERIFICATION_FAILED' };
    }
    return {
      available: true, businessVerified: true,
      businessId: String(result.businessId || ''),
      businessName: String(result.businessName || query || '').trim(),
      category: String(result.category || 'General Retail'),
      branch,
      area: String(area || '').trim(),
      channelUrl: verifiedUrl,
      verifiedHost: String(result.verifiedHost).toLowerCase(),
      channelType: ['WEB', 'APP_WEBVIEW', 'WHATSAPP', 'ORDERING_PLATFORM'].includes(result.channelType) ? result.channelType : 'WEB',
      identityEvidenceId: String(result.identityEvidenceId),
      branchEvidence: result.branchEvidence || result.evidence || null,
      fulfilment: 'CLICK_AND_COLLECT',
      evidence: result.evidence || null
    };
  }

  async fetchCatalog(discovery = {}) {
    const channelUrl = verifiedPublicChannel(discovery.channelUrl, discovery.verifiedHost);
    if (!channelUrl || discovery.businessVerified !== true || !String(discovery.identityEvidenceId || '').trim() ||
        discovery.fulfilment !== 'CLICK_AND_COLLECT') return [];
    const result = this.browserRun.isConfigured()
      ? await this.browserRun.catalog({
          channelUrl, verifiedHost: String(discovery.verifiedHost || '').toLowerCase(),
          businessName: String(discovery.businessName || ''),
          branch: String(discovery.branch?.name || ''),
          area: String(discovery.area || '')
        })
      : await this.call('catalog', {
          businessId: String(discovery.businessId || ''),
          businessName: String(discovery.businessName || ''),
          branch: discovery.branch,
          branchEvidence: discovery.branchEvidence,
          area: String(discovery.area || ''),
          channelUrl,
          verifiedHost: String(discovery.verifiedHost || '').toLowerCase(),
          identityEvidenceId: String(discovery.identityEvidenceId || ''),
          fulfilment: 'CLICK_AND_COLLECT',
          currency: 'ZAR'
        });
    const refreshedBranch = verifiedBranch(result?.branch, result?.evidence || result?.branchEvidence, result?.branchEvidenceId, discovery.verifiedHost);
    if (!result?.ok || !refreshedBranch ||
        refreshedBranch.name.toLowerCase() !== String(discovery.branch?.name || '').toLowerCase() ||
        refreshedBranch.address.toLowerCase() !== String(discovery.branch?.address || '').toLowerCase()) return [];
    return normalisePublicCatalog(result, {
      storeId: String(discovery.businessId || discovery.verifiedHost || 'public-business'),
      storeName: String(discovery.businessName || 'Public business')
    });
  }

  async startCustomerCheckoutHandoff(discovery = {}) {
    const channelUrl = verifiedPublicChannel(discovery.channelUrl, discovery.verifiedHost);
    if (!channelUrl || discovery.businessVerified !== true ||
        !String(discovery.identityEvidenceId || '').trim() ||
        discovery.fulfilment !== 'CLICK_AND_COLLECT') {
      return { ok: false, code: 'BUSINESS_OR_CHANNEL_NOT_VERIFIED' };
    }
    if (!this.browserRun.isConfigured()) {
      return { ok: false, code: 'BROWSER_LIVE_VIEW_NOT_CONFIGURED' };
    }
    const result = await this.browserRun.startCustomerHandoff({
      channelUrl,
      verifiedHost: String(discovery.verifiedHost).toLowerCase(),
      businessName: String(discovery.businessName || ''),
      allowedHosts: [String(discovery.verifiedHost).toLowerCase()]
    });
    if (!result.ok) return result;
    return {
      ...result,
      businessId: String(discovery.businessId || ''),
      businessName: String(discovery.businessName || ''),
      branch: String(discovery.branch || ''),
      area: String(discovery.area || ''),
      fulfilment: 'CLICK_AND_COLLECT',
      customerMustCompleteSensitiveSteps: true
    };
  }

  async placeOrder(discovery, orderData = {}) {
    const channelUrl = verifiedPublicChannel(discovery?.channelUrl, discovery?.verifiedHost);
    if (!channelUrl || !discovery?.identityEvidenceId || discovery.fulfilment !== 'CLICK_AND_COLLECT') {
      return { success: false, code: 'BUSINESS_OR_CHANNEL_NOT_VERIFIED' };
    }
    if (!validIdempotencyKey(orderData.idempotencyKey)) {
      return { success: false, code: 'IDEMPOTENCY_KEY_REQUIRED' };
    }
    if (!String(orderData.customerApprovalId || '').trim() ||
        !validPublicOrderItems(orderData.items)) {
      return { success: false, code: 'CUSTOMER_APPROVAL_AND_VALID_ITEMS_REQUIRED' };
    }
    // Automatic retailer checkout remains disabled until the complete customer approval, payment, idempotency and evidence path is independently verified.
    return { success: false, code: 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED' };
    const result = await this.call('place_order', {
      businessId: discovery.businessId,
      channelUrl,
      verifiedHost: discovery.verifiedHost,
      identityEvidenceId: discovery.identityEvidenceId,
      items: orderData.items,
      customerApprovalId: orderData.customerApprovalId,
      customer: orderData.customer || {},
      fulfilment: discovery.fulfilment,
      idempotencyKey: orderData.idempotencyKey.trim()
    });
    if (!result.ok) return { success: false, code: result.code };
    if (!String(result.orderReference || '').trim() ||
        !['SUBMITTED', 'ACCEPTED', 'READY_FOR_COLLECTION'].includes(result.status) ||
        !String(result.evidenceId || '').trim()) {
      return { success: false, code: 'ORDER_CONFIRMATION_NOT_VERIFIED' };
    }
    return {
      success: true,
      businessName: discovery.businessName,
      orderReference: String(result.orderReference),
      status: result.status,
      collectionCode: result.collectionCode ? String(result.collectionCode) : null,
      evidenceId: String(result.evidenceId),
      confirmedAt: Number(result.confirmedAt) || Date.now()
    };

  }

  async getStatus(discovery, { orderReference } = {}) {
    const channelUrl = verifiedPublicChannel(discovery?.channelUrl, discovery?.verifiedHost);
    if (!channelUrl || !discovery?.identityEvidenceId || !String(orderReference || '').trim()) {
      return { verified: false, code: 'STATUS_LOOKUP_INPUT_INVALID' };
    }
    const result = await this.call('status', {
      businessId: discovery.businessId,
      channelUrl,
      verifiedHost: discovery.verifiedHost,
      identityEvidenceId: discovery.identityEvidenceId,
      orderReference: String(orderReference)
    });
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

export class AnyPublicFoodBusinessAdapter extends AnyPublicBusinessAdapter {}

export class PublicClickCollectNetwork {
  constructor(options = {}) {
    this.anyPublicBusiness = new AnyPublicBusinessAdapter(options);
    this.anyFoodBusiness = this.anyPublicBusiness;
    this.adapters = new Map(Object.keys(CLICK_COLLECT_BRANDS)
      .map(id => [id, new PublicClickCollectAdapter(id, options)]));
  }

  get(brandId) { return this.adapters.get(String(brandId)); }

  async discoverAny(params = {}) { return this.anyPublicBusiness.discover(params); }

  async discoverAnyBusiness(params = {}) { return this.anyPublicBusiness.discover(params); }

  async discoverAll({ area, branchQuery, brandIds = [] } = {}) {
    // Broad fan-out across every configured retailer is expensive and usually
    // unnecessary. Callers must name brands; cap and run them sequentially.
    if (!Array.isArray(brandIds) || brandIds.length === 0) return [];
    const selected = [...new Set(brandIds.map(id => String(id || '').trim()).filter(Boolean))]
      .filter(id => this.adapters.has(id)).slice(0, 3);
    const results = [];
    for (const brandId of selected) {
      const adapter = this.adapters.get(brandId);
      results.push({
        brandId: adapter.brandId,
        brandName: adapter.brand.name,
        ...(await adapter.discover({ area, branchQuery }))
      });
    }
    return results;
  }
}
