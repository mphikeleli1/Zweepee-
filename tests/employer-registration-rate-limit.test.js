import test from 'node:test';
import assert from 'node:assert/strict';
import { submitEmployerRegistration } from '../src/employment/leverCredentials.js';

const validBody = {
  companyName: 'Example Engineering',
  contactName: 'Alex Example',
  contactEmail: 'alex@example.co.za',
  contactPhone: '+27820000000'
};

function request(ip = '203.0.113.10') {
  return new Request('https://mrai.test/api/v25/employer/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(validBody)
  });
}

function fakeDb({ hitCount = 1, duplicate = null } = {}) {
  const statements = [];
  return {
    statements,
    prepare(sql) {
      return { bind: (...args) => ({
        first: async () => {
          statements.push({ kind: 'first', sql, args });
          if (sql.includes('api_rate_limit_buckets')) return { hit_count: hitCount };
          if (sql.includes('employment_employer_registration_requests')) return duplicate;
          throw new Error('Unexpected SELECT');
        },
        run: async () => {
          statements.push({ kind: 'run', sql, args });
          return { meta: { changes: 1 } };
        }
      }) };
    }
  };
}

test('employer registration uses atomic D1 IP and email rate-limit buckets', async () => {
  const db = fakeDb();
  const result = await submitEmployerRegistration({ request: request(), env: { DB: db } });
  assert.equal(result.status, 202);
  const buckets = db.statements.filter(x => x.sql.includes('api_rate_limit_buckets'));
  assert.equal(buckets.length, 2);
  assert.ok(buckets.every(x => /ON CONFLICT\(bucket_key\) DO UPDATE/.test(x.sql)));
  assert.ok(buckets.every(x => !x.args.join('|').includes('alex@example.co.za')));
  assert.ok(db.statements.some(x => x.sql.includes('INSERT INTO employment_employer_registration_requests')));
});

test('employer registration rejects an exhausted D1 rate-limit bucket before inserting', async () => {
  const db = fakeDb({ hitCount: 6 });
  const result = await submitEmployerRegistration({ request: request(), env: { DB: db } });
  assert.equal(result.status, 429);
  assert.equal(result.body.status, 'REGISTRATION_RATE_LIMITED');
  assert.equal(db.statements.some(x => x.sql.includes('INSERT INTO employment_employer_registration_requests')), false);
});

test('employer registration fails closed when durable rate limiting is unavailable', async () => {
  const db = { prepare(sql) { if (sql.includes('api_rate_limit_buckets')) throw new Error('missing migration'); return { bind: () => ({ first: async () => null }) }; } };
  const result = await submitEmployerRegistration({ request: request(), env: { DB: db } });
  assert.equal(result.status, 503);
  assert.equal(result.body.status, 'REGISTRATION_RATE_LIMIT_UNAVAILABLE');
});
