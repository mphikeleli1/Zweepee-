/**
 * Deterministic CV builder. Uses ONLY facts the user has told us.
 * Never invents experience, skills, ID numbers, emails or download links.
 */
import { tidyQualification, polishPhrase, polishSentence } from '../lib/textPolish.js';
const clean = (v) => (typeof v === 'string' ? v.trim() : '');

export function hasJobProfile(userProfile) {
  return !!(userProfile && userProfile.jobProfile && Object.keys(userProfile.jobProfile).length);
}

export function buildCv({ name, phone, address, jobProfile = {}, seekerType, extras = {} }) {
  const jp = jobProfile || {};
  const lines = [];
  lines.push('📄 *CURRICULUM VITAE*', '───────────────', '');
  lines.push('👤 *PERSONAL DETAILS*');
  if (clean(name)) lines.push(`• *Name:* ${clean(name)}`);
  if (clean(phone)) lines.push(`• *Contact:* +${String(phone).replace(/\D/g, '')}`);
  const where = clean(jp.locationAndTransport) || clean(jp.salaryAndLocation) || clean(address);
  if (where) lines.push(`• *Location / transport:* ${where}`);
  lines.push('');

  if (clean(jp.intent)) { lines.push('🎯 *WORK SOUGHT*', `• ${polishPhrase(clean(jp.intent))}`, ''); }
  if (clean(jp.email)) lines.push(`• *Email:* ${clean(jp.email)}`);
  if (clean(jp.languages)) lines.push(`• *Languages:* ${clean(jp.languages)}`);
  if (clean(jp.workType)) lines.push(`• *Preferred work:* ${polishPhrase(clean(jp.workType))}`);

  const edu = [];
  if (clean(jp.highestEducation)) edu.push(`• *Highest education:* ${polishPhrase(clean(jp.highestEducation))}`);
  if (clean(jp.qualification)) edu.push(`• *Qualification:* ${tidyQualification(clean(jp.qualification))}`);
  if (edu.length) lines.push('🎓 *EDUCATION*', ...edu, '');

  if (seekerType === 'DRIVER' || clean(jp.licenseCode)) {
    lines.push('🚚 *DRIVING*');
    if (clean(jp.licenseCode)) lines.push(`• *Licence code:* ${clean(jp.licenseCode)}`);
    if (typeof jp.hasPdp === 'boolean') lines.push(`• *PDP:* ${jp.hasPdp ? 'Yes' : 'No'}`);
    lines.push('');
  }

  const avail = [];
  if (clean(jp.noticePeriod)) avail.push(`• *Available / notice:* ${polishPhrase(clean(jp.noticePeriod))}`);
  if (typeof jp.workWeekends === 'boolean') avail.push(`• *Weekends & public holidays:* ${jp.workWeekends ? 'Available' : 'Not available'}`);
  if (avail.length) lines.push('🗓️ *AVAILABILITY*', ...avail, '');

  if (clean(jp.interests)) lines.push('💡 *INTERESTS & ACTIVITIES*', `• ${clean(jp.interests)}`, '');
  if (clean(jp.story)) lines.push('📝 *ABOUT ME*', `• ${clean(jp.story)}`, '');
  if (clean(jp.salaryAndLocation) && clean(jp.story)) lines.push(`💰 *Salary / setup:* ${clean(jp.salaryAndLocation)}`, '');

  lines.push('🛠️ *WORK HISTORY & SKILLS*');
  const experience = clean(extras.experienceAndSkills) || clean(jp.experienceAndSkills);
  lines.push(experience ? polishSentence(experience) : '• Not provided yet');
  return lines.join('\n');
}

/** Recognise explicit candidate requests to receive their generated CV. */
export function isCvDeliveryCommand(value) {
  return /^(?:send|generate|resend|show|download)(?: me)? (?:my )?cv$|^(?:my cv|cv)$/i.test(String(value || '').trim());
}

/** Recognise a candidate rejecting the CV, including a short reply to the review prompt. */
export function isCvRejectionCommand(value) {
  return /^(?:cv\\s+)?(?:not\\s+approved|not\\s+approve|do not approve|don't approve)$/i.test(String(value || '').trim());
}

/** Prefer the dedicated resume namespace; fall back to the configured user KV namespace. */
export function getCvStorage(env) {
  return env?.RESUMES_KV || env?.USERS_KV || null;
}
