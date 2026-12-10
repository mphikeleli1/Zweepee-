const BLOCKED_HOSTS = new Set([
  'localhost', 'localhost.localdomain', 'metadata.google.internal',
  'metadata', 'metadata.azure.internal'
]);

export function isPublicHostname(input) {
  const host = String(input || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host || BLOCKED_HOSTS.has(host) ||
      ['.localhost', '.local', '.internal', '.test', '.invalid', '.example'].some(suffix => host.endsWith(suffix))) return false;
  if (/^[0-9.]+$/.test(host)) {
    const parts = host.split('.');
    if (parts.length !== 4 || parts.some(part => !/^\d+$/.test(part) || Number(part) > 255)) return false;
    const [a, b] = parts.map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && (b === 0 || b === 168)) ||
        (a === 192 && b === 88 && Number(parts[2]) === 99) ||
        (a === 198 && (b === 18 || b === 19 || (b === 51 && Number(parts[2]) === 100))) ||
        (a === 203 && b === 0)) return false;
    return true;
  }
  if (host.includes(':')) {
    if (!/^[23][0-9a-f]{0,3}:/i.test(host)) return false;
    if (/^2001:(?:db8|2|20):/i.test(host) || /^2001:0{0,3}0:/i.test(host) || /^2002:/i.test(host)) return false;
    return true;
  }
  return true;
}

export function isPublicHttps(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || url.username || url.password) return false;
    return isPublicHostname(url.hostname);
  } catch { return false; }
}

const BROWSER_HOST_GUARD = `function isPublicHost(input) {
  const host = String(input || '').toLowerCase().replace(/^\\[|\\]$/g, '').replace(/\\.$/, '');
  const blocked = new Set(['localhost','localhost.localdomain','metadata','metadata.google.internal','metadata.azure.internal']);
  if (!host || blocked.has(host) || ['.localhost','.local','.internal','.test','.invalid','.example'].some(s => host.endsWith(s))) return false;
  if (/^[0-9.]+$/.test(host)) {
    const p = host.split('.');
    if (p.length !== 4 || p.some(x => !/^\\d+$/.test(x) || Number(x) > 255)) return false;
    const [a,b] = p.map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && (b === 0 || b === 168 || (b === 88 && Number(p[2]) === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && Number(p[2]) === 100))) || (a === 203 && b === 0)) return false;
    return true;
  }
  if (host.includes(':')) return /^[23][0-9a-f]{0,3}:/i.test(host) && !/^2001:(?:db8|2|20):/i.test(host) && !/^2001:0{0,3}0:/i.test(host) && !/^2002:/i.test(host);
  return true;
}
function isSafeRequestUrl(raw) {
  try {
    const u = new URL(raw);
    if (!['https:', 'data:', 'blob:'].includes(u.protocol) || u.username || u.password) return false;
    if (u.protocol === 'data:' || u.protocol === 'blob:') return true;
    return isPublicHost(u.hostname);
  } catch { return false; }
}`;

const DISCOVER_SCRIPT = `async ({ page }) => {
  const query = __QUERY__;
  const area = __AREA__;
  const searchUrl = 'https://www.google.com/search?q=' + encodeURIComponent(query + ' click and collect ' + area + ' South Africa');
  ${BROWSER_HOST_GUARD}
  await page.route('**/*', async route => {
    if (!isSafeRequestUrl(route.request().url())) return route.abort();
    return route.continue();
  });
  await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
  const results = await page.locator('a[href^="http"]').evaluateAll(anchors => anchors.map(a => ({
    url: a.href, title: (a.innerText || a.getAttribute('aria-label') || '').trim(),
    context: (a.parentElement?.parentElement?.innerText || '').trim().slice(0, 700)
  })).filter(x => x.title && x.url && !/google\\.|youtube\\.|facebook\\.|instagram\\.|tiktok\\.|wikipedia\\.|linkedin\\./i.test(new URL(x.url).hostname)).slice(0, 12));
  const checked = [];
  for (const item of results.slice(0, 6)) {
    try {
      const target = new URL(item.url);
      if (target.protocol !== 'https:' || /^(localhost|127\\.|10\\.|192\\.168\\.|169\\.254\\.)/i.test(target.hostname)) continue;
      await page.goto(target.toString(), { waitUntil: 'domcontentloaded', timeout: 18000 });
      const pageText = (await page.locator('body').innerText({ timeout: 8000 }).catch(() => '')).slice(0, 18000);
      const title = await page.title().catch(() => '');
      const collectionMatch = /click\s*(?:&|and)\s*collect|collect\s+in\s+store|store\s+pickup|pick\s*up\s+in\s*store/i.test(pageText);
      const entities = await page.locator('script[type="application/ld+json"]').evaluateAll(nodes => {
        const found = [];
        const accepted = new Set(['Store', 'LocalBusiness', 'Pharmacy', 'Florist', 'PetStore', 'GroceryStore', 'ClothingStore', 'ElectronicsStore', 'HardwareStore', 'DepartmentStore']);
        const addressText = value => {
          if (!value) return '';
          if (typeof value === 'string') return value;
          if (typeof value !== 'object') return '';
          return [value.streetAddress, value.addressLocality, value.addressRegion, value.postalCode, value.addressCountry].filter(Boolean).join(', ');
        };
        const visit = value => {
          if (!value) return;
          if (Array.isArray(value)) return value.forEach(visit);
          if (typeof value !== 'object') return;
          const types = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
          if (types.some(type => accepted.has(type)) && value.name) {
            found.push({ name: String(value.name), address: addressText(value.address), types: types.map(String) });
          }
          if (value['@graph']) visit(value['@graph']);
          if (value.mainEntity) visit(value.mainEntity);
          if (value.department) visit(value.department);
        };
        for (const node of nodes) { try { visit(JSON.parse(node.textContent)); } catch {} }
        return found;
      });
      const business = entities.find(entity => entity.address && entity.address.toLowerCase().includes(area.toLowerCase()));
      const queryTokens = query.toLowerCase().split(/\s+/).filter(token => token.length > 2);
      const typeAliases = { pharmacy: ['pharmacy'], florist: ['flower', 'flowers', 'florist'], pet: ['pet'], grocery: ['grocery', 'groceries', 'supermarket'], hardware: ['hardware'], clothing: ['clothing', 'fashion'], electronics: ['electronics'] };
      const typeText = (business?.types || []).join(' ').toLowerCase();
      const identityMatch = Boolean(business && business.name && (queryTokens.some(token => business.name.toLowerCase().includes(token)) || queryTokens.some(token => (typeAliases[token] || [token]).some(alias => typeText.includes(alias)))));
      const areaMatch = Boolean(business);
      const branchMatch = Boolean(business?.address);
      checked.push({ url: page.url(), title, host: new URL(page.url()).hostname, collectionMatch, areaMatch, branchMatch, identityMatch, businessName: business?.name || null, branchAddress: business?.address || null, excerpt: pageText.slice(0, 1200) });
      if (collectionMatch && areaMatch && identityMatch) break;
    } catch (error) {
      checked.push({ url: item.url, error: String(error).slice(0, 160) });
    }
  }
  return { candidates: checked, checkedAt: Date.now(), searchUrl };
}`;

const CATALOG_SCRIPT = `async ({ page }) => {
  const url = __URL__;
  ${BROWSER_HOST_GUARD}
  await page.route('**/*', async route => {
    if (!isSafeRequestUrl(route.request().url())) return route.abort();
    return route.continue();
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
  const title = await page.title().catch(() => '');
  const items = await page.locator('script[type="application/ld+json"]').evaluateAll(nodes => {
    const out = [];
    const visit = value => {
      if (!value) return;
      if (Array.isArray(value)) return value.forEach(visit);
      if (typeof value !== 'object') return;
      const type = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
      if (type.includes('Product')) {
        const offer = Array.isArray(value.offers) ? value.offers[0] : value.offers;
        const price = Number(offer?.price ?? offer?.lowPrice);
        const availability = String(offer?.availability || '');
        if (value.name && Number.isFinite(price) && price > 0 && /InStock|LimitedAvailability/i.test(availability)) {
          out.push({ id: String(value.sku || value.productID || value.url || value.name), name: String(value.name), price, available: true, currency: String(offer?.priceCurrency || '') });
        }
      }
      if (value['@graph']) visit(value['@graph']);
      if (value.mainEntity) visit(value.mainEntity);
    };
    for (const node of nodes) { try { visit(JSON.parse(node.textContent)); } catch {} }
    return out;
  });
  return { title, url: page.url(), items: items.filter(x => x.currency === 'ZAR').slice(0, 80), checkedAt: Date.now() };
}`;

export class CloudflareBrowserRunBridge {
  constructor(env = {}) { this.browser = env.BROWSER || null; }

  isConfigured() { return Boolean(this.browser && typeof this.browser.script === 'function'); }

  async run(script, values = {}) {
    if (!this.isConfigured()) return { ok: false, code: 'CLOUDFLARE_BROWSER_RUN_NOT_CONFIGURED' };
    const code = script.replace(/__(QUERY|AREA|URL)__/g, key => JSON.stringify(values[key.toLowerCase()] || ''));
    let response;
    try {
      response = await this.browser.script(code, { library: 'playwright', timeout: 55000, keepAlive: 10000 });
      const body = await response.json().catch(() => ({}));
      return response.ok && body?.success === true
        ? { ok: true, result: body.result }
        : { ok: false, code: response.status === 429 ? 'BROWSER_RUN_LIMIT_REACHED' : 'BROWSER_RUN_FAILED' };
    } catch (error) {
      return { ok: false, code: 'BROWSER_RUN_FAILED', detail: String(error?.message || error).slice(0, 180) };
    } finally {
      const sessionId = response?.headers?.get?.('cf-browser-session-id');
      if (sessionId && typeof this.browser.closeSession === 'function') {
        try { await this.browser.closeSession(sessionId); } catch {}
      }
    }
  }

  async discover({ query, area }) {
    const result = await this.run(DISCOVER_SCRIPT, { query, area });
    if (!result.ok) return result;
    const candidates = result.result?.candidates || [];
    const verified = candidates.find(item => item.collectionMatch && item.areaMatch && item.branchMatch && item.identityMatch && isPublicHttps(item.url));
    if (!verified) return { ok: true, needsHumanSelection: true, candidates: candidates.filter(item => isPublicHttps(item.url)).slice(0, 5) };
    return {
      ok: true, businessVerified: true, businessName: String(verified.businessName || query).slice(0, 120),
      category: 'General Retail', branch: verified.branchAddress, channelUrl: verified.url,
      verifiedHost: verified.host, identityEvidenceId: 'browser-run:' + verified.host + ':' + result.result.checkedAt,
      fulfilment: 'CLICK_AND_COLLECT', channelType: 'WEB',
      branchNeedsConfirmation: false, checkedAt: result.result.checkedAt
    };
  }

  async catalog({ channelUrl, verifiedHost }) {
    if (!isPublicHttps(channelUrl)) return { ok: false, code: 'UNSAFE_PUBLIC_URL' };
    const host = new URL(channelUrl).hostname.toLowerCase();
    const allowed = String(verifiedHost || '').toLowerCase();
    if (host !== allowed && !host.endsWith('.' + allowed)) return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    const result = await this.run(CATALOG_SCRIPT, { url: channelUrl });
    if (!result.ok) return result;
    return { ok: true, items: (result.result?.items || []).map(item => ({
      id: item.id, name: item.name, priceCents: Math.round(item.price * 100), available: item.available, category: 'General Retail'
    })), checkedAt: result.result?.checkedAt };
  }

  async placeOrder() {
    return { ok: false, code: 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED' };
  }

  async status() {
    return { ok: false, code: 'ORDER_STATUS_FLOW_NOT_YET_VERIFIED' };
  }
}
