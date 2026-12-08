import test from 'node:test';
import assert from 'node:assert/strict';
import { AdzunaSouthAfricaFeed } from '../src/employment/vacancyFeeds.js';

const sample = {
  results: [{
    id: '12345',
    title: 'Warehouse Assistant',
    company: { display_name: 'Example Logistics' },
    location: { display_name: 'Johannesburg, Gauteng' },
    redirect_url: 'https://www.adzuna.co.za/details/12345',
    created: '2026-12-01T09:00:00Z',
    description: 'Warehouse duties',
    salary_min: 9000,
    salary_max: 12000,
    category: { label: 'Logistics' }
  }]
};

test('Adzuna feed is closed unless commercial permission and credentials are configured', async () => {
  let calls = 0;
  const feed = new AdzunaSouthAfricaFeed(async () => { calls++; throw new Error('must not call'); });
  const noPermission = await feed.collect({}, { appId: 'id', appKey: 'key' });
  assert.equal(noPermission.status, 'SOURCE_PERMISSION_REQUIRED');
  const noCredentials = await feed.collect({}, { commercialPermission: true });
  assert.equal(noCredentials.status, 'CREDENTIALS_REQUIRED');
  assert.equal(calls, 0);
});

test('Adzuna feed stores source-returned South African vacancies as verified and expiring', async () => {
  const saved = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { return { run: async () => { saved.push({ sql, args }); return { meta: { changes: 1 } }; } }; } };
    }
  };
  const requested = [];
  const feed = new AdzunaSouthAfricaFeed(async (url, options) => {
    requested.push({ url: new URL(url), options });
    return { ok: true, json: async () => sample };
  });
  const result = await feed.collect(db, {
    appId: 'app-id', appKey: 'secret-key', commercialPermission: true,
    searchTerms: ['warehouse assistant', 'driver']
  });
  assert.equal(result.success, true);
  assert.equal(result.fetched, 1);
  assert.equal(result.stored, 1);
  assert.equal(saved.length, 1);
  assert.equal(saved[0].args[0], 'adzuna_za_12345');
  assert.equal(saved[0].args[1], 'Warehouse Assistant');
  assert.equal(saved[0].args[2], 'Example Logistics');
  assert.equal(saved[0].args[3], 'Johannesburg, Gauteng');
  assert.equal(saved[0].args[5], 900000);
  assert.equal(saved[0].args[6], 1200000);
  assert.equal(saved[0].args[8], '12345');
  assert.match(saved[0].sql, /source_verified, posted_at, expires_at/);
  assert.match(saved[0].sql, /'Adzuna'/);
  assert.equal(requested.length, 2);
  assert.ok(requested.some((call) => call.url.searchParams.get('where') === 'South Africa' && call.url.searchParams.get('what') === 'warehouse assistant'));
  assert.ok(requested.every((call) => call.options.headers.Accept === 'application/json'));
});

test('Adzuna feed discards malformed or non-HTTPS application links', async () => {
  const saved = [];
  const db = { prepare() { return { bind() { return { run: async () => { saved.push(true); return { meta: { changes: 1 } }; } }; } }; } };
  const feed = new AdzunaSouthAfricaFeed(async () => ({
    ok: true,
    json: async () => ({ results: [{ ...sample.results[0], redirect_url: 'http://unsafe.example/job' }] })
  }));
  const result = await feed.collect(db, {
    appId: 'id', appKey: 'key', commercialPermission: true, searchTerms: ['driver']
  });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 1);
  assert.equal(saved.length, 0);
});
