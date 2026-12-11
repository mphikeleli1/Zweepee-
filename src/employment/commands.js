/**
 * Deterministic WhatsApp command matcher for starting or refreshing a job search.
 * Keep singular and plural forms equivalent so a saved candidate profile is reused.
 */
export function isJobSearchCommand(value) {
  return /^(?:find me (?:a )?job|find jobs?|jobs|job seeker|looking for work|help me find work|start job search)$/i.test(String(value || '').trim());
}
