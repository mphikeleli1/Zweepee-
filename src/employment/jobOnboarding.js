/**
 * Deterministic South African job-seeker onboarding.
 * Collects only applicant-supplied facts and persists progress after every answer.
 */
const QUESTIONS = {
  AWAITING_INTENT: 'What kind of work are you looking for? You can describe a job, trade, industry or qualification in your own words.',
  AWAITING_CV: 'Before we build or update anything, do you already have a CV? Please answer yes or no.',
  AWAITING_CV_UPLOAD: 'Please upload your existing CV as a PDF, DOC or DOCX. I will keep the original and use it as the source for your job profile. If you do not want to upload it, reply SKIP.',
  AWAITING_CV_CONFIRMATION: 'I have received your document. Does it contain your CV? Reply CV to confirm, or OTHER if it is another document.',
  DRIVER_LICENSE_CODE: 'What driving licence code do you hold? For example Code 8, Code 10 or Code 14. If you do not have one, say skip.',
  DRIVER_PDP: 'Do you currently have a valid Professional Driving Permit (PDP)? Please answer yes or no.',
  GRAD_QUALIFICATION: 'What qualification do you have, where did you study, and when did you complete it?',
  FIRST_TIME_EDUCATION: 'What is your highest school or college qualification? Include the year if you can.',
  FIRST_TIME_INTERESTS: 'What kind of work interests you? Have you done volunteering, school leadership, projects, sport or informal work?',
  TARGET_ROLE: 'Which specific job titles or roles should mrAI target for you? You can list more than one.',
  CONSTRAINT_WEEKENDS: 'Are you willing and able to work weekends or public holidays when a job requires it? Please answer yes, no or depends.',
  EXPERIENCE_SKILLS: 'Tell me about your work experience and practical skills. Include employers, roles and dates if you remember them. If you have never worked, say so.',
  EDUCATION: 'What is your highest school or college qualification? Include the institution and year if you remember them.',
  LANGUAGES: 'Which languages can you use comfortably at work? For example isiZulu, isiXhosa, Sesotho, Afrikaans or English.',
  EMAIL: 'What email address can employers use to contact you? Reply SKIP if you do not have one.',
  CONSTRAINT_LOCATION: 'Which town or suburb do you live in, and how would you travel to work? Do not send your full home address.',
  WORK_TYPE: 'What work arrangement are you looking for: permanent, contract, temporary, part-time, casual, internship, learnership or any?',
  AVAILABILITY: 'When could you start, and are there days or shifts you cannot work?',
  SALARY_EXPECTATION: 'What monthly pay range are you hoping for? You can say negotiable or prefer not to disclose.',
  EMPLOYMENT_MANDATE: 'May mrAI search for suitable jobs and prepare applications for your approval? You will approve EACH application separately before your CV is shared or an application is submitted. Reply YES or NO.',
  ACADEMIC_RESEARCH_PROFILE: 'Academic CV (1/11): Describe your research focus and doctoral thesis/dissertation. Include the exact title, institution, department, supervisor, completion year and a short summary if relevant. You may reply SKIP to omit details.',
  ACADEMIC_RESEARCH_EXPERIENCE: 'Academic CV (2/11): List research appointments, postdoctoral roles, fellowships, research projects, methods, specialist equipment, software and datasets. Include institutions, titles and dates where possible. Reply SKIP if none.',
  ACADEMIC_TEACHING: 'Academic CV (3/11): Describe teaching, lecturing, tutorials, curriculum design, assessment, student supervision and mentoring. Include course names, level, class sizes and dates where known. Reply SKIP if none.',
  ACADEMIC_PUBLICATIONS: 'Academic CV (4/11): List peer-reviewed journal articles with full citations and DOI/URL where available. Clearly label each as published, accepted/in press, submitted or under review. Never describe an unpublished paper as published. Reply SKIP if none.',
  ACADEMIC_BOOKS: 'Academic CV (5/11): List books, edited volumes and book chapters with full citations, publisher and year. Reply SKIP if none.',
  ACADEMIC_WORKS: 'Academic CV (6/11): List works in progress separately: manuscripts in preparation, submitted work, working papers, datasets, software, policy outputs or other research products. State the exact status. Reply SKIP if none.',
  ACADEMIC_FUNDING: 'Academic CV (7/11): List scholarships, fellowships, grants, awards and prizes. Include funder, award name, amount if relevant, year and your role as lead/co-investigator/recipient. Reply SKIP if none.',
  ACADEMIC_PRESENTATIONS: 'Academic CV (8/11): List conference papers, posters, invited talks and keynote presentations. Include title, event, location and date, and identify oral presentation versus poster. Reply SKIP if none.',
  ACADEMIC_SERVICE: 'Academic CV (9/11): List editorial work, peer review, journal or conference committees, professional memberships, academic administration, community engagement and patents. Include dates and roles. Reply SKIP if none.',
  ACADEMIC_SKILLS: 'Academic CV (10/11): Add specialist research and technical skills, software, laboratory or field methods, data analysis tools, supervision, student mentoring and relevant professional training. Include proficiency or level where possible. Reply SKIP if none.',
  ACADEMIC_CREDENTIALS: 'Academic CV (11/11): Add academic referees who have agreed to be contacted (name, title, institution, relationship, email and phone), ORCID, professional website and relevant professional registrations. Reply SKIP for anything you do not want included.'
};


// Role-specific interview banks. The engine selects one professional path, then
// inserts evidence-seeking follow-ups only when an answer makes them useful.
const WORK_HISTORY_BANKS = {
  engineering: [
    ['employerAndTitle','Which employer engaged you, what was your exact engineering title, and what engineering discipline did you work in?'],
    ['dates','What were your employment dates and the projects or sites you worked on during that period?'],
    ['engineeringDiscipline','Which discipline and specialisation: civil, mechanical, electrical, structural, chemical, mining, software or another? What systems or assets did you work on?'],
    ['projectScope','Describe the main projects: purpose, approximate value or scale if known, project stage, your role and the size of the team.'],
    ['technicalDesign','What designs, calculations, specifications, drawings, models or technical solutions did you personally produce or review?'],
    ['toolsAndSoftware','Which engineering software, instruments, modelling tools, programming languages or technical systems did you use, and at what level?'],
    ['standardsAndCodes','Which engineering standards, codes, regulations or client specifications did your work have to meet? Give examples you actually applied.'],
    ['siteAndDelivery','What site work did you personally perform: surveys, inspections, installation, construction supervision, testing, commissioning or handover?'],
    ['qualityAndSafety','What quality assurance, risk, safety or compliance duties did you personally carry out? What authority did you hold?'],
    ['technicalDecisions','Which technical decisions could you make and sign off yourself, and which required a senior or professionally registered engineer?'],
    ['stakeholders','Which clients, contractors, consultants, technicians or authorities did you coordinate with? What did you personally handle?'],
    ['engineeringOutcomes','Give specific engineering outcomes: reliability, cost, time, performance, defects, efficiency or delivery improvements. What evidence supports each result?'],
    ['registrations','What professional registrations, candidate status, licences, certifications or engineering memberships do you hold? Give the exact status and registration body.']
  ],
  architecture: [
    ['employerAndTitle','Which practice or employer did you work for, what was your exact title, and were you working as an architect, architectural technologist, candidate or another role?'],
    ['dates','What were your employment dates, and which projects did you work on during that period?'],
    ['projectTypes','What building or project types did you work on: residential, commercial, public, industrial, healthcare, education or mixed-use? Give examples.'],
    ['projectScope','For your strongest projects, what was the approximate size, value or complexity, project stage and your personal responsibility?'],
    ['designStages','Which project stages did you personally work through: concept, design development, documentation, tender, construction or close-out? Describe your contribution.'],
    ['designAndDocumentation','What drawings, specifications, schedules, models, details or presentations did you personally prepare or coordinate?'],
    ['softwareAndMethods','Which CAD, BIM, visualisation, rendering or project-management tools did you use? State your actual proficiency and tasks.'],
    ['codesAndApprovals','Which building regulations, SANS standards, municipal requirements, zoning rules or planning approvals did you work with? What did you personally submit or coordinate?'],
    ['consultantCoordination','Which consultants and disciplines did you coordinate, and how did you resolve design clashes or technical issues?'],
    ['siteAndContractAdmin','Did you attend site, inspect work, respond to RFIs, assess progress, administer contracts or certify work? Clarify exactly what you were authorised to do.'],
    ['clientAndStakeholders','What direct client, contractor, authority or community interaction did you handle? Give examples.'],
    ['architectureOutcomes','What design, approval, cost, programme, sustainability or construction outcomes can you demonstrate?'],
    ['professionalStatus','What SACAP registration category, candidate status, qualifications or other professional memberships do you hold? State exact current status.']
  ],
  retail: [
    ['employerAndTitle','Which company did you work for, and what was your exact job title there?'],
    ['dates','What were your employment dates there? Give the start and end month/year if you remember them.'],
    ['industryAndEnvironment','Was it a supermarket, FMCG wholesaler, convenience retailer or another type of operation?'],
    ['departmentAndProducts','Which department did you manage, and what types of products did it cover?'],
    ['customerSegments','Did you serve business customers, walk-in retail customers, or both?'],
    ['teamAndLeadership','How many employees did you lead, how many reported directly to you, and what did you personally supervise?'],
    ['salesTargets','Were you responsible for setting, allocating, monitoring or only contributing to departmental and individual sales targets?'],
    ['targetPerformance','Did your department regularly meet or exceed its sales targets? Give the period and evidence you can substantiate.'],
    ['dailySalesMonitoring','How did you monitor daily turnover and sales performance against targets?'],
    ['commercialTurnover','What was the approximate monthly turnover under your department’s responsibility? Was that typical, a peak, or a target?'],
    ['productRange','Approximately how many product lines or SKUs did your department manage?'],
    ['grossMargin','What gross-profit margin was monitored or maintained, and what was your personal contribution to it?'],
    ['stockManagement','Which stock duties did you personally handle: ordering, receiving, replenishment, expiry dates, stock rotation or inventory monitoring?'],
    ['supplierManagement','Did you negotiate supplier prices or trading terms, check invoices, and follow up on supplier orders or deliveries? What could you approve?'],
    ['financialControls','Did you personally handle cash-ups, banking, financial reconciliations or departmental expense controls?'],
    ['customerService','What customer complaints or service escalations did you personally resolve?'],
    ['accountManagement','Did you manage wholesale accounts, prepare quotations or bulk orders, negotiate customer discounts, or assist with credit and invoicing queries?'],
    ['peopleManagement','Did you train staff, manage schedules and attendance, monitor performance, or participate in recruitment? Which were regular duties?'],
    ['storeOperations','Did you oversee opening and closing, daily store operations, company standards, health and safety or compliance?'],
    ['reporting','What sales, stock or operational reports did you prepare or present, and to whom?'],
    ['decisionAuthority','Which decisions could you make independently, which did you recommend or assist with, and which required senior-management approval?'],
    ['achievements','What awards, recognition or measurable results did you achieve? Include only details you can support.']
  ],
  general: [
    ['employerAndTitle','Which employer did you work for, and what was your exact job title and department?'],
    ['dates','What were your employment dates and the main roles or projects you handled?'],
    ['workEnvironment','What industry, workplace and type of operation was it?'],
    ['coreResponsibilities','Walk me through your most important day-to-day responsibilities. Which tasks did you personally perform?'],
    ['toolsAndSystems','What specialist tools, equipment, software, systems or methods did you use? What could you do independently?'],
    ['teamAndLeadership','Did you lead, supervise, train or coordinate others? How many, how many reported directly to you, and what did you oversee?'],
    ['scopeAndScale','What was the scale of your work: customers, cases, projects, budgets, assets, volumes or service levels? Give figures only if known.'],
    ['qualityAndCompliance','What quality, safety, regulatory or operational standards did you personally apply or monitor?'],
    ['decisionAuthority','What decisions could you make independently, what did you recommend, and what required approval?'],
    ['stakeholders','Who did you work with internally and externally, and what did you personally handle?'],
    ['achievements','What results, improvements, recognition or awards did you achieve? Add measurable figures only when you can support them.']
  ]
};

function getWorkHistoryQuestions(state = {}) {
  const profile = state.data || {};
  const role = [profile.targetRole, profile.intent, profile.experienceAndSkills].filter(Boolean).join(' ');
  const bank = /\b(architect|architecture|architectural technologist|sacap)\b/i.test(role) ? 'architecture'
    : /\b(engineer|engineering|civil|mechanical|electrical|structural|chemical|mining engineer|software engineer)\b/i.test(role) ? 'engineering'
      : /\b(retail|store|shop|supermarket|wholesale|fmcg|department manager|store manager|branch manager|merchandis)\b/i.test(role) ? 'retail' : 'general';
  return WORK_HISTORY_BANKS[bank].map(([field, prompt]) => ({ field, prompt }));
}

function getAdaptiveFollowUp(question, answer) {
  const value = String(answer || '').trim();
  if (!value || SKIP.test(value)) return null;
  const yesOnly = /^(yes|y|yeah|yep|occasionally|sometimes|assisted|helped)$/i.test(value);
  if (yesOnly) {
    const prompts = {
      teamAndLeadership: 'How many people were in the team, how many reported directly to you, and what did you personally supervise or coordinate?',
      technicalDesign: 'Which specific designs, calculations or technical documents did you personally produce, and which were reviewed or signed off by someone else?',
      standardsAndCodes: 'Name one standard or code you applied and describe how you used it in your work.',
      siteAndDelivery: 'Which site or delivery activities did you personally carry out, and what was your exact responsibility?',
      qualityAndSafety: 'Give one practical example of a quality, safety or compliance check you personally completed.',
      designStages: 'Which stage did you personally contribute to, and what deliverable did you produce at that stage?',
      designAndDocumentation: 'Which drawing or document types did you personally prepare, and who checked or approved them?',
      codesAndApprovals: 'Which approval or submission did you personally prepare or coordinate, and who had final authority?',
      siteAndContractAdmin: 'What did you personally do on site, and were you authorised to inspect, instruct, certify or only report issues?',
      supplierManagement: 'What did you personally negotiate or recommend, and who had final approval?',
      peopleManagement: 'Which people-management tasks did you perform regularly, and which did you only assist with occasionally?',
      customerService: 'Describe one difficult complaint you personally resolved and the outcome.',
      financialControls: 'Which financial controls did you personally operate, and who approved or reconciled the final figures?'
    };
    return prompts[question.field] ? { field: question.field + 'Detail', prompt: prompts[question.field] } : null;
  }
  if (question.field === 'teamAndLeadership' && !/direct|reported|reporting/i.test(value)) {
    return { field: 'directReports', prompt: 'How many people reported directly to you, as distinct from the wider team you coordinated or supervised?' };
  }
  if (/\b(occasionally|sometimes|once in a while)\b/i.test(value)) {
    return { field: question.field + 'Frequency', prompt: 'How often did that happen, and was it a supporting duty rather than one of your regular responsibilities?' };
  }
  if (/\b(assist(?:ed)?|help(?:ed)?|support(?:ed)?|contribut(?:ed|ing))\b/i.test(value) &&
      !/\b(final|approval|approved|sign.?off|authority|senior|manager)\b/i.test(value)) {
    return { field: question.field + 'Boundary', prompt: 'To describe your contribution accurately, what did you personally do, what did the senior person or team do, and who held final responsibility or approval?' };
  }
  if (/(?:\bR\s?\d|\b\d[\d,]*\s?(?:million|thousand)|\b\d+(?:\.\d+)?\s?%|\b\d[\d,]*\s?(?:employees|staff|people|skus|projects))/i.test(value)) {
    return { field: question.field + 'Evidence', prompt: 'Is that figure approximate or exact, and does it describe a typical result, a peak, a target or a one-off? Please clarify only what you know.' };
  }
  if (question.field === 'decisionAuthority' && /\b(assist|help|recommend|insight|senior)\b/i.test(value)) {
    return { field: 'approvalBoundary', prompt: 'Which decisions did senior management retain final approval over, and what decisions could you make without asking them?' };
  }
  return null;
}

export function isWorkHistoryInterviewCommand(value) {
  return /^(?:update|add|complete) my work experience$|^update my employment history$/i
    .test(String(value || '').trim().replace(/[.!?]+$/, ''));
}

export function getWorkHistoryInterviewQuestion(state = {}) {
  const interview = state?.data?.workHistoryInterview || { index: 0, questions: [] };
  const questions = interview.questions?.length ? interview.questions : getWorkHistoryQuestions(state);
  const item = questions[interview.index];
  if (!item) return null;
  return `Work experience (${interview.index + 1}/${questions.length}): ${item.prompt} Reply SKIP if you do not know or do not want to include this. You can reply DONE to save what we have.`;
}


const EDUCATION_UPDATE_QUESTION = 'What exact qualification should appear on your CV, which institution awarded it, and what year did you complete it? Include an NQF level only if you have verified it. You can reply SKIP if you do not want to change the saved education details.';

export function isEducationUpdateCommand(value) {
  return /^(?:update|add|correct) my education$|^update my qualification$/i
    .test(String(value || '').trim().replace(/[.!?]+$/, ''));
}

export function isAcademicCvUpdateCommand(text) {
  return /^(?:update|add|complete) my academic (?:cv|profile|details)$/i.test(
    String(text || '').trim().replace(/[.!?]+$/, '')
  );
}

export function isCvReplacementCommand(text) {
  return /^(?:replace|update) my cv$/i.test(String(text || '').trim().replace(/[.!?]+$/, ''));
}

export function isDeterministicJobSearchRequest(text) {
  const input = String(text || '').replace(/[.!?]+$/, '').trim();
  return /^(?:i(?:['’]?m| am) looking for (?:a )?jobs?|looking for (?:a )?jobs?|i need (?:a )?jobs?|find me (?:a )?jobs?|help me find (?:a )?jobs?|i want to find (?:a )?jobs?|job search)$/i.test(input);
}

export function getJobSeekerCurrentQuestion(step) {
  return QUESTIONS[String(step || '')] || null;
}

// These are answer contracts for constrained fields, not message/command vocabularies.
export function getJobSeekerAnswerContract(step) {
  if (step === 'CONSTRAINT_WEEKENDS') return { type: 'choice', values: ['yes', 'no', 'depends', 'skip'] };
  if (step === 'DRIVER_PDP') return { type: 'choice', values: ['yes', 'no', 'skip'] };
  if (step === 'EMPLOYMENT_MANDATE') return { type: 'choice', values: ['yes', 'no', 'skip'] };
  if (step === 'AWAITING_CV') return { type: 'choice', values: ['yes', 'no', 'skip'] };
  if (step === 'AWAITING_CV_CONFIRMATION') return { type: 'choice', values: ['cv', 'other'] };
  return { type: 'free_text' };
}

const SKIP = /^(skip|none|not applicable|n\/a|prefer not to say|prefer not to disclose)$/i;
const YES = /^(yes|y|yeah|yep|i do|i have)$/i;
const NO = /^(no|n|nope|i don't|i do not|i have not)$/i;

/**
 * CV-first onboarding is for genuinely new candidates. A durable candidate
 * profile or a previously generated CV draft means mrAI already has work to
 * continue; do not ask that returning candidate to upload a CV as a new user.
 */
export function shouldAskForExistingCv({ hasDurableCandidate = false, state = {} } = {}) {
  if (hasDurableCandidate) return false;
  const approval = String(state?.data?.cvApproval || '').trim().toUpperCase();
  const hasGeneratedCv = ['PENDING_REVIEW', 'APPROVED', 'CHANGES_REQUESTED'].includes(approval) ||
    Boolean(state?.data?.cvGeneratedAt);
  return !hasGeneratedCv;
}

/** Restore the next missing profile field for a returning candidate. */
export function getReturningCandidateStep(state = {}) {
  const data = state?.data && typeof state.data === 'object' ? state.data : {};
  if (!String(data.targetRole || '').trim()) return 'TARGET_ROLE';
  if (!String(data.experienceAndSkills || '').trim()) return 'EXPERIENCE_SKILLS';
  return 'COMPLETED';
}

export class JobSeekerOnboardingEngine {
  constructor(kvUsers) {
    this.kvUsers = kvUsers;
    this.inMemoryStates = new Map();
  }

  async getOnboardingState(waId) {
    const key = `job_onboard:${waId}`;
    if (this.kvUsers) {
      const data = await this.kvUsers.get(key);
      if (data) {
        try {
          const parsed = JSON.parse(data);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
              typeof parsed.step === 'string' && parsed.data && typeof parsed.data === 'object' &&
              !Array.isArray(parsed.data)) return parsed;
        } catch {}
        // Corrupt or structurally invalid state must not trap ordinary WhatsApp
        // messages inside a broken onboarding flow. Remove only this bad state.
        await this.kvUsers.delete(key);
      }
    }
    return this.inMemoryStates.get(key) || { step: 'AWAITING_INTENT', data: {} };
  }

  async saveOnboardingState(waId, state) {
    const key = `job_onboard:${waId}`;
    if (this.kvUsers) await this.kvUsers.put(key, JSON.stringify(state), { expirationTtl: 86400 * 90 });
    else this.inMemoryStates.set(key, state);
  }

  async handleJobSeekerMessage(waId, text = '') {
    const input = String(text || '').trim();
    let state = await this.getOnboardingState(waId);
    state.data ||= {};

    if (/^(pause)$/i.test(input)) {
      state.isPaused = true;
      await this.saveOnboardingState(waId, state);
      return { text: '⏸️ Your progress is saved. Reply RESUME when you are ready to continue.' };
    }
    if (state.isPaused) {
      if (!/^(resume|continue)$/i.test(input)) return { text: 'Your job profile is paused. Reply RESUME to continue.' };
      state.isPaused = false;
      await this.saveOnboardingState(waId, state);
      return { text: `▶️ Welcome back. ${QUESTIONS[state.step] || QUESTIONS.AWAITING_INTENT}` };
    }
    // A greeting is not an onboarding answer. Keep the saved step unchanged
    // and show the user the question they still need to answer.
    if (/^(hi|hello|hey|hiya|howzit|good morning|good afternoon|good evening)[!.?, ]*$/i.test(input)) {
      return { text: `Hi! 👋 Your job profile progress is saved. ${QUESTIONS[state.step] || QUESTIONS.AWAITING_INTENT}` };
    }
    if (!input) return { text: QUESTIONS[state.step] || QUESTIONS.AWAITING_INTENT };



    if (state.step === 'EDUCATION_UPDATE') {
      if (!SKIP.test(input)) {
        state.data.qualification = input;
        state.data.highestEducation = input;
      }
      state.step = 'COMPLETED';
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return {
        completed: true,
        profileUpdateCompleted: true,
        educationUpdateCompleted: true,
        candidateProfile: { ...state.data },
        text: 'Your education details have been saved.'
      };
    }

    if (state.step === 'WORK_HISTORY_INTERVIEW') {
      const interview = state.data.workHistoryInterview || { index: 0, answers: {}, questions: getWorkHistoryQuestions(state) };
      interview.answers ||= {};
      interview.questions ||= getWorkHistoryQuestions(state);
      const finish = async () => {
        state.data.employmentHistory = { ...(state.data.employmentHistory || {}), ...interview.answers, updatedAt: Date.now() };
        delete state.data.workHistoryInterview;
        state.step = 'COMPLETED';
        state.completedAt = Date.now();
        await this.saveOnboardingState(waId, state);
        return { completed: true, profileUpdateCompleted: true, candidateProfile: { ...state.data }, text: 'Your work-history details have been saved to your job profile. I have kept your responsibilities and approval limits exactly as you described them.' };
      };
      if (/^done$/i.test(input)) return finish();
      const question = interview.questions[interview.index];
      if (!question) return finish();
      interview.answers[question.field] = SKIP.test(input) ? '' : input;
      const followUp = getAdaptiveFollowUp(question, input);
      interview.index += 1;
      if (followUp && !Object.prototype.hasOwnProperty.call(interview.answers, followUp.field) &&
          !interview.questions.some(item => item.field === followUp.field)) {
        interview.questions.splice(interview.index, 0, followUp);
      }
      state.data.workHistoryInterview = interview;
      if (interview.index >= interview.questions.length) return finish();
      await this.saveOnboardingState(waId, state);
      return { text: getWorkHistoryInterviewQuestion(state) };
    }

    const answer = SKIP.test(input) ? '' : input;
    const setAnswer = (field) => { state.data[field] = answer; };
    const nextStep = {
      DRIVER_LICENSE_CODE: 'DRIVER_PDP',
      DRIVER_PDP: 'TARGET_ROLE',
      GRAD_QUALIFICATION: 'TARGET_ROLE',
      FIRST_TIME_EDUCATION: 'FIRST_TIME_INTERESTS',
      FIRST_TIME_INTERESTS: 'TARGET_ROLE',
      TARGET_ROLE: 'EXPERIENCE_SKILLS',
      CONSTRAINT_WEEKENDS: 'TARGET_ROLE',
      EXPERIENCE_SKILLS: state.seekerType === 'GRADUATE' || state.seekerType === 'FIRST_TIME' ? 'LANGUAGES' : 'EDUCATION',
      EDUCATION: 'LANGUAGES',
      LANGUAGES: 'EMAIL',
      EMAIL: 'CONSTRAINT_LOCATION',
      CONSTRAINT_LOCATION: 'WORK_TYPE',
      WORK_TYPE: 'AVAILABILITY',
      AVAILABILITY: 'SALARY_EXPECTATION',
      SALARY_EXPECTATION: 'EMPLOYMENT_MANDATE',
      EMPLOYMENT_MANDATE: 'COMPLETED',
      ACADEMIC_RESEARCH_PROFILE: 'ACADEMIC_RESEARCH_EXPERIENCE',
      ACADEMIC_RESEARCH_EXPERIENCE: 'ACADEMIC_TEACHING',
      ACADEMIC_TEACHING: 'ACADEMIC_PUBLICATIONS',
      ACADEMIC_PUBLICATIONS: 'ACADEMIC_BOOKS',
      ACADEMIC_BOOKS: 'ACADEMIC_WORKS',
      ACADEMIC_WORKS: 'ACADEMIC_FUNDING',
      ACADEMIC_FUNDING: 'ACADEMIC_PRESENTATIONS',
      ACADEMIC_PRESENTATIONS: 'ACADEMIC_SERVICE',
      ACADEMIC_SERVICE: 'ACADEMIC_SKILLS',
      ACADEMIC_SKILLS: 'ACADEMIC_CREDENTIALS',
      ACADEMIC_CREDENTIALS: 'COMPLETED',
      AWAITING_CV: 'CONSTRAINT_WEEKENDS'
    };
    const stepField = {
      DRIVER_LICENSE_CODE: 'licenseCode', DRIVER_PDP: 'hasPdp',
      GRAD_QUALIFICATION: 'qualification', FIRST_TIME_EDUCATION: 'highestEducation',
      FIRST_TIME_INTERESTS: 'interests', TARGET_ROLE: 'targetRole',
      CONSTRAINT_WEEKENDS: 'workWeekends', EXPERIENCE_SKILLS: 'experienceAndSkills',
      EDUCATION: 'highestEducation', LANGUAGES: 'languages', EMAIL: 'email',
      CONSTRAINT_LOCATION: 'locationAndTransport', WORK_TYPE: 'workType',
      AVAILABILITY: 'availability', SALARY_EXPECTATION: 'salaryExpectation',
      EMPLOYMENT_MANDATE: 'applicationMandate',
      ACADEMIC_RESEARCH_PROFILE: 'academicResearchProfile',
      ACADEMIC_RESEARCH_EXPERIENCE: 'academicResearchExperience',
      ACADEMIC_TEACHING: 'academicTeachingExperience',
      ACADEMIC_PUBLICATIONS: 'academicPublications',
      ACADEMIC_BOOKS: 'academicBooks',
      ACADEMIC_WORKS: 'academicWorks',
      ACADEMIC_FUNDING: 'academicFunding',
      ACADEMIC_PRESENTATIONS: 'academicPresentations',
      ACADEMIC_SERVICE: 'academicService',
      ACADEMIC_SKILLS: 'academicSkills',
      ACADEMIC_CREDENTIALS: 'academicCredentials'
    };
    const ask = async (requestedStep, message = QUESTIONS[requestedStep]) => {
      let candidateStep = requestedStep;
      const visited = new Set();
      while (candidateStep && candidateStep !== 'COMPLETED' && !visited.has(candidateStep)) {
        visited.add(candidateStep);
        const field = stepField[candidateStep];
        if (!field || !Object.prototype.hasOwnProperty.call(state.data, field)) break;
        candidateStep = nextStep[candidateStep] || 'COMPLETED';
      }
      if (candidateStep === 'COMPLETED') {
        state.step = 'COMPLETED';
        state.completedAt ||= Date.now();
        await this.saveOnboardingState(waId, state);
        return {
          completed: true,
          seekerType: state.seekerType || 'GENERAL',
          candidateProfile: { ...state.data },
          text: 'Your saved job-seeker profile is up to date.'
        };
      }
      state.step = candidateStep;
      await this.saveOnboardingState(waId, state);
      return { text: candidateStep === requestedStep ? message : QUESTIONS[candidateStep] };
    };

    if (state.step === 'AWAITING_INTENT') {
      if (!answer) return { text: QUESTIONS.AWAITING_INTENT };
      state.data.intent = answer;
      const lower = answer.toLowerCase();
      if (/\b(driver|driving|truck|taxi|delivery|code\s*(8|10|14)|pdp)\b/.test(lower)) {
        state.seekerType = 'DRIVER';
        return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
      }
      if (/\b(graduate|degree|diploma|bsc|bcom|honours|masters|engineer|advocate)\b/.test(lower)) {
        state.seekerType = 'GRADUATE';
        return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
      }
      if (/\b(first.?time|never worked|no work experience|matric|grade 12|school leaver)\b/.test(lower)) {
        state.seekerType = 'FIRST_TIME';
        return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
      }
      state.seekerType = 'GENERAL';
      return ask('AWAITING_CV', QUESTIONS.AWAITING_CV);
    }


    if (state.step === 'AWAITING_CV') {
      if (!YES.test(input) && !NO.test(input) && !SKIP.test(input)) {
        return { text: 'Please answer yes or no. Do you already have a CV?' };
      }
      state.data.hasExistingCv = YES.test(input);
      if (state.data.hasExistingCv) {
        state.step = 'AWAITING_CV_UPLOAD';
        await this.saveOnboardingState(waId, state);
        return { text: QUESTIONS.AWAITING_CV_UPLOAD };
      }
      const next = state.seekerType === 'DRIVER' ? 'DRIVER_LICENSE_CODE'
        : state.seekerType === 'GRADUATE' ? 'GRAD_QUALIFICATION'
          : state.seekerType === 'FIRST_TIME' ? 'FIRST_TIME_EDUCATION' : 'CONSTRAINT_WEEKENDS';
      return ask(next);
    }
    if (state.step === 'AWAITING_CV_UPLOAD') {
      if (SKIP.test(input)) {
        state.data.hasExistingCv = false;
        const next = state.seekerType === 'DRIVER' ? 'DRIVER_LICENSE_CODE'
          : state.seekerType === 'GRADUATE' ? 'GRAD_QUALIFICATION'
            : state.seekerType === 'FIRST_TIME' ? 'FIRST_TIME_EDUCATION' : 'CONSTRAINT_WEEKENDS';
        return ask(next);
      }
      return { text: QUESTIONS.AWAITING_CV_UPLOAD };
    }
    if (state.step === 'AWAITING_CV_CONFIRMATION') {
      if (!/^cv$/i.test(input) && !/^other$/i.test(input)) {
        return { text: QUESTIONS.AWAITING_CV_CONFIRMATION };
      }
      if (state.data.cvReplacementPending === true && /^other$/i.test(input)) {
        delete state.data.cvReplacementPending;
        delete state.data.pendingCvDocument;
        state.step = 'COMPLETED';
        await this.saveOnboardingState(waId, state);
        return { text: 'No problem. I have cancelled the CV replacement. Your existing saved CV and its approval status are unchanged.' };
      }
      state.data.hasExistingCv = /^cv$/i.test(input);
      if (state.data.hasExistingCv) state.data.cvDocumentConfirmed = true;
      else delete state.data.cvDocumentConfirmed;
      const next = state.seekerType === 'DRIVER' ? 'DRIVER_LICENSE_CODE'
        : state.seekerType === 'GRADUATE' ? 'GRAD_QUALIFICATION'
          : state.seekerType === 'FIRST_TIME' ? 'FIRST_TIME_EDUCATION' : 'CONSTRAINT_WEEKENDS';
      return ask(next);
    }

    if (state.step === 'DRIVER_LICENSE_CODE') {
      setAnswer('licenseCode');
      return ask('DRIVER_PDP', QUESTIONS.DRIVER_PDP);
    }
    if (state.step === 'DRIVER_PDP') {
      if (!YES.test(input) && !NO.test(input) && !SKIP.test(input)) return { text: 'Please answer yes or no. Do you currently have a valid PDP?' };
      state.data.hasPdp = YES.test(input) ? true : NO.test(input) ? false : null;
      return ask('TARGET_ROLE');
    }
    if (state.step === 'GRAD_QUALIFICATION') {
      setAnswer('qualification');
      return ask('TARGET_ROLE');
    }
    if (state.step === 'FIRST_TIME_EDUCATION') {
      setAnswer('highestEducation');
      return ask('FIRST_TIME_INTERESTS');
    }
    if (state.step === 'FIRST_TIME_INTERESTS') {
      setAnswer('interests');
      return ask('TARGET_ROLE');
    }
    if (state.step === 'CV_REPAIR_TARGET_ROLE') {
      if (!answer) return { text: QUESTIONS.TARGET_ROLE };
      setAnswer('targetRole');
      if (state.cvRepairNeedsExperience) {
        state.step = 'CV_REPAIR_EXPERIENCE_SKILLS';
        await this.saveOnboardingState(waId, state);
        return { text: QUESTIONS.EXPERIENCE_SKILLS };
      }
      state.step = 'COMPLETED';
      delete state.cvRepairNeedsExperience;
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return { completed: true, cvRepairCompleted: true, seekerType: state.seekerType || 'GENERAL', candidateProfile: { ...state.data }, text: 'Your corrected job title has been saved.' };
    }
    if (state.step === 'CV_REPAIR_EXPERIENCE_SKILLS') {
      if (!answer) return { text: QUESTIONS.EXPERIENCE_SKILLS };
      setAnswer('experienceAndSkills');
      state.step = 'COMPLETED';
      delete state.cvRepairNeedsExperience;
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return { completed: true, cvRepairCompleted: true, seekerType: state.seekerType || 'GENERAL', candidateProfile: { ...state.data }, text: 'Your corrected work history and skills have been saved.' };
    }
    if (state.step === 'TARGET_ROLE') {
      setAnswer('targetRole');
      return ask('EXPERIENCE_SKILLS');
    }
    if (state.step === 'CONSTRAINT_WEEKENDS') {
      if (!YES.test(input) && !NO.test(input) && !/^(depends|maybe)$/i.test(input) && !SKIP.test(input)) {
        return { text: 'Please answer yes, no or depends. Are weekends and public holidays possible for you?' };
      }
      state.data.workWeekends = YES.test(input) ? true : NO.test(input) ? false : null;
      return ask('TARGET_ROLE');
    }
    if (state.step === 'EXPERIENCE_SKILLS') {
      setAnswer('experienceAndSkills');
      return state.seekerType === 'GRADUATE' || state.seekerType === 'FIRST_TIME' ? ask('LANGUAGES') : ask('EDUCATION');
    }
    if (state.step === 'EDUCATION') {
      setAnswer('highestEducation');
      return ask('LANGUAGES');
    }
    if (state.step === 'LANGUAGES') {
      setAnswer('languages');
      return ask('EMAIL');
    }
    if (state.step === 'EMAIL') {
      if (answer && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(answer)) {
        return { text: 'That email address does not look complete. Please enter it again, or reply SKIP.' };
      }
      setAnswer('email');
      return ask('CONSTRAINT_LOCATION');
    }
    if (state.step === 'CONSTRAINT_LOCATION') {
      setAnswer('locationAndTransport');
      return ask('WORK_TYPE');
    }
    if (state.step === 'WORK_TYPE') {
      setAnswer('workType');
      return ask('AVAILABILITY');
    }
    if (state.step === 'AVAILABILITY') {
      setAnswer('availability');
      return ask('SALARY_EXPECTATION');
    }
    if (state.step === 'SALARY_EXPECTATION') {
      setAnswer('salaryExpectation');
      state.step = 'COMPLETED';
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return await ask('EMPLOYMENT_MANDATE');
    }

    if (state.step.startsWith('ACADEMIC_')) {
      const field = stepField[state.step];
      state.data.academicCv ||= {};
      const academicField = {
        ACADEMIC_RESEARCH_PROFILE: 'thesis',
        ACADEMIC_RESEARCH_EXPERIENCE: 'researchExperience',
        ACADEMIC_TEACHING: 'teachingExperience',
        ACADEMIC_PUBLICATIONS: 'peerReviewedPublications',
        ACADEMIC_BOOKS: 'booksAndChapters',
        ACADEMIC_WORKS: 'worksInProgress',
        ACADEMIC_FUNDING: 'grants',
        ACADEMIC_PRESENTATIONS: 'presentations',
        ACADEMIC_SERVICE: 'academicService',
        ACADEMIC_SKILLS: 'academicSkills',
        ACADEMIC_CREDENTIALS: 'referencesAndCredentials'
      }[state.step];
      if (field && academicField) {
        state.data[field] = answer;
        if (answer) state.data.academicCv[academicField] = answer;
      }
      if (state.step === 'ACADEMIC_CREDENTIALS') {
        state.step = 'COMPLETED';
        state.completedAt = Date.now();
        await this.saveOnboardingState(waId, state);
        return {
          completed: true,
          seekerType: state.seekerType || 'GENERAL',
          candidateProfile: { ...state.data },
          text: 'Your academic profile is saved. I can now prepare a role-specific academic CV. I will keep publication status and all supplied details exactly as provided.'
        };
      }
      const next = nextStep[state.step];
      state.step = next;
      await this.saveOnboardingState(waId, state);
      return { text: QUESTIONS[next] };
    }

    if (state.step === 'EMPLOYMENT_MANDATE') {
      if (!YES.test(input) && !NO.test(input) && !SKIP.test(input)) {
        return { text: 'Please reply YES or NO. May mrAI search for suitable jobs and prepare applications for your approval? You will approve each application separately.' };
      }
      const authorised = YES.test(input);
      state.data.employerOutreachConsent = false;
      state.data.applicationMandate = authorised;
      state.data.consentAt = authorised ? Date.now() : null;
      state.data.consentVersion = 'employment-search-and-prepare-v2';
      const needsAcademicCv = /\b(phd|doctorate|doctoral|dphil)\b/i.test([state.data.qualification, state.data.highestEducation, state.data.intent].filter(Boolean).join(' ')) ||
        /\b(lecturer|professor|postdoctoral|postdoc|research fellow|researcher|academic|faculty)\b/i.test(String(state.data.targetRole || ''));
      if (needsAcademicCv) {
        state.step = 'ACADEMIC_RESEARCH_PROFILE';
        await this.saveOnboardingState(waId, state);
        return { text: QUESTIONS.ACADEMIC_RESEARCH_PROFILE };
      }
      state.step = 'COMPLETED';
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return {
        completed: true,
        seekerType: state.seekerType || 'GENERAL',
        candidateProfile: { ...state.data },
        text: authorised
          ? '✅ Your job-seeker profile is saved. mrAI can now search credible opportunities and prepare applications. Before any CV is shared or application is submitted, we will show you the specific vacancy and ask for your separate YES. A job is never guaranteed.'
          : '✅ Your job-seeker profile is saved. We can build your CV and show you opportunities. We will not prepare applications for submission or share your profile unless you enable that service later.'
      };
    }

    return { text: QUESTIONS[state.step] || 'Tell me what kind of work you are looking for.' };
  }
}
