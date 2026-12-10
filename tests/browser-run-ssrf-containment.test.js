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
