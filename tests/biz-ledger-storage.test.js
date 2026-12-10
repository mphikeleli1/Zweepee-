import test from 'node:test';
import assert from 'node:assert/strict';
import { loadLedger, saveLedger, nextNumber } from '../src/lib/bizLedger.js';

test('ledger storage outage fails closed instead of appearing to be an empty ledger', async () => {
  const kv = { get: async () => { throw new Error('KV temporarily unavailable'); } };
  await assert.rejects(() => loadLedger(kv, '27820001111'), error => error.code === 'LEDGER_READ_FAILED');
});

test('corrupt ledger data is reported instead of silently reset', async () => {
  const kv = { get: async () => '{not valid json' };
  await assert.rejects(() => loadLedger(kv, '27820001111'), error => error.code === 'LEDGER_DATA_CORRUPT');
});

test('legacy ledger without sequence counters preserves documents and derives next numbers', async () => {
  const docs = [
    { no: 'QUO-0007', kind: 'QUOTE', customer: 'A', total: 100 },
    { no: 'INV-0012', kind: 'INVOICE', customer: 'B', total: 200 }
  ];
  const kv = { get: async () => JSON.stringify({ docs }) };
  const ledger = await loadLedger(kv, '27820001111');
  assert.deepEqual(ledger.docs, docs);
  assert.equal(nextNumber(ledger, 'QUOTE'), 'QUO-0008');
  assert.equal(nextNumber(ledger, 'INVOICE'), 'INV-0013');
});

test('ledger save validates owner and preserves stored documents', async () => {
  let savedKey;
  let saved;
  const kv = {
    put: async (key, value) => { savedKey = key; saved = JSON.parse(value); }
  };
  await saveLedger(kv, '27820001111', {
    seq: { QUOTE: 1, INVOICE: 0 },
    docs: [{ no: 'QUO-0001', kind: 'QUOTE', customer: 'Client', total: 100 }]
  });
  assert.equal(savedKey, 'ledger:27820001111');
  assert.equal(saved.docs.length, 1);
  await assert.rejects(() => saveLedger(kv, '', { docs: [] }), /valid ledger owner/);
});

test('missing ledger key is the only condition treated as a new empty ledger', async () => {
  const kv = { get: async () => null };
  assert.deepEqual(await loadLedger(kv, '27820001111'), {
    seq: { QUOTE: 0, INVOICE: 0 }, docs: []
  });
});
