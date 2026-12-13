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


const RETAIL_WORK_HISTORY_QUESTIONS = [
  { field: 'employerAndTitle', retail: 'Which company did you work for, and what was your exact job title there?' },
  { field: 'dates', retail: 'What were your employment dates there? Give the start and end month/year if you remember them.' },
  { field: 'industryAndEnvironment', retail: 'Was it a supermarket, FMCG wholesaler, convenience retailer or another type of operation?' },
  { field: 'departmentAndProducts', retail: 'Which department did you manage, and what types of products did it cover?' },
  { field: 'customerSegments', retail: 'Did you serve business customers, walk-in retail customers, or both?' },
  { field: 'teamAndLeadership', retail: 'How many employees did you lead, and how many reported directly to you?' },
  { field: 'salesTargets', retail: 'Were you responsible for setting or allocating departmental and individual sales targets?' },
  { field: 'targetPerformance', retail: 'Did your department regularly meet or exceed its sales targets? Tell me what you can substantiate.' },
  { field: 'dailySalesMonitoring', retail: 'Did you monitor daily turnover and sales performance against targets?' },
  { field: 'commercialTurnover', retail: 'What was the approximate monthly turnover under your department’s responsibility? An estimate is fine if you genuinely know it.' },
  { field: 'productRange', retail: 'Approximately how many product lines or SKUs did your department manage?' },
  { field: 'grossMargin', retail: 'What gross-profit margin were you responsible for monitoring or maintaining, if known?' },
  { field: 'stockManagement', retail: 'Which stock duties did you personally handle: ordering, receiving, replenishment, expiry dates, stock rotation or inventory monitoring?' },
  { field: 'supplierManagement', retail: 'Did you negotiate supplier prices or trading terms, check invoices, and follow up on supplier orders or deliveries?' },
  { field: 'financialControls', retail: 'Did you personally handle cash-ups, banking, financial reconciliations or departmental expense controls?' },
  { field: 'customerService', retail: 'Did you resolve customer complaints, service escalations and difficult customer issues?' },
  { field: 'accountManagement', retail: 'Did you manage wholesale accounts, prepare quotations or bulk orders, negotiate customer discounts, or assist with credit and invoicing queries?' },
  { field: 'peopleManagement', retail: 'Did you train staff, manage schedules and attendance, monitor performance, or participate in recruitment?' },
  { field: 'storeOperations', retail: 'Did you oversee opening and closing, daily store operations, company standards, health and safety or compliance?' },
  { field: 'reporting', retail: 'Did you prepare or present sales, stock or operational reports to senior management? How often, if known?' },
  { field: 'decisionAuthority', retail: 'Which decisions could you make independently, and which required senior-management approval? Consider pricing, budgets and customer credit.' },
  { field: 'achievements', retail: 'What awards, recognition or measurable results did you achieve? Include only details you can support.' }
];

const GENERAL_WORK_HISTORY_QUESTIONS = [
  { field: 'employerAndTitle', general: 'Which employer did you work for, and what was your exact job title?' },
  { field: 'dates', general: 'What were your employment dates? Give the start and end month/year if you remember them.' },
  { field: 'industryAndEnvironment', general: 'What industry and type of working environment was it?' },
  { field: 'teamAndLeadership', general: 'Did you supervise or lead a team? If so, how many people and what were your leadership responsibilities?' },
  { field: 'responsibilities', general: 'What were your main day-to-day responsibilities? Include specific tasks, tools, customers or processes you personally handled.' },
  { field: 'commercialScope', general: 'What was the scale of your work? Include team size, budgets, customers, projects, volumes or other figures only if you know them.' },
  { field: 'financialAndOperationalControl', general: 'What financial, quality, safety or operational controls were you personally responsible for? Clarify where a manager had final approval.' },
  { field: 'achievements', general: 'What results, improvements, recognition or awards did you achieve? Add measurable figures only when you can support them.' }
];

function getWorkHistoryQuestions(state = {}) {
  return isRetailManagementProfile(state.data || {})
    ? RETAIL_WORK_HISTORY_QUESTIONS
    : GENERAL_WORK_HISTORY_QUESTIONS;
}

function isRetailManagementProfile(profile = {}) {
  return /\b(retail|store|shop|supermarket|wholesale|fmcg|department manager|store manager|branch manager|merchandis)\b/i
    .test([profile.targetRole, profile.intent, profile.experienceAndSkills].filter(Boolean).join(' '));
}

export function isWorkHistoryInterviewCommand(value) {
  return /^(?:update|add|complete) my work experience$|^update my employment history$/i
    .test(String(value || '').trim().replace(/[.!?]+$/, ''));
}

export function getWorkHistoryInterviewQuestion(state = {}) {
  const index = Number(state?.data?.workHistoryInterview?.index || 0);
  const questions = getWorkHistoryQuestions(state);
  const item = questions[index];
  if (!item) return null;
  const prompt = item.retail || item.general;
  return `Work experience (${index + 1}/${questions.length}): ${prompt} Reply SKIP if you do not know or do not want to include this.`;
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
      const interview = state.data.workHistoryInterview || { index: 0, answers: {} };
      const questions = getWorkHistoryQuestions(state);
      const question = questions[interview.index];
      if (!question) {
        state.step = 'COMPLETED';
        delete state.data.workHistoryInterview;
        await this.saveOnboardingState(waId, state);
        return { completed: true, profileUpdateCompleted: true, candidateProfile: { ...state.data }, text: 'Your work-history details have been saved.' };
      }
      interview.answers ||= {};
      interview.answers[question.field] = SKIP.test(input) ? '' : input;
      interview.index += 1;
      if (interview.index < questions.length) {
        state.data.workHistoryInterview = interview;
        await this.saveOnboardingState(waId, state);
        return { text: getWorkHistoryInterviewQuestion(state) };
      }
      state.data.employmentHistory = {
        ...(state.data.employmentHistory || {}),
        ...interview.answers,
        updatedAt: Date.now()
      };
      delete state.data.workHistoryInterview;
      state.step = 'COMPLETED';
      state.completedAt = Date.now();
      await this.saveOnboardingState(waId, state);
      return {
        completed: true,
        profileUpdateCompleted: true,
        candidateProfile: { ...state.data },
        text: 'Your work-history details have been saved to your job profile.'
      };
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
