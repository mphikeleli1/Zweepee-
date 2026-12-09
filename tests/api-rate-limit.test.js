import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeApiRateLimit } from '../src/security/apiRateLimit.js';

test('API rate limiter uses an atomic D1 upsert and hashes the IP bucket', async () => {
  let statement = '';
  let values = [];
  const db = {
    prepare(sql) {
      statement = sql;
      return { bind(...args) { values = args; return { async first() { return { hit_count: 3 }; } }; } };
    }
  };
  const request = { headers: new Headers({ 'CF-Connecting-IP': '203.0.113.10' }) };
  const result = await consumeApiRateLimit(db, request, 'admin-test', { limit: 5, windowMs: 60000 });
  assert.equal(result.allowed, true);
  assert.equal(result.remaining, 2);
  assert.match(statement, /ON CONFLICT\(bucket_key\) DO UPDATE/);
  assert.match(statement, /RETURNING hit_count/);
  assert.equal(values[0].includes('203.0.113.10'), false);
});

test('API rate limiter blocks requests beyond the configured limit', async () => {
  const db = {
    prepare() {
      return { bind() { return { async first() { return { hit_count: 9 }; } }; } };
    }
  };
  const result = await consumeApiRateLimit(db, { headers: new Headers() }, 'admin-test', { limit: 8, windowMs: 300000 });
  assert.equal(result.allowed, false);
  assert.equal(result.remaining, 0);
});
