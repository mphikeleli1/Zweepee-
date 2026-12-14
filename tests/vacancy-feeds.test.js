import test from 'node:test';
import assert from 'node:assert/strict';
import { SouthAfricanVacancyFeed, OfficialDpsaDocumentFeed, extractOfficialDpsaDocuments } from '../src/employment/vacancyFeeds.js';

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
  assert.equal(writes[0].args[4], 'Public service vacancy in Gauteng.');
  assert.equal(writes[0].args[5], 'https://example.gov.za/jobs/atom-123');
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


test('official DPSA index discovers department annexure PDFs without inventing vacancy records', async () => {
  const indexUrl = 'https://www.dpsa.gov.za/newsroom/psvc/';
  const circularUrl = 'https://www.dpsa.gov.za/newsroom/psvc/circular-44-of-2026/';
  const indexHtml = `
    <a href="/newsroom/psvc/circular-44-of-2026/">Circular 44 of 2026</a>
    <a href="https://evil.example/newsroom/psvc/circular-99-of-2026/">Fake circular</a>`;
  const circularHtml = `
    <h1>Circular 44 of 2026</h1><p>Posting Date: 4 December 2026</p>
    <a href="https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/circular.pdf">Circular 44 (click here to view the full document)</a>
    <a href="/dpsa2g/documents/vacancies/2026/44/a.pdf">Agriculture</a>
    <a href="https://evil.example/dpsa2g/documents/vacancies/2026/44/fake.pdf">Fake department</a>
    <a href="http://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/not-secure.pdf">Insecure</a>`;
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url === indexUrl) return new Response(indexHtml, { status: 200 });
    if (url === circularUrl) return new Response(circularHtml, { status: 200 });
    throw new Error('Unexpected URL ' + url);
  };
  const values = new Map();
  const kv = { put: async (key, value, options) => values.set(key, { value, options }) };
  const collector = new OfficialDpsaDocumentFeed(fetchImpl);
  const result = await collector.collect(kv);
  assert.equal(result.success, true);
  assert.equal(result.circulars, 1);
  assert.equal(result.documents, 2);
  assert.equal(calls.length, 2);
  const records = [...values.entries()]
    .filter(([key]) => key.startsWith('employment:dpsa:document:'))
    .map(([, entry]) => JSON.parse(entry.value));
  assert.equal(records.some((record) => record.departmentOrProvince === 'Agriculture' &&
    record.documentType === 'DEPARTMENT_ANNEXURE'), true);
  assert.equal(records.some((record) => record.documentType === 'FULL_CIRCULAR'), true);
  assert.equal(records.every((record) => record.verificationStatus === 'DOCUMENT_ONLY_NOT_A_VACANCY'), true);
  assert.equal(records.every((record) => record.extractionStatus === 'NOT_EXTRACTED'), true);
  assert.equal(records.every((record) => record.documentUrl.startsWith('https://www.dpsa.gov.za/')), true);
  assert.equal(values.has('employment:dpsa:index:last_success'), true);
});

test('official DPSA document discovery fails closed when KV is unavailable', async () => {
  const collector = new OfficialDpsaDocumentFeed(async () => { throw new Error('must not fetch'); });
  const result = await collector.collect(null);
  assert.equal(result.status, 'KV_UNAVAILABLE');
  assert.equal(result.documents, 0);
});


test('official DPSA annexure extraction stores bounded text separately from vacancy records', async () => {
  const documentId = 'dpsa_test_agriculture';
  const documentUrl = 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/a.pdf';
  const key = 'employment:dpsa:document:' + documentId;
  const values = new Map([[key, JSON.stringify({
    documentId, documentType: 'DEPARTMENT_ANNEXURE', departmentOrProvince: 'Agriculture',
    documentUrl, extractionStatus: 'NOT_EXTRACTED', verificationStatus: 'DOCUMENT_ONLY_NOT_A_VACANCY'
  })]]);
  const kv = {
    list: async ({ prefix }) => ({ keys: [...values.keys()].filter((name) => name.startsWith(prefix)).map((name) => ({ name })) }),
    get: async (name) => values.get(name) || null,
    put: async (name, value) => values.set(name, value)
  };
  let conversionCalled = false;
  const ai = {
    toMarkdown: async (file, options) => {
      conversionCalled = true;
      assert.equal(file.name, documentId + '.pdf');
      assert.equal(file.blob.type, 'application/pdf');
      assert.equal(options.conversionOptions.output.format, 'text');
      return { format: 'text', data: 'POST 44/01: ADMIN CLERK\\nCENTRE: Gauteng: Pretoria\\nCLOSING DATE: 21 December 2026' };
    }
  };
  const pdf = new TextEncoder().encode('%PDF-1.7\\nexample PDF bytes');
  const result = await extractOfficialDpsaDocuments(kv, ai,
    async (url) => {
      assert.equal(url, documentUrl);
      return new Response(pdf, { status: 200, headers: { 'Content-Type': 'application/pdf' } });
    });
  assert.equal(result.success, true);
  assert.equal(result.attempted, 1);
  assert.equal(result.extracted, 1);
  assert.equal(conversionCalled, true);
  const updated = JSON.parse(values.get(key));
  assert.equal(updated.extractionStatus, 'EXTRACTED');
  assert.equal(updated.verificationStatus, 'DOCUMENT_ONLY_NOT_A_VACANCY');
  assert.equal(updated.extractedCharacters > 0, true);
  assert.equal(updated.draftCount, 1);
  assert.equal(result.draftsCreated, 1);
  const draftKey = [...values.keys()].find((name) => name.startsWith('employment:dpsa:draft:'));
  assert.ok(draftKey);
  assert.equal(JSON.parse(values.get(draftKey)).status, 'PENDING_VALIDATION');
  assert.equal(values.get('employment:dpsa:text:' + documentId).includes('POST 44/01'), true);
  assert.equal(values.has('employment:dpsa:vacancy:' + documentId), false);
});

test('official DPSA annexure extraction rejects non-PDF responses and delays retry', async () => {
  const documentId = 'dpsa_bad_pdf';
  const key = 'employment:dpsa:document:' + documentId;
  const values = new Map([[key, JSON.stringify({
    documentId, documentType: 'DEPARTMENT_ANNEXURE',
    documentUrl: 'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/2026/44/b.pdf',
    extractionStatus: 'NOT_EXTRACTED'
  })]]);
  const kv = {
    list: async () => ({ keys: [{ name: key }] }),
    get: async (name) => values.get(name),
    put: async (name, value) => values.set(name, value)
  };
  const result = await extractOfficialDpsaDocuments(kv, { toMarkdown: async () => {
    throw new Error('must not convert invalid bytes');
  } }, async () => new Response('not a PDF', { status: 200 }));
  assert.equal(result.extracted, 0);
  assert.equal(result.errors.length, 1);
  const updated = JSON.parse(values.get(key));
  assert.equal(updated.extractionAttempts, 1);
  assert.equal(updated.retryAfter > Date.now(), true);
  assert.match(updated.lastExtractionError, /not a PDF/);
});

test('official DPSA extraction fails closed when Workers AI Markdown conversion is unavailable', async () => {
  const result = await extractOfficialDpsaDocuments({
    list: async () => ({ keys: [] }), get: async () => null, put: async () => {}
  }, null, async () => { throw new Error('must not fetch'); });
  assert.equal(result.status, 'AI_MARKDOWN_CONVERSION_UNAVAILABLE');
  assert.equal(result.attempted, 0);
});
