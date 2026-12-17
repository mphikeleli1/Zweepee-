import test from 'node:test';
import assert from 'node:assert/strict';
import { logInterpretation, readInterpretations } from '../src/intentLayer.js';

test('AI interpretation diagnostics retain no raw message or extracted personal entities', async () => {
  let saved = '';
  const kv = {
    async get() { return saved || null; },
    async put(_key, value) { saved = value; }
  };
  const raw = 'Please apply for my child Busani at 14 Example Road';
  await logInterpretation(kv, '27123456789', raw, {
    ok: true,
    ms: 42,
    interpretation: {
      language: 'en',
      droppedUnsupported: 0,
      active_journey_response: { is_answer: true, answer: 'Busani' },
      tasks: [{
        intent: 'EDUCATION_APPLICATION', confidence: 0.99,
        summary: 'Apply for Busani at 14 Example Road',
        entities: { child_name: 'Busani', address: '14 Example Road' },
        missing: ['school']
      }]
    }
  });
  assert.equal(saved.includes(raw), false);
  assert.equal(saved.includes('Busani'), false);
  assert.equal(saved.includes('14 Example Road'), false);
  const entries = await readInterpretations(kv, '27123456789');
  assert.equal(entries[0].text, '[message content withheld]');
  assert.deepEqual(entries[0].interpretation.tasks[0].entities, {});
  assert.equal(entries[0].interpretation.tasks[0].summary, 'Request classified');
  assert.equal(entries[0].interpretation.active_journey_response, undefined);
});
