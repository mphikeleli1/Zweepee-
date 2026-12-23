/**
 * Stable identity for the Worker's legacy WhatsApp journey context.
 * The validated Core envelope and a migrated Core journey must share these
 * exact identifiers so the same AI interpretation can cross the ownership cut.
 */
function hash(value) {
  let result = 2166136261;
  for (const char of String(value || '')) {
    result ^= char.codePointAt(0);
    result = Math.imul(result, 16777619);
  }
  return result >>> 0;
}

export function legacyWhatsAppJourneyIdentity({ type, step, question } = {}) {
  const journeyType = String(type || 'legacy-whatsapp-journey');
  const questionText = String(question || '').slice(0,600);
  const stepValue = String(step ?? 'current');
  return Object.freeze({
    journeyId:'legacy-'+hash(journeyType),
    questionId:journeyType+':'+hash(stepValue+'|'+questionText),
    stateVersion:Math.max(1,hash(journeyType+'|'+stepValue+'|'+questionText))
  });
}
