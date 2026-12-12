export const PROFESSIONAL_ADVICE_BLOCK_MESSAGE =
  'I cannot provide advice, recommendations or professional judgements. I can help you locate the appropriate qualified professional, licensed provider or responsible authority, and prepare your facts, documents and questions for them. Tell me the relevant service area and your location. If someone is in immediate danger or needs urgent assistance, contact local emergency services now.';

export function isProfessionalAdviceRequest(interpretation) {
  const tasks = [
    ...(Array.isArray(interpretation?.tasks) ? interpretation.tasks : []),
    ...(Array.isArray(interpretation?.interpretation?.tasks) ? interpretation.interpretation.tasks : [])
  ];
  return tasks.some(task =>
    String(task?.intent || '').trim().toUpperCase() === 'PROFESSIONAL_ADVICE'
  );
}
