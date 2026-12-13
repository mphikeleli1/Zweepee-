/**
 * Conservative CV text parsing. Extracted values are suggestions, never silently
 * treated as verified facts; the candidate must confirm before profile updates.
 */
const normalise = (value) => String(value || '').replace(/\r/g, '\n').replace(/[ \t]+/g, ' ').trim();
const SECTION_NAMES = {
  summary: /^(professional summary|profile|personal profile|career summary|objective|career objective)$/i,
  experience: /^(work experience|professional experience|employment history|career history|experience)$/i,
  education: /^(education|qualifications|academic background|education and training)$/i,
  skills: /^(skills|core competencies|key skills|technical skills|areas of expertise)$/i,
  certifications: /^(certifications|certificates|professional memberships|licenses|licences)$/i,
  languages: /^(languages|language skills)$/i
};

export function extractCandidateProfileDraft(rawText = '') {
  let text = normalise(rawText).slice(0, 50000);
  // PDF and DOCX extractors can flatten paragraph boundaries. Reintroduce
  // boundaries around recognisable CV headings before section parsing.
  const headings = [
    'professional summary', 'personal profile', 'career summary', 'career objective',
    'work experience', 'professional experience', 'employment history', 'career history',
    'education and training', 'academic background', 'education', 'qualifications',
    'core competencies', 'key skills', 'technical skills', 'areas of expertise', 'skills',
    'professional memberships', 'certifications', 'certificates', 'licences', 'licenses',
    'language skills', 'languages', 'references', 'referees'
  ];
  const headingPattern = new RegExp('\\b(' + headings.join('|') + ')\\b\\s*:?', 'gi');
  text = text.replace(headingPattern, '\n$1\n');
  if (!text) return { fields: {}, confidence: 'none', warnings: ['No readable CV text was extracted.'] };
  const lines = text.split(/\n+/).map((line) => line.trim()).filter(Boolean);
  const fields = {};
  const email = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];
  const phone = text.match(/(?:\+?27|0)\s?(?:\d[\s-]?){8,10}/)?.[0];
  if (email) fields.email = email;
  if (phone) fields.phone = phone.replace(/[\s-]/g, '');
  const sectionContent = {};
  let active = '';
  for (const line of lines) {
    const heading = Object.entries(SECTION_NAMES).find(([, pattern]) => pattern.test(line.replace(/:$/, '')));
    if (heading) { active = heading[0]; sectionContent[active] ||= []; continue; }
    if (/^(references|referees)$/i.test(line)) { active = ''; continue; }
    if (active) sectionContent[active].push(line);
  }
  for (const key of ['summary','experience','education','skills','certifications','languages']) {
    if (sectionContent[key]?.length) fields[key] = sectionContent[key].join('\n').slice(0, key === 'experience' ? 12000 : 5000);
  }
  const firstCandidateLine = lines.find((line) =>
    line.length >= 4 && line.length <= 70 && !/@/.test(line) &&
    !/^(curriculum vitae|resume|résumé|cv|profile|professional summary)$/i.test(line)
  );
  if (firstCandidateLine && /^[A-Z][A-Za-zÀ-ÿ'’-]+(?:\s+[A-Z][A-Za-zÀ-ÿ'’-]+){1,4}$/.test(firstCandidateLine)) {
    fields.suggestedName = firstCandidateLine;
  }
  const warnings = [];
  if (!fields.experience) warnings.push('No clearly labelled work-experience section was found.');
  if (!fields.education) warnings.push('No clearly labelled education section was found.');
  if (!fields.skills) warnings.push('No clearly labelled skills section was found.');
  return {
    fields,
    confidence: Object.keys(fields).length >= 3 ? 'medium' : 'low',
    warnings,
    sourceTextLength: text.length,
    instruction: 'These are extracted suggestions. Confirm their accuracy before adding them to your job profile.'
  };
}

/**
 * Apply only candidate-confirmed CV extraction to a job profile.
 * Existing candidate-entered fields take precedence; the original CV stays private.
 */
export function mergeConfirmedCvFields(existingProfile = {}, fields = {}, document = {}) {
  const profile = existingProfile && typeof existingProfile === 'object' ? { ...existingProfile } : {};
  const putIfMissing = (key, value) => {
    const current = profile[key];
    if ((current === undefined || current === null || String(current).trim() === '') &&
        typeof value === 'string' && value.trim()) profile[key] = value.trim();
  };
  putIfMissing('email', fields.email);
  putIfMissing('experienceAndSkills', [
    fields.experience,
    fields.skills ? 'Skills: ' + fields.skills : ''
  ].filter(Boolean).join('\n'));
  if (!String(profile.qualification || '').trim() && !String(profile.highestEducation || '').trim()) {
    putIfMissing('highestEducation', fields.education);
  }
  putIfMissing('professionalProfile', fields.summary);
  putIfMissing('certifications', fields.certifications);
  putIfMissing('languages', fields.languages);
  if (document.objectKey) {
    profile.resumeObjectKey = document.objectKey;
    profile.resumeFileName = String(document.fileName || 'CV').slice(0, 120);
    profile.resumeContentType = String(document.contentType || '');
    profile.resumeUploadedAt = Number(document.receivedAt || Date.now());
  }
  profile.cvExtractionConfirmedAt = Date.now();
  return profile;
}
