import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudflareBrowserRunBridge } from '../src/commerce/cloudflareBrowserRun.js';

test('catalogue navigation is restricted by Browser Run hostname guardrails', async () => {
  let acquired = false;
  let executed = false;
  let closed = false;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire(options) {
        acquired = true;
        assert.deepEqual(options.guardrails, {
          allowedDomains: ['shop.example.com', '*.shop.example.com']
        });
        return { sessionId: 'guarded-session' };
      },
      async script(code, options) {
        executed = true;
        assert.equal(options.sessionId, 'guarded-session');
        assert.match(code, /page\.goto\(url/);
        return new Response(JSON.stringify({
          success: true,
          result: {
            items: [{ id: 'item-1', name: 'Test item', priceCents: 1234, available: true, currency: 'ZAR' }],
            checkedAt: Date.now()
          }
        }));
      },
      async closeSession(id) { closed = id === 'guarded-session'; }
    }
  });

  const result = await bridge.catalog({
    channelUrl: 'https://shop.example.com/products',
    verifiedHost: 'shop.example.com'
  });

  assert.equal(acquired, true);
  assert.equal(executed, true);
  assert.equal(closed, true);
  assert.equal(result.ok, true);
  assert.equal(result.items[0].priceCents, 1234);
});

test('catalogue navigation still rejects public-suffix roots before acquiring a browser', async () => {
  let acquired = false;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire() { acquired = true; throw new Error('must not acquire'); },
      async script() { throw new Error('must not execute'); }
    }
  });
  const result = await bridge.catalog({
    channelUrl: 'https://attacker.co.za/products',
    verifiedHost: 'co.za'
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNSAFE_VERIFIED_HOST');
  assert.equal(acquired, false);
});


test('public catalogue cache avoids repeat Browser Run sessions while data is fresh', async () => {
  const entries = new Map();
  let acquisitions = 0;
  const cache = {
    async get(key) { return entries.get(key) || null; },
    async put(key, value) { entries.set(key, value); }
  };
  const bridge = new CloudflareBrowserRunBridge({
    CATALOG_CACHE_KV: cache,
    BROWSER: {
      async acquire() { acquisitions++; return { sessionId: `session-${acquisitions}` }; },
      async script() {
        return new Response(JSON.stringify({ success: true, result: {
          title: 'Shop', url: 'https://shop.example.com/menu',
          items: [{ id: 'meal-1', name: 'Meal', priceCents: 12500, available: true, currency: 'ZAR' }],
          checkedAt: Date.now()
        } }));
      },
      async closeSession() {}
    }
  });
  const input = { channelUrl: 'https://shop.example.com/menu', verifiedHost: 'shop.example.com' };
  const first = await bridge.catalog(input);
  const second = await bridge.catalog(input);
  assert.equal(first.cacheHit, false);
  assert.equal(second.cacheHit, true);
  assert.equal(second.items[0].priceCents, 12500);
  assert.equal(acquisitions, 1);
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

test('public ordering cache failures never block a fresh browser lookup', async () => {
  let acquisitions = 0;
  const bridge = new CloudflareBrowserRunBridge({
    CATALOG_CACHE_KV: {
      async get() { throw new Error('KV unavailable'); },
      async put() { throw new Error('KV unavailable'); }
    },
    BROWSER: {
      async acquire() { acquisitions++; return { sessionId: 'fallback-session' }; },
      async script() {
        return new Response(JSON.stringify({ success: true, result: {
          title: 'Shop', url: 'https://shop.example.com/menu', items: [], checkedAt: Date.now()
        } }));
      },
      async closeSession() {}
    }
  });
  const result = await bridge.catalog({
    channelUrl: 'https://shop.example.com/menu', verifiedHost: 'shop.example.com'
  });
  assert.equal(result.ok, true);
  assert.equal(result.cacheHit, false);
  assert.equal(acquisitions, 1);
});


test('concurrent identical catalogue requests share one Browser Run session', async () => {
  let acquisitions = 0;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire() { acquisitions++; return { sessionId: 'shared-session' }; },
      async script() {
        await gate;
        return new Response(JSON.stringify({ success: true, result: {
          title: 'Shop', url: 'https://shop.example.com/menu', items: [],
          checkedAt: Date.now()
        } }));
      },
      async closeSession() {}
    }
  });
  const input = { channelUrl: 'https://shop.example.com/menu', verifiedHost: 'shop.example.com' };
  const first = bridge.catalog(input);
  const second = bridge.catalog(input);
  await Promise.resolve();
  await Promise.resolve();
  release();
  const [a, b] = await Promise.all([first, second]);
  assert.equal(a.ok, true);
  assert.equal(b.ok, true);
  assert.equal(acquisitions, 1);
});
