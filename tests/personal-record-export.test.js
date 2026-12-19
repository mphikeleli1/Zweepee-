import assert from 'node:assert/strict';
import test from 'node:test';
import { formatPersonalRecordExportMessages } from '../src/vault/personalRecordStore.js';

test('personal record export includes every record exactly once across bounded parts', () => {
  const records = Array.from({ length: 200 }, (_, index) => ({
    recordId: 'record-' + index,
    type: 'PURCHASE',
    description: 'Purchase ' + index + ' ' + 'x'.repeat(150),
    amountCents: 12500,
    currency: 'ZAR',
    evidence: 'USER_REPORTED'
  }));
  const messages = formatPersonalRecordExportMessages({ records });
  assert.ok(messages.length > 1);
  assert.ok(messages.every(message => message.length <= 3000));
  assert.match(messages[0], /part 1\//);
  assert.match(messages.at(-1), new RegExp('part ' + messages.length + '\\/' + messages.length));
  const exportedIds = messages.flatMap(message =>
    message.split('\n').filter(line => line.startsWith('{')).map(line => JSON.parse(line).recordId)
  );
  assert.deepEqual(exportedIds, records.map(record => record.recordId));
});

test('empty export still produces an explicit empty part', () => {
  const messages = formatPersonalRecordExportMessages({ records: [] });
  assert.equal(messages.length, 1);
  assert.match(messages[0], /No records/);
});

test('export refuses a record too large for one WhatsApp part instead of dropping it', () => {
  const records = [{ recordId: 'large', description: 'x'.repeat(4000) }];
  assert.throws(() => formatPersonalRecordExportMessages({ records }), /PERSONAL_RECORD_EXPORT_RECORD_TOO_LARGE/);
});
