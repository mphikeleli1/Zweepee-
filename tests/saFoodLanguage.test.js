import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages } from '../src/intentLayer.js';
import { composeReply } from '../src/whatsapp/aiReply.js';
import { CommerceAggregator } from '../src/commerce/aggregator.js';

test('intent prompt teaches South African menu shorthand and slang', () => {
  const system = buildMessages('Streetwise 2')[0].content;
  assert.match(system, /Streetwise 2/);
  assert.match(system, /lekker/);
  assert.match(system, /kota/);
});

test('Streetwise 2 does not return an invented KFC price before a live feed is connected', async () => {
  const catalog = new CommerceAggregator();
  const items = await catalog.searchCatalog('Streetwise 2');
  assert.deepEqual(items, []);
});

test('a vague request for something lekker asks what food and budget instead of searching for lekker', async () => {
  let searched = false;
  const result = await composeReply({
    name: 'B',
    interpretation: { tasks: [{
      intent: 'FOOD_GROCERY_ORDER',
      summary: 'wants a tasty food recommendation',
      evidence: 'something lekker',
      entities: { preference: 'lekker' },
      missing: ['food type', 'budget'],
      confidence: 0.9
    }] },
    searchCatalog: async () => { searched = true; return []; }
  });
  assert.equal(result.kind, 'TEXT');
  assert.match(result.text, /something lekker/i);
  assert.match(result.text, /what kind of food/i);
  assert.match(result.text, /budget/i);
  assert.equal(searched, false);
});

test('a request for somewhere lekker nearby is treated as restaurant discovery', async () => {
  const result = await composeReply({
    interpretation: { tasks: [{
      intent: 'FOOD_GROCERY_ORDER',
      summary: 'find somewhere lekker nearby',
      evidence: 'somewhere lekker nearby',
      entities: { preference: 'lekker' },
      missing: ['location'],
      confidence: 0.9
    }] },
    searchCatalog: async () => []
  });
  assert.match(result.text, /restaurant listings are not connected yet/i);
  assert.match(result.text, /location pin/i);
});


import { extractFoodPreferences } from '../src/commerce/foodPreferences.js';

test('food memory captures a child age and mild preference', () => {
  assert.deepEqual(extractFoodPreferences('My daughter is 8 and does not like spicy food', {}), {
    childAge: 8, childFriendly: true, preference: 'mild'
  });
});

test('food memory captures spicy and quick preferences', () => {
  assert.deepEqual(extractFoodPreferences('I want something spicy and quick', {}), { preference: 'spicy, quick' });
});

test('food memory preserves existing facts when adding a new preference', () => {
  assert.deepEqual(extractFoodPreferences('Something fancy please', { childAge: 8, childFriendly: true, preference: 'mild' }), {
    childAge: 8, childFriendly: true, preference: 'mild, fancy'
  });
});

test('recommendation reply uses saved family context without inventing menu options', async () => {
  const result = await composeReply({
    profile: { foodPreferences: { childAge: 8, childFriendly: true, preference: 'mild' } },
    interpretation: { tasks: [{ intent: 'FOOD_GROCERY_ORDER', summary: 'wants food', evidence: 'something to eat', entities: {}, missing: ['food type'], confidence: 0.9 }] },
    searchCatalog: async () => []
  });
  assert.match(result.text, /8-year-old/i);
  assert.match(result.text, /usual preferences/i);
  assert.match(result.text, /recorded details/i);
  assert.match(result.text, /will not rank them or tell you which one to choose/i);
  assert.doesNotMatch(result.text, /recommend|suggest|best option|you should/i);
});
