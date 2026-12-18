import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ProjectReminderStore } from '../src/core/projects/d1ProjectReminderStore.js';

function fakeDb() {
  const reminders = new Map([['reminder-1', {
    dedupe_key: 'reminder-1', project_id: 'project-1', state: 'SENT',
    provider_message_id: 'green-message-1', delivery_status: 'ACCEPTED',
    updated_at: 1000, delivered_at: null, read_at: null, delivery_failure_code: null
  }]]);
  const receipts = new Map();
  return {
    reminders, receipts,
    prepare(sql) {
      return { bind(...values) {
        return {
          async first() {
            if (sql.includes('SELECT MAX(provider_timestamp) AS latest_timestamp')) {
              const timestamps = [...receipts.values()]
                .filter(item => item.dedupeKey === values[0])
                .map(item => item.providerTimestamp);
              return { latest_timestamp: timestamps.length ? Math.max(...timestamps) : null };
            }
            if (sql.includes('SELECT dedupe_key FROM core_v2_project_reminder_outbox')) {
              const row = [...reminders.values()].find(item =>
                item.provider_message_id === values[0] && item.state === 'SENT');
              return row ? { dedupe_key: row.dedupe_key } : null;
            }
            return null;
          },
          async run() {
            if (sql.includes('INSERT OR IGNORE INTO core_v2_project_reminder_delivery_receipts')) {
              const [key, messageId, dedupeKey, status, providerTimestamp, receivedAt, failureCode] = values;
              if (receipts.has(key)) return { meta: { changes: 0 } };
              receipts.set(key, { provider: 'GREEN_API', messageId, dedupeKey, status, providerTimestamp, receivedAt, failureCode });
              return { meta: { changes: 1 } };
            }
            if (sql.includes('UPDATE core_v2_project_reminder_outbox') &&
                sql.includes('SET delivery_status = CASE')) {
              const [a, b, c, d, e, f, deliveredAt, g, readAt, h, i, failureCode,
                receivedAt, dedupeKey, messageId] = values;
              const row = reminders.get(dedupeKey);
              if (!row || row.state !== 'SENT' || row.provider_message_id !== messageId) return { meta: { changes: 0 } };
              if (!(row.delivery_status === 'READ' ||
                    (row.delivery_status === 'DELIVERED' && ['SENT','FAILED','UNDELIVERABLE','SUSPENDED'].includes(a)))) {
                if (['FAILED','UNDELIVERABLE','SUSPENDED'].includes(b)) row.delivery_status = c;
                else if (['SENT','DELIVERED','READ'].includes(d)) row.delivery_status = e;
              }
              if (['DELIVERED','READ'].includes(f)) row.delivered_at ??= deliveredAt;
              if (g === 'READ') row.read_at ??= readAt;
              if (['DELIVERED','READ'].includes(h)) row.delivery_failure_code = null;
              else if (['FAILED','UNDELIVERABLE','SUSPENDED'].includes(i)) row.delivery_failure_code = failureCode;
              row.updated_at = Math.max(row.updated_at, receivedAt);
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
        };
      }};
    }
  };
}

test('Green-API delivery receipts progress from accepted to delivered and read without downgrades', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  const sent = await store.recordGreenApiDeliveryReceipt({
    providerMessageId: 'green-message-1', status: 'sent',
    providerTimestamp: 2000, receivedAt: 2100
  });
  assert.equal(sent.ok, true);
  assert.equal(db.reminders.get('reminder-1').delivery_status, 'SENT');

  const delivered = await store.recordGreenApiDeliveryReceipt({
    providerMessageId: 'green-message-1', status: 'delivered',
    providerTimestamp: 3000, receivedAt: 3100
  });
  assert.equal(delivered.status, 'DELIVERED');
  assert.equal(db.reminders.get('reminder-1').delivered_at, 3000);

  const read = await store.recordGreenApiDeliveryReceipt({
    providerMessageId: 'green-message-1', status: 'read',
    providerTimestamp: 4000, receivedAt: 4100
  });
  assert.equal(read.status, 'READ');
  assert.equal(db.reminders.get('reminder-1').read_at, 4000);

  const lateFailure = await store.recordGreenApiDeliveryReceipt({
    providerMessageId: 'green-message-1', status: 'failed',
    providerTimestamp: 3500, receivedAt: 4200, failureCode: 'PROVIDER_SEND_FAILED'
  });
  assert.equal(lateFailure.ok, true);
  assert.equal(lateFailure.stale, true);
  assert.equal(db.reminders.get('reminder-1').delivery_status, 'READ');
  assert.equal(db.receipts.size, 4);
});

test('duplicate and unrelated Green-API callbacks cannot mutate another reminder', async () => {
  const db = fakeDb();
  const store = createD1ProjectReminderStore(db);
  const input = {
    providerMessageId: 'green-message-1', status: 'delivered',
    providerTimestamp: 2000, receivedAt: 2100
  };
  assert.equal((await store.recordGreenApiDeliveryReceipt(input)).ok, true);
  const duplicate = await store.recordGreenApiDeliveryReceipt(input);
  assert.equal(duplicate.duplicate, true);
  const unrelated = await store.recordGreenApiDeliveryReceipt({
    ...input, providerMessageId: 'not-ours'
  });
  assert.equal(unrelated.matched, false);
  assert.equal(db.reminders.get('reminder-1').delivery_status, 'DELIVERED');
  assert.equal(db.receipts.size, 1);
});

test('receipt validation rejects unknown status and unbounded provider identifiers', async () => {
  const store = createD1ProjectReminderStore(fakeDb());
  assert.equal((await store.recordGreenApiDeliveryReceipt({
    providerMessageId: 'id', status: 'maybe', providerTimestamp: 1, receivedAt: 1
  })).ok, false);
  assert.equal((await store.recordGreenApiDeliveryReceipt({
    providerMessageId: 'x'.repeat(201), status: 'delivered', providerTimestamp: 1, receivedAt: 1
  })).ok, false);
});
