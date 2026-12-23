/**
 * Core-owned, task-bound tender document attachment.
 *
 * The caller must be a trusted structured-interaction adapter. It supplies
 * authenticated identity, the exact event, an already-created consent and
 * action approval, and a trusted Worker media resolver. This module never
 * infers consent from a document arriving or from free-form text.
 */
import { getTask, updatePreparedTaskMetadata } from '../tasks/taskManager.js';
import { getApproval, consumeApproval } from '../policy/approvalManager.js';
import { verifyConsent } from '../policy/consentEvidence.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const isText = (v, max = 512) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const PURPOSE = 'Save this document to the selected tender task';
const ACTION = 'tender.document.attach';

async function sha256(value) {
  const bytes = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}
function stable(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stable(value[key])).join(',') + '}';
}

export async function buildTenderDocumentPayloadHash({
  actorId, taskId, provider, eventId, mediaRef, mimeType = null, fileName = null
} = {}) {
  return sha256(stable({
    actorId, taskId, provider, eventId, mediaRef,
    mimeType: typeof mimeType === 'string' ? mimeType : null,
    fileName: typeof fileName === 'string' ? fileName : null
  }));
}

function validTenderTask(task, actorId, taskId) {
  return task?.actorId === actorId && task?.taskId === taskId &&
    task.status === 'PREPARED' &&
    task.capabilityId === 'procurement.public_tenders' &&
    task.intent === 'PUBLIC_TENDER_BID_PREPARATION' &&
    task.preparedActionRef?.kind === 'PUBLIC_TENDER_INTAKE' &&
    task.preparedActionRef?.sourceTaskId === taskId &&
    task.preparedActionRef?.submissionStatus === 'NOT_SUBMITTED';
}

export async function attachTenderDocument({
  taskStore, approvalStore, consentStore, vaultStore,
  resolveDocumentMedia, vaultOwnerId,
  actorId, taskId, provider, eventId, mediaRef, mimeType, fileName,
  consentId, approvalId, now = Date.now()
} = {}) {
  if (!taskStore || !approvalStore || !consentStore || !vaultStore ||
      typeof resolveDocumentMedia !== 'function' || !isText(vaultOwnerId) ||
      !isText(actorId) || !isText(taskId) || !['GREEN_API', 'META_WEBHOOK'].includes(provider) ||
      !isText(eventId, 256) || !isText(mediaRef, 1024) ||
      !isText(consentId, 180) || !isText(approvalId, 180) ||
      !Number.isSafeInteger(now)) return fail('TENDER_DOCUMENT_ATTACHMENT_INPUT_INVALID');

  const found = await getTask(taskStore, actorId, taskId);
  if (!found.ok) return fail('TENDER_TASK_NOT_AVAILABLE', { reason: found.code, retrySafe: true });
  const task = found.task;
  if (!validTenderTask(task, actorId, taskId)) return fail('TENDER_TASK_NOT_ATTACHABLE');

  const payloadHash = await buildTenderDocumentPayloadHash({
    actorId, taskId, provider, eventId, mediaRef, mimeType, fileName
  });
  const consent = await verifyConsent(consentStore, {
    consentId, actorId, taskId, actionId: ACTION, targetRef: taskId,
    payloadHash, purpose: PURPOSE
  }, now);
  if (!consent.ok) return fail('TENDER_DOCUMENT_CONSENT_INVALID', { reason: consent.code });

  const approvalResult = await getApproval(approvalStore, actorId, approvalId);
  if (!approvalResult.ok) return fail('TENDER_DOCUMENT_APPROVAL_INVALID', { reason: approvalResult.code });
  const approval = approvalResult.approval;
  const exactApproval = approval.taskId === taskId && approval.actionId === ACTION &&
    approval.targetRef === taskId && approval.payloadHash === payloadHash &&
    approval.previewHash === payloadHash && approval.stateVersion === task.version;
  if (!exactApproval || !['PENDING', 'CONSUMED'].includes(approval.status)) {
    return fail('TENDER_DOCUMENT_APPROVAL_BINDING_MISMATCH');
  }

  const sourceEventKey = await sha256('mrai-tender-document-v1|' + provider + '|' + eventId);
  let existing;
  try { existing = await vaultStore.findBySourceEvent(vaultOwnerId, sourceEventKey); }
  catch (_) { return fail('TENDER_VAULT_LOOKUP_FAILED', { retrySafe: true }); }

  let item = existing?.item || null;
  let newlyStored = false;
  if (item) {
    if (approval.status !== 'CONSUMED' || !Number.isSafeInteger(approval.consumedAt)) {
      return fail('TENDER_DOCUMENT_APPROVAL_RECOVERY_INVALID');
    }
    if (item.custody?.consentId !== consentId || item.custody?.approvalId !== approvalId ||
        item.custody?.workflowRef !== taskId || item.custody?.purpose !== PURPOSE) {
      return fail('TENDER_DOCUMENT_EVENT_CUSTODY_CONFLICT');
    }
  } else {
    let resolved;
    try {
      resolved = await resolveDocumentMedia({ provider, eventId, mediaRef, mimeType, fileName });
    } catch (_) { return fail('TENDER_DOCUMENT_MEDIA_RESOLUTION_FAILED', { retrySafe: true }); }
    // Provider resolvers expose their verified MIME as mimeType; Vault
    // adapters historically use contentType. Normalize both at this boundary.
    const resolvedContentType = typeof resolved?.contentType === 'string'
      ? resolved.contentType.trim().toLowerCase()
      : typeof resolved?.mimeType === 'string'
        ? resolved.mimeType.trim().toLowerCase() : '';
    if (!resolved?.ok || (!(resolved.bytes instanceof Uint8Array) && !(resolved.bytes instanceof ArrayBuffer)) ||
        !isText(resolvedContentType, 120)) {
      return fail('TENDER_DOCUMENT_MEDIA_UNAVAILABLE', { reason: resolved?.code || 'MEDIA_BYTES_UNAVAILABLE', retrySafe: true });
    }
    if (approval.status === 'PENDING') {
      const consumed = await consumeApproval(approvalStore, {
        approvalId, actorId, taskId, actionId: ACTION, targetRef: taskId,
        payloadHash, previewHash: payloadHash, stateVersion: task.version
      }, now);
      if (!consumed.ok) return fail('TENDER_DOCUMENT_APPROVAL_NOT_CONSUMED', { reason: consumed.code, retrySafe: true });
    } else if (!Number.isSafeInteger(approval.consumedAt)) {
      return fail('TENDER_DOCUMENT_APPROVAL_RECOVERY_INVALID');
    }
    const stored = await vaultStore.put(vaultOwnerId, {
      category: 'OTHER',
      fileName: typeof resolved.fileName === 'string' && resolved.fileName.trim()
        ? resolved.fileName.trim().slice(0, 180)
        : typeof fileName === 'string' && fileName.trim() ? fileName : 'tender-document',
      contentType: resolvedContentType,
      bytes: resolved.bytes,
      sourceEventKey,
      description: 'Document attached to a tender preparation task',
      custody: {
        purpose: PURPOSE, consentId, approvalId,
        workflowRef: taskId, provider
      }
    });
    if (!stored?.ok) return fail('TENDER_DOCUMENT_VAULT_WRITE_FAILED', { reason: stored?.code || 'VAULT_WRITE_FAILED', retrySafe: true });
    item = stored.item;
    newlyStored = stored.replayed !== true;
  }

  const current = await getTask(taskStore, actorId, taskId);
  if (!current.ok || !validTenderTask(current.task, actorId, taskId)) {
    if (newlyStored && item?.itemId) {
      try { await vaultStore.delete(vaultOwnerId, item.itemId); } catch (_) {}
    }
    return fail('TENDER_DOCUMENT_TASK_NOT_ATTACHABLE');
  }
  const refs = Array.isArray(current.task.preparedActionRef.bidPack?.vaultDocuments)
    ? current.task.preparedActionRef.bidPack.vaultDocuments : [];
  if (refs.some((ref) => ref?.vaultItemId === item.itemId)) {
    return { ok: true, outcome: 'TENDER_DOCUMENT_ALREADY_ATTACHED', vaultItemId: item.itemId, replayed: true };
  }
  const updated = await updatePreparedTaskMetadata(taskStore, {
    actorId, taskId, expectedVersion: current.task.version,
    expectedCapabilityId: 'procurement.public_tenders',
    expectedIntent: 'PUBLIC_TENDER_BID_PREPARATION',
    expectedKind: 'PUBLIC_TENDER_INTAKE',
    update: (record) => ({
      ...record,
      bidPack: {
        ...(record.bidPack || {}),
        vaultDocuments: [...refs, {
          vaultItemId: item.itemId,
          linkedAt: now,
          storage: 'ENCRYPTED_MRAI_VAULT',
          sourceEventKey
        }]
      }
    })
  }, now);
  if (!updated.ok) {
    if (newlyStored && updated.code === 'PREPARED_TASK_METADATA_SCOPE_MISMATCH' && item?.itemId) {
      try { await vaultStore.delete(vaultOwnerId, item.itemId); } catch (_) {}
      return fail('TENDER_DOCUMENT_TASK_NOT_ATTACHABLE', { reason: updated.code });
    }
    return fail('TENDER_DOCUMENT_TASK_LINK_PENDING', {
      reason: updated.code,
      retrySafe: ['TASK_VERSION_CONFLICT', 'TASK_PERSISTENCE_FAILED'].includes(updated.code)
    });
  }
  return {
    ok: true, outcome: 'TENDER_DOCUMENT_ATTACHED',
    taskId, vaultItemId: item.itemId, replayed: existing != null
  };
}

export const TENDER_DOCUMENT_ATTACHMENT_ACTION = ACTION;
export const TENDER_DOCUMENT_ATTACHMENT_PURPOSE = PURPOSE;
