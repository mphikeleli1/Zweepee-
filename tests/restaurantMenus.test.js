import test from 'node:test';
import assert from 'node:assert/strict';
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
    confirmed_at: 123
  }];
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  const service = new RestaurantMenuService(db);
  const results = await service.search('Burger meal');
  assert.equal(results.length, 1);
  assert.equal(results[0].name, 'Chicken burger');
  assert.equal(results[0].priceCents, 6500);
  assert.equal(results[0].priceStatus, 'OWNER_CONFIRMED');
});

test('does not return unrelated items or any item for an empty query', async () => {
  const rows = [{
    restaurant_name: 'Local Grill',
    items_json: JSON.stringify([{ id: 'menu_1', name: 'Chicken burger', priceCents: 6500 }]),
    confirmed_at: 123
  }];
  const db = { prepare: () => ({ all: async () => ({ results: rows }) }) };
  const service = new RestaurantMenuService(db);
  assert.deepEqual(await service.search('pizza'), []);
  assert.deepEqual(await service.search(''), []);
});
