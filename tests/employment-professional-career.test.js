import test from 'node:test';
import assert from 'node:assert/strict';
import { buildProfessionalProfile, analyseVacancyFit, generateProfessionalCv, generateCoverLetter, buildInterviewPrep, buildApplicationPack } from '../src/employment/professionalCareer.js';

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
});
