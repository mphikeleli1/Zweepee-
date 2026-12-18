/**
 * Typed non-text inbound event boundary for Core 2.0.
 *
 * TEXT remains on the universal AI interpretation path. Provider-native
 * BUTTON/LOCATION/AUDIO/DOCUMENT/IMAGE/VIDEO/STICKER events must be handled by an explicitly
 * registered deterministic modality adapter; they are never flattened into
 * text or passed to the language model as if they were text.
 */
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

async function sha256(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const TYPES = new Set(['BUTTON', 'LOCATION', 'AUDIO', 'DOCUMENT', 'IMAGE', 'VIDEO', 'STICKER']);
const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);

export async function coordinateTypedInboundEvent({
  envelope,
  eventStore,
  modalityAdapters = {},
  adapterContext = {},
  env,
  interpretInbound,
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
  const adapter = modalityAdapters[envelope.content.type];
  if (!adapter || typeof adapter.interpret !== 'function' ||
      typeof adapter.handle !== 'function' ||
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
    provider, eventId, actorId, messageHash, message,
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
    const recovered = await adapter.reconcile({
      ...adapterContext, envelope, actorId, provider, eventId,
      previousResult: reclaimed.previousResult, now: now()
    });
    const pending = recovered?.retrySafe === true;
    const saved = pending
      ? await eventStore.markRecoveryRequired({ provider, eventId, actorId, messageHash, token: reclaimed.token, result: recovered, now: now() })
      : await eventStore.complete({ provider, eventId, actorId, messageHash, token: reclaimed.token, result: recovered || fail('INBOUND_MODALITY_RECONCILIATION_FAILED'), now: now() });
    return saved?.ok ? { ...recovered, recovered: true } : fail('INBOUND_EVENT_RESULT_PERSISTENCE_PENDING', { retrySafe: true });
  }

  if (claimed.recovery === true) {
    const recovered = await adapter.reconcile({
      ...adapterContext, envelope, actorId, provider, eventId,
      previousResult: claimed.previousResult, now: now()
    });
    const pending = recovered?.retrySafe === true;
    const saved = pending
      ? await eventStore.markRecoveryRequired({ provider, eventId, actorId, messageHash, token: claimed.token, result: recovered, now: now() })
      : await eventStore.complete({ provider, eventId, actorId, messageHash, token: claimed.token, result: recovered || fail('INBOUND_MODALITY_RECONCILIATION_FAILED'), now: now() });
    return saved?.ok ? { ...recovered, recovered: true } : fail('INBOUND_EVENT_RESULT_PERSISTENCE_PENDING', { retrySafe: true });
  }
  if (claimed.claimed !== true || typeof claimed.token !== 'string') {
    return fail('INBOUND_EVENT_CLAIM_INVALID');
  }
  const defer = async (code) => {
    // No modality handler has run yet. Persist this safe failure as completed:
    // duplicate provider deliveries must replay it, not reinterpret the same event.
    const result = fail(code, { retrySafe: false });
    const saved = await eventStore.complete({
      provider, eventId, actorId, messageHash, token: claimed.token, result, now: now()
    });
    return saved?.ok ? result : fail('INBOUND_EVENT_RESULT_PERSISTENCE_PENDING', { retrySafe: true });
  };

  if (typeof interpretInbound !== 'function' || !env?.AI || typeof env.AI.run !== 'function') {
    return await defer('CORE_INTERPRETER_UNAVAILABLE');
  }

  // A modality adapter may transcribe audio, extract document/image text or
  // resolve a button/location against its owning journey. It may only prepare
  // interpretation input here; it must not execute or mutate anything.
  let prepared;
  try {
    prepared = await adapter.interpret({
      ...adapterContext, envelope, actorId: envelope.actorId,
      provider: envelope.provider, eventId: envelope.eventId, now: now()
    });
  } catch (_) {
    return await defer('INBOUND_MODALITY_INTERPRETATION_PREPARATION_FAILED');
  }
  if (!prepared?.ok || typeof prepared.message !== 'string' || !prepared.message.trim()) {
    return await defer(prepared?.code || 'INBOUND_MODALITY_INTERPRETATION_INPUT_INVALID');
  }

  // Resolve the exact active Core journey before interpretation so a button,
  // location, transcript or extracted document is understood as a continuation
  // when appropriate—not as an unrelated fresh request.
  let interpretationContext = prepared.context && typeof prepared.context === 'object'
    ? { ...prepared.context } : {};
  const journeyStore = adapterContext.journeyStore;
  if (journeyStore && typeof journeyStore.listByActor === 'function') {
    let journeys;
    try {
      journeys = await journeyStore.listByActor(envelope.actorId);
    } catch (_) {
      return await defer('JOURNEY_PERSISTENCE_FAILED');
    }
    const active = journeys.filter((journey) => journey.status === 'ACTIVE');
    if (active.length > 0) {
      const resolveAnswerSchema = adapterContext.resolveAnswerSchema;
      if (typeof resolveAnswerSchema !== 'function') return await defer('ACTIVE_ANSWER_SCHEMA_RESOLVER_REQUIRED');
      const candidates = [];
      for (const journey of active) {
        let answerSchema;
        try { answerSchema = resolveAnswerSchema(journey); }
        catch (_) { return await defer('ACTIVE_ANSWER_SCHEMA_UNAVAILABLE'); }
        if (!answerSchema || typeof answerSchema.validate !== 'function') {
          return await defer('ACTIVE_ANSWER_SCHEMA_UNAVAILABLE');
        }
        if (!journey.currentQuestion?.questionId || !journey.currentQuestion?.text ||
            !journey.currentQuestion?.answerContract) {
          return await defer('ACTIVE_JOURNEY_QUESTION_INVALID');
        }
        candidates.push({
          journeyId: journey.journeyId,
          questionId: journey.currentQuestion.questionId,
          stateVersion: journey.version,
          capability: journey.capability,
          question: journey.currentQuestion.text,
          answerContract: journey.currentQuestion.answerContract,
          answerSchema
        });
      }
      if (candidates.length === 1) {
        interpretationContext.activeJourney = candidates[0];
      } else {
        interpretationContext.activeJourneys = candidates;
      }
    }
  }

  // Every typed event goes through the same validated Core interpreter as
  // text. A failed or ambiguous interpretation never reaches handle().
  let interpretation;
  try {
    interpretation = await interpretInbound(env, prepared.message, interpretationContext);
  } catch (_) {
    return await defer('CORE_INTERPRETATION_FAILED_CLOSED');
  }
  if (!interpretation?.ok || !interpretation.value) {
    return await defer(interpretation?.code || 'CORE_INTERPRETATION_FAILED_CLOSED');
  }
  let result;
  try {
    result = await adapter.handle({
      ...adapterContext, envelope, interpretation: interpretation.value,
      preparedInput: prepared, actorId, provider, eventId, now: now()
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
