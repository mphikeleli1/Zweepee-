/**
 * Make feed health visible to the durable scheduler. Collectors intentionally
 * return structured failures so one provider cannot stop other feeds; the
 * scheduler must not record those outcomes as a successful refresh.
 */
export function assertEmploymentFeedResult(feedName, result) {
  if (!result || result.success !== true) {
    const status = String(result?.status || 'FEED_FAILED').slice(0, 100);
    const error = new Error(`EMPLOYMENT_FEED_${feedName}_${status}`);
    error.code = status;
    error.resultSummary = result;
    throw error;
  }
  if (Array.isArray(result.errors) && result.errors.length > 0) {
    const error = new Error(`EMPLOYMENT_FEED_${feedName}_PARTIAL_FAILURE_${result.errors.length}`);
    error.code = 'PARTIAL_FEED_FAILURE';
    error.resultSummary = result;
    throw error;
  }
  return result;
}

import { parseDpsaAnnexureText } from './dpsaVacancyParser.js';
/**
 * South African vacancy feed ingestion.
 * GovPosts RSS is an independent index of DPSA public-service circulars.
 * Feed entries are staged as UNVERIFIED; the original advert must be checked
 * before any vacancy can be shown as verified or used for applications.
 */
const FEEDS = [
  { name: 'GovPosts all-province RSS', url: 'https://govposts.co.za/feeds/jobs.xml' },
  { name: 'GovPosts DPSA circular RSS', url: 'https://govposts.co.za/feeds/circulars.xml' }
];
const clean = (value = '') => String(value)
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
  .replace(/\s+/g, ' ').trim();
const tag = (xml, name) => {
  const match = xml.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name + '>', 'i'));
  return match ? clean(match[1]) : '';
};
const MAX_ADZUNA_RESPONSE_BYTES = 2 * 1024 * 1024;

async function readTextLimited(response, maxBytes = 1024 * 1024) {
  const declared = Number(response?.headers?.get?.('content-length') || 0);
  if (declared > maxBytes) {
    try { await response.body?.cancel?.(); } catch {}
    throw new Error('Provider response exceeded the 1 MiB safety limit');
  }
  if (!response?.body?.getReader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) throw new Error('Provider response exceeded the 1 MiB safety limit');
    return text;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new Error('Provider response exceeded the 1 MiB safety limit');
      }
      chunks.push(value);
    }
  } catch (error) {
    try { await reader.cancel(); } catch {}
    throw error;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

async function readJsonLimited(response, maxBytes = MAX_ADZUNA_RESPONSE_BYTES) {
  const declared = Number(response?.headers?.get?.('content-length') || 0);
  if (declared > maxBytes) {
    try { await response.body?.cancel?.(); } catch {}
    throw new Error('Provider response exceeded the 2 MiB safety limit');
  }
  let raw;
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
          try { await reader.cancel(); } catch {}
          throw new Error('Provider response exceeded the 2 MiB safety limit');
        }
        chunks.push(value);
      }
    } catch (error) {
      try { await reader.cancel(); } catch {}
      throw error;
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } else if (typeof response?.text !== 'function' && typeof response?.json === 'function') {
    // Lightweight test doubles may expose only json(); real Fetch responses use the bounded stream path.
    return response.json();
  } else {
    raw = await response.text();
    if (new TextEncoder().encode(raw).byteLength > maxBytes) {
      throw new Error('Provider response exceeded the 2 MiB safety limit');
    }
  }
  return JSON.parse(raw);
}

const stableId = (value) => 'govposts_' + Array.from(String(value)).reduce((h, c) => ((h * 31) + c.charCodeAt(0)) >>> 0, 2166136261).toString(36);

export class SouthAfricanVacancyFeed {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; }

  async collect(db, { commercialPermission = false } = {}) {
    if (!commercialPermission) return { success: false, status: 'SOURCE_PERMISSION_REQUIRED', fetched: 0, staged: 0 };
    if (!db) return { success: false, status: 'DECLARED_GAP', fetched: 0, staged: 0 };
    const summary = { success: true, feeds: 0, fetched: 0, staged: 0, skipped: 0, errors: [] };
    for (const feed of FEEDS) {
      try {
        const response = await this.fetch(feed.url, {
          headers: { 'Accept': 'application/rss+xml, application/xml, text/xml' },
          cf: { cacheTtl: 900, cacheEverything: true }
        });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        const xml = await readTextLimited(response);
        if (!/<(?:rss|feed)(?:\s|>)/i.test(xml)) throw new Error('Response was not an RSS/Atom feed');
        const entries = [
          ...[...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(m => m[1]),
          ...[...xml.matchAll(/<entry(?:\s[^>]*)?>([\s\S]*?)<\/entry>/gi)].map(m => m[1])
        ];
        for (const item of entries) {
          const title = tag(item, 'title');
          const atomLink = item.match(/<link\b[^>]*\bhref=["']([^"']+)["'][^>]*\/?\s*>/i)?.[1] || '';
          const link = tag(item, 'link') || tag(item, 'guid') || atomLink;
          const description = tag(item, 'description') || tag(item, 'summary') || tag(item, 'content');
          const published = tag(item, 'pubDate') || tag(item, 'published') || tag(item, 'updated');
          const postedAt = published ? Date.parse(published) : Date.now();
          if (!title || !link || !/^https:\/\//i.test(link)) { summary.skipped++; continue; }
          const id = stableId(link);
          const result = await db.prepare(`
            INSERT INTO employment_vacancies (
              vacancy_id, employer_id, title, company_name, location, description,
              application_url, application_method, source_name, source_reference,
              source_verified, posted_at, expires_at, status, raw_json, created_at, updated_at
            ) VALUES (?, NULL, ?, ?, ?, ?, ?, 'EXTERNAL_LINK', ?, ?, 0, ?, NULL, 'PENDING_REVIEW', ?, ?, ?)
            ON CONFLICT(vacancy_id) DO UPDATE SET
              title=excluded.title, description=excluded.description,
              source_reference=excluded.source_reference, raw_json=excluded.raw_json,
              updated_at=excluded.updated_at
          `).bind(
            id, title.slice(0, 300), 'Public Service vacancy — verify department',
            'South Africa (location to be confirmed)', description.slice(0, 6000),
            link, feed.name + ' — UNVERIFIED', link, Number.isFinite(postedAt) ? postedAt : Date.now(),
            JSON.stringify({ feed: feed.url, originalLink: link, published, verification: 'PENDING_HUMAN_SOURCE_CHECK' }),
            Date.now(), Date.now()
          ).run();
          summary.fetched++;
          summary.staged += Number(result.meta?.changes || 0);
        }
        summary.feeds++;
      } catch (error) {
        summary.errors.push({ feed: feed.name, error: String(error?.message || error).slice(0, 200) });
      }
    }
    return summary;
  }
}


/**
 * Live Adzuna South Africa feed.
 * Only runs when credentials AND explicit commercial permission are configured.
 * Provider-returned ads are source-verified, but still expire and are rechecked
 * at application approval time. Adzuna attribution is retained in source_name.
 */
export class AdzunaSouthAfricaFeed {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; }

  async collect(db, {
    appId,
    appKey,
    commercialPermission = false,
    searchTerms = ['jobs'],
    where = 'South Africa',
    maxTerms = 5
  } = {}) {
    if (!commercialPermission) return { success: false, status: 'SOURCE_PERMISSION_REQUIRED', fetched: 0, stored: 0 };
    if (!appId || !appKey) return { success: false, status: 'CREDENTIALS_REQUIRED', fetched: 0, stored: 0 };
    if (!db) return { success: false, status: 'DECLARED_GAP', fetched: 0, stored: 0 };

    const terms = [...new Set((Array.isArray(searchTerms) ? searchTerms : ['jobs'])
      .map((term) => String(term || '').trim()).filter(Boolean))]
      .slice(0, Math.max(1, Math.min(5, Number.isFinite(Number(maxTerms)) ? Number(maxTerms) : 5)));
    const summary = { success: true, provider: 'ADZUNA_ZA', fetched: 0, stored: 0, skipped: 0, errors: [] };
    const seenVacancies = new Set();

    // Fetch independent search terms concurrently so five slow provider
    // requests do not add five sequential 12-second waits. Keep D1 writes
    // below sequential to avoid unnecessary write contention.
    const providerResults = await Promise.all(terms.map(async (term) => {
      try {
        const url = new URL('https://api.adzuna.com/v1/api/jobs/za/search/1');
        url.searchParams.set('app_id', appId);
        url.searchParams.set('app_key', appKey);
        url.searchParams.set('what', term);
        url.searchParams.set('where', where);
        url.searchParams.set('results_per_page', '25');
        url.searchParams.set('max_days_old', '30');
        url.searchParams.set('content-type', 'application/json');

        const response = await this.fetch(url.toString(), {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new Error('Adzuna HTTP ' + response.status);
        const payload = await readJsonLimited(response);
        // A provider error/schema change is not a successful empty search.
        if (!payload || !Array.isArray(payload.results)) {
          throw new Error('Adzuna response did not contain a results array');
        }
        return { term, payload };
      } catch (error) {
        return { term, error };
      }
    }));

    for (const { term, payload, error } of providerResults) {
      try {
        if (error) throw error;
        const ads = payload.results;
        for (const ad of ads) {
          const title = String(ad?.title || '').trim();
          const company = String(ad?.company?.display_name || '').trim();
          const location = String(ad?.location?.display_name || '').trim();
          const link = String(ad?.redirect_url || '').trim();
          const sourceId = String(ad?.id || '').trim();
          const postedAt = ad?.created ? Date.parse(ad.created) : NaN;
          const now = Date.now();
          // Never refresh a vacancy's 30-day lifetime using a missing, invalid,
          // stale, or implausibly future provider timestamp.
          if (!Number.isFinite(postedAt) || postedAt > now + 24 * 60 * 60 * 1000 ||
              postedAt < now - 30 * 86400000 || postedAt + 30 * 86400000 <= now) {
            summary.skipped++;
            continue;
          }
          if (!title || !company || !location || !sourceId || !/^https:\/\//i.test(link)) {
            summary.skipped++;
            continue;
          }
          // Never rewrite provider IDs: sanitising can collapse different jobs
          // onto one primary key and silently overwrite a real vacancy.
          if (!/^[a-z0-9_-]{1,100}$/i.test(sourceId)) {
            summary.skipped++;
            continue;
          }
          const vacancyId = 'adzuna_za_' + sourceId;
          if (seenVacancies.has(vacancyId)) { summary.skipped++; continue; }
          seenVacancies.add(vacancyId);
          const expiresAt = postedAt + (30 * 86400000);
          const salaryMinCents = Number.isFinite(Number(ad?.salary_min)) && ad.salary_min != null
            ? Math.round(Number(ad.salary_min) * 100) : null;
          const salaryMaxCents = Number.isFinite(Number(ad?.salary_max)) && ad.salary_max != null
            ? Math.round(Number(ad.salary_max) * 100) : null;

          const saved = await db.prepare(`
            INSERT INTO employment_vacancies (
              vacancy_id, employer_id, title, company_name, location, description,
              salary_min_cents, salary_max_cents, application_url, application_method,
              source_name, source_reference, source_verified, posted_at, expires_at,
              status, raw_json, created_at, updated_at
            ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, 'EXTERNAL_LINK', 'Adzuna', ?, 1, ?, ?, 'ACTIVE', ?, ?, ?)
            ON CONFLICT(vacancy_id) DO UPDATE SET
              title=excluded.title, company_name=excluded.company_name,
              location=excluded.location, description=excluded.description,
              salary_min_cents=excluded.salary_min_cents, salary_max_cents=excluded.salary_max_cents,
              application_url=excluded.application_url, source_name=excluded.source_name,
              source_reference=excluded.source_reference, source_verified=1,
              posted_at=excluded.posted_at, expires_at=excluded.expires_at,
              status='ACTIVE', raw_json=excluded.raw_json, updated_at=excluded.updated_at
          `).bind(
            vacancyId, title.slice(0, 300), company.slice(0, 200), location.slice(0, 200),
            String(ad.description || ad.description_snippet || '').slice(0, 6000),
            salaryMinCents, salaryMaxCents, link, sourceId,
            postedAt, expiresAt,
            JSON.stringify({
              provider: 'Adzuna',
              searchTerm: term,
              category: ad.category?.label || null,
              contractType: ad.contract_type || null,
              contractTime: ad.contract_time || null,
              // Adzuna's contract_type is an explicit employment-type field.
              // Do not infer work setting, work eligibility or credentials from prose.
              requirements: ['permanent', 'contract'].includes(String(ad.contract_type || '').toLowerCase())
                ? { allowedWorkTypes: [String(ad.contract_type).toLowerCase()] }
                : {}
            }),
            Date.now(), Date.now()
          ).run();
          summary.fetched++;
          summary.stored += Number(saved.meta?.changes || 0);
        }
      } catch (error) {
        summary.errors.push({ searchTerm: term, error: String(error?.message || error).slice(0, 180) });
      }
    }
    return summary;
  }
}


/**
 * Public Lever job-board feed. Public postings are read directly from the
 * employer's published Lever board; submission still requires employer API
 * authorisation. Configure LEVER_JOB_SITES as "slug:Employer Name".
 */
export class LeverPublicVacancyFeed {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; }

  async collect(db, { sites = [] } = {}) {
    if (!db) return { success: false, status: 'DECLARED_GAP', fetched: 0, stored: 0 };
    const configured = (Array.isArray(sites) ? sites : [])
      .map((entry) => {
        const [slug, ...labelParts] = String(entry || '').split(':');
        return { slug: slug.trim(), companyName: labelParts.join(':').trim() || slug.trim() };
      })
      .filter((entry) => /^[a-z0-9-]{2,80}$/i.test(entry.slug))
      .slice(0, 50);
    if (!configured.length) return { success: false, status: 'SITE_CONFIGURATION_REQUIRED', fetched: 0, stored: 0 };

    const summary = { success: true, provider: 'LEVER_PUBLIC_POSTINGS', sites: 0, fetched: 0, stored: 0, skipped: 0, errors: [] };
    for (const site of configured) {
      try {
        const sourceLink = await db.prepare(`
          SELECT l.employer_id, e.company_name
          FROM employment_employer_source_links l
          JOIN employment_employers e ON e.employer_id = l.employer_id
          WHERE l.provider = 'LEVER' AND l.source_account_id = ? AND l.active = 1
            AND e.active = 1 AND e.company_verified_at IS NOT NULL
            AND e.representative_verified_at IS NOT NULL
          LIMIT 1
        `).bind(site.slug.toLowerCase()).first();
        let employerRegistered = Boolean(sourceLink);
        const employerId = sourceLink?.employer_id || 'lever_' + site.slug.toLowerCase();
        const employerName = sourceLink?.company_name || site.companyName;
        const url = new URL('https://api.lever.co/v0/postings/' + encodeURIComponent(site.slug));
        url.searchParams.set('mode', 'json');
        const response = await this.fetch(url.toString(), {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          // Lever postings are public and contain no credentials; short edge caching
          // reduces repeat origin requests during retries without delaying the
          // six-hour scheduled refresh materially.
          cf: { cacheTtl: 900, cacheEverything: true },
          signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new Error('Lever public postings HTTP ' + response.status);
        const payload = await readJsonLimited(response);
        if (!Array.isArray(payload)) throw new Error('Lever public postings response was not an array');
        // An empty board response is ambiguous (provider outage, transient bad snapshot,
        // or genuinely no jobs). Never interpret it as proof that every saved job
        // was withdrawn; that could mass-close a whole employer's active listings.
        const syncStartedAt = Date.now();
        // Reconcile removals only when every returned record was structurally usable.
        // A partial/malformed provider snapshot must never close jobs we could not inspect.
        let snapshotReliable = payload.length > 0;

        for (const posting of payload) {
          const postingId = String(posting?.id || '').trim();
          const title = String(posting?.text || '').trim();
          const location = String(posting?.categories?.location || '').trim();
          const hostedUrl = String(posting?.hostedUrl || '').trim();
          const applyUrl = String(posting?.applyUrl || '').trim();
          let validHosted = false;
          let validApply = false;
          try {
            const hosted = new URL(hostedUrl);
            const hostedPath = hosted.pathname.endsWith('/') ? hosted.pathname.slice(0, -1) : hosted.pathname;
            validHosted = hosted.protocol === 'https:' &&
              ['jobs.lever.co', 'jobs.eu.lever.co'].includes(hosted.hostname) &&
              hosted.username === '' && hosted.password === '' && hosted.port === '' &&
              hostedPath === '/' + site.slug + '/' + postingId;
          } catch {}
          try {
            const apply = new URL(applyUrl);
            const applyPath = apply.pathname.endsWith('/') ? apply.pathname.slice(0, -1) : apply.pathname;
            validApply = apply.protocol === 'https:' &&
              ['jobs.lever.co', 'jobs.eu.lever.co'].includes(apply.hostname) &&
              apply.username === '' && apply.password === '' && apply.port === '' &&
              applyPath === '/' + site.slug + '/' + postingId + '/apply';
          } catch {}
          // Keep provider IDs lossless: sanitising distinct IDs can collapse them
          // onto the same D1 vacancy key and overwrite the wrong employer posting.
          const validPostingId = /^[a-z0-9_-]{1,100}$/i.test(postingId);
          if (!validPostingId || !title || !location || !validHosted || !validApply) {
            snapshotReliable = false;
            summary.skipped++;
            continue;
          }
          // A known non-published state is evidence the posting is no longer live.
          if (posting?.state && String(posting.state).toLowerCase() !== 'published') {
            summary.skipped++;
            continue;
          }

          const createdAt = Number(posting.createdAt);
          const now = Date.now();
          // Do not invent a posting date: that could make an undated old job
          // appear newly published and eligible for candidate applications.
          if (!Number.isFinite(createdAt) || createdAt <= 0 || createdAt > now + 86400000) {
            snapshotReliable = false;
            summary.skipped++;
            continue;
          }
          const postedAt = createdAt;
          const hasClosingAt = posting.closingAt != null && posting.closingAt !== '';
          const closingAt = hasClosingAt ? Number(posting.closingAt) : null;
          if (hasClosingAt && (!Number.isFinite(closingAt) || closingAt <= 0)) {
            snapshotReliable = false;
            summary.skipped++;
            continue;
          }
          const expiresAt = hasClosingAt ? closingAt : null;
          if (expiresAt && expiresAt <= now) { summary.skipped++; continue; }

          const salary = posting.salaryRange || {};
          const currency = String(salary.currency || '').toUpperCase();
          const salaryMinCents = currency === 'ZAR' && salary.min != null && Number.isFinite(Number(salary.min))
            ? Math.round(Number(salary.min) * 100) : null;
          const salaryMaxCents = currency === 'ZAR' && salary.max != null && Number.isFinite(Number(salary.max))
            ? Math.round(Number(salary.max) * 100) : null;
          const description = String(posting.descriptionPlain || posting.description || '')
            .replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 6000);
          const vacancyId = 'lever_' + site.slug.toLowerCase() + '_' + postingId;
          if (!employerRegistered) {
            const timestamp = Date.now();
            await db.prepare("INSERT INTO employment_employers (employer_id, company_name, source_name, source_reference, verified_at, roles_json, locations_json, active, created_at, updated_at) VALUES (?, ?, 'Lever public job board', ?, NULL, '[]', '[]', 1, ?, ?) ON CONFLICT(employer_id) DO UPDATE SET company_name=CASE WHEN employment_employers.company_verified_at IS NULL THEN excluded.company_name ELSE employment_employers.company_name END, source_reference=excluded.source_reference, active=1, updated_at=excluded.updated_at")
              .bind(employerId, site.companyName.slice(0, 200), 'https://jobs.lever.co/' + site.slug, timestamp, timestamp).run();
            employerRegistered = true;
          }
          const raw = {
            lever: { provider: 'LEVER', postingId, jobUrl: hostedUrl, site: site.slug, employerId },
            source: 'https://api.lever.co/v0/postings/' + encodeURIComponent(site.slug),
            workplaceType: posting.workplaceType || null,
            commitment: posting.categories?.commitment || null,
            department: posting.categories?.department || null,
            team: posting.categories?.team || null
          };
          const sql = [
            'INSERT INTO employment_vacancies (',
            'vacancy_id, employer_id, title, company_name, location, description,',
            'salary_min_cents, salary_max_cents, application_url, application_method,',
            'source_name, source_reference, source_verified, posted_at, expires_at,',
            'status, raw_json, created_at, updated_at',
            ") VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'LEVER_API', ?, ?, 1, ?, ?, 'ACTIVE', ?, ?, ?)",
            'ON CONFLICT(vacancy_id) DO UPDATE SET',
            'title=excluded.title, company_name=excluded.company_name,',
            'location=excluded.location, description=excluded.description,',
            'salary_min_cents=excluded.salary_min_cents, salary_max_cents=excluded.salary_max_cents,',
            'application_url=excluded.application_url, application_method=excluded.application_method,',
            'source_name=excluded.source_name, source_reference=excluded.source_reference,',
            'employer_id=excluded.employer_id, source_verified=1, posted_at=excluded.posted_at, expires_at=excluded.expires_at,',
            "status='ACTIVE', raw_json=excluded.raw_json, updated_at=excluded.updated_at"
          ].join('\n');
          const saved = await db.prepare(sql).bind(
            vacancyId, employerId, title.slice(0, 300), employerName.slice(0, 200), location.slice(0, 200),
            description, salaryMinCents, salaryMaxCents, applyUrl,
            'Lever public job board — ' + site.slug, hostedUrl,
            postedAt, expiresAt, JSON.stringify(raw), Date.now(), Date.now()
          ).run();
          summary.fetched++;
          summary.stored += Number(saved.meta?.changes || 0);
        }
        // Only reconcile removals after a non-empty, structurally complete snapshot.
        // Empty or partially malformed snapshots are not safe evidence of job removal.
        if (snapshotReliable) {
          await db.prepare(`
            UPDATE employment_vacancies
            SET status = 'CLOSED', updated_at = ?
            WHERE source_name = ? AND status = 'ACTIVE' AND updated_at < ?
          `).bind(Date.now(), 'Lever public job board — ' + site.slug, syncStartedAt).run();
        }
        summary.sites++;
      } catch (error) {
        summary.errors.push({ site: site.slug, error: String(error?.message || error).slice(0, 180) });
      }
    }
    return summary;
  }
}

/**
 * Public Greenhouse Job Board API. Only explicitly configured public board
 * tokens are polled. This is read-only discovery; applications remain on the
 * employer's hosted application page unless a separate authorised adapter exists.
 * Configure GREENHOUSE_JOB_BOARDS as "token:Employer Name".
 */
export class GreenhousePublicVacancyFeed {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; }

  async collect(db, { boards = [] } = {}) {
    if (!db) return { success: false, status: 'DECLARED_GAP', boards: 0, fetched: 0, stored: 0 };
    const configured = (Array.isArray(boards) ? boards : []).map((entry) => {
      const [token, ...labelParts] = String(entry || '').split(':');
      return { token: token.trim(), companyName: labelParts.join(':').trim() || token.trim() };
    }).filter((entry) => /^[a-z0-9_-]{2,80}$/i.test(entry.token)).slice(0, 50);
    if (!configured.length) return { success: false, status: 'BOARD_CONFIGURATION_REQUIRED', boards: 0, fetched: 0, stored: 0 };

    const summary = { success: true, provider: 'GREENHOUSE_PUBLIC_JOB_BOARD', boards: 0, fetched: 0, stored: 0, skipped: 0, errors: [] };
    for (const board of configured) {
      try {
        const url = new URL('https://boards-api.greenhouse.io/v1/boards/' + encodeURIComponent(board.token) + '/jobs');
        url.searchParams.set('content', 'true');
        const response = await this.fetch(url.toString(), {
          headers: { Accept: 'application/json' },
          redirect: 'error',
          cf: { cacheTtl: 900, cacheEverything: true },
          signal: AbortSignal.timeout(12000)
        });
        if (!response.ok) throw new Error('Greenhouse public job board HTTP ' + response.status);
        const payload = await readJsonLimited(response);
        if (!payload || !Array.isArray(payload.jobs)) throw new Error('Greenhouse response did not contain a jobs array');
        const syncStartedAt = Date.now();
        // Empty or partially malformed snapshots are not safe evidence that all
        // previously ingested vacancies have been withdrawn.
        let snapshotReliable = payload.jobs.length > 0;

        for (const job of payload.jobs) {
          const jobId = String(job?.id ?? '').trim();
          const title = String(job?.title || '').trim();
          const location = String(job?.location?.name || '').trim();
          const applicationUrl = String(job?.absolute_url || '').trim();
          const updatedAt = Date.parse(job?.updated_at || '');
          let validUrl = false;
          try {
            const parsed = new URL(applicationUrl);
            validUrl = parsed.protocol === 'https:' && parsed.username === '' &&
              parsed.password === '' && parsed.port === '';
          } catch {}
          if (!/^[a-z0-9_-]{1,100}$/i.test(jobId) || !title || !location ||
              !validUrl || !Number.isFinite(updatedAt) || updatedAt <= 0 ||
              updatedAt > Date.now() + 86400000) {
            snapshotReliable = false;
            summary.skipped++;
            continue;
          }
          const description = String(job?.content || '')
            .replace(/<[^>]*>/g, ' ').replace(/&nbsp;/gi, ' ')
            .replace(/&amp;/gi, '&').replace(/&lt;/gi, '<')
            .replace(/&gt;/gi, '>').replace(/&quot;/gi, '"')
            .replace(/&#39;/gi, "'").replace(/\s+/g, ' ').trim().slice(0, 7000);
          const vacancyId = 'greenhouse_' + board.token.toLowerCase() + '_' + jobId;
          const raw = {
            greenhouse: {
              provider: 'GREENHOUSE',
              boardToken: board.token,
              jobId,
              department: Array.isArray(job.departments) ? job.departments.map((item) => item?.name).filter(Boolean) : [],
              offices: Array.isArray(job.offices) ? job.offices.map((item) => item?.name).filter(Boolean) : [],
              language: job.language || null,
              requisitionId: job.requisition_id || null
            },
            source: 'https://boards-api.greenhouse.io/v1/boards/' + encodeURIComponent(board.token) + '/jobs'
          };
          const saved = await db.prepare(`
            INSERT INTO employment_vacancies (
              vacancy_id, employer_id, title, company_name, location, description,
              salary_min_cents, salary_max_cents, application_url, application_method,
              source_name, source_reference, source_verified, posted_at, expires_at,
              status, raw_json, created_at, updated_at
            ) VALUES (?, NULL, ?, ?, ?, ?, NULL, NULL, ?, 'EXTERNAL_LINK',
              ?, ?, 1, ?, NULL, 'ACTIVE', ?, ?, ?)
            ON CONFLICT(vacancy_id) DO UPDATE SET
              title=excluded.title, company_name=excluded.company_name,
              location=excluded.location, description=excluded.description,
              application_url=excluded.application_url, application_method=excluded.application_method,
              source_name=excluded.source_name, source_reference=excluded.source_reference,
              source_verified=1, posted_at=excluded.posted_at, expires_at=NULL,
              status='ACTIVE', raw_json=excluded.raw_json, updated_at=excluded.updated_at
          `).bind(
            vacancyId, title.slice(0, 300), board.companyName.slice(0, 200),
            location.slice(0, 200), description, applicationUrl,
            'Greenhouse public job board — ' + board.token, applicationUrl,
            updatedAt, JSON.stringify(raw), Date.now(), Date.now()
          ).run();
          summary.fetched++;
          summary.stored += Number(saved.meta?.changes || 0);
        }
        if (snapshotReliable) {
          await db.prepare(`
            UPDATE employment_vacancies
            SET status='CLOSED', updated_at=?
            WHERE source_name=? AND status='ACTIVE' AND updated_at<?
          `).bind(Date.now(), 'Greenhouse public job board — ' + board.token, syncStartedAt).run();
        }
        summary.boards++;
      } catch (error) {
        summary.errors.push({ board: board.token, error: String(error?.message || error).slice(0, 180) });
      }
    }
    return summary;
  }
}



/**
 * Select a bounded Adzuna query batch without starving configured discovery
 * terms when there are many candidate target roles. The configured cursor is
 * persisted by the scheduled worker so every approved term gets a turn.
 */
export function selectAdzunaSearchTerms(seekerTerms = [], configuredTerms = [], configuredCursor = 0) {
  const unique = (values) => [...new Set((Array.isArray(values) ? values : [])
    .map((value) => String(value || '').trim()).filter(Boolean))];
  const seekers = unique(seekerTerms);
  const configured = unique(configuredTerms);
  const selected = seekers.slice(0, configured.length ? 4 : 5);
  const start = configured.length ? ((Math.max(0, Math.trunc(Number(configuredCursor) || 0)) % configured.length)) : 0;
  let used = 0;
  let added = 0;
  const slots = Math.max(0, 5 - selected.length);
  for (let offset = 0; offset < configured.length && added < slots; offset++) {
    const term = configured[(start + offset) % configured.length];
    used = offset + 1;
    if (!selected.includes(term)) {
      selected.push(term);
      added++;
    }
  }
  for (const term of seekers.slice(selected.filter((value) => seekers.includes(value)).length)) {
    if (selected.length >= 5) break;
    if (!selected.includes(term)) selected.push(term);
  }
  if (!selected.length) selected.push('jobs');
  return {
    terms: selected.slice(0, 5),
    nextConfiguredCursor: configured.length ? (start + Math.max(1, used)) % configured.length : 0
  };
}


const DPSA_INDEX_URL = 'https://www.dpsa.gov.za/newsroom/psvc/';
const DPSA_HOST = 'www.dpsa.gov.za';
const dpsaStableId = (value) => 'dpsa_' + Array.from(String(value)).reduce((h, c) => ((h * 33) ^ c.charCodeAt(0)) >>> 0, 5381).toString(36);
const decodeHtmlAttribute = (value = '') => String(value)
  .replace(/&amp;/g, '&').replace(/&#038;/g, '&')
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();

function officialDpsaUrl(value, base = DPSA_INDEX_URL) {
  try {
    const url = new URL(decodeHtmlAttribute(value), base);
    if (url.protocol !== 'https:' || url.hostname !== DPSA_HOST) return null;
    if (!url.pathname.startsWith('/dpsa2g/documents/vacancies/')) return null;
    if (!/\.pdf$/i.test(url.pathname)) return null;
    url.hash = '';
    return url.toString();
  } catch { return null; }
}

function extractDpsaLinks(html, baseUrl) {
  const links = [];
  for (const match of String(html || '').matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = decodeHtmlAttribute(match[1]);
    const label = clean(match[2]).slice(0, 180);
    let url;
    try {
      url = new URL(href, baseUrl);
    } catch { continue; }
    if (url.protocol !== 'https:' || url.hostname !== DPSA_HOST) continue;
    links.push({ url: url.toString(), label });
  }
  return links;
}

/**
 * Discovers official DPSA circular PDFs and department/province annexures.
 * This is a document index only: PDFs are not converted into vacancy records
 * until a supported extraction and advert-level validation stage exists.
 */
export class OfficialDpsaDocumentFeed {
  constructor(fetchImpl = fetch) { this.fetch = fetchImpl; }

  async collect(kv, { maxCirculars = 3, maxDocuments = 120 } = {}) {
    if (!kv?.put) return { success: false, status: 'KV_UNAVAILABLE', circulars: 0, documents: 0, errors: [] };
    const summary = { success: true, circulars: 0, documents: 0, skipped: 0, errors: [] };
    try {
      const response = await this.fetch(DPSA_INDEX_URL, {
        headers: { Accept: 'text/html' },
        cf: { cacheTtl: 300, cacheEverything: true }
      });
      if (!response.ok) throw new Error('DPSA index HTTP ' + response.status);
      const html = await readTextLimited(response, 1024 * 1024);
      const circularPages = extractDpsaLinks(html, DPSA_INDEX_URL)
        .filter((link) => /\/newsroom\/psvc\/circular-\d+-of-\d{4}\/?$/i.test(new URL(link.url).pathname))
        .slice(0, Math.max(1, Math.min(5, Number(maxCirculars) || 3)));

      for (const page of circularPages) {
        try {
          const pageResponse = await this.fetch(page.url, {
            headers: { Accept: 'text/html' },
            cf: { cacheTtl: 300, cacheEverything: true }
          });
          if (!pageResponse.ok) throw new Error('Circular page HTTP ' + pageResponse.status);
          const pageHtml = await readTextLimited(pageResponse, 1024 * 1024);
          const pageTitle = clean(pageHtml.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || page.label);
          const circularMatch = page.url.match(/circular-(\d+)-of-(\d{4})/i);
          const postingDate = clean(pageHtml.match(/Posting Date:\s*([^<\n]+)/i)?.[1] || '');
          const circularId = circularMatch ? circularMatch[1] + '-' + circularMatch[2] : dpsaStableId(page.url);
          const docs = extractDpsaLinks(pageHtml, page.url)
            .map((link) => ({ ...link, pdfUrl: officialDpsaUrl(link.url, page.url) }))
            .filter((link) => link.pdfUrl)
            .slice(0, Math.max(1, maxDocuments - summary.documents));

          for (const doc of docs) {
            const isFullCircular = /full document|circular\s*\d+/i.test(doc.label);
            const record = {
              documentId: dpsaStableId(doc.pdfUrl),
              source: 'OFFICIAL_DPSA',
              circular: circularId,
              circularTitle: pageTitle,
              postingDate,
              documentType: isFullCircular ? 'FULL_CIRCULAR' : 'DEPARTMENT_ANNEXURE',
              departmentOrProvince: isFullCircular ? 'All departments and provinces' : doc.label || 'Unlabelled annexure',
              documentUrl: doc.pdfUrl,
              circularPageUrl: page.url,
              discoveredAt: Date.now(),
              extractionStatus: 'NOT_EXTRACTED',
              verificationStatus: 'DOCUMENT_ONLY_NOT_A_VACANCY'
            };
            await kv.put('employment:dpsa:document:' + record.documentId, JSON.stringify(record), { expirationTtl: 180 * 24 * 60 * 60 });
            summary.documents++;
          }
          summary.circulars++;
        } catch (error) {
          summary.errors.push({ page: page.url, error: String(error?.message || error).slice(0, 180) });
        }
      }
      await kv.put('employment:dpsa:index:last_success', JSON.stringify({
        fetchedAt: Date.now(), circulars: summary.circulars, documents: summary.documents
      }), { expirationTtl: 30 * 24 * 60 * 60 });
    } catch (error) {
      summary.success = false;
      summary.errors.push({ page: DPSA_INDEX_URL, error: String(error?.message || error).slice(0, 180) });
    }
    return summary;
  }
}


async function readBytesLimited(response, maxBytes) {
  const declared = Number(response?.headers?.get?.('content-length') || 0);
  if (declared > maxBytes) {
    try { await response.body?.cancel?.(); } catch {}
    throw new Error('DPSA PDF exceeded the byte limit');
  }
  if (!response?.body?.getReader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength > maxBytes) throw new Error('DPSA PDF exceeded the byte limit');
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch {}
        throw new Error('DPSA PDF exceeded the byte limit');
      }
      chunks.push(value);
    }
  } catch (error) {
    try { await reader.cancel(); } catch {}
    throw error;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return bytes;
}

/**
 * Converts a small, bounded batch of official department/province annexures
 * to text using the already-configured Cloudflare Workers AI Markdown service.
 * Extracted text is retained separately from vacancy records; no job is
 * activated or matched by this stage.
 */
export async function extractOfficialDpsaDocuments(kv, ai, fetchImpl = fetch, {
  limit = 5,
  maxBytes = 12 * 1024 * 1024,
  maxTextChars = 400000
} = {}) {
  if (!kv?.list || !kv?.get || !kv?.put) {
    return { success: false, status: 'KV_UNAVAILABLE', attempted: 0, extracted: 0, errors: [] };
  }
  if (typeof ai?.toMarkdown !== 'function') {
    return { success: false, status: 'AI_MARKDOWN_CONVERSION_UNAVAILABLE', attempted: 0, extracted: 0, errors: [] };
  }
  const summary = { success: true, attempted: 0, extracted: 0, draftsCreated: 0, skipped: 0, errors: [] };
  const listing = await kv.list({ prefix: 'employment:dpsa:document:', limit: 1000 });
  const candidates = [];
  for (const entry of listing?.keys || []) {
    const raw = await kv.get(entry.name);
    if (!raw) continue;
    let record;
    try { record = JSON.parse(raw); } catch { summary.skipped++; continue; }
    if (record?.documentType !== 'DEPARTMENT_ANNEXURE' || record?.extractionStatus === 'EXTRACTED') continue;
    if (Number(record?.retryAfter || 0) > Date.now()) continue;
    candidates.push({ key: entry.name, record });
  }

  for (const item of candidates.slice(0, Math.max(1, Math.min(10, Number(limit) || 5)))) {
    const { key, record } = item;
    summary.attempted++;
    try {
      const documentUrl = officialDpsaUrl(record.documentUrl);
      if (!documentUrl || documentUrl !== record.documentUrl) throw new Error('DPSA document URL failed source validation');
      const response = await fetchImpl(documentUrl, {
        headers: { Accept: 'application/pdf, application/octet-stream' },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) throw new Error('DPSA PDF HTTP ' + response.status);
      const finalUrl = response.url ? officialDpsaUrl(response.url) : documentUrl;
      if (!finalUrl || new URL(finalUrl).pathname !== new URL(documentUrl).pathname) {
        throw new Error('DPSA PDF redirected outside its approved source URL');
      }
      const bytes = await readBytesLimited(response, maxBytes);
      if (bytes.byteLength < 8 || new TextDecoder().decode(bytes.slice(0, 5)) !== '%PDF-') {
        throw new Error('DPSA annexure response was not a PDF document');
      }
      const converted = await ai.toMarkdown({
        name: record.documentId + '.pdf',
        blob: new Blob([bytes], { type: 'application/pdf' })
      }, { conversionOptions: { output: { format: 'text' } } });
      const result = Array.isArray(converted) ? converted[0] : converted;
      if (!result || result.format === 'error' || typeof result.data !== 'string' || !result.data.trim()) {
        throw new Error(String(result?.error || 'Cloudflare PDF conversion returned no text'));
      }
      if (result.data.length > maxTextChars) throw new Error('Extracted DPSA text exceeded the storage safety limit');
      const textKey = 'employment:dpsa:text:' + record.documentId;
      await kv.put(textKey, result.data, { expirationTtl: 180 * 24 * 60 * 60 });
      const vacancyDrafts = parseDpsaAnnexureText(result.data, record);
      for (const draft of vacancyDrafts) {
        await kv.put('employment:dpsa:draft:' + draft.vacancyId, JSON.stringify(draft), {
          expirationTtl: 180 * 24 * 60 * 60
        });
      }
      summary.draftsCreated += vacancyDrafts.length;
      const updated = {
        ...record,
        extractionStatus: 'EXTRACTED',
        extractedAt: Date.now(),
        extractedTextKey: textKey,
        extractedCharacters: result.data.length,
        extractionFormat: result.format,
        draftCount: vacancyDrafts.length,
        draftStatus: 'PENDING_VALIDATION'
      };
      delete updated.retryAfter;
      delete updated.lastExtractionError;
      await kv.put(key, JSON.stringify(updated), { expirationTtl: 180 * 24 * 60 * 60 });
      summary.extracted++;
    } catch (error) {
      const attempts = Number(record.extractionAttempts || 0) + 1;
      await kv.put(key, JSON.stringify({
        ...record,
        extractionAttempts: attempts,
        retryAfter: Date.now() + 24 * 60 * 60 * 1000,
        lastExtractionError: String(error?.message || error).slice(0, 240)
      }), { expirationTtl: 180 * 24 * 60 * 60 });
      summary.errors.push({ documentId: record.documentId, error: String(error?.message || error).slice(0, 180) });
    }
  }
  return summary;
}
