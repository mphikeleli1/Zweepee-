// Test-only adapter for legacy WhatsApp handler integration tests.
 // These tests exercise deterministic downstream handlers, not the AI model.
 // Supply a valid neutral interpretation envelope so the production fail-closed
 // contract is not bypassed. Dedicated routing tests must supply explicit intents.
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { INTENT_WHITELIST } from '../src/intentLayer.js';
import { createInterpretationEnvelope } from '../src/lib/interpretationEnvelope.js';

const original = WhatsAppSessionEngine.prototype.handleIncomingMessage;
let sequence = 0;
WhatsAppSessionEngine.prototype.handleIncomingMessage = function(
  waId, incomingText, buttonPayload = null, locationObj = null,
  interpretationEnvelope = null, expectedMessageId = null
) {
  if (!buttonPayload && !locationObj && !interpretationEnvelope && String(incomingText || '').trim()) {
    const messageId = `test-neutral:${++sequence}`;
    const built = createInterpretationEnvelope({
      interpretationResult: { ok: true, interpretation: { tasks: [] } },
      messageId,
      actorId: waId,
      rawText: String(incomingText),
      allowedIntents: INTENT_WHITELIST
    });
    interpretationEnvelope = built.ok ? built.envelope : null;
    expectedMessageId = messageId;
  }
  return original.call(this, waId, incomingText, buttonPayload, locationObj, interpretationEnvelope, expectedMessageId);
};
