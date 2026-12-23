import test from 'node:test';
import assert from 'node:assert/strict';
import { CLICK_COLLECT_BRANDS, AnyPublicBusinessAdapter, AnyPublicFoodBusinessAdapter, PublicClickCollectAdapter, PublicClickCollectNetwork } from '../src/commerce/publicClickCollect.js';
import { CloudflareBrowserRunBridge } from '../src/commerce/cloudflareBrowserRun.js';

test('national chain discovery explicitly prioritises major food, grocery, pharmacy and retail groups', async () => {
  const { NATIONAL_CHAIN_TARGETS } = await import('../src/commerce/publicClickCollect.js');
  for (const name of [
    'KFC', "McDonald's", 'Steers', "Nando's", 'Debonairs Pizza', 'Burger King',
    'Hungry Lion', 'Chicken Licken', 'Fishaways', 'Dis-Chem', 'Clicks',
    'Shoprite', 'Checkers', 'Pick n Pay', 'Woolworths', 'SPAR', 'Boxer Superstores'
  ]) assert.ok(NATIONAL_CHAIN_TARGETS.includes(name), name);

  let request;
  const adapter = new AnyPublicBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (url, options) => {
      request = JSON.parse(options.body);
      return new Response(JSON.stringify({
        ok: true, businessVerified: true, businessName: 'Dis-Chem',
        channelUrl: 'https://orders.example-pharmacy.co.za/collect',
        verifiedHost: 'example-pharmacy.co.za', identityEvidenceId: 'proof',
        fulfilment: 'CLICK_AND_COLLECT'
      }));
    }
  });
  await adapter.discover({ query: 'Dis-Chem', area: 'Sandton' });
  assert.ok(request.priorityChains.includes('Dis-Chem'));
  assert.ok(request.priorityChains.includes('Chicken Licken'));
});

test('KFC has a verified official ordering handoff when mrAI automation is unavailable', () => {
  assert.equal(CLICK_COLLECT_BRANDS.kfc.orderUrl, 'https://order.kfc.co.za');
});

test('broad South African restaurant categories are registered without restaurant API credentials', () => {
  assert.ok(Object.keys(CLICK_COLLECT_BRANDS).length >= 25);
  assert.ok(Object.values(CLICK_COLLECT_BRANDS).some(brand => brand.category === 'Pizza'));
  assert.ok(Object.values(CLICK_COLLECT_BRANDS).some(brand => brand.category === 'Seafood'));
  assert.ok(Object.values(CLICK_COLLECT_BRANDS).some(brand => brand.category === 'Desserts'));
  const network = new PublicClickCollectNetwork();
  assert.equal(network.get('burger_king').isConfigured(), false);
});

test('fixed-brand discovery uses native Browser Run and filters candidates to official brand domains', async () => {
  let acquired = false;
  const adapter = new PublicClickCollectAdapter('steers', {
    env: { BROWSER: {
      acquire: async options => {
        acquired = true;
        assert.deepEqual(options.guardrails, { allowedDomains: ['google.com', '*.google.com'] });
        return { sessionId: 'brand-discovery-session' };
      },
      script: async () => new Response(JSON.stringify({ success: true, result: {
        checkedAt: Date.now(),
        candidates: [
          { url: 'https://app.steers.co.za/collection', title: 'Steers order online' },
          { url: 'https://fake-steers.example/menu', title: 'Steers menu' }
        ]
      }})),
      closeSession: async () => {}
    } }
  });
  const result = await adapter.discover({ area: 'Sandton' });
  assert.equal(acquired, true);
  assert.equal(result.available, false);
  assert.equal(result.code, 'HUMAN_SELECTION_REQUIRED');
  assert.deepEqual(result.candidates.map(x => x.url), ['https://app.steers.co.za/collection']);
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
        branchId: 'branch-sandton-01', channelType: 'WEB'
      }), { status: 200 });
    }
  });
  const result = await adapter.discover({ area: 'Sandton' });
  assert.equal(result.available, true);
  assert.equal(result.channelUrl, 'https://burgerking.co.za/order');
  assert.equal(result.branchId, 'branch-sandton-01');
  assert.equal(request.body.contract, 'mrai.public-click-collect.v1');
  assert.deepEqual(request.body.allowedHosts, ['burgerking.co.za']);
  assert.equal(request.body.operation, 'discover');
});

test('fixed-brand catalogue uses the configured bridge and returns only fresh priced available items', async () => {
  let request;
  const adapter = new PublicClickCollectAdapter('kfc', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (_url, options) => {
      request = JSON.parse(options.body);
      return new Response(JSON.stringify({ ok: true, currency: 'ZAR', checkedAt: Date.now(), items: [
        { id: 'meal-1', name: 'Zinger Meal', priceCents: 8990, available: true },
        { id: 'meal-2', name: 'Unavailable', priceCents: 5000, available: false },
        { id: 'meal-3', name: 'No price', available: true }
      ] }));
    }
  });
  const items = await adapter.fetchCatalog({ channelUrl: 'https://kfc.co.za/order', branchId: 'kfc-sandton-01' });
  assert.equal(request.operation, 'catalog');
  assert.equal(request.branchId, 'kfc-sandton-01');
  assert.equal(request.channelUrl, 'https://kfc.co.za/order');
  assert.deepEqual(items.map(item => item.id), ['meal-1']);
  assert.equal(items[0].storeName, 'KFC');
  assert.equal(items[0].source, 'PUBLIC_CLICK_COLLECT');
});

test('public checkout rejects oversized baskets, duplicate lines and excessive quantities', async () => {
  let calls = 0;
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
  };
  const fixed = new PublicClickCollectAdapter('kfc', {
    env, fetchImpl: async () => { calls += 1; return new Response('{}'); }
  });
  const open = new AnyPublicBusinessAdapter({
    env, fetchImpl: async () => { calls += 1; return new Response('{}'); }
  });
  const discovery = {
    businessId: '42', businessName: 'Example Kitchen',
    channelUrl: 'https://orders.example-kitchen.co.za/menu',
    verifiedHost: 'example-kitchen.co.za', identityEvidenceId: 'proof',
    fulfilment: 'CLICK_AND_COLLECT'
  };
  const common = { customerApprovalId: 'approval-1', idempotencyKey: 'order-1' };
  const invalidBaskets = [
    Array.from({ length: 21 }, (_, i) => ({ id: 'item-' + i, quantity: 1 })),
    [{ id: 'item-1', quantity: 21 }],
    [{ id: 'item-1', quantity: 1 }, { id: 'item-1', quantity: 2 }]
  ];
  for (const items of invalidBaskets) {
    assert.equal((await fixed.placeOrder({
      ...common, channelUrl: 'https://kfc.co.za/order', items
    })).code, 'CUSTOMER_APPROVAL_AND_VALID_ITEMS_REQUIRED');
    assert.equal((await open.placeOrder(discovery, { ...common, items })).code, 'CUSTOMER_APPROVAL_AND_VALID_ITEMS_REQUIRED');
  }
  assert.equal(calls, 0);
});

test('fixed-brand and open-world checkout refuse order submission without a valid idempotency key', async () => {
  let calls = 0;
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
  };
  const fixed = new PublicClickCollectAdapter('kfc', {
    env, fetchImpl: async () => { calls += 1; return new Response('{}'); }
  });
  const open = new AnyPublicBusinessAdapter({
    env, fetchImpl: async () => { calls += 1; return new Response('{}'); }
  });
  const discovery = {
    businessId: '42', businessName: 'Example Kitchen',
    channelUrl: 'https://orders.example-kitchen.co.za/menu',
    verifiedHost: 'example-kitchen.co.za', identityEvidenceId: 'proof',
    fulfilment: 'CLICK_AND_COLLECT'
  };
  assert.equal((await fixed.placeOrder({
    channelUrl: 'https://kfc.co.za/order', customerApprovalId: 'approval-1',
    items: [{ id: 'meal-1', quantity: 1 }]
  })).code, 'IDEMPOTENCY_KEY_REQUIRED');
  assert.equal((await fixed.placeOrder({
    channelUrl: 'https://kfc.co.za/order', customerApprovalId: 'approval-1',
    idempotencyKey: 'x'.repeat(129), items: [{ id: 'meal-1', quantity: 1 }]
  })).code, 'IDEMPOTENCY_KEY_REQUIRED');
  assert.equal((await open.placeOrder(discovery, {
    customerApprovalId: 'approval-1', items: [{ id: 'meal-1', quantity: 1 }]
  })).code, 'IDEMPOTENCY_KEY_REQUIRED');
  assert.equal(calls, 0);
});

test('fixed-brand and open-world adapters bound untrusted automation response bodies', async () => {
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
  };
  const oversized = () => new Response(' '.repeat(300 * 1024), {
    status: 200, headers: { 'Content-Length': String(300 * 1024) }
  });
  const fixed = new PublicClickCollectAdapter('kfc', { env, fetchImpl: async () => oversized() });
  const open = new AnyPublicBusinessAdapter({ env, fetchImpl: async () => oversized() });
  assert.equal((await fixed.discover({ area: 'Sandton' })).code, 'PUBLIC_CHECKOUT_RESPONSE_INVALID');
  assert.equal((await open.discover({ query: 'restaurant', area: 'Sandton' })).code, 'PUBLIC_CHECKOUT_RESPONSE_INVALID');
});

test('fixed-brand and open-world catalogues reject missing, stale and future price timestamps', async () => {
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
  };
  for (const checkedAt of [undefined, 1, Date.now() + 10 * 60 * 1000]) {
    const fixed = new PublicClickCollectAdapter('kfc', {
      env,
      fetchImpl: async () => new Response(JSON.stringify({
        ok: true, checkedAt,
        items: [{ id: 'meal-1', name: 'Meal', priceCents: 9990, available: true }]
      }))
    });
    assert.deepEqual(await fixed.fetchCatalog({ channelUrl: 'https://kfc.co.za/order' }), []);

    const open = new AnyPublicBusinessAdapter({
      env,
      fetchImpl: async () => new Response(JSON.stringify({
        ok: true, checkedAt,
        items: [{ id: 'meal-1', name: 'Meal', priceCents: 9990, available: true }]
      }))
    });
    assert.deepEqual(await open.fetchCatalog({
      businessId: '42', businessName: 'Example Kitchen', area: 'Sandton',
      channelUrl: 'https://orders.example-kitchen.co.za/menu',
      verifiedHost: 'example-kitchen.co.za', identityEvidenceId: 'proof',
      category: 'Food'
    }), []);
  }
});

test('fixed and open-world catalogues call only the configured automation bridge with validated channels', async () => {
  const requests = [];
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
  };
  const fetchImpl = async (_url, options) => {
    requests.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true, currency: 'ZAR', checkedAt: Date.now(), items: [
      { id: 'sku-1', name: 'Verified item', priceCents: 1250, available: true }
    ] }));
  };
  const fixed = new PublicClickCollectAdapter('kfc', { env, fetchImpl });
  const open = new AnyPublicBusinessAdapter({ env, fetchImpl });
  const fixedItems = await fixed.fetchCatalog({ channelUrl: 'https://kfc.co.za/order' });
  const openItems = await open.fetchCatalog({
    businessId: 'biz-1', businessName: 'Example Shop', businessVerified: true, area: 'Sandton',
    channelUrl: 'https://shop.example.co.za/menu', verifiedHost: 'example.co.za',
    identityEvidenceId: 'identity-1', fulfilment: 'CLICK_AND_COLLECT'
  });
  assert.equal(fixedItems.length, 1);
  assert.equal(openItems.length, 1);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].brandId, 'kfc');
  assert.equal(requests[1].businessId, 'biz-1');
  const invalid = await open.fetchCatalog({ channelUrl: 'https://attacker.invalid/menu', verifiedHost: 'example.co.za', identityEvidenceId: 'proof', fulfilment: 'CLICK_AND_COLLECT' });
  assert.deepEqual(invalid, []);
  assert.equal(requests.length, 2);
});

test('fixed-brand automatic checkout remains disabled until end-to-end verification', async () => {
  let calls = 0;
  const adapter = new PublicClickCollectAdapter('mcdonalds', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => { calls++; return new Response(JSON.stringify({ ok: true, orderReference: 'MCD-123', status: 'ACCEPTED', evidenceId: 'proof' })); }
  });
  const result = await adapter.placeOrder({
    channelUrl: 'https://mcdonalds.co.za/order', customerApprovalId: 'approval-1',
    idempotencyKey: 'order-1', items: [{ id: 'meal-1', quantity: 1 }]
  });
  assert.deepEqual(result, { success: false, code: 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED' });
  assert.equal(calls, 0);
});test('fixed-brand checkout requires durable provider evidence before reporting success', async () => {
  const adapter = new PublicClickCollectAdapter('kfc', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({
      ok: true, orderReference: 'KFC-123', status: 'ACCEPTED'
    }))
  });
  const result = await adapter.placeOrder({
    channelUrl: 'https://kfc.co.za/order',
    customerApprovalId: 'approval-1',
    idempotencyKey: 'kfc-order-123',
    items: [{ id: 'meal-1', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.code, 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED');
});

test('order submission never reports success for unverified or rejected responses', async () => {
  const adapter = new PublicClickCollectAdapter('hungry_lion', {
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({ ok: true, status: 'PENDING' }))
  });
  const result = await adapter.placeOrder({
    channelUrl: 'https://hungrylion.co.za/order',
    customerApprovalId: 'approval-1',
    idempotencyKey: 'order-hungry-lion-1',
    items: [{ id: 'meal-1', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.code, 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED');
});

test('network discovery requires explicit brands and caps sequential fan-out at three', async () => {
  const network = new PublicClickCollectNetwork();
  let calls = 0;
  for (const adapter of network.adapters.values()) {
    const original = adapter.discover.bind(adapter);
    adapter.discover = async (...args) => { calls++; return original(...args); };
  }
  assert.deepEqual(await network.discoverAll({ area: 'Johannesburg' }), []);
  assert.equal(calls, 0);
  const results = await network.discoverAll({
    area: 'Johannesburg',
    brandIds: ['kfc', 'steers', 'nandos', 'mcdonalds', 'kfc']
  });
  assert.equal(results.length, 3);
  assert.equal(calls, 3);
  assert.deepEqual(results.map(result => result.brandId), ['kfc', 'steers', 'nandos']);
});


test('open-world discovery verifies independent business identity and public channel before listing it', async () => {
  let request;
  const adapter = new AnyPublicBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (url, options) => {
      request = JSON.parse(options.body);
      return new Response(JSON.stringify({
        ok: true,
        businessVerified: true,
        businessId: 'independent-42',
        businessName: 'Mama Zanele Seafood',
        category: 'Flowers',
        branch: 'Berea',
        channelUrl: 'https://orders.mamazaneseafood.co.za/menu',
        verifiedHost: 'mamazaneseafood.co.za',
        channelType: 'WEB',
        identityEvidenceId: 'business-proof-42',
        fulfilment: 'CLICK_AND_COLLECT'
      }));
    }
  });
  const result = await adapter.discover({ query: 'seafood', area: 'Berea' });
  assert.equal(result.available, true);
  assert.equal(result.businessName, 'Mama Zanele Seafood');
  assert.equal(request.discoveryMode, 'OPEN_WORLD');
  assert.ok(request.include.includes('independent_retailers'));
  assert.equal(request.businessType, 'ANY');
  assert.ok(request.supportedCategories.includes('PHARMACY'));
});

test('open-world discovery rejects unverified identities and unrelated channel hosts', async () => {
  const adapter = new AnyPublicFoodBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({
      ok: true, businessVerified: true, businessName: 'Imposter Kitchen',
      channelUrl: 'https://unrelated.example/menu',
      verifiedHost: 'real-kitchen.co.za',
      identityEvidenceId: 'proof'
    }))
  });
  const result = await adapter.discover({ query: 'Imposter Kitchen', area: 'Soweto' });
  assert.equal(result.available, false);
  assert.equal(result.code, 'BUSINESS_OR_CHANNEL_NOT_VERIFIED');
});

test('open-world catalogue retrieves a fresh catalogue for a verified public collection channel', async () => {
  let request;
  const adapter = new AnyPublicFoodBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (_url, options) => {
      request = JSON.parse(options.body);
      return new Response(JSON.stringify({ ok: true, currency: 'ZAR', checkedAt: Date.now(), items: [
        { id: '1', name: 'Seafood platter', priceCents: 18900, available: true }
      ] }));
    }
  });
  const items = await adapter.fetchCatalog({
    businessId: '42', businessName: 'Mama Zanele Seafood', businessVerified: true, area: 'Berea',
    channelUrl: 'https://orders.mamazaneseafood.co.za/menu',
    verifiedHost: 'mamazaneseafood.co.za', identityEvidenceId: 'proof',
    fulfilment: 'CLICK_AND_COLLECT'
  });
  assert.equal(request.operation, 'catalog');
  assert.equal(request.businessId, '42');
  assert.equal(items[0].name, 'Seafood platter');
});

test('open-world automatic checkout remains disabled until end-to-end verification', async () => {
  let calls = 0;
  const adapter = new AnyPublicFoodBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => { calls++; return new Response(JSON.stringify({ ok: true, orderReference: 'MZ-1042', status: 'ACCEPTED', evidenceId: 'proof' })); }
  });
  const discovery = {
    businessId: '42', businessName: 'Mama Zanele Seafood',
    channelUrl: 'https://orders.mamazaneseafood.co.za/menu',
    verifiedHost: 'mamazaneseafood.co.za', identityEvidenceId: 'proof',
    fulfilment: 'CLICK_AND_COLLECT'
  };
  const result = await adapter.placeOrder(discovery, {
    customerApprovalId: 'approved-by-customer', idempotencyKey: 'order-42',
    items: [{ id: '1', quantity: 1 }]
  });
  assert.deepEqual(result, { success: false, code: 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED' });
  assert.equal(calls, 0);
});test('universal discovery supports pharmacy, flowers and pet retail with collection only', async () => {
  let request;
  const adapter = new AnyPublicBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (url, options) => {
      request = JSON.parse(options.body);
      return new Response(JSON.stringify({
        ok: true, businessVerified: true, businessId: 'retailer-1', businessName: 'Example Pharmacy',
        category: 'Pharmacy', branch: 'Sandton City', channelUrl: 'https://orders.example-pharmacy.co.za/collect',
        verifiedHost: 'example-pharmacy.co.za', identityEvidenceId: 'identity-1', fulfilment: 'CLICK_AND_COLLECT'
      }));
    }
  });
  const found = await adapter.discover({ query: 'pharmacy', area: 'Sandton', fulfilment: 'CLICK_AND_COLLECT' });
  assert.equal(found.available, true);
  assert.equal(found.fulfilment, 'CLICK_AND_COLLECT');
  assert.ok(request.supportedCategories.includes('FLOWERS'));
  assert.ok(request.supportedCategories.includes('PET_SUPPLIES'));
  assert.equal(request.businessType, 'ANY');
});

test('universal discovery rejects businesses that cannot verify branch collection', async () => {
  const adapter = new AnyPublicBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({
      ok: true, businessVerified: true, businessName: 'Delivery Only Store',
      channelUrl: 'https://delivery.example-store.co.za', verifiedHost: 'example-store.co.za',
      identityEvidenceId: 'identity-2', fulfilment: 'DELIVERY'
    }))
  });
  const result = await adapter.discover({ query: 'pet food', area: 'Rosebank' });
  assert.equal(result.available, false);
  assert.equal(result.code, 'CLICK_AND_COLLECT_NOT_VERIFIED');
});


test('open-world merchant policy cannot be overridden by operation payload fields', async () => {
  let body;
  const adapter = new AnyPublicBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async (_url, options) => {
      body = JSON.parse(options.body);
      return new Response(JSON.stringify({ ok: true }), {
        status: 200, headers: { 'content-type': 'application/json' }
      });
    }
  });
  await adapter.call('discover_any', {
    operation: 'place_order',
    discoveryMode: 'CLOSED',
    categoryPolicy: 'ALLOWLIST_ONLY',
    unlistedCategoriesAllowed: false,
    restrictedGoodsPolicy: 'BYPASS',
    supportedCategories: ['ONLY']
  });
  assert.equal(body.operation, 'discover_any');
  assert.equal(body.discoveryMode, 'OPEN_WORLD');
  assert.equal(body.categoryPolicy, 'OPEN_WORLD');
  assert.equal(body.unlistedCategoriesAllowed, true);
  assert.equal(body.restrictedGoodsPolicy, 'CUSTOMER_MUST_COMPLETE_MERCHANT_AGE_OR_ELIGIBILITY_CHECKS');
  assert.ok(body.supportedCategories.includes('PHARMACY'));
});

test('open-world candidate verification rejects a different merchant domain returned by the runner', async () => {
  const adapter = new AnyPublicBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({
      ok: true, businessVerified: true, businessName: 'Selected Pharmacy',
      channelUrl: 'https://different-merchant.co.za/checkout',
      verifiedHost: 'different-merchant.co.za',
      identityEvidenceId: 'evidence-cross-domain',
      fulfilment: 'CLICK_AND_COLLECT'
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  });
  const result = await adapter.verifyCandidate({
    query: 'Selected Pharmacy', area: 'Sandton',
    candidate: { url: 'https://selected-pharmacy.co.za/order', title: 'Selected Pharmacy ordering' }
  });
  assert.equal(result.available, false);
  assert.equal(result.code, 'MERCHANT_CANDIDATE_VERIFICATION_FAILED');
});

test('Cloudflare Browser Run binding is used without an external browser token', async () => {
  const { CloudflareBrowserRunBridge } = await import('../src/commerce/cloudflareBrowserRun.js');
  let invoked = false;
  let closed = false;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      acquire: async options => {
        assert.deepEqual(options.guardrails, { allowedDomains: ['google.com', '*.google.com'] });
        return { sessionId: 'browser-session-test' };
      },
      script: async (code, options) => {
        invoked = code.includes('google.com/search') && options.library === 'playwright' && options.sessionId === 'browser-session-test';
        return new Response(JSON.stringify({ success: true, result: { candidates: [], checkedAt: 123 } }));
      },
      closeSession: async id => { closed = id === 'browser-session-test'; }
    }
  });
  const result = await bridge.discover({ query: 'pet shop', area: 'Sandton' });
  assert.equal(invoked, true);
  assert.equal(closed, true);
  assert.equal(result.ok, true);
  assert.equal(result.needsHumanSelection, true);
});

test('Cloudflare Browser Run refuses unverified automatic checkout', async () => {
  const { CloudflareBrowserRunBridge } = await import('../src/commerce/cloudflareBrowserRun.js');
  const bridge = new CloudflareBrowserRunBridge({ BROWSER: { script: async () => new Response('{}') } });
  const result = await bridge.placeOrder({});
  assert.equal(result.ok, false);
  assert.equal(result.code, 'HUMAN_CHECKOUT_FLOW_NOT_YET_VERIFIED');
});


test('browser-run URL validation rejects private, loopback, link-local and reserved network targets', async () => {
  const { isPublicHttps } = await import('../src/commerce/cloudflareBrowserRun.js');
  for (const value of [
    'https://localhost/', 'https://service.local/', 'https://service.internal/',
    'https://127.0.0.1/', 'https://127.1/', 'https://0x7f000001/',
    'https://10.0.0.1/', 'https://172.16.0.1/', 'https://192.168.1.1/', 'https://192.0.2.1/',
    'https://169.254.169.254/latest/meta-data/', 'https://100.64.0.1/',
    'https://224.0.0.1/', 'https://198.18.0.1/', 'https://198.51.100.8/', 'https://192.88.99.1/', 'https://203.0.113.8/',
    'https://[::1]/', 'https://[::]/', 'https://[fc00::1]/',
    'https://[fe80::1]/', 'https://[ff02::1]/', 'https://[2001:db8::1]/', 'https://[2001:10::1]/', 'https://[2001:20::1]/', 'https://[3fff::1]/', 'https://[2002:0808:0808::1]/',
    'https://user:pass@example.com/', 'http://example.com/', 'https://example.com:8443/'
  ]) assert.equal(isPublicHttps(value), false, value);
  assert.equal(isPublicHttps('https://example.co.za/path'), true);
  assert.equal(isPublicHttps('https://[2606:4700:4700::1111]/'), true);
});

test('browser-run catalogue rejects unverified roots before acquiring a browser', async () => {
  const { CloudflareBrowserRunBridge } = await import('../src/commerce/cloudflareBrowserRun.js');
  let acquired = 0;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: { acquire: async () => { acquired++; throw new Error('must not acquire'); } }
  });
  const result = await bridge.catalog({
    channelUrl: 'https://attacker.co.za/menu', verifiedHost: 'co.za'
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'UNVERIFIED_CUSTOMER_CHANNEL');
  assert.equal(acquired, 0);
});

test('browser-run catalogue uses a hostname-guarded session and returns only verified ZAR in-stock structured products', async () => {
  const { CloudflareBrowserRunBridge } = await import('../src/commerce/cloudflareBrowserRun.js');
  let scriptText = '';
  let closed = false;
  const bridge = new CloudflareBrowserRunBridge({
    BROWSER: {
      acquire: async options => {
        assert.deepEqual(options.guardrails, { allowedDomains: ['kfc.co.za', '*.kfc.co.za'] });
        return { sessionId: 'catalogue-session' };
      },
      script: async (code, options) => {
        scriptText = code;
        assert.equal(options.sessionId, 'catalogue-session');
        assert.equal(options.library, 'playwright');
        return new Response(JSON.stringify({ success: true, result: {
          ok: true, currency: 'ZAR', checkedAt: Date.now(),
          items: [{ id: 'sku-1', name: 'Zinger Meal', priceCents: 8990, available: true }]
        }}));
      },
      closeSession: async id => { closed = id === 'catalogue-session'; }
    }
  });
  const result = await bridge.catalog({
    channelUrl: 'https://kfc.co.za/order', verifiedHost: 'kfc.co.za',
    allowedHosts: ['kfc.co.za'], businessName: 'KFC', branch: 'Sandton'
  });
  assert.equal(result.ok, true);
  assert.equal(result.items[0].name, 'Zinger Meal');
  assert.equal(scriptText.includes('https://kfc.co.za/order'), true);
  assert.equal(scriptText.includes('KFC'), true);
  assert.equal(scriptText.includes('Sandton'), true);
  assert.equal(closed, true);
});

test('fixed-brand adapter uses native Browser Run catalogue without an external automation token', async () => {
  let acquired = false;
  const adapter = new PublicClickCollectAdapter('kfc', {
    env: {
      BROWSER: {
        acquire: async options => {
          acquired = true;
          assert.deepEqual(options.guardrails, { allowedDomains: ['kfc.co.za', '*.kfc.co.za'] });
          return { sessionId: 'fixed-brand-session' };
        },
        script: async () => new Response(JSON.stringify({ success: true, result: {
          ok: true, currency: 'ZAR', checkedAt: Date.now(),
          items: [{ id: 'sku-2', name: 'Zinger Burger', priceCents: 6990, available: true }]
        }})),
        closeSession: async () => {}
      }
    }
  });
  const items = await adapter.fetchCatalog({ channelUrl: 'https://kfc.co.za/order', branchId: 'sandton-1' });
  assert.equal(acquired, true);
  assert.equal(items.length, 1);
  assert.equal(items[0].storeName, 'KFC');
});

test('open-world discovery rejects a public suffix presented as a verified business domain', async () => {
  const adapter = new AnyPublicBusinessAdapter({
    env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
    fetchImpl: async () => new Response(JSON.stringify({
      ok: true, businessVerified: true, businessName: 'Unverified Store',
      channelUrl: 'https://attacker.co.za/menu', verifiedHost: 'co.za',
      identityEvidenceId: 'proof', fulfilment: 'CLICK_AND_COLLECT'
    }))
  });
  const result = await adapter.discover({ query: 'store', area: 'Johannesburg' });
  assert.equal(result.available, false);
  assert.equal(result.code, 'BUSINESS_OR_CHANNEL_NOT_VERIFIED');
});


test('fixed-brand and open-world discovery reject credentialed and nonstandard-port customer URLs', async () => {
  const credentialed = new URL('https://kfc.co.za/order');
  credentialed.username = 'demo';
  credentialed.password = 'test';
  for (const channelUrl of [credentialed.toString(), 'https://kfc.co.za:8443/order']) {
    const fixed = new PublicClickCollectAdapter('kfc', {
      env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
      fetchImpl: async () => new Response(JSON.stringify({ ok: true, channelUrl }))
    });
    assert.equal((await fixed.discover({ area: 'Sandton' })).code, 'UNVERIFIED_CUSTOMER_CHANNEL');

    const open = new AnyPublicBusinessAdapter({
      env: { CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run', CLICK_COLLECT_AUTOMATION_TOKEN: 'test' },
      fetchImpl: async () => new Response(JSON.stringify({
        ok: true, businessVerified: true, businessName: 'Test Store', channelUrl,
        verifiedHost: 'kfc.co.za', identityEvidenceId: 'proof', fulfilment: 'CLICK_AND_COLLECT'
      }))
    });
    assert.equal((await open.discover({ query: 'store', area: 'Sandton' })).code, 'BUSINESS_OR_CHANNEL_NOT_VERIFIED');
  }
});


test('public HTTPS URL guard rejects embedded credentials and nonstandard ports', async () => {
  const { isPublicHttps } = await import('../src/commerce/cloudflareBrowserRun.js');
  const credentialed = new URL('https://kfc.co.za/order');
  credentialed.username = 'demo';
  credentialed.password = 'test';
  assert.equal(isPublicHttps(credentialed.toString()), false);
  assert.equal(isPublicHttps('https://kfc.co.za:8443/order'), false);
  assert.equal(isPublicHttps('https://kfc.co.za/order'), true);
});


test('registrable host validation rejects unlisted shared public suffixes and hosting roots', async () => {
  const { isRegistrablePublicHostname } = await import('../src/commerce/cloudflareBrowserRun.js');
  for (const host of ['com.mx', 'co.ke', 'gov.uk', 'github.io', 'workers.dev', 'myshopify.com']) {
    assert.equal(isRegistrablePublicHostname(host), false, host);
  }
  for (const host of ['example.com', 'example.com.', 'shop.example.com', 'example.com.mx', 'store.github.io']) {
    assert.equal(isRegistrablePublicHostname(host), true, host);
  }
});

test('fixed-chain discovery uses configured native Browser Run and fails closed on browser errors', async () => {
  let acquired = 0;
  const adapter = new PublicClickCollectAdapter('kfc', {
    env: { BROWSER: {
      acquire: async () => { acquired++; throw new Error('must remain unused'); },
      script: async () => { throw new Error('must remain unused'); }
    } }
  });
  assert.equal(adapter.isConfigured(), true);
  const result = await adapter.discover({ area: 'Sandton' });
  assert.equal(result.available, false);
  assert.equal(result.code, 'BROWSER_RUN_FAILED');
  assert.equal(acquired, 1);
});;

test('fixed-chain and open-world automation requests reject redirects and carry a bounded timeout', async () => {
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
  };
  for (const adapter of [
    new PublicClickCollectAdapter('kfc', { env, fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      assert.equal(options.signal.aborted, false);
      return new Response(JSON.stringify({ ok: true }));
    }}),
    new AnyPublicBusinessAdapter({ env, fetchImpl: async (url, options) => {
      assert.equal(options.redirect, 'error');
      assert.ok(options.signal instanceof AbortSignal);
      assert.equal(options.signal.aborted, false);
      return new Response(JSON.stringify({ ok: true }));
    }})
  ]) {
    const result = await adapter.call('health_check');
    assert.equal(result.ok, true);
  }
});

test('fixed-chain and open-world automation network failures return controlled errors', async () => {
  const env = {
    CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
    CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
  };
  for (const adapter of [
    new PublicClickCollectAdapter('kfc', { env, fetchImpl: async () => { throw new Error('network down'); } }),
    new AnyPublicBusinessAdapter({ env, fetchImpl: async () => { throw new Error('network down'); } })
  ]) {
    const result = await adapter.call('health_check');
    assert.deepEqual(result, { ok: false, code: 'PUBLIC_CHECKOUT_AUTOMATION_UNAVAILABLE' });
  }
});

test('customer checkout handoff keeps a guarded browser session alive and returns a short-lived Live View link', async () => {
  const calls = [];
  const env = { BROWSER: {
    acquire: async options => { calls.push(['acquire', options]); return { sessionId: 'session-1' }; },
    script: async (code, options) => {
      calls.push(['script', options]);
      assert.match(code, /page\.goto/);
      return new Response(JSON.stringify({ success: true, result: {
        ok: true, finalUrl: 'https://order.kfc.co.za/checkout', title: 'KFC Checkout'
      }}));
    },
    devtools: { listTargets: async (sessionId, options) => {
      calls.push(['targets', sessionId, options]);
      return [{ id: 'target-1', type: 'page', url: 'https://order.kfc.co.za/checkout' }];
    }},
    getLiveView: async (sessionId, options) => {
      calls.push(['liveView', sessionId, options]);
      return { devtoolsFrontendUrl: 'https://live.browser.run/ui/inspector?token=short-lived' };
    },
    closeSession: async id => calls.push(['close', id])
  }};
  const adapter = new PublicClickCollectAdapter('kfc', { env });
  const result = await adapter.startCustomerCheckoutHandoff({
    channelUrl: 'https://order.kfc.co.za/checkout', branchId: 'sandton', area: 'Sandton'
  });
  assert.equal(result.ok, true);
  assert.equal(result.sessionId, 'session-1');
  assert.equal(result.targetId, 'target-1');
  assert.equal(result.liveViewUrl, 'https://live.browser.run/ui/inspector?token=short-lived');
  assert.equal(result.customerMustCompleteSensitiveSteps, true);
  assert.equal(result.brandId, 'kfc');
  assert.deepEqual(calls[0][1].guardrails, { allowedDomains: ['order.kfc.co.za', '*.order.kfc.co.za'] });
  assert.equal(calls.some(call => call[0] === 'close'), false);
});

test('customer checkout handoff refuses off-brand pages and never opens a browser session', async () => {
  let acquired = 0;
  const adapter = new PublicClickCollectAdapter('kfc', {
    env: { BROWSER: { acquire: async () => { acquired++; return { sessionId: 'bad' }; } } }
  });
  const result = await adapter.startCustomerCheckoutHandoff({
    channelUrl: 'https://fake-kfc.example/checkout', area: 'Sandton'
  });
  assert.deepEqual(result, { ok: false, code: 'UNVERIFIED_CUSTOMER_CHANNEL' });
  assert.equal(acquired, 0);
});

test('customer checkout handoff closes sessions when the retailer redirects outside the verified host', async () => {
  let closed = false;
  const adapter = new PublicClickCollectAdapter('kfc', {
    env: { BROWSER: {
      acquire: async () => ({ sessionId: 'session-redirect' }),
      script: async () => new Response(JSON.stringify({ success: true, result: {
        ok: false, code: 'CUSTOMER_CHANNEL_REDIRECTED_OUTSIDE_VERIFIED_DOMAIN'
      }})),
      devtools: { listTargets: async () => [] },
      getLiveView: async () => ({ devtoolsFrontendUrl: 'https://live.browser.run/test' }),
      closeSession: async () => { closed = true; }
    }}
  });
  const result = await adapter.startCustomerCheckoutHandoff({
    channelUrl: 'https://order.kfc.co.za/checkout'
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'CUSTOMER_CHANNEL_REDIRECTED_OUTSIDE_VERIFIED_DOMAIN');
  assert.equal(closed, true);
});


test('open-world discovery covers pharmacies, florists, liquor stores and unlisted merchant categories', async () => {
  const requests = [];
  const adapter = new AnyPublicBusinessAdapter({
    env: {
      CLICK_COLLECT_AUTOMATION_URL: 'https://automation.example.test/run',
      CLICK_COLLECT_AUTOMATION_TOKEN: 'test'
    },
    fetchImpl: async (_url, options) => {
      const request = JSON.parse(options.body);
      requests.push(request);
      const query = request.query;
      const category = query === 'florist' ? 'Florist' :
        query === 'liquor store' ? 'Liquor Retail' :
        query === 'pharmacy' ? 'Pharmacy' : 'Specialist Retail';
      const slug = query.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      return new Response(JSON.stringify({
        ok: true, businessVerified: true, businessId: 'merchant-' + slug,
        businessName: 'Verified ' + category,
        category,
        channelUrl: 'https://orders.' + slug + '.co.za/collect',
        verifiedHost: slug + '.co.za',
        identityEvidenceId: 'identity-' + slug,
        fulfilment: 'CLICK_AND_COLLECT'
      }));
    }
  });

  for (const query of ['pharmacy', 'florist', 'liquor store', 'specialist retail']) {
    const result = await adapter.discover({ query, area: 'Sandton' });
    assert.equal(result.available, true, query);
    assert.equal(result.fulfilment, 'CLICK_AND_COLLECT');
  }
  assert.equal(requests.length, 4);
  for (const request of requests) {
    assert.equal(request.businessType, 'ANY');
    assert.equal(request.discoveryMode, 'OPEN_WORLD');
    assert.equal(request.categoryPolicy, 'OPEN_WORLD');
    assert.equal(request.unlistedCategoriesAllowed, true);
    assert.equal(request.restrictedGoodsPolicy, 'CUSTOMER_MUST_COMPLETE_MERCHANT_AGE_OR_ELIGIBILITY_CHECKS');
  }
  assert.ok(requests[0].supportedCategories.includes('LIQUOR_AND_ALCOHOL'));
  assert.ok(requests[0].supportedCategories.includes('FLOWERS_AND_GIFTS'));
});


test('open-world merchant handoff lets the customer complete restricted or sensitive checkout steps on the verified merchant site', async () => {
  const calls = [];
  const adapter = new AnyPublicBusinessAdapter({
    env: { BROWSER: {
      acquire: async options => {
        calls.push(['acquire', options]);
        return { sessionId: 'merchant-session-1' };
      },
      script: async (code, options) => {
        calls.push(['script', options]);
        return new Response(JSON.stringify({ success: true, result: {
          ok: true, finalUrl: 'https://orders.example-liquor.co.za/checkout',
          title: 'Verified Liquor Store Checkout'
        }}));
      },
      devtools: { listTargets: async sessionId => {
        calls.push(['targets', sessionId]);
        return [{ id: 'merchant-target-1', type: 'page', url: 'https://orders.example-liquor.co.za/checkout' }];
      }},
      getLiveView: async sessionId => {
        calls.push(['liveView', sessionId]);
        return { devtoolsFrontendUrl: 'https://live.browser.run/ui/inspector?token=merchant-short-lived' };
      },
      closeSession: async id => calls.push(['close', id])
    }}
  });
  const discovery = {
    businessVerified: true, businessId: 'liquor-42',
    businessName: 'Verified Liquor Store', category: 'Liquor Retail',
    channelUrl: 'https://orders.example-liquor.co.za/collect',
    verifiedHost: 'example-liquor.co.za', identityEvidenceId: 'merchant-proof',
    fulfilment: 'CLICK_AND_COLLECT', branch: 'Sandton', area: 'Sandton'
  };
  const result = await adapter.startCustomerCheckoutHandoff(discovery);
  assert.equal(result.ok, true);
  assert.equal(result.sessionId, 'merchant-session-1');
  assert.equal(result.liveViewUrl, 'https://live.browser.run/ui/inspector?token=merchant-short-lived');
  assert.equal(result.customerMustCompleteSensitiveSteps, true);
  assert.equal(result.businessId, 'liquor-42');
  assert.deepEqual(calls[0][1].guardrails, {
    allowedDomains: ['example-liquor.co.za', '*.example-liquor.co.za']
  });
  assert.equal(calls.some(call => call[0] === 'close'), false);
});

test('open-world merchant handoff rejects missing identity or collection proof before browser access', async () => {
  let acquired = 0;
  const adapter = new AnyPublicBusinessAdapter({
    env: { BROWSER: { acquire: async () => { acquired++; return { sessionId: 'should-not-open' }; } } }
  });
  const result = await adapter.startCustomerCheckoutHandoff({
    channelUrl: 'https://orders.example-shop.co.za/checkout',
    verifiedHost: 'example-shop.co.za',
    fulfilment: 'CLICK_AND_COLLECT'
  });
  assert.deepEqual(result, { ok: false, code: 'BUSINESS_OR_CHANNEL_NOT_VERIFIED' });
  assert.equal(acquired, 0);
});


test('government portal handoff is restricted to exact source-backed official hosts', async () => {
  let acquired = 0;
  const bridge = new CloudflareBrowserRunBridge({ BROWSER: {
    acquire: async options => { acquired++; assert.deepEqual(options.guardrails.allowedDomains, ['services.sassa.gov.za', '*.services.sassa.gov.za']); return { sessionId: 'gov-session-1' }; },
    script: async () => new Response(JSON.stringify({ success: true, result: {
      ok: true, finalUrl: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home', title: 'SASSA Services'
    } }), { status: 200 }),
    devtools: { listTargets: async () => [{ type: 'page', id: 'target-1', url: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home' }] },
    getLiveView: async () => ({ devtoolsFrontendUrl: 'https://live.browser.run/ui/inspector?token=short-lived' }),
    closeSession: async () => {}
  } });
  const rejected = await bridge.startGovernmentPortalHandoff({
    destination: 'SASSA', channelUrl: 'https://attacker.example/'
  });
  assert.equal(rejected.code, 'GOVERNMENT_PORTAL_HOST_NOT_ALLOWLISTED');
  assert.equal(acquired, 0);
  const handoff = await bridge.startGovernmentPortalHandoff({ destination: 'SASSA' });
  assert.equal(handoff.ok, true);
  assert.equal(handoff.destination, 'SASSA');
  assert.equal(handoff.applicantMustAuthenticate, true);
  assert.equal(handoff.applicantMustReviewAndSubmit, true);
  assert.equal(handoff.mraiSubmissionPerformed, false);
  assert.equal(handoff.liveViewUrl, 'https://live.browser.run/ui/inspector?token=short-lived');
  assert.equal(acquired, 1);
});

test('government portal handoff refuses destinations without an exact approved portal host', async () => {
  const bridge = new CloudflareBrowserRunBridge({ BROWSER: {
    acquire: async () => { throw new Error('must not acquire'); },
    script: async () => { throw new Error('must not execute'); }
  } });
  const result = await bridge.startGovernmentPortalHandoff({ destination: 'MUNICIPAL' });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'GOVERNMENT_PORTAL_ROUTE_NOT_ALLOWLISTED');
});
