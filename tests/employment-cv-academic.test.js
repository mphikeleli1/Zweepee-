import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCv, buildMasterCv, validateCvQuality, isMasterCvDeliveryCommand } from '../src/employment/cvBuilder.js';
import { renderCvPdf } from '../src/employment/cvPdf.js';


test('academic CV builder preserves doctoral evidence and separates scholarly sections', async () => {
  const cv = buildCv({
    name: 'Dr Test Candidate',
    phone: '27820000000',
    jobProfile: {
      targetRole: 'Postdoctoral Research Fellow',
      qualification: 'PhD in Molecular Biology, University of Cape Town, 2024',
      email: 'researcher@example.org',
      orcid: '0000-0000-0000-0000',
      academicCv: {
        thesis: 'CRISPR-mediated resistance mechanisms in crop pathogens',
        researchExperience: 'Postdoctoral Researcher, UCT, 2024-present; led laboratory research.',
        teachingExperience: 'Guest lecturer, postgraduate molecular biology, 2023.',
        peerReviewedPublications: 'Surname A. (2025). A verified sample article. Journal of Example Studies.',
        grants: 'NRF Postdoctoral Fellowship, 2024; recipient.',
        presentations: 'Oral paper, African Plant Science Congress, 2024.',
        academicService: 'Peer reviewer, Example Journal, 2025.',
        referencesPermission: true,
        referencesAndCredentials: 'Prof Example, UCT, supervisor, example@uct.ac.za; ORCID 0000-0000-0000-0000.'
      }
    }
  });
  assert.ok(cv.includes('THESIS / DISSERTATION'));
  assert.match(cv, /RESEARCH EXPERIENCE/);
  assert.match(cv, /TEACHING EXPERIENCE/);
  assert.match(cv, /PEER-REVIEWED PUBLICATIONS/);
  assert.match(cv, /FUNDING, SCHOLARSHIPS & AWARDS/);
  assert.match(cv, /CONFERENCE PRESENTATIONS & INVITED TALKS/);
  assert.match(cv, /ACADEMIC SERVICE & LEADERSHIP/);
  assert.match(cv, /ACADEMIC REFEREES & CREDENTIALS/);
  assert.match(cv, /ORCID/);
  assert.doesNotMatch(cv, /Salary expectation|R50,000/);
});

test('doctoral candidate applying outside academia receives a focused professional CV', () => {
  const cv = buildCv({
    name: 'Dr Test Candidate',
    jobProfile: {
      targetRole: 'Business Strategy Manager',
      qualification: 'PhD in Economics',
      experienceAndSkills: 'Led economic research projects and stakeholder workshops.',
      academicCv: {
        thesis: 'A study of labour market dynamics',
        researchExperience: 'Doctoral researcher, University X, 2020-2024.',
        peerReviewedPublications: 'A long academic publication list.'
      }
    }
  });
  assert.match(cv, /PROFESSIONAL SUMMARY/);
  assert.match(cv, /RELEVANT EXPERIENCE/);
  assert.match(cv, /SELECTED RESEARCH & PROJECT EXPERIENCE/);
  assert.doesNotMatch(cv, /PEER-REVIEWED PUBLICATIONS/);
});

test('academic PDF renderer supports academic headings, 11-point body text and pagination', () => {
  const text = new TextDecoder().decode(renderCvPdf(
    'Dr Candidate\nPostdoctoral Research Fellow\nEDUCATION\nPhD, University X\nRESEARCH EXPERIENCE\n' +
    Array.from({ length: 100 }, (_, i) => 'Research project evidence item ' + (i + 1)).join('\n') +
    '\nPEER-REVIEWED PUBLICATIONS\nVerified citation'
  ));
  assert.match(text, /11 Tf/);
  assert.match(text, /PEER-REVIEWED PUBLICATIONS/);
  assert.match(text, /Page 2 of/);
});

test('doctoral onboarding collects academic evidence in a resumable sequence', async () => {
  const { JobSeekerOnboardingEngine } = await import('../src/employment/jobOnboarding.js');
  let saved = null;
  const kv = {
    get: async () => saved,
    put: async (_key, value) => { saved = value; }
  };
  const engine = new JobSeekerOnboardingEngine(kv);
  await engine.saveOnboardingState('27820000001', {
    step: 'EMPLOYMENT_MANDATE',
    seekerType: 'GRADUATE',
    data: { qualification: 'PhD in Economics', targetRole: 'Lecturer', experienceAndSkills: 'Research and teaching' }
  });
  let result = await engine.handleJobSeekerMessage('27820000001', 'YES');
  assert.ok(result.text.includes('Academic CV (1/11)'));
  const answers = [
    'Thesis: Labour economics; University X; 2024.',
    'Research assistant, University X, 2021-2024; quantitative analysis.',
    'Tutorials in economics, undergraduate level.',
    'Surname A. (2024). Verified sample paper. Journal X. Published.',
    'Book title, Publisher, 2022.',
    'Working paper on labour markets, in preparation.',
    'Doctoral scholarship, University X, 2021.',
    'Oral paper, Economics Conference, 2023.',
    'Department seminar organiser, 2022-2024.',
    'R, Python, qualitative interviews, student supervision and postgraduate mentoring.',
    'Prof Example, supervisor, example@university.ac.za; ORCID 0000-0000-0000-0000.'
  ];
  for (let i = 0; i < answers.length; i++) {
    result = await engine.handleJobSeekerMessage('27820000001', answers[i]);
  }
  assert.equal(result.completed, true);
  assert.equal(result.candidateProfile.academicCv.thesis, answers[0]);
  assert.equal(result.candidateProfile.academicCv.peerReviewedPublications, answers[3]);
  assert.equal(result.candidateProfile.academicCv.booksAndChapters, answers[4]);
  assert.equal(result.candidateProfile.academicCv.worksInProgress, answers[5]);
  assert.equal(result.candidateProfile.academicCv.academicSkills, answers[9]);
  assert.equal(result.candidateProfile.academicCv.referencesAndCredentials, answers[10]);
  const state = await engine.getOnboardingState('27820000001');
  assert.equal(state.step, 'COMPLETED');
});


test('academic CV update command is explicit and does not match unrelated CV requests', async () => {
  const { isAcademicCvUpdateCommand } = await import('../src/employment/jobOnboarding.js');
  for (const command of ['update my academic CV', 'Add my academic profile', 'complete my academic details.']) {
    assert.equal(isAcademicCvUpdateCommand(command), true, command);
  }
  for (const message of ['send my CV', 'replace my CV', 'update my CV', 'find jobs']) {
    assert.equal(isAcademicCvUpdateCommand(message), false, message);
  }
});


test('master CV is a separate non-vacancy-targeted rendering of the same verified facts', () => {
  const profile = {
    targetRole: 'Store Supervisor',
    experienceAndSkills: 'Managed merchandising, stock control and reconciliation.',
    qualification: 'BCom, University of Johannesburg, 2018',
    salaryExpectation: 'R50,000'
  };
  const master = buildMasterCv({ name: 'Candidate', phone: '27820000000', jobProfile: profile });
  const application = buildCv({ name: 'Candidate', phone: '27820000000', jobProfile: profile });
  assert.match(master, /Master Curriculum Vitae/);
  assert.doesNotMatch(master, /Seeking a Store Supervisor opportunity/);
  assert.match(application, /Seeking a Store Supervisor opportunity/);
  assert.match(master, /PROFESSIONAL REFERENCES\\nAvailable on request/);
  assert.doesNotMatch(master, /R50,000|Salary expectation/i);
});

test('professional referees are not disclosed without explicit permission', () => {
  const cv = buildCv({
    name: 'Candidate',
    jobProfile: {
      targetRole: 'Analyst',
      experienceAndSkills: 'Analysed sales reports.',
      professionalReferees: 'Prof Confidential, confidential@example.org',
      referencesPermission: false
    }
  });
  assert.match(cv, /PROFESSIONAL REFERENCES\\nAvailable on request/);
  assert.doesNotMatch(cv, /Prof Confidential|confidential@example.org/);
});

test('CV quality gate reports unverifiable education and achievement evidence without inventing details', () => {
  const result = validateCvQuality({
    targetRole: 'Store Supervisor',
    experienceAndSkills: 'Worked in retail.',
    qualification: 'BCom'
  }, 'Candidate\\nStore Supervisor\\nEDUCATION\\nBCom');
  assert.equal(result.ready, true);
  assert.ok(result.warnings.includes('educationInstitutionUnverified'));
  assert.ok(result.warnings.includes('educationCompletionYearMissing'));
  assert.ok(result.warnings.includes('nqfLevelUnverified'));
  assert.ok(result.warnings.includes('achievementEvidenceNeedsReview'));
  assert.ok(result.warnings.includes('referencesAvailableOnRequest'));
});


test('master CV retrieval command is explicit and distinct from application CV retrieval', () => {
  for (const command of ['send my master CV', 'resend master cv', 'my master cv']) {
    assert.equal(isMasterCvDeliveryCommand(command), true, command);
  }
  for (const command of ['send my CV', 'send my application CV', 'update my CV', 'find jobs']) {
    assert.equal(isMasterCvDeliveryCommand(command), false, command);
  }
});
