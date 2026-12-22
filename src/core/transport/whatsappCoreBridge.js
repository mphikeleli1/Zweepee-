/**
 * Authenticated WhatsApp-to-Core 2.0 boundary.
 *
 * The Worker remains responsible for provider authentication, durable
 * transport deduplication, sender fencing, media storage and outbound
 * delivery. This bridge performs no legacy routing and has no fallback.
 */
import { createWhatsAppCoreInboundEnvelope } from './inboundEnvelope.js';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

export function createWhatsAppCoreBridge({ runtime, assertWriteOwnership } = {}) {
  if (!runtime || typeof runtime.coordinateInboundEnvelope !== 'function') {
    throw new TypeError('A Core 2.0 runtime with coordinateInboundEnvelope() is required');
  }
  if (assertWriteOwnership != null && typeof assertWriteOwnership !== 'function') {
    throw new TypeError('assertWriteOwnership must be a function');
  }

  return Object.freeze({
    async handle({
      provider,
      eventId,
      actorId,
      receivedAt = Date.now(),
      messageText = '',
      buttonPayload = null,
      location = null,
      mediaRef = null,
      mediaKind = null,
      mimeType = null,
      fileName = null,
      durationSeconds = null,
      inputModality = 'TEXT',
      correlationId = null,
      validatedInterpretation = null,
      workerClaimToken = null,
      authenticatedRecipientPhone = null,
      now
    } = {}) {
      const built = createWhatsAppCoreInboundEnvelope({
        provider, eventId, actorId, receivedAt,
        messageText, buttonPayload, location, mediaRef,
        mediaKind, mimeType, fileName, durationSeconds, correlationId, authenticatedRecipientPhone, inputModality
      });
      if (!built.ok) return built;

      // Verify the current sender fencing token immediately before Core can
      // mutate durable journey/task state. Never fall back to the old engine.
      if (assertWriteOwnership) {
        try {
          await assertWriteOwnership();
        } catch (_) {
          return fail('WHATSAPP_SENDER_OWNERSHIP_LOST', { retrySafe: true });
        }
      }

      try {
        return await runtime.coordinateInboundEnvelope({
          envelope: built.value,
          ...(validatedInterpretation !== null ? { validatedInterpretation } : {}),
          ...(typeof workerClaimToken === 'string' ? { workerClaimToken } : {}),
          ...(typeof now === 'function' ? { now } : {})
        });
      } catch (_) {
        return fail('CORE_V2_INBOUND_FAILED', { retrySafe: true });
      }
    }
  });
}
