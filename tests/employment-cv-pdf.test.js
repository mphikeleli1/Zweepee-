import { renderCvDocx } from '../src/employment/cvDocx.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderCvPdf } from '../src/employment/cvPdf.js';
import { buildCv, getCvMissingFields, isCvDeliveryCommand, isCvRejectionCommand, getCvStorage, auditCvQuality, getCvClarificationQueue, getCvClarificationQuestion, applyCvClarification } from '../src/employment/cvBuilder.js';

test('CV renderer creates a valid PDF document with candidate text', () => {
  const pdf = renderCvPdf('CURRICULUM VITAE\nName: Thabo\nEducation: Matric 2022');
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.startsWith('%PDF-1.4'));
  assert.ok(text.includes('(Name: Thabo) Tj'));
  assert.ok(text.includes('(Education: Matric 2022) Tj'));
  assert.ok(text.includes('startxref'));
  assert.ok(text.endsWith('%%EOF'));
});

test('CV renderer safely escapes PDF special characters and paginates long CVs', () => {
  const pdf = renderCvPdf('Name: Thabo (Candidate)\n' + Array.from({ length: 110 }, (_, i) => `Experience line ${i + 1}`).join('\n'));
  const text = new TextDecoder().decode(pdf);
  assert.ok(text.includes('Name: Thabo \\(Candidate\\)'));
  assert.ok(text.includes('/Count 3'));
  assert.ok(!text.includes('undefined'));
});

test('CV renderer uses professional typography and a clear visual header', () => {
  const text = new TextDecoder().decode(renderCvPdf('B Candidate\nStore Supervisor\nCONTACT DETAILS\nLocation: Sandton'));
  assert.match(text, /Helvetica-Bold/);
  assert.match(text, /0\.12 0\.62 0\.58 rg 0 836 595 6 re f/);
  assert.match(text, /Store Supervisor/);
});


test('CV renderer uses refined header, section panels and readable body typography', () => {
  const text = new TextDecoder().decode(renderCvPdf('B Candidate\nStore Supervisor\nCONTACT DETAILS\nPhone: 0820000000'));
  assert.match(text, /0\.12 0\.62 0\.58 rg 0 836 595 6 re f/);
  assert.match(text, /0\.94 0\.96 0\.97 rg 50/);
  assert.match(text, /10\.5 Tf/);
});

test('CV renderer rejects empty content', () => {
  assert.throws(() => renderCvPdf('  '), /CV text is required/);
});

test('rejecting a replacement upload leaves the existing CV state intact', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  let saved = null;
  const kv = {
    get: async () => saved,
    put: async (_key, value) => { saved = value; }
  };
  const engine = new JobSeekerOnboardingEngine(kv);
  await engine.saveOnboardingState('27820000000', {
    step: 'AWAITING_CV_CONFIRMATION',
    data: {
      cvObjectKey: 'candidate-cv/old',
      cvApproval: 'APPROVED',
      cvReplacementPending: true,
      pendingCvDocument: { objectKey: 'job-resumes/new', replacement: true }
    }
  });
  const result = await engine.handleJobSeekerMessage('27820000000', 'OTHER');
  const state = await engine.getOnboardingState('27820000000');
  assert.match(result.text, /cancelled the CV replacement/i);
  assert.equal(state.step, 'COMPLETED');
  assert.equal(state.data.cvObjectKey, 'candidate-cv/old');
  assert.equal(state.data.cvApproval, 'APPROVED');
  assert.equal(state.data.cvReplacementPending, undefined);
});

test('CV replacement command recognises only explicit replacement requests', async () => {
  const { isCvReplacementCommand } = await import('../src/employment/jobOnboarding.js');
  for (const command of ['replace my CV', 'Replace my cv.', 'update my CV']) {
    assert.equal(isCvReplacementCommand(command), true, command);
  }
  for (const message of ['send my CV', 'CV approved', 'change my CV', 'find jobs']) {
    assert.equal(isCvReplacementCommand(message), false, message);
  }
});

test('CV delivery command recognises explicit requests without matching unrelated messages', () => {
  for (const command of ['send my CV', 'Send my cv', 'send CV', 'resend my CV', 'show my CV', 'download my CV', 'my CV', 'send my CV again', 'send my CV again please', 'can you send me my CV again', 'I need another copy of my CV']) {
    assert.equal(isCvDeliveryCommand(command), true, command);
  }
  for (const message of ['find jobs', 'CV approved', 'change my CV', 'send my resume', 'make me a new CV']) {
    assert.equal(isCvDeliveryCommand(message), false, message);
  }
});

test('CV rejection recognises short replies and explicit CV rejection without matching unrelated messages', () => {
  for (const message of ['Not approved', 'not approve', 'CV not approved', 'CV NOT APPROVED', 'do not approve', "don't approve"]) {
    assert.equal(isCvRejectionCommand(message), true, message);
  }
  for (const message of ['approved', 'no', 'find jobs', 'change my CV', 'not available']) {
    assert.equal(isCvRejectionCommand(message), false, message);
  }
});

test('CV builder uses the specific target role and excludes greetings and command contamination', () => {
  const cv = buildCv({
    name: 'B Candidate',
    phone: '27820000000',
    jobProfile: {
      intent: 'Hi',
      targetRole: 'Store Supervisor',
      experienceAndSkills: 'Resume job search',
      qualification: 'BCom degree',
      cvVerification: { qualification: true },
      languages: 'English',
      locationAndTransport: 'Sandton',
      workType: 'Permanent'
    }
  });
  assert.match(cv, /Store Supervisor/);
  assert.doesNotMatch(cv, /\bHi\b|Resume job search/);
  assert.match(cv, /BCom degree/);
  assert.match(cv, /English/);
  assert.match(cv, /Sandton/);
  assert.match(cv, /Permanent/);
});

test('CV builder refuses to treat missing or contaminated title and experience as valid', () => {
  assert.deepEqual(getCvMissingFields({ targetRole: 'Hi', experienceAndSkills: 'Resume job search' }), ['targetRole', 'experienceAndSkills']);
  assert.deepEqual(getCvMissingFields({ targetRole: 'Store Supervisor', experienceAndSkills: 'Managed a retail team and stock control.' }), []);
});

test('CV storage uses the dedicated resume namespace or configured user KV fallback', () => {
  const dedicated = { put() {} };
  const users = { put() {} };
  assert.equal(getCvStorage({ RESUMES_KV: dedicated, USERS_KV: users }), dedicated);
  assert.equal(getCvStorage({ USERS_KV: users }), users);
  assert.equal(getCvStorage({}), null);
});


test('CV builder professionally rewrites informal WhatsApp language without inventing facts', () => {
  const cv = buildCv({
    name: 'B Candidate',
    jobProfile: {
      targetRole: 'Store supervisor',
      experienceAndSkills: 'I hav worked in retail doing business development, I kno merchandising, stock control, reconciliation and basic HR',
      qualification: 'BCom degree',
      languages: 'English',
      locationAndTransport: 'Sandton',
      workType: 'Permanent',
      availability: 'Immediately..I’m flexible',
      cvVerification: { qualification: true, availability: true },
      employmentHistory: { accountManagementDetail: 'Reviewed wholesale account sales and escalated approvals to my senior' },
      salaryExpectation: 'R50K but negotiable'
    }
  });
  assert.match(cv, /Retail experience in wholesale account support and knowledge of merchandising, stock control, reconciliation and basic human resources\./);
  assert.match(cv, /RELEVANT EXPERIENCE/);
  assert.match(cv, /KEY SKILLS/);
  assert.match(cv, /- Merchandising/);
  assert.match(cv, /- Stock control/);
  assert.match(cv, /- Reconciliation/);
  assert.match(cv, /- Basic human resources/);
  assert.match(cv, /Qualification: BCom degree/);
  assert.match(cv, /Seeking a Store supervisor opportunity\./);
  assert.match(cv, /Availability: Immediately; I’m flexible/);
  assert.doesNotMatch(cv, /Salary expectation|R50K/);
  assert.doesNotMatch(cv, /hav worked|kno merchandising|Not provided yet/);
  assert.doesNotMatch(cv, /manager|supervised staff|years of experience|increased sales/i);
});


test('CV quality audit blocks missing essentials and flags unverified education and referee consent', () => {
  const result = auditCvQuality({
    name: 'Test Candidate',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Store Supervisor',
      experienceAndSkills: 'Managed stock control and improved reconciliation accuracy.',
      qualification: 'BCom'
    },
    cvText: `Test Candidate\nStore Supervisor\nCONTACT DETAILS\nPhone: 27820000000\nEDUCATION\nBCom`
  });
  assert.equal(result.passed, true);
  assert.ok(result.issues.some(issue => issue.code === 'EDUCATION_INSTITUTION_UNVERIFIED'));
  assert.ok(result.issues.some(issue => issue.code === 'EDUCATION_YEAR_MISSING'));
  assert.ok(result.issues.some(issue => issue.code === 'NQF_LEVEL_UNVERIFIED'));
});

test('CV quality audit hard-blocks raw interview transcripts and internal intake dumps', () => {
  const raw = auditCvQuality({
    name: 'Candidate',
    phone: '27820000000',
    jobProfile: { targetRole: 'Store Manager', experienceAndSkills: 'Retail operations' },
    cvText: 'Candidate\\nStore Manager\\nWork experience (54/66): Which HRIS, payroll, ATS or workforce analytics systems did you use?\\nGive me options\\nworkHistoryInterview'
  });
  assert.equal(raw.passed, false);
  assert.ok(raw.issues.some(issue => issue.code === 'RAW_INTERVIEW_INTAKE_CONTENT' && issue.severity === 'blocker'));

  const professional = auditCvQuality({
    name: 'Candidate',
    phone: '27820000000',
    jobProfile: { targetRole: 'Store Manager', experienceAndSkills: 'Retail operations' },
    cvText: 'Candidate\\nStore Manager\\nPROFESSIONAL SUMMARY\\nRetail operations professional.\\nPROFESSIONAL EXPERIENCE\\nStore Manager\\nEDUCATION\\nBCom'
  });
  assert.ok(!professional.issues.some(issue => issue.code === 'RAW_INTERVIEW_INTAKE_CONTENT'));
});

test('CV quality audit catches salary leakage, reversed dates and missing contact essentials', () => {
  const result = auditCvQuality({
    name: 'Test Candidate',
    jobProfile: { targetRole: 'Supervisor', experienceAndSkills: 'Managed retail operations' },
    cvText: `Test Candidate\nSupervisor\nSalary expectation R50,000\nExperience 2024-2020`
  });
  assert.equal(result.passed, false);
  assert.ok(result.issues.some(issue => issue.code === 'MISSING_CONTACT'));
  assert.ok(result.issues.some(issue => issue.code === 'SALARY_IN_CV'));
  assert.ok(result.issues.some(issue => issue.code === 'REVERSED_DATE_RANGE'));
});

test('CV builder provides a references-on-request fallback without inventing referees', () => {
  const cv = buildCv({
    name: 'Test Candidate',
    jobProfile: {
      targetRole: 'Store Supervisor',
      experienceAndSkills: 'Managed retail operations',
      qualification: 'BCom'
    }
  });
  assert.match(cv, /PROFESSIONAL REFERENCES\nAvailable on request/);
  assert.doesNotMatch(cv, /Prof Example|example@/);
});

 
test('DOCX renderer creates a Word package with readable CV text and references fallback', () => {
  const bytes = renderCvDocx('Alex Candidate\\nStore Supervisor\\nCONTACT DETAILS\\nPhone: 27820000000\\nEDUCATION\\nBCom\\nPROFESSIONAL REFERENCES\\nAvailable on request');
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.ok(bytes.length > 500);
  const binary = new TextDecoder().decode(bytes);
  assert.ok(binary.includes('[Content_Types].xml'));
  assert.ok(binary.includes('word/document.xml'));
  assert.ok(binary.includes('Alex Candidate'));
  assert.ok(binary.includes('Available on request'));
});
test('DOCX renderer rejects empty CV content', () => {
  assert.throws(() => renderCvDocx('  '), /CV text is required/);
});


test('CV regeneration command is explicit and does not confuse retrieval with replacement', async () => {
  const { isCvRegenerationCommand } = await import('../src/employment/cvBuilder.js');
  assert.equal(isCvRegenerationCommand('regenerate my CV'), true);
  assert.equal(isCvRegenerationCommand('rebuild cv'), true);
  assert.equal(isCvRegenerationCommand('update my cv draft'), true);
  for (const command of ['change my CV', 'fix my CV', 'make my CV better', 'make me a new CV', 'rewrite my CV', 'refresh my CV', 'generate my CV']) {
    assert.equal(isCvRegenerationCommand(command), true, command);
  }
  assert.equal(isCvRegenerationCommand('send my cv again'), false);
  assert.equal(isCvRegenerationCommand('send my cv'), false);
  assert.equal(isCvRegenerationCommand('CV APPROVED'), false);
});

test('CV profile includes captured answers from an unfinished interview without mutating its state', async () => {
  const { getCvProfileWithInterviewAnswers } = await import('../src/employment/cvBuilder.js');
  const original = {
    targetRole: 'Store Manager',
    employmentHistory: { employerAndTitle: 'Bexzone — Store Manager' },
    workHistoryInterview: {
      index: 50,
      answers: {
        dates: '2019 to 2022',
        teamAndLeadership: 'Led 9 staff, 4 direct reports',
        commercialTurnover: 'R9m monthly turnover'
      }
    }
  };
  const snapshot = getCvProfileWithInterviewAnswers(original);
  assert.equal(snapshot.employmentHistory.employerAndTitle, 'Bexzone — Store Manager');
  assert.equal(snapshot.employmentHistory.dates, '2019 to 2022');
  assert.equal(snapshot.employmentHistory.teamAndLeadership, 'Led 9 staff, 4 direct reports');
  assert.equal(snapshot.employmentHistory.commercialTurnover, 'R9m monthly turnover');
  assert.equal(original.workHistoryInterview.index, 50);
  assert.deepEqual(original.workHistoryInterview.answers, {
    dates: '2019 to 2022',
    teamAndLeadership: 'Led 9 staff, 4 direct reports',
    commercialTurnover: 'R9m monthly turnover'
  });
});


test('employment interview selects distinct professional paths across HR, procurement, academia, marketing and finance', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const profiles = [
    ['HR Manager', /workforce size|employee groups/i],
    ['Procurement Specialist', /categories, materials, services/i],
    ['University Lecturer', /subject, discipline or modules/i],
    ['Marketing Manager', /Which products, services (?:or )?brands/i],
    ['Financial Analyst', /financial-analysis area/i],
    ['Accountant', /area of accounting/i],
    ['Registered Nurse', /healthcare setting/i],
    ['Attorney', /area of law/i],
    ['Project Manager', /projects or programmes/i],
    ['Supply Chain Manager', /logistics, transport/i],
    ['Software Developer', /IT specialism/i],
    ['Electrician', /trade or technical specialisation/i],
    ['Hotel Operations Manager', /hospitality environment/i],
    ['Renewable Energy Project Developer', /energy or environmental field/i],
    ['Investigative Journalist', /media format/i],
    ['Market Research Analyst', /type of research/i],
    ['Academic Dean', /type of institution/i],
    ['Factory Machine Operator', /factory or plant/i],
    ['Production Supervisor', /factory or plant/i],
    ['Wellness Coach', /wellness service/i],
    ['Registered Dietitian', /healthcare setting/i]
  ];
  for (const [targetRole, expected] of profiles) {
    const index = 0;
    const state = { data: { targetRole, workHistoryInterview: { index, answers: {} } } };
    assert.match(getWorkHistoryInterviewQuestion(state), expected, targetRole);
  }
});

test('CV builder preserves explicitly mapped profession-specific evidence fields', () => {
  const cv = buildCv({
    name: 'Candidate',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'HR Manager',
      experienceAndSkills: 'Human resources',
      cvVerification: { hrScope: true },
      employmentHistory: {
        employerAndTitle: 'Example Group — HR Manager',
        dates: '2021 to 2025',
        hrWorkforceScope: 'Supported 650 employees across 3 sites',
        hrEmployeeRelations: 'Handled grievance processes and investigations',
        hrSystemsAnalytics: 'Used Sage HR and produced monthly workforce reports',
        updatedAt: 123456789
      }
    }
  });
  assert.match(cv, /HR workforce scope: Supported 650 employees across 3 sites/);
  assert.match(cv, /Employee relations: Handled grievance processes and investigations/);
  assert.match(cv, /HR systems and workforce reporting: Used Sage HR and produced monthly workforce reports/);
  assert.doesNotMatch(cv, /123456789/);
});

test('CV compiler excludes raw interview prompts, helper fields, placeholders and unknown fields', () => {
  const cv = buildCv({
    name: 'Busani',
    phone: '27734857065',
    jobProfile: {
      targetRole: 'Store Manager',
      experienceAndSkills: 'Retail and wholesale FMCG store management',
      cvVerification: { grossMargin: true, commercialTurnover: true },
      employmentHistory: {
        employerAndTitle: 'Bexzone — Store Manager',
        dates: '2019 to 2022',
        industryAndEnvironment: 'FMCG wholesaler',
        teamAndLeadership: 'Led 9 employees, 4 direct reports',
        commercialTurnover: 'Approximately R9m monthly turnover',
        productRange: 'Approximately 1,000 SKUs',
        grossMargin: 'Approximately 13% gross-profit margin',
        stockManagement: 'All th above',
        customerSegments: 'Both',
        salesTargets: 'Give me options',
        dailySalesMonitoring: "I don't know how to answer",
        departmentAndProductsGuided: "I don't see suggested options",
        commercialTurnoverGuidedEvidenceExamplePersonalScope: 'Give me options',
        peopleManagementGuidedDetail: 'Already answered this question',
        hrSystemsAnalytics: 'Give me options',
        futureUnknownInterviewField: 'Raw intake answer must not appear',
        updatedAt: 123456789
      }
    }
  });
  assert.match(cv, /Bexzone — Store Manager/);
  assert.match(cv, /2019 to 2022/);
  assert.match(cv, /FMCG wholesaler/);
  assert.match(cv, /Led 9 employees, 4 direct reports/);
  assert.match(cv, /Approximately R9m monthly turnover/);
  assert.match(cv, /Approximately 1,000 SKUs/);
  assert.match(cv, /Approximately 13% gross-profit margin/);
  assert.doesNotMatch(cv, /All (?:of the|th) above|Give me options|don't know how to answer|suggested options|Already answered|Raw intake answer|Guided|Personal Scope|123456789|Customer segments: Both/);
  assert.equal((cv.match(/Led 9 employees, 4 direct reports/g) || []).length, 1);
});

test('adaptive role-specific work-history interviews ask relevant questions and save evidence', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion, isWorkHistoryInterviewCommand } = await import('../src/employment/jobOnboarding.js');
  assert.equal(isWorkHistoryInterviewCommand('update my work experience'), true);
  assert.equal(isWorkHistoryInterviewCommand('regenerate my CV'), false);
  const engine = new JobSeekerOnboardingEngine(null);

  const profiles = [
    { id: '27820000055', role: 'Store Supervisor', intent: 'Retail FMCG wholesale',
      expected: /Which company did you work for/i },
    { id: '27820000057', role: 'Civil Engineer', intent: 'Engineering projects',
      expected: /engineering title|engineering discipline/i },
    { id: '27820000058', role: 'Professional Architect', intent: 'Architecture practice',
      expected: /practice or employer|architectural technologist/i }
  ];
  for (const profile of profiles) {
    await engine.saveOnboardingState(profile.id, {
      step: 'WORK_HISTORY_INTERVIEW',
      data: { targetRole: profile.role, intent: profile.intent, workHistoryInterview: { index: 0, answers: {} } }
    });
    const state = await engine.getOnboardingState(profile.id);
    assert.match(getWorkHistoryInterviewQuestion(state), profile.expected);
  }

  const id = '27820000059';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Supervisor', intent: 'Retail FMCG wholesale', workHistoryInterview: { index: 0, answers: {} } }
  });
  const answers = {
    employerAndTitle: 'Bexzone — Department Manager',
    dates: '2020 to 2022',
    industryAndEnvironment: 'FMCG wholesale',
    departmentAndProducts: 'FMCG department, about 1,000 SKUs',
    customerSegments: 'Both business and walk-in customers',
    teamAndLeadership: 'Led 8 people',
    directReports: '4 direct reports',
    salesTargets: 'Assisted senior management with target setting',
    targetPerformance: 'Regularly met targets',
    dailySalesMonitoring: 'Monitored daily turnover',
    commercialTurnover: 'Approximately R9 million per month',
    commercialTurnoverEvidence: 'Approximate and typical monthly turnover',
    productRange: 'Approximately 1,000 SKUs',
    grossMargin: 'Approximately 13% gross margin',
    grossMarginEvidence: 'Approximate margin',
    stockManagement: 'Supervised stock processes',
    supplierManagement: 'Negotiated supplier prices; senior management approved final terms',
    financialControls: 'No',
    customerService: 'Resolved escalated customer complaints',
    accountManagement: 'Prepared quotations and bulk orders',
    peopleManagement: 'Occasionally assisted with recruitment',
    peopleManagementFrequency: 'Only occasionally; not a regular duty',
    storeOperations: 'Oversaw daily operations',
    reporting: 'Prepared regular reports for senior management',
    decisionAuthority: 'I assisted senior with insights; senior retained final pricing and budget approval',
    decisionAuthorityBoundary: 'I made day-to-day operational decisions; senior management approved pricing and budgets',
    achievements: 'Company-wide Three-Month Sales Target Consistency Award'
  };
  let result = await engine.handleJobSeekerMessage(id, answers.employerAndTitle);
  for (let turn = 0; turn < 60; turn++) {
    const state = await engine.getOnboardingState(id);
    const interview = state.data.workHistoryInterview;
    if (!interview) break;
    const question = interview.questions?.[interview.index];
    const field = question?.field;
    const answer = Object.prototype.hasOwnProperty.call(answers, field) ? answers[field] : 'SKIP';
    result = await engine.handleJobSeekerMessage(id, answer);
  }
  assert.equal(result.profileUpdateCompleted, true);
  const history = result.candidateProfile.employmentHistory;
  assert.equal(history.employerAndTitle, answers.employerAndTitle);
  assert.equal(history.teamAndLeadership, answers.teamAndLeadership);
  assert.equal(history.directReports, answers.directReports);
  assert.match(history.decisionAuthority, /senior retained final pricing/i);
  assert.equal(history.peopleManagementFrequency, answers.peopleManagementFrequency);
  assert.equal((await engine.getOnboardingState(id)).step, 'COMPLETED');
});

test('adaptive interview preserves negative answers, allows DONE, and resumes persisted questions', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  await engine.saveOnboardingState('27820000060', {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Mechanical Engineer', workHistoryInterview: { index: 0, answers: {} } }
  });
  await engine.handleJobSeekerMessage('27820000060', 'Example Engineering — Junior Engineer');
  await engine.handleJobSeekerMessage('27820000060', '2021 to 2024');
  const before = await engine.getOnboardingState('27820000060');
  assert.match(getWorkHistoryInterviewQuestion(before), /How was this work arranged/i);
  await engine.handleJobSeekerMessage('27820000060', 'SKIP');
  const specialistQuestion = await engine.getOnboardingState('27820000060');
  assert.match(getWorkHistoryInterviewQuestion(specialistQuestion), /discipline|specialisation/i);
  await engine.handleJobSeekerMessage('27820000060', 'No');
  const after = await engine.getOnboardingState('27820000060');
  assert.equal(after.data.workHistoryInterview.answers.engineeringDiscipline, 'No');
  const finished = await engine.handleJobSeekerMessage('27820000060', 'DONE');
  assert.equal(finished.profileUpdateCompleted, true);
  assert.equal(finished.candidateProfile.employmentHistory.engineeringDiscipline, 'No');
});
 
test('CV builder renders structured work history without leaking salary or inventing authority', () => {
  const cv = buildCv({
    name: 'B Candidate',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Store Supervisor',
      experienceAndSkills: 'Retail management and FMCG wholesale operations',
      cvVerification: { grossMargin: true, targetPerformance: true, commercialTurnover: true, salesTargetResponsibility: true },
      employmentHistory: {
        employerAndTitle: 'Bexzone — Department Manager',
        dates: '2020 to 2022',
        industryAndEnvironment: 'FMCG wholesale',
        teamAndLeadership: 'Managed 8 people, including 4 direct reports',
        departmentAndProducts: 'FMCG department',
        customerSegments: 'Both business and walk-in retail customers',
        salesTargets: 'Set departmental and individual sales targets',
        targetPerformance: 'Regularly met sales targets',
        dailySalesMonitoring: 'Monitored daily turnover against targets',
        commercialTurnover: 'Approximately R9 million per month',
        productRange: 'Approximately 1,000 SKUs',
        grossMargin: 'Approximately 13%',
        stockManagement: 'Managed ordering, receiving, replenishment and expiry-date monitoring',
        supplierManagement: 'Negotiated supplier prices and terms',
        financialControls: 'Handled cash-ups, banking and financial reconciliations',
        customerService: 'Resolved customer complaints and escalations',
        accountManagement: 'Prepared quotations and bulk orders',
        peopleManagement: 'Trained staff and scheduled shifts',
        storeOperations: 'Oversaw opening, closing and daily operations',
        reporting: 'Prepared regular reports for senior management',
        decisionAuthority: 'Senior management retained final pricing approval',
        achievements: 'Company-wide Three-Month Sales Target Consistency Award'
      },
      salaryExpectation: 'R50,000 negotiable'
    }
  });
  assert.match(cv, /PROFESSIONAL EXPERIENCE/);
  assert.match(cv, /Bexzone — Department Manager/);
  assert.match(cv, /2020 to 2022/);
  assert.match(cv, /R9 million per month/);
  assert.match(cv, /1,000 SKUs/);
  assert.match(cv, /13%/);
  assert.match(cv, /senior management retained final pricing approval/i);
  assert.match(cv, /Prepared regular reports for senior management/);
  assert.match(cv, /Resolved customer complaints and escalations/);
  assert.match(cv, /Three-Month Sales Target Consistency Award/);
  assert.doesNotMatch(cv, /R50,000/);
});


test('CV builder includes role-specific engineering and architecture evidence', () => {
  const engineering = buildCv({
    name: 'Candidate Engineer',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Civil Engineer',
      experienceAndSkills: 'Civil engineering project experience',
      employmentHistory: {
        employerAndTitle: 'ABC Consulting — Junior Civil Engineer',
        dates: '2021 to 2024',
        engineeringDiscipline: 'Civil, structural infrastructure',
        projectScope: 'Municipal water project; medium-scale pipeline works',
        technicalDesign: 'Prepared drainage calculations and technical drawings',
        toolsAndSoftware: 'AutoCAD and Civil 3D',
        standardsAndCodes: 'Applied project-specific SANS standards',
        technicalDecisions: 'Prepared recommendations; registered engineer approved design',
        registrations: 'ECSA Candidate Engineering Technologist'
      }
    }
  });
  assert.match(engineering, /Engineering discipline and specialisation: Civil, structural infrastructure/);
  assert.match(engineering, /Technical design and deliverables: Prepared drainage calculations/);
  assert.match(engineering, /Technical decision-making and sign-off authority: Prepared recommendations; registered engineer approved design/);
  assert.match(engineering, /Professional registration and credentials: ECSA Candidate Engineering Technologist/);

  const architecture = buildCv({
    name: 'Candidate Architect',
    phone: '27820000001',
    jobProfile: {
      targetRole: 'Architectural Technologist',
      experienceAndSkills: 'Architectural design and documentation',
      employmentHistory: {
        employerAndTitle: 'Design Studio — Architectural Technologist',
        dates: '2020 to 2023',
        projectTypes: 'Residential and commercial',
        designStages: 'Concept design and construction documentation',
        designAndDocumentation: 'Prepared floor plans, elevations and schedules',
        softwareAndMethods: 'Revit and AutoCAD',
        codesAndApprovals: 'Prepared municipal submission packs',
        professionalStatus: 'SACAP Candidate Architectural Technologist'
      }
    }
  });
  assert.match(architecture, /Architecture project types: Residential and commercial/);
  assert.match(architecture, /Architectural drawings and documentation: Prepared floor plans/);
  assert.match(architecture, /Professional registration and status: SACAP Candidate Architectural Technologist/);
});

test('education update saves institution and completion year as supplied without inferring NQF', async () => {
  const { JobSeekerOnboardingEngine, isEducationUpdateCommand } = await import('../src/employment/jobOnboarding.js');
  assert.equal(isEducationUpdateCommand('update my education'), true);
  assert.equal(isEducationUpdateCommand('regenerate my CV'), false);
  const engine = new JobSeekerOnboardingEngine(null);
  await engine.saveOnboardingState('27820000056', {
    step: 'EDUCATION_UPDATE',
    data: { targetRole: 'Store Supervisor', experienceAndSkills: 'Retail management' }
  });
  const result = await engine.handleJobSeekerMessage('27820000056', 'BCom, University of Johannesburg, 2019');
  assert.equal(result.educationUpdateCompleted, true);
  assert.equal(result.candidateProfile.qualification, 'BCom, University of Johannesburg, 2019');
  assert.equal(result.candidateProfile.highestEducation, 'BCom, University of Johannesburg, 2019');
  assert.equal(result.candidateProfile.nqfLevel, undefined);
});


test('employment interview covers fitness, property, sport, technology and a broad range of additional professions', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const profiles = [
    ['Personal Trainer', /fitness role/i],
    ['Property Portfolio Manager', /property did you manage/i],
    ['Sports Coach', /sport, code, discipline/i],
    ['Product Manager', /technology field/i],
    ['Real Estate Agent', /property market/i],
    ['Quantity Surveyor', /construction sector/i],
    ['Production Manager', /factory or plant/i],
    ['Laboratory Scientist', /scientific discipline/i],
    ['Social Worker', /social-care setting/i],
    ['Security Manager', /security environment/i],
    ['Executive Assistant', /industry, department/i],
    ['Graphic Designer', /creative or media discipline/i],
    ['Farm Manager', /agricultural sector/i],
    ['Insurance Claims Specialist', /financial-services area/i],
    ['Renewable Energy Manager', /energy or environmental field/i]
  ];
  for (const [targetRole, expected] of profiles) {
    const state = { data: { targetRole, workHistoryInterview: { index: 0, answers: {} } } };
    assert.match(getWorkHistoryInterviewQuestion(state), expected, targetRole);
  }
});


test('open occupational interview supports hybrid roles and formal, informal and self-employed work', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const hybrid = { data: { targetRole: 'Sports Data Analyst', workHistoryInterview: { index: 0, answers: {} } } };
  assert.match(getWorkHistoryInterviewQuestion(hybrid), /IT specialism/i);
  const hybridState = { data: { targetRole: 'Sports Data Analyst', workHistoryInterview: { index: 1, answers: {} } } };
  assert.match(getWorkHistoryInterviewQuestion(hybridState), /How was this work arranged/i);
  const secondProfessionModule = { data: { targetRole: 'Sports Data Analyst', workHistoryInterview: { index: 19, answers: {} } } };
  assert.match(getWorkHistoryInterviewQuestion(secondProfessionModule), /sport, code, discipline/i);
  const roleState = { data: { targetRole: 'Community Drone Mapping Specialist', workHistoryInterview: { index: 3, answers: {} } } };
  assert.match(getWorkHistoryInterviewQuestion(roleState), /Community Drone Mapping Specialist/i);
});

test('adaptive interview guides vague unfamiliar-role answers with a simpler question', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000061';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Drone specialist pilot', workHistoryInterview: { index: 0, answers: {} } }
  });
  await engine.handleJobSeekerMessage(id, 'Self-employed drone mapping specialist');
  const state = await engine.getOnboardingState(id);
  assert.match(getWorkHistoryInterviewQuestion(state), /How was this work arranged/i);
  await engine.handleJobSeekerMessage(id, 'Self-employed');
  const afterArrangement = await engine.getOnboardingState(id);
  assert.match(getWorkHistoryInterviewQuestion(afterArrangement), /employment dates|when did you start and finish|main roles or projects/i);
  await engine.handleJobSeekerMessage(id, '2022 to 2025');
  const afterDates = await engine.getOnboardingState(id);
  assert.ok(getWorkHistoryInterviewQuestion(afterDates));

  const vagueId = '27820000062';
  await engine.saveOnboardingState(vagueId, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store manager', workHistoryInterview: { index: 4, answers: {} } }
  });
  await engine.handleJobSeekerMessage(vagueId, 'Mapping');
  const vagueState = await engine.getOnboardingState(vagueId);
  assert.match(getWorkHistoryInterviewQuestion(vagueState), /shop, supermarket, FMCG wholesaler/i);
});


test('work-history interview lets candidates switch between guided prompts and their own words', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);

  const guidedId = '27820000071';
  await engine.saveOnboardingState(guidedId, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 0, answers: {}, questions: [{ field: 'stockManagement', prompt: 'Describe your stock-management responsibilities.' }]
    } }
  });
  const guided = await engine.handleJobSeekerMessage(guidedId, 'GUIDE ME');
  assert.match(guided.text, /ordering, receiving, stock counts, replenishment/i);
  assert.match(guided.text, /explain in your own words/i);
  let guidedState = await engine.getOnboardingState(guidedId);
  assert.equal(guidedState.data.workHistoryInterview.index, 0);
  assert.equal(guidedState.data.workHistoryInterview.communicationStyle, 'GUIDED');

  const open = await engine.handleJobSeekerMessage(guidedId, 'OWN WORDS');
  assert.match(open.text, /Describe your stock-management responsibilities/i);
  guidedState = await engine.getOnboardingState(guidedId);
  assert.equal(guidedState.data.workHistoryInterview.index, 0);
  assert.equal(guidedState.data.workHistoryInterview.communicationStyle, 'OPEN');

  const automaticId = '27820000072';
  await engine.saveOnboardingState(automaticId, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 0, answers: {}, questions: [{ field: 'stockManagement', prompt: 'Describe your stock-management responsibilities.' }]
    } }
  });
  const next = await engine.handleJobSeekerMessage(automaticId, 'Yes');
  assert.match(next.text, /ordering, receiving, stock counts, replenishment/i);
  const automaticState = await engine.getOnboardingState(automaticId);
  assert.equal(automaticState.data.workHistoryInterview.communicationStyle, 'GUIDED');
  assert.equal(automaticState.data.workHistoryInterview.answers.stockManagement, 'Yes');
  assert.equal(automaticState.data.workHistoryInterview.questions[1].field, 'stockManagementGuided');
});


test('broad responsibility answers are broken into separate stock, HR and sales questions', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000073';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 0, answers: {}, questions: [{ field: 'coreResponsibilitiesExample', prompt: 'Give an example of your responsibilities.' }]
    } }
  });

  await engine.handleJobSeekerMessage(id, 'I supervised stock, checked HR issues, and tracked daily sales.');
  let state = await engine.getOnboardingState(id);
  assert.match(getWorkHistoryInterviewQuestion(state), /For stock, which duties did you personally handle/i);

  await engine.handleJobSeekerMessage(id, 'Ordering, receiving and stock counts');
  state = await engine.getOnboardingState(id);
  assert.match(getWorkHistoryInterviewQuestion(state), /For HR and staff, did you handle attendance/i);

  await engine.handleJobSeekerMessage(id, 'Attendance and disciplinary issues');
  state = await engine.getOnboardingState(id);
  assert.match(getWorkHistoryInterviewQuestion(state), /For sales, did you track daily turnover/i);
});


test('work-history questions stay short and options requests do not advance', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000081';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 0, answers: {}, questions: [{ field: 'stockManagement', prompt: 'Which stock duties did you personally handle?' }]
    } }
  });
  const before = await engine.getOnboardingState(id);
  assert.match(getWorkHistoryInterviewQuestion(before), /^Work experience: Which stock duties did you personally handle\?/i);
  assert.doesNotMatch(getWorkHistoryInterviewQuestion(before), /Examples\/options|choose any that apply|main tasks you personally performed/i);
  const response = await engine.handleJobSeekerMessage(id, 'Give me options');
  assert.match(response.text, /^Work experience: Which stock duties did you personally handle\?/i);
  assert.doesNotMatch(response.text, /Examples\/options|choose any that apply/i);
  const after = await engine.getOnboardingState(id);
  assert.equal(after.data.workHistoryInterview.index, 0);
  assert.equal(after.data.workHistoryInterview.answers.stockManagement, undefined);
});

test('store manager answers mentioning HR duties do not select the HR specialist interview bank', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const state = {
    data: {
      targetRole: 'Store Manager',
      experienceAndSkills: 'I supervised stock, checked HR issues and tracked daily sales.',
      workHistoryInterview: { index: 99, answers: {} }
    }
  };
  assert.equal(getWorkHistoryInterviewQuestion(state), null);
});

test('a detailed team answer is not followed by a duplicate guided yes/no question', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000082';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 0, communicationStyle: 'GUIDED', communicationStyleLocked: true,
      answers: {}, questions: [{ field: 'teamAndLeadership', prompt: 'How many employees did you lead?' }]
    } }
  });
  const response = await engine.handleJobSeekerMessage(id, 'I led 9 employees, with 4 reporting directly to me.');
  assert.doesNotMatch(response.text, /Did you supervise other employees\?/i);
  const state = await engine.getOnboardingState(id);
  assert.equal(state.data.workHistoryInterview.answers.teamAndLeadership, 'I led 9 employees, with 4 reporting directly to me.');
  assert.equal(state.data.workHistoryInterview.questions.some(q => q.field === 'teamAndLeadershipGuided'), false);
});


test('legacy Store Manager interview sessions drop specialist HR questions without losing earlier answers', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000091';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 2, answers: { employerAndTitle: 'Bexzone, Store Manager', dates: '2019 to 2022' },
      questions: [
        { field: 'employerAndTitle', prompt: 'Employer?' },
        { field: 'dates', prompt: 'Dates?' },
        { field: 'hrSystemsAnalytics', prompt: 'Which HRIS, payroll, ATS or workforce analytics systems did you use?' },
        { field: 'hrLearningPerformance', prompt: 'Did you manage succession planning?' },
        { field: 'hrBusinessPartnering', prompt: 'Which executives did you advise?' },
        { field: 'stockManagement', prompt: 'Which stock duties did you handle?' }
      ]
    } }
  });
  const response = await engine.handleJobSeekerMessage(id, 'Give me options');
  assert.doesNotMatch(response.text, /HRIS|ATS|succession planning|executives did you advise/i);
  assert.match(response.text, /stock duties/i);
  const state = await engine.getOnboardingState(id);
  assert.equal(state.data.workHistoryInterview.answers.employerAndTitle, 'Bexzone, Store Manager');
  assert.equal(state.data.workHistoryInterview.questions.some(q => /^hr/i.test(q.field)), false);
  assert.equal(state.data.workHistoryInterview.index, 2);
});

test('store manager broad answers do not reopen already-covered stock, staff and sales topics', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000092';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 0,
      answers: {
        stockManagement: 'Ordering, receiving and stock counts',
        peopleManagement: 'Attendance and disciplinary issues',
        dailySalesMonitoring: 'Tracked daily turnover against targets'
      },
      questions: [
        { field: 'coreResponsibilitiesExample', prompt: 'Give an example of your responsibilities.' },
        { field: 'achievements', prompt: 'What results can you evidence?' }
      ]
    } }
  });
  await engine.handleJobSeekerMessage(id, 'Stock control, sales monitoring, staff supervision');
  const state = await engine.getOnboardingState(id);
  assert.equal(state.data.workHistoryInterview.questions.some(q => /^responsibilityArea_/.test(q.field)), false);
  assert.match(getWorkHistoryInterviewQuestion(state), /What results can you evidence/i);
});


test('Store Manager interview options stay practical and role-specific', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const department = getWorkHistoryInterviewQuestion({ data: {
    targetRole: 'Store Manager',
    workHistoryInterview: { index: 0, answers: {}, questions: [
      { field: 'departmentAndProducts', prompt: 'Which department or product areas did you look after?' }
    ] }
  } });
  assert.match(department, /grocery[\s\S]*fresh produce[\s\S]*liquor[\s\S]*general merchandise/i);
  const accounts = getWorkHistoryInterviewQuestion({ data: {
    targetRole: 'Store Manager',
    workHistoryInterview: { index: 0, answers: {}, questions: [
      { field: 'accountManagement', prompt: 'Which wholesale account duties did you handle?' }
    ] }
  } });
  assert.match(accounts, /quotations[\s\S]*bulk orders[\s\S]*customer discounts[\s\S]*credit accounts/i);
  assert.doesNotMatch(department + accounts, /HRIS|ATS|succession planning|executives did you advise/i);
});

test('Store Manager role selection ignores incidental HR wording in intent and experience', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const outputs = [];
  for (let index = 0; index < 30; index += 1) {
    outputs.push(getWorkHistoryInterviewQuestion({ data: {
      targetRole: 'Store Manager',
      intent: 'I have HR experience and want a job managing staff',
      experienceAndSkills: 'I supervised stock, checked HR issues and tracked daily sales.',
      workHistoryInterview: { index, answers: {} }
    } }));
  }
  assert.doesNotMatch(outputs.filter(Boolean).join(' '), /HRIS|ATS|succession planning|executives did you advise/i);
});

test('a legacy Store Manager session discards a stale HR specialist question before recording the next answer', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000093';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Manager', workHistoryInterview: {
      index: 1, answers: { employerAndTitle: 'Bexzone, Store Manager' },
      questions: [
        { field: 'employerAndTitle', prompt: 'Employer?' },
        { field: 'hrLearningPerformance', prompt: 'Did you manage succession planning?' },
        { field: 'stockManagement', prompt: 'Which stock duties did you handle?' }
      ]
    } }
  });
  const response = await engine.handleJobSeekerMessage(id, 'Performance reviews');
  assert.match(response.text, /stock duties/i);
  const state = await engine.getOnboardingState(id);
  assert.equal(state.data.workHistoryInterview.answers.hrLearningPerformance, undefined);
  assert.equal(state.data.workHistoryInterview.answers.stockManagement, undefined);
  assert.equal(state.data.workHistoryInterview.index, 1);
});


test('CV compiler includes candidate-declared qualification and availability without external verification', () => {
  const candidateDeclared = buildCv({
    name: 'Candidate',
    jobProfile: {
      targetRole: 'Store Manager',
      experienceAndSkills: 'Retail store operations',
      qualification: 'BCom degree — currently studying',
      highestEducation: 'University of Johannesburg',
      availability: 'Immediately available'
    }
  });
  assert.match(candidateDeclared, /BCom degree — currently studying/);
  assert.doesNotMatch(candidateDeclared, /University of Johannesburg/);
  assert.match(candidateDeclared, /Availability: Immediately available/);
  const institutionOnly = buildCv({
    name: 'Candidate',
    jobProfile: {
      targetRole: 'Store Manager',
      experienceAndSkills: 'Retail store operations',
      highestEducation: 'University of Johannesburg'
    }
  });
  assert.doesNotMatch(institutionOnly, /University of Johannesburg/);
  const genericDegree = buildCv({
    name: 'Candidate',
    jobProfile: {
      targetRole: 'Store Manager',
      experienceAndSkills: 'Retail store operations',
      qualification: 'I have a degree'
    }
  });
  assert.doesNotMatch(genericDegree, /I have a degree|EDUCATION/);
});

test('CV compiler includes candidate-declared commercial, target and HR claims without external verification', () => {
  const jobProfile = {
    targetRole: 'Store Manager',
    experienceAndSkills: 'Retail and wholesale FMCG store management',
    employmentHistory: {
      employerAndTitle: 'Bexzone — Store Manager',
      grossMargin: '13% gross-profit margin',
      targetPerformance: 'Consistently met and exceeded targets',
      commercialTurnover: 'R9m monthly turnover',
      salesTargets: 'Responsible for sales targets',
      hrWorkforceScope: 'Managed all HR for 9 employees'
    }
  };
  const candidateDeclared = buildCv({ name: 'Candidate', jobProfile });
  assert.match(candidateDeclared, /13% gross-profit margin/);
  assert.match(candidateDeclared, /Consistently met and exceeded targets/);
  assert.match(candidateDeclared, /R9m monthly turnover/);
  assert.match(candidateDeclared, /Responsible for sales targets/);
  assert.match(candidateDeclared, /Managed all HR for 9 employees/);
  const verified = buildCv({
    name: 'Candidate',
    jobProfile: {
      ...jobProfile,
      cvVerification: {
        grossMargin: true, targetPerformance: true, commercialTurnover: true,
        salesTargetResponsibility: true, hrScope: true
      }
    }
  });
  assert.match(verified, /13% gross-profit margin/);
  assert.match(verified, /Consistently met and exceeded targets/);
  assert.match(verified, /R9m monthly turnover/);
  assert.match(verified, /Managed all HR for 9 employees/);
});

test('CV clarification queue is bounded, focused, and supports keep, edit, remove and skip', () => {
  const audit = { issues: [
    { code: 'EDUCATION_TITLE_CLARIFICATION' },
    { code: 'GROSS_MARGIN_SCOPE_CLARIFICATION' },
    { code: 'TURNOVER_SCOPE_CLARIFICATION' },
    { code: 'SALES_TARGET_SCOPE_CLARIFICATION' },
    { code: 'TARGET_PERFORMANCE_CONTEXT' },
    { code: 'NQF_LEVEL_UNVERIFIED' }
  ] };
  assert.deepEqual(getCvClarificationQueue(audit), [
    'EDUCATION_TITLE_CLARIFICATION',
    'GROSS_MARGIN_SCOPE_CLARIFICATION',
    'TURNOVER_SCOPE_CLARIFICATION',
    'SALES_TARGET_SCOPE_CLARIFICATION'
  ]);
  assert.deepEqual(getCvClarificationQueue(audit, { resolvedCodes: ['EDUCATION_TITLE_CLARIFICATION'] }), [
    'GROSS_MARGIN_SCOPE_CLARIFICATION',
    'TURNOVER_SCOPE_CLARIFICATION',
    'SALES_TARGET_SCOPE_CLARIFICATION',
    'TARGET_PERFORMANCE_CONTEXT'
  ]);
  assert.match(getCvClarificationQuestion('HR_SCOPE_CLARIFICATION'), /performance reviews[\s\S]*assisted another manager/i);
  const original = { qualification: 'BCom degree', employmentHistory: { grossMargin: '13%' } };
  const keep = applyCvClarification(original, 'GROSS_MARGIN_SCOPE_CLARIFICATION', 'KEEP AS STATED');
  assert.equal(keep.action, 'KEEP');
  assert.equal(keep.jobProfile.employmentHistory.grossMargin, '13%');
  const edit = applyCvClarification(original, 'GROSS_MARGIN_SCOPE_CLARIFICATION', 'Monitored and reported the store gross margin');
  assert.equal(edit.jobProfile.employmentHistory.grossMargin, 'Monitored and reported the store gross margin');
  const remove = applyCvClarification(original, 'GROSS_MARGIN_SCOPE_CLARIFICATION', 'REMOVE');
  assert.equal(remove.jobProfile.employmentHistory?.grossMargin, undefined);
  const skip = applyCvClarification(original, 'GROSS_MARGIN_SCOPE_CLARIFICATION', 'SKIP');
  assert.equal(skip.action, 'SKIP');
  assert.equal(skip.jobProfile.employmentHistory.grossMargin, '13%');
  assert.equal(original.employmentHistory.grossMargin, '13%', 'the source profile is not mutated');
});

test('CV quality audit gives targeted confirmation checks for claims needing evidence', () => {
  const result = auditCvQuality({
    name: 'Candidate',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Store Manager',
      experienceAndSkills: 'Retail experience in business development',
      qualification: 'I have a degree',
      availability: 'Immediately available',
      employmentHistory: {
        grossMargin: '13%',
        targetPerformance: 'Met targets twice',
        hrWorkforceScope: 'HR duties'
      }
    },
    cvText: 'Candidate\\nStore Manager\\nCONTACT DETAILS\\nPhone: 27820000000\\nPROFESSIONAL EXPERIENCE\\nStore Manager'
  });
  const codes = result.issues.map(issue => issue.code);
  assert.ok(codes.includes('EDUCATION_TITLE_CLARIFICATION'));

  assert.ok(codes.includes('GROSS_MARGIN_SCOPE_CLARIFICATION'));
  assert.ok(codes.includes('TARGET_PERFORMANCE_CONTEXT'));
  assert.ok(codes.includes('BUSINESS_DEVELOPMENT_SCOPE_CLARIFICATION'));
  assert.ok(codes.includes('HR_SCOPE_CLARIFICATION'));
});


test('onboarding stores candidate-declared education and availability without claiming external verification', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  await engine.saveOnboardingState('27820000101', { step: 'GRAD_QUALIFICATION', data: {} });
  await engine.handleJobSeekerMessage('27820000101', 'University of Johannesburg');
  let state = await engine.getOnboardingState('27820000101');
  assert.equal(state.data.qualification, 'University of Johannesburg');

  await engine.saveOnboardingState('27820000104', { step: 'GRAD_QUALIFICATION', data: {} });
  await engine.handleJobSeekerMessage('27820000104', 'I have a degree');
  state = await engine.getOnboardingState('27820000104');
  assert.equal(state.data.qualification, 'I have a degree', 'the candidate wording is retained without inventing a specific award');

  await engine.saveOnboardingState('27820000105', { step: 'GRAD_QUALIFICATION', data: {} });
  await engine.handleJobSeekerMessage('27820000105', 'BCom degree');
  state = await engine.getOnboardingState('27820000105');
  assert.equal(state.data.qualification, 'BCom degree', 'a named qualification is retained as candidate-declared information');

  await engine.saveOnboardingState('27820000106', { step: 'GRAD_QUALIFICATION', data: {} });
  await engine.handleJobSeekerMessage('27820000106', 'I am currently studying towards a BCom at UJ');
  state = await engine.getOnboardingState('27820000106');
  assert.equal(state.data.qualification, 'I am currently studying towards a BCom at UJ', 'in-progress study is retained as candidate-declared information');
  assert.match(state.data.qualification, /currently studying towards a BCom/i);

  await engine.saveOnboardingState('27820000102', { step: 'GRAD_QUALIFICATION', data: {} });
  await engine.handleJobSeekerMessage('27820000102', 'BCom degree, University of Johannesburg, completed in 2019');
  state = await engine.getOnboardingState('27820000102');
  assert.equal(state.data.qualification, 'BCom degree, University of Johannesburg, completed in 2019');

  await engine.saveOnboardingState('27820000103', { step: 'AVAILABILITY', data: {} });
  await engine.handleJobSeekerMessage('27820000103', 'Immediately available');
  state = await engine.getOnboardingState('27820000103');
  assert.equal(state.data.availability, 'Immediately available');
});


test('sales interview asks each stage separately instead of bundling the sales cycle', async () => {
  const { getWorkHistoryQuestions, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const state = { data: { targetRole: 'Sales Representative' } };
  const questions = getWorkHistoryQuestions(state);
  const fields = questions.map(item => item.field);
  assert.ok(questions.length <= 12, 'sales interview asks its distinct evidence questions one at a time');
  const stages = ['salesProspecting', 'salesQualification', 'salesPresentations', 'salesProposals', 'salesNegotiationProcess', 'salesClosing', 'salesAccountGrowth'];
  for (const field of stages) assert.ok(fields.includes(field), `missing separate sales stage: ${field}`);
  assert.equal(fields.includes('salesCycle'), false);
  const first = getWorkHistoryInterviewQuestion({ data: {
    targetRole: 'Sales Representative',
    workHistoryInterview: { index: fields.indexOf('salesProspecting'), questions, answers: {} }
  } });
  assert.match(first, /identify and approach potential customers/i);
  assert.doesNotMatch(first, /qualification|presentations|proposals|negotiation|closing|account growth/i);
  assert.doesNotMatch(first, /Examples\/options|choose any that apply/i);
});

test('work-history questions offer numbered choices while keeping free-text answers available', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const state = { data: { workHistoryInterview: {
    index: 0,
    answers: {},
    questions: [{ field: 'stockManagement', prompt: 'Which stock duties did you personally handle?' }]
  } } };
  const prompt = getWorkHistoryInterviewQuestion(state);
  assert.match(prompt, /1\. ordering/i);
  assert.match(prompt, /3\. stock counts/i);
  assert.match(prompt, /type your own answer/i);
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000159';
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Retail Store Manager', workHistoryInterview: {
      index: 0, answers: {}, questions: [{ field: 'stockManagement', prompt: 'Which stock duties did you personally handle?' }]
    } }
  });
  await engine.handleJobSeekerMessage(id, '1,3');
  const saved = await engine.getOnboardingState(id);
  assert.equal(saved.data.workHistoryInterview.answers.stockManagement, 'ordering; stock counts');
});

test('compound work-history questions are not misleadingly presented as yes-no', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const prompt = getWorkHistoryInterviewQuestion({ data: { workHistoryInterview: {
    index: 0, answers: {}, questions: [{ field: 'supplierManagement', prompt: 'Did you negotiate supplier prices, check invoices, and follow up deliveries? What could you approve?' }]
  } } });
  assert.doesNotMatch(prompt, /1\. Yes\n2\. No/);
  assert.match(prompt, /type your own answer/i);
});

test('sales interview separates product, customer, proposal and results details', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const questions = getWorkHistoryQuestions({ data: { targetRole: 'Sales Manager' } });
  const fields = questions.map(item => item.field);
  for (const field of ['salesProducts', 'salesCustomers', 'salesProposals', 'salesResults', 'salesResultsPeriod']) {
    assert.ok(fields.includes(field), `missing separate sales question: ${field}`);
  }
  const byField = Object.fromEntries(questions.map(item => [item.field, item.prompt]));
  assert.doesNotMatch(byField.salesProducts, /\b(and|who)\b/i);
  assert.doesNotMatch(byField.salesCustomers, /\b(and|what)\b/i);
  assert.match(byField.salesProposals, /prepare quotations or proposals/i);
  assert.ok(!fields.includes('salesProposalDetails'), 'proposal details should be conditional on a YES answer');
  assert.doesNotMatch(byField.salesResults, /\b(and|over what period)\b/i);
});

test('sales prospecting questions offer relevant options without restricting free text', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const prompt = getWorkHistoryInterviewQuestion({ data: { workHistoryInterview: {
    index: 0, answers: {}, questions: [{ field: 'salesProspecting', prompt: 'How did you identify and approach prospective customers?' }]
  } } });
  assert.match(prompt, /cold calling/i);
  assert.match(prompt, /networking/i);
  assert.match(prompt, /type your own answer/i);
});

test('genuinely closed work-history questions show yes-no choices', async () => {
  const { getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const prompt = getWorkHistoryInterviewQuestion({ data: { workHistoryInterview: {
    index: 0, answers: {}, questions: [{ field: 'pdp', prompt: 'Do you currently hold a valid PDP?' }]
  } } });
  assert.match(prompt, /1\. Yes/);
  assert.match(prompt, /2\. No/);
  assert.match(prompt, /3\. Not sure/);
  assert.match(prompt, /type your own answer/i);
});

test('profession-specific interviews retain relevant questions beyond the old nine-question cap', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const retail = getWorkHistoryQuestions({ data: { targetRole: 'Retail Store Manager' } });
  const fields = retail.map(item => item.field);
  assert.ok(retail.length > 10, 'retail bank must not be silently truncated');
  for (const field of ['salesTargets', 'grossMargin', 'stockManagement', 'supplierManagement', 'financialControls', 'peopleManagement', 'decisionAuthority']) {
    assert.ok(fields.includes(field), `missing relevant retail evidence question: ${field}`);
  }
  assert.equal(fields.some(field => field.startsWith('hr')), false, 'routine staff duties must not add a separate HR profession bank');
});

test('a saved interview longer than twelve questions is not treated as corrupt by length alone', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000158';
  const questions = Array.from({ length: 57 }, (_, index) => ({
    field: `validQuestion${index}`,
    prompt: `Relevant saved question ${index + 1}?`
  }));
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: {
      targetRole: 'Retail Store Manager',
      workHistoryInterview: { index: 3, answers: { validQuestion0: 'Captured answer' }, questions }
    }
  });
  const response = await engine.handleJobSeekerMessage(id, 'Give me options');
  assert.match(response.text, /Relevant saved question 4/i);
  const state = await engine.getOnboardingState(id);
  assert.equal(state.data.workHistoryInterview.questions.length, 57);
  assert.equal(state.data.workHistoryInterview.index, 3);
  assert.equal(state.data.workHistoryInterview.answers.validQuestion0, 'Captured answer');
});

test('natural-language job search recognises punctuation and extracts the requested role', async () => {
  const { isDeterministicJobSearchRequest, getJobSearchTargetRole } = await import('../src/employment/jobOnboarding.js');
  const message = 'Find me a job as a drone. specialist pilot';
  assert.equal(isDeterministicJobSearchRequest(message), true);
  assert.equal(getJobSearchTargetRole(message), 'drone specialist pilot');
});


test('legacy 57-question sales interview is reduced to pending role-specific questions', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000157';
  const questions = Array.from({ length: 57 }, (_, index) => ({
    field: index === 50 ? 'salesCycle' : `legacyQuestion${index}`,
    prompt: index === 50
      ? 'Describe your sales cycle: prospecting, qualification, presentations, proposals, negotiation, closing and account growth.'
      : `Unrelated legacy question ${index + 1}?`
  }));
  await engine.saveOnboardingState(id, {
    step: 'WORK_HISTORY_INTERVIEW',
    data: {
      targetRole: 'Sales Representative',
      workHistoryInterview: {
        index: 50,
        answers: { salesMarket: 'I sold industrial equipment to businesses.' },
        questions
      }
    }
  });
  const response = await engine.handleJobSeekerMessage(id, 'Give me options');
  assert.match(response.text, /How did you identify and approach potential customers\?/i);
  assert.doesNotMatch(response.text, /sales cycle|prospecting, qualification|legacy question/i);
  const state = await engine.getOnboardingState(id);
  assert.ok(state.data.workHistoryInterview.questions.length >= 10);
  assert.equal(state.data.workHistoryInterview.answers.salesMarket, 'I sold industrial equipment to businesses.');
  assert.equal(state.data.workHistoryInterview.index, 0);
});


test('legal assistant, lecturer and laboratory interviews use distinct focused questions', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    {
      role: 'Legal Assistant',
      required: ['legalPracticeArea', 'legalJurisdiction', 'legalClientTypes', 'legalMatterTypes', 'legalResearch', 'legalDrafting', 'legalSystems', 'legalCredentials', 'legalAuthority', 'legalSupervision']
    },
    {
      role: 'University Lecturer',
      required: ['academicDiscipline', 'academicModules', 'academicLevels', 'teachingLoad', 'teachingHours', 'curriculumDesign', 'assessmentDesign', 'assessmentMarking', 'assessmentModeration', 'research', 'academicAuthority']
    },
    {
      role: 'Laboratory Technician',
      required: ['scienceDiscipline', 'scienceSetting', 'scienceMethods', 'scienceEquipment', 'scienceCalibration', 'scienceQuality', 'scienceSafety', 'scienceDataCollection', 'scienceDataAnalysis', 'scienceDataReporting', 'scienceCredentials']
    }
  ];
  for (const { role, required } of cases) {
    const questions = getWorkHistoryQuestions({ data: { targetRole: role } });
    const fields = questions.map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});


test('healthcare, accounting, IT and project-management interviews separate distinct evidence', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Registered Nurse', required: ['healthcareSetting', 'healthcareDiscipline', 'patientGroup', 'clinicalScope', 'clinicalCaseload', 'clinicalResponsibilities', 'clinicalStandards', 'infectionControl', 'patientSafety', 'clinicalAuthority', 'clinicalSupervision'] },
    { role: 'Accountant', required: ['accountingScope', 'accountingEntities', 'accountingVolume', 'accountingProcesses', 'accountingClose', 'accountingStandards', 'accountingTax', 'accountingSystems', 'accountingAudit', 'accountingControls', 'accountingAuthority', 'accountingSignoff'] },
    { role: 'IT Support Specialist', required: ['itSpecialism', 'itEnvironment', 'itUsers', 'itInfrastructure', 'itProjects', 'itProjectRole', 'itTools', 'itTicketing', 'itSecurity', 'itBackupRecovery', 'itAuthority', 'itChangeApproval'] },
    { role: 'Project Manager', required: ['pmProjectPortfolio', 'pmIndustry', 'pmProjectScale', 'pmLifecycle', 'pmBudget', 'pmSchedule', 'pmResources', 'pmRisk', 'pmIssues', 'pmChange', 'pmTeam', 'pmVendors', 'pmAuthority', 'pmApproval'] }
  ];
  for (const { role, required } of cases) {
    const questions = getWorkHistoryQuestions({ data: { targetRole: role } });
    const fields = questions.map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});


test('engineering, architecture, procurement, marketing, education, trades, logistics and social-care interviews retain focused specialist evidence', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Civil Engineer', required: ['engineeringDiscipline', 'engineeringSpecialisation', 'projectPurpose', 'projectRole', 'technicalDesign', 'engineeringStandards', 'technicalAuthority', 'technicalSignoff', 'engineeringRegistration'] },
    { role: 'Architectural Technologist', required: ['architectureTitle', 'architectureStatus', 'projectTypes', 'designStages', 'designDocuments', 'buildingCodes', 'planningApprovals', 'contractAdministration', 'sacapStatus'] },
    { role: 'Procurement Officer', required: ['procurementCategory', 'procurementSpend', 'supplierCount', 'sourcingDocuments', 'bidEvaluation', 'supplierPerformance', 'contractAuthority', 'procurementApproval'] },
    { role: 'Marketing Manager', required: ['marketingPortfolio', 'marketingAudience', 'marketingStrategy', 'marketingChannels', 'marketingBudget', 'marketingCampaigns', 'marketingMetrics', 'marketingApproval'] },
    { role: 'School Teacher', required: ['educationLevel', 'educationSubjects', 'educationGrades', 'lessonPlanning', 'curriculum', 'educationAssessment', 'marking', 'inclusiveLearning', 'teacherRegistration'] },
    { role: 'Electrician', required: ['tradeSpecialism', 'authorisedWork', 'tradeProjects', 'tradeTools', 'tradeStandards', 'tradeQuoting', 'tradeQuality', 'tradeAuthority'] },
    { role: 'Logistics Manager', required: ['logisticsOperation', 'logisticsVolume', 'fleetScale', 'warehouseScale', 'planningDispatch', 'logisticsSystems', 'logisticsKpis', 'logisticsApproval'] },
    { role: 'Social Worker', required: ['careSetting', 'careClientGroups', 'careCaseload', 'careAssessments', 'carePlans', 'careSafeguarding', 'mandatoryReporting', 'careCredentials', 'careSupervision'] }
  ];
  for (const { role, required } of cases) {
    const questions = getWorkHistoryQuestions({ data: { targetRole: role } });
    const fields = questions.map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});


test('retail, HR, finance, hospitality, fitness, property, sports and technology interviews use focused questions', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Retail Store Manager', required: ['departmentAndProducts', 'customerSegments', 'teamAndLeadership', 'directReports', 'salesTargets', 'targetPeriod', 'commercialTurnover', 'grossMargin', 'stockManagement', 'supplierManagement', 'financialControls', 'accountManagement', 'decisionAuthority'] },
    { role: 'HR Manager', required: ['hrWorkforceScope', 'hrSites', 'hrRecruitment', 'hrRecruitmentVolume', 'hrEmployeeRelations', 'hrCaseAuthority', 'hrLabourLaw', 'hrSystems', 'hrAdvisory', 'hrApproval'] },
    { role: 'Financial Analyst', required: ['financeDomain', 'financeOutputs', 'financialModels', 'modelMethods', 'financialStatements', 'financialRatios', 'budgeting', 'forecasting', 'varianceAnalysis', 'riskMethodology', 'financeAuthority'] },
    { role: 'Hotel Manager', required: ['hospitalitySetting', 'hospitalityRole', 'hospitalityVolume', 'hospitalityEvents', 'hospitalitySystems', 'hospitalityTeam', 'hospitalityFoodSafety', 'hospitalityBudget', 'hospitalityCostControl'] },
    { role: 'Personal Trainer', required: ['fitnessSpecialism', 'fitnessClientGroups', 'fitnessAssessment', 'fitnessProgramming', 'fitnessMethods', 'fitnessSafety', 'fitnessReferrals', 'fitnessCredentials', 'fitnessAuthority'] },
    { role: 'Property Manager', required: ['propertyType', 'propertyPortfolio', 'tenantOnboarding', 'propertyInspections', 'rentCollection', 'arrears', 'propertyBudgets', 'maintenanceCoordination', 'propertyCompliance', 'propertyAuthority'] },
    { role: 'Sports Coach', required: ['sportsDiscipline', 'sportsLevel', 'sportsRole', 'sportsParticipants', 'sportsProgramme', 'sportsPerformance', 'sportsSafeguarding', 'sportsCredentials', 'sportsFinalAuthority'] },
    { role: 'Technology Product Manager', required: ['technologyDomain', 'technologyProducts', 'technologyUsers', 'technologyLifecycle', 'technologyRequirements', 'technologyDesign', 'technologyStack', 'technologyTesting', 'technologyDeployment', 'technologySecurity', 'technologyApproval'] }
  ];
  for (const { role, required } of cases) {
    const questions = getWorkHistoryQuestions({ data: { targetRole: role } });
    const fields = questions.map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});


test('real-estate, construction, manufacturing, security, administration, creative, agriculture, banking and energy interviews retain distinct evidence', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Estate Agent', required: ['realEstateMarket', 'realEstatePropertyTypes', 'realEstateLeadGeneration', 'realEstateQualification', 'realEstateViewings', 'realEstateTransactions', 'realEstateCompliance', 'realEstateCredentials'] },
    { role: 'Construction Site Manager', required: ['constructionSector', 'constructionProjectTypes', 'constructionScope', 'constructionRole', 'constructionPlanning', 'constructionSubcontractors', 'constructionCertificates', 'constructionSafety', 'constructionAuthority'] },
    { role: 'Production Manager', required: ['manufacturingSector', 'manufacturingProducts', 'manufacturingProcess', 'manufacturingScale', 'manufacturingResponsibilities', 'manufacturingSystems', 'manufacturingQuality', 'manufacturingMetrics', 'manufacturingAuthority'] },
    { role: 'Security Officer', required: ['securityEnvironment', 'securitySites', 'securityDuties', 'securityIncidentResponse', 'securitySystems', 'securityProcedures', 'securityCredentials', 'securityAuthority'] },
    { role: 'Administrative Assistant', required: ['adminIndustry', 'adminDepartment', 'adminWorkload', 'adminScheduling', 'adminCorrespondence', 'adminDataCapture', 'adminSystems', 'adminAccuracy', 'adminAuthority'] },
    { role: 'Graphic Designer', required: ['creativeDiscipline', 'creativeSpecialism', 'creativePortfolio', 'creativeContribution', 'creativeTools', 'creativeBriefs', 'creativeRevisions', 'creativeRights'] },
    { role: 'Farm Manager', required: ['agriSector', 'agriOperation', 'agriScale', 'agriCrops', 'agriLivestock', 'agriOperations', 'agriMachinery', 'agriCompliance', 'agriAuthority'] },
    { role: 'Banking Consultant', required: ['financialServicesArea', 'financialServicesClients', 'financialServicesVolumes', 'financialServicesTasks', 'financialServicesSystems', 'financialServicesCompliance', 'financialServicesCredentials', 'financialServicesApproval'] },
    { role: 'Renewable Energy Technician', required: ['energyDomain', 'energyAssets', 'energyProjects', 'energyResponsibilities', 'energyOperations', 'energyMaintenance', 'energyMonitoring', 'energyStandards', 'energyCredentials'] }
  ];
  for (const { role, required } of cases) {
    const questions = getWorkHistoryQuestions({ data: { targetRole: role } });
    const fields = questions.map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});


test('general fallback interview asks focused questions and preserves unique fields', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const questions = getWorkHistoryQuestions({ data: { targetRole: 'Operations Assistant' } });
  const fields = questions.map(item => item.field);
  for (const field of ['employerAndTitle', 'dates', 'workEnvironment', 'department', 'coreResponsibilities', 'personalTasks', 'toolsAndSystems', 'independentWork', 'decisionAuthority', 'approvalLimits', 'achievements', 'achievementEvidence']) {
    assert.ok(fields.includes(field), `general fallback is missing ${field}`);
  }
  assert.equal(new Set(fields).size, fields.length);
});



test('travel and tourism has a dedicated interview path separate from hospitality', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const travel = getWorkHistoryQuestions({ data: { targetRole: 'Travel Consultant' } });
  const travelFields = travel.map(item => item.field);
  for (const field of ['travelTourismSetting', 'travelTourismRole', 'travelTourismServices', 'travelTourismSystems', 'travelTourismItineraries', 'travelTourismTicketing', 'travelTourismDisruptions', 'travelTourismSales', 'travelTourismOutcomes']) {
    assert.ok(travelFields.includes(field), `travel and tourism interview is missing ${field}`);
  }
  assert.equal(travelFields.some(field => field.startsWith('hospitality')), false, 'travel consultant must not be routed into the hospitality bank');

  const tourGuide = getWorkHistoryQuestions({ data: { targetRole: 'Tour Guide' } }).map(item => item.field);
  assert.ok(tourGuide.includes('travelTourismGuiding'), 'tour guides need destination and group-specific questions');

  const hotel = getWorkHistoryQuestions({ data: { targetRole: 'Hotel Manager' } }).map(item => item.field);
  assert.ok(hotel.includes('hospitalitySetting'), 'hotel managers must retain the hospitality bank');
  assert.equal(hotel.some(field => field.startsWith('travelTourism')), false, 'hotel management must not be routed into travel tourism');
});


test('marine, aviation and economics roles use dedicated specialist interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Marine Operations Officer', required: ['marineSector', 'marineRole', 'marineVessel', 'marineOperations', 'marineSafety', 'marineCompliance', 'marineCredentials', 'marineAuthority'] },
    { role: 'Commercial Pilot', required: ['aviationSector', 'aviationRole', 'aviationAircraft', 'aviationOperations', 'aviationSafety', 'aviationCompliance', 'aviationCredentials', 'aviationAuthority'] },
    { role: 'Economist', required: ['economicsField', 'economicsRole', 'economicsMethods', 'economicsData', 'economicsTools', 'economicsModels', 'economicsOutputs', 'economicsCredentials'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});

test('marine and aviation technical roles can retain their engineering specialist path', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const marineEngineer = getWorkHistoryQuestions({ data: { targetRole: 'Marine Engineer' } }).map(item => item.field);
  assert.ok(marineEngineer.includes('marineSector'));
  assert.ok(marineEngineer.includes('engineeringDiscipline'));
  const aircraftEngineer = getWorkHistoryQuestions({ data: { targetRole: 'Aircraft Engineer' } }).map(item => item.field);
  assert.ok(aircraftEngineer.includes('aviationSector'));
  assert.ok(aircraftEngineer.includes('engineeringDiscipline'));
});

test('science and accounting retain their existing dedicated interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const science = getWorkHistoryQuestions({ data: { targetRole: 'Research Scientist' } }).map(item => item.field);
  for (const field of ['scienceDiscipline', 'scienceMethods', 'scienceEquipment', 'scienceDataAnalysis', 'scienceCredentials']) assert.ok(science.includes(field));
  const accounting = getWorkHistoryQuestions({ data: { targetRole: 'Accountant' } }).map(item => item.field);
  for (const field of ['accountingScope', 'accountingProcesses', 'accountingStandards', 'accountingTax', 'accountingSystems', 'accountingSignoff']) assert.ok(accounting.includes(field));
});


test('safety, mining, infrastructure, NGO, domestic work, government and general-worker roles have dedicated interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Occupational Health and Safety Officer', required: ['safetySector', 'safetyRole', 'safetyRiskAssessments', 'safetyInspections', 'safetyIncidents', 'safetyLegal', 'safetyAudits', 'safetyCredentials', 'safetyAuthority'] },
    { role: 'Underground Miner', required: ['miningOperation', 'miningCommodity', 'miningRole', 'miningEquipment', 'miningMethods', 'miningSafety', 'miningCompliance', 'miningCredentials'] },
    { role: 'Mining Engineer', required: ['miningOperation', 'miningSafety', 'engineeringDiscipline', 'technicalAuthority'] },
    { role: 'Infrastructure Project Officer', required: ['infrastructureType', 'infrastructureRole', 'infrastructureLifecycle', 'infrastructureProjects', 'infrastructureDelivery', 'infrastructureCompliance', 'infrastructureOutcomes'] },
    { role: 'NGO Programme Officer', required: ['ngoMission', 'ngoRole', 'ngoProgramme', 'ngoBeneficiaries', 'ngoProjectCycle', 'ngoFunding', 'ngoMonitoring', 'ngoSafeguarding'] },
    { role: 'Domestic Worker', required: ['domesticSetting', 'domesticRole', 'domesticDuties', 'domesticRoutine', 'domesticSafety', 'domesticReferences'] },
    { role: 'Municipal Administrator', required: ['governmentSphere', 'governmentDepartment', 'governmentRole', 'governmentMandate', 'governmentPolicy', 'governmentSystems', 'governmentAuthority'] },
    { role: 'General Worker', required: ['workerEnvironment', 'workerRole', 'workerTasks', 'workerTools', 'workerPhysicalWork', 'workerSafety', 'workerShifts'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});

test('sector and profession paths combine for hybrid public-sector, NGO and infrastructure roles', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const publicAccountant = getWorkHistoryQuestions({ data: { targetRole: 'Municipal Accountant' } }).map(item => item.field);
  assert.ok(publicAccountant.includes('governmentSphere'));
  assert.ok(publicAccountant.includes('accountingProcesses'));

  const ngoSocialWorker = getWorkHistoryQuestions({ data: { targetRole: 'NGO Social Worker' } }).map(item => item.field);
  assert.ok(ngoSocialWorker.includes('ngoMission'));
  assert.ok(ngoSocialWorker.includes('careAssessments'));

  const infrastructureEngineer = getWorkHistoryQuestions({ data: { targetRole: 'Civil Infrastructure Engineer' } }).map(item => item.field);
  assert.ok(infrastructureEngineer.includes('infrastructureType'));
  assert.ok(infrastructureEngineer.includes('engineeringDiscipline'));
});


test('leisure, outdoor, lifestyle, care, entertainment and educational roles use dedicated interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Leisure Centre Manager', required: ['leisureSetting', 'leisureRole', 'leisureActivities', 'leisureSafety', 'leisureFacilities', 'leisureResults'] },
    { role: 'Adventure Guide', required: ['outdoorEnvironment', 'outdoorRole', 'outdoorPlanning', 'outdoorRisk', 'outdoorEmergencies', 'outdoorCredentials'] },
    { role: 'Personal Stylist', required: ['lifestyleService', 'lifestyleRole', 'lifestyleNeeds', 'lifestyleDelivery', 'lifestylePrivacy'] },
    { role: 'Home-Based Care Worker', required: ['careSetting', 'careRole', 'careNeeds', 'careDuties', 'careSafety', 'careAuthority'] },
    { role: 'Theatre Stage Manager', required: ['entertainmentFormat', 'entertainmentRole', 'entertainmentProduction', 'entertainmentTechnical', 'entertainmentSafety'] },
    { role: 'Vocational Training Facilitator', required: ['educationalSetting', 'educationalRole', 'educationalProgramme', 'educationalDelivery', 'educationalAssessment'] },
    { role: 'ECD Practitioner', required: ['educationalSetting', 'educationalRole', 'careSetting', 'careDuties'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});

test('leisure, outdoor and entertainment roles remain separate from unrelated hospitality paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const leisure = getWorkHistoryQuestions({ data: { targetRole: 'Recreation Centre Supervisor' } }).map(item => item.field);
  assert.ok(leisure.includes('leisureSetting'));
  const outdoor = getWorkHistoryQuestions({ data: { targetRole: 'Wilderness Guide' } }).map(item => item.field);
  assert.ok(outdoor.includes('outdoorEnvironment'));
  const entertainment = getWorkHistoryQuestions({ data: { targetRole: 'Theatre Production Manager' } }).map(item => item.field);
  assert.ok(entertainment.includes('entertainmentFormat'));
});


test('fashion, beauty, personal care, automotive, animal, home and garden roles use dedicated interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Fashion Buyer', required: ['fashionSector', 'fashionRole', 'fashionRange', 'fashionSourcing', 'fashionMerchandising'] },
    { role: 'Beauty Therapist', required: ['beautySetting', 'beautyRole', 'beautyTreatments', 'beautyHygiene', 'beautyContraindications', 'beautyTraining'] },
    { role: 'Hairdresser', required: ['personalCareSetting', 'personalCareRole', 'personalCareServices', 'personalCareHygiene'] },
    { role: 'Automotive Mechanic', required: ['automotiveSector', 'automotiveRole', 'automotiveDiagnostics', 'automotiveWork', 'automotiveSafety', 'tradeSpecialism'] },
    { role: 'Veterinary Nurse', required: ['animalSetting', 'animalRole', 'animalCare', 'animalHealth', 'animalWelfare'] },
    { role: 'Interior Designer', required: ['homeSector', 'homeRole', 'homeAssessment', 'homePlanning', 'homeMaterials'] },
    { role: 'Landscaper', required: ['gardenSetting', 'gardenRole', 'gardenPlants', 'gardenTasks', 'gardenEquipment'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});

test('automotive, home and garden specialist paths combine with relevant technical trades where appropriate', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const mechanic = getWorkHistoryQuestions({ data: { targetRole: 'Automotive Mechanic' } }).map(item => item.field);
  assert.ok(mechanic.includes('automotiveSector'));
  assert.ok(mechanic.includes('tradeSpecialism'));
  const handyman = getWorkHistoryQuestions({ data: { targetRole: 'Home Maintenance Handyman' } }).map(item => item.field);
  assert.ok(handyman.includes('homeSector'));
  assert.ok(handyman.includes('homeRole'));
  const horticulturist = getWorkHistoryQuestions({ data: { targetRole: 'Horticulturist' } }).map(item => item.field);
  assert.ok(horticulturist.includes('gardenSetting'));
  assert.ok(horticulturist.includes('agriMethods'));
});


test('contact-centre and BPO roles use a dedicated customer-operations interview path', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Call Centre Agent', required: ['contactCentreOperation', 'contactCentreCampaign', 'contactCentreChannels', 'contactCentreVolume', 'contactCentreSystems', 'contactCentreResolution', 'contactCentreEscalation', 'contactCentreTargets', 'contactCentreQuality', 'contactCentreCompliance'] },
    { role: 'BPO Quality Analyst', required: ['contactCentreOperation', 'contactCentreSystems', 'contactCentreQuality', 'contactCentrePerformance'] },
    { role: 'Contact Centre Team Leader', required: ['contactCentreSupport', 'contactCentreShift', 'contactCentreOutcomes'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});

test('professional drivers use a dedicated transport and road-safety interview path', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Truck Driver', required: ['driverWorkType', 'driverVehicle', 'driverLicence', 'driverPdp', 'driverRoutes', 'driverDistance', 'driverLoads', 'driverInspections', 'driverSafety', 'driverRecords', 'driverIncidents'] },
    { role: 'Delivery Driver', required: ['driverWorkType', 'driverPlanning', 'driverCustomerHandling', 'driverPerformance'] },
    { role: 'Forklift Operator', required: ['driverVehicle', 'driverEquipment', 'driverSafety'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});


test('emergency, telecoms, utilities, religious, corrections, consulting and executive roles use specialist interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Firefighter', required: ['emergencyDiscipline', 'emergencyIncidents', 'emergencyProtocols', 'emergencyEquipment', 'emergencySafety', 'emergencyCredentials'] },
    { role: 'Paramedic', required: ['emergencyIncidents', 'emergencyMedicalScope', 'emergencyProtocols', 'emergencyRecords'] },
    { role: 'Fibre Technician', required: ['telecomNetwork', 'telecomWork', 'telecomEquipment', 'telecomFaults', 'telecomFieldSafety'] },
    { role: 'Water Treatment Operator', required: ['utilityService', 'utilityAssets', 'utilitySystems', 'utilitySafety', 'utilityQuality'] },
    { role: 'Pastor', required: ['religiousOrganisation', 'religiousResponsibilities', 'religiousPastoral', 'religiousGovernance'] },
    { role: 'Correctional Officer', required: ['correctionsSetting', 'correctionsDuties', 'correctionsProcedures', 'correctionsSafety', 'correctionsAuthority'] },
    { role: 'Management Consultant', required: ['consultingDiscipline', 'consultingProblem', 'consultingMethods', 'consultingDeliverables', 'consultingOutcomes'] },
    { role: 'Chief Financial Officer', required: ['executiveMandate', 'executiveScale', 'executivePnl', 'executiveGovernance', 'executiveDecisions'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});

test('job-seeker onboarding captures employment circumstances, work eligibility and work setting separately', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);
  const id = '27820000181';

  await engine.saveOnboardingState(id, { step: 'EMPLOYMENT_CONTEXT', seekerType: 'GENERAL', data: {} });
  const contextPrompt = await engine.handleJobSeekerMessage(id, 'I am retrenched and now doing informal and gig work');
  assert.match(contextPrompt.text, /highest completed school or college qualification/i);
  let state = await engine.getOnboardingState(id);
  assert.equal(state.data.employmentContext, 'I am retrenched and now doing informal and gig work');

  await engine.saveOnboardingState(id, { step: 'WORK_ELIGIBILITY', data: {} });
  const eligibilityPrompt = await engine.handleJobSeekerMessage(id, 'South African citizen');
  assert.match(eligibilityPrompt.text, /work arrangement/i);
  state = await engine.getOnboardingState(id);
  assert.equal(state.data.workEligibility, 'South African citizen');

  await engine.saveOnboardingState(id, { step: 'WORK_MODE', data: {} });
  const modePrompt = await engine.handleJobSeekerMessage(id, 'Remote or hybrid');
  assert.match(modePrompt.text, /Which employer types/i);
  state = await engine.getOnboardingState(id);
  assert.equal(state.data.workMode, 'Remote or hybrid');

  const employerPrompt = await engine.handleJobSeekerMessage(id, 'Public sector, private companies and international remote roles');
  assert.match(employerPrompt.text, /practical workplace, interview or access arrangements/i);
  state = await engine.getOnboardingState(id);
  assert.equal(state.data.employerScope, 'Public sector, private companies and international remote roles');

  const adjustmentPrompt = await engine.handleJobSeekerMessage(id, 'Accessible interview venue; no medical details');
  assert.match(adjustmentPrompt.text, /professional registrations, trade tests/i);
  state = await engine.getOnboardingState(id);
  assert.equal(state.data.workAdjustments, 'Accessible interview venue; no medical details');

  const credentialsPrompt = await engine.handleJobSeekerMessage(id, 'Trade test and Code 10');
  assert.match(credentialsPrompt.text, /When could you start/i);
  state = await engine.getOnboardingState(id);
  assert.equal(state.data.professionalCredentials, 'Trade test and Code 10');
});


test('commercial cleaning, warehouse operations and facilities management have distinct specialist interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Commercial Cleaning Supervisor', required: ['cleaningSetting', 'cleaningScope', 'cleaningMethods', 'cleaningChemicals', 'cleaningStandards', 'cleaningSchedule', 'cleaningInspections', 'cleaningSupervision', 'cleaningSafety', 'cleaningOutcomes'] },
    { role: 'Warehouse Inventory Controller', required: ['warehouseType', 'warehouseGoods', 'warehouseFlow', 'warehouseVolume', 'warehouseSystems', 'warehouseAccuracy', 'warehouseInventory', 'warehouseDispatch', 'warehouseSafety', 'warehouseAuthority'] },
    { role: 'Warehouse Manager', required: ['warehouseType', 'warehouseFlow', 'warehouseVolume', 'warehouseSystems', 'warehouseTeam', 'logisticsOperation', 'logisticsKpis'] },
    { role: 'Facilities Manager', required: ['facilitiesPortfolio', 'facilitiesAssets', 'facilitiesServices', 'facilitiesMaintenance', 'facilitiesContractors', 'facilitiesCompliance', 'facilitiesBudgets', 'facilitiesSystems', 'facilitiesPerformance', 'facilitiesAuthority', 'propertySystems'] },
    { role: 'Maintenance Coordinator', required: ['facilitiesRole', 'facilitiesMaintenance', 'facilitiesContractors', 'facilitiesIncidents', 'facilitiesOutcomes'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }

  const domestic = getWorkHistoryQuestions({ data: { targetRole: 'Domestic Worker' } }).map(item => item.field);
  assert.ok(domestic.includes('domesticDuties'));
  assert.equal(domestic.some(field => field.startsWith('cleaning')), false, 'domestic work should not be forced through commercial cleaning');
});


test('waste-management role matching and insurance operations have dedicated evidence-led interview paths', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Waste Management Supervisor', required: ['wasteSetting', 'wasteStreams', 'wasteProcess', 'wasteScale', 'wasteRecords', 'wasteCompliance', 'wasteSafety', 'wasteEnvironmental', 'wasteTeam', 'wasteAuthority', 'wasteOutcomes'] },
    { role: 'Recycling Operator', required: ['wasteSetting', 'wasteStreams', 'wasteEquipment', 'wasteSafety', 'wastePerformance'] },
    { role: 'Insurance Claims Assessor', required: ['insuranceBusiness', 'insuranceClass', 'insuranceClaims', 'insuranceSystems', 'insuranceCompliance', 'insuranceConduct', 'insuranceFraud', 'insuranceAuthority', 'financialServicesTasks'] },
    { role: 'Short-Term Insurance Broker', required: ['insuranceBusiness', 'insuranceClass', 'insuranceBrokerService', 'insuranceTargets', 'insuranceCredentials', 'insuranceAuthority', 'financialServicesClients'] },
    { role: 'Insurance Underwriter', required: ['insuranceUnderwriting', 'insuranceProducts', 'insuranceSystems', 'insuranceCompliance', 'insuranceAuthority'] },
    { role: 'Hotel Receptionist', required: ['hospitalitySetting', 'hospitalityRole', 'hospitalityFunctions', 'hospitalitySystems', 'hospitalityServiceStandards'] },
    { role: 'Housekeeping Supervisor', required: ['hospitalitySetting', 'hospitalityTeam', 'hospitalityScheduling', 'hospitalityServiceStandards'] },
    { role: 'Food and Beverage Manager', required: ['hospitalitySetting', 'hospitalityPurchasing', 'hospitalityRevenue', 'hospitalityCostControl'] }
  ];
  for (const { role, required } of cases) {
    const fields = getWorkHistoryQuestions({ data: { targetRole: role } }).map(item => item.field);
    for (const field of required) assert.ok(fields.includes(field), `${role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${role} must not contain duplicate question fields`);
  }
});


test('informal traders, self-employed workers and freelancers receive relevant experience questions', async () => {
  const { getWorkHistoryQuestions } = await import('../src/employment/jobOnboarding.js');
  const cases = [
    { role: 'Retail Assistant', employmentContext: 'informal trader; spaza shop', required: ['informalBusinessType', 'informalProducts', 'informalPurchasing', 'informalStock', 'informalSales', 'informalPayments', 'informalRecords', 'informalResults'] },
    { role: 'Plumber', employmentContext: 'self-employed; own business', required: ['selfEmploymentService', 'selfEmploymentClients', 'selfEmploymentDelivery', 'selfEmploymentFinance', 'selfEmploymentQuality', 'selfEmploymentEvidence', 'tradeSpecialism', 'tradeProjects', 'tradeQuoting'] },
    { role: 'Graphic Designer', employmentContext: 'freelance and gig work', required: ['freelanceServices', 'freelanceClients', 'freelanceProjects', 'freelanceTools', 'freelanceCommercial', 'freelanceResults'] }
  ];
  for (const item of cases) {
    const fields = getWorkHistoryQuestions({ data: { ...item, targetRole: item.role } }).map(question => question.field);
    for (const field of item.required) assert.ok(fields.includes(field), `${item.role} is missing ${field}`);
    assert.equal(new Set(fields).size, fields.length, `${item.role} must not contain duplicate question fields`);
  }
});

// Regression coverage for non-formal South African work histories.

test('first-time job seekers are asked about practical evidence before target roles', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  const engine = new JobSeekerOnboardingEngine(null);

  const noExampleId = '27820000071';
  await engine.saveOnboardingState(noExampleId, {
    step: 'FIRST_TIME_INTERESTS',
    seekerType: 'FIRST_TIME',
    data: {}
  });
  let result = await engine.handleJobSeekerMessage(noExampleId, 'I am interested in computers');
  assert.match(result.text, /Outside formal employment/i);
  result = await engine.handleJobSeekerMessage(noExampleId, 'No');
  assert.match(result.text, /Which specific job titles or roles/i);
  let state = await engine.getOnboardingState(noExampleId);
  assert.equal(state.data.interests, 'I am interested in computers');
  assert.equal(state.data.nonFormalExperience, 'No');
  assert.equal(state.data.nonFormalExperienceExample, '');

  const exampleId = '27820000072';
  await engine.saveOnboardingState(exampleId, {
    step: 'FIRST_TIME_INTERESTS',
    seekerType: 'FIRST_TIME',
    data: {}
  });
  result = await engine.handleJobSeekerMessage(exampleId, 'I enjoy fixing phones');
  assert.match(result.text, /Outside formal employment/i);
  result = await engine.handleJobSeekerMessage(exampleId, 'Yes, I repaired phones for neighbours');
  assert.match(result.text, /Tell me about one example/i);
  result = await engine.handleJobSeekerMessage(exampleId, 'I diagnosed faults and replaced screens for five neighbours');
  assert.match(result.text, /Which specific job titles or roles/i);
  state = await engine.getOnboardingState(exampleId);
  assert.equal(state.data.nonFormalExperience, 'Yes, I repaired phones for neighbours');
  assert.equal(state.data.nonFormalExperienceExample, 'I diagnosed faults and replaced screens for five neighbours');
});

test('first-time candidate CVs include declared practical projects without inventing employment', () => {
  const cv = buildCv({
    name: 'First Job Candidate',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Junior Mobile Phone Technician',
      nonFormalExperience: 'I repaired phones for neighbours in my community',
      nonFormalExperienceExample: 'I diagnosed faults and replaced screens for five neighbours'
    }
  });
  assert.match(cv, /PRACTICAL, VOLUNTEER & PROJECT EXPERIENCE/);
  assert.match(cv, /repaired phones for neighbours/i);
  assert.match(cv, /diagnosed faults and replaced screens for five neighbours/i);
  assert.doesNotMatch(cv, /PROFESSIONAL EXPERIENCE|Employer:|Employment dates:/);
});
