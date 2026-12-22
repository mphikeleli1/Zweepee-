/**
 * Canonical typed inbound envelope for Core 2.0.
 *
 * Transport adapters translate provider-specific payloads into this shape.
 * It deliberately carries references/metadata for media, never downloaded
 * binary content, credentials, or provider secrets. It does not interpret or
 * execute anything; the Core coordinator remains the only intent gate.
 */

const PROVIDERS = new Set(['GREEN_API', 'META_WEBHOOK']);
const TYPES = new Set(['TEXT', 'BUTTON', 'LOCATION', 'AUDIO', 'DOCUMENT', 'IMAGE']);
const INPUT_MODALITIES = new Set(['TEXT', 'VOICE_TRANSCRIPT']);

const fail = (code) => ({ ok: false, code });

function boundedString(value, max, { required = false } = {}) {
  if (value == null && !required) return null;
  if (typeof value !== 'string') return undefined;
  const result = value.trim();
  if ((!result && required) || result.length > max) return undefined;
  return result || null;
}

/**
 * Build a stable, provider-neutral event without losing provider identity.
 * content is a discriminated union. mediaRef must be an opaque storage/provider
 * reference; callers must not put access tokens or raw media bytes here.
 */
export function createCoreInboundEnvelope(input = {}) {
  const provider = boundedString(input.provider, 32, { required: true });
  const eventId = boundedString(input.eventId, 256, { required: true });
  const actorId = boundedString(input.actorId, 128, { required: true });
  if (!provider || !PROVIDERS.has(provider)) return fail('INBOUND_PROVIDER_INVALID');
  if (eventId === undefined || !eventId) return fail('INBOUND_EVENT_ID_INVALID');
  if (actorId === undefined || !actorId) return fail('INBOUND_ACTOR_ID_INVALID');

  const recipientPhone = boundedString(input.authenticatedRecipientPhone, 15);
  if (recipientPhone === undefined || (recipientPhone !== null && !/^\d{7,15}$/.test(recipientPhone))) return fail('INBOUND_AUTHENTICATED_RECIPIENT_INVALID');

  const inputModality = input.inputModality == null ? 'TEXT' : boundedString(input.inputModality, 32);
  if (!INPUT_MODALITIES.has(inputModality)) return fail('INBOUND_INPUT_MODALITY_INVALID');

  const receivedAt = Number(input.receivedAt);
  if (!Number.isSafeInteger(receivedAt) || receivedAt < 0) return fail('INBOUND_TIMESTAMP_INVALID');

  const content = input.content;
  if (!content || typeof content !== 'object' || Array.isArray(content) ||
      !TYPES.has(content.type)) return fail('INBOUND_CONTENT_TYPE_INVALID');

  let normalized;
  if (content.type === 'TEXT') {
    const text = boundedString(content.text, 10000, { required: true });
    if (text === undefined || !text) return fail('INBOUND_TEXT_INVALID');
    normalized = { type: 'TEXT', text };
  } else if (content.type === 'BUTTON') {
    const buttonId = boundedString(content.buttonId, 512, { required: true });
    const title = boundedString(content.title, 512);
    if (buttonId === undefined || !buttonId || title === undefined) return fail('INBOUND_BUTTON_INVALID');
    normalized = { type: 'BUTTON', buttonId, title };
  } else if (content.type === 'LOCATION') {
    const latitude = Number(content.latitude);
    const longitude = Number(content.longitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return fail('INBOUND_LOCATION_INVALID');
    }
    normalized = {
      type: 'LOCATION', latitude, longitude,
      name: boundedString(content.name, 256),
      address: boundedString(content.address, 1024)
    };
    if (normalized.name === undefined || normalized.address === undefined) return fail('INBOUND_LOCATION_INVALID');
  } else {
    const mediaRef = boundedString(content.mediaRef, 1024, { required: true });
    const mimeType = boundedString(content.mimeType, 128);
    const fileName = boundedString(content.fileName, 256);
    if (mediaRef === undefined || !mediaRef || mimeType === undefined || fileName === undefined) {
      return fail('INBOUND_MEDIA_REFERENCE_INVALID');
    }
    normalized = { type: content.type, mediaRef, mimeType, fileName };
    if (content.durationSeconds != null) {
      const duration = Number(content.durationSeconds);
      if (!Number.isFinite(duration) || duration < 0 || duration > 86400) return fail('INBOUND_MEDIA_DURATION_INVALID');
      normalized.durationSeconds = duration;
    }
  }

  const correlationId = boundedString(input.correlationId, 256);
  if (correlationId === undefined) return fail('INBOUND_CORRELATION_ID_INVALID');

  return {
    ok: true,
    value: Object.freeze({
      schemaVersion: '2.0',
      provider,
      eventId,
      actorId,
      authenticatedRecipientPhone: recipientPhone,
      receivedAt,
      inputModality,
      correlationId,
      content: Object.freeze(normalized)
    })
  };
}

/**
 * Translate the already-authenticated WhatsApp webhook fields currently
 * extracted by the Worker. Media must be stored/referenced before this call.
 * The original provider event ID is mandatory and is never regenerated.
 */
export function createWhatsAppCoreInboundEnvelope({
  provider, eventId, actorId, receivedAt = Date.now(),
  messageText = '', buttonPayload = null, location = null,
  mediaRef = null, mediaKind = null, mimeType = null, fileName = null,
  durationSeconds = null, correlationId = null, authenticatedRecipientPhone = null,
  inputModality = 'TEXT'
} = {}) {
  let content;
  if (buttonPayload) {
    content = { type: 'BUTTON', buttonId: buttonPayload };
  } else if (location) {
    content = {
      type: 'LOCATION',
      latitude: location.latitude,
      longitude: location.longitude,
      name: location.name || null,
      address: location.address || null
    };
  } else if (mediaRef) {
    const type = mediaKind === 'audio' ? 'AUDIO'
      : mediaKind === 'document' ? 'DOCUMENT'
      : mediaKind === 'image' ? 'IMAGE' : null;
    if (!type) return fail('INBOUND_MEDIA_KIND_UNSUPPORTED');
    content = { type, mediaRef, mimeType, fileName, durationSeconds };
  } else {
    content = { type: 'TEXT', text: messageText };
  }
  return createCoreInboundEnvelope({
    provider, eventId, actorId, receivedAt, correlationId, content, authenticatedRecipientPhone, inputModality
  });
}
