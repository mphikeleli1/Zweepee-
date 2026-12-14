/**
 * South African public-service Z83 preparation.
 *
 * Sensitive fields are intentionally completed by the candidate in the
 * official form, not collected over WhatsApp or copied into a general profile.
 */
export const OFFICIAL_Z83_FORM_URL =
  'https://www.dpsa.gov.za/dpsa2g/documents/vacancies/editable%20Approved%20New%20Z83%20form%20Gazetted%206%20Nov%202020.pdf';

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();

export function isPublicServiceVacancy(vacancy = {}) {
  const source = clean(vacancy.source_name || vacancy.sourceName).toLowerCase();
  const reference = clean(vacancy.source_reference || vacancy.sourceReference).toLowerCase();
  const raw = typeof vacancy.raw_json === 'string'
    ? (() => { try { return JSON.parse(vacancy.raw_json); } catch { return {}; } })()
    : (vacancy.raw && typeof vacancy.raw === 'object' ? vacancy.raw : {});
  const rawSource = clean(raw.source || raw.feed || raw.provider || raw.originalLink).toLowerCase();
  return /dpsa|govposts|public service vacancy|public-service vacancy/.test(source + ' ' + reference + ' ' + rawSource);
}

export function buildZ83Support(profile = {}, vacancy = {}) {
  if (!isPublicServiceVacancy(vacancy)) return null;
  const experience = Array.isArray(profile.experience) ? profile.experience : [];
  const education = Array.isArray(profile.education) ? profile.education : [];
  const languages = Array.isArray(profile.languages) ? profile.languages : [];
  const references = Array.isArray(profile.references) ? profile.references :
    (Array.isArray(profile.referees) ? profile.referees : []);
  const raw = typeof vacancy.raw_json === 'string'
    ? (() => { try { return JSON.parse(vacancy.raw_json); } catch { return {}; } })()
    : (vacancy.raw && typeof vacancy.raw === 'object' ? vacancy.raw : {});
  const referenceNumber = clean(vacancy.reference_number || vacancy.referenceNumber || raw.referenceNumber || raw.reference_number);
  const suppliedSections = {
    advertisedPost: Boolean(clean(vacancy.title) && clean(vacancy.company_name || vacancy.companyName) && referenceNumber),
    contactDetails: Boolean(clean(profile.phone) && clean(profile.email)),
    languages: languages.length > 0,
    qualifications: education.length > 0 || Boolean(clean(profile.highestEducation || profile.qualification)),
    workExperience: experience.length > 0 || Boolean(clean(profile.experienceAndSkills)),
    references: references.length > 0
  };
  return {
    formName: 'South African Public Service Z83 (effective 1 January 2021)',
    formUrl: OFFICIAL_Z83_FORM_URL,
    vacancy: {
      position: clean(vacancy.title),
      department: clean(vacancy.company_name || vacancy.companyName),
      referenceNumber,
      sourceLink: clean(vacancy.application_url || vacancy.applicationUrl || vacancy.source_reference || vacancy.sourceReference),
      closingDate: clean(vacancy.closing_date || vacancy.closingDate || raw.closingDate || raw.closing_date)
    },
    suppliedSections,
    privateCompletionRequired: [
      'Date of birth and South African identity number or passport number',
      'Race, gender and disability information',
      'Citizenship, nationality and work-permit details where applicable',
      'Criminal convictions and pending criminal cases, with details if yes',
      'Public-service dismissal, disciplinary, resignation and ill-health separation declarations',
      'Business interests involving the State and related declarations',
      'Private-sector and public-sector years of experience',
      'Professional registration date and registration number, where applicable',
      'Preferred correspondence language and method',
      'Official-language speaking, reading and writing proficiency',
      'Current study details, if applicable',
      'Work-history dates and reasons for leaving where not already recorded',
      'Reference contact details',
      'Applicant signature, initials and date'
    ],
    privacyInstruction: 'Complete identity, demographic, disability, criminal-history and other sensitive declarations directly in the official form. mrAI does not ask for these details in WhatsApp or infer answers.',
    submissionInstruction: 'Use the reference number exactly as advertised. Send the completed and signed Z83, CV and any documents specifically requested to the department or application destination stated in the original advert, before its closing date. Check whether the advert requires extra documents.',
    confirmationQuestion: 'Have you completed and checked the official Z83 form for this vacancy, including the private declarations, and signed and dated it? Reply YES only when it is complete. If not, reply NOT YET.'
  };
}

export function isZ83CompletionConfirmation(question = {}) {
  return question?.kind === 'z83_completion_confirmation' && question?.z83Confirmation === true;
}
