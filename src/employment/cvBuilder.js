/**
 * Deterministic, ATS-readable CV content builder.
 * Candidate facts are professionally edited without inventing credentials,
 * employment, publication status, achievements, metrics or referees.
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
  return clean(value).replace(/[.!?]{2,}/g, '.')
    .replace(/\.(?=[A-ZI])/g, '; ')
    .replace(/\s*([,;])\s*/g, '$1 ')
    .replace(/\s+/g, ' ').trim();
}

function splitSkillItems(value) {
  return value.replace(/\s+and\s+/i, ', ').split(',')
    .map(item => polishPhrase(item.trim())).filter(Boolean);
}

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
  const explicitKnowledge = source.match(/^(.*?)(?:,?\s*i know\s+)(.+)$/i);
  if (explicitKnowledge) {
    return {
      experience: polishSentence(explicitKnowledge[1].replace(/[,;\s]+$/, '')),
      skills: splitSkillItems(explicitKnowledge[2])
    };
  }
  return { experience: polishSentence(source), skills: [] };
}

export function hasJobProfile(userProfile) {
  return !!(userProfile && userProfile.jobProfile && Object.keys(userProfile.jobProfile).length);
}

export function getCvMissingFields(jobProfile = {}) {
  const jp = jobProfile || {};
  const missing = [];
  if (!isFact(jp.targetRole)) missing.push('targetRole');
  if (!isFact(jp.experienceAndSkills)) missing.push('experienceAndSkills');
  return missing;
}

const ACADEMIC_FIELDS = [
  ['RESEARCH EXPERIENCE', 'researchExperience'],
  ['RESEARCH INTERESTS & METHODS', 'researchInterests'],
  ['PEER-REVIEWED PUBLICATIONS', 'peerReviewedPublications'],
  ['BOOKS & BOOK CHAPTERS', 'booksAndChapters'],
  ['WORKS IN PROGRESS', 'worksInProgress'],
  ['FUNDING, SCHOLARSHIPS & AWARDS', 'grants'],
  ['CONFERENCE PRESENTATIONS & INVITED TALKS', 'presentations'],
  ['TEACHING EXPERIENCE', 'teachingExperience'],
  ['ACADEMIC SERVICE & LEADERSHIP', 'academicService'],
  ['EDITORIAL & PEER-REVIEW ACTIVITIES', 'editorialActivities'],
  ['PROFESSIONAL MEMBERSHIPS', 'memberships'],
  ['PATENTS & INTELLECTUAL PROPERTY', 'patents'],
  ['ACADEMIC / TECHNICAL SKILLS', 'academicSkills'],
  ['SUPERVISION & MENTORING', 'supervision'],
  ['PROFESSIONAL TRAINING', 'professionalTraining']
];

const academicValue = value => {
  if (typeof value === 'string') return value.trim();
  if (!Array.isArray(value)) return '';
  return value.map(item => {
    if (typeof item === 'string') return item.trim();
    if (!item || typeof item !== 'object') return '';
    return Object.entries(item)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim())
      .map(([key, v]) => key.replace(/([A-Z])/g, ' $1').replace(/^./, x => x.toUpperCase()) + ': ' + String(v).trim())
      .join(' | ');
  }).filter(Boolean).join('\n');
};

const isAcademicCandidate = (jp, role) =>
  /\b(phd|doctorate|doctoral|dphil)\b/i.test([jp.qualification, jp.highestEducation, jp.intent].filter(Boolean).join(' ')) ||
  /\b(lecturer|professor|postdoctoral|postdoc|research fellow|researcher|academic|faculty)\b/i.test(role);

function appendAcademicSections(lines, academicCv, role) {
  const teachingFirst = /\b(lecturer|teaching|education|curriculum|academic development)\b/i.test(role);
  const fields = [...ACADEMIC_FIELDS];
  if (teachingFirst) {
    const teaching = fields.findIndex(item => item[1] === 'teachingExperience');
    if (teaching > 0) fields.unshift(fields.splice(teaching, 1)[0]);
  }
  for (const [heading, key] of fields) {
    const value = academicValue(academicCv?.[key]);
    if (!value) continue;
    lines.push(heading, ...value.split(/\r?\n/).map(line => {
      const item = line.trim();
      return item && !/^[-*•]\s/.test(item) ? '- ' + item : item;
    }).filter(Boolean), '');
  }
  const refsPermitted = academicCv?.referencesPermission === true || academicCv?.refereesPermission === true;
  const refs = refsPermitted ? academicValue(academicCv?.references || academicCv?.referencesAndCredentials) : '';
  if (refs) lines.push('ACADEMIC REFEREES & CREDENTIALS', refs, '');
  else lines.push('ACADEMIC REFEREES', 'Available on request', '');
}

export function buildCv({ name, phone, address, jobProfile = {}, seekerType, extras = {}, variant = 'application' }) {
  const jp = jobProfile || {};
  const role = isFact(jp.targetRole) ? polishPhrase(clean(jp.targetRole)) : '';
  const master = variant === 'master';
  const academicCv = jp.academicCv && typeof jp.academicCv === 'object' ? jp.academicCv : {};
  const academic = variant === 'academic' ||
    /\b(lecturer|professor|postdoctoral|postdoc|research fellow|research scientist|researcher|research director|academic|faculty|principal investigator)\b/i.test(role);
  const doctoral = isAcademicCandidate(jp, role);
  const rawExperience = isFact(extras.experienceAndSkills) ? extras.experienceAndSkills :
    isFact(jp.experienceAndSkills) ? jp.experienceAndSkills : '';
  const prepared = prepareExperience(rawExperience);
  const qualification = isFact(jp.qualification) ? tidyQualification(clean(jp.qualification)) :
    isFact(jp.highestEducation) ? polishPhrase(clean(jp.highestEducation)) : '';
  const location = isFact(jp.locationAndTransport) ? polishPhrase(clean(jp.locationAndTransport)) :
    isFact(address) ? polishPhrase(clean(address)) : '';
  const lines = [clean(name) || 'Candidate', master ? (academic ? 'Master Academic CV' : 'Master Curriculum Vitae') : (role || (academic ? 'Academic Curriculum Vitae' : 'Professional Profile')), ''];

  const contact = [];
  if (isFact(phone)) contact.push('Phone: +' + String(phone).replace(/\D/g, ''));
  if (isFact(jp.email)) contact.push('Email: ' + clean(jp.email));
  if (location) contact.push('Location: ' + location);
  if (isFact(jp.orcid)) contact.push('ORCID: ' + clean(jp.orcid));
  if (isFact(jp.linkedin)) contact.push('LinkedIn: ' + clean(jp.linkedin));
  if (isFact(jp.professionalWebsite)) contact.push('Professional website: ' + clean(jp.professionalWebsite));
  if (contact.length) lines.push('CONTACT DETAILS', ...contact, '');

  const skillsSummary = prepared.skills.length
    ? 'knowledge of ' + (prepared.skills.length === 1 ? prepared.skills[0].toLowerCase() :
      prepared.skills.slice(0, -1).join(', ').toLowerCase() + ' and ' + prepared.skills[prepared.skills.length - 1].toLowerCase())
    : '';
  const generatedProfileParts = [];
  if (prepared.experience) generatedProfileParts.push(prepared.experience.replace(/\.$/, ''));
  if (skillsSummary) {
    if (generatedProfileParts.length) generatedProfileParts[0] += ' and ' + skillsSummary;
    else generatedProfileParts.push(skillsSummary.charAt(0).toUpperCase() + skillsSummary.slice(1));
  }
  if (qualification) generatedProfileParts.push('Qualification: ' + qualification);
  if (role && !master) generatedProfileParts.push('Seeking a ' + role + ' opportunity');
  const generatedProfile = generatedProfileParts.length ? generatedProfileParts.join('. ') + '.' : '';
  const profile = isFact(jp.professionalProfile) ? clean(jp.professionalProfile) :
    isFact(jp.researchProfile) && academic ? clean(jp.researchProfile) : generatedProfile;
  if (profile) lines.push(academic ? 'PROFILE' : 'PROFESSIONAL SUMMARY', profile, '');

  if (academic) {
    if (qualification) lines.push('EDUCATION', qualification, '');
    const thesis = academicValue(academicCv.thesis);
    if (thesis) lines.push('THESIS / DISSERTATION', thesis, '');
    const doctoralEducation = academicValue(academicCv.doctoralEducation);
    if (doctoralEducation) lines.push('DOCTORAL EDUCATION', doctoralEducation, '');
    appendAcademicSections(lines, academicCv, role);
  } else {
    if (prepared.experience) lines.push('RELEVANT EXPERIENCE', prepared.experience, '');
    if (prepared.skills.length) lines.push('KEY SKILLS', ...prepared.skills.map(skill => '- ' + skill), '');
    if (doctoral) {
      const researchEvidence = academicValue(academicCv.researchExperience || academicCv.thesis);
      if (researchEvidence) lines.push('SELECTED RESEARCH & PROJECT EXPERIENCE', researchEvidence, '');
      const researchSkills = academicValue(academicCv.academicSkills);
      if (researchSkills) lines.push('RESEARCH & TECHNICAL SKILLS', researchSkills, '');
    }
    if (qualification) lines.push('EDUCATION', qualification, '');
  }

  if (!academic) {
    const refsAllowed = jp.referencesPermission === true || jp.refereesPermission === true;
    const refs = refsAllowed ? academicValue(jp.professionalReferees || jp.references) : '';
    lines.push('PROFESSIONAL REFERENCES', refs || 'Available on request', '');
  }
  if (isFact(jp.languages)) lines.push('LANGUAGES', clean(jp.languages), '');
  if (isFact(jp.certifications)) lines.push('CERTIFICATIONS & PROFESSIONAL REGISTRATION', academicValue(jp.certifications), '');
  const preferences = [];
  if (isFact(jp.workType)) preferences.push('Employment preference: ' + polishPhrase(clean(jp.workType)));
  if (isFact(jp.availability)) preferences.push('Availability: ' + polishAvailability(jp.availability));
  if (typeof jp.workWeekends === 'boolean') preferences.push('Weekends and public holidays: ' + (jp.workWeekends ? 'Available' : 'Not available'));
  if (preferences.length && !academic) lines.push('WORK PREFERENCES & AVAILABILITY', ...preferences, '');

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

/** Recognise an explicit request for the comprehensive, non-tailored master CV. */
export function isMasterCvDeliveryCommand(value) {
  return /^(?:send|resend|show|download)(?: me)? (?:my )?master cv$|^(?:my )?master cv$/i.test(String(value || '').trim());
}

/** Recognise candidate rejection, including a short reply to the review prompt. */
export function isCvRejectionCommand(value) {
  return /^(?:cv\s+)?(?:not\s+approved|not\s+approve|do not approve|don't approve)$/i.test(String(value || '').trim());
}

/** Prefer the dedicated resume namespace; fall back to the configured user KV namespace. */
export function getCvStorage(env) {
  return env?.RESUMES_KV || env?.USERS_KV || null;
}


/**
 * Build the canonical, comprehensive CV. Vacancy tailoring must always use a
 * separate application artifact and must never mutate this source document.
 */
export function buildMasterCv(options = {}) {
  return buildCv({ ...options, variant: 'master' });
}

/**
 * Deterministic CV quality gate. Missing facts are reported, never inferred.
 * Warnings require candidate review but do not manufacture content.
 */
export function validateCvQuality(jobProfile = {}, cvText = '', { vacancyDescription = '' } = {}) {
  const jp = jobProfile || {};
  const missing = [];
  const warnings = [];
  if (!isFact(jp.targetRole)) missing.push('targetRole');
  if (!isFact(jp.experienceAndSkills)) missing.push('experienceAndSkills');

  const education = [jp.qualification, jp.highestEducation].filter(isFact).join(' ');
  if (!education) missing.push('educationQualification');
  if (!/\b(?:university|college|school|institution|technik|tv(et)?|institute)\b/i.test(education)) warnings.push('educationInstitutionUnverified');
  if (!/\b(?:19|20)\d{2}\b/.test(education)) warnings.push('educationCompletionYearMissing');
  if (!/\bNQF\s*(?:level\s*)?[1-10]\b/i.test(education) && jp.nqfLevel == null) warnings.push('nqfLevelUnverified');

  const refereePermission = jp.refereesPermission === true || jp.referencesPermission === true ||
    jp.academicCv?.referencesPermission === true || jp.academicCv?.refereesPermission === true;
  const refereeDetails = isFact(jp.professionalReferees) || isFact(jp.references) ||
    isFact(jp.academicCv?.references) || isFact(jp.academicCv?.referencesAndCredentials);
  if (refereeDetails && !refereePermission) warnings.push('refereePermissionNotConfirmed');
  if (!refereeDetails) warnings.push('referencesAvailableOnRequest');

  const achievements = [jp.achievements, jp.experienceAndSkills].filter(isFact).join(' ');
  if (!/\b(?:increased|reduced|improved|delivered|achieved|saved|generated|managed|led|implemented|resolved|completed|built|launched|trained|coordinated|streamlined)\b/i.test(achievements)) {
    warnings.push('achievementEvidenceNeedsReview');
  }
  if (vacancyDescription && !String(vacancyDescription).trim()) warnings.push('vacancyDescriptionEmpty');
  if (!String(cvText || '').trim()) missing.push('cvContent');
  if (/salary\s*expectation|salary\s*desired|R\s?\d[\d,]*(?:\.\d{2})?/i.test(cvText)) warnings.push('possibleSalaryLeak');
  if (/\b(?:id number|identity number|passport number|marital status|religion|race)\b/i.test(cvText)) warnings.push('sensitivePersonalDetail');

  return {
    ready: missing.length === 0 && !warnings.includes('possibleSalaryLeak') && !warnings.includes('sensitivePersonalDetail'),
    missing,
    warnings,
    checks: {
      atsSingleColumn: true,
      salaryExcluded: !warnings.includes('possibleSalaryLeak'),
      refereePermissionHandled: !warnings.includes('refereePermissionNotConfirmed'),
      vacancyTailored: Boolean(String(vacancyDescription || '').trim())
    }
  };
}
