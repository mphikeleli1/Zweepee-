import { renderCvDocx } from '../src/employment/cvDocx.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { renderCvPdf } from '../src/employment/cvPdf.js';
import { buildCv, getCvMissingFields, isCvDeliveryCommand, isCvRejectionCommand, getCvStorage, auditCvQuality } from '../src/employment/cvBuilder.js';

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
  for (const command of ['send my CV', 'Send my cv', 'send CV', 'generate my CV', 'resend my CV', 'show my CV', 'download my CV', 'my CV']) {
    assert.equal(isCvDeliveryCommand(command), true, command);
  }
  for (const message of ['find jobs', 'CV approved', 'change my CV', 'send my resume']) {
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
      salaryExpectation: 'R50K but negotiable'
    }
  });
  assert.match(cv, /Retail experience in business development and knowledge of merchandising, stock control, reconciliation and basic human resources\./);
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
  assert.equal(isCvRegenerationCommand('send my cv'), false);
  assert.equal(isCvRegenerationCommand('CV APPROVED'), false);
});


test('role-aware work-history interview saves each answer and returns a durable candidate profile', async () => {
  const { JobSeekerOnboardingEngine, getWorkHistoryInterviewQuestion, isWorkHistoryInterviewCommand } = await import('../src/employment/jobOnboarding.js');
  assert.equal(isWorkHistoryInterviewCommand('update my work experience'), true);
  assert.equal(isWorkHistoryInterviewCommand('regenerate my CV'), false);
  const engine = new JobSeekerOnboardingEngine(null);
  await engine.saveOnboardingState('27820000055', {
    step: 'WORK_HISTORY_INTERVIEW',
    data: { targetRole: 'Store Supervisor', intent: 'Retail FMCG wholesale', workHistoryInterview: { index: 0, answers: {} } }
  });
  const state = await engine.getOnboardingState('27820000055');
  assert.match(getWorkHistoryInterviewQuestion(state), /Which company did you work for/i);
  const answers = [
    'Bexzone — Department Manager',
    '2020 to 2022',
    'FMCG wholesale',
    'FMCG department',
    'Both business and walk-in retail customers',
    'Managed 8 people, including 4 direct reports',
    'Set departmental and individual sales targets',
    'Regularly met sales targets',
    'Monitored daily turnover against targets',
    'Approximately R9 million per month',
    'Approximately 1,000 SKUs',
    'Approximately 13% gross margin',
    'Ordering, receiving, replenishment and expiry-date monitoring',
    'Negotiated supplier prices and terms; checked invoices and followed up orders',
    'Cash-ups, banking and financial reconciliations',
    'Resolved customer complaints and escalations',
    'Prepared quotations, bulk orders and assisted with credit and invoicing queries',
    'Trained staff, scheduled shifts, monitored performance and occasionally assisted with recruitment',
    'Oversaw opening and closing, daily operations, company standards and health and safety',
    'Prepared regular sales and operational reports for senior management',
    'Made day-to-day decisions; senior management had final pricing and budget approval',
    'Company-wide Three-Month Sales Target Consistency Award'
  ];
  let result;
  for (const answer of answers) result = await engine.handleJobSeekerMessage('27820000055', answer);
  assert.equal(result.profileUpdateCompleted, true);
  assert.equal(result.candidateProfile.employmentHistory.employerAndTitle, answers[0]);
  assert.equal(result.candidateProfile.employmentHistory.dates, answers[1]);
  assert.equal(result.candidateProfile.employmentHistory.departmentAndProducts, answers[3]);
  assert.equal(result.candidateProfile.employmentHistory.customerSegments, answers[4]);
  assert.equal(result.candidateProfile.employmentHistory.salesTargets, answers[6]);
  assert.equal(result.candidateProfile.employmentHistory.commercialTurnover, answers[9]);
  assert.equal(result.candidateProfile.employmentHistory.productRange, answers[10]);
  assert.equal(result.candidateProfile.employmentHistory.grossMargin, answers[11]);
  assert.equal(result.candidateProfile.employmentHistory.stockManagement, answers[12]);
  assert.equal(result.candidateProfile.employmentHistory.decisionAuthority, answers[20]);
  assert.equal((await engine.getOnboardingState('27820000055')).step, 'COMPLETED');
});

test('CV builder renders structured work history without leaking salary or inventing authority', () => {
  const cv = buildCv({
    name: 'B Candidate',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Store Supervisor',
      experienceAndSkills: 'Retail management and FMCG wholesale operations',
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
