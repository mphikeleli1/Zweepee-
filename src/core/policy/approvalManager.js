/**
 * Immutable, action-specific, single-use approvals.
 * A generic affirmative message is not an approval credential.
 */

const isText = (value) => typeof value === 'string' && value.trim().length > 0 && value.length <= 512;
const isHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/i.test(value);
const fail = (code) => ({ ok: false, code });

export async function createApproval(store, input, now = Date.now()) {
  if (!store || typeof store.insert !== 'function') return fail('APPROVAL_STORE_UNAVAILABLE');
  if (!input || !isText(input.approvalId) || !isText(input.actorId) ||
      !isText(input.taskId) || !isText(input.actionId) || !isText(input.targetRef) ||
      !isHash(input.payloadHash) || !isHash(input.previewHash) ||
      !Number.isInteger(input.stateVersion) || input.stateVersion < 1 ||
      !Number.isSafeInteger(input.expiresAt) || input.expiresAt <= now) {
    return fail('INVALID_APPROVAL_REQUEST');
  }

  const record = {
    schemaVersion: 1,
    approvalId: input.approvalId,
    actorId: input.actorId,
    taskId: input.taskId,
    actionId: input.actionId,
    targetRef: input.targetRef,
    payloadHash: input.payloadHash.toLowerCase(),
    previewHash: input.previewHash.toLowerCase(),
    stateVersion: input.stateVersion,
    status: 'PENDING',
    version: 1,
    createdAt: now,
    expiresAt: input.expiresAt,
    consumedAt: null
  };

  try {
    const inserted = await store.insert(record);
    return inserted ? { ok: true, approval: record } : fail('APPROVAL_ALREADY_EXISTS');
  } catch (_) {
    return fail('APPROVAL_PERSISTENCE_FAILED');
  }
}

export async function getApproval(store, actorId, approvalId) {
  if (!store || typeof store.get !== 'function') return fail('APPROVAL_STORE_UNAVAILABLE');
  try {
    const approval = await store.get(actorId, approvalId);
    return approval ? { ok: true, approval } : fail('APPROVAL_NOT_FOUND');
  } catch (_) {
    return fail('APPROVAL_PERSISTENCE_FAILED');
  }
}

export async function consumeApproval(store, binding, now = Date.now()) {
  const found = await getApproval(store, binding?.actorId, binding?.approvalId);
  if (!found.ok) return found;
  const current = found.approval;
  if (current.status !== 'PENDING') return fail('APPROVAL_NOT_PENDING');

  const exactBinding =
    binding.taskId === current.taskId &&
    binding.actionId === current.actionId &&
    binding.targetRef === current.targetRef &&
    typeof binding.payloadHash === 'string' && binding.payloadHash.toLowerCase() === current.payloadHash &&
    typeof binding.previewHash === 'string' && binding.previewHash.toLowerCase() === current.previewHash &&
    binding.stateVersion === current.stateVersion;
  if (!exactBinding) return fail('APPROVAL_BINDING_MISMATCH');

  const expired = now >= current.expiresAt;
  const next = {
    ...current,
    status: expired ? 'EXPIRED' : 'CONSUMED',
    version: current.version + 1,
    consumedAt: expired ? null : now,
    updatedAt: now
  };
  try {
    const saved = await store.compareAndSwap(current.actorId, current.approvalId, current.version, next);
    if (!saved) return fail('APPROVAL_ALREADY_CONSUMED_OR_CONCURRENT');
    return expired ? fail('APPROVAL_EXPIRED') : { ok: true, approval: next };
  } catch (_) {
    return fail('APPROVAL_PERSISTENCE_FAILED');
  }
}

export async function revokeApproval(store, { actorId, approvalId }, now = Date.now()) {
  const found = await getApproval(store, actorId, approvalId);
  if (!found.ok) return found;
  const current = found.approval;
  if (current.status !== 'PENDING') return fail('APPROVAL_NOT_PENDING');
  const next = { ...current, status: 'REVOKED', version: current.version + 1, updatedAt: now };
  try {
    const saved = await store.compareAndSwap(actorId, approvalId, current.version, next);
    return saved ? { ok: true, approval: next } : fail('APPROVAL_ALREADY_CONSUMED_OR_CONCURRENT');
  } catch (_) {
    return fail('APPROVAL_PERSISTENCE_FAILED');
  }
}
