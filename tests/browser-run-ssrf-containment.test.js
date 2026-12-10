import test from 'node:test';
import assert from 'node:assert/strict';
import { CloudflareBrowserRunBridge } from '../src/commerce/cloudflareBrowserRun.js';

test('catalogue navigation fails closed until DNS/IP egress protection is proven', async () => {
  let acquired = false;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      async acquire() { acquired = true; throw new Error('must not acquire'); },
      async script() { throw new Error('must not execute'); }
    }
  });

  const result = await bridge.catalog({
    channelUrl: 'https://shop.example.com/products',
    verifiedHost: 'shop.example.com'
  });

  assert.deepEqual(result, {
    ok: false,
    code: 'BROWSER_CATALOG_NETWORK_BOUNDARY_UNVERIFIED'
  });
  assert.equal(acquired, false);
});
