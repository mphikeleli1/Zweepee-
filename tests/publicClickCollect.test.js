import test from 'node:test';
import assert from 'node:assert/strict';
import { CLICK_COLLECT_BRANDS, PublicClickCollectAdapter, PublicClickCollectNetwork } from '../src/commerce/publicClickCollect.js';

test('broad South African restaurant categories are registered without restaurant API credentials', () => {
  assert.ok(Object.keys(CLICK_COLLECT_BRANDS).length >= 25);
  assert.ok(Object.values(CLICK_COLLECT_BRANDS).some(brand => brand.category === 'Pizza'));
  assert.ok(Object.values(CLICK_COLLECT_BRANDS).some(brand => brand.category === 'Seafood'));
  assert.ok(Object.values(CLICK_COLLECT_BRANDS).some(brand => brand.category === 'Desserts'));
  const network = new PublicClickCollectNetwork();
  assert.equal(network.get('burger_king').isConfigured(), false);
});

test('public channel discovery fails closed until browser execution service is configured', async () => {
  const adapter = new PublicClickCollectAdapter('steers');
  assert.deepEqual(await adapter.discover({ area: 'Sandton' }), {
    available: false, code: 'PUBLIC_CHECKOUT_AUTOMATION_NOT_CONFIGURED'
  });
});

test('adapter rejects non-official domains and insecure URLs', async () => {
  const adapter = new PublicClickCollectAdapter('nandos', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, channelUrl: 'https://fake-nandos.example/menu' }))
  });
  const result = await adapter.discover({ area: 'Rosebank' });
  assert.equal(result.available, false);
  assert.equal(result.code, 'UNVERIFIED_CUSTOMER_CHANNEL');
});

test('adapter sends a generic public customer checkout task, not a restaurant API request', async () => {
  let request;
  const adapter = new PublicClickCollectAdapter('burger_king', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (url, options) => {
      request = { url, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({
        ok: true, channelUrl: 'https://burgerking.co.za/order', branch: 'Sandton',
        channelType: 'WEB'
      }), { status: 200 });
    }
  });
  const result = await adapter.discover({ area: 'Sandton' });
  assert.equal(result.available, true);
  assert.equal(result.channelUrl, 'https://burgerking.co.za/order');
  assert.equal(request.body.contract, 'mrai.public-click-collect.v1');
  assert.deepEqual(request.body.allowedHosts, ['burgerking.co.za']);
  assert.equal(request.body.operation, 'discover');
});

test('catalog only returns identified, priced, available live menu items', async () => {
  const adapter = new PublicClickCollectAdapter('kfc', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({
      ok: true, items: [
        { id: 'a', name: 'Burger meal', priceCents: 8990, available: true },
        { id: 'b', name: 'Unknown price', available: true },
        { id: 'c', name: 'Sold out', priceCents: 5000, available: false }
      ]
    }))
  });
  const items = await adapter.fetchCatalog({ channelUrl: 'https://kfc.co.za/order' });
  assert.equal(items.length, 1);
  assert.equal(items[0].priceCents, 8990);
  assert.equal(items[0].source, 'LIVE_PUBLIC_CHANNEL');
});

test('order submission requires explicit approval and verified provider evidence', async () => {
  const adapter = new PublicClickCollectAdapter('mcdonalds', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.fulfilment, 'CLICK_AND_COLLECT');
      return new Response(JSON.stringify({
        ok: true, orderReference: 'MCD-123', status: 'ACCEPTED',
        collectionCode: '4821', evidenceId: 'receipt-proof-1',
        receiptUrl: 'https://mcdonalds.co.za/receipt/123'
      }));
    }
  });
  const rejected = await adapter.placeOrder({ channelUrl: 'https://mcdonalds.co.za/order', items: [] });
  assert.equal(rejected.success, false);
  const placed = await adapter.placeOrder({
    channelUrl: 'https://mcdonalds.co.za/order',
    customerApprovalId: 'approval-1',
    idempotencyKey: 'order-1',
    items: [{ id: 'meal-1', quantity: 1 }]
  });
  assert.equal(placed.success, true);
  assert.equal(placed.collectionCode, '4821');
  assert.equal(placed.evidenceId, 'receipt-proof-1');
});

test('order submission never reports success for unverified or rejected responses', async () => {
  const adapter = new PublicClickCollectAdapter('hungry_lion', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, status: 'PENDING' }))
  });
  const result = await adapter.placeOrder({
    channelUrl: 'https://hungrylion.co.za/order',
    customerApprovalId: 'approval-1',
    items: [{ id: 'meal-1', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.code, 'ORDER_CONFIRMATION_NOT_VERIFIED');
});

test('network discovery attempts all supported chains independently', async () => {
  const network = new PublicClickCollectNetwork();
  const results = await network.discoverAll({ area: 'Johannesburg' });
  assert.equal(results.length, Object.keys(CLICK_COLLECT_BRANDS).length);
  assert.ok(results.every(result => result.available === false));
});
