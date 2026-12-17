import test from 'node:test';
import assert from 'node:assert/strict';
import { AdzunaSouthAfricaFeed, LeverPublicVacancyFeed, GreenhousePublicVacancyFeed, selectAdzunaSearchTerms, assertEmploymentFeedResult } from '../src/employment/vacancyFeeds.js';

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
    category: { label: 'Logistics' },
    contract_type: 'permanent',
    contract_time: 'full_time'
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

test('Adzuna search terms are fetched concurrently while vacancy writes remain safe', async () => {
  const requested = [];
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const feed = new AdzunaSouthAfricaFeed(async (url) => {
    requested.push(new URL(url).searchParams.get('what'));
    if (requested.length === 2) release();
    await gate;
    return { ok: true, json: async () => ({ results: [] }) };
  });
  const result = await feed.collect({ prepare() {} }, {
    appId: 'id', appKey: 'key', commercialPermission: true,
    searchTerms: ['drone specialist pilot', 'aviation pilot']
  });
  assert.deepEqual(requested.sort(), ['aviation pilot', 'drone specialist pilot']);
  assert.equal(result.success, true);
  assert.equal(result.errors.length, 0);
});

test('Adzuna feed stores source-returned South African vacancies as verified and expiring', async () => {
  const saved = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { return { first: async () => null, run: async () => { saved.push({ sql, args }); return { meta: { changes: 1 } }; } }; } };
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
  const rawVacancy = JSON.parse(saved[0].args[11]);
  assert.equal(rawVacancy.contractType, 'permanent');
  assert.equal(rawVacancy.contractTime, 'full_time');
  assert.deepEqual(rawVacancy.requirements.allowedWorkTypes, ['permanent']);
  assert.match(saved[0].sql, /source_verified, posted_at, expires_at/);
  assert.match(saved[0].sql, /'Adzuna'/);
  assert.equal(requested.length, 2);
  assert.ok(requested.some((call) => call.url.searchParams.get('where') === 'South Africa' && call.url.searchParams.get('what') === 'warehouse assistant'));
  assert.ok(requested.every((call) => call.options.headers.Accept === 'application/json'));
});

test('Adzuna feed discards malformed or non-HTTPS application links', async () => {
  const saved = [];
  const db = { prepare() { return { bind() { return { first: async () => null, run: async () => { saved.push(true); return { meta: { changes: 1 } }; } }; } }; } };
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

test('Lever public feed requires explicit employer site configuration', async () => {
  let calls = 0;
  const feed = new LeverPublicVacancyFeed(async () => { calls++; throw new Error('must not call'); });
  const result = await feed.collect({}, { sites: [] });
  assert.equal(result.status, 'SITE_CONFIGURATION_REQUIRED');
  assert.equal(calls, 0);
});

test('Lever public feed stores only direct, published employer postings with submission metadata', async () => {
  const saved = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { return { first: async () => null, run: async () => { saved.push({ sql, args }); return { meta: { changes: 1 } }; } }; } };
    }
  };
  const requested = [];
  const feed = new LeverPublicVacancyFeed(async (url, options) => {
    requested.push({ url: new URL(url), options });
    return {
      ok: true,
      json: async () => [{
        id: 'posting-abc',
        text: 'Warehouse Assistant',
        state: 'published',
        categories: { location: 'Johannesburg, Gauteng', team: 'Operations', commitment: 'Full-time' },
        hostedUrl: 'https://jobs.lever.co/exampleco/posting-abc',
        applyUrl: 'https://jobs.lever.co/exampleco/posting-abc/apply',
        descriptionPlain: 'Receive and dispatch stock.',
        createdAt: 1796112000000,
        salaryRange: { min: 12000, max: 16000, currency: 'ZAR' }
      }]
    };
  });
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.success, true);
  assert.equal(result.fetched, 1);
  assert.equal(result.stored, 1);
  assert.equal(saved.length, 3);
  assert.match(saved[0].sql, /INSERT INTO employment_employers/);
  assert.equal(saved[0].args[0], 'lever_exampleco');
  assert.equal(saved[0].args[1], 'Example Co');
  assert.equal(saved[1].args[0], 'lever_exampleco_posting-abc');
  assert.equal(saved[1].args[1], 'lever_exampleco');
  assert.equal(saved[1].args[2], 'Warehouse Assistant');
  assert.equal(saved[1].args[3], 'Example Co');
  assert.equal(saved[1].args[4], 'Johannesburg, Gauteng');
  assert.equal(saved[1].args[6], 1200000);
  assert.equal(saved[1].args[7], 1600000);
  assert.equal(saved[1].args[8], 'https://jobs.lever.co/exampleco/posting-abc/apply');
  assert.match(saved[1].sql, /source_verified, posted_at, expires_at/);
  assert.match(saved[2].sql, /UPDATE employment_vacancies[\s\S]*status = 'CLOSED'/);
  const raw = JSON.parse(saved[1].args[13]);
  assert.equal(raw.lever.provider, 'LEVER');
  assert.equal(raw.lever.postingId, 'posting-abc');
  assert.equal(raw.lever.employerId, 'lever_exampleco');
  assert.equal(requested[0].url.hostname, 'api.lever.co');
  assert.equal(requested[0].options.redirect, 'error');
  assert.deepEqual(requested[0].options.cf, { cacheTtl: 900, cacheEverything: true });
});

test('Lever feed rejects missing, invalid, or implausibly future posting dates', async () => {
  const writes = [];
  const db = { prepare() { return { bind() { return { first: async () => null, run: async () => { writes.push(true); return { meta: { changes: 1 } }; } }; } }; } };
  const base = {
    id: 'posting-date-check', text: 'Warehouse Assistant', state: 'published',
    categories: { location: 'Johannesburg, Gauteng' },
    hostedUrl: 'https://jobs.lever.co/exampleco/posting-date-check',
    applyUrl: 'https://jobs.lever.co/exampleco/posting-date-check/apply'
  };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => [
      { ...base, createdAt: undefined },
      { ...base, id: 'bad-date', hostedUrl: 'https://jobs.lever.co/exampleco/bad-date', applyUrl: 'https://jobs.lever.co/exampleco/bad-date/apply', createdAt: 'not-a-date' },
      { ...base, id: 'future-date', hostedUrl: 'https://jobs.lever.co/exampleco/future-date', applyUrl: 'https://jobs.lever.co/exampleco/future-date/apply', createdAt: Date.now() + 2 * 86400000 }
    ]
  }));
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 3);
  assert.equal(writes.length, 0);
});

test('Lever public feed rejects untrusted apply URLs', async () => {
  const saved = [];
  const db = { prepare() { return { bind() { return { first: async () => null, run: async () => { saved.push(true); return { meta: { changes: 1 } }; } }; } }; } };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => [{
      id: 'bad-posting',
      text: 'Driver',
      state: 'published',
      categories: { location: 'Soweto' },
      hostedUrl: 'https://jobs.lever.co/exampleco/bad-posting',
      applyUrl: 'https://attacker.example/apply'
    }]
  }));
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 1);
  assert.equal(saved.length, 0, 'an untrusted record makes the snapshot incomplete, so no cleanup or vacancy write is allowed');
});

test('Lever public feed attaches vacancies to an independently verified employer source link', async () => {
  const saved = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => sql.includes('employment_employer_source_links')
              ? { employer_id: 'registered_acme', company_name: 'Acme Engineering (Pty) Ltd' }
              : null,
            run: async () => { saved.push({ sql, args }); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => [{
      id: 'posting-verified',
      text: 'Electrician',
      state: 'published',
      createdAt: Date.now() - 86400000,
      categories: { location: 'Cape Town, Western Cape' },
      hostedUrl: 'https://jobs.lever.co/acmeza/posting-verified',
      applyUrl: 'https://jobs.lever.co/acmeza/posting-verified/apply'
    }]
  }));
  const result = await feed.collect(db, { sites: ['acmeza:Unverified Feed Label'] });
  assert.equal(result.fetched, 1);
  assert.equal(saved.length, 2);
  assert.match(saved[0].sql, /INSERT INTO employment_vacancies/);
  assert.doesNotMatch(saved[0].sql, /INSERT INTO employment_employers/);
  assert.equal(saved[0].args[1], 'registered_acme');
  assert.equal(saved[0].args[3], 'Acme Engineering (Pty) Ltd');
  assert.match(saved[1].sql, /UPDATE employment_vacancies[\s\S]*status = 'CLOSED'/);
});

test('Adzuna rejects provider IDs that would collide after sanitising', async () => {
  const saved = [];
  const db = { prepare() { return { bind() { return { run: async () => { saved.push(true); return { meta: { changes: 1 } }; } }; } }; } };
  const feed = new AdzunaSouthAfricaFeed(async () => ({
    ok: true,
    json: async () => ({ results: [{ ...sample.results[0], id: '12/345' }] })
  }));
  const result = await feed.collect(db, {
    appId: 'id', appKey: 'key', commercialPermission: true, searchTerms: ['driver']
  });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 1);
  assert.equal(saved.length, 0);
});

test('Adzuna never stores vacancies with invalid, stale, or implausibly future dates', async () => {
  const writes = [];
  const db = { prepare() { return { bind() { return { run: async () => { writes.push(true); return { meta: { changes: 1 } }; } }; } }; } };
  const oldDate = new Date(Date.now() - 31 * 86400000).toISOString();
  const farFuture = new Date(Date.now() + 2 * 86400000).toISOString();
  const feed = new AdzunaSouthAfricaFeed(async () => ({
    ok: true,
    json: async () => ({
      results: [
        { ...sample.results[0], id: 'old-job', created: oldDate },
        { ...sample.results[0], id: 'future-job', created: farFuture },
        { ...sample.results[0], id: 'bad-date-job', created: 'not-a-date' },
        { ...sample.results[0], id: 'missing-date-job', created: undefined }
      ]
    })
  }));
  const result = await feed.collect(db, {
    appId: 'id', appKey: 'key', commercialPermission: true, searchTerms: ['driver']
  });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 4);
  assert.equal(writes.length, 0);
});

test('Adzuna treats a missing results array as a provider schema error', async () => {
  const feed = new AdzunaSouthAfricaFeed(async () => ({
    ok: true,
    json: async () => ({ error: 'upstream maintenance' })
  }));
  const result = await feed.collect({ prepare() {} }, {
    appId: 'id', appKey: 'key', commercialPermission: true, searchTerms: ['driver']
  });
  assert.equal(result.success, true);
  assert.equal(result.fetched, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /results array/);
});

test('Adzuna search deduplicates terms and covers all five scheduled seeker role terms', async () => {
  const requested = [];
  const feed = new AdzunaSouthAfricaFeed(async (url) => {
    requested.push(new URL(url));
    return {
      ok: true,
      headers: { get: () => null },
      text: async () => JSON.stringify({ results: [] })
    };
  });
  const result = await feed.collect({ prepare() {} }, {
    appId: 'id', appKey: 'key', commercialPermission: true,
    searchTerms: ['driver', 'driver', 'warehouse', 'admin', 'cleaner', 'security'],
    maxTerms: 10
  });
  assert.equal(result.success, true);
  assert.equal(requested.length, 5);
  assert.deepEqual(requested.map(url => url.searchParams.get('what')), ['driver', 'warehouse', 'admin', 'cleaner', 'security']);
  assert.ok(requested.every(url => url.searchParams.get('results_per_page') === '25'));
});

test('Adzuna feed rejects oversized provider responses before parsing', async () => {
  const feed = new AdzunaSouthAfricaFeed(async () => ({
    ok: true,
    headers: { get: () => String(3 * 1024 * 1024) },
    body: { cancel: async () => {} },
    text: async () => { throw new Error('must not read oversized body'); }
  }));
  const result = await feed.collect({ prepare() {} }, {
    appId: 'id', appKey: 'key', commercialPermission: true,
    searchTerms: ['driver']
  });
  assert.equal(result.success, true);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /2 MiB safety limit/);
});


test('Lever feed rejects oversized provider responses before parsing', async () => {
  let cancelled = false;
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    headers: { get: () => String(3 * 1024 * 1024) },
    body: { cancel: async () => { cancelled = true; } },
    json: async () => { throw new Error('must not parse oversized body'); }
  }));
  const db = { prepare() { return { bind() { return { first: async () => null, run: async () => ({ meta: { changes: 1 } }) }; } }; } };
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.success, true);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /2 MiB safety limit/);
  assert.equal(cancelled, true);
});


test('Lever feed rejects job and apply links that point to different postings', async () => {
  const writes = [];
  const db = {
    prepare() {
      return {
        bind() {
          return {
            first: async () => null,
            run: async () => { writes.push(true); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => [{
      id: 'posting-one',
      text: 'Warehouse Assistant',
      state: 'published',
      categories: { location: 'Johannesburg' },
      hostedUrl: 'https://jobs.lever.co/exampleco/posting-one',
      applyUrl: 'https://jobs.lever.co/exampleco/different-posting/apply'
    }]
  }));
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 1);
  assert.equal(writes.length, 0, 'mismatched destination URLs must not be stored or reconciled');
});

test('Lever feed rejects non-standard ports in vacancy URLs', async () => {
  const writes = [];
  const db = {
    prepare() {
      return {
        bind() {
          return {
            first: async () => null,
            run: async () => { writes.push(true); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => [{
      id: 'posting-one',
      text: 'Warehouse Assistant',
      state: 'published',
      categories: { location: 'Johannesburg' },
      hostedUrl: 'https://jobs.lever.co:8443/exampleco/posting-one',
      applyUrl: 'https://jobs.lever.co/exampleco/posting-one/apply'
    }]
  }));
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 1);
  assert.equal(writes.length, 0);
});

test('Lever IDs that would be altered by sanitising are rejected to prevent key collisions', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind() {
          return {
            first: async () => null,
            run: async () => { writes.push(sql); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => [{
      id: 'posting/one',
      text: 'Driver',
      state: 'published',
      categories: { location: 'Soweto' },
      hostedUrl: 'https://jobs.lever.co/exampleco/posting-one',
      applyUrl: 'https://jobs.lever.co/exampleco/posting-one/apply'
    }]
  }));
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 1);
  assert.equal(writes.length, 0, 'malformed provider IDs must not create or reconcile vacancy records');
});

test('Lever partially malformed snapshot does not close previously saved vacancies', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => null,
            run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => [
      {
        id: 'valid-posting',
        text: 'Warehouse Assistant',
        state: 'published',
        createdAt: Date.now() - 86400000,
        categories: { location: 'Johannesburg' },
        hostedUrl: 'https://jobs.lever.co/exampleco/valid-posting',
        applyUrl: 'https://jobs.lever.co/exampleco/valid-posting/apply'
      },
      { id: 'broken-posting', text: '', categories: {}, hostedUrl: 'not-a-url', applyUrl: 'not-a-url' }
    ]
  }));
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.success, true);
  assert.equal(result.fetched, 1);
  assert.equal(result.skipped, 1);
  assert.equal(writes.some(({ sql }) => /SET status = 'CLOSED'/i.test(sql)), false,
    'an incomplete provider snapshot must not close previously saved vacancies');
});

test('Lever empty board snapshot does not mass-close existing vacancies', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => null,
            run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
          };
        }
      };
    }
  };
  const feed = new LeverPublicVacancyFeed(async () => ({
    ok: true,
    json: async () => []
  }));
  const result = await feed.collect(db, { sites: ['exampleco:Example Co'] });
  assert.equal(result.success, true);
  assert.equal(result.sites, 1);
  assert.equal(result.fetched, 0);
  assert.equal(writes.length, 0, 'an empty provider snapshot must not trigger employer creation or vacancy closure');
});


test('Greenhouse public feed requires explicitly configured public boards', async () => {
  let calls = 0;
  const feed = new GreenhousePublicVacancyFeed(async () => { calls++; throw new Error('must not call'); });
  const result = await feed.collect({}, { boards: [] });
  assert.equal(result.status, 'BOARD_CONFIGURATION_REQUIRED');
  assert.equal(calls, 0);
});

test('Greenhouse public feed stores published job details and original HTTPS application link', async () => {
  const saved = [];
  const db = { prepare(sql) {
    return { bind(...args) { return { run: async () => { saved.push({ sql, args }); return { meta: { changes: 1 } }; } }; } };
  } };
  const requested = [];
  const feed = new GreenhousePublicVacancyFeed(async (url, options) => {
    requested.push({ url: new URL(url), options });
    return { ok: true, json: async () => ({ jobs: [{
      id: 12345, title: 'Laboratory Technician', updated_at: '2026-12-10T09:00:00Z',
      location: { name: 'Johannesburg, Gauteng' },
      absolute_url: 'https://job-boards.greenhouse.io/example/jobs/12345',
      content: '<p>Prepare samples &amp; maintain laboratory records.</p>',
      departments: [{ name: 'Science' }], offices: [{ name: 'Johannesburg' }],
      language: 'en', requisition_id: 'LAB-123'
    }] }) };
  });
  const result = await feed.collect(db, { boards: ['example:Example Laboratories'] });
  assert.equal(result.success, true);
  assert.equal(result.fetched, 1);
  assert.equal(result.stored, 1);
  assert.equal(saved.length, 2);
  assert.match(saved[0].sql, /INSERT INTO employment_vacancies/);
  assert.equal(saved[0].args[0], 'greenhouse_example_12345');
  assert.equal(saved[0].args[1], 'Laboratory Technician');
  assert.equal(saved[0].args[2], 'Example Laboratories');
  assert.equal(saved[0].args[3], 'Johannesburg, Gauteng');
  assert.match(saved[0].args[4], /Prepare samples & maintain laboratory records/);
  assert.equal(saved[0].args[5], 'https://job-boards.greenhouse.io/example/jobs/12345');
  assert.equal(saved[0].args[6], 'Greenhouse public job board — example');
  assert.equal(JSON.parse(saved[0].args[9]).greenhouse.provider, 'GREENHOUSE');
  assert.match(saved[1].sql, /SET status='CLOSED'/);
  assert.equal(requested[0].url.hostname, 'boards-api.greenhouse.io');
  assert.equal(requested[0].url.searchParams.get('content'), 'true');
  assert.equal(requested[0].options.redirect, 'error');
});

test('Greenhouse feed never closes jobs from an empty or malformed board snapshot', async () => {
  const writes = [];
  const db = { prepare(sql) {
    return { bind(...args) { return { run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; } }; } };
  } };
  const feed = new GreenhousePublicVacancyFeed(async () => ({
    ok: true, json: async () => ({ jobs: [{ id: 7, title: 'Missing Location', absolute_url: 'https://jobs.example.com/7', updated_at: '2026-12-10T09:00:00Z' }] })
  }));
  const result = await feed.collect(db, { boards: ['example:Example'] });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 1);
  assert.equal(writes.length, 0);
  const emptyFeed = new GreenhousePublicVacancyFeed(async () => ({ ok: true, json: async () => ({ jobs: [] }) }));
  const emptyResult = await emptyFeed.collect(db, { boards: ['example:Example'] });
  assert.equal(emptyResult.success, true);
  assert.equal(writes.length, 0);
});

test('Greenhouse feed rejects invalid dates and unsafe application URLs', async () => {
  const writes = [];
  const db = { prepare() {
    return { bind() { return { run: async () => { writes.push(true); return { meta: { changes: 1 } }; } }; } };
  } };
  const feed = new GreenhousePublicVacancyFeed(async () => ({ ok: true, json: async () => ({ jobs: [
    { id: 1, title: 'Role A', updated_at: 'not-a-date', location: { name: 'Soweto' }, absolute_url: 'https://jobs.example.com/1' },
    { id: 2, title: 'Role B', updated_at: '2026-12-10T09:00:00Z', location: { name: 'Soweto' }, absolute_url: 'http://unsafe.example/2' }
  ] }) }));
  const result = await feed.collect(db, { boards: ['example:Example'] });
  assert.equal(result.fetched, 0);
  assert.equal(result.skipped, 2);
  assert.equal(writes.length, 0);
});


test('Adzuna query rotation does not starve configured terms behind five seeker roles', () => {
  const first = selectAdzunaSearchTerms(
    ['teacher', 'driver', 'nurse', 'accountant', 'electrician'],
    ['jobs', 'internships', 'learnerships'],
    0
  );
  const second = selectAdzunaSearchTerms(
    ['teacher', 'driver', 'nurse', 'accountant', 'electrician'],
    ['jobs', 'internships', 'learnerships'],
    first.nextConfiguredCursor
  );
  assert.deepEqual(first.terms, ['teacher', 'driver', 'nurse', 'accountant', 'jobs']);
  assert.deepEqual(second.terms, ['teacher', 'driver', 'nurse', 'accountant', 'internships']);
  assert.equal(first.terms.length, 5);
  assert.equal(second.terms.length, 5);
});

test('Adzuna query rotation uses all configured terms when no seeker roles exist', () => {
  const selected = selectAdzunaSearchTerms([], ['graduate', 'internships', 'learnerships', 'no experience', 'entry level'], 2);
  assert.deepEqual(selected.terms, ['learnerships', 'no experience', 'entry level', 'graduate', 'internships']);
});

test('Adzuna query rotation deduplicates terms and backfills from remaining seeker roles', () => {
  const selected = selectAdzunaSearchTerms(
    ['teacher', 'driver', 'nurse', 'accountant', 'electrician'],
    ['teacher', 'jobs'],
    0
  );
  assert.equal(selected.terms.length, 5);
  assert.deepEqual(selected.terms, ['teacher', 'driver', 'nurse', 'accountant', 'jobs']);
});


test('scheduled feed health rejects disabled sources instead of recording success', () => {
  assert.throws(
    () => assertEmploymentFeedResult('ADZUNA', { success: false, status: 'SOURCE_PERMISSION_REQUIRED' }),
    /EMPLOYMENT_FEED_ADZUNA_SOURCE_PERMISSION_REQUIRED/
  );
});

test('scheduled feed health rejects partial provider failures', () => {
  assert.throws(
    () => assertEmploymentFeedResult('GOVPOSTS', { success: true, feeds: 2, errors: [{ feed: 'one', error: 'HTTP 503' }] }),
    /EMPLOYMENT_FEED_GOVPOSTS_PARTIAL_FAILURE_1/
  );
});

test('scheduled feed health accepts a completed feed with no matching vacancies', () => {
  assert.deepEqual(
    assertEmploymentFeedResult('ADZUNA', { success: true, fetched: 0, stored: 0, errors: [] }),
    { success: true, fetched: 0, stored: 0, errors: [] }
  );
});


test('scheduled feed failure carries structured metrics for the health report', () => {
  assert.throws(
    () => assertEmploymentFeedResult('ADZUNA', {
      success: true, fetched: 12, stored: 9, skipped: 3,
      errors: [{ reason: 'provider timeout' }]
    }),
    (error) => {
      assert.equal(error.code, 'PARTIAL_FEED_FAILURE');
      assert.deepEqual(error.resultSummary, {
        success: true, fetched: 12, stored: 9, skipped: 3,
        errors: [{ reason: 'provider timeout' }]
      });
      return true;
    }
  );
});
