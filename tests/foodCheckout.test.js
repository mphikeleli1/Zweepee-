import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateDeliveryPrice, calculateFoodDeliveryPrice } from '../src/commerce/foodPricing.js';
import { TransportAggregator } from '../src/transport/aggregator.js';
import { PaystackPaymentGateway } from '../src/payments/paystack.js';
import { isValidPaystackSuccessEvent, isValidFoodSplitPayment, getFoodPaymentSettlementEvidence, getPaystackDuplicateWebhookResponse, getWhatsAppDuplicateInboundResponse, getFoodDeliveryRecoveryPaymentEvidence } from '../src/worker.js';

test('recovery payment evidence is bound to the exact order, approval and payment reference', () => {
  const offer = {
    order_id: 'food_order_123',
    approval_id: 'recovery-approval-0001',
    payment_reference: 'mrai-food-recovery-12345678',
    paystack_courier_subaccount_code: 'ACCT_COURIER',
    expected_courier_share_cents: 4000,
    expected_platform_share_cents: 800
  };
  const evidence = {
    amount: 4800,
    metadata: {
      order_type: 'FOOD_DELIVERY_RECOVERY',
      order_id: offer.order_id,
      approval_id: offer.approval_id,
      reference: offer.payment_reference
    },
    split: {
      formula: { type: 'flat', bearer_type: 'account',
        subaccounts: [{ subaccount_code: 'ACCT_COURIER', share: 4000 }] },
      shares: { subaccounts: [{ subaccount_code: 'ACCT_COURIER', amount: 4000 }],
        integration: 600, paystack: 200 }
    },
    fees: 100
  };
  assert.equal(getFoodDeliveryRecoveryPaymentEvidence(offer, evidence).splitVerified, true);
  for (const field of ['order_id', 'approval_id', 'reference']) {
    const mismatched = structuredClone(evidence);
    mismatched.metadata[field] = 'different-value';
    assert.equal(getFoodDeliveryRecoveryPaymentEvidence(offer, mismatched).splitVerified, false);
  }
  const wrongType = structuredClone(evidence);
  wrongType.metadata.order_type = 'FOOD_DELIVERY';
  assert.equal(getFoodDeliveryRecoveryPaymentEvidence(offer, wrongType).splitVerified, false);
});

test('food delivery pricing applies 20 percent only to courier cost', () => {
  const result = calculateFoodDeliveryPrice({
    foodSubtotalCents: 15000,
    courierQuoteCents: 4000
  });
  assert.equal(result.customerTotalCents, 19800);
  assert.equal(result.courierSettlementCents, 4000);
  assert.equal(result.platformSettlementCents, 800);
});

test('delivery pricing applies 10% below R100 goods and 20% from R100 upward', () => {
  const result = calculateFoodDeliveryPrice({
    foodSubtotalCents: 8000,
    courierQuoteCents: 4000
  });
  assert.equal(result.marginRatePercent, 10);
  assert.equal(result.courierMarginCents, 400);
  assert.equal(result.customerTotalCents, 12400);
  assert.equal(result.courierSettlementCents, 4000);
  assert.equal(result.platformSettlementCents, 400);
});

test('universal delivery pricing adds courier markup only to courier cost', () => {
  const result = calculateDeliveryPrice({ goodsSubtotalCents: 0, courierQuoteCents: 10000 });
  assert.equal(result.courierMarginCents, 2000);
  assert.equal(result.customerTotalCents, 12000);
  assert.throws(() => calculateDeliveryPrice({ goodsSubtotalCents: -1, courierQuoteCents: 10000 }));
  assert.throws(() => calculateDeliveryPrice({ goodsSubtotalCents: 100, courierQuoteCents: 0 }));
});

test('food pricing rejects unverified or invalid price inputs', () => {
  assert.throws(() => calculateFoodDeliveryPrice({ foodSubtotalCents: 0, courierQuoteCents: 4000 }));
  assert.throws(() => calculateFoodDeliveryPrice({ foodSubtotalCents: 15000, courierQuoteCents: 0 }));
  assert.throws(() => calculateFoodDeliveryPrice({ foodSubtotalCents: 15000, courierQuoteCents: 40.5 }));
});

test('courier quote search returns no fabricated rate when no provider is connected', async () => {
  const result = await new TransportAggregator().getQuotes({
    distanceKm: 5,
    items: [{ category: 'Food' }]
  });
  assert.equal(result.cheapestQuote, null);
  assert.deepEqual(result.allQuotes, []);
  assert.equal(result.errorCode, 'COURIER_QUOTES_NOT_CONFIGURED');
});


test('authenticated courier adapter accepts only identified, unexpired live quotes', async () => {
  let request;
  const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const transport = new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({ status: true, quotes: [
        { providerId: 'pingo', providerName: 'Pingo', quoteId: 'q-123', amountCents: 5200, etaMinutes: 35, expiresAt: expiry },
        { providerId: 'bad', providerName: 'Bad', quoteId: '', amountCents: 1, etaMinutes: 0, expiresAt: expiry }
      ] }), { status: 200 });
    }
  });
  const result = await transport.getQuotes({
    pickupLocation: 'Restaurant, Sandton',
    dropoffLocation: 'Customer, Rosebank',
    items: [{ category: 'Food' }]
  });
  assert.equal(request.options.headers.Authorization, 'Bearer test-token');
  assert.equal(request.options.redirect, 'error');
  assert.ok(request.options.signal instanceof AbortSignal);
  assert.equal(request.body.currency, 'ZAR');
  assert.equal(result.cheapestQuote.isLive, true);
  assert.equal(result.cheapestQuote.providerQuoteId, 'q-123');
  assert.equal(result.cheapestQuote.rawQuoteCents, 5200);
  assert.equal(result.allQuotes.length, 1);
});

test('food courier quote adapter fails closed without the selected Picup provider ID', async () => {
  const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const response = () => new Response(JSON.stringify({ status: true, quotes: [
    { providerId: 'picup', providerName: 'Picup', quoteId: 'picup-1', amountCents: 5000, etaMinutes: 30, expiresAt: expiry }
  ] }), { status: 200 });
  const missing = await new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token' },
    fetchImpl: async () => response()
  }).getLiveQuotes({ pickupLocation: 'Restaurant', dropoffLocation: 'Customer', items: [] });
  assert.equal(missing.errorCode, 'COURIER_PROVIDER_ID_NOT_CONFIGURED');
  const mismatch = await new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token',
      COURIER_EXPECTED_PROVIDER_ID: 'picup-production-id' },
    fetchImpl: async () => response()
  }).getLiveQuotes({ pickupLocation: 'Restaurant', dropoffLocation: 'Customer', items: [] });
  assert.equal(mismatch.errorCode, 'UNEXPECTED_COURIER_PROVIDER');
  assert.equal(mismatch.cheapestQuote, null);
});

test('courier adapter rejects mixed-provider quotes while allowing one partner to offer multiple services', async () => {
  const expiry = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const transport = new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'picup' },
    fetchImpl: async () => new Response(JSON.stringify({ status: true, quotes: [
      { providerId: 'picup', providerName: 'Picup', quoteId: 'picup-standard', amountCents: 5200, etaMinutes: 35, expiresAt: expiry },
      { providerId: 'other-courier', providerName: 'Other Courier', quoteId: 'other-standard', amountCents: 4900, etaMinutes: 30, expiresAt: expiry }
    ] }), { status: 200 })
  });
  const mixed = await transport.getQuotes({
    pickupLocation: 'Restaurant, Sandton', dropoffLocation: 'Customer, Rosebank',
    items: [{ category: 'Food' }]
  });
  assert.equal(mixed.cheapestQuote, null);
  assert.deepEqual(mixed.allQuotes, []);
  assert.equal(mixed.errorCode, 'MULTIPLE_COURIER_PROVIDERS_NOT_SUPPORTED');

  const singlePartner = new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'picup' },
    fetchImpl: async () => new Response(JSON.stringify({ status: true, quotes: [
      { providerId: 'picup', providerName: 'Picup', quoteId: 'picup-standard', amountCents: 5200, etaMinutes: 35, expiresAt: expiry },
      { providerId: 'picup', providerName: 'Picup', quoteId: 'picup-express', amountCents: 6500, etaMinutes: 25, expiresAt: expiry }
    ] }), { status: 200 })
  });
  const valid = await singlePartner.getQuotes({
    pickupLocation: 'Restaurant, Sandton', dropoffLocation: 'Customer, Rosebank',
    items: [{ category: 'Food' }]
  });
  assert.equal(valid.cheapestQuote.providerId, 'picup');
  assert.equal(valid.cheapestQuote.providerQuoteId, 'picup-standard');
  assert.equal(valid.allQuotes.length, 2);
});

test('courier adapter fails closed without a readable response stream instead of unbounded text buffering', async () => {
  let textRead = false;
  const transport = new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'picup' },
    fetchImpl: async () => ({
      ok: true,
      headers: new Headers(),
      body: null,
      text: async () => { textRead = true; return JSON.stringify({ status: true, quotes: [] }); }
    })
  });
  const result = await transport.getQuotes({
    pickupLocation: 'Restaurant, Sandton',
    dropoffLocation: 'Customer, Rosebank',
    items: [{ category: 'Food' }]
  });
  assert.equal(textRead, false);
  assert.equal(result.cheapestQuote, null);
  assert.equal(result.errorCode, 'COURIER_PROVIDER_UNAVAILABLE');
});

test('configured courier adapter fails closed when route or live quotes are missing', async () => {
  const transport = new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'picup' },
    fetchImpl: async () => new Response(JSON.stringify({ status: true, quotes: [] }), { status: 200 })
  });
  const noRoute = await transport.getQuotes({ items: [{ category: 'Food' }] });
  assert.equal(noRoute.cheapestQuote, null);
  assert.equal(noRoute.errorCode, 'COURIER_ROUTE_REQUIRED');
  const noQuotes = await transport.getQuotes({
    pickupLocation: 'Restaurant, Sandton', dropoffLocation: 'Customer, Rosebank',
    items: [{ category: 'Food' }]
  });
  assert.equal(noQuotes.cheapestQuote, null);
  assert.equal(noQuotes.errorCode, 'NO_VALID_LIVE_QUOTES');
});

test('courier adapter refuses insecure endpoints', async () => {
  const transport = new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'http://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token' },
    fetchImpl: async () => { throw new Error('Must not call insecure endpoint'); }
  });
  const result = await transport.getQuotes({
    pickupLocation: 'Restaurant', dropoffLocation: 'Customer', items: [{ category: 'Food' }]
  });
  assert.equal(result.cheapestQuote, null);
  assert.equal(result.errorCode, 'COURIER_CONFIG_INVALID');
});

test('food split payment refuses mock keys and missing payout subaccounts', async () => {
  const gateway = new PaystackPaymentGateway('sk_test_mock_paystack_key');
  await assert.rejects(() => gateway.initializeFoodSplitPayment({
    email: 'customer@example.com',
    reference: 'food-order-0001',
    foodSubtotalCents: 15000,
    courierCostCents: 4000,
    courierMarginCents: 800,
    restaurantSubaccount: 'ACCT_RESTAURANT',
    courierSubaccount: 'ACCT_COURIER'
  }), /real Paystack secret key/);
  assert.equal(await gateway.verifyFoodWebhookSignature('{"event":"charge.success"}', 'fake'), false);
});


test('placeholder Paystack key never authenticates webhook signatures', async () => {
  const gateway = new PaystackPaymentGateway();
  assert.equal(await gateway.verifyWebhookSignature('{"event":"charge.success"}', '00'), false);
  assert.equal(await gateway.verifyFoodWebhookSignature('{"event":"charge.success"}', '00'), false);
});

test('food split payment requires a distinct payout account for each partner', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_configured_secret');
  await assert.rejects(() => gateway.initializeFoodSplitPayment({
    email: 'customer@example.com',
    reference: 'food-order-0002',
    foodSubtotalCents: 15000,
    courierCostCents: 4000,
    courierMarginCents: 800,
    restaurantSubaccount: 'ACCT_SAME',
    courierSubaccount: 'ACCT_SAME'
  }), /Distinct restaurant and courier/);
});

test('Paystack delivery split enforces 10% below R100 and 20% from R100 goods', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_unit_test_secret');
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({
      status: true,
      data: { authorization_url: 'https://checkout.paystack.com/low-value', reference: 'food-order-low-0001' }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await gateway.initializeFoodSplitPayment({
      email: 'customer@example.com',
      reference: 'food-order-low-0001',
      foodSubtotalCents: 8000,
      courierCostCents: 4000,
      courierMarginCents: 400,
      restaurantSubaccount: 'ACCT_RESTAURANT',
      courierSubaccount: 'ACCT_COURIER'
    });
    assert.equal(request.body.amount, 12400);
    assert.equal(result.amountCents, 12400);
    await assert.rejects(() => gateway.initializeFoodSplitPayment({
      email: 'customer@example.com',
      reference: 'food-order-low-0002',
      foodSubtotalCents: 8000,
      courierCostCents: 4000,
      courierMarginCents: 800,
      restaurantSubaccount: 'ACCT_RESTAURANT',
      courierSubaccount: 'ACCT_COURIER'
    }), /10% of the verified courier quote/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Paystack receives one flat split for restaurant and courier with platform remainder', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_unit_test_secret');
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({
      status: true,
      data: {
        authorization_url: 'https://checkout.paystack.com/test-session',
        reference: 'food-order-0003'
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };

  try {
    const result = await gateway.initializeFoodSplitPayment({
      email: 'customer@example.com',
      reference: 'food-order-0003',
      foodSubtotalCents: 15000,
      courierCostCents: 4000,
      courierMarginCents: 800,
      restaurantSubaccount: 'ACCT_RESTAURANT',
      courierSubaccount: 'ACCT_COURIER'
    });

    assert.equal(request.url, 'https://api.paystack.co/transaction/initialize');
    assert.equal(request.options.redirect, 'error');
    assert.ok(request.options.signal instanceof AbortSignal);
    assert.equal(request.options.signal.aborted, false);
    assert.equal(request.body.amount, 19800);
    assert.equal(request.body.currency, 'ZAR');
    assert.equal(request.body.split.type, 'flat');
    assert.equal(request.body.split.bearer_type, 'account');
    assert.deepEqual(request.body.split.subaccounts, [
      { subaccount: 'ACCT_RESTAURANT', share: 15000 },
      { subaccount: 'ACCT_COURIER', share: 4000 }
    ]);
    assert.equal(result.success, true);
    assert.equal(result.authorizationUrl, 'https://checkout.paystack.com/test-session');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Paystack payment verification uses bounded non-redirecting requests and checks exact reference, amount and currency', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_unit_test_secret');
  const originalFetch = globalThis.fetch;
  let request;
  globalThis.fetch = async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({
      status: true,
      data: { id: 987654321, status: 'success', reference: 'mrai-food-order-0001', amount: 12400, currency: 'ZAR', fees: 180, split: { formula: { type: 'flat', bearer_type: 'account', subaccounts: [] }, shares: { integration: 100, paystack: 100, subaccounts: [] } }, paid_at: '2026-12-10T10:00:00.000Z' }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  try {
    const result = await gateway.verifyFoodPayment({
      reference: 'mrai-food-order-0001', expectedAmountCents: 12400
    });
    assert.equal(request.url, 'https://api.paystack.co/transaction/verify/mrai-food-order-0001');
    assert.equal(request.options.redirect, 'error');
    assert.ok(request.options.signal);
    assert.equal(request.options.headers.Authorization, 'Bearer sk_live_unit_test_secret');
    assert.equal(result.verified, true);
    assert.equal(result.amountCents, 12400);
    assert.equal(result.currency, 'ZAR');
    assert.equal(result.transactionId, '987654321');
    assert.equal(result.feeCents, 180);
    assert.deepEqual(result.split.shares, { integration: 100, paystack: 100, subaccounts: [] });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Paystack payout onboarding and payment verification fail closed on incomplete input', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_unit_test_secret');
  await assert.rejects(() => gateway.createPayoutSubaccount({
    businessName: 'Example Restaurant',
    settlementBank: '632005',
    accountNumber: '12'
  }), /valid account number/);
  await assert.rejects(() => gateway.verifyFoodPayment({
    reference: 'food-order-0004',
    expectedAmountCents: 0
  }), /expected amount/);
});


test('Paystack success event requires real reference, amount, currency, status and event id', () => {
  const valid = {
    event: 'charge.success',
    data: { id: 12345, reference: 'food-order-1234', amount: 19800, currency: 'ZAR', status: 'success' }
  };
  assert.equal(isValidPaystackSuccessEvent(valid), true);
  for (const invalid of [
    { ...valid, event: undefined },
    { ...valid, data: { ...valid.data, reference: '' } },
    { ...valid, data: { ...valid.data, amount: 0 } },
    { ...valid, data: { ...valid.data, amount: 19800.5 } },
    { ...valid, data: { ...valid.data, currency: 'USD' } },
    { ...valid, data: { ...valid.data, status: 'pending' } },
    { ...valid, data: { ...valid.data, id: undefined } },
    { ...valid, data: { ...valid.data, id: '' } },
    { ...valid, data: { ...valid.data, id: '0' } },
    { ...valid, data: { ...valid.data, id: 0 } },
    { ...valid, data: { ...valid.data, id: -1 } },
    { ...valid, data: { ...valid.data, id: 1.5 } },
    { ...valid, data: { ...valid.data, id: '12x' } }
  ]) {
    assert.equal(isValidPaystackSuccessEvent(invalid), false);
  }
});


test('food order status explains paid courier quote expiry and uncertain booking without implying dispatch', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../src/whatsapp/sessionEngine.js', import.meta.url), 'utf8');
  const start = source.indexOf("if (foodAction === 'GET_ORDER_STATUS')");
  const end = source.indexOf("const email = String(foodTask?.entities?.email", start);
  assert.ok(start >= 0 && end > start);
  const statusFlow = source.slice(start, end);
  assert.match(statusFlow, /order\.courier_booking_state === 'REJECTED'/);
  assert.match(statusFlow, /order\.courier_booking_error === 'COURIER_QUOTE_EXPIRED'/);
  assert.match(statusFlow, /No courier has been booked/);
  assert.match(statusFlow, /Do not pay again/);
  assert.match(statusFlow, /order\.courier_booking_state === 'UNCERTAIN'/);
  assert.match(statusFlow, /until support verifies the courier record/);
  assert.match(statusFlow, /getLatestFoodDeliveryRecoveryForOrder\(orderId, waId\)/);
  assert.match(statusFlow, /The separate delivery-only payment is still pending/);
  assert.match(statusFlow, /both verified/);
  assert.match(statusFlow, /No further payment is required/);
});

test('courier booking adapter rejects an expired quote before making a provider request', async () => {
  let calls = 0;
  const adapter = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://courier.example/bookings', COURIER_BOOKINGS_TOKEN: 'token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async () => { calls += 1; return new Response('{}', { status: 200 }); }
  });
  const result = await adapter.bookLiveDelivery({
    orderId: 'order-expired-quote', providerId: 'courier-a', providerQuoteId: 'quote-expired',
    quoteExpiresAt: Date.now() - 1, pickupLocation: 'Pickup', dropoffLocation: 'Dropoff',
    items: [{ name: 'Meal', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'COURIER_QUOTE_EXPIRED');
  assert.equal(calls, 0);
});

test('courier booking adapter requires configuration and complete order inputs', async () => {
  const unconfigured = await new TransportAggregator().bookLiveDelivery({
    orderId: 'order-1', providerId: 'pingo', providerQuoteId: 'quote-1',
    pickupLocation: 'Restaurant', dropoffLocation: 'Customer', items: [{ name: 'Meal' }]
  });
  assert.equal(unconfigured.success, false);
  assert.equal(unconfigured.errorCode, 'COURIER_BOOKING_NOT_CONFIGURED');

  const configured = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async () => { throw new Error('Must not call with incomplete input'); }
  });
  const invalid = await configured.bookLiveDelivery({
    orderId: 'order-1', providerId: 'pingo', providerQuoteId: '',
    pickupLocation: 'Restaurant', dropoffLocation: 'Customer', items: [{ name: 'Meal' }]
  });
  assert.equal(invalid.errorCode, 'COURIER_BOOKING_INPUT_INVALID');
});

test('courier booking adapter confirms only a matching provider booking', async () => {
  let request;
  const transport = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async (url, options) => {
      request = { url, options, body: JSON.parse(options.body) };
      return new Response(JSON.stringify({
        status: true,
        booking: {
          bookingId: 'booking-123',
          providerId: 'pingo',
          status: 'CONFIRMED',
          etaMinutes: 32,
          trackingUrl: 'https://track.example.test/booking-123'
        }
      }), { status: 200 });
    }
  });
  const result = await transport.bookLiveDelivery({
    orderId: 'food-order-123',
    providerId: 'pingo',
    providerQuoteId: 'quote-123',
    pickupLocation: 'Restaurant, Sandton',
    dropoffLocation: 'Customer, Rosebank',
    items: [{ name: 'Burger', category: 'Food', quantity: 1 }]
  });
  assert.equal(request.options.headers['Idempotency-Key'], 'food-order-123');
  assert.equal(request.options.redirect, 'error');
  assert.ok(request.options.signal instanceof AbortSignal);
  assert.equal(request.body.quoteId, 'quote-123');
  assert.equal(result.success, true);
  assert.equal(result.bookingId, 'booking-123');
  assert.equal(result.etaMinutes, 32);
  assert.equal(result.trackingUrl, 'https://track.example.test/booking-123');
});

test('courier booking rejects a persisted quote from any provider other than configured Picup', async () => {
  let calls = 0;
  const transport = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token',
      COURIER_EXPECTED_PROVIDER_ID: 'picup' },
    fetchImpl: async () => { calls += 1; return new Response('{}', { status: 200 }); }
  });
  const result = await transport.bookLiveDelivery({
    orderId: 'food-order-other-provider', providerId: 'other-courier',
    providerQuoteId: 'other-quote', pickupLocation: 'Restaurant', dropoffLocation: 'Customer',
    items: [{ name: 'Meal', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'UNEXPECTED_COURIER_PROVIDER');
  assert.equal(calls, 0);
});

test('replacement courier booking uses a distinct approval-bound provider idempotency key', async () => {
  let idempotencyKey;
  const transport = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token',
      COURIER_EXPECTED_PROVIDER_ID: 'picup' },
    fetchImpl: async (_url, options) => {
      idempotencyKey = options.headers['Idempotency-Key'];
      return new Response(JSON.stringify({ status: true, booking: {
        bookingId: 'picup-booking-recovery-1', providerId: 'picup',
        status: 'CONFIRMED', etaMinutes: 30
      } }), { status: 200 });
    }
  });
  const result = await transport.bookLiveDelivery({
    orderId: 'food-order-123',
    idempotencyKey: 'food-order-123:recovery:food_recovery_0123456789abcdef0123456789abcdef',
    providerId: 'picup', providerQuoteId: 'picup-replacement-quote',
    pickupLocation: 'Restaurant', dropoffLocation: 'Customer',
    items: [{ name: 'Meal', quantity: 1 }]
  });
  assert.equal(result.success, true);
  assert.equal(idempotencyKey, 'food-order-123:recovery:food_recovery_0123456789abcdef0123456789abcdef');
});

test('courier booking is retryable only when provider explicitly confirms no booking was created', async () => {
  const transport = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async () => new Response(JSON.stringify({
      bookingCreated: false, retryable: true
    }), { status: 503, headers: { 'Content-Type': 'application/json' } })
  });
  const result = await transport.bookLiveDelivery({
    orderId: 'food-order-retry-1', providerId: 'pingo', providerQuoteId: 'quote-1',
    pickupLocation: 'Restaurant, Sandton', dropoffLocation: 'Customer, Rosebank',
    items: [{ name: 'Meal', category: 'Food', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'COURIER_BOOKING_SAFE_TO_RETRY');
});

test('courier booking does not retry a server error without explicit no-booking evidence', async () => {
  const transport = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async () => new Response(JSON.stringify({ message: 'temporary failure' }), { status: 503 })
  });
  const result = await transport.bookLiveDelivery({
    orderId: 'food-order-uncertain-1', providerId: 'pingo', providerQuoteId: 'quote-1',
    pickupLocation: 'Restaurant, Sandton', dropoffLocation: 'Customer, Rosebank',
    items: [{ name: 'Meal', category: 'Food', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'COURIER_BOOKING_OUTCOME_UNCERTAIN');
});

test('courier booking adapter treats mismatched or unconfirmed provider responses as uncertain', async () => {
  const transport = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async () => new Response(JSON.stringify({
      status: true,
      booking: { bookingId: 'booking-123', providerId: 'other', status: 'PENDING', etaMinutes: 30 }
    }), { status: 200 })
  });
  const result = await transport.bookLiveDelivery({
    orderId: 'food-order-123',
    providerId: 'pingo',
    providerQuoteId: 'quote-123',
    pickupLocation: 'Restaurant',
    dropoffLocation: 'Customer',
    items: [{ name: 'Burger' }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'COURIER_BOOKING_OUTCOME_UNCERTAIN');
});


test('Paystack placeholder operations never fabricate payment, refund or settlement success', async () => {
  const gateway = new PaystackPaymentGateway('sk_live_unit_test_secret');
  await assert.rejects(() => gateway.createPaymentSession({
    transactionId: 'tx-test-001', email: 'customer@example.com', amountCents: 10000
  }), /not implemented/);
  await assert.rejects(() => gateway.createPaymentRequest({
    waId: '27820000000', sessionRef: 'test-001'
  }), /No payment link was created/);
  await assert.rejects(() => gateway.processRefund({
    reference: 'pay-ref-test', amountCents: 10000
  }), /verified transaction reference, positive amount and audit notes are required/i);
  await assert.rejects(() => gateway.processSplitSettlement({
    transactionId: 'tx-test-001', merchantAmountCents: 8000,
    courierAmountCents: 1000, platformMarginCents: 1000
  }), /no settlement is claimed/i);
});


test('courier quote adapter rejects oversized provider responses', async () => {
  const transport = new TransportAggregator({
    env: { COURIER_QUOTES_URL: 'https://couriers.example.test/quotes', COURIER_QUOTES_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'picup' },
    fetchImpl: async () => new Response('{}', {
      status: 200, headers: { 'Content-Length': '70000', 'Content-Type': 'application/json' }
    })
  });
  const result = await transport.getQuotes({
    pickupLocation: 'Restaurant, Sandton', dropoffLocation: 'Customer, Rosebank',
    items: [{ name: 'Meal', category: 'Food' }]
  });
  assert.equal(result.cheapestQuote, null);
  assert.equal(result.errorCode, 'COURIER_PROVIDER_UNAVAILABLE');
});

test('courier booking treats oversized acknowledgements as uncertain, not safe to retry', async () => {
  const transport = new TransportAggregator({
    env: { COURIER_BOOKINGS_URL: 'https://couriers.example.test/book', COURIER_BOOKINGS_TOKEN: 'test-token', COURIER_EXPECTED_PROVIDER_ID: 'pingo' },
    fetchImpl: async () => new Response('{}', {
      status: 200, headers: { 'Content-Length': '70000', 'Content-Type': 'application/json' }
    })
  });
  const result = await transport.bookLiveDelivery({
    orderId: 'food-order-large-response', providerId: 'pingo', providerQuoteId: 'quote-1',
    pickupLocation: 'Restaurant, Sandton', dropoffLocation: 'Customer, Rosebank',
    items: [{ name: 'Meal', category: 'Food', quantity: 1 }]
  });
  assert.equal(result.success, false);
  assert.equal(result.errorCode, 'COURIER_BOOKING_OUTCOME_UNCERTAIN');
});


test('Paystack duplicate delivery retries while the original event is still processing', async () => {
  const response = getPaystackDuplicateWebhookResponse({
    isDuplicate: true,
    record: { status: 'PROCESSING' }
  });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Retry-After'), '60');
});

test('Paystack completed duplicate delivery is acknowledged without reprocessing', async () => {
  const response = getPaystackDuplicateWebhookResponse({
    isDuplicate: true,
    record: { status: 'COMPLETED' }
  });
  assert.equal(response.status, 200);
});


test('WhatsApp inbound duplicate is acknowledged only after durable completion', async () => {
  const completed = getWhatsAppDuplicateInboundResponse({ record: { status: 'COMPLETED' } });
  assert.equal(completed.status, 200);
  const processing = getWhatsAppDuplicateInboundResponse({ record: { status: 'PROCESSING' } });
  assert.equal(processing.status, 503);
  const uncertain = getWhatsAppDuplicateInboundResponse({ record: { status: 'UNCERTAIN' } });
  assert.equal(uncertain.status, 503);
  assert.match(await uncertain.text(), /INBOUND_EVENT_REQUIRES_RECONCILIATION/);
});


test('Paystack food split validation requires exact saved subaccounts and every share', () => {
  const order = {
    paystack_restaurant_subaccount_code: 'ACCT_REST123456',
    paystack_courier_subaccount_code: 'ACCT_COUR123456',
    expected_restaurant_share_cents: 12000,
    expected_courier_share_cents: 3000,
    expected_platform_share_cents: 1000
  };
  const payment = {
    amount: 16000,
    split: {
      formula: {
        type: 'flat',
        bearer_type: 'account',
        subaccounts: [
          { subaccount_code: 'ACCT_REST123456', share: 12000 },
          { subaccount_code: 'ACCT_COUR123456', share: 3000 }
        ]
      },
      shares: {
        subaccounts: [
          { subaccount_code: 'ACCT_REST123456', amount: 12000 },
          { subaccount_code: 'ACCT_COUR123456', amount: 3000 }
        ],
        integration: 600,
        paystack: 400
      }
    }
  };

  assert.equal(isValidFoodSplitPayment(order, payment), true);
  assert.equal(isValidFoodSplitPayment(order, { ...payment, split: null }), false);
  assert.equal(isValidFoodSplitPayment(order, {
    ...payment,
    split: { ...payment.split, shares: { ...payment.split.shares, integration: 700 } }
  }), false);
  assert.equal(isValidFoodSplitPayment(order, {
    ...payment,
    split: {
      ...payment.split,
      shares: {
        ...payment.split.shares,
        subaccounts: [
          { subaccount_code: 'ACCT_REST123456', amount: 11999 },
          { subaccount_code: 'ACCT_COUR123456', amount: 3001 }
        ]
      }
    }
  }), false);
  assert.equal(isValidFoodSplitPayment(order, {
    ...payment,
    split: {
      ...payment.split,
      formula: { ...payment.split.formula, bearer_type: 'subaccount' }
    }
  }), false);
  assert.equal(isValidFoodSplitPayment({
    ...order,
    paystack_courier_subaccount_code: order.paystack_restaurant_subaccount_code
  }, payment), false);
});


test('food payment settlement evidence is normalized identically for webhook and operator verification', async () => {
  const { getFoodPaymentSettlementEvidence } = await import('../src/worker.js');
  const order = {
    paystack_restaurant_subaccount_code: 'ACCT_REST123456',
    paystack_courier_subaccount_code: 'ACCT_COUR123456',
    expected_restaurant_share_cents: 12000,
    expected_courier_share_cents: 3000,
    expected_platform_share_cents: 1000
  };
  const paymentData = {
    amount: 16000, fees: 175,
    split: {
      formula: { type: 'flat', bearer_type: 'account', subaccounts: [
        { subaccount_code: 'ACCT_REST123456', share: 12000 },
        { subaccount_code: 'ACCT_COUR123456', share: 3000 }
      ] },
      shares: { integration: 600, paystack: 400, subaccounts: [
        { subaccount_code: 'ACCT_REST123456', amount: 12000 },
        { subaccount_code: 'ACCT_COUR123456', amount: 3000 }
      ] }
    }
  };
  const evidence = getFoodPaymentSettlementEvidence(order, paymentData);
  assert.equal(evidence.splitVerified, true);
  assert.equal(evidence.actualRestaurantShareCents, 12000);
  assert.equal(evidence.actualCourierShareCents, 3000);
  assert.equal(evidence.actualIntegrationShareCents, 600);
  assert.equal(evidence.actualPaystackShareCents, 400);
  assert.equal(evidence.paystackFeeCents, 175);
  const invalid = getFoodPaymentSettlementEvidence(order, {
    ...paymentData, split: { ...paymentData.split, shares: { ...paymentData.split.shares, paystack: 401 } }
  });
  assert.equal(invalid.splitVerified, false);
  assert.equal(invalid.actualPaystackShareCents, 401);
});


test('Paystack verification rejects transaction IDs outside the provider uint64 range', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({
      status: true,
      data: {
        id: '18446744073709551616',
        status: 'success',
        reference: 'mrai-food-test123',
        amount: 16000,
        currency: 'ZAR',
        split: null,
        fees: 175
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const gateway = new PaystackPaymentGateway('sk_live_unit_test_secret');
    const result = await gateway.verifyFoodPayment({
      reference: 'mrai-food-test123', expectedAmountCents: 16000
    });
    assert.equal(result.verified, true);
    assert.equal(result.transactionId, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test('courier fulfilment receives the exact quantity saved in the customer order', async () => {
  const { getFoodOrderItems } = await import('../src/worker.js');
  const items = getFoodOrderItems({
    items_json: JSON.stringify([
      { id: 'menu_1', name: 'Chicken burger', priceCents: 6500, quantity: 3 },
      { id: 'menu_2', name: 'Chips', priceCents: 2500, quantity: 2 }
    ])
  });
  assert.deepEqual(items.map(item => ({ name: item.name, quantity: item.quantity })), [
    { name: 'Chicken burger', quantity: 3 },
    { name: 'Chips', quantity: 2 }
  ]);
});


test('food courier dispatch candidates are READY and split-verified; failure notices use a separate queue', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const dispatchStart = workerSource.indexOf('const pendingCourierOrders =');
  const noticeStart = workerSource.indexOf('const pendingCourierFailureNotices =');
  const noticeLoop = workerSource.indexOf('for (const order of pendingCourierFailureNotices.results || [])');
  const dispatchLoop = workerSource.indexOf('for (const order of pendingCourierOrders.results || [])');
  const dispatchQuery = workerSource.slice(dispatchStart, noticeStart);
  const noticeQuery = workerSource.slice(noticeStart, noticeLoop);
  const quoteGuard = workerSource.indexOf('isFoodCourierQuoteValidForBooking(order, Date.now())', dispatchLoop);
  const bookingCall = workerSource.indexOf('const booking = await courier.bookLiveDelivery({', dispatchLoop);
  assert.ok(dispatchStart >= 0 && noticeStart > dispatchStart);
  assert.match(dispatchQuery, /payment_split_state='VERIFIED'/);
  assert.match(dispatchQuery, /prep_status='READY'/);
  assert.match(dispatchQuery, /courier_booking_state='NOT_STARTED'/);
  assert.doesNotMatch(dispatchQuery, /courier_failure_.*notice_state/);
  assert.match(noticeQuery, /courier_booking_state IN \('REJECTED','UNCERTAIN'\)/);
  assert.match(noticeQuery, /courier_failure_customer_notice_state='PENDING'/);
  assert.ok(noticeLoop > noticeStart && dispatchLoop > noticeLoop);
  assert.ok(quoteGuard >= 0 && bookingCall > quoteGuard);
  assert.match(workerSource.slice(quoteGuard, bookingCall), /markCourierBookingRejected\(order\.order_id, 'COURIER_QUOTE_EXPIRED'\)/);
});
test('food delivery scheduler runs every minute without rerunning six-hour employment feeds', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const wrangler = JSON.parse(readFileSync(new URL('../wrangler.json', import.meta.url), 'utf8'));
  assert.ok(wrangler.triggers.crons.includes('* * * * *'));
  assert.ok(wrangler.triggers.crons.includes('0 */6 * * *'));
  assert.match(workerSource, /const isFoodDeliveryTick = event\?\.cron === '\* \* \* \* \*'/);
  assert.match(workerSource, /if \(!isFoodDeliveryTick\) \{\s+const inboundDedupeCleanupTask/);
  assert.match(workerSource, /const courierRunId = String\(Math\.floor\(scheduledAt \/ 60_000\)\)/);
  assert.match(workerSource, /taskName: 'courier_retry', scheduledAt/);
  assert.match(workerSource, /if \(!isFoodDeliveryTick\) \{\s+const sentinel_healthTask/);
});

test('food courier booking requires both timely payment and an unexpired quote at booking time', async () => {
  const { isFoodCourierQuoteValidForBooking } = await import('../src/worker.js');
  const now = Date.now();
  const quoteExpiresAt = now + 60_000;
  assert.equal(isFoodCourierQuoteValidForBooking({
    paid_at: now - 1, quote_expires_at: quoteExpiresAt
  }, now), true);
  assert.equal(isFoodCourierQuoteValidForBooking({
    paid_at: quoteExpiresAt + 1, quote_expires_at: quoteExpiresAt
  }, now), false);
  assert.equal(isFoodCourierQuoteValidForBooking({
    paid_at: quoteExpiresAt - 1, quote_expires_at: quoteExpiresAt
  }, quoteExpiresAt), false);
  assert.equal(isFoodCourierQuoteValidForBooking({
    paid_at: null, quote_expires_at: quoteExpiresAt
  }, now), false);
});


test('malformed or invalid saved food line items fail closed instead of booking an approximate basket', async () => {
  const { getFoodOrderItems } = await import('../src/worker.js');
  assert.deepEqual(getFoodOrderItems({
    items_json: '{broken json',
    item_name: 'Burger, chips and drinks'
  }), []);
  assert.deepEqual(getFoodOrderItems({
    items_json: JSON.stringify([{ name: 'Burger', priceCents: 6500, quantity: 0 }]),
    item_name: 'Burger'
  }), []);
  assert.deepEqual(getFoodOrderItems({
    items_json: JSON.stringify([{ name: 'Legacy burger', priceCents: 6500 }])
  }), [{ name: 'Legacy burger', quantity: 1, category: 'Food' }]);
});


test('food basket review provides removal controls and keeps checkout available', async () => {
  const { WhatsAppUIBuilder } = await import('../src/whatsapp/uiBuilder.js');
  const builder = new WhatsAppUIBuilder();
  const screen = builder.renderCartScreen({
    items: [
      { id: 'restaurant_item_1', name: 'Chicken burger', priceCents: 6500, quantity: 2 },
      { id: 'restaurant_item_2', name: 'Chips', priceCents: 2500, quantity: 1 },
      { id: 'restaurant_item_3', name: 'Water', priceCents: 1200, quantity: 1 }
    ],
    goodsSubtotalCents: 16700
  });
  assert.equal(screen.buttons.some(button => button.reply?.id === 'remove_item_restaurant_item_1'), true);
  assert.equal(screen.buttons.some(button => button.reply?.id === 'remove_item_restaurant_item_2'), true);
  assert.equal(screen.buttons.some(button => button.reply?.id === 'proceed_delivery'), true);
  assert.match(screen.text, /Chicken burger.*× 2/);
});


test('food courier quote expiry is deferred until restaurant confirms preparation is ready', async () => {
  const { isFoodCourierQuoteExpiredWhenReady } = await import('../src/worker.js');
  const now = 1800000000000;
  const expiredQuote = now - 60_000;
  assert.equal(isFoodCourierQuoteExpiredWhenReady({
    prep_status: 'PREPARING', quote_expires_at: expiredQuote
  }, now), false);
  assert.equal(isFoodCourierQuoteExpiredWhenReady({
    prep_status: 'DELAYED', quote_expires_at: expiredQuote
  }, now), false);
  assert.equal(isFoodCourierQuoteExpiredWhenReady({
    prep_status: 'READY', quote_expires_at: expiredQuote
  }, now), true);
  assert.equal(isFoodCourierQuoteExpiredWhenReady({
    prep_status: 'READY', quote_expires_at: now + 60_000
  }, now), false);
});


test('delivery recovery Paystack payment charges only the replacement courier cost and margin', async () => {
  let request;
  const gateway = new PaystackPaymentGateway('sk_live_recovery_unit_test_secret', async (url, options) => {
    request = { url, options, body: JSON.parse(options.body) };
    return new Response(JSON.stringify({
      status: true,
      data: {
        authorization_url: 'https://checkout.paystack.com/recovery-test',
        reference: 'mrai-recovery-0001'
      }
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  });
  const result = await gateway.initializeFoodDeliveryRecoveryPayment({
    email: 'customer@example.com',
    reference: 'mrai-recovery-0001',
    orderId: 'food_order_123',
    approvalId: 'recovery-approval-0001',
    goodsSubtotalCents: 15000,
    courierCostCents: 4000,
    courierMarginCents: 800,
    courierSubaccount: 'ACCT_COURIER'
  });
  assert.equal(request.body.amount, 4800);
  assert.equal(result.amountCents, 4800);
  assert.equal(request.body.split.subaccounts.length, 1);
  assert.deepEqual(request.body.split.subaccounts[0], {
    subaccount: 'ACCT_COURIER', share: 4000
  });
  assert.equal(request.body.metadata.order_type, 'FOOD_DELIVERY_RECOVERY');
  assert.equal(request.body.metadata.order_id, 'food_order_123');
  assert.equal(request.body.metadata.approval_id, 'recovery-approval-0001');
  await assert.rejects(() => gateway.initializeFoodDeliveryRecoveryPayment({
    email: 'customer@example.com', reference: 'mrai-recovery-0002',
    orderId: 'food_order_123', approvalId: 'recovery-approval-0002',
    goodsSubtotalCents: 15000, courierCostCents: 4000, courierMarginCents: 400,
    courierSubaccount: 'ACCT_COURIER'
  }), /verified goods tier/);
  await assert.rejects(() => gateway.initializeFoodDeliveryRecoveryPayment({
    email: 'customer@example.com', reference: 'mrai-recovery-0003',
    orderId: 'food_order_123', approvalId: 'recovery-approval-0003',
    goodsSubtotalCents: 15000, courierCostCents: 4000, courierMarginCents: 800,
    courierSubaccount: 'NOT_A_SUBACCOUNT'
  }), /verified courier Paystack subaccount/);
});


test('recovery payment reconciliation is provider-evidence based and never submits a refund or booking', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const paystackSource = readFileSync(new URL('../src/payments/paystack.js', import.meta.url), 'utf8');
  const routeStart = workerSource.indexOf("path === '/api/v25/food/recovery-payments/reconcile'");
  const routeEnd = workerSource.indexOf("path === '/api/v25/food/recovery-refunds/request'", routeStart);
  const route = workerSource.slice(routeStart, routeEnd);
  assert.ok(routeStart >= 0 && routeEnd > routeStart);
  assert.match(route, /FOOD_OPERATIONS_REVIEWER_ID/);
  assert.match(route, /reviewer !== configuredReviewer/);
  assert.match(route, /verifyFoodPayment/);
  assert.match(route, /getFoodDeliveryRecoveryPaymentEvidence/);
  assert.match(route, /markFoodDeliveryRecoveryPaymentVerified/);
  assert.match(route, /bookingSubmitted: false/);
  assert.match(route, /refundSubmitted: false/);
  assert.doesNotMatch(route, /processRefund|bookLiveDelivery/);
  assert.match(paystackSource, /metadata: data\.metadata/);
  assert.match(workerSource, /recoveryPaymentReview: recoveryPaymentReview\.results/);
});

test('recovery quote retries are bounded and cannot take payment after the original courier attempt cap', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const menuSource = readFileSync(new URL('../src/commerce/restaurantMenus.js', import.meta.url), 'utf8');
  const candidateStart = workerSource.indexOf('const recoveryCandidates =');
  const candidateEnd = workerSource.indexOf('.bind(now).all()', candidateStart);
  const candidate = workerSource.slice(candidateStart, candidateEnd);
  assert.match(candidate, /recovery_quote_state IN \('NOT_STARTED','OFFERED'\)/);
  assert.match(candidate, /courier_booking_attempt_count<3/);
  assert.match(candidate, /COUNT\(\*\).*<2/s);
  const paymentClaimStart = menuSource.indexOf('async claimFoodDeliveryRecoveryPaymentInitialization');
  const paymentClaimEnd = menuSource.indexOf('async saveFoodDeliveryRecoveryPaymentInitialization', paymentClaimStart);
  const paymentClaim = menuSource.slice(paymentClaimStart, paymentClaimEnd);
  assert.match(paymentClaim, /o\.courier_booking_attempt_count<3/);
});


test('recovery payment exception ledger stores structured offer, transaction and resolution evidence', () => {
  const migration = readFileSync(new URL('../migrations/0066_food_recovery_payment_reconciliation.sql', import.meta.url), 'utf8');
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(migration, /recovery_approval_id TEXT/);
  assert.match(migration, /provider_transaction_id TEXT/);
  assert.match(migration, /exception_type TEXT/);
  assert.match(migration, /resolution_evidence_json TEXT/);
  assert.match(migration, /reviewed_by TEXT/);
  assert.match(workerSource, /recoveryPaymentReview: recoveryPaymentReview\.results/);
  assert.match(workerSource, /resolution_evidence_json=\?/);
  assert.match(workerSource, /reviewed_by=\?/);
});



test('stale recovery quote claims repair live pending offers and quarantine only orders without one', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const repairAt = workerSource.indexOf("SET recovery_quote_state='OFFERED', recovery_quote_error=NULL");
  const quarantineAt = workerSource.indexOf("SET recovery_quote_state='UNCERTAIN',\n            recovery_quote_error='STALE_RECOVERY_QUOTE_CLAIM'");
  assert.ok(repairAt >= 0 && quarantineAt > repairAt);
  const repair = workerSource.slice(repairAt, quarantineAt);
  const quarantine = workerSource.slice(quarantineAt, quarantineAt + 1800);
  assert.match(repair, /offer_state='PENDING_APPROVAL'/);
  assert.match(repair, /quote_expires_at>\?/);
  assert.match(repair, /approval_expires_at>\?/);
  assert.match(quarantine, /NOT EXISTS/);
  assert.match(quarantine, /offer_state='PENDING_APPROVAL'/);
});


test('scheduled courier dispatch excludes paid orders with unverified or mismatched payment splits', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const queryStart = workerSource.indexOf('const pendingCourierOrders =');
  const queryEnd = workerSource.indexOf('.bind(now).all()', queryStart);
  assert.ok(queryStart >= 0 && queryEnd > queryStart);
  const dispatchQuery = workerSource.slice(queryStart, queryEnd);
  assert.match(dispatchQuery, /status='PAID'/);
  assert.match(dispatchQuery, /payment_status='PAID'/);
  assert.match(dispatchQuery, /payment_split_state='VERIFIED'/);
});

test('restaurant owners receive separate durable courier status notices', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(workerSource, /pendingDeliveryStatusOwnerNotices/);
  assert.match(workerSource, /claimDeliveryStatusOwnerNotification/);
  assert.match(workerSource, /finishDeliveryStatusOwnerNotification/);
  assert.match(workerSource, /owner_notification_state='UNCERTAIN'/);
  assert.match(workerSource, /owner_phone IS NOT NULL AND TRIM\(owner_phone\)<>''/);
});


test('scheduled recovery pass reconciles legacy approval tombstones before quote discovery', () => {
  const workerSource = readFileSync(new URL('../src/worker.js', import.meta.url), 'utf8');
  const reconcileAt = workerSource.indexOf('reconcileFoodDeliveryRecoveryApprovalTombstones(now)');
  const staleAt = workerSource.indexOf('recoverStaleFoodDeliveryRecoveryQuoteClaims(now)', reconcileAt);
  const candidatesAt = workerSource.indexOf('const recoveryCandidates =', staleAt);
  assert.ok(reconcileAt >= 0 && staleAt > reconcileAt && candidatesAt > staleAt);
});

test('customer cancellation notice distinguishes queued restaurant notification from confirmed delivery', () => {
  const sessionSource = readFileSync(new URL('../src/whatsapp/sessionEngine.js', import.meta.url), 'utf8');
  assert.match(sessionSource, /A notification has been queued for the restaurant instructing them not to dispatch or hand over the food; delivery of that notice is not yet confirmed\./);
  assert.doesNotMatch(sessionSource, /The restaurant has been notified not to dispatch or hand over the food\./);
});

test('unresolved paid-order cancellation is not reported as queued when restaurant contact is unavailable', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return { sql, bind(...args) { return { sql, args }; } };
    },
    async batch(statements) {
      writes.push(...statements);
      return [{ meta: { changes: 1 } }, { meta: { changes: 0 } }];
    }
  };
  const result = await new RestaurantMenuService(db)
    .requestUnresolvedPaidOrderCancellation('+27821111111', 'food-unresolved-no-owner');
  assert.equal(result.updated, true);
  assert.equal(result.notificationQueued, false);
  assert.match(writes[1].sql, /m\.owner_phone IS NOT NULL/);
  assert.match(writes[1].sql, /TRIM\(m\.owner_phone\)<>''/);
});

test('restaurant cancellation notification is a one-attempt outbox with terminal uncertain state', async () => {
  const statements = [];
  let writeCount = 0;
  const db = {
    prepare(sql) {
      return { sql, bind(...args) { const statement = { sql, args }; statements.push(statement); return statement; },
        run: async () => ({ meta: { changes: ++writeCount < 3 ? 1 : 0 } }) };
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimRestaurantOrderCancellationNotification('food-1:CUSTOMER_CANCELLED'), true);
  assert.match(statements[0].sql, /notification_state='PENDING'/);
  assert.match(statements[0].sql, /SET notification_state='PROCESSING'/);
  assert.equal(await service.finishRestaurantOrderCancellationNotification(
    'food-1:CUSTOMER_CANCELLED', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN'
  ), true);
  assert.match(statements[1].sql, /WHERE event_id=\\? AND notification_state='PROCESSING'/);
  assert.equal(await service.finishRestaurantOrderCancellationNotification(
    'food-1:CUSTOMER_CANCELLED', 'SENT'
  ), false);
  assert.match(statements[2].sql, /WHERE event_id=\\? AND notification_state='PROCESSING'/);
});
