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


const discoveryWords = value => String(value || '').toLowerCase()
  .normalize('NFKD').replace(/[\\u0300-\\u036f]/g, '')
  .split(/[^a-z0-9]+/).filter(word => word.length > 1 &&
    !['the', 'and', 'for', 'near', 'click', 'collect', 'collection', 'pickup', 'delivery', 'south', 'africa'].includes(word));

export function rankPublicMerchantCandidates(candidates, query, area, limit = 5) {
  const queryWords = [...new Set(discoveryWords(query))];
  const areaWords = [...new Set(discoveryWords(area))];
  const seen = new Set();
  const ranked = [];
  for (const [index, candidate] of (Array.isArray(candidates) ? candidates : []).entries()) {
    let url;
    try {
      url = new URL(String(candidate?.url || ''));
      if (!isPublicHttps(url.toString())) continue;
    } catch { continue; }
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (/^(utm_.+|gclid|fbclid|yclid)$/i.test(key)) url.searchParams.delete(key);
    }
    const canonical = url.toString();
    // Search engines often return the same merchant page with www/non-www,
    // trailing-slash, reordered-query or tracking variants. Deduplicate those
    // variants without changing the actual URL shown for customer selection.
    const dedupeUrl = new URL(canonical);
    dedupeUrl.hostname = dedupeUrl.hostname.toLowerCase().replace(/^www\./, '');
    if (dedupeUrl.pathname.length > 1) dedupeUrl.pathname = dedupeUrl.pathname.replace(/\/+$/, '');
    dedupeUrl.searchParams.sort();
    const dedupeKey = dedupeUrl.origin + dedupeUrl.pathname + dedupeUrl.search;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    const haystack = discoveryWords([
      candidate?.title, url.hostname, url.pathname
    ].join(' '));
    const hay = new Set(haystack);
    const queryHits = queryWords.filter(word => hay.has(word)).length;
    const areaHits = areaWords.filter(word => hay.has(word)).length;
    const title = String(candidate?.title || '').toLowerCase();
    const phrase = String(query || '').trim().toLowerCase();
    const exactPhrase = phrase.length > 2 && title.includes(phrase) ? 8 : 0;
    // A search result must identify at least one meaningful part of the
    // requested merchant. Area-only or unrelated HTTPS results are not
    // useful candidates and must not occupy the customer's shortlist.
    if (!queryWords.length || queryHits === 0) continue;
    const score = exactPhrase + queryHits * 3 + areaHits * 2;
    ranked.push({ candidate: { ...candidate, url: canonical }, score, index });
  }
  ranked.sort((a, b) => b.score - a.score || a.index - b.index);
  return ranked.slice(0, Math.max(1, Math.min(5, Number(limit) || 5))).map(item => item.candidate);
}

const CACHE_TTLS = Object.freeze({ discovery: 10 * 60, catalog: 60 });

async function cacheKey(kind, value) {
  if (!globalThis.crypto?.subtle || typeof TextEncoder !== 'function') return null;
  const bytes = new TextEncoder().encode(String(value || ''));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  return `public-click-collect:v1:${kind}:${hash}`;
}

// Discovery reads search-result links only. It never opens retailer-controlled URLs.
const DISCOVER_SCRIPT = `async ({ page }) => {
  const query = __QUERY__;
  const area = __AREA__;
  const searchUrl = 'https://www.google.com/search?q=' + encodeURIComponent(query + ' click and collect ' + area + ' South Africa');
  await page.goto(searchUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
  const candidates = await page.locator('a[href^="https://"]').evaluateAll(anchors => anchors.map(anchor => ({
    url: anchor.href,
    title: (anchor.innerText || anchor.getAttribute('aria-label') || '').trim().slice(0, 180)
  })).filter(item => {
    if (!item.title || !item.url) return false;
    try {
      const host = new URL(item.url).hostname.toLowerCase();
      return !['google.com', 'www.google.com', 'youtube.com', 'www.youtube.com'].includes(host);
    } catch { return false; }
  }).slice(0, 30));
  return { candidates, checkedAt: Date.now(), searchUrl };
}`;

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

  isConfigured() { return Boolean(this.browser && typeof this.browser.acquire === 'function' && typeof this.browser.script === 'function'); }

  async run(script, values = {}, allowedDomains = []) {
    if (!this.isConfigured() || typeof this.browser.acquire !== 'function') {
      return { ok: false, code: 'CLOUDFLARE_BROWSER_RUN_NOT_CONFIGURED' };
    }
    const code = script.replace(/__(QUERY|AREA|URL|HOST|HOSTS|BRAND|BRANCH)__/g, token => JSON.stringify(values[token.slice(2, -2).toLowerCase()] ?? ''));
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
      const candidates = rankPublicMerchantCandidates(
        result.result?.candidates, query, area, 5
      );
      const response = { ok: true, needsHumanSelection: true, candidates, checkedAt: result.result?.checkedAt || Date.now() };
      await this.writeCache('discovery', identity, response, CACHE_TTLS.discovery);
      return { ...response, cacheHit: false };
    });
  }

  async catalog({ channelUrl, verifiedHost, allowedHosts = [], businessName = '', branch = '', area = '' } = {}) {
    let url;
    try { url = new URL(String(channelUrl || '')); } catch {
      return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    }
    const host = String(verifiedHost || url.hostname).toLowerCase().replace(/\.$/, '');
    if (!isPublicHttps(url.toString()) || !isRegistrablePublicHostname(host) ||
        !(url.hostname.toLowerCase() === host || url.hostname.toLowerCase().endsWith('.' + host)) ||
        (allowedHosts.length && !allowedHosts.some(allowed => host === allowed || host.endsWith('.' + allowed)))) {
      return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    }
    const identity = url.toString() + '|' + host + '|' + String(branch || '');
    const cached = await this.readCache('catalog', identity, CACHE_TTLS.catalog);
    if (cached) return { ...cached, cacheHit: true };
    return this.withSingleFlight('catalog:' + identity, async () => {
      const secondLook = await this.readCache('catalog', identity, CACHE_TTLS.catalog);
      if (secondLook) return { ...secondLook, cacheHit: true };
      const script = `async ({ page }) => {
        const requestedUrl = __URL__;
        const expectedHost = __HOST__;
        const expectedName = __BRAND__.toLowerCase();
        const normaliseLocality = value => String(value || '').normalize('NFKD')
          .replace(/[\\u0300-\\u036f]/g, '').toLowerCase()
          .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\\s+/g, ' ');
        // A combined "suburb, city" request is anchored to its most-specific
        // locality, consistent with the shared server-side locality matcher.
        const expectedArea = normaliseLocality(__AREA__.split(',')[0]);
        const expectedBranch = normaliseLocality(__BRANCH__);
        const containsLocality = (value, locality) => {
          const text = ' ' + normaliseLocality(value) + ' ';
          return Boolean(locality) && text.includes(' ' + locality + ' ');
        };
        await page.goto(requestedUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
        const finalUrl = new URL(page.url());
        if (finalUrl.protocol !== 'https:' ||
            !(finalUrl.hostname === expectedHost || finalUrl.hostname.endsWith('.' + expectedHost))) {
          return { ok: false, code: 'CUSTOMER_CHANNEL_REDIRECTED_OUTSIDE_VERIFIED_DOMAIN' };
        }
        const title = await page.title();
        const bodyText = await page.locator('body').innerText({ timeout: 8000 }).catch(() => '');
        const pageText = (title + ' ' + bodyText).toLowerCase();
        if (expectedName && !pageText.includes(expectedName)) {
          return { ok: false, code: 'BUSINESS_IDENTITY_NOT_VISIBLE_ON_ORDERING_PAGE' };
        }
        if (expectedArea && !containsLocality(pageText, expectedArea)) {
          return { ok: false, code: 'SELECTED_BRANCH_AREA_NOT_VISIBLE_ON_PAGE' };
        }
        if (!/(click\\s*(and|&)\\s*collect|collection|collect\\s*(in|at)|pick\\s*up)/i.test(bodyText)) {
          return { ok: false, code: 'CLICK_AND_COLLECT_NOT_VISIBLE_ON_PAGE' };
        }
        const blocks = await page.locator('script[type="application/ld+json"]').allTextContents().catch(() => []);
        const nodes = [];
        const locations = [];
        const walk = value => {
          if (!value || typeof value !== 'object') return;
          if (Array.isArray(value)) { for (const item of value) walk(item); return; }
          const type = Array.isArray(value['@type']) ? value['@type'] : [value['@type']];
          if (type.some(item => ['Product', 'MenuItem'].includes(String(item)))) nodes.push(value);
          if (type.some(item => ['LocalBusiness','Store','Pharmacy','Restaurant','GroceryStore','HardwareStore','ElectronicsStore','ClothingStore','Florist','PetStore','DepartmentStore'].includes(String(item)))) locations.push(value);
          if (value['@graph']) walk(value['@graph']);
          if (value.itemListElement) walk(value.itemListElement);
        };
        for (const block of blocks.slice(0, 30)) {
          try { walk(JSON.parse(block)); } catch {}
        }
        const normaliseAddress = address => {
          if (typeof address === 'string') return address.trim();
          if (!address || typeof address !== 'object') return '';
          return [address.streetAddress,address.addressLocality,address.addressRegion,address.postalCode,address.addressCountry]
            .filter(part => typeof part === 'string' && part.trim()).join(', ');
        };
        const branchRecords = locations.map(location => ({
          name: String(location.name || '').trim(),
          address: normaliseAddress(location.address),
          id: String(location.branchCode || location.identifier || location['@id'] || '').trim()
        })).filter(location => location.name && location.address);
        const matchedBranch = branchRecords.find(location =>
          (!expectedBranch || normaliseLocality(location.name) === expectedBranch) &&
          containsLocality(location.address, expectedArea)
        );
        if (!matchedBranch) return { ok: false, code: 'EXACT_BRANCH_ADDRESS_NOT_VERIFIED' };
        const items = [];
        const seen = new Set();
        for (const node of nodes) {
          const offers = Array.isArray(node.offers) ? node.offers[0] : node.offers;
          if (!offers || typeof offers !== 'object') continue;
          const currency = String(offers.priceCurrency || '').toUpperCase();
          const price = Number(offers.price);
          const name = String(node.name || '').trim();
          const availability = String(offers.availability || '').toLowerCase();
          const id = String(node.sku || node.productID || node['@id'] || node.url || name).trim();
          if (currency !== 'ZAR' || !Number.isFinite(price) || price <= 0 ||
              !name || !id || seen.has(id) || !/(instock|limitedavailability)/.test(availability)) continue;
          seen.add(id);
          items.push({ id, name, priceCents: Math.round(price * 100), available: true,
            category: String(node.category || 'General').slice(0, 80) });
          if (items.length >= 500) break;
        }
        return { ok: true, currency: 'ZAR', checkedAt: Date.now(), items,
          branchVerified: true,
          branch: { id: matchedBranch.id || null, name: matchedBranch.name, address: matchedBranch.address },
          evidence: { finalUrl: page.url(), title: title.slice(0, 180), collectionVisible: true,
            businessIdentityVisible: true, businessName: String(businessName || '').trim().slice(0, 160),
            businessEvidenceType: 'PUBLIC_PAGE_TITLE_AND_BODY_MATCH',
            branchVerified: true, branchName: matchedBranch.name.slice(0, 120),
            branchAddress: matchedBranch.address.slice(0, 240), branchEvidenceType: 'PUBLIC_JSON_LD_LOCAL_BUSINESS' } };
      }`;
      const result = await this.run(script, {
        url: url.toString(), host, brand: String(businessName || ''), branch: String(branch || ''), area: String(area || '')
      }, [host, '*.' + host]);
      if (!result.ok) return result;
      if (result.result?.ok !== true) return result.result || { ok: false, code: 'PUBLIC_CATALOGUE_NOT_VERIFIED' };
      const response = { ...result.result, cacheHit: false };
      await this.writeCache('catalog', identity, response, CACHE_TTLS.catalog);
      return response;
    });
  }

  /**
   * Opens a verified public retailer page for a customer to complete sensitive
   * steps (login, OTP, CAPTCHA, payment) in Cloudflare Live View. The caller
   * MUST persist sessionId against the authenticated user's active journey and
   * send liveViewUrl only to that same user. Both values are bearer-sensitive.
   */
  async startCustomerHandoff({ channelUrl, verifiedHost, allowedHosts = [] } = {}) {
    let url;
    try { url = new URL(String(channelUrl || '')); } catch {
      return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    }
    const host = String(verifiedHost || url.hostname).toLowerCase().replace(/\.$/, '');
    const hostAllowed = !allowedHosts.length ||
      allowedHosts.some(allowed => host === allowed || host.endsWith('.' + allowed));
    if (!isPublicHttps(url.toString()) || !isRegistrablePublicHostname(host) ||
        !(url.hostname.toLowerCase() === host || url.hostname.toLowerCase().endsWith('.' + host)) ||
        !hostAllowed) return { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' };
    if (!this.isConfigured() || typeof this.browser.acquire !== 'function' ||
        typeof this.browser.getLiveView !== 'function' ||
        typeof this.browser.devtools?.listTargets !== 'function') {
      return { ok: false, code: 'BROWSER_LIVE_VIEW_NOT_CONFIGURED' };
    }

    let session;
    try {
      session = await this.browser.acquire({
        keepAlive: 600000,
        targets: true,
        liveViewUrlExpiresInMs: 300000,
        guardrails: { allowedDomains: [host, '*.' + host] }
      });
      if (!session?.sessionId) return { ok: false, code: 'BROWSER_SESSION_ACQUISITION_FAILED' };
      const script = `async ({ page }) => {
        await page.goto(__URL__, { waitUntil: 'domcontentloaded', timeout: 20000 });
        const finalUrl = new URL(page.url());
        const expectedHost = __HOST__;
        if (finalUrl.protocol !== 'https:' ||
            !(finalUrl.hostname === expectedHost || finalUrl.hostname.endsWith('.' + expectedHost))) {
          return { ok: false, code: 'CUSTOMER_CHANNEL_REDIRECTED_OUTSIDE_VERIFIED_DOMAIN' };
        }
        return { ok: true, finalUrl: finalUrl.toString(), title: (await page.title()).slice(0, 180) };
      }`;
      const response = await this.browser.script(script, {
        sessionId: session.sessionId, library: 'playwright', timeout: 20000
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || body?.success !== true || body?.result?.ok !== true) {
        await this.browser.closeSession?.(session.sessionId).catch(() => {});
        return body?.result || { ok: false, code: 'CUSTOMER_HANDOFF_PAGE_NOT_VERIFIED' };
      }
      const targets = await this.browser.devtools.listTargets(session.sessionId, {
        liveViewUrlExpiresInMs: 300000
      });
      const target = (Array.isArray(targets) ? targets : []).find(item =>
        item?.type === 'page' && item?.url &&
        (() => { try { const u = new URL(item.url); return u.protocol === 'https:' &&
          (u.hostname === host || u.hostname.endsWith('.' + host)); } catch { return false; } })());
      const targetId = target?.id || target?.targetId;
      if (!targetId) {
        await this.browser.closeSession?.(session.sessionId).catch(() => {});
        return { ok: false, code: 'CUSTOMER_HANDOFF_TARGET_NOT_FOUND' };
      }
      const liveView = await this.browser.getLiveView(session.sessionId, {
        targetId, mode: 'tab', expiresInMs: 300000
      });
      let liveViewUrl;
      try {
        const parsed = new URL(String(liveView?.devtoolsFrontendUrl || ''));
        if (parsed.protocol !== 'https:' || parsed.hostname !== 'live.browser.run') throw new Error();
        liveViewUrl = parsed.toString();
      } catch {
        await this.browser.closeSession?.(session.sessionId).catch(() => {});
        return { ok: false, code: 'CUSTOMER_HANDOFF_LINK_NOT_VERIFIED' };
      }
      return {
        ok: true, sessionId: session.sessionId, targetId: String(targetId),
        liveViewUrl, finalUrl: body.result.finalUrl,
        title: String(body.result.title || '').slice(0, 180),
        expiresAt: Date.now() + 600000,
        liveViewExpiresAt: Date.now() + 300000,
        handoffRequired: true,
        customerMustCompleteSensitiveSteps: true
      };
    } catch {
      if (session?.sessionId) {
        try { await this.browser.closeSession?.(session.sessionId); } catch {}
      }
      return { ok: false, code: 'CUSTOMER_HANDOFF_UNAVAILABLE' };
    }
  }

  /**
   * Government-specific applicant handoff. This deliberately opens only
   * exact official portal hosts already recorded in the source-backed service
   * guides. The applicant completes authentication and all portal actions.
   * This method does not fill forms, upload files, sign declarations or submit.
   */
  async startGovernmentPortalHandoff({ destination, channelUrl } = {}) {
    const routes = Object.freeze({
      HOME_AFFAIRS: { host: 'myhomeaffairsonline.dha.gov.za', url: 'https://myhomeaffairsonline.dha.gov.za/' },
      SASSA: { host: 'services.sassa.gov.za', url: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home' },
      SARS: { host: 'www.sars.gov.za', url: 'https://www.sars.gov.za/' },
      CIPC: { host: 'www.cipc.co.za', url: 'https://www.cipc.co.za/' },
      CCMA: { host: 'www.ccma.org.za', url: 'https://www.ccma.org.za/' }
    });
    const key = String(destination || '').trim().toUpperCase();
    const route = routes[key];
    if (!route) return { ok: false, code: 'GOVERNMENT_PORTAL_ROUTE_NOT_ALLOWLISTED' };
    let requested;
    try { requested = new URL(String(channelUrl || route.url)); } catch {
      return { ok: false, code: 'GOVERNMENT_PORTAL_URL_INVALID' };
    }
    if (requested.protocol !== 'https:' || requested.username || requested.password ||
        requested.port || requested.hostname.toLowerCase() !== route.host ||
        requested.origin !== new URL(route.url).origin) {
      return { ok: false, code: 'GOVERNMENT_PORTAL_HOST_NOT_ALLOWLISTED' };
    }
    const handoff = await this.startCustomerHandoff({
      channelUrl: requested.toString(),
      verifiedHost: route.host,
      allowedHosts: [route.host]
    });
    if (!handoff.ok) return handoff;
    return {
      ...handoff,
      destination: key,
      handoffKind: 'APPLICANT_CONTROLLED_GOVERNMENT_PORTAL',
      applicantMustAuthenticate: true,
      applicantMustCompletePortalActions: true,
      applicantMustReviewAndSubmit: true,
      mraiSubmissionPerformed: false,
      mraiSubmissionStatus: 'NOT_SUBMITTED'
    };
  }

  async placeOrder() {
    return { ok: false, code: 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED' };
  }

  async status() {
    return { ok: false, code: 'ORDER_STATUS_FLOW_NOT_YET_VERIFIED' };
  }
}
