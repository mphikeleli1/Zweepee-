import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePublicRestaurantRequest } from '../src/commerce/publicRestaurantIntent.js';

test('raw restaurant wording cannot select a brand or invent a delivery area', () => {
  for (const text of ['Get me KFC', 'KFC', 'KFC please', "Can I get McDonald's near Sandton?", 'order from Steers in Rosebank']) {
    assert.equal(parsePublicRestaurantRequest(text), null, text);
  }
});

test('raw restaurant wording cannot consume a saved or pending area outside AI routing', () => {
  assert.equal(parsePublicRestaurantRequest('get me KFC', { savedArea: 'Sandton, Johannesburg' }), null);
  assert.equal(parsePublicRestaurantRequest('Sandton, Johannesburg', { pendingBrandId: 'kfc' }), null);
});

test('unknown brands and unrelated messages remain unclassified', () => {
  assert.equal(parsePublicRestaurantRequest('get me a pizza'), null);
  assert.equal(parsePublicRestaurantRequest('hello'), null);
});
