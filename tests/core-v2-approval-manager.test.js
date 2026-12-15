import test from 'node:test';
import assert from 'node:assert/strict';
import { createApproval, consumeApproval, getApproval, revokeApproval } from '../src/core/policy/approvalManager.js';

function memoryStore() {
  const records = new Map();
  return {
    records,
    async insert(record) {
      const key = record.actorId + ':' + record.approvalId;
      if (records.has(key)) return false;
      records.set(key, structuredClone(record));
      return true;
    },
    async get(actorId, approvalId) {
      const value = records.get(actorId + ':' + approvalId);
      return value ? structuredClone(value) : null;
    },
    async compareAndSwap(actorId, approvalId, version, next) {
      const key = actorId + ':' + approvalId;
      const current = records.get(key);
      if (!current || current.version !== version || current.status !== 'PENDING') return false;
      records.set(key, structuredClone(next));
      return true;
    }
  };
}

const binding = (overrides = {}) => ({
  approvalId: 'approval-1',
  actorId: 'wa:1',
  taskId: 'task-1',
  actionId: 'send-email',
  targetRef: 'recipient:client-1',
  payloadHash: 'a'.repeat(64),
  previewHash: 'b'.repeat(64),
  stateVersion: 4,
  ...overrides
});

test('creates an immutable approval bound to one actor, task, action, target and payload', async () => {
  const store = memoryStore();
  const result = await createApproval(store, { ...binding(), expiresAt: 500 }, 100);
  assert.equal(result.ok, true);
  assert.equal(result.approval.status, 'PENDING');
  assert.equal(result.approval.version, 1);
  assert.equal(result.approval.taskId, 'task-1');
  assert.equal(result.approval.actionId, 'send-email');
  assert.equal(result.approval.payloadHash, 'a'.repeat(64));
});

test('rejects incomplete, malformed or already-expired approval requests', async () => {
  const store = memoryStore();
  assert.equal((await createApproval(store, { ...binding(), expiresAt: 100 }, 100)).code, 'INVALID_APPROVAL_REQUEST');
  assert.equal((await createApproval(store, { ...binding(), payloadHash: 'not-a-hash', expiresAt: 500 }, 100)).code, 'INVALID_APPROVAL_REQUEST');
});

test('consumes approval only when every action binding matches exactly', async () => {
  const store = memoryStore();
  await createApproval(store, { ...binding(), expiresAt: 500 }, 100);
  const wrong = await consumeApproval(store, binding({ targetRef: 'recipient:other' }), 200);
  assert.equal(wrong.code, 'APPROVAL_BINDING_MISMATCH');
  assert.equal((await getApproval(store, 'wa:1', 'approval-1')).approval.status, 'PENDING');
  const used = await consumeApproval(store, binding(), 200);
  assert.equal(used.ok, true);
  assert.equal(used.approval.status, 'CONSUMED');
  assert.equal(used.approval.consumedAt, 200);
});

test('approval cannot be reused or transferred to another actor or task', async () => {
  const store = memoryStore();
  await createApproval(store, { ...binding(), expiresAt: 500 }, 100);
  assert.equal((await consumeApproval(store, binding({ actorId: 'wa:2' }), 200)).code, 'APPROVAL_NOT_FOUND');
  assert.equal((await consumeApproval(store, binding({ taskId: 'task-2' }), 200)).code, 'APPROVAL_BINDING_MISMATCH');
  assert.equal((await consumeApproval(store, binding(), 200)).ok, true);
  assert.equal((await consumeApproval(store, binding(), 201)).code, 'APPROVAL_NOT_PENDING');
});

test('approval expires and is durably marked expired before any action can proceed', async () => {
  const store = memoryStore();
  await createApproval(store, { ...binding(), expiresAt: 150 }, 100);
  const result = await consumeApproval(store, binding(), 150);
  assert.equal(result.code, 'APPROVAL_EXPIRED');
  assert.equal((await getApproval(store, 'wa:1', 'approval-1')).approval.status, 'EXPIRED');
});

test('revoked approvals cannot be consumed', async () => {
  const store = memoryStore();
  await createApproval(store, { ...binding(), expiresAt: 500 }, 100);
  assert.equal((await revokeApproval(store, { actorId: 'wa:1', approvalId: 'approval-1' }, 120)).ok, true);
  assert.equal((await consumeApproval(store, binding(), 130)).code, 'APPROVAL_NOT_PENDING');
});

test('concurrent consumption is single-use through compare-and-swap', async () => {
  const store = memoryStore();
  await createApproval(store, { ...binding(), expiresAt: 500 }, 100);
  const results = await Promise.all([
    consumeApproval(store, binding(), 200),
    consumeApproval(store, binding(), 200)
  ]);
  assert.equal(results.filter((result) => result.ok).length, 1);
  assert.equal(results.filter((result) => !result.ok).length, 1);
});

test('fails closed when approval persistence fails', async () => {
  const store = memoryStore();
  await createApproval(store, { ...binding(), expiresAt: 500 }, 100);
  store.compareAndSwap = async () => { throw new Error('D1 unavailable'); };
  const result = await consumeApproval(store, binding(), 200);
  assert.equal(result.code, 'APPROVAL_PERSISTENCE_FAILED');
  assert.equal(store.records.get('wa:1:approval-1').status, 'PENDING');
});
