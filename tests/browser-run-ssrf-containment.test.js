import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudflareBrowserRunBridge } from '../src/commerce/cloudflareBrowserRun.js';

test('retailer catalogue navigation is constrained to the verified host', async () => {
  let guardrails;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire(options) { guardrails = options.guardrails; return { sessionId: 'retailer-session' }; },
      async script() { return new Response(JSON.stringify({ success: true, result: {
        items: [], sourceUrl: 'https://shop.example.com/products', checkedAt: Date.now()
      } })); },
      async closeSession() {}
    }
  });
  const result = await bridge.catalog({
    channelUrl: 'https://shop.example.com/products',
    verifiedHost: 'example.com'
  });
  assert.deepEqual(guardrails, { allowedDomains: ['example.com', '*.example.com'] });
  assert.equal(result.ok, true);
});

test('retailer catalogue rejects public-suffix roots before acquiring a browser', async () => {
  let acquired = 0;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire() { acquired++; throw new Error('must not acquire'); },
      async script() { throw new Error('must not execute'); }
    }
  });
  const result = await bridge.catalog({
    channelUrl: 'https://attacker.co.za/products',
    verifiedHost: 'co.za'
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNVERIFIED_CUSTOMER_CHANNEL');
  assert.equal(acquired, 0);
});

test('public discovery cache avoids repeating identical area searches', async () => {
  const entries = new Map();
  let acquisitions = 0;
  const bridge = new CloudflareBrowserRunBridge({
    CATALOG_CACHE_KV: {
      async get(key) { return entries.get(key) || null; },
      async put(key, value) { entries.set(key, value); }
    },
    BROWSER: {
      async acquire() { acquisitions++; return { sessionId: 'discovery-session' }; },
      async script() {
        return new Response(JSON.stringify({ success: true, result: {
          candidates: [{ url: 'https://shop.example.com', title: 'Shop' }],
          checkedAt: Date.now()
        } }));
      },
      async closeSession() {}
    }
  });
  const first = await bridge.discover({ query: 'pizza', area: 'Sandton' });
  const second = await bridge.discover({ query: 'pizza', area: 'Sandton' });
  assert.equal(first.cacheHit, false);
  assert.equal(second.cacheHit, true);
  assert.equal(second.candidates.length, 1);
  assert.equal(acquisitions, 1);
});
