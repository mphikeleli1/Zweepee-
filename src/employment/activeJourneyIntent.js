export function classifyActiveJourneyMessage(interpretation) {
  if (!interpretation || !Array.isArray(interpretation.tasks)) return 'UNCLASSIFIED';
  const tasks = interpretation.tasks.filter(task => Number(task?.confidence || 0) >= 0.6);
  const hasSeparateTask = tasks.some(task => !['OTHER', 'SMALL_TALK_GREETING'].includes(task.intent));
  if (hasSeparateTask) return 'INTERRUPT';
  const response = interpretation.active_journey_response || {};
  if (response.is_answer === true && tasks.length === 0) return 'ANSWER';
  if (response.is_help_request === true && response.is_answer !== true && tasks.length === 0) return 'HELP';
  return 'CLARIFY';
}
