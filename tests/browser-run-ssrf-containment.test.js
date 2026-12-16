import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudflareBrowserRunBridge } from '../src/commerce/cloudflareBrowserRun.js';

test('retailer catalogue uses Browser Run domain guardrails and closes its session', async () => {
  let acquired = 0;
  let closed = false;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire(options) {
        acquired++;
        assert.deepEqual(options.guardrails, { allowedDomains: ['shop.example.com', '*.shop.example.com'] });
        return { sessionId: 'catalogue-session' };
      },
      async script(code, options) {
        assert.equal(options.sessionId, 'catalogue-session');
        assert.ok(code.includes('shop.example.com'));
        return new Response(JSON.stringify({ success: true, result: {
          ok: true, currency: 'ZAR', checkedAt: Date.now(),
          items: [{ id: 'sku-1', name: 'Product', priceCents: 1000, available: true }]
        } }));
      },
      async closeSession(id) { closed = id === 'catalogue-session'; }
    }
  });
  const result = await bridge.catalog({
    channelUrl: 'https://shop.example.com/products',
    verifiedHost: 'shop.example.com'
  });
  assert.equal(result.ok, true);
  assert.equal(result.items.length, 1);
  assert.equal(acquired, 1);
  assert.equal(closed, true);
});

test('retailer catalogue rejects public-suffix roots before acquiring a browser', async () => {
  let acquired = 0;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: { async acquire() { acquired++; throw new Error('must not acquire'); } }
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

test('Browser Run is configured only when both acquire and script are callable', () => {
  const acquireOnly = new CloudflareBrowserRunBridge({
    BROWSER: { async acquire() { return { sessionId: 'test' }; } }
  });
  const scriptOnly = new CloudflareBrowserRunBridge({
    BROWSER: { async script() { return new Response('{}'); } }
  });
  const complete = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire() { return { sessionId: 'test' }; },
      async script() { return new Response('{}'); }
    }
  });
  assert.equal(acquireOnly.isConfigured(), false);
  assert.equal(scriptOnly.isConfigured(), false);
  assert.equal(complete.isConfigured(), true);
});
