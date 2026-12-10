import test from 'node:test';
import assert from 'node:assert/strict';
import { SouthAfricanVacancyFeed } from '../src/employment/vacancyFeeds.js';

test('South African vacancy feed collector stages RSS jobs as unverified, never application-ready', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { return { run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; } }; } };
    }
  };
  const rss = `<?xml version="1.0"?><rss version="2.0"><channel>
    <item><title><![CDATA[Admin Clerk]]></title><link>https://example.gov.za/jobs/123</link>
    <description>Applications close soon &amp; require a Z83 form.</description>
    <pubDate>Mon, 07 Dec 2026 10:00:00 GMT</pubDate></item>
  </channel></rss>`;
  const collector = new SouthAfricanVacancyFeed(async () => new Response(rss, { status: 200 }));
  const result = await collector.collect(db, { commercialPermission: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.success, true);
  assert.equal(result.fetched, 2);
  assert.equal(writes.length, 2);
  for (const write of writes) {
    assert.match(write.sql, /source_verified, posted_at/);
    assert.match(write.sql, /0, \?, NULL, 'PENDING_REVIEW'/);
    assert.equal(write.args[6].includes('UNVERIFIED'), true);
  }
});

test('South African vacancy feed collector parses Atom entries and link href attributes', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { return { run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; } }; } };
    }
  };
  const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">
    <entry><title>Community Service Administrator</title>
    <link href="https://example.gov.za/jobs/atom-123" rel="alternate" />
    <summary>Public service vacancy in Gauteng.</summary>
    <updated>2026-12-08T09:00:00Z</updated></entry>
  </feed>`;
  const collector = new SouthAfricanVacancyFeed(async () => new Response(atom, { status: 200 }));
  const result = await collector.collect(db, { commercialPermission: true });
  assert.deepEqual(result.errors, []);
  assert.equal(result.fetched, 2);
  assert.equal(writes.length, 2);
  assert.equal(writes[0].args[0], writes[1].args[0]);
  assert.equal(writes[0].args[0].startsWith('govposts_'), true);
  assert.equal(writes[0].args[1], 'Community Service Administrator');
  assert.equal(writes[0].args[5], 'Public service vacancy in Gauteng.');
  assert.equal(writes[0].args[6], 'https://example.gov.za/jobs/atom-123');
});

test('vacancy feed collector reports missing D1 without failing', async () => {
  const collector = new SouthAfricanVacancyFeed(async () => { throw new Error('should not fetch'); });
  const result = await collector.collect(null, { commercialPermission: true });
  assert.equal(result.status, 'DECLARED_GAP');
});

test('third-party feed is not accessed without explicit commercial-use permission', async () => {
  const collector = new SouthAfricanVacancyFeed(async () => { throw new Error('must not fetch'); });
  const result = await collector.collect({});
  assert.equal(result.status, 'SOURCE_PERMISSION_REQUIRED');
});
