import test from 'node:test';
import assert from 'node:assert/strict';
import { composeReply } from '../src/whatsapp/aiReply.js';

test('reply composition blocks professional advice before catalog lookup', async () => {
  let catalogLookups = 0;
  const result = await composeReply({
    interpretation: { tasks: [
      { intent: 'FOOD_GROCERY_ORDER', summary: 'order food', evidence: 'KFC', confidence: 0.99, entities: { item: 'KFC' }, missing: [] },
      { intent: 'PROFESSIONAL_ADVICE', summary: 'asks what legal action to take', evidence: 'legal question', confidence: 0.99, entities: {}, missing: [] }
    ] },
    searchCatalog: async () => { catalogLookups++; return []; }
  });
  assert.equal(result.kind, 'TEXT');
  assert.match(result.text, /cannot provide advice/i);
  assert.equal(catalogLookups, 0);
});
