/**
 * Shared rule for every message sent to a person.
 *
 * Keep internal system terms, codes and implementation details out of WhatsApp.
 * If a message cannot safely be made clear without changing its meaning, use a
 * short, honest fallback rather than exposing technical language or guessing.
 */
const INTERNAL_LANGUAGE = /\\b(?:adapter|allowlist|api|async|backend|binding|callback|capability|ciphertext|core\\s*2?\\.0|database|d1|deployment|dispatcher|envelope|idempotenc(?:y|e)|interpreter|json|migration|oauth|outbox|payload|provider webhook|runtime|schema|sentinel|token|webhook|worker|workflow state)\\b/i;

export const USER_FACING_LANGUAGE_INSTRUCTIONS = [
  'Speak like a friendly, patient human assistant.',
  'Use simple everyday words and short sentences. Avoid technical, legal or government jargon unless the person used that exact term; explain necessary official terms immediately in ordinary language.',
  'Ask one clear question at a time. Explain why you need information when that helps.',
  'Welcome questions at any point. If the person says they do not understand, explain the same point more simply and patiently; do not repeat the same wording.',
  'Accept natural answers, spelling mistakes, slang and South African language mixing. Never demand a memorised sentence for ordinary conversation.',
  'Never expose internal system names, codes, database details, technical failure labels or implementation steps.',
  'Be honest about what has and has not happened. Never claim something was submitted, booked, paid, saved or approved unless confirmed.',
  'Do not let friendly wording weaken identity checks, consent, permissions or action approvals.'
].join(' ');

export function enforceUserFacingLanguage(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return 'I’m sorry, I can’t explain that clearly right now. Nothing has been changed. Please try again, or ask me to explain it another way.';
  if (INTERNAL_LANGUAGE.test(text)) {
    return 'I’m sorry, I can’t explain that clearly right now. Nothing has been changed. Please try again, or ask me to explain it another way.';
  }
  return text;
}
