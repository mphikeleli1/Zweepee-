/**
 * Deterministic, ATS-readable CV content builder.
 * Only candidate-supplied facts are included. Commands and greetings are never CV data.
 */
import { tidyQualification, polishPhrase, polishSentence } from '../lib/textPolish.js';

const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const INVALID_ANSWER = /^(?:hi|hello|hey|hiya|howzit|good morning|good afternoon|good evening|resume(?: job search)?|continue(?: job search)?|find jobs?|not approved|cv not approved|yes|no|skip|none)$/i;
const isFact = value => !!clean(value) && !INVALID_ANSWER.test(clean(value)) &&
  !/^(?:what|which|tell me|please|send|show|find)\b/i.test(clean(value));

export function hasJobProfile(userProfile) {
  return !!(userProfile && userProfile.jobProfile && Object.keys(userProfile.jobProfile).length);
}

/** CVs are withheld until these two essential fields contain real candidate answers. */
export function getCvMissingFields(jobProfile = {}) {
  const jp = jobProfile || {};
  const missing = [];
  if (!isFact(jp.targetRole)) missing.push('targetRole');
  if (!isFact(jp.experienceAndSkills)) missing.push('experienceAndSkills');
  return missing;
}

export function buildCv({ name, phone, address, jobProfile = {}, seekerType, extras = {} }) {
  const jp = jobProfile || {};
  const role = isFact(jp.targetRole) ? polishPhrase(clean(jp.targetRole)) : '';
  const experience = isFact(extras.experienceAndSkills)
    ? clean(extras.experienceAndSkills)
    : isFact(jp.experienceAndSkills) ? clean(jp.experienceAndSkills) : '';
  const qualification = isFact(jp.qualification) ? tidyQualification(clean(jp.qualification))
    : isFact(jp.highestEducation) ? polishPhrase(clean(jp.highestEducation)) : '';
  const location = isFact(jp.locationAndTransport) ? clean(jp.locationAndTransport)
    : isFact(address) ? clean(address) : '';
  const lines = [
    clean(name) || 'Candidate',
    role || 'Professional Profile',
    ''
  ];

  const contact = [];
  if (isFact(phone)) contact.push('Phone: +' + String(phone).replace(/\D/g, ''));
  if (isFact(jp.email)) contact.push('Email: ' + clean(jp.email));
  if (location) contact.push('Location: ' + location);
  if (contact.length) lines.push('CONTACT DETAILS', ...contact, '');

  const summary = [];
  if (role) summary.push('Seeking opportunities as ' + role + '.');
  if (qualification) summary.push('Education: ' + qualification + '.');
  if (isFact(jp.workType)) summary.push('Preferred employment: ' + polishPhrase(clean(jp.workType)) + '.');
  if (summary.length) lines.push('PROFESSIONAL PROFILE', summary.join(' '), '');

  lines.push('WORK EXPERIENCE & SKILLS', experience ? polishSentence(experience) : 'Not provided yet', '');

  if (qualification) lines.push('EDUCATION', qualification, '');
  if (isFact(jp.languages)) lines.push('LANGUAGES', clean(jp.languages), '');
  const preferences = [];
  if (isFact(jp.workType)) preferences.push('Employment preference: ' + polishPhrase(clean(jp.workType)));
  if (isFact(jp.availability)) preferences.push('Availability: ' + clean(jp.availability));
  if (isFact(jp.salaryExpectation)) preferences.push('Salary expectation: ' + clean(jp.salaryExpectation));
  if (typeof jp.workWeekends === 'boolean') preferences.push('Weekends and public holidays: ' + (jp.workWeekends ? 'Available' : 'Not available'));
  if (preferences.length) lines.push('WORK PREFERENCES & AVAILABILITY', ...preferences, '');
  if ((seekerType === 'DRIVER' || isFact(jp.licenseCode)) && (isFact(jp.licenseCode) || typeof jp.hasPdp === 'boolean')) {
    const driving = [];
    if (isFact(jp.licenseCode)) driving.push('Licence code: ' + clean(jp.licenseCode));
    if (typeof jp.hasPdp === 'boolean') driving.push('Professional Driving Permit: ' + (jp.hasPdp ? 'Yes' : 'No'));
    lines.push('DRIVING DETAILS', ...driving, '');
  }
  if (isFact(jp.interests)) lines.push('INTERESTS & ACTIVITIES', clean(jp.interests), '');
  return lines.join('\n').trim();
}

/** Recognise explicit candidate requests to receive their generated CV. */
export function isCvDeliveryCommand(value) {
  return /^(?:send|generate|resend|show|download)(?: me)? (?:my )?cv$|^(?:my cv|cv)$/i.test(String(value || '').trim());
}

/** Recognise candidate rejection, including a short reply to the review prompt. */
export function isCvRejectionCommand(value) {
  return /^(?:cv\s+)?(?:not\s+approved|not\s+approve|do not approve|don't approve)$/i.test(String(value || '').trim());
}

/** Prefer the dedicated resume namespace; fall back to the configured user KV namespace. */
export function getCvStorage(env) {
  return env?.RESUMES_KV || env?.USERS_KV || null;
}
