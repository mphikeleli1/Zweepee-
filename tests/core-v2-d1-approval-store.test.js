import test from 'node:test';
import assert from 'node:assert/strict';
import { createD1ApprovalStore } from '../src/core/policy/d1ApprovalStore.js';
import { encryptCoreRecord } from '../src/core/persistence/encryptedRecord.js';
const KEY = 'test-core-state-encryption-key-32chars-minimum';

function fakeDb({ changes = 1, row = null } = {}) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      return {
        bind(...values) {
          return {
            async run() { calls.push({ sql, values }); return { meta: { changes } }; },
            async first() { calls.push({ sql, values }); return row; }
          };
        }
      };
    }
  };
}

const approval = {
  schemaVersion: 1, approvalId: 'a-1', actorId: 'wa:1', taskId: 't-1',
  actionId: 'send-email', targetRef: 'recipient:1', payloadHash: 'a'.repeat(64),
  previewHash: 'b'.repeat(64), stateVersion: 1, status: 'PENDING', version: 1,
  createdAt: 10, expiresAt: 100, consumedAt: null
};

test('D1 approval store inserts only into the isolated Core 2.0 ledger', async () => {
  const db = fakeDb({ changes: 1 });
  assert.equal(await createD1ApprovalStore(db, 'test-core-state-encryption-key-32chars-minimum').insert(approval), true);
  assert.match(db.calls[0].sql, /INSERT INTO core_v2_approvals/);
});

test('D1 approval store rejects corrupt or inconsistent records', async () => {
  const encrypted = await encryptCoreRecord(approval, KEY, 'core_v2_approvals', 'wa:1', 'a-1');
  const validRow = { actor_id: 'wa:1', approval_id: 'a-1', status: 'PENDING', version: 1, record_json: encrypted };
  assert.deepEqual(await createD1ApprovalStore(fakeDb({ row: validRow }), KEY).get('wa:1', 'a-1'), approval);
  const badVersion = createD1ApprovalStore(fakeDb({ row: { ...validRow, version: 2 } }), KEY);
  assert.equal(await badVersion.get('wa:1', 'a-1'), null);
  const badStatus = createD1ApprovalStore(fakeDb({ row: { ...validRow, status: 'CONSUMED' } }), KEY);
  assert.equal(await badStatus.get('wa:1', 'a-1'), null);
  const wrongOwner = createD1ApprovalStore(fakeDb({ row: { ...validRow, actor_id: 'wa:other' } }), KEY);
  assert.equal(await wrongOwner.get('wa:1', 'a-1'), null);
});

test('D1 approval compare-and-swap only consumes a pending expected version', async () => {
  const db = fakeDb({ changes: 1 });
  const next = { ...approval, status: 'CONSUMED', version: 2, consumedAt: 50, updatedAt: 50 };
  assert.equal(await createD1ApprovalStore(db, 'test-core-state-encryption-key-32chars-minimum').compareAndSwap('wa:1', 'a-1', 1, next), true);
  assert.match(db.calls[0].sql, /version = \? AND status = 'PENDING'/);
  assert.deepEqual(db.calls[0].values.slice(-3), ['wa:1', 'a-1', 1]);
});

test('D1 approval compare-and-swap reports concurrent reuse as false', async () => {
  assert.equal(await createD1ApprovalStore(fakeDb({ changes: 0 }), KEY).compareAndSwap(
    'wa:1', 'a-1', 1, { ...approval, status: 'CONSUMED', version: 2 }
  ), false);
});

test('D1 approval store rejects missing database bindings', () => {
  assert.throws(() => createD1ApprovalStore(undefined, KEY), /D1-compatible database binding/);
});
