import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';

const token = 'this-is-a-long-test-secret-token-123456';

function limitedDb() {
  return {
    prepare() {
      return {
        bind() {
          return {
            async first() { return { hit_count: 999 }; }
          };
        }
      };
    }
  };
}

test('MCP endpoint enforces a persistent per-IP and per-token rate limit', async () => {
  const response = await worker.fetch(new Request('https://mrai.test/api/v25/mcp/rpc', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' })
  }), { MCP_API_TOKEN: token, DB: limitedDb() }, {});
  assert.equal(response.status, 429);
  assert.equal((await response.json()).error, 'RATE_LIMITED');
});

test('A2A endpoint fails closed when its rate-limit database is unavailable', async () => {
  const response = await worker.fetch(new Request('https://mrai.test/api/v25/a2a/interop', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ query: 'find an agent' })
  }), { A2A_API_TOKEN: token }, {});
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'RATE_LIMITED');
});
