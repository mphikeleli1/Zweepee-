/**
 * Direct read-only client for National Treasury's public eTenders OCDS API.
 *
 * Source contract: GET /api/OCDSReleases with PageNumber, PageSize,
 * dateFrom and dateTo. No partner API, credentials or write endpoint.
 * Results are explicitly limited to data published by entities sharing data
 * with National Treasury; absence from this feed is not proof no tender exists.
 */
const API_ROOT = 'https://ocds-api.etenders.gov.za';
const OFFICIAL_TENDERS_URL = 'https://www.etenders.gov.za/';
const MAX_PAGE_SIZE = 1000;
const MAX_PAGES = 3;
const REQUEST_TIMEOUT_MS = 12000;
const GENERIC_TERMS = new Set(['the', 'and', 'for', 'with', 'from', 'supply', 'delivery', 'goods', 'services', 'service', 'work', 'works', 'business', 'company', 'looking']);

const fail = (code, extra = {}) => ({
  ok: false, code, source: 'NATIONAL_TREASURY_ETENDERS_OCDS', results: [], ...extra
});

function safeText(value, max = 5000) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function releaseToTender(release) {
  const tender = release?.tender;
  if (!release || typeof release.ocid !== 'string' || !release.ocid.trim() ||
      !tender || typeof tender !== 'object' ||
      typeof tender.title !== 'string' || !tender.title.trim()) return null;
  const endDate = safeText(tender.tenderPeriod?.endDate, 80);
  const documents = Array.isArray(tender.documents) ? tender.documents : [];
  const documentLinks = documents
    .filter((item) => item && typeof item.url === 'string' && /^https:\/\//i.test(item.url))
    .slice(0, 20)
    .map((item) => ({
      title: safeText(item.title || item.description, 240),
      url: item.url
    }));
  const officialDetail = documentLinks[0]?.url || OFFICIAL_TENDERS_URL;
  return {
    sourceId: release.ocid,
    releaseId: safeText(release.id, 180) || null,
    title: safeText(tender.title, 500),
    description: safeText(tender.description, 5000),
    category: safeText(tender.mainProcurementCategory, 180) || null,
    additionalCategories: Array.isArray(tender.additionalProcurementCategories)
      ? tender.additionalProcurementCategories.filter((item) => typeof item === 'string').slice(0, 20)
      : [],
    procuringEntity: safeText(tender.procuringEntity?.name || release.buyer?.name, 300) || null,
    tenderReference: safeText(tender.id, 180) || release.ocid,
    status: safeText(tender.status, 100) || 'NOT_STATED_BY_SOURCE',
    publishedAt: safeText(release.date, 80) || null,
    closingAt: endDate || null,
    eligibilityCriteria: safeText(tender.eligibilityCriteria, 3000) || null,
    submissionMethod: Array.isArray(tender.submissionMethod)
      ? tender.submissionMethod.filter((item) => typeof item === 'string').slice(0, 10)
      : [],
    submissionMethodDetails: safeText(tender.submissionMethodDetails, 2000) || null,
    documents: documentLinks,
    officialUrl: officialDetail,
    portalUrl: OFFICIAL_TENDERS_URL
  };
}

function termsFor(input) {
  return [input?.workScope, input?.industryCategory]
    .filter((value) => typeof value === 'string')
    .flatMap((value) => value.toLowerCase().split(/[^a-z0-9]+/))
    .filter((word) => word.length >= 3 && !GENERIC_TERMS.has(word))
    .slice(0, 24);
}

export function createEtendersOcdsClient({
  fetchImpl = globalThis.fetch,
  now = () => Date.now()
} = {}) {
  if (typeof fetchImpl !== 'function') throw new TypeError('A fetch implementation is required');

  async function fetchPage(pageNumber, pageSize, dateFrom, dateTo) {
    const url = new URL('/api/OCDSReleases', API_ROOT);
    url.searchParams.set('PageNumber', String(pageNumber));
    url.searchParams.set('PageSize', String(pageSize));
    if (dateFrom) url.searchParams.set('dateFrom', dateFrom);
    if (dateTo) url.searchParams.set('dateTo', dateTo);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetchImpl(url.toString(), {
        method: 'GET',
        headers: { accept: 'application/json' },
        signal: controller.signal
      });
      if (!response || !response.ok) return fail('ETENDERS_HTTP_ERROR', { httpStatus: response?.status || null });
      let body;
      try { body = await response.json(); }
      catch (_) { return fail('ETENDERS_INVALID_JSON'); }
      if (!body || typeof body !== 'object' || !Array.isArray(body.releases)) {
        return fail('ETENDERS_INVALID_RELEASE_PACKAGE');
      }
      return { ok: true, body, fetchedAt: new Date(now()).toISOString() };
    } catch (error) {
      return fail(error?.name === 'AbortError' ? 'ETENDERS_REQUEST_TIMEOUT' : 'ETENDERS_NETWORK_ERROR');
    } finally {
      clearTimeout(timer);
    }
  }

  async function lookupReference(reference) {
    const value = typeof reference === 'string' ? reference.trim() : '';
    if (!value || value.length > 180 || !/^[A-Za-z0-9._/-]+$/.test(value)) {
      return fail('TENDER_REFERENCE_INVALID');
    }
    const checkedAt = new Date(now()).toISOString();
    if (/^ocds-/i.test(value)) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      try {
        const url = API_ROOT + '/api/OCDSReleases/release/' + encodeURIComponent(value);
        const response = await fetchImpl(url, {
          method: 'GET', headers: { accept: 'application/json' }, signal: controller.signal
        });
        if (response.status === 404) {
          return { ok: true, found: false, lookupScope: 'EXACT_OCID', reference: value,
            source: 'NATIONAL_TREASURY_ETENDERS_OCDS', checkedAt, coverageWarning: 'The OCID was not found in this National Treasury feed. This does not prove the notice does not exist.' };
        }
        if (!response.ok) return fail('ETENDERS_HTTP_ERROR', { httpStatus: response.status });
        let body;
        try { body = await response.json(); } catch (_) { return fail('ETENDERS_INVALID_JSON'); }
        const tender = releaseToTender(body?.release || body);
        if (!tender || tender.sourceId !== value) {
          return { ok: true, found: false, lookupScope: 'EXACT_OCID', reference: value,
            source: 'NATIONAL_TREASURY_ETENDERS_OCDS', checkedAt, coverageWarning: 'The API did not return a matching release for this OCID.' };
        }
        return { ok: true, found: true, lookupScope: 'EXACT_OCID', reference: value,
          source: 'NATIONAL_TREASURY_ETENDERS_OCDS', checkedAt, tender,
          coverageWarning: 'Verify the current notice and amendments on the issuing authority portal before acting.' };
      } catch (error) {
        return fail(error?.name === 'AbortError' ? 'ETENDERS_REQUEST_TIMEOUT' : 'ETENDERS_NETWORK_ERROR');
      } finally { clearTimeout(timer); }
    }

    let pagesScanned = 0;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await fetchPage(page, MAX_PAGE_SIZE, null, null);
      if (!result.ok) {
        if (page === 1) return fail(result.code, { httpStatus: result.httpStatus || null });
        break;
      }
      pagesScanned += 1;
      const match = result.body.releases
        .map(releaseToTender)
        .find((item) => item && (item.tenderReference === value || item.sourceId === value));
      if (match) return {
        ok: true, found: true, lookupScope: 'BOUNDED_RECENT_RELEASE_SCAN',
        reference: value, source: 'NATIONAL_TREASURY_ETENDERS_OCDS',
        checkedAt: new Date(now()).toISOString(), pagesScanned, tender: match,
        coverageWarning: 'Verify the current notice and amendments on the issuing authority portal before acting.'
      };
      if (!result.body.releases.length || !result.body.links?.next) break;
    }
    return {
      ok: true, found: false, lookupScope: 'BOUNDED_RECENT_RELEASE_SCAN',
      reference: value, source: 'NATIONAL_TREASURY_ETENDERS_OCDS',
      checkedAt: new Date(now()).toISOString(), pagesScanned,
      coverageWarning: 'No exact match was found in the bounded recent feed scan. This does not prove the tender does not exist; verify it on the official portal.'
    };
  }

  async function search({ workScope, industryCategory, operatingLocation, dateFrom, dateTo, limit = 20 } = {}) {
    const terms = termsFor({ workScope, industryCategory });
    if (!terms.length) return fail('TENDER_SEARCH_TERMS_REQUIRED');
    const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(50, limit)) : 20;
    const end = dateTo || new Date(now()).toISOString().slice(0, 10);
    const start = dateFrom || new Date(now() - 180 * 86400000).toISOString().slice(0, 10);
    const collected = new Map();
    let fetchedReleaseCount = 0;
    let pagesScanned = 0;
    let publishedAt = null;
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const result = await fetchPage(page, MAX_PAGE_SIZE, start, end);
      if (!result.ok) {
        if (page === 1) return fail(result.code, { httpStatus: result.httpStatus || null });
        break;
      }
      pagesScanned += 1;
      publishedAt = result.body.publishedDate || publishedAt;
      const releases = result.body.releases;
      fetchedReleaseCount += releases.length;
      for (const release of releases) {
        const tender = releaseToTender(release);
        if (!tender) continue;
        const searchable = [
          tender.title, tender.description, tender.category,
          tender.additionalCategories.join(' '), tender.procuringEntity
        ].join(' ').toLowerCase();
        const scopeTerms = termsFor({ workScope });
        const categoryTerms = termsFor({ industryCategory });
        const scopeMatches = scopeTerms.filter((term) => searchable.includes(term));
        const categoryMatches = categoryTerms.filter((term) => searchable.includes(term));
        const matchedTerms = [...new Set([...scopeMatches, ...categoryMatches])];
        if (!matchedTerms.length) continue;
        const requestedLocation = safeText(operatingLocation, 180).toLowerCase();
        const noticeText = [tender.title, tender.description, tender.procuringEntity]
          .filter(Boolean).join(' ').toLowerCase();
        const locationEvidence = !requestedLocation ? 'NOT_REQUESTED'
          : noticeText.includes(requestedLocation) ? 'EXPLICIT_NOTICE_TEXT_MATCH'
            : 'NOT_CONFIRMED_BY_SOURCE';
        const denominator = scopeTerms.length + categoryTerms.length;
        tender.businessMatch = {
          relevanceScore: denominator ? Math.round((scopeMatches.length + categoryMatches.length) / denominator * 100) : 0,
          scopeMatches,
          categoryMatches,
          locationEvidence
        };
        tender.matchEvidence = {
          termMatches: matchedTerms,
          operatingLocation: locationEvidence === 'EXPLICIT_NOTICE_TEXT_MATCH'
            ? 'TEXT_MATCH_IN_NOTICE' : locationEvidence === 'NOT_CONFIRMED_BY_SOURCE'
              ? 'NOT_STATED_BY_SOURCE' : 'NOT_REQUESTED'
        };
        if (tender.closingAt) {
          const closing = Date.parse(tender.closingAt);
          if (Number.isFinite(closing) && closing < now()) continue;
        }
        const existing = collected.get(tender.sourceId);
        if (!existing || String(tender.publishedAt || '') > String(existing.publishedAt || '')) {
          collected.set(tender.sourceId, tender);
        }
      }
      if (!releases.length || !result.body.links?.next) break;
    }
    const results = [...collected.values()]
      .sort((a, b) => {
        const relevance = (b.businessMatch?.relevanceScore || 0) -
          (a.businessMatch?.relevanceScore || 0);
        if (relevance) return relevance;
        const da = Date.parse(a.closingAt || '') || Number.MAX_SAFE_INTEGER;
        const db = Date.parse(b.closingAt || '') || Number.MAX_SAFE_INTEGER;
        return da - db;
      })
      .slice(0, boundedLimit);
    return {
      ok: true,
      source: 'NATIONAL_TREASURY_ETENDERS_OCDS',
      sourceApi: API_ROOT + '/api/OCDSReleases',
      officialPortal: OFFICIAL_TENDERS_URL,
      sourcePublishedAt: publishedAt,
      checkedAt: new Date(now()).toISOString(),
      dateRange: { from: start, to: end },
      fetchedReleaseCount,
      pagesScanned,
      scanCoverage: 'BOUNDED_FIRST_PAGES_ONLY',
      resultCount: results.length,
      results,
      coverageWarning: 'This feed contains only procurement data shared with National Treasury. It is not a complete list of every South African public tender. Verify every notice, amendment, eligibility requirement and closing date on the official portal before acting.',
      sideEffects: false
    };
  }

  return Object.freeze({ search, lookupReference });
}
