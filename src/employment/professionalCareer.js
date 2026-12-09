/**
 * Deterministic professional career toolkit.
 * Every generated statement must be traceable to candidate-supplied facts or a vacancy.
 * No invented experience, qualifications, salary data, contact details or achievements.
 */
const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const list = (value) => Array.isArray(value) ? value.map(clean).filter(Boolean) :
  String(value || '').split(/[,;\n]/).map(clean).filter(Boolean);
const unique = (items) => [...new Set(items.map((item) => item.toLowerCase()))];
const words = (value) => clean(value).toLowerCase().match(/[a-z0-9+#.]+/g) || [];
const STOP = new Set(['the','and','for','with','from','you','your','are','our','this','that','will','have','has','years','year','work','role','job','required','ability','skills','experience','including','knowledge','good','strong']);

function profileFacts(profile = {}) {
  const experience = Array.isArray(profile.experience) ? profile.experience :
    (profile.experienceAndSkills ? [{ title: 'Candidate-provided work history', description: profile.experienceAndSkills }] : []);
  const education = Array.isArray(profile.education) ? profile.education :
    (profile.highestEducation || profile.qualification ? [{ qualification: profile.highestEducation || profile.qualification }] : []);
  const certifications = list(profile.certifications || profile.certificates);
  const skills = list(profile.skills || profile.extractedSkills || profile.coreSkills);

  return {
    name: clean(profile.fullName || profile.name),
    phone: clean(profile.phone),
    email: clean(profile.email),
    location: clean(profile.location || profile.locationAndTransport),
    headline: clean(profile.headline || profile.professionalHeadline),
    summary: clean(profile.professionalSummary || profile.summary || profile.story),
    targetRoles: list(profile.targetRoles || profile.targetRole || profile.intent),
    skills,
    experience: experience.map((item) => ({
      title: clean(item.title || item.role),
      employer: clean(item.employer || item.company),
      location: clean(item.location),
      startDate: clean(item.startDate || item.from),
      endDate: clean(item.endDate || item.to),
      description: clean(item.description || item.responsibilities),
      achievements: list(item.achievements)
    })).filter((item) => item.title || item.employer || item.description),
    education: education.map((item) => ({
      qualification: clean(item.qualification || item.title),
      institution: clean(item.institution || item.provider),
      year: clean(item.year || item.completionYear),
      field: clean(item.field)
    })).filter((item) => item.qualification || item.institution),
    certifications,
    languages: list(profile.languages),
    projects: Array.isArray(profile.projects) ? profile.projects.map((p) => ({
      name: clean(p.name || p.title), description: clean(p.description), url: clean(p.url)
    })).filter((p) => p.name || p.description) : [],
    workAuthorisation: clean(profile.workAuthorisation),
    availability: clean(profile.availability),
    salaryExpectation: clean(profile.salaryExpectation),
    source: clean(profile.profileSource || 'candidate-provided profile')
  };
}

export function buildProfessionalProfile(profile = {}) {
  const facts = profileFacts(profile);
  const missing = [];
  if (!facts.name) missing.push('full name');
  if (!facts.targetRoles.length) missing.push('target role');
  if (!facts.skills.length && !facts.experience.length) missing.push('skills or work history');
  if (!facts.education.length) missing.push('education or qualification history');
  return {
    profile: facts,
    completeness: Math.round(((4 - missing.length) / 4) * 100),
    missing,
    readyForTailoring: Boolean(facts.name && facts.targetRoles.length && (facts.skills.length || facts.experience.length))
  };
}

function vacancyTerms(vacancy = {}) {
  return unique(words([vacancy.title, vacancy.description, vacancy.requirements, vacancy.qualifications].join(' '))
    .filter((word) => word.length > 2 && !STOP.has(word)));
}

export function analyseVacancyFit(profile = {}, vacancy = {}) {
  const facts = profileFacts(profile);
  const terms = vacancyTerms(vacancy);
  const evidence = [
    ...facts.skills.map((value) => ({ term: value, source: 'candidate skill' })),
    ...facts.experience.flatMap((item) => [item.title, item.description, ...item.achievements]
      .filter(Boolean).map((value) => ({ term: value, source: 'work history' }))),
    ...facts.education.map((item) => ({ term: item.qualification + ' ' + item.field, source: 'education' })),
    ...facts.certifications.map((value) => ({ term: value, source: 'certification' }))
  ];
  const haystack = ' ' + evidence.flatMap((item) => words(item.term)).join(' ') + ' ';
  const matched = terms.filter((term) => haystack.includes(' ' + term + ' '));
  const missing = terms.filter((term) => !matched.includes(term));
  const score = terms.length ? Math.round(matched.length / terms.length * 100) : 0;
  return {
    score,
    matchedKeywords: matched,
    gaps: missing.slice(0, 20),
    evidenceCount: evidence.length,
    caveat: 'Keyword overlap is a screening aid, not a hiring probability or a guarantee of qualification.'
  };
}

export function generateProfessionalCv(profile = {}, { vacancy = null, version = 'master' } = {}) {
  const facts = profileFacts(profile);
  const fit = vacancy ? analyseVacancyFit(profile, vacancy) : null;
  const title = clean(vacancy?.title || facts.targetRoles[0] || facts.headline || 'Professional');
  const lines = ['CURRICULUM VITAE', facts.name || '[Full name required]'];
  if (facts.headline || title) lines.push(facts.headline || title);
  const contacts = [facts.phone, facts.email, facts.location].filter(Boolean);
  if (contacts.length) lines.push('', 'CONTACT', ...contacts);
  if (facts.summary) lines.push('', 'PROFESSIONAL SUMMARY', facts.summary);
  if (facts.skills.length) lines.push('', 'CORE SKILLS', facts.skills.join(' • '));
  if (facts.experience.length) {
    lines.push('', 'PROFESSIONAL EXPERIENCE');
    for (const item of facts.experience) {
      lines.push([item.title, item.employer].filter(Boolean).join(' — '));
      const dates = [item.startDate, item.endDate].filter(Boolean).join(' – ');
      if (dates) lines.push(dates);
      if (item.description) lines.push(item.description);
      for (const achievement of item.achievements) lines.push('• ' + achievement);
    }
  }
  if (facts.education.length) {
    lines.push('', 'EDUCATION & QUALIFICATIONS');
    for (const item of facts.education) lines.push([item.qualification, item.field, item.institution, item.year].filter(Boolean).join(' | '));
  }
  if (facts.certifications.length) lines.push('', 'CERTIFICATIONS', ...facts.certifications.map((item) => '• ' + item));
  if (facts.languages.length) lines.push('', 'LANGUAGES', facts.languages.join(', '));
  if (facts.projects.length) {
    lines.push('', 'SELECTED PROJECTS');
    for (const project of facts.projects) lines.push([project.name, project.description, project.url].filter(Boolean).join(' — '));
  }
  if (fit) lines.push('', 'VACANCY ALIGNMENT', 'Relevant advertised keywords evidenced in this profile: ' + (fit.matchedKeywords.join(', ') || 'None identified.'));
  lines.push('', 'Accuracy note: This CV contains only information supplied in the candidate profile. Please review every detail before use.');
  return {
    version: clean(version) || 'master',
    targetRole: title,
    text: lines.join('\n'),
    fit,
    omittedSections: [
      !facts.experience.length ? 'employment history' : null,
      !facts.education.length ? 'education' : null,
      !facts.certifications.length ? 'certifications' : null,
      !facts.projects.length ? 'projects' : null
    ].filter(Boolean)
  };
}

export function generateCoverLetter(profile = {}, vacancy = {}) {
  const facts = profileFacts(profile);
  const role = clean(vacancy.title) || 'the advertised position';
  const employer = clean(vacancy.companyName || vacancy.company_name);
  const evidence = [
    ...facts.skills.slice(0, 4),
    ...facts.experience.map((item) => item.title).filter(Boolean).slice(0, 3),
    ...facts.education.map((item) => item.qualification).filter(Boolean).slice(0, 2)
  ];
  return [
    'Dear Hiring Team,',
    '',
    'I am applying for ' + role + (employer ? ' at ' + employer : '') + '.',
    evidence.length ? 'My relevant background includes: ' + [...new Set(evidence)].join(', ') + '.' :
      'I would welcome the opportunity to discuss how my background could contribute to this role.',
    '',
    'Thank you for considering my application.',
    '',
    'Kind regards,',
    facts.name || '[Your name]'
  ].join('\n');
}

export function buildInterviewPrep(profile = {}, vacancy = {}) {
  const facts = profileFacts(profile);
  const role = clean(vacancy.title) || facts.targetRoles[0] || 'this role';
  const evidence = facts.experience.flatMap((item) => item.achievements).slice(0, 5);
  return {
    role,
    questions: [
      { question: 'Walk us through your experience and why it is relevant to ' + role + '.', preparation: facts.experience.map((item) => item.title).filter(Boolean) },
      { question: 'Describe a difficult work situation and how you handled it.', preparation: evidence },
      { question: 'Which skills would you bring to this position?', preparation: facts.skills },
      { question: 'What would you need to learn in your first 90 days?', preparation: [] }
    ],
    instruction: 'Use real examples only. If you have not done something, say so and explain how you would learn it.'
  };
}
