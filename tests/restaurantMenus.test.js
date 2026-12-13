import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRestaurantMenu, RestaurantMenuService, buildFoodDeliveryRecoveryApprovalPayload } from '../src/commerce/restaurantMenus.js';
import { hashApprovalPayload } from '../src/lib/approvalLedger.js';

test('courier status update and customer notification are committed together', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return {
        sql,
        bind(...args) {
          const statement = { sql, args };
          statements.push(statement);
          if (sql.includes('FROM restaurant_orders o LEFT JOIN restaurant_menus') && sql.includes("courier_booking_state='BOOKED'")) {
            statement.first = async () => ({
              order_id: 'food_123', customer_phone: '+27820000000',
              delivery_status: 'PICKED_UP', booking_count: 1
            });
          }
          return statement;
        }
      };
    },
    async batch(batch) {
      assert.equal(batch.length, 2);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const result = await new RestaurantMenuService(db).updateCourierStatus({
    bookingId: 'picup_123', status: 'IN_TRANSIT'
  });
  assert.equal(result.updated, true);
  assert.equal(result.notificationQueued, true);
  assert.equal(result.eventId, 'picup_123:IN_TRANSIT');
  const queuedNotice = statements.find(statement => statement.sql.includes('INSERT OR IGNORE INTO restaurant_delivery_status_notifications'));
  assert.ok(queuedNotice);
  assert.ok(queuedNotice.sql.includes('SELECT ?, o.order_id, o.courier_booking_id, ?, o.customer_phone'));
});

test('courier status transition snapshots restaurant contact and queues a separate owner notice', async () => {
  const writes = [];
  let lookupSql = '';
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        first: async () => {
          lookupSql = sql;
          return { order_id: 'order-1', customer_phone: '+27820000000',
            owner_phone: '+27821111111', delivery_status: 'PICKED_UP', booking_count: 1 };
        },
        sql, args
      })
    }),
    batch: async statements => { writes.push(...statements); return statements.map(() => ({ meta: { changes: 1 } })); }
  };
  const result = await new RestaurantMenuService(db).updateCourierStatus({
    bookingId: 'booking-owner-1', status: 'IN_TRANSIT'
  });
  assert.equal(result.updated, true);
  assert.match(lookupSql, /LEFT JOIN restaurant_menus/);
  const insert = writes.find(statement => statement.sql.includes('INSERT OR IGNORE INTO restaurant_delivery_status_notifications'));
  assert.ok(insert);
  assert.match(insert.sql, /owner_phone/);
  assert.match(insert.sql, /owner_notification_state/);
  assert.match(insert.sql, /owner_notification_error/);
  assert.match(insert.sql, /RESTAURANT_CONTACT_MISSING/);
  assert.match(insert.sql, /CASE WHEN m\.owner_phone IS NULL/);
});

test('restaurant courier status notice has its own single-use durable claim and completion', async () => {
  const writes = [];
  const db = { prepare: sql => ({ bind: (...args) => ({
    run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
  }) }) };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimDeliveryStatusOwnerNotification('booking-1:DELIVERED'), true);
  assert.match(writes[0].sql, /owner_notification_state='PROCESSING'/);
  assert.match(writes[0].sql, /owner_notification_state='PENDING'/);
  assert.match(writes[0].sql, /owner_phone IS NOT NULL/);
  assert.match(writes[0].sql, /TRIM\(owner_phone\)<>''/);
  assert.equal(await service.finishDeliveryStatusOwnerNotification('booking-1:DELIVERED', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN'), true);
  assert.match(writes[1].sql, /owner_notification_state='PROCESSING'/);
  assert.equal(writes[1].args[0], 'UNCERTAIN');
});

test('courier status notification claims are one-attempt and terminal', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { statements.push({ sql, args }); return { run: async () => ({ meta: { changes: 1 } }) }; } };
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimDeliveryStatusNotification('picup_123:DELIVERED'), true);
  assert.equal(await service.finishDeliveryStatusNotification('picup_123:DELIVERED', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN'), true);
  assert.match(statements[0].sql, /notification_state='PENDING'/);
  assert.match(statements[1].sql, /notification_state='PROCESSING'/);
});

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

test('pickup address mutation fails closed without central approval', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const updated = await new RestaurantMenuService(db).updatePickupAddress('owner', '12 Main Road, Sandton');
  assert.equal(updated, false);
  assert.equal(writes, 0);
});

test('restaurant pause and resume mutations fail closed without central approval', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.setRestaurantStatus('owner', 'PAUSED'), false);
  assert.equal(await service.setRestaurantStatus('owner', 'ACTIVE'), false);
  assert.equal(writes, 0);
});

test('payout destination mutation fails closed until recipient verification and approval exist', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const saved = await new RestaurantMenuService(db).setPaystackSubaccount('owner', 'ACCT_RESTAURANT123');
  assert.equal(saved, false);
  assert.equal(writes, 0);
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


test('prepares stock approval only for one exact owner menu item and freezes the full menu snapshot', async () => {
  const original = [
    { id: 'menu_1', name: 'Chicken burger', priceCents: 6500 },
    { id: 'menu_2', name: 'Chips', priceCents: 2500 }
  ];
  const db = { prepare: () => ({ bind: () => ({ first: async () => ({
    restaurant_id: 'rest_27820000000', restaurant_name: 'Local Grill',
    items_json: JSON.stringify(original)
  }) }) }) };
  const service = new RestaurantMenuService(db);
  const preview = await service.prepareItemAvailabilityChange('+27820000000', 'Chicken burger', false);
  assert.equal(preview.found, true);
  assert.equal(preview.itemId, 'menu_1');
  assert.deepEqual(JSON.parse(preview.expectedItemsJson), original);
  assert.equal(JSON.parse(preview.nextItemsJson)[0].available, false);
  assert.equal(JSON.parse(preview.nextItemsJson)[1].available, undefined);
  assert.equal((await service.prepareItemAvailabilityChange('+27820000000', 'chicken', false)).found, false);
});

test('stock approval rejects a snapshot that changes price or other menu data', async () => {
  let batches = 0;
  const db = { batch: async () => { batches++; return []; }, prepare: () => ({ bind: () => ({}) }) };
  const service = new RestaurantMenuService(db);
  await assert.rejects(() => service.updateItemAvailabilityWithApproval({
    ownerPhone: '+27820000000', restaurantId: 'rest_27820000000',
    expectedItemsJson: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]),
    nextItemsJson: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 7500, available: false }]),
    approvalId: 'restaurant-stock:test', payloadHash: 'a'.repeat(64),
    expiresAt: Date.now() + 60000
  }), /INVALID_STOCK_CHANGE/);
  assert.equal(batches, 0);
});

test('stock change commits only with an exact hashed one-use approval reservation', async () => {
  const expectedItemsJson = JSON.stringify([
    { id: 'menu_1', name: 'Chicken burger', priceCents: 6500 },
    { id: 'menu_2', name: 'Chips', priceCents: 2500 }
  ]);
  const nextItemsJson = JSON.stringify([
    { id: 'menu_1', name: 'Chicken burger', priceCents: 6500, available: false },
    { id: 'menu_2', name: 'Chips', priceCents: 2500 }
  ]);
  const payloadHash = await hashApprovalPayload({
    ownerPhone: '+27820000000', restaurantId: 'rest_1', itemId: 'menu_1',
    expectedItemsJson, nextItemsJson, available: false
  });
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) { const statement = { sql, args }; statements.push(statement); return statement; } };
    },
    async batch(batch) {
      assert.equal(batch.length, 3);
      return batch.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const result = await new RestaurantMenuService(db).updateItemAvailabilityWithApproval({
    ownerPhone: '+27820000000', restaurantId: 'rest_1', itemId: 'menu_1',
    available: false, expectedItemsJson, nextItemsJson,
    approvalId: 'restaurant-stock:single-use', payloadHash, expiresAt: Date.now() + 60000
  });
  assert.deepEqual(result, { updated: true });
  assert.match(statements[0].sql, /mrai_action_approval_locks/);
  assert.match(statements[0].sql, /mrai_action_approval_tombstones/);
  assert.match(statements[1].sql, /terminal_state/);
  assert.match(statements[2].sql, /DELETE FROM mrai_action_approval_locks/);
});

test('stock approval hash must bind the exact item, snapshots and availability', async () => {
  let batches = 0;
  const db = { batch: async () => { batches++; return []; }, prepare: () => ({ bind: () => ({}) }) };
  const service = new RestaurantMenuService(db);
  const expectedItemsJson = JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]);
  const nextItemsJson = JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500, available: false }]);
  const payloadHash = await hashApprovalPayload({
    ownerPhone: '+27820000000', restaurantId: 'rest_1', itemId: 'menu_1',
    expectedItemsJson, nextItemsJson, available: true
  });
  await assert.rejects(() => service.updateItemAvailabilityWithApproval({
    ownerPhone: '+27820000000', restaurantId: 'rest_1', itemId: 'menu_1',
    available: false, expectedItemsJson, nextItemsJson,
    approvalId: 'restaurant-stock:test', payloadHash, expiresAt: Date.now() + 60000
  }), /STOCK_APPROVAL_PAYLOAD_MISMATCH/);
  assert.equal(batches, 0);
});

test('stock mutation fails closed until exact central approval is implemented', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const result = await new RestaurantMenuService(db).updateItemAvailability('owner', 'Chicken burger', false);
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'CENTRAL_ACTION_APPROVAL_REQUIRED');
  assert.equal(writes, 0);
});


test('price mutation fails closed until exact central approval is implemented', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const result = await new RestaurantMenuService(db).updateItemPrice('owner', 'Chicken burger', 7500);
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'CENTRAL_ACTION_APPROVAL_REQUIRED');
  assert.equal(writes, 0);
});

test('price mutation remains fail-closed and rejects invalid values', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const service = new RestaurantMenuService(db);
  const result = await service.updateItemPrice('owner', 'Chicken burger', 7500);
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'CENTRAL_ACTION_APPROVAL_REQUIRED');
  assert.equal(writes, 0);
  await assert.rejects(() => service.updateItemPrice('owner', 'Chicken burger', 0), /valid positive price/i);
});

test('legacy menu publication entry point is disabled and cannot bypass central approval', async () => {
  let writes = 0;
  const db = { prepare: () => { writes += 1; return { bind: () => ({ run: async () => ({ meta: { changes: 1 } }) }) }; } };
  const service = new RestaurantMenuService(db);
  await assert.rejects(() => service.saveConfirmedMenu({
    ownerPhone: '27820000000', restaurantName: 'Cafe',
    items: [{ name: 'Tea', priceCents: 2500 }]
  }), /CENTRAL_ACTION_APPROVAL_REQUIRED/);
  assert.equal(writes, 0);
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

test('Paystack payment session stores the exact two-subaccount split for webhook verification', async () => {
  let savedSql = '';
  let savedArgs = [];
  const db = { prepare: sql => ({ bind: (...args) => ({
    run: async () => { savedSql = sql; savedArgs = args; return { meta: { changes: 1 } }; }
  }) }) };
  const result = await new RestaurantMenuService(db).savePaymentInitialization({
    orderId: 'food-order-123', customerPhone: '+27821111111',
    email: 'customer@example.com', reference: 'mrai-food-12345678',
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
    email: 'customer@example.com', reference: 'mrai-food-12345678',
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
    order_id: 'food-order-123', payment_reference: 'mrai-food-12345678',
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
    order_id: 'food-order-123', payment_reference: 'mrai-food-12345678',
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
    order_id: 'food-order-123', payment_reference: 'mrai-food-12345678',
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
    order_id: 'food-order-123', payment_reference: 'mrai-food-12345678',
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
    order_id: 'food-order-123', payment_reference: 'mrai-food-12345678',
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
  assert.equal(savedArgs[6], null);
  assert.equal(savedArgs[7], 'UNKNOWN');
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
        sql, args,
        first: async () => sql.includes('FROM restaurant_orders')
          ? {
              order_id: 'food-12345678', restaurant_id: 'rest_1',
              customer_phone: '+27821111111', restaurant_name: 'Local Grill',
              quote_expires_at: Date.now() + 60000,
              status: 'PENDING_RESTAURANT', items_json: JSON.stringify([{ id: 'burger', name: 'Chicken burger', priceCents: 6500 }]),
              restaurant_status: 'ACTIVE', current_items_json: JSON.stringify([{ id: 'burger', name: 'Chicken burger', priceCents: 6500, available: true }]),
              menu_confirmed_at: Date.now(), pickup_address: '12 Main Road, Sandton',
              current_pickup_address: '12 Main Road, Sandton', restaurant_prep_time_minutes: 30
            }
          : { owner_phone: '+27820000000' },
        run: async () => { updates.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    }),
    batch: async statements => {
      updates.push(...statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const service = new RestaurantMenuService(db);
  const denied = await service.decideOrder('+27829999999', 'food-12345678', 'ACCEPTED_BY_RESTAURANT');
  assert.equal(denied.updated, false);
  assert.equal(denied.reason, 'NOT_AUTHORISED');
  assert.equal(updates.length, 0);
  const accepted = await service.decideOrder('+27820000000', 'food-12345678', 'ACCEPTED_BY_RESTAURANT');
  assert.equal(accepted.updated, true);
  assert.equal(accepted.customerPhone, '+27821111111');
  assert.equal(updates.length, 2);
  assert.match(updates[0].sql, /status='PENDING_RESTAURANT'/);
  assert.match(updates[1].sql, /restaurant_order_customer_notifications/);
  assert.match(updates[0].sql, /EXISTS\s*\(/);
  assert.match(updates[0].sql, /m\.items_json=\?/);
});


test('restaurant cannot accept an order after its menu price or availability changes', async () => {
  const writes = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        sql, args,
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
    }),
    batch: async statements => {
      writes.push(...statements);
      return statements.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const service = new RestaurantMenuService(db);
  const result = await service.decideOrder('+27820000000', 'food-menu-change', 'ACCEPTED_BY_RESTAURANT');
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'MENU_CHANGED');
  assert.equal(result.customerPhone, '+27821111111');
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /REJECTED_BY_RESTAURANT/);
  assert.match(writes[1].sql, /restaurant_order_customer_notifications/);
});


test('customer cancellation and restaurant warning are queued atomically', async () => {
  const writes = [];
  const db = {
    prepare: sql => {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.first = async () => ({
        order_id: 'food-cancel-1',
        customer_phone: '+27821111111',
        restaurant_id: 'rest_1',
        restaurant_name: 'Local Grill',
        current_restaurant_name: 'Local Grill',
        owner_phone: '+27820000000',
        quote_expires_at: Date.now() + 60000,
        status: 'PENDING_RESTAURANT'
      });
      statement.run = async () => {
        writes.push(statement);
        return { meta: { changes: 1 } };
      };
      return statement;
    },
    batch: async statements => {
      writes.push(...statements);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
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
  assert.equal(cancelled.notificationQueued, true);
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /status='CANCELLED'/);
  assert.match(writes[0].sql, /status='PENDING_RESTAURANT'/);
  assert.match(writes[1].sql, /restaurant_order_cancellation_notifications/);
  assert.ok(writes[1].sql.includes('SELECT ?, o.order_id, m.owner_phone'));
  assert.ok(writes[1].args.includes('food-cancel-1:CUSTOMER_CANCELLED'));
  assert.ok(writes[1].args[1].includes('Do not prepare this order.'));
});

test('restaurant cancellation notification claims are single-use and terminal outcomes are guarded', async () => {
  const writes = [];
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        run: async () => { writes.push({ sql, args }); return { meta: { changes: 1 } }; }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimRestaurantOrderCancellationNotification('food-cancel-1:CUSTOMER_CANCELLED'), true);
  assert.match(writes[0].sql, /notification_state='PROCESSING'/);
  assert.equal(await service.finishRestaurantOrderCancellationNotification(
    'food-cancel-1:CUSTOMER_CANCELLED', 'SENT'
  ), true);
  assert.equal(writes[1].args[0], 'SENT');
  assert.match(writes[1].sql, /notification_state='PROCESSING'/);
  assert.equal(await service.finishRestaurantOrderCancellationNotification(
    'food-cancel-1:CUSTOMER_CANCELLED', 'PENDING'
  ), false);
});

test('stale original courier booking claims are quarantined and never automatically reclaimed', async () => {
  let write;
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; }
      })
    })
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.quarantineStaleCourierBookingClaims(600000, 300000), 1);
  assert.match(write.sql, /courier_booking_state='UNCERTAIN'/);
  assert.match(write.sql, /STALE_COURIER_BOOKING_CLAIM/);
  assert.match(write.sql, /courier_booking_attempted_at<=\?/);
  assert.match(write.sql, /courier_booking_id IS NULL/);
  assert.match(write.sql, /status='PAID'/);
  assert.match(write.sql, /payment_status='PAID'/);
  assert.match(write.sql, /courier_failure_customer_notice_state='PENDING'/);
  assert.match(write.sql, /courier_failure_owner_notice_state='PENDING'/);
  assert.deepEqual(write.args, [600000, 300000]);
  assert.equal(await service.quarantineStaleCourierBookingClaims(600000, 999), 0);
});

test('courier booking reconciliation requires independently recorded evidence and only resolves a verified uncertain order', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.run = async () => { statements.push(statement); return { meta: { changes: 1 } }; };
      return statement;
    },
    batch: async items => {
      statements.push(...items);
      return items.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const result = await new RestaurantMenuService(db).reconcileCourierBookingEvidence({
    orderId: 'paid-order-1', bookingId: 'picup-booking-123',
    providerId: 'picup', etaMinutes: 35, reviewer: 'Ops reviewer',
    evidenceReference: 'Picup portal record 12345678', now: 600000
  });
  assert.equal(result.updated, true);
  assert.equal(statements.length, 3);
  assert.match(statements[0].sql, /food_courier_booking_reconciliation_audit/);
  assert.match(statements[0].sql, /courier_booking_state='UNCERTAIN'/);
  assert.match(statements[0].sql, /payment_split_state='VERIFIED'/);
  assert.match(statements[1].sql, /courier_booking_state='BOOKED'/);
  assert.match(statements[1].sql, /courier_booking_state='UNCERTAIN'/);
  assert.match(statements[1].sql, /food_courier_booking_reconciliation_audit/);
  assert.match(statements[2].sql, /offer_state='BOOKED'/);
  assert.match(statements[2].sql, /offer_state='UNCERTAIN'/);
});

test('courier booking reconciliation rejects malformed or missing evidence', async () => {
  let batches = 0;
  const db = { batch: async () => { batches++; return []; }, prepare: () => ({ bind: () => ({}) }) };
  const result = await new RestaurantMenuService(db).reconcileCourierBookingEvidence({
    orderId: 'paid-order-1', bookingId: 'bad booking id', providerId: 'picup',
    etaMinutes: 35, reviewer: 'Ops reviewer', evidenceReference: 'Picup portal record 12345678'
  });
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'INVALID_COURIER_RECONCILIATION_EVIDENCE');
  assert.equal(batches, 0);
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
  assert.match(write.sql, /prep_status='READY'/);
  assert.match(write.sql, /courier_booking_attempt_count=courier_booking_attempt_count\+1/);
  assert.match(write.sql, /courier_booking_attempt_count < 3/);
});

test('a reported preparation delay grants one extension capped at 30 minutes', async () => {
  let write;
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        run: async () => { write = { sql, args }; return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).reportPreparationDelay(
    '+27820000000', 'paid-order-1', 30
  );
  assert.equal(result.updated, true);
  assert.match(write.sql, /prep_deadline_at=\?, prep_revised_deadline_at=\?/);
  assert.match(write.sql, /prep_revised_deadline_at IS NULL/);
  assert.equal(write.args[0], result.revisedEta);
  assert.equal(write.args[1], result.revisedEta);
});

test('preparation delay requests over 30 minutes are rejected without a database write', async () => {
  let writes = 0;
  const db = {
    prepare: () => ({ bind: () => ({ run: async () => { writes++; return { meta: { changes: 1 } }; } }) })
  };
  const result = await new RestaurantMenuService(db).reportPreparationDelay(
    '+27820000000', 'paid-order-1', 31
  );
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'INVALID_DELAY');
  assert.equal(writes, 0);
});

test('only the registered restaurant owner can confirm a verified paid order ready', async () => {
  let writes = [];
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        sql, args,
        run: async () => ({ meta: { changes: 1 } }),
        first: async () => ({ order_id: 'paid-order-1', customer_phone: '+27821111111', restaurant_name: 'Local Grill' })
      })
    }),
    batch: async statements => {
      writes = statements;
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const result = await new RestaurantMenuService(db).confirmOrderReady('+27820000000', 'paid-order-1');
  assert.equal(result.updated, true);
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /status='PAID'/);
  assert.match(writes[0].sql, /payment_status='PAID'/);
  assert.match(writes[0].sql, /payment_split_state='VERIFIED'/);
  assert.ok(writes[0].sql.includes('m.owner_phone=?'));
  assert.match(writes[0].sql, /prep_status='READY'/);
  assert.match(writes[0].sql, /customer_cancel_requested_at IS NULL/);
  assert.ok(writes[0].sql.includes('prep_ready_at=?'));
  assert.ok(writes[1].sql.includes('prep_ready_at=?'));
  assert.match(writes[1].sql, /payment_status='PAID'/);
  assert.ok(writes[1].args.includes('paid-order-1:FOOD_READY'));
  assert.equal(writes[1].args.at(-1), writes[0].args[0]);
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

test('courier booking persistence refuses a booking ID already assigned to another order', async () => {
  let captured = null;
  const db = { prepare(sql) { return { bind(...args) { captured = { sql, args }; return { run: async () => ({ meta: { changes: 0 } }) }; } }; } };
  const result = await new RestaurantMenuService(db).recordCourierBooking({ orderId: 'order-new', bookingId: 'picup-booking-shared', trackingUrl: null, etaMinutes: 25 });
  assert.equal(result.updated, false);
  assert.ok(captured.sql.includes("prep_status='READY'"));
  assert.ok(captured.sql.includes('NOT EXISTS (SELECT 1 FROM restaurant_orders other'));
  assert.deepEqual(captured.args.slice(-2), ['picup-booking-shared', 'order-new']);
});

test('a courier booking ID shared by multiple orders is rejected without changing either order', async () => {
  let batchCalls = 0;
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        sql, args,
        first: async () => ({
          order_id: 'order-ambiguous', customer_phone: '+27820000000',
          delivery_status: 'PICKED_UP', booking_count: 2
        })
      })
    }),
    batch: async () => { batchCalls++; throw new Error('ambiguous booking must never write'); }
  };
  const result = await new RestaurantMenuService(db).updateCourierStatus({
    bookingId: 'shared-picup-booking', status: 'DELIVERED'
  });
  assert.deepEqual(result, { updated: false, reason: 'BOOKING_ID_NOT_UNIQUE' });
  assert.equal(batchCalls, 0);
});

test('does not reapply duplicate courier status webhooks', async () => {
  const writes = [];
  const db = {
    prepare: (sql) => ({
      bind: (...args) => ({
        first: async () => ({ order_id: 'order-1', customer_phone: '+27820000000', delivery_status: 'PICKED_UP', booking_count: 1 }),
        sql, args
      })
    }),
    batch: async statements => { writes.push(...statements); return statements.map(() => ({ meta: { changes: 1 } })); }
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
        first: async () => ({ order_id: 'order-1', customer_phone: '+27820000000', delivery_status: 'PICKED_UP', booking_count: 1 }),
        sql, args
      })
    }),
    batch: async statements => { writes.push(...statements); return statements.map(() => ({ meta: { changes: 1 } })); }
  };
  const result = await new RestaurantMenuService(db).updateCourierStatus({
    bookingId: 'booking-1', status: 'IN_TRANSIT'
  });
  assert.equal(result.updated, true);
  assert.equal(result.notificationQueued, true);
  assert.equal(writes.length, 2);
});


test('concurrent menu price edit cannot bypass the central approval gate', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const result = await new RestaurantMenuService(db).updateItemPrice('owner', 'Chicken burger', 7500);
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'CENTRAL_ACTION_APPROVAL_REQUIRED');
  assert.equal(writes, 0);
});

test('menu availability mutation cannot write without central approval', async () => {
  let writes = 0;
  const db = { prepare: () => { writes++; throw new Error('must not write'); } };
  const result = await new RestaurantMenuService(db).updateItemAvailability('owner', 'Chicken burger', false);
  assert.equal(result.updated, false);
  assert.equal(result.reason, 'CENTRAL_ACTION_APPROVAL_REQUIRED');
  assert.equal(writes, 0);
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


test('publishes a restaurant menu and consumes its exact approval in one atomic D1 batch', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind: (...args) => {
        const statement = { sql, args };
        statements.push(statement);
        return statement;
      }};
    },
    async batch(batchStatements) {
      assert.equal(batchStatements.length, 3);
      assert.match(batchStatements[1].sql, /INSERT INTO mrai_action_approval_tombstones/);
      assert.match(batchStatements[1].sql, /'CONSUMED'/);
      assert.match(batchStatements[2].sql, /mrai_action_approval_tombstones/);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const service = new RestaurantMenuService(db);
  const result = await service.saveConfirmedMenuWithApproval({
    ownerPhone: '27820000000@s.whatsapp.net',
    restaurantName: 'Local Grill',
    items: [{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }],
    approvalId: 'menu-approval-1',
    payloadHash: 'a'.repeat(64),
    expiresAt: Date.now() + 60000
  });
  assert.equal(result.restaurantId, 'rest_27820000000');
  assert.ok(statements[0].sql.includes('INSERT INTO restaurant_menus'));
  assert.ok(statements[0].sql.includes('WHERE EXISTS'));
  assert.ok(statements[0].sql.includes('mrai_action_approval_locks'));
  assert.match(statements[0].sql, /action = 'PUBLISH_RESTAURANT_MENU'/);
  assert.match(statements[1].sql, /INSERT INTO mrai_action_approval_tombstones/);
  assert.match(statements[1].sql, /'CONSUMED'/);
  assert.match(statements[2].sql, /DELETE FROM mrai_action_approval_locks/);
  assert.ok(statements[2].sql.includes('mrai_action_approval_tombstones'));
  assert.equal(statements[0].args[7], '27820000000');
  assert.equal(statements[0].args[8], 'menu-approval-1');
});

test('does not report restaurant menu publication when the exact approval is absent', async () => {
  let batches = 0;
  const db = {
    prepare: () => ({ bind: (...args) => ({ sql: 'prepared', args }) }),
    async batch() {
      batches += 1;
      return [{ meta: { changes: 0 } }, { meta: { changes: 0 } }, { meta: { changes: 0 } }];
    }
  };
  const service = new RestaurantMenuService(db);
  await assert.rejects(() => service.saveConfirmedMenuWithApproval({
    ownerPhone: '27820000000',
    restaurantName: 'Local Grill',
    items: [{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }],
    approvalId: 'wrong-or-expired',
    payloadHash: 'b'.repeat(64),
    expiresAt: Date.now() + 60000
  }), /MENU_APPROVAL_OR_ATOMIC_PUBLICATION_NOT_CONFIRMED/);
  assert.equal(batches, 1);
});

test('refuses malformed restaurant approval actor identifiers', async () => {
  const service = new RestaurantMenuService({
    prepare: () => ({ bind: () => ({}) }),
    batch: async () => { throw new Error('Must not execute'); }
  });
  await assert.rejects(() => service.saveConfirmedMenuWithApproval({
    ownerPhone: 'not-a-phone-27820000000',
    restaurantName: 'Local Grill',
    items: [{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }],
    approvalId: 'menu-approval-1',
    payloadHash: 'c'.repeat(64),
    expiresAt: Date.now() + 60000
  }), /reviewed menu or its approval is invalid/);
});


test('persists exact quantities and multiplies the restaurant subtotal before creating an order', async () => {
  const quoteExpiresAt = Date.now() + 60000;
  const savedItems = JSON.stringify([{ id: 'rest_1_menu_1', name: 'Chicken burger', priceCents: 6500, quantity: 3 }]);
  let insertArgs = null;
  const db = {
    prepare: sql => ({
      bind: (...args) => ({
        first: async () => sql.includes('SELECT owner_phone, restaurant_name')
          ? { owner_phone: '+27820000000', restaurant_name: 'Local Grill', status: 'ACTIVE',
              pickup_address: '12 Main Road, Sandton', confirmed_at: Date.now(),
              items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]) }
          : { order_id: 'food-quantity-1', transaction_id: 'food-quantity-1',
              customer_phone: '+27821111111', restaurant_id: 'rest_1',
              item_price_cents: 19500, items_json: savedItems,
              delivery_address: '10 Main Road, Sandton', pickup_address: '12 Main Road, Sandton',
              courier_provider: 'picup', courier_quote_id: 'quote-1',
              courier_amount_cents: 4000, customer_total_cents: 24300,
              quote_expires_at: quoteExpiresAt },
        run: async () => { insertArgs = args; return { meta: { changes: 1 } }; }
      })
    })
  };
  const result = await new RestaurantMenuService(db).createPendingOrder({
    orderId: 'food-quantity-1', transactionId: 'food-quantity-1',
    customerPhone: '+27821111111', restaurantId: 'rest_1',
    itemName: 'Chicken burger', itemPriceCents: 19500,
    items: [{ id: 'rest_1_menu_1', name: 'Chicken burger', priceCents: 6500, quantity: 3 }],
    deliveryAddress: '10 Main Road, Sandton', pickupAddress: '12 Main Road, Sandton',
    courierProvider: 'picup', courierQuoteId: 'quote-1',
    courierAmountCents: 4000, customerTotalCents: 24300, quoteExpiresAt
  });
  assert.equal(result.created, true);
  assert.equal(insertArgs[6], 19500);
  assert.equal(insertArgs[7], savedItems);
});

test('rejects zero, fractional and excessive item quantities', async () => {
  const service = new RestaurantMenuService({ prepare: () => { throw new Error('Must not access database'); } });
  for (const quantity of [0, 1.5, 21, -1]) {
    await assert.rejects(() => service.createPendingOrder({
      orderId: 'food-invalid-quantity', transactionId: 'food-invalid-quantity',
      customerPhone: '+27821111111', restaurantId: 'rest_1',
      itemName: 'Chicken burger', itemPriceCents: 6500,
      items: [{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500, quantity }],
      deliveryAddress: '10 Main Road, Sandton', pickupAddress: '12 Main Road, Sandton',
      courierProvider: 'picup', courierQuoteId: 'quote-1',
      courierAmountCents: 4000, customerTotalCents: 11000,
      quoteExpiresAt: Date.now() + 60000
    }), /complete one-restaurant basket/i);
  }
});


test('replacement courier offer persists only for the exact paid, verified, ready order and reserves exact customer approval', async () => {
  const statements = [];
  const batches = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = { sql, args };
        statements.push(statement);
        statement.run = async () => ({ meta: { changes: 1 } });
        return statement;
      } };
    },
    async batch(items) {
      batches.push(items);
      return items.map((_, index) => ({ meta: { changes: index < 2 ? 0 : 1 } }));
    }
  };
  const service = new RestaurantMenuService(db);
  const offer = {
    approvalId: 'recovery-approval-0001',
    orderId: 'food_order_123',
    customerPhone: '+27820000000',
    providerId: 'picup',
    providerQuoteId: 'picup-quote-456',
    providerName: 'Picup',
    goodsSubtotalCents: 10000,
    courierCostCents: 2000,
    courierMarginCents: 400,
    customerTotalCents: 2400,
    currency: 'ZAR',
    etaMinutes: 35,
    quoteExpiresAt: 500000,
    now: 100000
  };
  offer.payloadHash = await hashApprovalPayload(buildFoodDeliveryRecoveryApprovalPayload(offer));
  const result = await service.createFoodDeliveryRecoveryOffer(offer);
  assert.equal(result.created, true);
  assert.equal(result.approvalExpiresAt, 500000);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 5);
  const insert = statements.find(statement => statement.sql.includes('INSERT INTO restaurant_food_delivery_recovery_quotes'));
  assert.ok(insert);
  assert.match(insert.sql, /status='PAID'/);
  assert.match(insert.sql, /payment_split_state='VERIFIED'/);
  assert.match(insert.sql, /prep_status='READY'/);
  assert.match(insert.sql, /courier_booking_id IS NULL/);
  assert.match(insert.sql, /quote_expires_at<=\?/);
  assert.match(insert.sql, /courier_booking_attempt_count<3/);
  assert.match(insert.sql, /COUNT\(\*\).*< 2/s);
  assert.match(batches[0][3].sql, /INSERT INTO restaurant_food_delivery_recovery_quotes/);
  assert.match(batches[0][4].sql, /SET recovery_quote_state='OFFERED'/);
  assert.doesNotMatch(insert.sql, /UPDATE restaurant_orders|INSERT INTO payment|COURIER_BOOKINGS_URL/);
  assert.deepEqual(await service.createFoodDeliveryRecoveryOffer({
    ...offer, approvalId: 'recovery-approval-0002', customerTotalCents: 2399
  }), { created: false, reason: 'INVALID_RECOVERY_OFFER' });
  assert.equal(batches.length, 1);
});



test('replacement courier quote approval consumes only the exact customer-bound single-use approval', async () => {
  const statements = [];
  const batches = [];
  const offer = {
    approval_id: 'recovery-approval-0001',
    order_id: 'food_order_123',
    customer_phone: '+27820000000',
    provider_id: 'picup',
    provider_quote_id: 'picup-quote-456',
    customer_total_cents: 2400,
    courier_cost_cents: 2000,
    courier_margin_cents: 400,
    currency: 'ZAR',
    quote_expires_at: 500000,
    approval_expires_at: 400000,
    payload_hash: 'a'.repeat(64),
    offer_state: 'PENDING_APPROVAL'
  };
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = { sql, args };
        statements.push(statement);
        statement.first = async () => sql.includes('FROM restaurant_food_delivery_recovery_quotes') ? offer : null;
        statement.run = async () => ({ meta: { changes: 1 } });
        return statement;
      } };
    },
    async batch(items) {
      batches.push(items);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const result = await new RestaurantMenuService(db).approveFoodDeliveryRecoveryOffer({
    approvalId: offer.approval_id, customerPhone: offer.customer_phone, now: 200000
  });
  assert.equal(result.approved, true);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3);
  assert.ok(batches[0][0].args.includes('FOOD_DELIVERY_RECOVERY'));
  assert.ok(batches[0][0].args.includes('APPROVE_REPLACEMENT_COURIER_QUOTE'));
  assert.match(batches[0][0].sql, /payload_hash/);
  const update = statements.find(statement => statement.sql.includes("SET offer_state='APPROVED'"));
  assert.ok(update);
  assert.match(update.sql, /customer_phone=\?/);
  assert.match(batches[0][0].sql, /prep_status='READY'/);
  assert.match(batches[0][0].sql, /courier_booking_id IS NULL/);
  assert.match(update.sql, /mrai_action_approval_tombstones/);
});


test('replacement courier quote decline releases approval and changes offer atomically', async () => {
  const batches = [];
  const statements = [];
  const offer = {
    approval_id: 'recovery-approval-0001', order_id: 'food_order_123',
    customer_phone: '+27820000000', payload_hash: 'a'.repeat(64),
    offer_state: 'PENDING_APPROVAL'
  };
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = { sql, args };
        statements.push(statement);
        statement.first = async () => offer;
        return statement;
      } };
    },
    async batch(items) {
      batches.push(items);
      return items.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const result = await new RestaurantMenuService(db).declineFoodDeliveryRecoveryOffer({
    approvalId: offer.approval_id, customerPhone: offer.customer_phone, now: 200000
  });
  assert.deepEqual(result, { declined: true });
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 3);
  assert.match(batches[0][0].sql, /INSERT INTO mrai_action_approval_tombstones/);
  assert.match(batches[0][2].sql, /SET offer_state='DECLINED'/);
  assert.match(batches[0][2].sql, /terminal_state='RELEASED'/);
});

test('legacy pending recovery offers are reconciled from exact consumed or released approval tombstones', async () => {
  const batches = [];
  const db = {
    prepare(sql) { return { sql, bind(...args) { return { sql, args }; } }; },
    async batch(items) {
      batches.push(items);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const changed = await new RestaurantMenuService(db).reconcileFoodDeliveryRecoveryApprovalTombstones(200000);
  assert.equal(changed, 2);
  assert.equal(batches.length, 1);
  assert.equal(batches[0].length, 2);
  assert.match(batches[0][0].sql, /mrai_action_approval_tombstones/);
  assert.match(batches[0][0].sql, /terminal_state IN \('CONSUMED','RELEASED'\)/);
  assert.match(batches[0][0].sql, /REPLACE\(restaurant_food_delivery_recovery_quotes\.customer_phone/);
  assert.match(batches[0][1].sql, /SET recovery_quote_state='OFFERED'/);
});

test('concurrent approve and decline cannot both terminalize the same recovery offer', async () => {
  let terminalized = false;
  const offer = {
    approval_id: 'recovery-approval-0001', order_id: 'food_order_123',
    customer_phone: '+27820000000', payload_hash: 'a'.repeat(64),
    offer_state: 'PENDING_APPROVAL', approval_expires_at: 400000,
    quote_expires_at: 500000
  };
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = { sql, args };
        statement.first = async () => offer;
        return statement;
      } };
    },
    async batch(items) {
      if (terminalized) return items.map(() => ({ meta: { changes: 0 } }));
      terminalized = true;
      return items.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const service = new RestaurantMenuService(db);
  const [approved, declined] = await Promise.all([
    service.approveFoodDeliveryRecoveryOffer({ approvalId: offer.approval_id, customerPhone: offer.customer_phone, now: 200000 }),
    service.declineFoodDeliveryRecoveryOffer({ approvalId: offer.approval_id, customerPhone: offer.customer_phone, now: 200000 })
  ]);
  assert.equal(Number(approved.approved) + Number(declined.declined), 1);
  assert.equal(approved.approved || declined.declined, true);
});

test('approved recovery payment can be claimed once only for the exact unbooked paid order', async () => {
  const statements = [];
  const payment = {
    approval_id: 'recovery-approval-0001',
    order_id: 'food_order_123',
    payment_reference: 'mrai-food-recovery-00000001',
    customer_email: 'customer@example.com',
    paystack_courier_subaccount_code: 'ACCT_COURIER123',
    courier_cost_cents: 2000,
    courier_margin_cents: 400
  };
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = { sql, args };
        statements.push(statement);
        statement.run = async () => ({ meta: { changes: 1 } });
        statement.first = async () => payment;
        return statement;
      } };
    }
  };
  const service = new RestaurantMenuService(db);
  const result = await service.claimFoodDeliveryRecoveryPaymentInitialization({
    approvalId: payment.approval_id,
    customerPhone: '+27820000000',
    paymentReference: payment.payment_reference,
    now: 200000
  });
  assert.equal(result.claimed, true);
  assert.equal(result.payment.customer_email, 'customer@example.com');
  assert.equal(result.payment.paystack_courier_subaccount_code, 'ACCT_COURIER123');
  assert.equal(statements.length, 2);
  assert.match(statements[0].sql, /offer_state='APPROVED'/);
  assert.match(statements[0].sql, /payment_initialization_state='NOT_STARTED'/);
  assert.match(statements[0].sql, /payment_state='NOT_STARTED'/);
  assert.match(statements[0].sql, /o\.payment_split_state='VERIFIED'/);
  assert.match(statements[0].sql, /o\.prep_status='READY'/);
  assert.match(statements[0].sql, /o\.courier_booking_id IS NULL/);
  assert.match(statements[0].sql, /o\.courier_booking_attempt_count<3/);
  assert.match(statements[0].sql, /o\.quote_expires_at<=\?/);
  assert.equal(await service.claimFoodDeliveryRecoveryPaymentInitialization({
    approvalId: payment.approval_id, customerPhone: '+27820000000',
    paymentReference: 'not-a-recovery-reference', now: 200000
  }).then(x => x.claimed), false);
  assert.equal(statements.length, 2);
});

test('recovery payment link is persisted only against its claimed unexpired payment reference', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      return { bind(...args) {
        const statement = { sql, args };
        statements.push(statement);
        statement.run = async () => ({ meta: { changes: 1 } });
        return statement;
      } };
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.saveFoodDeliveryRecoveryPaymentInitialization({
    approvalId: 'recovery-approval-0001',
    customerPhone: '+27820000000',
    paymentReference: 'mrai-food-recovery-00000001',
    authorizationUrl: 'https://checkout.paystack.com/recovery-link',
    now: 200000
  }), true);
  assert.match(statements[0].sql, /payment_initialization_state='PROCESSING'/);
  assert.match(statements[0].sql, /payment_state='PENDING'/);
  assert.match(statements[0].sql, /offer_state='PAYMENT_PENDING'/);
  assert.equal(await service.saveFoodDeliveryRecoveryPaymentInitialization({
    approvalId: 'recovery-approval-0001',
    customerPhone: '+27820000000',
    paymentReference: 'mrai-food-recovery-00000001',
    authorizationUrl: 'http://checkout.paystack.com/insecure',
    now: 200000
  }), false);
  assert.equal(statements.length, 1);
});


test('recovery payment evidence is recorded only against the exact pending delivery payment', async () => {
  const statements = [];
  const offer = {
    approval_id: 'recovery-approval-0001',
    order_id: 'food_order_123',
    payment_reference: 'mrai-food-recovery-00000001',
    payment_initialization_state: 'READY',
    payment_state: 'PENDING',
    offer_state: 'PAYMENT_PENDING',
    expected_courier_share_cents: 5000,
    expected_platform_share_cents: 1000,
    quote_expires_at: 500000
  };
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; statements.push(statement); return statement; };
      statement.first = async () => offer;
      return statement;
    },
    async batch(items) { return items.map(() => ({ meta: { changes: 1 } })); }
  };
  const result = await new RestaurantMenuService(db).markFoodDeliveryRecoveryPaymentVerified({
    paymentReference: offer.payment_reference,
    transactionId: '987654321',
    eventId: 'CHARGE_987654321',
    amountCents: 6000,
    paidAt: 200000,
    actualCourierShareCents: 5000,
    actualIntegrationShareCents: 700,
    actualPaystackShareCents: 300,
    paystackFeeCents: 120,
    now: 210000
  });
  assert.deepEqual(result, { updated: true, quoteStillValid: true });
  const update = statements.find(x => x.sql.includes("payment_state='VERIFIED'"));
  assert.ok(update);
  assert.match(update.sql, /payment_initialization_state IN/);
  assert.match(update.sql, /payment_state='PENDING'/);
  assert.match(update.sql, /offer_state='PAYMENT_PENDING'/);
  assert.match(update.sql, /expected_courier_share_cents/);
  assert.match(update.sql, /expected_platform_share_cents/);
});

test('valid Paystack charge evidence recovers an uncertain replacement checkout initialization', async () => {
  const statements = [];
  const offer = {
    approval_id: 'recovery-approval-0001', order_id: 'food_order_123',
    payment_reference: 'mrai-food-recovery-00000001',
    payment_initialization_state: 'UNCERTAIN', payment_state: 'PENDING',
    offer_state: 'PAYMENT_PENDING', expected_courier_share_cents: 5000,
    expected_platform_share_cents: 1000, quote_expires_at: 500000
  };
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; statements.push(statement); return statement; };
      statement.first = async () => offer;
      return statement;
    },
    async batch(items) { return items.map(() => ({ meta: { changes: 1 } })); }
  };
  const result = await new RestaurantMenuService(db).markFoodDeliveryRecoveryPaymentVerified({
    paymentReference: offer.payment_reference, transactionId: '987654324',
    eventId: 'CHARGE_987654324', amountCents: 6000, paidAt: 200000,
    currency: 'ZAR', splitVerified: true, actualCourierShareCents: 5000,
    actualIntegrationShareCents: 700, actualPaystackShareCents: 300, now: 210000
  });
  assert.deepEqual(result, { updated: true, quoteStillValid: true });
  const update = statements.find(statement => statement.sql.includes("payment_state='VERIFIED'"));
  assert.ok(update);
  assert.match(update.sql, /payment_initialization_state IN/);
});

test('recovery payment evidence rejects a future provider paid-at timestamp', async () => {
  const offer = {
    approval_id: 'recovery-approval-0001',
    order_id: 'food_order_123',
    payment_reference: 'mrai-food-recovery-00000001',
    payment_initialization_state: 'READY',
    payment_state: 'PENDING',
    offer_state: 'PAYMENT_PENDING',
    expected_courier_share_cents: 5000,
    expected_platform_share_cents: 1000,
    quote_expires_at: 500000
  };
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.first = async () => offer;
      return statement;
    },
    async batch(items) { return items.map(() => ({ meta: { changes: 1 } })); }
  };
  const result = await new RestaurantMenuService(db).markFoodDeliveryRecoveryPaymentVerified({
    paymentReference: offer.payment_reference,
    transactionId: '987654323',
    eventId: 'CHARGE_987654323',
    amountCents: 6000,
    paidAt: 220000,
    actualCourierShareCents: 5000,
    actualIntegrationShareCents: 700,
    actualPaystackShareCents: 300,
    now: 210000
  });
  assert.equal(result.updated, false);
  assert.equal(result.quarantined, true);
  assert.equal(result.reason, 'RECOVERY_PAYMENT_REFERENCE_AMOUNT_OR_STATE_MISMATCH');
});

test('recovery payment received after quote expiry is recorded but quarantined', async () => {
  const statements = [];
  const offer = {
    approval_id: 'recovery-approval-0001',
    order_id: 'food_order_123',
    payment_reference: 'mrai-food-recovery-00000001',
    payment_initialization_state: 'READY',
    payment_state: 'PENDING',
    offer_state: 'PAYMENT_PENDING',
    expected_courier_share_cents: 5000,
    expected_platform_share_cents: 1000,
    quote_expires_at: 150000
  };
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; statements.push(statement); return statement; };
      statement.first = async () => offer;
      return statement;
    },
    async batch(items) { return items.map(() => ({ meta: { changes: 1 } })); }
  };
  const result = await new RestaurantMenuService(db).markFoodDeliveryRecoveryPaymentVerified({
    paymentReference: offer.payment_reference,
    transactionId: '987654322',
    eventId: 'CHARGE_987654322',
    amountCents: 6000,
    paidAt: 140000,
    actualCourierShareCents: 5000,
    actualIntegrationShareCents: 700,
    actualPaystackShareCents: 300,
    now: 160000
  });
  assert.deepEqual(result, { updated: true, quoteStillValid: false });
  assert.ok(statements.some(x => x.sql.includes("payment_state='VERIFIED'") && x.sql.includes("offer_state=?")));
});


test('stale read-only replacement quote claims are safely reclaimed after the lease', async () => {
  let statement;
  const db = {
    prepare(sql) {
      statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.run = async () => ({ meta: { changes: 2 } });
      return statement;
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.recoverStaleFoodDeliveryRecoveryQuoteClaims(600000), 2);
  assert.match(statement.sql, /recovery_quote_state='PROCESSING'/);
  assert.match(statement.sql, /recovery_quote_state='NOT_STARTED'/);
  assert.match(statement.sql, /courier_booking_attempt_count<3/);
  assert.match(statement.sql, /COUNT\(\*\).*< 2/s);
  assert.match(statement.sql, /recovery_quote_attempted_at<=\?/);
  assert.match(statement.sql, /payment_split_state='VERIFIED'/);
  assert.match(statement.sql, /prep_status='READY'/);
  assert.match(statement.sql, /NOT EXISTS/);
  assert.equal(statement.args[0], 600000);
  assert.equal(statement.args[1], 300000);
  assert.equal(statement.args[2], 600000);
  assert.equal(await service.recoverStaleFoodDeliveryRecoveryQuoteClaims(600000, 1000), 0);
});

test('replacement courier quote claim is one-shot and restricted to paid READY rejected orders', async () => {
  let statement;
  const db = {
    prepare(sql) {
      statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.run = async () => ({ meta: { changes: 1 } });
      return statement;
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimFoodDeliveryRecoveryQuote('food_order_123', 200000), true);
  assert.match(statement.sql, /status='PAID'/);
  assert.match(statement.sql, /payment_split_state='VERIFIED'/);
  assert.match(statement.sql, /prep_status='READY'/);
  assert.match(statement.sql, /courier_booking_state='REJECTED'/);
  assert.match(statement.sql, /recovery_quote_state IN \('NOT_STARTED','OFFERED'\)/);
  assert.match(statement.sql, /courier_booking_attempt_count<3/);
  assert.match(statement.sql, /COUNT\(\*\).*< 2/s);
  assert.match(statement.sql, /NOT EXISTS/);
  assert.equal(await service.finishFoodDeliveryRecoveryQuote('food_order_123', 'OFFERED'), true);
  assert.match(statement.sql, /recovery_quote_state='PROCESSING'/);
});

test('replacement quote WhatsApp notices use durable one-attempt recipient claims', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; statements.push(statement); return statement; };
      statement.run = async () => ({ meta: { changes: 1 } });
      statement.all = async () => ({ results: [] });
      return statement;
    }
  };
  const service = new RestaurantMenuService(db);
  assert.deepEqual(await service.listPendingFoodDeliveryRecoveryNotices(10), []);
  assert.equal(await service.claimFoodDeliveryRecoveryNotice('recovery-approval-0001', 'customer'), true);
  assert.match(statements[1].sql, /customer_notice_state='PENDING'/);
  assert.equal(await service.claimFoodDeliveryRecoveryNotice('recovery-approval-0001', 'owner'), true);
  assert.match(statements[2].sql, /owner_notice_state='PENDING'/);
  assert.equal(await service.finishFoodDeliveryRecoveryNotice('recovery-approval-0001', 'customer', 'SENT'), true);
  assert.match(statements[3].sql, /customer_notice_state='PROCESSING'/);
});


test('stale replacement booking claims are quarantined, never reclaimed for a duplicate courier request', async () => {
  const batchItems = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      return statement;
    },
    batch: async (items) => {
      batchItems.push(...items);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.quarantineStaleFoodDeliveryRecoveryBookingClaims(600000), 1);
  assert.equal(batchItems.length, 2);
  assert.match(batchItems[0].sql, /offer_state='BOOKING_PROCESSING'/);
  assert.match(batchItems[0].sql, /offer_state='UNCERTAIN'/);
  assert.match(batchItems[0].sql, /payment_state='VERIFIED'/);
  assert.match(batchItems[0].sql, /updated_at<=\?/);
  assert.match(batchItems[1].sql, /courier_booking_state='UNCERTAIN'/);
  assert.match(batchItems[1].sql, /RECOVERY_BOOKING_STALE_PROCESSING/);
  assert.match(batchItems[1].sql, /courier_failure_customer_notice_state='PENDING'/);
  assert.equal(batchItems[0].args[0], 600000);
  assert.equal(batchItems[0].args[1], 300000);
  assert.equal(await service.quarantineStaleFoodDeliveryRecoveryBookingClaims(600000, 1000), 0);
});

test('replacement courier booking claim atomically claims the verified offer and READY paid order', async () => {
  const batchItems = [];
  const offer = {
    approval_id: 'food_recovery_0123456789abcdef0123456789abcdef',
    order_id: 'food_order_123', provider_id: 'picup', provider_quote_id: 'quote-123',
    quote_expires_at: 500000, payment_state: 'VERIFIED', offer_state: 'BOOKING_PROCESSING',
    item_name: 'Meal', items_json: null, pickup_address: 'Restaurant address',
    delivery_address: 'Customer address'
  };
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.first = async () => offer;
      return statement;
    },
    batch: async (items) => {
      batchItems.push(...items);
      return items.map(() => ({ meta: { changes: 1 } }));
    }
  };
  const result = await new RestaurantMenuService(db).claimFoodDeliveryRecoveryBooking(
    offer.approval_id, 200000
  );
  assert.equal(result.claimed, true);
  assert.equal(batchItems.length, 2); // both claims execute in one D1 transaction
  assert.match(batchItems[0].sql, /courier_booking_state='REJECTED'/);
  assert.match(batchItems[0].sql, /courier_booking_attempt_count<3/);
  assert.match(batchItems[0].sql, /payment_state='VERIFIED'/);
  assert.match(batchItems[0].sql, /prep_status='READY'/);
  assert.match(batchItems[1].sql, /offer_state='PAYMENT_VERIFIED'/);
  assert.match(batchItems[1].sql, /courier_booking_state='PROCESSING'/);
  assert.equal(result.offer.approval_id, offer.approval_id);
});

test('replacement courier booking persistence writes exact provider booking to order and offer', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; statements.push(statement); return statement; };
      statement.first = async () => ({ order_id: 'food_order_123' });
      return statement;
    },
    batch: async (items) => items.map((statement) => {
      statements.push(statement);
      return { meta: { changes: 1 } };
    })
  };
  const result = await new RestaurantMenuService(db).recordFoodDeliveryRecoveryBooking({
    approvalId: 'food_recovery_0123456789abcdef0123456789abcdef',
    bookingId: 'picup-booking-123', trackingUrl: 'https://track.picup.co.za/123',
    etaMinutes: 35, bookedAt: 200000
  });
  assert.equal(result.updated, true);
  const orderUpdate = statements.find(x => x.sql.includes("status='COURIER_BOOKED'"));
  const offerUpdate = statements.find(x => x.sql.includes("offer_state='BOOKED'"));
  assert.ok(orderUpdate);
  assert.ok(offerUpdate);
  assert.match(orderUpdate.sql, /courier_booking_id=\\?/);
  assert.match(offerUpdate.sql, /courier_booking_id=\?/);
  assert.match(offerUpdate.sql, /courier_booking_state='BOOKED'/);
});


test('expired replacement quotes expire while paid verified expired payments are quarantined for review', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; statements.push(statement); return statement; };
      statement.all = async () => ({ results: [] });
      return statement;
    },
    async batch(items) {
      return [{ meta: { changes: 2 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.expireFoodDeliveryRecoveryOffers(200000), 4);
  assert.match(statements[0].sql, /offer_state='EXPIRED'/);
  assert.match(statements[0].sql, /approval_expires_at<=\?/);
  assert.match(statements[1].sql, /offer_state='PAYMENT_VERIFIED'/);
  assert.match(statements[1].sql, /RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED/);
  assert.match(statements[2].sql, /courier_booking_error='RECOVERY_PAYMENT_VERIFIED_QUOTE_EXPIRED'/);
  assert.deepEqual(await service.listPendingFoodDeliveryRecoveryNotices(10), []);
  assert.match(statements[3].sql, /PENDING_APPROVAL','EXPIRED/);
});


test('customer recovery status lookup is bound to both exact order and WhatsApp identity', async () => {
  let statement;
  const expected = { order_id: 'food_order_123', customer_phone: '27820000000', offer_state: 'PAYMENT_PENDING' };
  const db = {
    prepare(sql) {
      statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.first = async () => expected;
      return statement;
    }
  };
  const result = await new RestaurantMenuService(db).getLatestFoodDeliveryRecoveryForOrder(
    'food_order_123', '27820000000'
  );
  assert.equal(result, expected);
  assert.match(statement.sql, /WHERE order_id=\? AND customer_phone=\?/);
  assert.match(statement.sql, /ORDER BY created_at DESC LIMIT 1/);
  assert.deepEqual(statement.args, ['food_order_123', '27820000000']);
});


test('replacement courier booking claim fails closed when either atomic claim changes no row', async () => {
  const batchItems = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      return statement;
    },
    batch: async (items) => {
      batchItems.push(...items);
      return [{ meta: { changes: 1 } }, { meta: { changes: 0 } }];
    }
  };
  const result = await new RestaurantMenuService(db).claimFoodDeliveryRecoveryBooking(
    'food_recovery_0123456789abcdef0123456789abcdef', 200000
  );
  assert.deepEqual(result, { claimed: false, reason: 'RECOVERY_BOOKING_CLAIM_NOT_ATOMIC' });
  assert.equal(batchItems.length, 2);
});

test('courier booking is not collection: only a provider PICKED_UP event advances delivery from BOOKED', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        bind(...args) {
          const statement = { sql, args };
          statement.first = async () => ({
            order_id: 'paid-order-1', customer_phone: '+27820000000',
            delivery_status: 'BOOKED', booking_count: 1
          });
          statement.run = async () => ({ meta: { changes: 1 } });
          writes.push(statement);
          return statement;
        }
      };
    },
    batch: async statements => statements.map(() => ({ meta: { changes: 1 } }))
  };
  const service = new RestaurantMenuService(db);
  const bookingLabel = await service.updateCourierStatus({
    bookingId: 'picup-booking-123', status: 'BOOKED'
  });
  assert.equal(bookingLabel.updated, false);
  assert.equal(bookingLabel.reason, 'INVALID_STATUS');
  assert.equal(writes.length, 0);

  const pickup = await service.updateCourierStatus({
    bookingId: 'picup-booking-123', status: 'PICKED_UP'
  });
  assert.equal(pickup.updated, true);
  const update = writes.find(statement => statement.sql.includes('UPDATE restaurant_orders'));
  assert.ok(update);
  assert.equal(update.args[0], 'PICKED_UP');
  assert.equal(update.args[1], 'PICKED_UP');
  assert.ok(update.sql.includes("WHERE courier_booking_id=? AND courier_booking_state='BOOKED' AND delivery_status=?"));
});

test('a terminal courier delivery failure cannot later be changed to delivered', async () => {
  const state = { delivery_status: 'BOOKED' };
  const writes = [];
  const db = {
    prepare(sql) {
      return {
        sql,
        args: [],
        bind(...args) { this.args = args; return this; },
        first: async () => ({
          order_id: 'paid-order-2', customer_phone: '+27820000000',
          delivery_status: state.delivery_status, booking_count: 1
        })
      };
    },
    async batch(statements) {
      writes.push(...statements);
      const update = statements[0];
      state.delivery_status = update.args[0];
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const service = new RestaurantMenuService(db);
  const failed = await service.updateCourierStatus({
    bookingId: 'picup-booking-456', status: 'FAILED'
  });
  assert.equal(failed.updated, true);
  assert.equal(failed.notificationQueued, true);
  assert.equal(failed.eventId, 'picup-booking-456:FAILED');
  assert.equal(state.delivery_status, 'FAILED');

  const orderUpdate = writes.find(statement => statement.sql.includes('UPDATE restaurant_orders'));
  const durableNotice = writes.find(statement => statement.sql.includes('INSERT OR IGNORE INTO restaurant_delivery_status_notifications'));
  assert.ok(orderUpdate);
  assert.equal(orderUpdate.args[0], 'FAILED');
  assert.equal(orderUpdate.args[1], 'DELIVERY_FAILED');
  assert.ok(orderUpdate.sql.includes("WHERE courier_booking_id=? AND courier_booking_state='BOOKED' AND delivery_status=?"));
  assert.ok(durableNotice);
  assert.deepEqual(durableNotice.args.slice(0, 2), ['picup-booking-456:FAILED', 'FAILED']);
  assert.ok(durableNotice.sql.includes("WHERE o.courier_booking_id=? AND o.courier_booking_state='BOOKED' AND o.delivery_status=?"));

  const lateDelivered = await service.updateCourierStatus({
    bookingId: 'picup-booking-456', status: 'DELIVERED'
  });
  assert.equal(lateDelivered.updated, false);
  assert.equal(lateDelivered.reason, 'STATUS_REGRESSION');
  assert.equal(state.delivery_status, 'FAILED');
});


test('stale replacement-delivery customer and owner notices are quarantined for operations review, never resent', async () => {
  const statements = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; statements.push(statement); return statement; };
      return statement;
    },
    batch: async items => items.map((statement, index) => ({
      meta: { changes: index === 0 ? 1 : 2 }
    }))
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.quarantineStaleFoodDeliveryRecoveryNotices(600000), 3);
  assert.equal(statements.length, 2);
  assert.match(statements[0].sql, /customer_notice_state='PROCESSING'/);
  assert.match(statements[0].sql, /customer_notice_state='UNCERTAIN'/);
  assert.match(statements[1].sql, /owner_notice_state='PROCESSING'/);
  assert.match(statements[1].sql, /owner_notice_state='UNCERTAIN'/);
  for (const statement of statements) {
    assert.match(statement.sql, /offer_state IN \('PENDING_APPROVAL','EXPIRED'\)/);
    assert.match(statement.sql, /updated_at<=\?/);
    assert.deepEqual(statement.args, [600000, 300000]);
  }
  assert.equal(await service.quarantineStaleFoodDeliveryRecoveryNotices(600000, 1000), 0);
});


test('paid UNRESOLVED food cancellation is customer-owned, one-shot and does not auto-refund', async () => {
  const writes = [];
  const db = {
    prepare(sql) {
      const statement = { sql, args: [] };
      statement.bind = (...args) => { statement.args = args; return statement; };
      statement.first = async () => null;
      return statement;
    },
    batch: async statements => {
      writes.push(...statements);
      return [{ meta: { changes: 1 } }, { meta: { changes: 1 } }];
    }
  };
  const result = await new RestaurantMenuService(db)
    .requestUnresolvedPaidOrderCancellation('+27821111111', 'food-unresolved-1');
  assert.equal(result.updated, true);
  assert.equal(result.notificationQueued, true);
  assert.equal(writes.length, 2);
  assert.match(writes[0].sql, /customer_cancel_requested_at=\?/);
  assert.match(writes[0].sql, /customer_phone=\?/);
  assert.match(writes[0].sql, /prep_status='UNRESOLVED'/);
  assert.match(writes[0].sql, /courier_booking_state='NOT_STARTED'/);
  assert.match(writes[0].sql, /courier_booking_id IS NULL/);
  assert.match(writes[0].sql, /NOT EXISTS[\s\S]*restaurant_food_delivery_recovery_quotes/);
  assert.match(writes[1].sql, /restaurant_order_cancellation_notifications/);
  assert.match(writes[1].args[1], /no refund has been submitted yet/i);
  assert.match(writes[1].args[1], /agreed preparation target and escalation window/i);
  assert.doesNotMatch(writes[1].args[1], /45-minute preparation escalation/i);
});

test('courier status callback rejects malformed or oversized booking identifiers before database access', async () => {
  let calls = 0;
  const service = new RestaurantMenuService({
    prepare() { calls++; throw new Error('database must not be queried'); },
    batch() { calls++; throw new Error('database must not be written'); }
  });
  for (const bookingId of ['bad/id', 'contains spaces', 'x'.repeat(161), '']) {
    const result = await service.updateCourierStatus({ bookingId, status: 'IN_TRANSIT' });
    assert.deepEqual(result, { updated: false, reason: 'INVALID_STATUS' });
  }
  assert.equal(calls, 0);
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
  assert.match(writes[0].sql, /r\.payment_state IN \('PENDING','VERIFIED','UNCERTAIN'\)/);
  assert.match(writes[0].sql, /r\.offer_state IN \('APPROVED','PAYMENT_PENDING','PAYMENT_VERIFIED',\s*'BOOKING_PROCESSING','BOOKED','UNCERTAIN'\)/);
  assert.doesNotMatch(writes[0].sql, /r\.offer_state[^)]*'REJECTED'/);
  assert.match(writes[1].sql, /m\.owner_phone IS NOT NULL/);
  assert.match(writes[1].sql, /TRIM\(m\.owner_phone\)<>''/);
});

test('restaurant cancellation notification is a one-attempt outbox with terminal uncertain state', async () => {
  const statements = [];
  let writeCount = 0;
  const db = {
    prepare(sql) {
      return {
        sql,
        bind(...args) {
          const statement = { sql, args, run: async () => ({ meta: { changes: ++writeCount < 3 ? 1 : 0 } }) };
          statements.push(statement);
          return statement;
        }
      };
    }
  };
  const service = new RestaurantMenuService(db);
  assert.equal(await service.claimRestaurantOrderCancellationNotification('food-1:CUSTOMER_CANCELLED'), true);
  assert.match(statements[0].sql, /notification_state='PENDING'/);
  assert.match(statements[0].sql, /SET notification_state='PROCESSING'/);
  assert.equal(await service.finishRestaurantOrderCancellationNotification(
    'food-1:CUSTOMER_CANCELLED', 'UNCERTAIN', 'WHATSAPP_SEND_OUTCOME_UNKNOWN'
  ), true);
  assert.match(statements[1].sql, /WHERE event_id=\? AND notification_state='PROCESSING'/);
  assert.equal(await service.finishRestaurantOrderCancellationNotification(
    'food-1:CUSTOMER_CANCELLED', 'SENT'
  ), false);
  assert.match(statements[2].sql, /WHERE event_id=\? AND notification_state='PROCESSING'/);
});
