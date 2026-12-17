import assert from 'node:assert/strict';
import test from 'node:test';
import { formatInterpretations, logInterpretation, readInterpretations } from '../src/intentLayer.js';

function memoryKv(initial = null) {
  let value = initial;
  return {
    async get() { return value; },
    async put(_key, next) { value = next; },
    async delete() { value = null; },
    value() { return value; }
  };
}

test('AI interpretation diagnostics never persist raw messages, summaries or extracted entities', async () => {
  const kv = memoryKv();
  await logInterpretation(kv, '27820000000',
    'My child Thabo has ID 1234567890123 and lives at 10 Example Street',
    {
      ok: true,
      interpretation: {
        language: 'en',
        tasks: [{
          intent: 'EDUCATION_APPLICATION',
          confidence: 0.97,
          summary: 'Apply for Thabo at Example High',
          evidence: 'Thabo Example High',
          entities: { learner_name: 'Thabo', id_number: '1234567890123' },
          missing: ['birth certificate']
        }],
        droppedUnsupported: 1
      }
    });
  const stored = kv.value();
  assert.ok(stored);
  for (const sensitive of ['Thabo', '1234567890123', 'Example Street', 'birth certificate', 'Apply for']) {
    assert.equal(stored.includes(sensitive), false);
  }
  assert.match(stored, /EDUCATION_APPLICATION/);
  assert.match(stored, /0.97/);
});

test('reading legacy diagnostic entries strips their previously stored personal content', async () => {
  const legacy = JSON.stringify([{
    at: '2026-12-17T00:00:00.000Z',
    text: 'My child Thabo has ID 1234567890123',
    ok: true,
    interpretation: {
      language: 'en',
      tasks: [{ intent: 'EDUCATION_APPLICATION', confidence: 0.9,
        summary: 'Apply for Thabo', entities: { learner_name: 'Thabo' }, missing: [] }]
    }
  }]);
  const kv = memoryKv(legacy);
  const entries = await readInterpretations(kv, '27820000000');
  assert.equal(JSON.stringify(entries).includes('Thabo'), false);
  assert.equal(JSON.stringify(entries).includes('1234567890123'), false);
  assert.equal(entries[0].interpretation.tasks[0].intent, 'EDUCATION_APPLICATION');
  assert.equal(formatInterpretations(entries).includes('Thabo'), false);
});
