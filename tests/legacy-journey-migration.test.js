import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeLegacyState, decodeLegacyState } from '../src/privacy/legacyStateCrypto.js';
import { migrateLegacyJourneyD1Batch } from '../src/privacy/legacyJourneyMigration.js';

const secret = 'legacy-state-test-key-at-least-32-characters';

function makeDb(seed, { forceConflict = false } = {}) {
  let rows = seed.map((row) => ({ ...row }));
  return {
    prepare(sql) {
      return { bind(...args) {
        if (/SELECT phone_number, state_json, updated_at FROM mrai_journey_state/.test(sql)) {
          return { async all() {
            const [afterA, afterB, limit] = args;
            return { results: rows
              .filter(row => afterA === null || row.phone_number > afterB)
              .sort((a,b) => a.phone_number.localeCompare(b.phone_number))
              .slice(0, limit).map(row => ({ ...row })) };
          }};
        }
        if (/UPDATE mrai_journey_state SET state_json/.test(sql)) {
          return { async run() {
            if (forceConflict) return { meta: { changes: 0 } };
            const [payload, phone, updatedAt, oldPayload] = args;
            const index = rows.findIndex(row => row.phone_number === phone &&
              row.updated_at === updatedAt && row.state_json === oldPayload);
            if (index < 0) return { meta: { changes: 0 } };
            rows[index] = { ...rows[index], state_json: payload };
            return { meta: { changes: 1 } };
          }};
        }
        throw new Error('Unexpected SQL');
      }};
    },
    getRows() { return rows.map(row => ({ ...row })); }
  };
}

test('D1 journey migration is dry-run by default and never changes stored records', async () => {
  const initial = [
    { phone_number: '27820000001', state_json: JSON.stringify({ cvAwaiting: true }), updated_at: 10 }
  ];
  const db = makeDb(initial);
  const result = await migrateLegacyJourneyD1Batch({ db, secret });
  assert.equal(result.dryRun, true);
  assert.equal(result.scanned, 1);
  assert.equal(result.wouldEncrypt, 1);
  assert.equal(result.encrypted, 0);
  assert.deepEqual(db.getRows(), initial);
});

test('D1 journey migration encrypts only with both explicit write switches and verifies the result', async () => {
  const initial = [
    { phone_number: '27820000001', state_json: JSON.stringify({ cvAwaiting: true, marker: 'private' }), updated_at: 10 }
  ];
  const db = makeDb(initial);
  await assert.rejects(() => migrateLegacyJourneyD1Batch({
    db, secret, dryRun: false, allowWrites: false
  }), /WRITE_GUARD/);
  const result = await migrateLegacyJourneyD1Batch({
    db, secret, dryRun: false, allowWrites: true
  });
  assert.equal(result.encrypted, 1);
  const stored = db.getRows()[0];
  assert.match(stored.state_json, /^enc:v1:/);
  assert.equal(stored.state_json.includes('private'), false);
  const decoded = await decodeLegacyState(stored.state_json, {
    secret, purpose: 'employment-journey-d1',
    actorId: stored.phone_number, recordId: 'mrai_journey_state', required: true
  });
  assert.equal(decoded.value.marker, 'private');
  assert.equal(stored.updated_at, 10);
});

test('D1 journey migration is idempotent and validates existing ciphertext', async () => {
  const encrypted = await encodeLegacyState({ step: 'STATE_IDLE' }, {
    secret, purpose: 'employment-journey-d1',
    actorId: '27820000001', recordId: 'mrai_journey_state'
  });
  const db = makeDb([
    { phone_number: '27820000001', state_json: encrypted, updated_at: 10 }
  ]);
  const result = await migrateLegacyJourneyD1Batch({ db, secret, dryRun: false, allowWrites: true });
  assert.equal(result.alreadyEncrypted, 1);
  assert.equal(result.encrypted, 0);
});

test('D1 journey migration uses compare-and-swap and leaves concurrently changed rows untouched', async () => {
  const initial = [
    { phone_number: '27820000001', state_json: JSON.stringify({ step: 'STATE_IDLE' }), updated_at: 10 }
  ];
  const db = makeDb(initial, { forceConflict: true });
  const result = await migrateLegacyJourneyD1Batch({ db, secret, dryRun: false, allowWrites: true });
  assert.equal(result.conflicts, 1);
  assert.deepEqual(db.getRows(), initial);
});

test('D1 journey migration rejects missing keys and caps batches at one hundred rows', async () => {
  const emptyDb = makeDb([]);
  await assert.rejects(() => migrateLegacyJourneyD1Batch({ db: emptyDb }), /KEY_MISSING_OR_WEAK/);
  const rows = Array.from({ length: 101 }, (_, index) => ({
    phone_number: String(27820000000 + index),
    state_json: JSON.stringify({ step: 'STATE_IDLE' }),
    updated_at: index + 1
  }));
  const db = makeDb(rows);
  const result = await migrateLegacyJourneyD1Batch({
    db, secret, dryRun: true, limit: 10000
  });
  assert.equal(result.scanned, 100);
  assert.equal(result.wouldEncrypt, 100);
  assert.equal(result.complete, false);
  assert.equal(result.nextCursor, rows[99].phone_number);
});

test('D1 journey migration refuses to overwrite malformed or wrong-key ciphertext', async () => {
  const db = makeDb([
    { phone_number: '27820000001', state_json: 'enc:v1:bad', updated_at: 10 },
    { phone_number: 'bad-phone', state_json: JSON.stringify({ marker: true }), updated_at: 10 }
  ]);
  const result = await migrateLegacyJourneyD1Batch({ db, secret, dryRun: false, allowWrites: true });
  assert.equal(result.invalid, 2);
  assert.equal(db.getRows()[0].state_json, 'enc:v1:bad');
});
