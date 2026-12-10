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
        (a === 192 && (b === 0 || b === 2 || b === 168)) ||
        (a === 192 && b === 88 && Number(parts[2]) === 99) ||
        (a === 198 && (b === 18 || b === 19 || (b === 51 && Number(parts[2]) === 100))) ||
        (a === 203 && b === 0)) return false;
    return true;
  }
  if (host.includes(':')) {
    if (!/^[23][0-9a-f]{0,3}:/i.test(host)) return false;
    if (/^2001:(?:db8|2|10|20):/i.test(host) || /^3fff:/i.test(host) || /^2001:0{0,3}0:/i.test(host) || /^2002:/i.test(host)) return false;
    return true;
  }
  return true;
}

const PUBLIC_SUFFIX_HOSTS = new Set([
  'com', 'net', 'org', 'gov', 'edu', 'co.uk', 'org.uk', 'gov.uk', 'ac.uk',
  'com.au', 'net.au', 'org.au', 'co.nz', 'com.br', 'com.cn', 'com.sg', 'co.in', 'co.jp',
  'co.za', 'org.za', 'gov.za', 'ac.za', 'net.za', 'web.za', 'school.za', 'law.za', 'mil.za',
  // Shared hosting platforms: the platform domain itself is not a retailer identity.
  'github.io', 'gitlab.io', 'bitbucket.io', 'workers.dev', 'pages.dev', 'vercel.app',
  'netlify.app', 'onrender.com', 'fly.dev', 'railway.app', 'herokuapp.com',
  'appspot.com', 'blogspot.com', 'wordpress.com', 'wixsite.com', 'weebly.com',
  'myshopify.com', 'shopify.com', 'squarespace.com', 'web.app', 'firebaseapp.com',
  'azurewebsites.net', 'cloudfront.net', 'amazonaws.com', 'replit.app', 'repl.co',
  'glitch.me', 'surge.sh'
]);
const SHARED_COUNTRY_SECOND_LEVELS = new Set([
  'ac', 'co', 'com', 'edu', 'gov', 'mil', 'net', 'org', 'school', 'web', 'law'
]);

export function isRegistrablePublicHostname(input) {
  const host = String(input || '').toLowerCase().replace(/\.$/, '');
  if (!isPublicHostname(host) || host.includes(':') || /^[0-9.]+$/.test(host)) return false;
  const labels = host.split('.');
  if (labels.length < 2 || labels.some(label =>
    label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  )) return false;
  // Reject common delegated public suffixes generically, not just a short
  // hand-picked list (for example, com.mx, co.ke, and gov.uk).
  if (labels.length === 2 && /^[a-z]{2}$/.test(labels[1]) &&
      SHARED_COUNTRY_SECOND_LEVELS.has(labels[0])) return false;
  return !PUBLIC_SUFFIX_HOSTS.has(host);
}

export function isPublicHttps(value) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return false;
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
      (a === 192 && (b === 0 || b === 2 || b === 168 || (b === 88 && Number(p[2]) === 99))) || (a === 198 && (b === 18 || b === 19 || (b === 51 && Number(p[2]) === 100))) || (a === 203 && b === 0)) return false;
    return true;
  }
  if (host.includes(':')) return /^[23][0-9a-f]{0,3}:/i.test(host) && !/^2001:(?:db8|2|10|20):/i.test(host) && !/^3fff:/i.test(host) && !/^2001:0{0,3}0:/i.test(host) && !/^2002:/i.test(host);
  return true;
}
function isSafeRequestUrl(raw, allowedHost) {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return false;
    const host = u.hostname.toLowerCase().replace(/\\.$/, '');
    const root = String(allowedHost || '').toLowerCase().replace(/^\\*\\./, '').replace(/\\.$/, '');
    return Boolean(root) && (host === root || host.endsWith('.' + root)) && isPublicHost(host);
  } catch { return false; }
}`;

const DISCOVER_SCRIPT = `async ({ page }) => {
  const query = __QUERY__;
  const area = __AREA__;
  const searchUrl = 'https://www.google.com/search?q=' + encodeURIComponent(query + ' click and collect ' + area + ' South Africa');
  await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
  const candidates = await page.locator('a[href^="http"]').evaluateAll(anchors => anchors.map(a => ({
    url: a.href, title: (a.innerText || a.getAttribute('aria-label') || '').trim(),
    context: (a.parentElement?.parentElement?.innerText || '').trim().slice(0, 700)
  })).filter(x => x.title && x.url && !/google\\.|youtube\\.|facebook\\.|instagram\\.|tiktok\\.|wikipedia\\.|linkedin\\./i.test(new URL(x.url).hostname)).slice(0, 12));
  return { candidates, checkedAt: Date.now(), searchUrl };
}`;

const CATALOG_SCRIPT = `async ({ page }) => {
  const url = __URL__;
  const allowedHost = __HOST__;
  ${BROWSER_HOST_GUARD}
  await page.route('**/*', async route => {
    if (!isSafeRequestUrl(route.request().url(), allowedHost)) return route.abort();
    return route.continue();
  });
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 });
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
          out.push({ id: String(value.sku || value.productID || value.url || value.name).slice(0, 128), name: String(value.name).slice(0, 180), priceCents: Math.round(price * 100), available: true, currency: String(offer?.priceCurrency || '').toUpperCase() });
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

const CACHE_TTLS = Object.freeze({ discovery: 10 * 60, catalog: 60 });

async function cacheKey(kind, value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== 'function') return null;
  const bytes = new TextEncoder().encode(String(value || ''));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return `public-click-collect:v1:${kind}:${hash}`;
}

export class CloudflareBrowserRunBridge {
  constructor(env = {}) {
    this.browser = env.BROWSER || null;
    this.cache = env.CATALOG_CACHE_KV || null;
    this.inFlight = new Map();
  }

  async withSingleFlight(key, work) {
    const existing = this.inFlight.get(key);
    if (existing) return existing;
    const pending = Promise.resolve().then(work);
    this.inFlight.set(key, pending);
    try { return await pending; }
    finally { if (this.inFlight.get(key) === pending) this.inFlight.delete(key); }
  }

  async readCache(kind, identity, ttlSeconds) {
    if (!this.cache || typeof this.cache.get !== 'function') return null;
    try {
      const key = await cacheKey(kind, identity);
      if (!key) return null;
      const raw = await this.cache.get(key);
      if (!raw) return null;
      const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const checkedAt = Number(value?.checkedAt);
      if (!Number.isFinite(checkedAt) || checkedAt <= 0 ||
          Date.now() - checkedAt < 0 || Date.now() - checkedAt > ttlSeconds * 1000) return null;
      return value;
    } catch { return null; }
  }

  async writeCache(kind, identity, value, ttlSeconds) {
    if (!this.cache || typeof this.cache.put !== 'function') return;
    try {
      const key = await cacheKey(kind, identity);
      if (!key) return;
      await this.cache.put(key, JSON.stringify(value), { expirationTtl: ttlSeconds });
    } catch {
      // Cache outages must never block a customer request.
    }
  }

  isConfigured() { return Boolean(this.browser && typeof this.browser.script === 'function'); }

  async run(script, values = {}, allowedDomains = []) {
    if (!this.isConfigured() || typeof this.browser.acquire !== 'function') {
      return { ok: false, code: 'CLOUDFLARE_BROWSER_RUN_NOT_CONFIGURED' };
    }
    const code = script.replace(/__(QUERY|AREA|URL|HOST|HOSTS|BRAND)__/g, token => JSON.stringify(values[token.slice(2, -2).toLowerCase()] ?? ''));
    let session;
    try {
      // Guardrails are enforced by Browser Run before DNS/network access. The
      // in-page route check remains defence in depth, not the network boundary.
      session = await this.browser.acquire({
        keepAlive: 10000,
        guardrails: { allowedDomains }
      });
      if (!session?.sessionId) return { ok: false, code: 'BROWSER_SESSION_ACQUISITION_FAILED' };
      const response = await this.browser.script(code, {
        sessionId: session.sessionId,
        library: 'playwright',
        timeout: 20000
      });
      const body = await response.json().catch(() => ({}));
      return response.ok && body?.success === true
        ? { ok: true, result: body.result }
        : { ok: false, code: response.status === 429 ? 'BROWSER_RUN_LIMIT_REACHED' : 'BROWSER_RUN_FAILED' };
    } catch (error) {
      return { ok: false, code: 'BROWSER_RUN_FAILED', detail: String(error?.message || error).slice(0, 180) };
    } finally {
      if (session?.sessionId && typeof this.browser.closeSession === 'function') {
        try { await this.browser.closeSession(session.sessionId); } catch {}
      }
    }
  }

  async discoverBrand({ brandName, orderUrl, allowedHosts = [], area } = {}) {
    const target = String(orderUrl || '');
    let parsed;
    try { parsed = new URL(target); } catch { return { ok: false, code: 'UNSAFE_PUBLIC_URL' }; }
    const allowed = Array.isArray(allowedHosts) ? allowedHosts.map(x => String(x).toLowerCase()) : [];
    if (!isPublicHttps(target) || !allowed.some(root =>
      parsed.hostname.toLowerCase() === root || parsed.hostname.toLowerCase().endsWith('.' + root)
    )) return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    const script = `async ({ page }) => {
      const target = __URL__;
      await page.route('**/*', async route => {
        let requestUrl;
        try { requestUrl = new URL(route.request().url()); } catch { return route.abort(); }
        const host = requestUrl.hostname.toLowerCase();
        const roots = __HOSTS__;
        const permitted = requestUrl.protocol === 'https:' && !requestUrl.username && !requestUrl.password &&
          !requestUrl.port && roots.some(root => host === root || host.endsWith('.' + root));
        if (!permitted) return route.abort();
        return route.continue();
      });
      await page.goto(target, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const title = await page.title().catch(() => '');
      const body = await page.locator('body').innerText().catch(() => '');
      const links = await page.locator('a[href^="https://"]').evaluateAll(nodes =>
        nodes.map(a => ({ href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').trim() }))
          .filter(x => x.text).slice(0, 40)
      );
      const brand = __BRAND__;
      const identityText = (title + ' ' + body.slice(0, 5000)).toLowerCase();
      const brandVerified = identityText.includes(brand.toLowerCase());
      const orderingChannelVisible = /order|delivery|collection|menu|start.*order/i.test(title + ' ' + body.slice(0, 5000));
      return { title: title.slice(0, 160), url: page.url(), brandVerified, orderingChannelVisible,
        branch: null, links, checkedAt: Date.now() };
    }`;
    const result = await this.run(script, {
      url: target, hosts: JSON.stringify(allowed), brand: String(brandName || '')
    }, allowed.flatMap(host => [host, '*.' + host]));
    if (!result.ok) return result;
    const value = result.result || {};
    const finalUrl = String(value.url || '');
    if (!isPublicHttps(finalUrl)) return { ok: false, code: 'UNSAFE_PUBLIC_URL' };
    const finalHost = new URL(finalUrl).hostname.toLowerCase();
    if (!allowed.some(root => finalHost === root || finalHost.endsWith('.' + root))) {
      return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    }
    if (value.brandVerified !== true || value.orderingChannelVisible !== true) {
      return { ok: false, code: 'BRAND_OR_ORDERING_CHANNEL_NOT_VERIFIED' };
    }
    return { ok: true, channelUrl: finalUrl, branch: String(area || '').trim() || null,
      channelType: 'WEB', brandVerified: true, orderingChannelVisible: true,
      checkedAt: Number(value.checkedAt) || Date.now() };
  }

  async discover({ query, area }) {
    const identity = `${String(query || '').trim().toLowerCase()}|${String(area || '').trim().toLowerCase()}`;
    const cached = await this.readCache('discovery', identity, CACHE_TTLS.discovery);
    if (cached) return { ...cached, cacheHit: true };
    return this.withSingleFlight('discovery:' + identity, async () => {
      const secondLook = await this.readCache('discovery', identity, CACHE_TTLS.discovery);
      if (secondLook) return { ...secondLook, cacheHit: true };
      // Search-engine results are untrusted. Do not visit arbitrary result URLs
      // during discovery; require a human to select a candidate first. The
      // subsequent catalogue session is constrained to that selected hostname.
      const result = await this.run(DISCOVER_SCRIPT, { query, area }, ['google.com', '*.google.com']);
      if (!result.ok) return result;
      const candidates = (result.result?.candidates || []).filter(item => {
        try { return isPublicHttps(item.url); } catch { return false; }
      }).slice(0, 5);
      const response = { ok: true, needsHumanSelection: true, candidates, checkedAt: result.result?.checkedAt || Date.now() };
      await this.writeCache('discovery', identity, response, CACHE_TTLS.discovery);
      return { ...response, cacheHit: false };
    });
  }

  async catalog({ channelUrl, verifiedHost }) {
    if (!isPublicHttps(channelUrl)) return { ok: false, code: 'UNSAFE_PUBLIC_URL' };
    const host = new URL(channelUrl).hostname.toLowerCase();
    const allowed = String(verifiedHost || '').toLowerCase();
    if (!isRegistrablePublicHostname(allowed)) return { ok: false, code: 'UNSAFE_VERIFIED_HOST' };
    if (host !== allowed && !host.endsWith('.' + allowed)) return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    const normalizedUrl = new URL(channelUrl);
    const identity = `${allowed}|${normalizedUrl.toString()}`;
    const cached = await this.readCache('catalog', identity, CACHE_TTLS.catalog);
    if (cached) return { ...cached, cacheHit: true };
    return this.withSingleFlight('catalog:' + identity, async () => {
      const secondLook = await this.readCache('catalog', identity, CACHE_TTLS.catalog);
      if (secondLook) return { ...secondLook, cacheHit: true };
      // Browser Run enforces hostname allowlists before outbound navigation. Keep
      // the session restricted to the verified business host and its subdomains.
      const result = await this.run(CATALOG_SCRIPT, { url: channelUrl, host: allowed }, [allowed, '*.' + allowed]);
      if (!result.ok) return result;
      const items = Array.isArray(result.result?.items) ? result.result.items : [];
      const response = {
        ok: true,
        title: String(result.result?.title || '').slice(0, 160),
        url: String(result.result?.url || channelUrl),
        items: items.filter(item => item && typeof item.id === 'string' &&
          typeof item.name === 'string' && Number.isSafeInteger(item.priceCents) &&
          item.priceCents > 0 && item.available === true && item.currency === 'ZAR').slice(0, 80),
        checkedAt: Number(result.result?.checkedAt) || Date.now()
      };
      await this.writeCache('catalog', identity, response, CACHE_TTLS.catalog);
      return { ...response, cacheHit: false };
    });
  }

  async placeOrder() {
    return { ok: false, code: 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED' };
  }

  async status() {
    return { ok: false, code: 'ORDER_STATUS_FLOW_NOT_YET_VERIFIED' };
  }
}
