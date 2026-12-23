import test from 'node:test';
import assert from 'node:assert/strict';
import { createApproval } from '../src/core/policy/approvalManager.js';
import { recordConsent } from '../src/core/policy/consentEvidence.js';
import {
  attachTenderDocument, buildTenderDocumentPayloadHash,
  TENDER_DOCUMENT_ATTACHMENT_ACTION, TENDER_DOCUMENT_ATTACHMENT_PURPOSE
} from '../src/core/procurement/tenderDocumentAttachment.js';

function makeTaskStore(task) {
  let current = structuredClone(task);
  return {
    async get(actorId, taskId) {
      return current.actorId === actorId && current.taskId === taskId ? structuredClone(current) : null;
    },
    async compareAndSwap(actorId, taskId, version, status, next) {
      if (current.actorId !== actorId || current.taskId !== taskId ||
          current.version !== version || current.status !== status) return false;
      current = structuredClone(next); return true;
    },
    current: () => structuredClone(current)
  };
}
function makeRecordStore(idField) {
  const rows = new Map();
  return {
    async insert(record) { const key = record.actorId + ':' + record[idField]; if (rows.has(key)) return false; rows.set(key, structuredClone(record)); return true; },
    async get(actorId, id) { const row = rows.get(actorId + ':' + id); return row ? structuredClone(row) : null; },
    async compareAndSwap(actorId, id, version, next) {
      const key = actorId + ':' + id, row = rows.get(key);
      if (!row || row.version !== version || row.status !== 'PENDING') return false;
      rows.set(key, structuredClone(next)); return true;
    }
  };
}
const task = {
  taskId: 'tender-task-1', actorId: 'actor-1', status: 'PREPARED', version: 3,
  capabilityId: 'procurement.public_tenders', intent: 'PUBLIC_TENDER_BID_PREPARATION',
  preparedActionRef: {
    kind: 'PUBLIC_TENDER_INTAKE', sourceTaskId: 'tender-task-1',
    submissionStatus: 'NOT_SUBMITTED', bidPack: { vaultDocuments: [] }
  }
};
const request = {
  actorId: 'actor-1', taskId: 'tender-task-1', provider: 'GREEN_API',
  eventId: 'provider-event-123', mediaRef: 'opaque-media-ref',
  mimeType: 'application/pdf', fileName: 'supplier-quote.pdf'
};

async function evidence(taskVersion = task.version) {
  const approvalStore = makeRecordStore('approvalId');
  const consentStore = makeRecordStore('consentId');
  const payloadHash = await buildTenderDocumentPayloadHash(request);
  const consent = await recordConsent(consentStore, {
    consentId: 'consent-1', ...request,
    actionId: TENDER_DOCUMENT_ATTACHMENT_ACTION,
    targetRef: request.taskId, payloadHash,
    purpose: TENDER_DOCUMENT_ATTACHMENT_PURPOSE,
    confirmationSource: 'EXACT_INTERACTIVE_CONSENT',
    expiresAt: 9000
  }, 1000);
  assert.equal(consent.ok, true);
  const approval = await createApproval(approvalStore, {
    approvalId: 'approval-1', actorId: request.actorId, taskId: request.taskId,
    actionId: TENDER_DOCUMENT_ATTACHMENT_ACTION, targetRef: request.taskId,
    payloadHash, previewHash: payloadHash, stateVersion: taskVersion, expiresAt: 9000
  }, 1000);
  assert.equal(approval.ok, true);
  return { approvalStore, consentStore };
}

test('attaches a tender document only with exact task-bound consent and approval', async () => {
  const taskStore = makeTaskStore(task);
  const { approvalStore, consentStore } = await evidence();
  let putCount = 0;
  const vaultStore = {
    async findBySourceEvent() { return null; },
    async put(owner, input) {
      putCount++;
      assert.equal(owner, 'vault-owner-1');
      assert.equal(input.custody.consentId, 'consent-1');
      assert.equal(input.custody.approvalId, 'approval-1');
      assert.equal(input.custody.workflowRef, request.taskId);
      return { ok: true, item: { itemId: 'vault-item-1', custody: input.custody } };
    }
  };
  const result = await attachTenderDocument({
    taskStore, approvalStore, consentStore, vaultStore,
    resolveDocumentMedia: async () => ({ ok: true, bytes: new Uint8Array([37, 80, 68, 70]), contentType: 'application/pdf' }),
    vaultOwnerId: 'vault-owner-1', ...request,
    consentId: 'consent-1', approvalId: 'approval-1', now: 1100
  });
  assert.equal(result.outcome, 'TENDER_DOCUMENT_ATTACHED');
  assert.equal(putCount, 1);
  const saved = taskStore.current();
  assert.equal(saved.status, 'PREPARED');
  assert.equal(saved.preparedActionRef.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(saved.preparedActionRef.bidPack.vaultDocuments[0].vaultItemId, 'vault-item-1');
});

test('does not resolve or store a document when exact consent is absent', async () => {
  const taskStore = makeTaskStore(task);
  const { approvalStore, consentStore } = await evidence();
  let resolved = false;
  const vaultStore = { async findBySourceEvent() { return null; }, async put() { throw new Error('must not write'); } };
  const result = await attachTenderDocument({
    taskStore, approvalStore, consentStore, vaultStore,
    resolveDocumentMedia: async () => { resolved = true; return { ok: true, bytes: new Uint8Array([1]), contentType: 'application/pdf' }; },
    vaultOwnerId: 'vault-owner-1', ...request,
    consentId: 'missing-consent', approvalId: 'approval-1', now: 1100
  });
  assert.equal(result.code, 'TENDER_DOCUMENT_CONSENT_INVALID');
  assert.equal(resolved, false);
  assert.deepEqual(taskStore.current(), task);
});

test('recovers a Vault write after approval was consumed without downloading twice', async () => {
  const taskStore = makeTaskStore(task);
  const { approvalStore, consentStore } = await evidence();
  const payloadHash = await buildTenderDocumentPayloadHash(request);
  const { consumeApproval } = await import('../src/core/policy/approvalManager.js');
  const consumed = await consumeApproval(approvalStore, {
    approvalId: 'approval-1', actorId: request.actorId, taskId: request.taskId,
    actionId: TENDER_DOCUMENT_ATTACHMENT_ACTION, targetRef: request.taskId,
    payloadHash, previewHash: payloadHash, stateVersion: task.version
  }, 1050);
  assert.equal(consumed.ok, true);
  const sourceEventKeyBytes = new Uint8Array(await crypto.subtle.digest(
    'SHA-256', new TextEncoder().encode('mrai-tender-document-v1|' + request.provider + '|' + request.eventId)
  ));
  const sourceEventKey = Array.from(sourceEventKeyBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
  let resolveCount = 0;
  const vaultStore = {
    async findBySourceEvent() {
      return { item: {
        itemId: 'vault-item-recovered',
        custody: {
          consentId: 'consent-1', approvalId: 'approval-1',
          workflowRef: request.taskId, purpose: TENDER_DOCUMENT_ATTACHMENT_PURPOSE
        }
      } };
    },
    async put() { throw new Error('existing Vault item must be reused'); }
  };
  const result = await attachTenderDocument({
    taskStore, approvalStore, consentStore, vaultStore,
    resolveDocumentMedia: async () => { resolveCount++; throw new Error('must not download'); },
    vaultOwnerId: 'vault-owner-1', ...request,
    consentId: 'consent-1', approvalId: 'approval-1', now: 1100
  });
  assert.equal(result.outcome, 'TENDER_DOCUMENT_ATTACHED');
  assert.equal(result.vaultItemId, 'vault-item-recovered');
  assert.equal(resolveCount, 0);
  assert.equal(taskStore.current().preparedActionRef.bidPack.vaultDocuments[0].sourceEventKey, sourceEventKey);
});

test('accepts the provider media resolver MIME contract and preserves its filename', async () => {
  const taskStore = makeTaskStore(task);
  const { approvalStore, consentStore } = await evidence();
  let savedInput;
  const vaultStore = {
    async findBySourceEvent() { return null; },
    async put(owner, input) {
      savedInput = input;
      return { ok: true, item: { itemId: 'vault-item-mime', custody: input.custody } };
    }
  };
  const result = await attachTenderDocument({
    taskStore, approvalStore, consentStore, vaultStore,
    resolveDocumentMedia: async () => ({
      ok: true, bytes: new Uint8Array([37, 80, 68, 70]),
      mimeType: 'application/pdf', fileName: 'provider-verified.pdf'
    }),
    vaultOwnerId: 'vault-owner-1', ...request,
    consentId: 'consent-1', approvalId: 'approval-1', now: 1100
  });
  assert.equal(result.outcome, 'TENDER_DOCUMENT_ATTACHED');
  assert.equal(savedInput.contentType, 'application/pdf');
  assert.equal(savedInput.fileName, 'provider-verified.pdf');
});
