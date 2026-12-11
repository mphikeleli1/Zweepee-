import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMessages, INTENT_WHITELIST, normalizeInterpretation } from '../src/intentLayer.js';

test('CV intent accepts everyday change language, not only the word edit', () => {
  const prompt = buildMessages('change my CV and add my latest job')[0].content;
  for (const phrase of ['change my CV', 'fix my CV', 'make my CV better', 'add my latest job', 'remove that qualification']) {
    assert.ok(prompt.includes(phrase), `missing natural-language example: ${phrase}`);
  }
  assert.ok(INTENT_WHITELIST.includes('CV_REQUEST'));
});

test('CV changes retain grounded operation and evidence for deterministic handling', () => {
  const message = 'Please change my CV and add my new job at Shoprite';
  const result = normalizeInterpretation({
    language: 'en',
    tasks: [{
      intent: 'CV_REQUEST',
      summary: 'update CV with a new job',
      evidence: 'change my CV and add my new job at Shoprite',
      entities: { operation: 'change and add work history', section: 'work experience', change: 'new job at Shoprite' },
      missing: ['job title', 'dates', 'main duties'],
      confidence: 0.98
    }]
  }, message);
  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].intent, 'CV_REQUEST');
  assert.equal(result.tasks[0].entities.change, 'new job at Shoprite');
  assert.deepEqual(result.tasks[0].missing, ['job title', 'dates', 'main duties']);
});
