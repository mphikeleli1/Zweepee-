import test from 'node:test';
import assert from 'node:assert/strict';
import { updatePreparedTaskMetadata } from '../src/core/tasks/taskManager.js';

function makeStore(task) {
  let current = structuredClone(task);
  return {
    async get(actorId, taskId) {
      return current.actorId === actorId && current.taskId === taskId ? structuredClone(current) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (current.actorId !== actorId || current.taskId !== taskId ||
          current.version !== version || current.status !== status) return false;
      current = structuredClone(next);
      return true;
    },
    current: () => structuredClone(current)
  };
}
const base = {
  schemaVersion: 1, taskId: 'task-1', actorId: 'actor-1', status: 'PREPARED',
  version: 2, capabilityId: 'procurement.public_tenders',
  intent: 'PUBLIC_TENDER_BID_PREPARATION',
  preparedActionRef: { kind: 'PUBLIC_TENDER_INTAKE', sourceTaskId: 'task-1', submissionStatus: 'NOT_SUBMITTED', bidPack: { vaultDocuments: [] } }
};
const scope = {
  actorId: 'actor-1', taskId: 'task-1', expectedVersion: 2,
  expectedCapabilityId: 'procurement.public_tenders',
  expectedIntent: 'PUBLIC_TENDER_BID_PREPARATION',
  expectedKind: 'PUBLIC_TENDER_INTAKE'
};

test('updates prepared tender metadata with CAS while preserving task lifecycle', async () => {
  const s = makeStore(base);
  const result = await updatePreparedTaskMetadata(s, {
    ...scope,
    update: (record) => ({ ...record, bidPack: { ...record.bidPack, vaultDocuments: [{ vaultItemId: 'vault-1' }] } })
  }, 3000);
  assert.equal(result.ok, true);
  assert.equal(result.task.status, 'PREPARED');
  assert.equal(result.task.version, 3);
  assert.deepEqual(result.task.preparedActionRef.bidPack.vaultDocuments, [{ vaultItemId: 'vault-1' }]);
  assert.equal(s.current().preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
});

test('rejects wrong capability, wrong task kind and stale versions', async () => {
  const s = makeStore(base);
  const wrongCapability = await updatePreparedTaskMetadata(s, {
    ...scope, expectedCapabilityId: 'other.capability', update: (record) => record
  });
  assert.equal(wrongCapability.code, 'PREPARED_TASK_METADATA_SCOPE_MISMATCH');
  const stale = await updatePreparedTaskMetadata(s, {
    ...scope, expectedVersion: 1, update: (record) => record
  });
  assert.equal(stale.code, 'TASK_VERSION_CONFLICT');
  const badKind = await updatePreparedTaskMetadata(s, {
    ...scope, update: (record) => ({ ...record, kind: 'OTHER' })
  });
  assert.equal(badKind.code, 'PREPARED_TASK_METADATA_INVARIANT_VIOLATION');
});
