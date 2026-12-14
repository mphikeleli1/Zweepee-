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

// Interview answers are evidence for the CV, not CV copy. Never publish coaching,
// navigation, placeholder, or unqualified yes/no responses as professional content.
const INTERVIEW_ARTIFACT = /^(?:all(?: of)? (?:the|th)? ?above|give me (?:options|suggested options)|i don't know(?: how to answer)?|i do not know(?: how to answer)?|i don't see suggested options|already answered (?:this )?question|question as already asked|as already asked|yes|no|skip|done|both|exact|typical and exact|not sure)$/i;
const cvEvidence = value => {
  const text = clean(value);
  if (!isFact(text) || INTERVIEW_ARTIFACT.test(text)) return '';
  if (/^(?:give me|help me|guide me|show me|i need options|i can choose|choose from options)\b/i.test(text)) return '';
  return text;
};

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

/**
 * Read-only CV view: include captured answers from an unfinished interview
 * without completing, deleting, or mutating that interview.
 */
export function getCvProfileWithInterviewAnswers(jobProfile = {}) {
  const profile = jobProfile && typeof jobProfile === 'object' ? jobProfile : {};
  const interviewAnswers = profile.workHistoryInterview?.answers &&
    typeof profile.workHistoryInterview.answers === 'object'
    ? profile.workHistoryInterview.answers : {};
  if (!Object.keys(interviewAnswers).length) return profile;
  return {
    ...profile,
    employmentHistory: {
      ...(profile.employmentHistory && typeof profile.employmentHistory === 'object' ? profile.employmentHistory : {}),
      ...interviewAnswers
    }
  };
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
  const refs = academicValue(academicCv?.references || academicCv?.referencesAndCredentials);
  if (refs) lines.push('ACADEMIC REFEREES & CREDENTIALS', refs, '');
}

export function buildCv({ name, phone, address, jobProfile = {}, seekerType, extras = {}, variant = 'application' }) {
  const jp = jobProfile || {};
  const role = isFact(jp.targetRole) ? polishPhrase(clean(jp.targetRole)) : '';
  const academicCv = jp.academicCv && typeof jp.academicCv === 'object' ? jp.academicCv : {};
  const academic = variant === 'academic' ||
    /\b(lecturer|professor|postdoctoral|postdoc|research fellow|research scientist|researcher|research director|academic|faculty|principal investigator)\b/i.test(role);
  const doctoral = isAcademicCandidate(jp, role);
  const rawExperience = isFact(extras.experienceAndSkills) ? extras.experienceAndSkills :
    isFact(jp.experienceAndSkills) ? jp.experienceAndSkills : '';
  const hasAccountSupportEvidence = cvEvidence(jp.employmentHistory?.accountManagement) || cvEvidence(jp.employmentHistory?.accountManagementDetail);
  const experienceForCv = /business development/i.test(rawExperience)
    ? (hasAccountSupportEvidence ? rawExperience.replace(/\bbusiness development\b/ig, 'wholesale account support') : rawExperience.replace(/\b(?:business development|business-development)\b[,;]?\s*/ig, '').replace(/\s{2,}/g, ' ').trim())
    : rawExperience;
  const prepared = prepareExperience(experienceForCv);
  // Candidate-declared education is suitable for CV preparation; this is not external verification.
  // Keep the candidate's own status wording, including currently studying or incomplete study.
  const declaredQualification = isFact(jp.qualification) ? clean(jp.qualification) : '';
  const highestEducation = isFact(jp.highestEducation) ? clean(jp.highestEducation) : '';
  const hasNamedQualification = value => /\b(?:BCom|B\.Com|BSc|B\.Sc|BA|BEng|B\.Eng|LLB|LLM|MBA|MCom|MSc|PhD|National Senior Certificate|Grade 12|matric(?:ulation)?|Bachelor(?:'s)? of [A-Za-z ]+|Master(?:'s)? of [A-Za-z ]+|Doctor of [A-Za-z ]+|National Diploma in [A-Za-z ]+|Higher Certificate in [A-Za-z ]+|Diploma in [A-Za-z ]+|Certificate in [A-Za-z ]+|trade test|artisan)\b/i.test(value);
  const qualification = hasNamedQualification(declaredQualification)
    ? tidyQualification(declaredQualification)
    : (hasNamedQualification(highestEducation) ? polishPhrase(highestEducation) : '');
  const location = isFact(jp.locationAndTransport) ? polishPhrase(clean(jp.locationAndTransport)) :
    isFact(address) ? polishPhrase(clean(address)) : '';
  const lines = [clean(name) || 'Candidate', role || (academic ? 'Academic Curriculum Vitae' : 'Professional Profile'), ''];

  const contact = [];
  if (isFact(phone)) contact.push('Phone: +' + String(phone).replace(/\D/g, ''));
  if (isFact(jp.email)) contact.push('Email: ' + clean(jp.email));
  if (location) contact.push('Location: ' + location);
  if (isFact(jp.orcid)) contact.push('ORCID: ' + clean(jp.orcid));
  if (isFact(jp.linkedin)) contact.push('LinkedIn: ' + clean(jp.linkedin));
  if (isFact(jp.professionalWebsite)) contact.push('Professional website: ' + clean(jp.professionalWebsite));
  if (contact.length) lines.push('CONTACT DETAILS', ...contact, '');

  const declaredSkills = Array.isArray(jp.skills) ? jp.skills : String(jp.skills || '').split(/[,;\n]+/);
  const cvSkills = [...new Set([...prepared.skills, ...declaredSkills.map(clean).filter(Boolean)])];
  const skillsSummary = cvSkills.length
    ? 'knowledge of ' + (cvSkills.length === 1 ? cvSkills[0].toLowerCase() :
      cvSkills.slice(0, -1).join(', ').toLowerCase() + ' and ' + cvSkills[cvSkills.length - 1].toLowerCase())
    : '';
  const generatedProfileParts = [];
  if (prepared.experience) generatedProfileParts.push(prepared.experience.replace(/\.$/, ''));
  if (skillsSummary) {
    if (generatedProfileParts.length) generatedProfileParts[0] += ' and ' + skillsSummary;
    else generatedProfileParts.push(skillsSummary.charAt(0).toUpperCase() + skillsSummary.slice(1));
  }
  if (qualification) generatedProfileParts.push('Qualification: ' + qualification);
  if (role) generatedProfileParts.push('Seeking a ' + role + ' opportunity');
  const generatedProfile = generatedProfileParts.length ? generatedProfileParts.join('. ') + '.' : '';
  const profile = isFact(jp.professionalProfile) ? clean(jp.professionalProfile) :
    isFact(jp.researchProfile) && academic ? clean(jp.researchProfile) : generatedProfile;
  const safeProfile = profile;
  if (safeProfile) lines.push(academic ? 'PROFILE' : 'PROFESSIONAL SUMMARY', safeProfile, '');

  if (academic) {
    if (qualification) lines.push('EDUCATION', qualification, '');
    const thesis = academicValue(academicCv.thesis);
    if (thesis) lines.push('THESIS / DISSERTATION', thesis, '');
    const doctoralEducation = academicValue(academicCv.doctoralEducation);
    if (doctoralEducation) lines.push('DOCTORAL EDUCATION', doctoralEducation, '');
    appendAcademicSections(lines, academicCv, role);
  } else {

    const history = jp.employmentHistory && typeof jp.employmentHistory === 'object' ? jp.employmentHistory : null;
    if (history && Object.values(history).some(value => typeof value === 'string' && value.trim())) {
      const heading = cvEvidence(history.employerAndTitle);
      const dates = cvEvidence(history.dates);
      const industry = cvEvidence(history.industryAndEnvironment);
      const team = cvEvidence(history.teamAndLeadership);
      const responsibilities = cvEvidence(history.responsibilities);
      const scaleValue = cvEvidence(history.commercialScope);
      const scale = scaleValue;
      const controls = cvEvidence(history.financialAndOperationalControl);
      const achievements = cvEvidence(history.achievements);
      lines.push('PROFESSIONAL EXPERIENCE');
      if (heading) lines.push(heading);
      if (dates) lines.push(dates);
      if (industry) lines.push('Industry / environment: ' + industry);
      if (team) lines.push('Leadership: ' + team);
      if (responsibilities) lines.push('Key responsibilities: ' + responsibilities);
      const detailLabels = {
        departmentAndProducts: 'Department and products',
        customerSegments: 'Customer segments',
        salesTargets: 'Sales target responsibility',
        targetPerformance: 'Target performance',
        dailySalesMonitoring: 'Daily sales monitoring',
        commercialTurnover: 'Monthly turnover',
        productRange: 'Product range',
        grossMargin: 'Gross-profit margin',
        stockManagement: 'Stock management',
        supplierManagement: 'Supplier management',
        financialControls: 'Financial controls',
        customerService: 'Customer service',
        accountManagement: 'Wholesale accounts',
        peopleManagement: 'People management',
        storeOperations: 'Store operations and compliance',
        reporting: 'Management reporting',
        decisionAuthority: 'Decision-making authority',
        workEnvironment: 'Industry and work environment',
        coreResponsibilities: 'Core responsibilities',
        toolsAndSystems: 'Tools, systems and methods',
        directReports: 'Direct reports',
        scopeAndScale: 'Scope and scale',
        qualityAndCompliance: 'Quality, safety and compliance',
        stakeholders: 'Stakeholder coordination',
        engineeringDiscipline: 'Engineering discipline and specialisation',
        projectScope: 'Project scope and scale',
        technicalDesign: 'Technical design and deliverables',
        technicalDesignDetail: 'Technical design contribution',
        toolsAndSoftware: 'Engineering software and tools',
        standardsAndCodes: 'Engineering standards and codes',
        standardsAndCodesDetail: 'Application of engineering standards',
        siteAndDelivery: 'Site work and project delivery',
        siteAndDeliveryDetail: 'Site and delivery responsibilities',
        qualityAndSafety: 'Engineering quality and safety',
        qualityAndSafetyDetail: 'Quality and safety examples',
        technicalDecisions: 'Technical decision-making and sign-off authority',
        engineeringOutcomes: 'Engineering outcomes',
        registrations: 'Professional registration and credentials',
        projectTypes: 'Architecture project types',
        designStages: 'Architecture design stages',
        designStagesDetail: 'Design-stage contribution',
        designAndDocumentation: 'Architectural drawings and documentation',
        designAndDocumentationDetail: 'Documentation responsibilities',
        softwareAndMethods: 'Architectural software and methods',
        codesAndApprovals: 'Building codes and approvals',
        codesAndApprovalsDetail: 'Planning and approval responsibilities',
        consultantCoordination: 'Consultant and discipline coordination',
        siteAndContractAdmin: 'Site work and contract administration',
        siteAndContractAdminDetail: 'Site and contract-administration authority',
        clientAndStakeholders: 'Client and stakeholder engagement',
        architectureOutcomes: 'Architecture and project outcomes',
        professionalStatus: 'Professional registration and status',
        businessDevelopmentActivities: 'Business development activities',
        hrWorkforceScope: 'HR workforce scope',
        hrEmployeeRelations: 'Employee relations',
        hrSystemsAnalytics: 'HR systems and workforce reporting'
      };
      for (const [field, label] of Object.entries(detailLabels)) {
        const value = cvEvidence(history[field]);
        if (value) lines.push(label + ': ' + value);
      }
      // Unknown interview fields are intentionally excluded. New fields must
      // receive an explicit, profession-appropriate CV label before publication.
      if (scale) lines.push('Operational scale: ' + scale);
      if (controls) lines.push('Financial and operational controls: ' + controls);
      if (achievements) lines.push('Achievements: ' + achievements);
      lines.push('');
    }
    if (prepared.experience) lines.push('RELEVANT EXPERIENCE', prepared.experience, '');
    if (cvSkills.length) lines.push('KEY SKILLS', ...cvSkills.map(skill => '- ' + skill), '');
    if (doctoral) {
      const researchEvidence = academicValue(academicCv.researchExperience || academicCv.thesis);
      if (researchEvidence) lines.push('SELECTED RESEARCH & PROJECT EXPERIENCE', researchEvidence, '');
      const researchSkills = academicValue(academicCv.academicSkills);
      if (researchSkills) lines.push('RESEARCH & TECHNICAL SKILLS', researchSkills, '');
    }
    if (qualification) lines.push('EDUCATION', qualification, '');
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
  const nonFormalExperience = isFact(jp.nonFormalExperience) ? clean(jp.nonFormalExperience) : '';
  const nonFormalExample = isFact(jp.nonFormalExperienceExample) ? clean(jp.nonFormalExperienceExample) : '';
  const hasDescriptiveNonFormalExperience = nonFormalExperience && !/^(?:yes|y|no|n|true|false)$/i.test(nonFormalExperience);
  if (nonFormalExample || hasDescriptiveNonFormalExperience) {
    lines.push('PRACTICAL, VOLUNTEER & PROJECT EXPERIENCE');
    if (hasDescriptiveNonFormalExperience) lines.push(polishPhrase(nonFormalExperience));
    if (nonFormalExample && nonFormalExample !== nonFormalExperience) lines.push(polishPhrase(nonFormalExample));
    lines.push('');
  }
  if (isFact(jp.interests)) lines.push('INTERESTS & ACTIVITIES', polishPhrase(clean(jp.interests)), '');
  const professionalReferences = academicValue(jp.professionalReferences || jp.references);
  if (professionalReferences) lines.push('PROFESSIONAL REFERENCES', professionalReferences, '');
  else if (!academic) lines.push('PROFESSIONAL REFERENCES', 'Available on request', '');
  else if (!academicValue(academicCv.references || academicCv.referencesAndCredentials)) lines.push('ACADEMIC REFERENCES', 'Available on request', '');
  return lines.join('\n').trim();
}

/** Recognise explicit candidate requests to receive their generated CV. */
export function isCvDeliveryCommand(value) {
  const text = String(value || '').trim().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
  return /^(?:(?:please )?(?:send|resend|show|download)(?: me)? (?:my )?cv(?: again)?(?: please)?|(?:can you )?(?:send|resend)(?: me)? (?:a copy of )?(?:my )?cv(?: again)?(?: please)?|(?:i need|i want) (?:another|a new) copy of (?:my )?cv|(?:my cv|cv))$/i.test(text);
}


/** Explicitly request a fresh review draft from the saved job-seeker profile. */
export function isCvRegenerationCommand(value) {
  const text = String(value || '').trim().replace(/[.!?]+$/g, '').replace(/\s+/g, ' ');
  return /^(?:(?:please )?(?:regenerate|rebuild|redo|rewrite|refresh|improve|fix|change|update) (?:my )?cv|(?:please )?(?:make|create) (?:me )?(?:a )?(?:new|better|professional) cv|make (?:my )?cv better|generate (?:my )?cv|generate (?:me )?(?:a )?cv|update my cv draft)$/i.test(text);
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
 * Deterministic pre-release CV audit. Findings distinguish blocking omissions
 * from candidate-confirmation items; it never fabricates dates, metrics,
 * qualifications, NQF levels or referee consent.
 */
export const CV_CLARIFICATION_MAX_QUESTIONS = 4;

const CV_CLARIFICATION_FIELDS = {
  GROSS_MARGIN_SCOPE_CLARIFICATION: { field: 'grossMargin' },
  TURNOVER_SCOPE_CLARIFICATION: { field: 'commercialTurnover' },
  SALES_TARGET_SCOPE_CLARIFICATION: { field: 'salesTargets' },
  TARGET_PERFORMANCE_CONTEXT: { field: 'targetPerformance' },
  HR_SCOPE_CLARIFICATION: { field: 'hrWorkforceScope' },
  BUSINESS_DEVELOPMENT_SCOPE_CLARIFICATION: { field: 'businessDevelopmentActivities' },
  EDUCATION_TITLE_CLARIFICATION: { field: 'qualification' }
};

export function getCvClarificationQueue(audit, { resolvedCodes = [], maxQuestions = CV_CLARIFICATION_MAX_QUESTIONS } = {}) {
  const resolved = new Set(Array.isArray(resolvedCodes) ? resolvedCodes : []);
  const issues = Array.isArray(audit?.issues) ? audit.issues : [];
  return issues
    .filter(issue => CV_CLARIFICATION_FIELDS[issue.code] && !resolved.has(issue.code))
    .map(issue => issue.code)
    .filter((code, index, all) => all.indexOf(code) === index)
    .slice(0, Math.max(0, Math.min(CV_CLARIFICATION_MAX_QUESTIONS, Number(maxQuestions) || CV_CLARIFICATION_MAX_QUESTIONS)));
}

export function getCvClarificationQuestion(code) {
  const questions = {
    GROSS_MARGIN_SCOPE_CLARIFICATION: 'You mentioned a gross margin figure. What does it represent?\n1. The store or business result\n2. A target I was given\n3. A figure I monitored or reported\n4. A result I personally achieved',
    TURNOVER_SCOPE_CLARIFICATION: 'You mentioned turnover. Which best describes the figure?\n1. Typical turnover\n2. A peak period\n3. A target\n4. A figure I monitored or reported\n5. A figure I personally managed',
    SALES_TARGET_SCOPE_CLARIFICATION: 'What was your role with sales targets?\n1. I set the targets\n2. I allocated targets to staff\n3. I monitored progress\n4. I reported results\n5. I contributed to achieving them',
    TARGET_PERFORMANCE_CONTEXT: 'You mentioned meeting or exceeding targets. What period and result can we accurately state? For example: monthly targets, quarterly targets, or a specific number of times.',
    HR_SCOPE_CLARIFICATION: 'Which HR duties did you personally handle?\n1. Performance reviews\n2. Attendance or leave coordination\n3. Recruitment or interviews\n4. Disciplinary processes\n5. HR administration or records\n6. I assisted another manager with these duties',
    BUSINESS_DEVELOPMENT_SCOPE_CLARIFICATION: 'What do you mean by business development?\n1. Supporting existing wholesale accounts\n2. Finding or approaching new customers\n3. Winning new accounts\n4. Preparing quotations or sales proposals\n5. Supporting sales activities',
    EDUCATION_TITLE_CLARIFICATION: 'What exact qualification or course, if any, should appear on your CV? Please give its name and whether it is completed, currently being studied, or was not completed.'
  };
  const question = questions[code];
  if (!question) return null;
  return question + '\n\nReply with an option number or your own words. You can also say *KEEP AS STATED*, *EDIT*, *REMOVE* or *SKIP*.';
}

export function applyCvClarification(jobProfile = {}, code, answer) {
  const profile = jobProfile && typeof jobProfile === 'object' ? JSON.parse(JSON.stringify(jobProfile)) : {};
  const history = profile.employmentHistory && typeof profile.employmentHistory === 'object'
    ? { ...profile.employmentHistory } : {};
  const raw = String(answer || '').trim();
  const action = /^(keep|keep as stated|leave it|leave as is)$/i.test(raw) ? 'KEEP'
    : /^(remove|delete|take it out|omit)$/i.test(raw) ? 'REMOVE'
    : /^(skip|pass|not sure|rather skip)$/i.test(raw) ? 'SKIP'
    : /^(edit|change|correct)$/i.test(raw) ? 'EDIT'
    : 'SET';
  const config = CV_CLARIFICATION_FIELDS[code];
  if (!config) return { jobProfile: profile, action: 'INVALID', resolved: false };
  if (action === 'REMOVE') {
    if (code === 'EDUCATION_TITLE_CLARIFICATION') {
      delete profile.qualification;
    } else if (code === 'BUSINESS_DEVELOPMENT_SCOPE_CLARIFICATION') {
      profile.experienceAndSkills = String(profile.experienceAndSkills || '').replace(/\bbusiness development\b[,; ]*/ig, '').replace(/\s{2,}/g, ' ').trim();
      delete history.businessDevelopmentActivities;
    } else {
      delete history[config.field];
    }
  } else if (action === 'SET') {
    const optionMaps = {
      GROSS_MARGIN_SCOPE_CLARIFICATION: { '1': 'Store or business gross margin result', '2': 'Gross margin target', '3': 'Monitored or reported gross margin', '4': 'Personally achieved gross margin result' },
      TURNOVER_SCOPE_CLARIFICATION: { '1': 'Typical turnover', '2': 'Peak-period turnover', '3': 'Turnover target', '4': 'Monitored or reported turnover', '5': 'Personally managed turnover' },
      SALES_TARGET_SCOPE_CLARIFICATION: { '1': 'Set sales targets', '2': 'Allocated sales targets to staff', '3': 'Monitored sales-target progress', '4': 'Reported sales-target results', '5': 'Contributed to achieving sales targets' },
      HR_SCOPE_CLARIFICATION: { '1': 'Conducted performance reviews', '2': 'Coordinated attendance or leave', '3': 'Assisted with recruitment or interviews', '4': 'Assisted with disciplinary processes', '5': 'Handled HR administration or records', '6': 'Assisted another manager with HR duties' },
      BUSINESS_DEVELOPMENT_SCOPE_CLARIFICATION: { '1': 'Supported existing wholesale accounts', '2': 'Prospected or approached new customers', '3': 'Won new customer accounts', '4': 'Prepared quotations or sales proposals', '5': 'Supported sales activities' }
    };
    const value = optionMaps[code]?.[raw] || raw;
    if (code === 'EDUCATION_TITLE_CLARIFICATION') profile.qualification = value;
    else if (code === 'BUSINESS_DEVELOPMENT_SCOPE_CLARIFICATION') {
      profile.experienceAndSkills = String(profile.experienceAndSkills || '').replace(/\bbusiness development\b/ig, value);
      history.businessDevelopmentActivities = value;
    } else history[config.field] = value;
  }
  if (Object.keys(history).length) profile.employmentHistory = history;
  else if (profile.employmentHistory) delete profile.employmentHistory;
  return { jobProfile: profile, action, resolved: action !== 'EDIT' };
}

export function auditCvQuality({ cvText, jobProfile = {}, name = '', phone = '' } = {}) {
  const text = String(cvText || '').trim();
  const profile = jobProfile && typeof jobProfile === 'object' ? jobProfile : {};
  const issues = [];
  const add = (code, severity, message) => issues.push({ code, severity, message });
  if (!clean(name)) add('MISSING_NAME', 'blocker', 'Candidate name is missing.');
  if (!clean(phone) && !clean(profile.email)) add('MISSING_CONTACT', 'blocker', 'At least one contact method is required.');
  if (!isFact(profile.targetRole)) add('MISSING_TARGET_ROLE', 'blocker', 'A clear target role is required.');
  if (!isFact(profile.experienceAndSkills)) add('MISSING_EXPERIENCE_OR_SKILLS', 'blocker', 'Candidate-supplied experience or relevant skills are required.');
  if (!text) add('EMPTY_CV', 'blocker', 'CV content is empty.');
  // Never deliver an interview transcript, onboarding dump or internal profile
  // record as a candidate CV. This is a hard release blocker, not a warning.
  const rawInterviewMarkers = [
    /\bwork\s+experience\s*\(\s*\d+\s*\/\s*\d+\s*\)\s*:/i,
    /\bworkHistoryInterview\b|\bcommercialTurnoverEvidence\b|\bpeopleManagementFrequency\b|\bGuidedEvidence\b/i,
    /\b(?:give me options|all of the above|all th above|i don't know how to answer|i do not know how to answer|i don't see suggested options)\b/i,
    /\b(?:which|what)\s+(?:HRIS|payroll|ATS|workforce analytics systems|engineering standards|architectural software)\b/i,
    /\b(?:answer options|examples\/options|interview question|candidate response|question \d+ of \d+)\b/i
  ];
  if (rawInterviewMarkers.some(pattern => pattern.test(text))) {
    add('RAW_INTERVIEW_INTAKE_CONTENT', 'blocker', 'The document contains raw interview prompts, intake answers or internal fields. It must be rebuilt as a professional CV before delivery.');
  }
  const education = text.match(/^EDUCATION\n([\s\S]*?)(?=\n[A-Z][A-Z &/(),-]{3,}\n|$)/m)?.[1] || '';
  if (!education) add('MISSING_EDUCATION', 'warning', 'Education details are missing or have not been supplied.');
  else {
    if (!/\b(?:university|college|technikon|school|institute|institution)\b/i.test(education)) {
      add('EDUCATION_INSTITUTION_UNVERIFIED', 'warning', 'Education institution was not supplied; ask the candidate if they want to add it.');
    }
    if (!/\b(?:19|20)\d{2}\b/.test(education)) {
      add('EDUCATION_YEAR_MISSING', 'warning', 'Education year was not supplied; ask the candidate if they want to add it.');
    }
    if (!/\bNQF\s*(?:level\s*)?[1-10]\b/i.test(education)) {
      add('NQF_LEVEL_UNVERIFIED', 'info', 'No NQF level was supplied. Do not infer one from the qualification title.');
    }
  }
  const sourceHistory = profile.employmentHistory && typeof profile.employmentHistory === 'object' ? profile.employmentHistory : {};
  const educationDeclared = clean(profile.qualification || profile.highestEducation);
  if (educationDeclared && !/\b(?:BCom|B\.Com|BSc|B\.Sc|BA|BEng|B\.Eng|LLB|LLM|MBA|MCom|MSc|PhD|National Senior Certificate|Grade 12|matric(?:ulation)?|Bachelor(?:'s)? of [A-Za-z ]+|Master(?:'s)? of [A-Za-z ]+|Doctor of [A-Za-z ]+|National Diploma in [A-Za-z ]+|Higher Certificate in [A-Za-z ]+|Diploma in [A-Za-z ]+|Certificate in [A-Za-z ]+|trade test|artisan)\b/i.test(educationDeclared)) {
    add('EDUCATION_TITLE_CLARIFICATION', 'info', 'The education entry does not identify a qualification title. Ask the candidate what course or qualification, if any, they want listed; do not infer one from an institution name.');
  }
  if (isFact(sourceHistory.grossMargin)) add('GROSS_MARGIN_SCOPE_CLARIFICATION', 'info', 'If the candidate wants this figure included, clarify whether it is a business result, target, monitored figure or personally achieved result.');
  if (isFact(sourceHistory.commercialTurnover)) add('TURNOVER_SCOPE_CLARIFICATION', 'info', 'If the candidate wants this figure included, clarify whether it is typical turnover, a peak, a target or a figure they personally managed.');
  if (isFact(sourceHistory.salesTargets)) add('SALES_TARGET_SCOPE_CLARIFICATION', 'info', 'Clarify whether the candidate set, allocated, monitored, reported on or contributed to sales targets.');
  if (isFact(sourceHistory.targetPerformance)) add('TARGET_PERFORMANCE_CONTEXT', 'info', 'If the candidate wants this claim included, clarify the period and what “met” or “exceeded” means in their role.');
  if (/business development/i.test(String(profile.experienceAndSkills || ''))) add('BUSINESS_DEVELOPMENT_SCOPE_CLARIFICATION', 'info', 'Ask what activities the candidate means by business development; do not upgrade account support or sales assistance into broader responsibility.');
  if (Object.keys(sourceHistory).some(key => /^hr/i.test(key) && isFact(sourceHistory[key]))) add('HR_SCOPE_CLARIFICATION', 'info', 'Clarify which HR duties the candidate personally performed, assisted with or supervised; do not imply full HR ownership.');
  const years = [...text.matchAll(/\b(?:19|20)\d{2}\b/g)].map(match => Number(match[0]));
  if (years.some(year => year > new Date().getFullYear())) {
    add('FUTURE_DATE', 'warning', 'A future year appears in the CV; confirm dates and status.');
  }
  if (/\b(20\d{2}|19\d{2})\s*(?:-|to|–)\s*(20\d{2}|19\d{2})\b/i.test(text)) {
    const ranges = [...text.matchAll(/\b((?:19|20)\d{2})\s*(?:-|to|–)\s*((?:19|20)\d{2})\b/gi)];
    if (ranges.some(match => Number(match[2]) < Number(match[1]))) {
      add('REVERSED_DATE_RANGE', 'blocker', 'At least one date range ends before it starts.');
    }
  }
  if (/\b(?:R|ZAR)\s?\d[\d,]*(?:\.\d{2})?\b|salary expectation/i.test(text)) {
    add('SALARY_IN_CV', 'blocker', 'Salary information must be stored separately and excluded from the CV.');
  }
  if (/\b(?:references|referees)\b/i.test(text) &&
      !/available on request|permission (?:given|granted|confirmed)|agreed to be contacted/i.test(text)) {
    add('REFEREE_PERMISSION_UNCONFIRMED', 'warning', 'Confirm that each named referee has agreed to be contacted.');
  }
  if (!/\b(?:achieved|delivered|improved|increased|reduced|managed|led|developed|implemented|coordinated|maintained|supported|created|analysed|analyzed|resolved|trained)\b/i.test(text)) {
    add('ACHIEVEMENT_EVIDENCE_REVIEW', 'info', 'Review experience for candidate-supplied action-led achievements; add measurable results only when supplied.');
  }
  if (/\b(?:phone|email|contact details)\b/i.test(text) && /\b(?:id number|identity number|passport number|date of birth|marital status|religion|race)\b/i.test(text)) {
    add('SENSITIVE_PERSONAL_DATA', 'warning', 'Remove unnecessary sensitive personal information.');
  }
  return {
    passed: !issues.some(issue => issue.severity === 'blocker'),
    issues,
    counts: {
      blocker: issues.filter(issue => issue.severity === 'blocker').length,
      warning: issues.filter(issue => issue.severity === 'warning').length,
      info: issues.filter(issue => issue.severity === 'info').length
    }
  };
}
