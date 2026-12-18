import test from 'node:test';
import assert from 'node:assert/strict';
import { createBusinessBackOfficeReadAdapter } from '../src/core/adapters/businessBackOfficeReadAdapter.js';

function fixture(operation, kvValue = null) {
  const task = {
    actorId: 'owner-1', taskId: 'task-1', capabilityId: 'business.administration',
    intent: 'BUSINESS_HELP', entities: [{ type: 'operation', value: operation }],
    status: 'PLANNED', version: 1, preparedActionRef: null
  };
  const taskStore = {
    async get(actorId, taskId) {
      return actorId === task.actorId && taskId === task.taskId ? structuredClone(task) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (actorId !== task.actorId || taskId !== task.taskId ||
          version !== task.version || status !== task.status) return false;
      Object.assign(task, structuredClone(next));
      return true;
    }
  };
  let mutations = 0;
  const env = {
    USERS_KV: {
      async get(key) {
        if (key === 'ledger:owner-1') return kvValue;
        return null;
      },
      async put() { mutations += 1; },
      async delete() { mutations += 1; }
    }
  };
  return {
    adapter: createBusinessBackOfficeReadAdapter({ taskStore, env }),
    taskStore,
    task,
    mutationCount: () => mutations
  };
}

test('Core business back office prepares an owner-scoped outstanding-invoice view without writing the ledger', async () => {
  const raw = JSON.stringify({
    seq: { QUOTE: 0, INVOICE: 2 },
    docs: [
      { no: 'INV-0001', kind: 'INVOICE', customer: 'Acme', total: 1250, date: '2026-12-01', paid: false },
      { no: 'INV-0002', kind: 'INVOICE', customer: 'Beta', total: 500, date: '2026-12-02', paid: true }
    ]
  });
  const { adapter, task } = fixture('show outstanding invoices', raw);
  const result = await adapter.start({ actorId: 'owner-1', task, now: 100 });
  assert.equal(result.ok, true);
  assert.equal(result.outcome, 'BUSINESS_BACK_OFFICE_VIEW_PREPARED');
  assert.equal(result.view.operation, 'SHOW_OUTSTANDING');
  assert.equal(result.view.readOnly, true);
  assert.match(result.view.text, /Acme/);
  assert.doesNotMatch(result.view.text, /Beta/);
  assert.equal(task.status, 'PREPARED');
});

test('Core business back office refuses write operations until approval and execution contracts exist', async () => {
  const { adapter, task } = fixture('mark invoice paid');
  const result = await adapter.start({ actorId: 'owner-1', task });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'BUSINESS_BACK_OFFICE_OPERATION_NOT_YET_SUPPORTED');
  assert.equal(task.status, 'PLANNED');
  assert.equal(task.preparedActionRef, null);
});

test('Core business back office can read the saved business profile without changing it', async () => {
  const { adapter, task } = fixture('show business profile');
  const result = await adapter.start({ actorId: 'owner-1', task });
  assert.equal(result.ok, true);
  assert.equal(result.view.operation, 'SHOW_BUSINESS_PROFILE');
  assert.match(result.view.text, /No business profile is saved yet/);
  assert.equal(result.view.readOnly, true);
});

test('Core business back office canonicalises the extracted read operation, not raw message text', async () => {
  const { adapter, task } = fixture('show me my quotes');
  const result = await adapter.start({ actorId: 'owner-1', task });
  assert.equal(result.ok, true);
  assert.equal(result.view.operation, 'LIST_QUOTES');
  assert.match(result.view.text, /No quotes yet/);
});


test('all four consequential back-office writes remain fail-closed and mutation-free until their Core approval adapters are wired', async () => {
  for (const operation of [
    'CREATE_INVOICE',
    'MARK_INVOICE_PAID',
    'SEND_DOCUMENT',
    'UPDATE_BUSINESS_PROFILE',
    'create invoice',
    'send document',
    'change business profile'
  ]) {
    const { adapter, task, mutationCount } = fixture(operation);
    const result = await adapter.start({ actorId: 'owner-1', task });
    assert.equal(result.ok, false, operation + ' must not execute through the read adapter');
    assert.equal(result.code, 'BUSINESS_BACK_OFFICE_OPERATION_NOT_YET_SUPPORTED');
    assert.equal(task.status, 'PLANNED');
    assert.equal(task.preparedActionRef, null);
    assert.equal(mutationCount(), 0, operation + ' must not mutate USERS_KV');
  }
});


test('Core business back office fails closed when its durable KV binding is absent', async () => {
  const { taskStore, task } = fixture('show invoices');
  const adapter = createBusinessBackOfficeReadAdapter({ taskStore, env: {} });
  const result = await adapter.start({ actorId: 'owner-1', task });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'BUSINESS_BACK_OFFICE_STORAGE_UNAVAILABLE');
  assert.equal(task.status, 'PLANNED');
});


test('Core business back office selects the operation from the persisted actor-owned task, not a caller-supplied snapshot', async () => {
  const { adapter, task } = fixture('show invoices');
  const forgedSnapshot = {
    ...structuredClone(task),
    entities: [{ type: 'operation', value: 'show business profile' }]
  };
  const result = await adapter.start({ actorId: 'owner-1', task: forgedSnapshot });
  assert.equal(result.ok, true);
  assert.equal(result.view.operation, 'LIST_INVOICES');
  assert.match(result.view.text, /No invoices yet/);
  assert.doesNotMatch(result.view.text, /No business profile is saved yet/);
});


test('Core back office rejects a caller snapshot that relabels a persisted non-back-office task', async () => {
  const { adapter, task } = fixture('show invoices');
  task.capabilityId = 'employment.cv';
  const forgedSnapshot = {
    ...structuredClone(task),
    capabilityId: 'business.administration',
    intent: 'BUSINESS_HELP'
  };
  const result = await adapter.start({ actorId: 'owner-1', task: forgedSnapshot });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'INVALID_BUSINESS_BACK_OFFICE_TASK');
  assert.equal(task.status, 'PLANNED');
});

test('Core back office refuses to replay a prepared task owned by another adapter', async () => {
  const { adapter, task } = fixture('show invoices');
  task.status = 'PREPARED';
  task.preparedActionRef = { kind: 'EMPLOYMENT_APPLICATION_PACK', readOnly: false };
  const result = await adapter.start({ actorId: 'owner-1', task });
  assert.equal(result.ok, false);
  assert.equal(result.code, 'BUSINESS_BACK_OFFICE_VIEW_RECONCILIATION_UNAVAILABLE');
});
