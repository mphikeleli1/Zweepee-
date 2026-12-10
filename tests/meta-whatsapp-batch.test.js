import test from 'node:test';
import assert from 'node:assert/strict';
import { extractMetaWhatsAppMessages } from '../src/worker.js';

test('extracts every message across all entries and changes in a Meta batch', () => {
  const body = {
    object: 'whatsapp_business_account',
    entry: [
      { changes: [
        { field: 'messages', value: { messages: [{ id: 'm1' }, { id: 'm2' }] } },
        { field: 'messages', value: { messages: [{ id: 'm3' }] } }
      ] },
      { changes: [
        { field: 'messages', value: { messages: [{ id: 'm4' }] } },
        { field: 'statuses', value: { statuses: [{ id: 'status-only' }] } }
      ] }
    ]
  };
  assert.deepEqual(extractMetaWhatsAppMessages(body).map(message => message.id), ['m1', 'm2', 'm3', 'm4']);
});

test('ignores status-only and malformed Meta webhook envelopes', () => {
  assert.deepEqual(extractMetaWhatsAppMessages({ entry: [{ changes: [{ value: { statuses: [{ id: 's1' }] } }] }] }), []);
  assert.deepEqual(extractMetaWhatsAppMessages(null), []);
  assert.deepEqual(extractMetaWhatsAppMessages({ entry: 'not-an-array' }), []);
  assert.deepEqual(extractMetaWhatsAppMessages({ entry: [{ changes: [{ value: { messages: [null, [], 'bad', { id: 'ok' }] } }] }] }), [{ id: 'ok' }]);
});
