/**
 * Typed non-text inbound event boundary for Core 2.0.
 *
 * TEXT remains on the universal AI interpretation path. Provider-native
 * BUTTON/LOCATION/AUDIO/DOCUMENT/IMAGE events must be handled by an explicitly
 * registered deterministic modality adapter; they are never flattened into
 * text or passed to the language model as if they were text.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

async function sha256(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const TYPES = new Set(['BUTTON', 'LOCATION', 'AUDIO', 'DOCUMENT', 'IMAGE']);
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);

export async function coordinateTypedInboundEvent({
  envelope,
  eventStore,
  modalityAdapters = {},
  adapterContext = {},
  workerClaimToken = null,
  now = () => Date.now()
} = {}) {
  if (!envelope || envelope.schemaVersion !== '2.0' ||
      !PROVIDERS.has(envelope.provider) ||
      typeof envelope.eventId !== 'string' || !envelope.eventId ||
      typeof envelope.actorId !== 'string' || !envelope.actorId ||
      !Number.isSafeInteger(envelope.receivedAt) || envelope.receivedAt < 0 ||
      !envelope.content || !TYPES.has(envelope.content.type)) {
    return fail('INVALID_TYPED_INBOUND_ENVELOPE');
  }
  if (typeof workerClaimToken !== 'string' || workerClaimToken.length < 16 || workerClaimToken.length > 256) {
    return fail('WORKER_INBOUND_CLAIM_REQUIRED', { retrySafe: true });
  }
  const adapter = modalityAdapters[envelope.content.type];
  if (!adapter || typeof adapter.handle !== 'function' ||
      typeof adapter.reconcile !== 'function') {
    return fail('INBOUND_MODALITY_ADAPTER_UNAVAILABLE', {
      contentType: envelope.content.type,
      retrySafe: false
    });
  }
  if (!eventStore || typeof eventStore.claim !== 'function' ||
      typeof eventStore.complete !== 'function' ||
      typeof eventStore.markRecoveryRequired !== 'function') {
    return fail('INBOUND_EVENT_STORE_REQUIRED');
  }

  const { provider, eventId, actorId, receivedAt } = envelope;
  const message = '[typed:' + envelope.content.type + ']';
  const messageHash = await sha256(envelope);
  const claimed = await eventStore.claim({
    provider, eventId, actorId, messageHash, workerClaimToken, message,
    payload: envelope, eventTimestamp: receivedAt, now: now()
  });
  if (!claimed?.ok) return claimed || fail('INBOUND_EVENT_CLAIM_FAILED');

  if (claimed.replay) {
    if (!claimed.recoveryRequired) return { ...claimed.result, replayed: true };
    if (typeof eventStore.reclaimRecovery !== 'function') {
      return fail('INBOUND_EVENT_RECOVERY_CLAIM_UNAVAILABLE', { retrySafe: true });
    }
    const reclaimed = await eventStore.reclaimRecovery({
      provider, eventId, actorId, messageHash,
      previousResult: claimed.result, now: now()
    });
    if (!reclaimed?.ok || reclaimed.claimed !== true || typeof reclaimed.token !== 'string') {
      return fail('INBOUND_EVENT_RECOVERY_NOT_CLAIMED', { retrySafe: true });
    }
    let recovered;
    try {
      recovered = await adapter.reconcile({
        ...adapterContext, envelope, actorId, provider, eventId,
        previousResult: reclaimed.previousResult, now: now()
      });
    } catch (_) {
      recovered = fail('INBOUND_MODALITY_RECONCILIATION_FAILED', { retrySafe: true });
    }
    const pending = recovered?.retrySafe === true;
    const saved = pending
      ? await eventStore.markRecoveryRequired({ provider, eventId, actorId, messageHash, token: reclaimed.token, result: recovered, now: now() })
      : await eventStore.complete({ provider, eventId, actorId, messageHash, token: reclaimed.token, result: recovered || fail('INBOUND_MODALITY_RECONCILIATION_FAILED'), now: now() });
    return saved?.ok ? { ...recovered, recovered: true } : fail('INBOUND_EVENT_RESULT_PERSISTENCE_PENDING', { retrySafe: true });
  }

  if (claimed.recovery === true) {
    if (claimed.claimed !== true || typeof claimed.token !== 'string' ||
        claimed.token.length < 16 || claimed.token.length > 256 ||
        !claimed.previousResult || typeof claimed.previousResult !== 'object' ||
        Array.isArray(claimed.previousResult)) {
      return fail('INBOUND_EVENT_RECOVERY_CLAIM_INVALID', { retrySafe: true });
    }
    let recovered;
    try {
      recovered = await adapter.reconcile({
        ...adapterContext, envelope, actorId, provider, eventId,
        previousResult: claimed.previousResult, now: now()
      });
    } catch (_) {
      recovered = fail('INBOUND_MODALITY_RECONCILIATION_FAILED', { retrySafe: true });
    }
    const pending = recovered?.retrySafe === true;
    const saved = pending
      ? await eventStore.markRecoveryRequired({ provider, eventId, actorId, messageHash, token: claimed.token, result: recovered, now: now() })
      : await eventStore.complete({ provider, eventId, actorId, messageHash, token: claimed.token, result: recovered || fail('INBOUND_MODALITY_RECONCILIATION_FAILED'), now: now() });
    return saved?.ok ? { ...recovered, recovered: true } : fail('INBOUND_EVENT_RESULT_PERSISTENCE_PENDING', { retrySafe: true });
  }
  if (claimed.claimed !== true || typeof claimed.token !== 'string') {
    return fail('INBOUND_EVENT_CLAIM_INVALID');
  }

  let result;
  try {
    result = await adapter.handle({
      ...adapterContext, envelope, actorId, provider, eventId, now: now()
    });
  } catch (_) {
    result = fail('INBOUND_MODALITY_HANDLER_FAILED', { retrySafe: true });
  }
  const pending = result?.retrySafe === true;
  const saved = pending
    ? await eventStore.markRecoveryRequired({ provider, eventId, actorId, messageHash, token: claimed.token, result, now: now() })
    : await eventStore.complete({ provider, eventId, actorId, messageHash, token: claimed.token, result: result || fail('INBOUND_MODALITY_HANDLER_NO_RESULT'), now: now() });
  return saved?.ok ? result : fail('INBOUND_EVENT_RESULT_PERSISTENCE_PENDING', { retrySafe: true });
}
