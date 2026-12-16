/**
 * Opaque completion proof issued only by trusted Core 2.0 execution paths.
 * A caller-supplied {kind, reference} object is not proof of provider success.
 */
const VERIFIED_COMPLETION_EVIDENCE = new WeakSet();

export function issueVerifiedCompletionEvidence({ kind, reference, taskId, executionId }) {
  if (!['provider_receipt', 'provider_lookup'].includes(kind) ||
      typeof reference !== 'string' || !reference.trim() ||
      typeof taskId !== 'string' || !taskId.trim() ||
      typeof executionId !== 'string' || !executionId.trim()) {
    throw new TypeError('INVALID_VERIFIED_COMPLETION_EVIDENCE');
  }
  const proof = Object.freeze({
    kind,
    reference: reference.trim(),
    taskId,
    executionId
  });
  VERIFIED_COMPLETION_EVIDENCE.add(proof);
  return proof;
}

export function isVerifiedCompletionEvidence(value, taskId) {
  return value !== null && typeof value === 'object' &&
    VERIFIED_COMPLETION_EVIDENCE.has(value) &&
    value.taskId === taskId;
}
