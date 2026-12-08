import test from 'node:test';
import assert from 'node:assert/strict';
import { composeReply } from '../src/whatsapp/aiReply.js';

test('restaurant discovery is not mistaken for a product named restaurant', async () => {
  let catalogCalls = 0;
  const result = await composeReply({
    name: 'Busani',
    interpretation: {
      tasks: [{
        intent: 'FOOD_GROCERY_ORDER',
        confidence: 0.92,
        summary: 'finding a restaurant nearby',
        entities: { store: 'restaurant', item: '' },
        missing: []
      }]
    },
    searchCatalog: async () => { catalogCalls += 1; return []; }
  });

  assert.equal(result.kind, 'TEXT');
  assert.match(result.text, /somewhere to eat/i);
  assert.match(result.text, /location pin/i);
  assert.doesNotMatch(result.text, /I don't have "restaurant"/i);
  assert.equal(catalogCalls, 0);
});

test('specific food/store requests still use the real catalogue lookup', async () => {
  let searched;
  const result = await composeReply({
    interpretation: {
      tasks: [{
        intent: 'FOOD_GROCERY_ORDER',
        confidence: 0.95,
        summary: 'ordering from KFC',
        entities: { store: 'KFC', item: '' },
        missing: []
      }]
    },
    searchCatalog: async (query) => { searched = query; return []; }
  });

  assert.equal(searched, 'KFC');
  assert.match(result.text, /KFC/);
});
