import { buildZ83Support, isZ83CompletionConfirmation } from './z83.js';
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


/**
 * Build a vacancy-specific application pack from verified vacancy data and
 * candidate-supplied facts. Screening answers are suggested only when the
 * profile contains direct evidence; unsupported questions remain unanswered.
 */
export function recordApplicationPackAnswer(pack = {}, questionNumber, answer) {
  const index = Number(questionNumber) - 1;
  const value = clean(answer);
  if (!Array.isArray(pack.screeningAnswers) || !Number.isInteger(index) || index < 0 || index >= pack.screeningAnswers.length) {
    return { success: false, reason: 'QUESTION_NOT_FOUND' };
  }
  if (!value) return { success: false, reason: 'EMPTY_ANSWER' };
  if (value.length > 2000) return { success: false, reason: 'ANSWER_TOO_LONG' };
  const targetQuestion = pack.screeningAnswers[index];
  if (isZ83CompletionConfirmation(targetQuestion) && !/^(?:yes|yes[,!. ]|completed|done|i have completed|i have filled in and signed)/i.test(value)) {
    return { success: false, reason: 'Z83_COMPLETION_REQUIRED' };
  }
  const screeningAnswers = pack.screeningAnswers.map((item, i) => i === index
    ? {
      ...item,
      answer: value,
      status: isZ83CompletionConfirmation(item)
        ? 'CANDIDATE_REPORTED_Z83_COMPLETED'
        : 'CANDIDATE_SUPPLIED_REVIEW_REQUIRED'
    }
    : item);
  const z83CompletionReported = isZ83CompletionConfirmation(screeningAnswers[index])
    ? true : pack.z83CompletionReported === true;
  const nextMissing = (pack.missingCandidateInput || [])
    .filter((item) => item !== 'answer: ' + screeningAnswers[index].question);
  const readyForSubmission = Boolean(
    pack.readyForCandidateReview &&
    screeningAnswers.every((item) => item.answer) &&
    nextMissing.length === 0 &&
    (!pack.z83Support || z83CompletionReported)
  );
  const nextPack = {
    ...pack, screeningAnswers, missingCandidateInput: nextMissing,
    z83CompletionReported, readyForSubmission
  };
  return {
    success: true,
    pack: nextPack,
    remainingQuestions: screeningAnswers.filter((item) => !item.answer).length,
    readyForCandidateReview: Boolean(nextPack.readyForCandidateReview && screeningAnswers.every((item) => item.answer)),
    readyForSubmission
  };
}

/**
 * Resolve a candidate's reference to one exact employer screening question.
 * Number references are exact; text references must identify a single question.
 */
export function resolveApplicationPackQuestion(pack = {}, target = '') {
  const questions = Array.isArray(pack.screeningAnswers) ? pack.screeningAnswers : [];
  const value = clean(target).toLowerCase();
  if (!value || !questions.length) return { success: false, reason: 'QUESTION_NOT_FOUND' };
  const number = value.match(/^(?:question\s*)?#?([1-9]\d*)$/i);
  if (number) {
    const index = Number(number[1]) - 1;
    return index < questions.length
      ? { success: true, questionNumber: index + 1, question: questions[index].question }
      : { success: false, reason: 'QUESTION_NOT_FOUND' };
  }
  const normal = (text) => clean(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const needle = normal(value);
  const matches = questions.map((item, index) => ({ item, index, question: normal(item.question) }))
    .filter(({ question }) => question.includes(needle) ||
      needle.split(' ').filter(Boolean).every(token => question.split(' ').includes(token)));
  if (matches.length === 1) return { success: true, questionNumber: matches[0].index + 1, question: matches[0].item.question };
  return { success: false, reason: matches.length > 1 ? 'AMBIGUOUS_QUESTION' : 'QUESTION_NOT_FOUND',
    choices: questions.map((item, index) => ({ questionNumber: index + 1, question: item.question })) };
}

/**
 * Replace only the selected answer, retaining a private audit trail and
 * invalidating the previous review so the candidate must inspect the new pack.
 */
export function correctApplicationPackAnswer(pack = {}, questionNumber, answer) {
  const index = Number(questionNumber) - 1;
  const previous = pack.screeningAnswers?.[index]?.answer || null;
  const result = recordApplicationPackAnswer(pack, questionNumber, answer);
  if (!result.success) return result;
  const answers = result.pack.screeningAnswers.map((item, i) => i === index
    ? { ...item, answerHistory: [...(Array.isArray(item.answerHistory) ? item.answerHistory : []),
      ...(previous ? [{ answer: previous, replacedAt: new Date().toISOString() }] : [])] }
    : item);
  return { ...result, pack: { ...result.pack, screeningAnswers: answers, readyForSubmission: result.pack.readyForSubmission } };
}

/**
 * Match employer document requirements only to documents the candidate has
 * explicitly classified. Similar wording is handled through a small,
 * deterministic vocabulary; unknown requirements are never guessed.
 */
export function buildRequiredDocumentChecklist(profile = {}, requirements = []) {
  const documents = [
    ...(Array.isArray(profile.pendingDocuments) ? profile.pendingDocuments : []),
    ...(Array.isArray(profile.documents) ? profile.documents : [])
  ];
  if (profile.resumeObjectKey) documents.push({
    objectKey: profile.resumeObjectKey,
    fileName: profile.resumeFileName || 'CV',
    contentType: profile.resumeContentType || 'application/pdf',
    classification: 'CV',
    classificationConfirmed: true
  });
  const normaliseKind = (value) => {
    const label = clean(value).toLowerCase();
    if (/\b(cv|resume|curriculum vitae)\b/.test(label)) return 'CV';
    if (/\b(qualification|certificate|certified copy|degree|diploma|transcript|matric|results)\b/.test(label)) return 'QUALIFICATION';
    if (/\b(reference|recommendation)\b/.test(label)) return 'REFERENCE';
    if (/\b(portfolio|work sample)\b/.test(label)) return 'PORTFOLIO';
    if (/\b(cover letter)\b/.test(label)) return 'COVER_LETTER';
    return null;
  };
  return (Array.isArray(requirements) ? requirements : []).map((requirement) => {
    const label = clean(requirement);
    const kind = normaliseKind(label);
    const matches = kind ? documents.filter((doc) =>
      String(doc.classification || doc.suggestedClassification || '').toUpperCase() === kind &&
      clean(doc.objectKey || doc.key)
    ) : [];
    const selected = matches.find((doc) => doc.classificationConfirmed === true || doc.classification);
    return {
      requirement: label,
      kind,
      status: selected ? 'AVAILABLE_CANDIDATE_DOCUMENT' : 'MISSING_CANDIDATE_DOCUMENT',
      objectKey: selected ? clean(selected.objectKey || selected.key) : null,
      fileName: selected ? clean(selected.fileName) : null,
      contentType: selected ? clean(selected.contentType) : null,
      candidateConfirmationRequired: Boolean(selected)
    };
  });
}

export function buildApplicationPack(profile = {}, vacancy = {}, { candidateId = '', vacancyId = '', version = '1' } = {}) {
  const facts = profileFacts(profile);
  const fit = analyseVacancyFit(profile, vacancy);
  const cv = generateProfessionalCv(profile, { vacancy, version: 'application-' + version });
  const coverLetter = generateCoverLetter(profile, vacancy);
  const raw = vacancy.raw_json && typeof vacancy.raw_json === 'string'
    ? (() => { try { return JSON.parse(vacancy.raw_json); } catch { return {}; } })()
    : (vacancy.raw || {});
  const questions = Array.isArray(vacancy.applicationQuestions)
    ? vacancy.applicationQuestions
    : (Array.isArray(raw.applicationQuestions) ? raw.applicationQuestions : []);
  const evidenceText = [
    facts.summary, ...facts.skills,
    ...facts.experience.flatMap((item) => [item.title, item.description, ...item.achievements]),
    ...facts.education.map((item) => item.qualification + ' ' + item.field),
    ...facts.certifications
  ].join(' ');
  const priorExactAnswers = profile.leverAnswers && typeof profile.leverAnswers === 'object' && !Array.isArray(profile.leverAnswers)
    ? profile.leverAnswers
    : (profile.applicationAnswers && typeof profile.applicationAnswers === 'object' && !Array.isArray(profile.applicationAnswers)
      ? profile.applicationAnswers : {});
  const screeningAnswers = questions.map((question, index) => {
    const prompt = clean(typeof question === 'string' ? question : question.prompt || question.text || question.label);
    // Reuse only a candidate-supplied answer stored under the identical employer wording.
    // No fuzzy matching, normalisation, or inference is permitted.
    const priorAnswer = Object.prototype.hasOwnProperty.call(priorExactAnswers, prompt)
      ? clean(priorExactAnswers[prompt]) : '';
    const promptTerms = words(prompt).filter((word) => word.length > 3 && !STOP.has(word));
    const profileEvidence = facts.experience
      .filter((item) => {
        const source = words([item.title, item.description, ...item.achievements].join(' '));
        return promptTerms.some((term) => source.includes(term));
      })
      .map((item) => [item.title, item.description, ...item.achievements].filter(Boolean).join(' — '))
      .filter(Boolean);
    // Keyword overlap is never sufficient to answer an employer's screening
    // question (especially licence, eligibility or yes/no questions).
    return {
      index,
      question: prompt,
      answer: priorAnswer || null,
      profileEvidence,
      status: priorAnswer ? 'CANDIDATE_PREVIOUSLY_SUPPLIED_REVIEW_REQUIRED' : 'CANDIDATE_INPUT_REQUIRED'
    };
  });
  const z83Support = buildZ83Support(profile, vacancy);
  if (z83Support) {
    screeningAnswers.push({
      index: screeningAnswers.length,
      question: z83Support.confirmationQuestion,
      answer: null,
      profileEvidence: [],
      kind: 'z83_completion_confirmation',
      z83Confirmation: true,
      status: 'CANDIDATE_INPUT_REQUIRED'
    });
  }
  const requiredDocuments = Array.isArray(vacancy.requiredDocuments)
    ? vacancy.requiredDocuments.map(clean).filter(Boolean)
    : (Array.isArray(raw.requiredDocuments) ? raw.requiredDocuments.map(clean).filter(Boolean) : []);
  const documentChecklist = buildRequiredDocumentChecklist(profile, requiredDocuments);
  const missing = [];
  if (!facts.name) missing.push('full name');
  if (!facts.email) missing.push('email address');
  if (!facts.phone) missing.push('phone number');
  for (const item of screeningAnswers) if (!item.answer) missing.push('answer: ' + item.question);
  for (const item of documentChecklist) {
    if (item.status === 'MISSING_CANDIDATE_DOCUMENT') missing.push('document: ' + item.requirement);
  }
  const vacancySnapshot = {
    id: clean(vacancyId || vacancy.vacancy_id),
    title: clean(vacancy.title),
    company: clean(vacancy.companyName || vacancy.company_name),
    location: clean(vacancy.location),
    source: clean(vacancy.sourceName || vacancy.source_name),
    sourceReference: clean(vacancy.sourceReference || vacancy.source_reference),
    applicationUrl: clean(vacancy.applicationUrl || vacancy.application_url),
    description: clean(vacancy.description),
    requirements: clean(vacancy.requirements || vacancy.qualifications)
  };
  return {
    packVersion: clean(version) || '1',
    candidateId: clean(candidateId),
    vacancyId: vacancySnapshot.id,
    createdAt: new Date().toISOString(),
    vacancySnapshot,
    fit,
    cv,
    coverLetter,
    screeningAnswers,
    z83Support,
    requiredDocuments,
    documentChecklist,
    missingCandidateInput: [...new Set(missing)],
    readyForCandidateReview: Boolean(vacancySnapshot.id && vacancySnapshot.title && vacancySnapshot.company && facts.name && facts.email),
    readyForSubmission: Boolean(vacancySnapshot.id && vacancySnapshot.title && vacancySnapshot.company &&
      facts.name && facts.email && facts.phone && missing.length === 0),
    approvalRequired: true,
    submissionStatus: 'NOT_SUBMITTED',
    accuracyRule: 'Candidate review and explicit approval are required. No unsupported answer is supplied and pack creation does not submit an application.'
  };
}
