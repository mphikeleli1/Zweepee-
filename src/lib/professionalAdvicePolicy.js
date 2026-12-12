export const PROFESSIONAL_ADVICE_BLOCK_MESSAGE =
  'I cannot provide advice, recommendations or professional judgements. I can help you locate the appropriate qualified professional, licensed provider or responsible authority, and prepare your facts, documents and questions for them. Tell me the relevant service area and your location. If someone is in immediate danger or needs urgent assistance, contact local emergency services now.';

export function isProfessionalAdviceRequest(interpretationEnvelope) {
  return Array.isArray(interpretationEnvelope?.tasks) &&
    interpretationEnvelope.tasks.some(task => task?.intent === 'PROFESSIONAL_ADVICE');
}
