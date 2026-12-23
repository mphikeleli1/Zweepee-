/**
 * Explicit, durable consent evidence, separate from action approvals.
 * A consent is valid only for its exact actor/task/action/target/payload/purpose.
 */
const fail = (code) => ({ ok: false, code });
const isText = (v, max = 512) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const isHash = (v) => typeof v === 'string' && /^[a-f0-9]{64}$/i.test(v);

export async function recordConsent(store, input, now = Date.now()) {
  if (!store || typeof store.insert !== 'function') return fail('CONSENT_STORE_UNAVAILABLE');
  if (!input || !isText(input.consentId, 180) || !isText(input.actorId) ||
      !isText(input.taskId) || !isText(input.actionId) || !isText(input.targetRef) ||
      !isHash(input.payloadHash) || !isText(input.purpose, 96) ||
      input.confirmationSource !== 'EXACT_INTERACTIVE_CONSENT' ||
      !Number.isSafeInteger(input.expiresAt) || input.expiresAt <= now) {
    return fail('INVALID_CONSENT_REQUEST');
  }
  const record = {
    schemaVersion: 1, consentId: input.consentId, actorId: input.actorId,
    taskId: input.taskId, actionId: input.actionId, targetRef: input.targetRef,
    payloadHash: input.payloadHash.toLowerCase(), purpose: input.purpose.trim(),
    status: 'ACTIVE', version: 1, createdAt: now, updatedAt: now,
    expiresAt: input.expiresAt, revokedAt: null
  };
  try {
    return await store.insert(record)
      ? { ok: true, consent: record }
      : fail('CONSENT_ALREADY_EXISTS');
  } catch (_) { return fail('CONSENT_PERSISTENCE_FAILED'); }
}

export async function getConsent(store, actorId, consentId) {
  if (!store || typeof store.get !== 'function') return fail('CONSENT_STORE_UNAVAILABLE');
  try {
    const consent = await store.get(actorId, consentId);
    return consent ? { ok: true, consent } : fail('CONSENT_NOT_FOUND');
  } catch (_) { return fail('CONSENT_PERSISTENCE_FAILED'); }
}

export async function verifyConsent(store, binding, now = Date.now()) {
  if (!binding || !isText(binding.actorId) || !isText(binding.consentId, 180) ||
      !isText(binding.taskId) || !isText(binding.actionId) || !isText(binding.targetRef) ||
      !isHash(binding.payloadHash) || !isText(binding.purpose, 96)) {
    return fail('INVALID_CONSENT_BINDING');
  }
  const found = await getConsent(store, binding.actorId, binding.consentId);
  if (!found.ok) return found;
  const c = found.consent;
  if (c.status !== 'ACTIVE') return fail('CONSENT_NOT_ACTIVE');
  if (now >= c.expiresAt) return fail('CONSENT_EXPIRED');
  if (c.actorId !== binding.actorId || c.taskId !== binding.taskId ||
      c.actionId !== binding.actionId || c.targetRef !== binding.targetRef ||
      c.payloadHash !== binding.payloadHash.toLowerCase() || c.purpose !== binding.purpose) {
    return fail('CONSENT_BINDING_MISMATCH');
  }
  return { ok: true, consent: c };
}

export async function revokeConsent(store, { actorId, consentId }, now = Date.now()) {
  const found = await getConsent(store, actorId, consentId);
  if (!found.ok) return found;
  const current = found.consent;
  if (current.status !== 'ACTIVE') return fail('CONSENT_NOT_ACTIVE');
  const next = { ...current, status: 'REVOKED', version: current.version + 1,
    updatedAt: now, revokedAt: now };
  try {
    return await store.compareAndSwap(actorId, consentId, current.version, next)
      ? { ok: true, consent: next }
      : fail('CONSENT_CONCURRENT_UPDATE');
  } catch (_) { return fail('CONSENT_PERSISTENCE_FAILED'); }
}
