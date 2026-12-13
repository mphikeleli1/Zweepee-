/**
 * Deterministic, ATS-readable CV content builder.
 * Candidate language is professionally edited without inventing facts.
 */
import { tidyQualification, polishPhrase, polishSentence } from '../lib/textPolish.js';

const clean = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
const INVALID_ANSWER = /^(?:hi|hello|hey|hiya|howzit|good morning|good afternoon|good evening|resume(?: job search)?|continue(?: job search)?|find jobs?|not approved|cv not approved|yes|no|skip|none)$/i;
const isFact = value => !!clean(value) && !INVALID_ANSWER.test(clean(value)) &&
  !/^(?:what|which|tell me|please|send|show|find)\b/i.test(clean(value));

function correctCommonTypos(value) {
  return clean(value)
    .replace(/\bhav\b/gi, 'have')
    .replace(/\bhve\b/gi, 'have')
    .replace(/\bkno\b/gi, 'know')
    .replace(/\bknw\b/gi, 'know')
    .replace(/\bmerchandizing\b/gi, 'merchandising')
    .replace(/\bHR\b/gi, 'human resources');
}

function polishAvailability(value) {
  return clean(value)
    .replace(/[.!?]{2,}/g, '.')
    .replace(/\.(?=[A-ZI])/g, '; ')
    .replace(/\s*([,;])\s*/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSkillItems(value) {
  return value
    .replace(/\s+and\s+/i, ', ')
    .split(',')
    .map(item => polishPhrase(item.trim()))
    .filter(Boolean);
}

/**
 * Converts informal first-person CV answers into a factual experience statement
 * and, where the candidate explicitly says "I know", a separate skills list.
 */
function prepareExperience(value) {
  const source = correctCommonTypos(value);
  if (!source) return { experience: '', skills: [] };

  const retailWork = source.match(/^i have worked in retail doing (.+?)(?:,\s*i know\s+(.+))?$/i);
  if (retailWork) {
    const work = retailWork[1].replace(/[,.]+$/, '').trim();
    return {
      experience: work ? 'Retail experience in ' + polishPhrase(work).toLowerCase() + '.' : '',
      skills: retailWork[2] ? splitSkillItems(retailWork[2]) : []
    };
  }

  const explicitKnowledge = source.match(/^(.*?)(?:,?\\s*i know\\s+)(.+)$/i);
  if (explicitKnowledge) {
    const experience = polishSentence(explicitKnowledge[1].replace(/[,;\\s]+$/, ''));
    return { experience, skills: splitSkillItems(explicitKnowledge[2]), entries: [] };
  }

  // Split only when a comma is followed by another explicit work-action verb.
  // This preserves ordinary commas inside a single role or description.
  const clauses = source.split(/,\\s*(?:and\\s+)?(?=(?:i\\s+)?(?:worked|helped|assisted|volunteered|coached|managed|supervised|served|supported)\\b)/i)
    .map(item => item.replace(/^and\\s+/i, '').trim())
    .filter(Boolean);
  const entries = clauses.map(clause => {
    let item = clause.replace(/^i\\s+/i, '');
    const supervision = item.match(/^helped\\s+(?:to\\s+)?supervise\\s+(.+)$/i);
    if (supervision) item = 'Assisted with supervision of ' + supervision[1];
    else if (/^helped\\s+at\\s+/i.test(item)) item = item.replace(/^helped\\s+at\\s+/i, 'Assisted at ');
    else if (/^helped\\s+(?:with\\s+)?/i.test(item)) item = item.replace(/^helped\\s+(?:with\\s+)?/i, 'Assisted with ');
    return polishSentence(item);
  });
  if (entries.length > 1) {
    return { experience: entries.join(' '), skills: [], entries };
  }

  return { experience: polishSentence(source), skills: [], entries: [] };
}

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
  const rawExperience = isFact(extras.experienceAndSkills)
    ? extras.experienceAndSkills
    : isFact(jp.experienceAndSkills) ? jp.experienceAndSkills : '';
  const prepared = prepareExperience(rawExperience);
  const qualification = isFact(jp.qualification) ? tidyQualification(clean(jp.qualification))
    : isFact(jp.highestEducation) ? polishPhrase(clean(jp.highestEducation)) : '';
  const location = isFact(jp.locationAndTransport) ? polishPhrase(clean(jp.locationAndTransport))
    : isFact(address) ? polishPhrase(clean(address)) : '';
  const lines = [clean(name) || 'Candidate', role || 'Professional Profile', ''];

  const contact = [];
  if (isFact(phone)) contact.push('Phone: +' + String(phone).replace(/\D/g, ''));
  if (isFact(jp.email)) contact.push('Email: ' + clean(jp.email));
  if (location) contact.push('Location: ' + location);
  if (contact.length) lines.push('CONTACT DETAILS', ...contact, '');

  const profileParts = [];
  if (prepared.experience && prepared.entries.length === 0) profileParts.push(prepared.experience.replace(/\.$/, ''));
  if (prepared.skills.length) {
    const skills = prepared.skills;
    const skillText = skills.length === 1
      ? 'knowledge of ' + skills[0].toLowerCase()
      : 'knowledge of ' + skills.slice(0, -1).join(', ').toLowerCase() + ' and ' + skills[skills.length - 1].toLowerCase();
    profileParts.push(skillText);
  }
  let profile = profileParts.join(' and ');
  if (qualification) profile += (profile ? '. ' : '') + 'Holds a ' + qualification + '.';
  if (role) profile += (profile ? ' ' : '') + 'Seeking a ' + role + ' opportunity.';
  if (profile) lines.push('PROFESSIONAL SUMMARY', profile, '');

  if (prepared.entries.length) lines.push('RELEVANT EXPERIENCE', ...prepared.entries.map(entry => '- ' + entry), '');
  else if (prepared.experience) lines.push('RELEVANT EXPERIENCE', prepared.experience, '');
  if (prepared.skills.length) lines.push('KEY SKILLS', ...prepared.skills.map(skill => '- ' + skill), '');

  if (qualification) lines.push('EDUCATION', qualification, '');
  if (isFact(jp.languages)) lines.push('LANGUAGES', clean(jp.languages), '');
  const preferences = [];
  if (isFact(jp.workType)) preferences.push('Employment preference: ' + polishPhrase(clean(jp.workType)));
  if (isFact(jp.availability)) preferences.push('Availability: ' + polishAvailability(jp.availability));
  if (typeof jp.workWeekends === 'boolean') preferences.push('Weekends and public holidays: ' + (jp.workWeekends ? 'Available' : 'Not available'));
  if (preferences.length) lines.push('WORK PREFERENCES & AVAILABILITY', ...preferences, '');

  if ((seekerType === 'DRIVER' || isFact(jp.licenseCode)) && (isFact(jp.licenseCode) || typeof jp.hasPdp === 'boolean')) {
    const driving = [];
    if (isFact(jp.licenseCode)) driving.push('Licence code: ' + clean(jp.licenseCode));
    if (typeof jp.hasPdp === 'boolean') driving.push('Professional Driving Permit: ' + (jp.hasPdp ? 'Yes' : 'No'));
    lines.push('DRIVING DETAILS', ...driving, '');
  }
  if (isFact(jp.interests)) lines.push('INTERESTS & ACTIVITIES', polishPhrase(clean(jp.interests)), '');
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
