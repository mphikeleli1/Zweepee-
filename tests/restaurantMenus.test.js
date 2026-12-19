import test from 'node:test';
import assert from 'node:assert/strict';
import { getCustomerFoodOrderStatus, assessFoodPaymentReadiness } from '../src/commerce/foodOrderOperations.js';
import { parseRestaurantMenu, RestaurantMenuService } from '../src/commerce/restaurantMenus.js';

test('parses realistic South African restaurant menu prices', () => {
  const items = parseRestaurantMenu('Chicken burger - R65\nBeef burger: R79.50\n• Chips — 25\nChicken burger - R65');
  assert.equal(items.length, 3);
  assert.deepEqual(items.map(item => item.priceCents), [6500, 7950, 2500]);
});

test('rejects missing, zero, negative and implausible prices', () => {
  assert.deepEqual(parseRestaurantMenu('Chicken burger\nChips - R0\nWater - R-10\nSteak - R999999'), []);
});

test('searches owner-confirmed menus with natural phrase matching', async () => {
  const rows = [{
    restaurant_name: 'Local Grill',
    items_json: JSON.stringify([
      { id: 'menu_1', name: 'Chicken burger', priceCents: 6500, category: 'Food' },
      { id: 'menu_2', name: 'Beef wrap', priceCents: 7200, category: 'Food' }
    ]),
    confirmed_at: Date.now()
  }];
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  const service = new RestaurantMenuService(db);
  const results = await service.search('Burger meal');
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'Chicken burger');
  assert.equal(results[0].priceCents, 6500);
  assert.equal(results[0].priceStatus, 'OWNER_CONFIRMED');
});

test('includes the owner-confirmed restaurant pickup address in customer offers', async () => {
  const rows = [{
    restaurant_id: 'rest_1',
    restaurant_name: 'Local Grill',
    pickup_address: '12 Main Road, Sandton, Johannesburg',
    items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]),
    confirmed_at: Date.now()
  }];
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  const results = await new RestaurantMenuService(db).search('chicken burger');
  assert.equal(results[0].pickupAddress, '12 Main Road, Sandton, Johannesburg');
});

test('restaurant owner can update pickup address', async () => {
  let saved;
  const db = {
    prepare: () => ({
      bind: (...args) => ({
        run: async () => { saved = args; return { meta: { changes: 1 } }; }
      })
    })
  };
  const updated = await new RestaurantMenuService(db).updatePickupAddress('owner', '12 Main Road, Sandton');
  assert.equal(updated, true);
  assert.equal(saved[0], '12 Main Road, Sandton');
  assert.equal(saved[2], 'owner');
});

test('does not return unrelated items or any item for an empty query', async () => {
  const rows = [{
    restaurant_name: 'Local Grill',
    items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]),
    confirmed_at: Date.now()
  }];
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  const service = new RestaurantMenuService(db);
  assert.deepEqual(await service.search('pizza'), []);
  assert.deepEqual(await service.search(''), []);
});

test('keeps the same dish from different restaurants as separate offers', async () => {
  const rows = ['restaurant_1', 'restaurant_2'].map((restaurant_id, index) => ({
    restaurant_id,
    restaurant_name: index ? 'Burger Spot B' : 'Burger Spot A',
    items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: index ? 7000 : 6500 }]),
    confirmed_at: Date.now()
  }));
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  const results = await new RestaurantMenuService(db).search('chicken burger');
  assert.equal(results.length, 2);
  assert.notEqual(results[0].id, results[1].id);
  assert.deepEqual(results.map(item => item.storeName).sort(), ['Burger Spot A', 'Burger Spot B']);
});

test('does not show sold-out items in customer search', async () => {
  const rows = [{
    restaurant_id: 'rest_1',
    restaurant_name: 'Local Grill',
    items_json: JSON.stringify([
      { id: 'menu_1', name: 'Chicken burger', priceCents: 6500 },
      { id: 'menu_2', name: 'Beef burger', priceCents: 7000, available: false }
    ]),
    confirmed_at: Date.now()
  }];
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  const results = await new RestaurantMenuService(db).search('burger');
  assert.deepEqual(results.map(item => item.name), ['Chicken burger']);
});

test('does not show items from paused restaurants', async () => {
  let sql = '';
  const db = { prepare: (query) => { sql = query; return { all: async () => ({ results: [] }) }; } };
  await new RestaurantMenuService(db).search('burger');
  assert.match(sql, /status='ACTIVE'/);
});


test('does not change stock when a partial name matches multiple menu items', async () => {
  const items = [
    { id: 'one', name: 'Chicken burger', priceCents: 6500 },
    { id: 'two', name: 'Chicken burger meal', priceCents: 8500 }
  ];
  let saved;
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ items_json: JSON.stringify(items) }),
        run: async () => { saved = JSON.parse(args[0]); return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).updateItemAvailability('owner', 'chicken', false);
  assert.equal(result.updated, false);
  assert.equal(result.ambiguous, true);
  assert.equal(saved, undefined);
});


test('owner can update one exact menu item price and refresh confirmation time', async () => {
  const items = [
    { id: 'one', name: 'Chicken burger', priceCents: 6500 },
    { id: 'two', name: 'Chicken burger meal', priceCents: 8500 }
  ];
  let savedItems;
  let savedConfirmedAt;
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ items_json: JSON.stringify(items) }),
        run: async () => {
          savedItems = JSON.parse(args[0]);
          savedConfirmedAt = args[1];
          return { meta: { changes: 1 } };
        }
      })
    })
  };
  const result = await new RestaurantMenuService(db).updateItemPrice('owner', 'Chicken burger', 7500);
  assert.equal(result.updated, true);
  assert.equal(result.itemName, 'Chicken burger');
  assert.equal(savedItems[0].priceCents, 7500);
  assert.equal(savedItems[1].priceCents, 8500);
  assert.ok(savedConfirmedAt > 0);
});

test('owner price update refuses ambiguous matches and invalid prices', async () => {
  const items = [
    { id: 'one', name: 'Chicken burger', priceCents: 6500 },
    { id: 'two', name: 'Chicken burger meal', priceCents: 8500 }
  ];
  const db = {
    prepare: () => ({
      bind: () => ({
        first: async () => ({ items_json: JSON.stringify(items) }),
        run: async () => { throw new Error('Should not write an ambiguous item'); }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  const result = await service.updateItemPrice('owner', 'chicken', 7500);
  assert.equal(result.updated, false);
  assert.equal(result.ambiguous, true);
  await assert.rejects(() => service.updateItemPrice('owner', 'Chicken burger', 0), /valid positive price/i);
});

test('requires a non-empty valid menu before publishing', async () => {
  const db = { prepare: () => ({ bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }) };
  const service = new RestaurantMenuService(db);
  await assert.rejects(() => service.saveConfirmedMenu({ ownerPhone: 'owner', restaurantName: 'Cafe', items: [] }), /at least one valid/i);
  await assert.rejects(() => service.saveConfirmedMenu({ ownerPhone: 'owner', restaurantName: 'Cafe', items: [{ name: 'Tea', priceCents: 0 }] }), /at least one valid/i);
});


test('hides restaurant menus whose prices were last confirmed more than 30 days ago', async () => {
  const rows = [{
    restaurant_id: 'rest_old',
    restaurant_name: 'Old Menu Cafe',
    items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]),
    confirmed_at: Date.now() - (31 * 24 * 60 * 60 * 1000)
  }];
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  assert.deepEqual(await new RestaurantMenuService(db).search('chicken burger'), []);
});


test('creates a pending restaurant order only against an active owner-managed restaurant', async () => {
  const writes = [];
  const quoteExpiresAt = Date.now() + 60000;
  const db = {
    prepare: (sql) => ({
      all: async () => ({ results: [
        { key:'STORE_CART_THRESHOLD_CENTS',value:'10000' },
        { key:'STORE_TRANSPORT_MARGIN_LOW_PERCENT',value:'10' },
        { key:'STORE_TRANSPORT_MARGIN_HIGH_PERCENT',value:'20' }
      ] }),
      bind: (...args) => ({
        first: async () => sql.includes('SELECT owner_phone, restaurant_name')
          ? { owner_phone: '+27820000000', restaurant_name: 'Local Grill', status: 'ACTIVE', pickup_address: '12 Main Road, Sandton, Johannesburg', confirmed_at: Date.now(), items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }, { id: 'menu_2', name: 'Chips', priceCents: 2500 }]) }
          : sql.includes('SELECT * FROM restaurant_orders')
            ? { order_id: args[0], transaction_id: 'food-12345678', customer_phone: '+27821111111', restaurant_id: 'rest_1', item_price_cents: 9000, items_json: JSON.stringify([{ id: 'rest_1_menu_1', name: 'Chicken burger', priceCents: 6500, quantity: 1 }, { id: 'rest_1_menu_2', name: 'Chips', priceCents: 2500, quantity: 1 }]), delivery_address: '10 Main Road, Sandton, Johannesburg', customer_total_cents: 13400, courier_provider: 'Pingo', courier_quote_id: 'quote-1', courier_amount_cents: 4000, quote_expires_at: quoteExpiresAt, pickup_address: '12 Main Road, Sandton, Johannesburg', restaurant_name: 'Local Grill', status: 'PENDING_RESTAURANT' }
            : null,
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  const order = await service.createPendingOrder({
    orderId: 'food-12345678',
    transactionId: 'food-12345678',
    customerPhone: '+27821111111',
    restaurantId: 'rest_1',
    itemName: 'Chicken burger, Chips',
    itemPriceCents: 9000,
    items: [{ id: 'rest_1_menu_1', name: 'Chicken burger', priceCents: 6500, quantity: 1 }, { id: 'rest_1_menu_2', name: 'Chips', priceCents: 2500, quantity: 1 }],
    deliveryAddress: '10 Main Road, Sandton, Johannesburg',
    pickupAddress: '12 Main Road, Sandton, Johannesburg',
    courierProvider: 'Pingo',
    courierQuoteId: 'quote-1',
    courierAmountCents: 4000,
    customerTotalCents: 13400,
    quoteExpiresAt
  });
  assert.equal(order.ownerPhone, '+27820000000');
  assert.equal(order.status, 'PENDING_RESTAURANT');
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /INSERT OR IGNORE INTO restaurant_orders/);
});

test('rejects reuse of a transaction ID with a different order ID', async () => {
  const quoteExpiresAt = Date.now() + 60000;
  const db = {
    prepare: (sql) => ({
      all: async () => ({ results: [
        { key:'STORE_CART_THRESHOLD_CENTS',value:'10000' },
        { key:'STORE_TRANSPORT_MARGIN_LOW_PERCENT',value:'10' },
        { key:'STORE_TRANSPORT_MARGIN_HIGH_PERCENT',value:'20' }
      ] }),
      bind: (...args) => ({
        first: async () => sql.includes('SELECT owner_phone, restaurant_name')
          ? { owner_phone: '+27820000000', restaurant_name: 'Local Grill', status: 'ACTIVE',
              pickup_address: '12 Main Road, Sandton, Johannesburg', confirmed_at: Date.now(),
              items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]) }
          : { order_id: 'different-order-id', transaction_id: 'same-transaction',
              customer_phone: '+27821111111', restaurant_id: 'rest_1', item_price_cents: 6500,
              items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500, quantity: 1 }]),
              delivery_address: '10 Main Road, Sandton', pickup_address: '12 Main Road, Sandton, Johannesburg',
              courier_provider: 'Pingo', courier_quote_id: 'quote-1', courier_amount_cents: 4000,
              customer_total_cents: 10900, quote_expires_at: quoteExpiresAt },
        run: async () => ({ meta: { changes: 0 } })
      })
    })
  };
  const service = new RestaurantMenuService(db);
  await assert.rejects(() => service.createPendingOrder({
    orderId: 'new-order-id', transactionId: 'same-transaction',
    customerPhone: '+27821111111', restaurantId: 'rest_1',
    itemName: 'Chicken burger', itemPriceCents: 6500,
    items: [{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500, quantity: 1 }],
    deliveryAddress: '10 Main Road, Sandton', pickupAddress: '12 Main Road, Sandton, Johannesburg',
    courierProvider: 'Pingo', courierQuoteId: 'quote-1', courierAmountCents: 4000,
    customerTotalCents: 10900, quoteExpiresAt
  }), /already bound to a different customer order/i);
});

test('claims and persists the unique Paystack reference and exact split before provider initialization', async () => {
  let savedSql = '';
  let savedArgs = [];
  const db = { prepare: sql => ({ bind: (...args) => ({
    run: async () => { savedSql = sql; savedArgs = args; return { meta: { changes: 1 } }; }
  }) }) };
  const claimed = await new RestaurantMenuService(db).claimPaymentInitialization({
    orderId: 'food-order-123', customerPhone: '+27821111111',
    email: 'customer@example.com', reference: 'mrai-food-food-order-123',
    restaurantSubaccount: 'ACCT_RESTAURANT123',
    courierSubaccount: 'ACCT_COURIER123',
    expectedRestaurantShareCents: 9000,
    expectedCourierShareCents: 4000,
    expectedPlatformShareCents: 400
  });
  assert.equal(claimed, true);
  assert.match(savedSql, /payment_reference=\?/);
  assert.match(savedSql, /payment_status='PENDING'/);
  assert.match(savedSql, /status='PAYMENT_PENDING'/);
  assert.match(savedSql, /payment_initialization_state='PROCESSING'/);
  assert.match(savedSql, /payment_reference IS NULL/);
  assert.ok(savedArgs.includes('mrai-food-food-order-123'));
  assert.ok(savedArgs.includes('ACCT_RESTAURANT123'));
  assert.ok(savedArgs.includes('ACCT_COURIER123'));
  assert.ok(savedArgs.includes(9000));
  assert.ok(savedArgs.includes(4000));
  assert.ok(savedArgs.includes(400));
  assert.ok(savedArgs.includes(13400));
});

test('Paystack payment reference is bound to its exact food order ID before initialization', async () => {
  let databaseTouched = false;
  const db = { prepare: () => { databaseTouched = true; throw new Error('database must not be touched'); } };
  const service = new RestaurantMenuService(db);
  const base = {
    orderId: 'food-order-123', customerPhone: '+27821111111',
    email: 'customer@example.com', reference: 'mrai-food-another-order',
    restaurantSubaccount: 'ACCT_RESTAURANT123',
    courierSubaccount: 'ACCT_COURIER123',
    expectedRestaurantShareCents: 9000,
    expectedCourierShareCents: 4000,
    expectedPlatformShareCents: 400
  };
  assert.equal(await service.claimPaymentInitialization(base), false);
  await assert.rejects(() => service.savePaymentInitialization({
    ...base, authorizationUrl: 'https://checkout.paystack.com/abc123'
  }), /valid Paystack subaccounts and exact integer split shares/i);
  assert.equal(databaseTouched, false);
});

test('Paystack payment session stores the exact two-subaccount split for webhook verification', async () => {
  let savedSql = '';
  let savedArgs = [];
  const db = { prepare: sql => ({ bind: (...args) => ({
    run: async () => { savedSql = sql; savedArgs = args; return { meta: { changes: 1 } }; }
  }) }) };
  const result = await new RestaurantMenuService(db).savePaymentInitialization({
    orderId: 'food-order-123', customerPhone: '+27821111111',
    email: 'customer@example.com', reference: 'mrai-food-food-order-123',
    authorizationUrl: 'https://checkout.paystack.com/abc123',
    restaurantSubaccount: 'ACCT_RESTAURANT123',
    courierSubaccount: 'ACCT_COURIER123',
    expectedRestaurantShareCents: 9000,
    expectedCourierShareCents: 4000,
    expectedPlatformShareCents: 400
  });
  assert.equal(result, true);
  assert.match(savedSql, /payment_split_state='UNVERIFIED'/);
  assert.match(savedSql, /quote_expires_at>\?/);
  assert.ok(Number.isSafeInteger(savedArgs[savedArgs.length - 1]));
  assert.ok(savedArgs[savedArgs.length - 1] > 0);
  assert.ok(savedArgs.includes('ACCT_RESTAURANT123'));
  assert.ok(savedArgs.includes('ACCT_COURIER123'));
  assert.ok(savedArgs.includes(9000));
  assert.ok(savedArgs.includes(4000));
  assert.ok(savedArgs.includes(400));
  assert.ok(savedArgs.includes(13400));
});

test('Paystack payment session refuses identical subaccounts and invalid split amounts', async () => {
  const db = { prepare: () => ({ bind: (...args) => ({
    run: async () => ({ meta: { changes: Number(args[11]) === 13400 ? 1 : 0 } })
  }) }) };
  const service = new RestaurantMenuService(db);
  const base = {
    orderId: 'food-order-123', customerPhone: '+27821111111',
    email: 'customer@example.com', reference: 'mrai-food-food-order-123',
    authorizationUrl: 'https://checkout.paystack.com/abc123',
    restaurantSubaccount: 'ACCT_RESTAURANT123',
    courierSubaccount: 'ACCT_COURIER123',
    expectedRestaurantShareCents: 9000,
    expectedCourierShareCents: 4000,
    expectedPlatformShareCents: 400
  };
  await assert.rejects(() => service.savePaymentInitialization({
    ...base, courierSubaccount: base.restaurantSubaccount
  }), /valid Paystack subaccounts/i);
  const mismatched = await service.savePaymentInitialization({
    ...base, expectedPlatformShareCents: 401
  });
  assert.equal(mismatched, false);
});

test('a paid charge with a mismatched split is recorded but courier fulfilment is quarantined', async () => {
  let updateSql = '';
  let updateArgs = [];
  const order = {
    order_id: 'food-order-123', payment_reference: 'mrai-food-food-order-123',
    customer_total_cents: 13400, payment_status: 'PENDING', status: 'PAYMENT_PENDING'
  };
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        first: async () => order,
        run: async () => { updateSql = sql; updateArgs = args; return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).markPaymentSplitMismatch({
    reference: order.payment_reference, amountCents: 13400, eventId: '987654321', providerTransactionId: 123456789, paidAt: Date.now(),
    actualRestaurantShareCents: 8999, actualCourierShareCents: 4000,
    actualIntegrationShareCents: 250, actualPaystackShareCents: 151, paystackFeeCents: 325
  });
  assert.equal(result.updated, true);
  assert.match(updateSql, /payment_split_state='MISMATCH'/);
  assert.match(updateSql, /courier_booking_state='UNCERTAIN'/);
  assert.equal(updateArgs[0], 8999);
  assert.equal(updateArgs[1], 4000);
  assert.equal(updateArgs[2], 250);
  assert.equal(updateArgs[3], 151);
  assert.equal(updateArgs[4], 325);
  assert.equal(updateArgs[5], 'REPORTED');
  assert.equal(updateArgs[6], '123456789');
  assert.equal(updateArgs[7], 'NOT_CHECKED');
  assert.equal(updateArgs[8], '987654321');
  assert.equal(updateArgs[12], order.payment_reference);
  assert.equal(updateArgs[13], 13400);
});

test('a payment is marked split-verified only after exact split validation succeeds', async () => {
  let updateSql = '';
  let updateArgs = [];
  const order = {
    order_id: 'food-order-123', payment_reference: 'mrai-food-food-order-123',
    customer_total_cents: 13400, payment_status: 'PENDING', status: 'PAYMENT_PENDING',
    expected_restaurant_share_cents: 9000, expected_courier_share_cents: 4000,
    expected_platform_share_cents: 400
  };
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        first: async () => order,
        run: async () => { updateSql = sql; updateArgs = args; return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).markPaymentVerified({
    reference: order.payment_reference, amountCents: 13400, eventId: '987654321', providerTransactionId: 123456789, paidAt: Date.now(),
    actualRestaurantShareCents: 9000, actualCourierShareCents: 4000,
    actualIntegrationShareCents: 250, actualPaystackShareCents: 150,
    paystackFeeCents: 325
  });
  assert.equal(result.updated, true);
  assert.match(updateSql, /payment_split_state='VERIFIED'/);
  assert.match(updateSql, /payment_split_state='UNVERIFIED'/);
  assert.match(updateSql, /actual_restaurant_share_cents/);
  assert.match(updateSql, /actual_courier_share_cents/);
  assert.match(updateSql, /paystack_fee_cents/);
  assert.ok(updateArgs.includes(9000));
  assert.ok(updateArgs.includes(4000));
  assert.ok(updateArgs.includes(250));
  assert.ok(updateArgs.includes(150));
  assert.ok(updateArgs.includes(325));
  assert.ok(updateArgs.includes('REPORTED'));
  assert.ok(updateArgs.includes('123456789'));
});

test('refuses to mark a payment verified when persisted settlement shares differ', async () => {
  let writes = 0;
  const order = {
    order_id: 'food-order-123', payment_reference: 'mrai-food-food-order-123',
    customer_total_cents: 13400, payment_status: 'PENDING', status: 'PAYMENT_PENDING',
    expected_restaurant_share_cents: 9000, expected_courier_share_cents: 4000,
    expected_platform_share_cents: 400
  };
  const db = {
    prepare: () => ({ bind: () => ({
      first: async () => order,
      run: async () => { writes++; return { meta: { changes: 1 } }; }
    }) })
  };
  const result = await new RestaurantMenuService(db).markPaymentVerified({
    reference: order.payment_reference, amountCents: 13400, eventId: '987654321', providerTransactionId: '123456789',
    actualRestaurantShareCents: 8999, actualCourierShareCents: 4000,
    actualIntegrationShareCents: 250, actualPaystackShareCents: 151
  });
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'SETTLEMENT_SPLIT_MISMATCH');
  assert.equal(writes, 0);
});

test('keeps a verified payment recordable when Paystack transaction ID is unavailable, but marks settlement unknown', async () => {
  let savedArgs = [];
  const order = {
    order_id: 'food-order-123', payment_reference: 'mrai-food-food-order-123',
    customer_total_cents: 13400, payment_status: 'PENDING', status: 'PAYMENT_PENDING',
    expected_restaurant_share_cents: 9000, expected_courier_share_cents: 4000,
    expected_platform_share_cents: 400
  };
  const db = {
    prepare: () => ({ bind: (...args) => ({
      first: async () => order,
      run: async () => { savedArgs = args; return { meta: { changes: 1 } }; }
    }) })
  };
  const base = {
    reference: order.payment_reference, amountCents: 13400, eventId: '987654321',
    actualRestaurantShareCents: 9000, actualCourierShareCents: 4000,
    actualIntegrationShareCents: 250, actualPaystackShareCents: 150
  };
  for (const providerTransactionId of [undefined, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, '0', '00123', 'abc', '18446744073709551616']) {
    const result = await new RestaurantMenuService(db).markPaymentVerified({ ...base, providerTransactionId });
    assert.equal(result.updated, true);
    assert.equal(savedArgs[6], null);
    assert.equal(savedArgs[7], 'UNKNOWN');
  }
});

test('records missing Paystack fee evidence as unknown rather than zero', async () => {
  let savedArgs = [];
  const order = {
    order_id: 'food-order-123', payment_reference: 'mrai-food-food-order-123',
    customer_total_cents: 13400, payment_status: 'PENDING', status: 'PAYMENT_PENDING',
    expected_restaurant_share_cents: 9000, expected_courier_share_cents: 4000,
    expected_platform_share_cents: 400
  };
  const db = {
    prepare: () => ({ bind: (...args) => ({
      first: async () => order,
      run: async () => { savedArgs = args; return { meta: { changes: 1 } }; }
    }) })
  };
  const result = await new RestaurantMenuService(db).markPaymentVerified({
    reference: order.payment_reference, amountCents: 13400, eventId: '987654321', providerTransactionId: '123456789',
    actualRestaurantShareCents: 9000, actualCourierShareCents: 4000,
    actualIntegrationShareCents: 250, actualPaystackShareCents: 150
  });
  assert.equal(result.updated, true);
  assert.equal(savedArgs[4], null);
  assert.equal(savedArgs[5], 'UNKNOWN');
});

test('does not create restaurant orders without an unexpired live quote or complete data', async () => {
  const service = new RestaurantMenuService({ prepare: () => { throw new Error('DB must not be called'); } });
  const input = {
    orderId: 'food-12345678', transactionId: 'food-12345678',
    customerPhone: '+27821111111', restaurantId: 'rest_1',
    itemName: 'Chicken burger', itemPriceCents: 6500,
    deliveryAddress: '10 Main Road, Sandton', pickupAddress: '12 Main Road, Sandton',
    courierAmountCents: 4000, customerTotalCents: 15300,
    quoteExpiresAt: Date.now() - 1
  };
  await assert.rejects(() => service.createPendingOrder(input), /unexpired live courier quote/i);
});

test('only the registered restaurant owner can accept a pending order once', async () => {
  const updates = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => sql.includes('FROM restaurant_orders')
          ? {
              order_id: 'food-12345678', restaurant_id: 'rest_1',
              customer_phone: '+27821111111', quote_expires_at: Date.now() + 60000,
              status: 'PENDING_RESTAURANT', items_json: JSON.stringify([{ id: 'burger', name: 'Chicken burger', priceCents: 6500 }]),
              restaurant_status: 'ACTIVE', current_items_json: JSON.stringify([{ id: 'burger', name: 'Chicken burger', priceCents: 6500, available: true }]),
              menu_confirmed_at: Date.now(), pickup_address: '12 Main Road, Sandton',
              current_pickup_address: '12 Main Road, Sandton'
            }
          : { owner_phone: '+27820000000' },
        run: async () => { updates.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  const denied = await service.decideOrder('+27829999999', 'food-12345678', 'ACCEPTED_BY_RESTAURANT');
  assert.equal(denied.updated, false);
  assert.equal(denied.reason, 'NOT_AUTHORISED');
  assert.equal(updates.length, 0);
  const accepted = await service.decideOrder('+27820000000', 'food-12345678', 'ACCEPTED_BY_RESTAURANT');
  assert.equal(accepted.updated, true);
  assert.equal(accepted.customerPhone, '+27821111111');
  assert.equal(updates.length, 1);
  assert.match(updates[0].sql, /status='PENDING_RESTAURANT'/);
  assert.match(updates[0].sql, /EXISTS\s*\(/);
  assert.match(updates[0].sql, /m\.items_json=\?/);
});


test('restaurant cannot accept an order after its menu price or availability changes', async () => {
  const writes = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => sql.includes('FROM restaurant_orders')
          ? {
              order_id: 'food-menu-change', restaurant_id: 'rest_1',
              customer_phone: '+27821111111', quote_expires_at: Date.now() + 60000,
              status: 'PENDING_RESTAURANT',
              items_json: JSON.stringify([{ id: 'burger', name: 'Chicken burger', priceCents: 6500 }]),
              restaurant_status: 'ACTIVE',
              current_items_json: JSON.stringify([{ id: 'burger', name: 'Chicken burger', priceCents: 7500, available: true }]),
              menu_confirmed_at: Date.now(), pickup_address: '12 Main Road',
              current_pickup_address: '12 Main Road'
            }
          : { owner_phone: '+27820000000' },
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  const result = await service.decideOrder('+27820000000', 'food-menu-change', 'ACCEPTED_BY_RESTAURANT');
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'MENU_CHANGED');
  assert.equal(result.customerPhone, '+27821111111');
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /REJECTED_BY_RESTAURANT/);
});


test('customer can cancel only their own pending restaurant order and owner is returned for notification', async () => {
  const writes = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => {
          if (sql.includes('FROM restaurant_orders')) return {
            order_id: 'food-cancel-1',
            customer_phone: '+27821111111',
            restaurant_id: 'rest_1',
            restaurant_name: 'Local Grill',
            quote_expires_at: Date.now() + 60000,
            status: 'PENDING_RESTAURANT'
          };
          return { owner_phone: '+27820000000', restaurant_name: 'Local Grill' };
        },
        run: async () => {
          writes.push({ sql, args });
          return { meta: { changes: 1 } };
        }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  const denied = await service.cancelPendingOrder('+27829999999', 'food-cancel-1');
  assert.equal(denied.updated, false);
  assert.equal(denied.reason, 'NOT_AUTHORISED');
  assert.equal(writes.length, 0);

  const cancelled = await service.cancelPendingOrder('+27821111111', 'food-cancel-1');
  assert.equal(cancelled.updated, true);
  assert.equal(cancelled.ownerPhone, '+27820000000');
  assert.equal(cancelled.restaurantName, 'Local Grill');
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /status='CANCELLED'/);
  assert.match(writes[0].sql, /status='PENDING_RESTAURANT'/);
});

test('courier booking claim requires a verified Paystack split', async () => {
  let write;
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; }
      })
    })
  };
  const claimed = await new RestaurantMenuService(db).claimCourierBooking('paid-order-1');
  assert.equal(claimed, true);
  assert.match(write.sql, /payment_split_state='VERIFIED'/);
  assert.match(write.sql, /payment_status='PAID'/);
  assert.match(write.sql, /courier_booking_attempt_count=courier_booking_attempt_count\+1/);
  assert.match(write.sql, /courier_booking_attempt_count < 3/);
});

test('releases a courier booking claim only from an in-flight or uncertain paid order with no booking', async () => {
  let write;
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; }
      })
    })
  };
  const released = await new RestaurantMenuService(db).releaseCourierBookingForSafeRetry('paid-order-1');
  assert.equal(released, true);
  assert.match(write.sql, /courier_booking_state='NOT_STARTED'/);
  assert.match(write.sql, /courier_booking_id IS NULL/);
  assert.match(write.sql, /status='PAID'/);
  assert.match(write.sql, /courier_booking_state IN \('PROCESSING','UNCERTAIN'\)/);
  assert.match(write.sql, /payment_split_state='VERIFIED'/);
  assert.match(write.sql, /courier_booking_attempt_count < 3/);
});

test('reads the durable courier booking attempt count', async () => {
  const db = { prepare: sql => ({ bind: (...args) => ({ first: async () => ({ courier_booking_attempt_count: 2 }) }) }) };
  assert.equal(await new RestaurantMenuService(db).getCourierBookingAttemptCount('paid-order-1'), 2);
});

test('marks a courier booking retry limit as terminal only after three attempts', async () => {
  let write;
  const db = { prepare: sql => ({ bind: (...args) => ({ run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; } }) }) };
  assert.equal(await new RestaurantMenuService(db).markCourierBookingRetryExhausted('paid-order-1'), true);
  assert.match(write.sql, /courier_booking_state='REJECTED'/);
  assert.match(write.sql, /courier_booking_attempt_count >= 3/);
  assert.match(write.sql, /courier_booking_id IS NULL/);
});

test('courier booking notices are claimed once per recipient', async () => {
  const writes = [];
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimCourierBookingNotice('paid-order-1', 'customer'), true);
  assert.match(writes[0].sql, /courier_booking_customer_notice_state='PROCESSING'/);
  assert.match(writes[0].sql, /courier_booking_id IS NOT NULL/);
  assert.equal(await service.claimCourierBookingNotice('paid-order-1', 'owner'), true);
  assert.match(writes[1].sql, /courier_booking_owner_notice_state='PROCESSING'/);
  assert.equal(await service.claimCourierBookingNotice('paid-order-1', 'unknown'), false);
});

test('courier booking notice completion only advances a claimed notice', async () => {
  let write;
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.finishCourierBookingNotice('paid-order-1', 'customer', 'SENT'), true);
  assert.match(write.sql, /courier_booking_customer_notice_state=\?/);
  assert.match(write.sql, /courier_booking_customer_notice_state='PROCESSING'/);
  assert.equal(await service.finishCourierBookingNotice('paid-order-1', 'owner', 'PENDING'), false);
});

test('courier failure notices are claimed once per recipient', async () => {
  const writes = [];
  const db = { prepare: sql => ({ bind: (...args) => ({ run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; } }) }) };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimCourierFailureNotice('paid-order-1', 'customer'), true);
  assert.match(writes[0].sql, /courier_failure_customer_notice_state='PROCESSING'/);
  assert.match(writes[0].sql, /courier_booking_state IN \('REJECTED','UNCERTAIN'\)/);
  assert.equal(await service.claimCourierFailureNotice('paid-order-1', 'owner'), true);
  assert.match(writes[1].sql, /courier_failure_owner_notice_state='PROCESSING'/);
  assert.equal(await service.claimCourierFailureNotice('paid-order-1', 'unknown'), false);
});

test('courier failure notice completion only advances a claimed notice', async () => {
  let write;
  const db = { prepare: sql => ({ bind: (...args) => ({ run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; } }) }) };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.finishCourierFailureNotice('paid-order-1', 'customer', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN'), true);
  assert.match(write.sql, /courier_failure_customer_notice_state='PROCESSING'/);
  assert.equal(write.args[0], 'UNCERTAIN');
  assert.equal(await service.finishCourierFailureNotice('paid-order-1', 'owner', 'PENDING'), false);
});

test('does not reapply duplicate courier status webhooks', async () => {
  const writes = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ order_id: 'order-1', delivery_status: 'PICKED_UP' }),
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).updateCourierStatus({
    bookingId: 'booking-1', status: 'PICKED_UP'
  });
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'DUPLICATE_STATUS');
  assert.equal(writes.length, 0);
});

test('accepts a forward courier status transition once', async () => {
  const writes = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ order_id: 'order-1', delivery_status: 'PICKED_UP' }),
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).updateCourierStatus({
    bookingId: 'booking-1', status: 'IN_TRANSIT'
  });
  assert.equal(result.updated, true);
  assert.equal(writes.length, 1);
});


test('concurrent menu price edit retries against the latest snapshot and preserves another edit', async () => {
  const first = [{ id: 'one', name: 'Chicken burger', priceCents: 6500 }];
  const concurrent = [{ id: 'one', name: 'Chicken burger', priceCents: 6500, available: false }];
  const writes = [];
  let reads = 0;
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ items_json: JSON.stringify(reads++ === 0 ? first : concurrent) }),
        run: async () => {
          writes.push({ sql, args });
          return { meta: { changes: writes.length === 1 ? 0 : 1 } };
        }
      })
    })
  };
  const result = await new RestaurantMenuService(db).updateItemPrice('owner', 'Chicken burger', 7500);
  assert.equal(result.updated, true);
  assert.equal(writes.length, 2);
  const saved = JSON.parse(writes[1].args[0]);
  assert.equal(saved[0].priceCents, 7500);
  assert.equal(saved[0].available, false);
  assert.match(writes[1].sql, /items_json=\?/);
});

test('menu edit reports a conflict instead of overwriting after repeated concurrent changes', async () => {
  const writes = [];
  const db = {
    prepare: () => ({
      bind: (...args) => ({
        first: async () => ({ items_json: JSON.stringify([{ id: 'one', name: 'Chicken burger', priceCents: 6500 }]) }),
        run: async () => { writes.push(args); return { meta: { changes: 0 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).updateItemAvailability('owner', 'Chicken burger', false);
  assert.equal(result.updated, false);
  assert.equal(result.conflict, true);
  assert.equal(writes.length, 4);
});

test('menu availability requires an explicit boolean', async () => {
  const service = new RestaurantMenuService({ prepare: () => { throw new Error('must not query'); } });
  await assert.rejects(() => service.updateItemAvailability('owner', 'Chicken burger', 'false'), /explicit boolean/);
});


test('expires only unpaid pending or accepted orders after the courier quote deadline', async () => {
  let write;
  const db = { prepare: sql => ({ bind: (...args) => ({
    run: async () => { write = { sql, args }; return { meta: { changes: 2 } }; }
  }) }) };
  const now = 1800000000000;
  const count = await new RestaurantMenuService(db).expireUnpaidOrders(now);
  assert.equal(count, 2);
  assert.ok(write.sql.includes("status IN ('PENDING_RESTAURANT','ACCEPTED_BY_RESTAURANT')"));
  assert.match(write.sql, /payment_status='NOT_STARTED'/);
  assert.match(write.sql, /payment_initialization_state='NOT_STARTED'/);
  assert.ok(write.sql.includes('quote_expires_at<=?'));
  assert.match(write.sql, /food_expiry_customer_notice_state='PENDING'/);
  assert.match(write.sql, /food_expiry_owner_notice_state='PENDING'/);
  assert.deepEqual(write.args, [now, now, now]);
});

test('expired-order notice claims are atomic and recipient-specific', async () => {
  const writes = [];
  const db = { prepare: sql => ({ bind: (...args) => ({
    run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
  }) }) };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimFoodExpiryNotice('order-1', 'customer'), true);
  assert.match(writes[0].sql, /food_expiry_customer_notice_state='PROCESSING'/);
  assert.match(writes[0].sql, /status='EXPIRED'/);
  assert.match(writes[0].sql, /status='PAYMENT_PENDING'/);
  assert.match(writes[0].sql, /quote_expires_at<=\?/);
  assert.match(writes[0].sql, /payment_status='NOT_STARTED'/);
  assert.equal(await service.claimFoodExpiryNotice('order-1', 'owner'), true);
  assert.match(writes[1].sql, /food_expiry_owner_notice_state='PROCESSING'/);
  assert.equal(await service.claimFoodExpiryNotice('order-1', 'unknown'), false);
});

test('expired-order notice completion only advances a claimed notice', async () => {
  let write;
  const db = { prepare: sql => ({ bind: (...args) => ({
    run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; }
  }) }) };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.finishFoodExpiryNotice('order-1', 'customer', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN'), true);
  assert.match(write.sql, /food_expiry_customer_notice_state='PROCESSING'/);
  assert.equal(write.args[0], 'UNCERTAIN');
  assert.equal(await service.finishFoodExpiryNotice('order-1', 'owner', 'PENDING'), false);
});


test('restaurant decision after quote expiry queues durable notices for both customer and owner', async () => {
  const writes = [];
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        first: async () => sql.includes('SELECT o.*, m.paystack_subaccount_code')
          ? { order_id: 'food-expired-123', restaurant_id: 'rest_1',
              customer_phone: '+27821111111', quote_expires_at: Date.now() - 1000,
              status: 'PENDING_RESTAURANT' }
          : { owner_phone: '+27820000000' },
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).decideOrder(
    '+27820000000', 'food-expired-123', 'ACCEPTED_BY_RESTAURANT'
  );
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'QUOTE_EXPIRED');
  assert.equal(result.customerPhone, '+27821111111');
  assert.equal(writes.length, 1);
  assert.match(writes[0].sql, /status='EXPIRED'/);
  assert.match(writes[0].sql, /food_expiry_customer_notice_state='PENDING'/);
  assert.match(writes[0].sql, /food_expiry_owner_notice_state='PENDING'/);
});



test('food order status operation is read-only and formats persisted status facts', () => {
  const result = getCustomerFoodOrderStatus({
    status: 'COURIER_BOOKED',
    payment_status: 'PAID',
    courier_eta_minutes: 18,
    courier_tracking_url: 'https://courier.example/track/123'
  }, 1000);
  assert.deepEqual(result, {
    status: 'COURIER_BOOKED',
    message: 'Courier booked. Your order is being prepared for collection.',
    courierEtaMinutes: 18,
    courierTrackingUrl: 'https://courier.example/track/123',
    expiredUnpaidLink: false
  });
});

test('food order status warns against paying an expired Paystack link', () => {
  const result = getCustomerFoodOrderStatus({
    status: 'PAYMENT_PENDING',
    payment_status: 'PENDING',
    quote_expires_at: 999
  }, 1000);
  assert.equal(result.expiredUnpaidLink, true);
  assert.match(result.message, /Do not pay the old link/);
});

test('food order status rejects missing orders and invalid evaluation times', () => {
  assert.throws(() => getCustomerFoodOrderStatus(null, 1000), /persisted food order/);
  assert.throws(() => getCustomerFoodOrderStatus({ status: 'PAID' }, NaN), /evaluation time/);
});


test('food payment preflight is pure and returns persisted payment link without reinitializing', () => {
  const result = assessFoodPaymentReadiness({
    status: 'ACCEPTED_BY_RESTAURANT', payment_status: 'NOT_STARTED',
    payment_initialization_state: 'READY', payment_authorization_url: 'https://checkout.paystack.com/abc',
    quote_expires_at: 5000
  }, { now: 1000, courierSubaccount: 'ACCT_COURIER' });
  assert.equal(result.code, 'EXISTING_LINK_READY');
  assert.equal(result.authorizationUrl, 'https://checkout.paystack.com/abc');
});

test('food payment preflight refuses to repeat uncertain or expired payment initialization', () => {
  const base = { status: 'ACCEPTED_BY_RESTAURANT', payment_status: 'NOT_STARTED', quote_expires_at: 5000, paystack_subaccount_code: 'ACCT_RESTAURANT', item_price_cents: 9000, courier_amount_cents: 4000, customer_total_cents: 13400 };
  assert.equal(assessFoodPaymentReadiness({ ...base, payment_initialization_state: 'UNCERTAIN' }, { now: 1000, courierSubaccount: 'ACCT_COURIER' }).code, 'INITIALIZATION_UNCERTAIN');
  assert.equal(assessFoodPaymentReadiness({ ...base, payment_status: 'PENDING', quote_expires_at: 500 }, { now: 1000, courierSubaccount: 'ACCT_COURIER' }).code, 'EXPIRED_EXISTING_PAYMENT');
});

test('food payment preflight validates restaurant and courier payout configuration before claim', () => {
  const base = { status: 'ACCEPTED_BY_RESTAURANT', payment_status: 'NOT_STARTED', payment_initialization_state: 'NONE', quote_expires_at: 5000, paystack_subaccount_code: 'ACCT_RESTAURANT', item_price_cents: 9000, courier_amount_cents: 4000, customer_total_cents: 13400 };
  assert.equal(assessFoodPaymentReadiness(base, { now: 1000 }).code, 'PAYOUT_ACCOUNTS_MISSING');
  const ready = assessFoodPaymentReadiness(base, { now: 1000, courierSubaccount: 'ACCT_COURIER' });
  assert.equal(ready.code, 'READY_TO_CLAIM');
  assert.equal(ready.expectedPlatformShareCents, 400);
});

test('food payment preflight preserves an existing link even after quote expiry, with expiry explicitly flagged', () => {
  const result = assessFoodPaymentReadiness({
    status: 'ACCEPTED_BY_RESTAURANT', payment_status: 'NOT_STARTED',
    payment_initialization_state: 'READY', payment_authorization_url: 'https://checkout.paystack.com/old',
    quote_expires_at: 500
  }, { now: 1000, courierSubaccount: 'ACCT_COURIER' });
  assert.equal(result.code, 'EXISTING_LINK_READY');
  assert.equal(result.quoteExpired, true);
});

test('food payment preflight rejects malformed totals and non-Paystack links', () => {
  const base = { status: 'ACCEPTED_BY_RESTAURANT', payment_status: 'NOT_STARTED', payment_initialization_state: 'NOT_STARTED', quote_expires_at: 5000, paystack_subaccount_code: 'ACCT_RESTAURANT', item_price_cents: 9000, courier_amount_cents: 4000, customer_total_cents: 13000 };
  assert.equal(assessFoodPaymentReadiness({ ...base, customer_total_cents: Number.NaN }, { now: 1000, courierSubaccount: 'ACCT_COURIER' }).code, 'ORDER_AMOUNT_INVALID');
  assert.equal(assessFoodPaymentReadiness({ ...base, payment_initialization_state: 'READY', payment_authorization_url: 'https://evil.example/pay' }, { now: 1000, courierSubaccount: 'ACCT_COURIER' }).code, 'EXISTING_PAYMENT_LINK_INVALID');
});
