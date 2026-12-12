// Test-only adapter for legacy WhatsApp handler integration tests.
 // These tests exercise deterministic downstream handlers, not the AI model.
 // Supply a valid neutral interpretation envelope so the production fail-closed
 // contract is not bypassed. Dedicated routing tests must supply explicit intents.
import { WhatsAppSessionEngine } from '../src/whatsapp/sessionEngine.js';
import { INTENT_WHITELIST } from '../src/intentLayer.js';
import { createInterpretationEnvelope, createStateVersion, buildJourneyStateSnapshot, buildActiveJourneyContext } from '../src/lib/interpretationEnvelope.js';

const original = WhatsAppSessionEngine.prototype.handleIncomingMessage;
let sequence = 0;
WhatsAppSessionEngine.prototype.handleIncomingMessage = async function(
  waId, incomingText, buttonPayload = null, locationObj = null,
  interpretationEnvelope = null, expectedMessageId = null
) {
  if (!buttonPayload && !locationObj && !interpretationEnvelope && typeof this.aiInterpreter !== 'function' && String(incomingText || '').trim()) {
    const messageId = `test-neutral:${++sequence}`;
    const session = await this.getSession(waId);
    const employment = await this.jobOnboardingEngine?.getOnboardingState?.(waId) || null;
    const stateVersion = await createStateVersion(buildJourneyStateSnapshot(session || {}, employment));
    const activeJourney = buildActiveJourneyContext(session || {}, employment);
    const activeJourneyResponse = activeJourney ? { is_answer: true, evidence: String(incomingText), answer_value: activeJourney.answerContract?.type === 'choice' ? (activeJourney.answerContract.values.includes(String(incomingText).trim().toLowerCase()) ? String(incomingText).trim().toLowerCase() : activeJourney.answerContract.values[0]) : String(incomingText) } : { is_answer: false, evidence: '', answer_value: '' };
    const built = createInterpretationEnvelope({
      interpretationResult: { ok: true, interpretation: { tasks: [], active_journey_response: activeJourneyResponse } },
      messageId,
      actorId: waId,
      rawText: String(incomingText),
      stateVersion,
      activeJourneyType: activeJourney?.type || null,
      allowedIntents: INTENT_WHITELIST
    });
    interpretationEnvelope = built.ok ? built.envelope : null;
    expectedMessageId = messageId;
  }
  return await original.call(this, waId, incomingText, buttonPayload, locationObj, interpretationEnvelope, expectedMessageId);
};
