import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProfessionalProfile, analyseVacancyFit, generateProfessionalCv, generateCoverLetter, buildInterviewPrep, buildApplicationPack, recordApplicationPackAnswer, resolveApplicationPackQuestion, correctApplicationPackAnswer, buildRequiredDocumentChecklist } from '../src/employment/professionalCareer.js';

const profile = {
  fullName: 'Amina Dlamini',
  phone: '+27 82 000 0000',
  email: 'amina@example.com',
  targetRole: 'Senior Operations Manager',
  professionalSummary: 'Operations leader with experience in logistics and process improvement.',
  skills: ['operations management', 'logistics', 'process improvement', 'budgeting'],
  experience: [{ title: 'Operations Manager', employer: 'Example Logistics', from: '2020', to: '2025', description: 'Managed warehouse and distribution operations.', achievements: ['Reduced dispatch delays by 18%'] }],
  education: [{ qualification: 'BCom', institution: 'Example University', year: '2019' }],
  certifications: ['Project Management Certificate'],
  languages: ['English', 'isiZulu']
};

test('professional profile completeness reports missing facts without filling them in', () => {
  const result = buildProfessionalProfile({ fullName: 'Amina' });
  assert.equal(result.readyForTailoring, false);
  assert.ok(result.missing.includes('target role'));
  assert.ok(result.missing.includes('education or qualification history'));
});

test('vacancy fit exposes evidence and gaps without presenting a hiring probability', () => {
  const fit = analyseVacancyFit(profile, { title: 'Senior Operations Manager', description: 'Logistics operations, budgeting, procurement and team leadership' });
  assert.ok(fit.score > 0);
  assert.ok(fit.matchedKeywords.includes('logistics'));
  assert.ok(fit.gaps.includes('procurement') || fit.gaps.includes('team'));
  assert.match(fit.caveat, /not a hiring probability/);
});

test('tailored CV uses candidate facts and does not invent missing achievements or education', () => {
  const cv = generateProfessionalCv(profile, { vacancy: { title: 'Operations Lead', description: 'Logistics operations' }, version: 'operations' });
  assert.match(cv.text, /Amina Dlamini/);
  assert.match(cv.text, /Reduced dispatch delays by 18%/);
  assert.doesNotMatch(cv.text, /candidate@myai|Gauteng, South Africa|National Senior Certificate/);
  assert.equal(cv.version, 'operations');
});

test('cover letter does not claim unsupported experience', () => {
  const letter = generateCoverLetter({ fullName: 'Amina Dlamini', skills: ['logistics'] }, { title: 'Planner', companyName: 'Acme' });
  assert.match(letter, /Planner at Acme/);
  assert.match(letter, /logistics/);
  assert.doesNotMatch(letter, /ten years|expert|award-winning/i);
});

test('interview preparation is grounded in actual profile evidence', () => {
  const prep = buildInterviewPrep(profile, { title: 'Operations Manager' });
  assert.equal(prep.role, 'Operations Manager');
  assert.ok(prep.questions[1].preparation.includes('Reduced dispatch delays by 18%'));
  assert.match(prep.instruction, /real examples only/);
});

test('professional tools understand existing mrAI job-seeker onboarding fields', () => {
  const result = generateProfessionalCv({
    fullName: 'Thabo Mokoena',
    targetRole: 'Operations Supervisor',
    experienceAndSkills: 'Worked as a warehouse team leader for three years. Skills: stock control, dispatch planning.',
    highestEducation: 'National Diploma in Logistics',
    email: 'thabo@example.com',
    story: 'Experienced logistics worker.'
  });
  assert.match(result.text, /National Diploma in Logistics/);
  assert.match(result.text, /warehouse team leader/);
  assert.match(result.text, /Experienced logistics worker/);
});


test('application pack binds outputs to the exact vacancy and leaves unsupported screening answers blank', () => {
  const pack = buildApplicationPack({
    fullName: 'Amina Dlamini',
    phone: '+27 82 000 0000',
    email: 'amina@example.com',
    targetRole: 'Operations Manager',
    skills: ['logistics'],
    experience: [{ title: 'Operations Manager', description: 'Managed warehouse and distribution operations.' }]
  }, {
    vacancy_id: 'vac-123',
    title: 'Operations Manager',
    company_name: 'Acme Logistics',
    location: 'Johannesburg',
    source_name: 'Verified employer board',
    description: 'Manage logistics operations',
    applicationQuestions: [
      'Describe your warehouse operations experience',
      'Do you hold a valid forklift licence?'
    ],
    requiredDocuments: ['CV', 'Certified qualification']
  }, { candidateId: 'candidate-1', version: '3' });
  assert.equal(pack.candidateId, 'candidate-1');
  assert.equal(pack.vacancyId, 'vac-123');
  assert.equal(pack.vacancySnapshot.company, 'Acme Logistics');
  assert.equal(pack.screeningAnswers[0].status, 'CANDIDATE_INPUT_REQUIRED');
  assert.equal(pack.screeningAnswers[0].answer, null);
  assert.ok(pack.screeningAnswers[0].profileEvidence.length > 0);
  assert.equal(pack.screeningAnswers[1].status, 'CANDIDATE_INPUT_REQUIRED');
  assert.ok(pack.missingCandidateInput.includes('answer: Do you hold a valid forklift licence?'));
  assert.deepEqual(pack.requiredDocuments, ['CV', 'Certified qualification']);
  assert.equal(pack.approvalRequired, true);
  assert.equal(pack.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(pack.readyForSubmission, false);
});

test('application pack records only explicit candidate screening answers and keeps them unverified', () => {
  const pack = buildApplicationPack({
    fullName: 'Amina Dlamini', email: 'amina@example.com', phone: '+27 82 000 0000',
    targetRole: 'Operations Manager', skills: ['logistics']
  }, {
    vacancy_id: 'vac-answers', title: 'Operations Manager', company_name: 'Acme',
    applicationQuestions: ['Describe your experience', 'Do you hold a forklift licence?']
  }, { candidateId: 'candidate-1' });

  const first = recordApplicationPackAnswer(pack, 1, 'I managed warehouse dispatch for three years.');
  assert.equal(first.success, true);
  assert.equal(first.pack.screeningAnswers[0].answer, 'I managed warehouse dispatch for three years.');
  assert.equal(first.pack.screeningAnswers[0].status, 'CANDIDATE_SUPPLIED_REVIEW_REQUIRED');
  assert.equal(first.pack.screeningAnswers[1].answer, null);
  assert.equal(first.remainingQuestions, 1);
  assert.equal(first.readyForCandidateReview, false);
  assert.equal(first.readyForSubmission, false);

  const second = recordApplicationPackAnswer(first.pack, 2, 'No, I do not currently hold that licence.');
  assert.equal(second.success, true);
  assert.equal(second.remainingQuestions, 0);
  assert.equal(second.readyForCandidateReview, true);
  assert.equal(second.pack.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(second.readyForSubmission, true);
  assert.equal(second.pack.readyForSubmission, true);
  assert.equal(recordApplicationPackAnswer(pack, 0, 'x').reason, 'QUESTION_NOT_FOUND');
  assert.equal(recordApplicationPackAnswer(pack, 1, ' ').reason, 'EMPTY_ANSWER');
  assert.equal(recordApplicationPackAnswer(pack, 1, 'x'.repeat(2001)).reason, 'ANSWER_TOO_LONG');
});

test('application pack reuses only an exact previously supplied Lever question and leaves wording changes unanswered', () => {
  const profile = {
    fullName: 'Amina Dlamini', email: 'amina@example.com', phone: '+27 82 000 0000',
    targetRole: 'Operations Manager', skills: ['logistics'],
    leverAnswers: {
      'Describe your warehouse operations experience': 'I managed warehouse dispatch for three years.'
    }
  };
  const exact = buildApplicationPack(profile, {
    vacancy_id: 'vac-exact', title: 'Operations Manager', company_name: 'Acme',
    applicationQuestions: ['Describe your warehouse operations experience']
  }, { candidateId: 'candidate-1' });
  assert.equal(exact.screeningAnswers[0].answer, 'I managed warehouse dispatch for three years.');
  assert.equal(exact.screeningAnswers[0].status, 'CANDIDATE_PREVIOUSLY_SUPPLIED_REVIEW_REQUIRED');
  assert.equal(exact.missingCandidateInput.some((item) => item.startsWith('answer: ')), false);
  assert.equal(exact.approvalRequired, true);
  assert.equal(exact.submissionStatus, 'NOT_SUBMITTED');
  assert.equal(exact.readyForSubmission, true);

  const changed = buildApplicationPack(profile, {
    vacancy_id: 'vac-changed', title: 'Operations Manager', company_name: 'Acme',
    applicationQuestions: ['Describe your distribution-centre experience']
  }, { candidateId: 'candidate-1' });
  assert.equal(changed.screeningAnswers[0].answer, null);
  assert.equal(changed.screeningAnswers[0].status, 'CANDIDATE_INPUT_REQUIRED');
  assert.ok(changed.missingCandidateInput.some((item) => item === 'answer: Describe your distribution-centre experience'));
});


test('required document checklist matches only explicitly classified candidate documents', () => {
  const checklist = buildRequiredDocumentChecklist({
    pendingDocuments: [
      { objectKey: 'private/cv.pdf', fileName: 'Amina-CV.pdf', contentType: 'application/pdf', classification: 'CV' },
      { objectKey: 'private/degree.pdf', fileName: 'degree.pdf', contentType: 'application/pdf', classification: 'QUALIFICATION' },
      { objectKey: 'private/letter.pdf', fileName: 'reference.pdf', classification: 'REFERENCE' }
    ]
  }, ['CV', 'Certified qualification', 'Reference letter', 'Police clearance']);
  assert.deepEqual(checklist.map((item) => item.status), [
    'AVAILABLE_CANDIDATE_DOCUMENT',
    'AVAILABLE_CANDIDATE_DOCUMENT',
    'AVAILABLE_CANDIDATE_DOCUMENT',
    'MISSING_CANDIDATE_DOCUMENT'
  ]);
  assert.equal(checklist[0].objectKey, 'private/cv.pdf');
  assert.equal(checklist[3].objectKey, null);
});

test('application pack blocks review readiness when a required supporting document is missing', () => {
  const pack = buildApplicationPack({
    fullName: 'Amina Dlamini', email: 'amina@example.com', phone: '+27 82 000 0000',
    targetRole: 'Operations Manager', skills: ['logistics'],
    pendingDocuments: [{ objectKey: 'private/cv.pdf', fileName: 'cv.pdf', classification: 'CV' }]
  }, {
    vacancy_id: 'vac-docs', title: 'Operations Manager', company_name: 'Acme',
    requiredDocuments: ['CV', 'Certified qualification']
  }, { candidateId: 'candidate-1' });
  assert.equal(pack.documentChecklist[0].status, 'AVAILABLE_CANDIDATE_DOCUMENT');
  assert.equal(pack.documentChecklist[1].status, 'MISSING_CANDIDATE_DOCUMENT');
  assert.ok(pack.missingCandidateInput.includes('document: Certified qualification'));
  assert.equal(pack.submissionStatus, 'NOT_SUBMITTED');
});

test('candidate can identify and correct one employer answer without changing another or approving the application', () => {
  const pack = buildApplicationPack({
    fullName: 'Amina Dlamini', phone: '+27 82 000 0000', email: 'amina@example.com',
    targetRole: 'Operations Manager', skills: ['logistics']
  }, {
    vacancy_id: 'vac-correction', title: 'Operations Manager', company_name: 'Acme',
    applicationQuestions: ['Describe your warehouse operations experience', 'Do you hold a forklift licence?', 'Do you hold a driver licence?']
  });
  const first = recordApplicationPackAnswer(pack, 1, 'I worked in dispatch for two years.');
  const second = recordApplicationPackAnswer(first.pack, 2, 'No, I do not hold one.');
  assert.equal(resolveApplicationPackQuestion(second.pack, '2').questionNumber, 2);
  assert.equal(resolveApplicationPackQuestion(second.pack, 'forklift').questionNumber, 2);
  assert.equal(resolveApplicationPackQuestion(second.pack, 'licence').reason, 'AMBIGUOUS_QUESTION');
  const corrected = correctApplicationPackAnswer(second.pack, 2, 'Yes, I obtained the licence in 2024.');
  assert.equal(corrected.success, true);
  assert.equal(corrected.pack.screeningAnswers[0].answer, 'I worked in dispatch for two years.');
  assert.equal(corrected.pack.screeningAnswers[1].answer, 'Yes, I obtained the licence in 2024.');
  assert.equal(corrected.pack.screeningAnswers[1].answerHistory[0].answer, 'No, I do not hold one.');
  assert.equal(corrected.pack.readyForSubmission, false);
  assert.equal(corrected.pack.submissionStatus, 'NOT_SUBMITTED');
});


test('public-service application packs include official Z83 guidance without collecting sensitive declarations', async () => {
  const pack = buildApplicationPack(profile, {
    vacancy_id: 'dpsa-role-1',
    title: 'Administrative Officer',
    company_name: 'Department of Public Service',
    location: 'Pretoria',
    source_name: 'GovPosts all-province RSS',
    source_reference: 'https://www.dpsa.gov.za/vacancies/advert.pdf',
    description: 'Administrative duties'
  }, { candidateId: 'candidate-1', vacancyId: 'dpsa-role-1' });
  assert.ok(pack.z83Support);
  assert.match(pack.z83Support.formUrl, /editable.*Z83.*pdf/i);
  assert.equal(pack.z83Support.vacancy.referenceNumber, '');
  assert.equal(pack.z83Support.vacancy.sourceLink, 'https://www.dpsa.gov.za/vacancies/advert.pdf');
  assert.equal(pack.z83Support.suppliedSections.advertisedPost, false);
  assert.equal(pack.z83Support.suppliedSections.contactDetails, true);
  assert.equal(pack.z83Support.suppliedSections.qualifications, true);
  assert.ok(pack.screeningAnswers.some(item => item.z83Confirmation === true));
  assert.ok(pack.screeningAnswers.some(item => item.question.includes('completed and checked the official Z83')));
  assert.doesNotMatch(pack.screeningAnswers.map(item => item.question).join(' '), /identity number|race|disability|criminal record/i);
  assert.match(pack.z83Support.privacyInstruction, /does not ask for these details in WhatsApp/i);
});

test('Z83 completion must be explicitly confirmed before a public-service pack can pass completeness', () => {
  const pack = buildApplicationPack(profile, {
    vacancy_id: 'dpsa-role-2',
    title: 'Registry Clerk',
    company_name: 'Department of Cooperative Governance',
    source_name: 'DPSA Public Service Vacancy Circular',
    source_reference: 'Circular 44 of 2026',
    description: 'Registry and administrative duties'
  }, { candidateId: 'candidate-1', vacancyId: 'dpsa-role-2' });
  const z83Index = pack.screeningAnswers.findIndex(item => item.z83Confirmation === true);
  assert.ok(z83Index >= 0);
  const notYet = recordApplicationPackAnswer(pack, z83Index + 1, 'NOT YET');
  assert.equal(notYet.success, false);
  assert.equal(notYet.reason, 'Z83_COMPLETION_REQUIRED');
  const completed = recordApplicationPackAnswer(pack, z83Index + 1, 'YES');
  assert.equal(completed.success, true);
  assert.equal(completed.pack.screeningAnswers[z83Index].answer, 'YES');
  assert.equal(completed.pack.screeningAnswers[z83Index].status, 'CANDIDATE_REPORTED_Z83_COMPLETED');
  assert.equal(completed.pack.z83CompletionReported, true);
  assert.equal(completed.pack.readyForSubmission, true);
});

test('ordinary private-sector application packs do not include Z83 requirements', () => {
  const pack = buildApplicationPack(profile, {
    vacancy_id: 'private-role-1',
    title: 'Operations Manager',
    company_name: 'Private Logistics Ltd',
    source_name: 'Lever public job board — example',
    source_reference: 'https://jobs.example.com/role',
    description: 'Operations and logistics'
  }, { candidateId: 'candidate-1', vacancyId: 'private-role-1' });
  assert.equal(pack.z83Support, null);
  assert.equal(pack.screeningAnswers.some(item => item.z83Confirmation === true), false);
});
