import test from 'node:test';
import assert from 'node:assert/strict';
import { claimWhatsAppInboundEvent } from '../src/worker.js';

function fakeDb() {
  const events = new Set();
  return {
    events,
    prepare(sql) {
      return {
        bind(provider, messageId, receivedAt) {
          return {
            async run() {
              assert.match(sql, /INSERT OR IGNORE INTO whatsapp_inbound_events/);
              assert.ok(receivedAt > 0);
              const key = provider + ':' + messageId;
              if (events.has(key)) return { meta: { changes: 0 } };
              events.add(key);
              return { meta: { changes: 1 } };
            }
          };
        }
      };
    }
  };
}

test('first provider delivery claims a WhatsApp message ID', async () => {
  const db = fakeDb();
  const result = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.deepEqual(result, { claimed: true, deduplicated: true, duplicate: false });
});

test('redelivery of the same provider message ID is suppressed', async () => {
  const db = fakeDb();
  const first = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  const retry = await claimWhatsAppInboundEvent(db, 'GREEN_API', 'message-1');
  assert.equal(first.claimed, true);
  assert.equal(retry.claimed, false);
  assert.equal(retry.duplicate, true);
});

test('provider namespaces are independent', async () => {
  const db = fakeDb();
  assert.equal((await claimWhatsAppInboundEvent(db, 'GREEN_API', 'same-id')).claimed, true);
  assert.equal((await claimWhatsAppInboundEvent(db, 'META_WEBHOOK', 'same-id')).claimed, true);
});

test('messages without provider IDs remain processable but are not deduplicated', async () => {
  const result = await claimWhatsAppInboundEvent(null, 'GREEN_API', null);
  assert.deepEqual(result, { claimed: true, deduplicated: false });
});

test('invalid providers and overlong IDs fail closed', async () => {
  assert.equal((await claimWhatsAppInboundEvent(fakeDb(), 'UNKNOWN', 'message-1')).claimed, false);
  assert.equal((await claimWhatsAppInboundEvent(fakeDb(), 'GREEN_API', 'x'.repeat(257))).claimed, false);
});

test('durable deduplication fails closed when D1 is unavailable', async () => {
  await assert.rejects(() => claimWhatsAppInboundEvent(null, 'GREEN_API', 'message-1'), /DURABLE_INBOUND_DEDUPLICATION_UNAVAILABLE/);
});
