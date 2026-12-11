/**
 * Deterministic WhatsApp command matcher for starting or refreshing a job search.
 * Natural-language variants must reuse the saved candidate profile.
 */
export function isJobSearchCommand(value) {
  const command = String(value || '').trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ').toLowerCase();
  return /^(?:find me (?:a )?job|find jobs?|find me work|jobs|job seeker|looking for work|i(?:'m| am) looking for work|i need (?:a )?work|i need (?:a )?job|need work|help me find (?:a )?work|help me find (?:a )?job|start job search)$/i.test(command);
}
