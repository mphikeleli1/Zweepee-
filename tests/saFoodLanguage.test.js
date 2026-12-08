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

test('Streetwise 2 resolves against the KFC catalogue without requiring the user to say KFC', async () => {
  const catalog = new CommerceAggregator();
  const items = await catalog.searchCatalog('Streetwise 2');
  assert.ok(items.some((item) => item.storeName === 'KFC' && /Streetwise Two/i.test(item.name)));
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
