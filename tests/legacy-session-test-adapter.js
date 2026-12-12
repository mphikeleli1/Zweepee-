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
    const rawText = String(incomingText);
    const normalised = rawText.trim().toLowerCase();
    const pendingUniversal = this.session?.pendingUniversalExecution;
    const pendingSubmission = this.session?.pendingAgentExecution;
    const pendingSentinelTestApproval = this.session?.offer;
    const universalAnswer = pendingUniversal && /^(yes|approve|send it|no|cancel|stop)[.! ]*$/i.test(rawText)
      ? (/^(yes|approve|send it)[.! ]*$/i.test(rawText) ? 'yes' : 'no')
      : '';
    const submissionAnswer = pendingSubmission && /^(submit|cancel)[.! ]*$/i.test(rawText)
      ? normalised.replace(/[.! ]+$/g, '')
      : '';
    const sentinelAnswer = pendingSentinelTestApproval && /^(yes|y|yes send|yes please|confirm|approve|send it|no|n|nope|cancel|stop|don't send|do not send)[.! ]*$/i.test(rawText)
      ? (/^(yes|y|yes send|yes please|confirm|approve|send it)[.! ]*$/i.test(rawText) ? 'yes' : 'no')
      : '';
    const answerValue = universalAnswer || submissionAnswer || sentinelAnswer;
    const built = createInterpretationEnvelope({
      interpretationResult: {
        ok: true,
        interpretation: {
          tasks: [],
          active_journey_response: answerValue
            ? { is_answer: true, evidence: rawText, answer_value: answerValue }
            : { is_answer: false, evidence: '', answer_value: '' }
        }
      },
      messageId,
      actorId: waId,
      rawText,
      allowedIntents: INTENT_WHITELIST
    });
    interpretationEnvelope = built.ok ? built.envelope : null;
    expectedMessageId = messageId;
  }
  return original.call(this, waId, incomingText, buttonPayload, locationObj, interpretationEnvelope, expectedMessageId);
};
