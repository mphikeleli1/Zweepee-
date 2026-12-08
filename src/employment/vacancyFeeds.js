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
        const xml = await response.text();
        if (!/<(?:rss|feed)(?:\s|>)/i.test(xml)) throw new Error('Response was not an RSS/Atom feed');
        const entries = [...xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)].map(m => m[1]);
        for (const item of entries) {
          const title = tag(item, 'title');
          const link = tag(item, 'link') || tag(item, 'guid');
          const description = tag(item, 'description');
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
