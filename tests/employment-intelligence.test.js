import test from 'node:test';
import assert from 'node:assert/strict';
import { analyseEmploymentFitWithAI, buildEmploymentEvidenceLedger, draftEmploymentNarrativeWithAI, rankEmploymentVacanciesWithAI } from '../src/employment/intelligence.js';

test('employment AI maps semantic vacancy requirements only to exact candidate evidence IDs', async () => {
  let sent = '';
  const env = {
    AI: {
      run: async (_model, input) => {
        sent = input.messages[1].content;
        return { response: JSON.stringify({
          requirementMatches: [
            { requirement: 'customer service', factIds: ['experience.0.description', 'made.up.fact'], kind: 'transferable', reason: 'The candidate describes direct customer interaction.' },
            { requirement: 'advanced accounting', factIds: ['made.up.fact'], reason: 'Unsupported.' },
            { requirement: 'forklift licence', factIds: ['skills.0'], reason: 'Not in vacancy.' }
          ],
          transferableSkills: [
            { skill: 'Customer communication', factIds: ['experience.0.description', 'missing.id'], reason: 'Supported by the described duties.' }
          ],
          gaps: [
            { requirement: 'forklift licence', reason: 'Not yet evidenced in the supplied profile.' },
            { requirement: 'imaginary qualification', reason: 'Not in vacancy.' }
          ],
          followUpQuestions: ['Did you handle customer complaints, and what steps did you take?']
        }) };
      }
    }
  };
  const profile = {
    fullName: 'Private Candidate Name',
    phone: '+27820000000',
    email: 'private@example.com',
    skills: ['Till operation'],
    experience: [{ title: 'Shop assistant', description: 'Helped customers, answered product questions and handled returns.' }]
  };
  const vacancy = { title: 'Retail Assistant', description: 'Provide customer service and hold a valid forklift licence.' };
  const result = await analyseEmploymentFitWithAI(env, profile, vacancy);
  assert.equal(result.success, true);
  assert.equal(result.requirementMatches.length, 1);
  assert.equal(result.requirementMatches[0].requirement, 'customer service');
  assert.deepEqual(result.requirementMatches[0].evidence.map(item => item.id), ['experience.0.description']);
  assert.equal(result.requirementMatches[0].evidence[0].text, profile.experience[0].description);
  assert.equal(result.transferableSkills.length, 1);
  assert.deepEqual(result.transferableSkills[0].evidence.map(item => item.id), ['experience.0.description']);
  assert.equal(result.gaps.length, 1);
  assert.equal(result.gaps[0].requirement, 'forklift licence');
  assert.match(result.followUpQuestions[0], /customer complaints/i);
  assert.doesNotMatch(sent, /Private Candidate Name|private@example.com|\+27820000000/);
});

test('employment evidence ledger excludes personal contact details and keeps evidence traceable', () => {
  const facts = buildEmploymentEvidenceLedger({
    name: 'Candidate', phone: '+27820000000', email: 'candidate@example.com',
    skills: 'Excel; Payroll',
    experienceAndSkills: 'Helped in the family shop, handled customers and counted stock. Email me at private@example.com or call +27820000000. ID 8001015009087.',
    nonFormalExperienceExample: 'Volunteered at a community food project.',
    education: [{ qualification: 'National Diploma', field: 'Accounting' }]
  });
  assert.deepEqual(facts.map(item => item.id), [
    'skills.0', 'skills.1', 'experience.summary', 'experience.nonFormalExample',
    'education.0.qualification', 'education.0.field'
  ]);
  assert.ok(facts.some(item => item.id === 'experience.summary' && /family shop/i.test(item.text)));
  assert.ok(facts.some(item => item.id === 'experience.nonFormalExample' && /community food project/i.test(item.text)));
  assert.ok(facts.every(item => !item.text.includes('@') && !item.text.includes('+2782') && !/\\b\\d{13}\\b/.test(item.text)));
});

test('employment AI degrades safely when Workers AI is unavailable', async () => {
  const result = await analyseEmploymentFitWithAI({}, { skills: ['Excel'] }, {
    title: 'Administrator', description: 'Excel and office administration'
  });
  assert.equal(result.success, false);
  assert.equal(result.status, 'AI_UNAVAILABLE');
  assert.deepEqual(result.requirementMatches, []);
});


test('AI drafts professional CV wording from candidate evidence without sending contact details', async () => {
  let sent = '';
  const env = {
    AI: { run: async (_model, input) => {
      sent = input.messages[1].content;
      return { response: JSON.stringify({
        professionalSummary: 'Practical retail worker with experience assisting customers, answering product questions and handling returns.',
        coverLetter: `Dear Hiring Team,\n\nI am applying for the Retail Assistant role. My background includes helping customers and handling returns.\n\nKind regards`
      }) };
    } }
  };
  const result = await draftEmploymentNarrativeWithAI(env, {
    fullName: 'Private Name', phone: '+27820000000', email: 'private@example.com',
    experienceAndSkills: 'Helped customers, answered product questions and handled returns.'
  }, { title: 'Retail Assistant', company_name: 'Example Retail' });
  assert.equal(result.success, true);
  assert.equal(result.reviewRequired, true);
  assert.match(result.professionalSummary, /Practical retail worker/i);
  assert.match(result.coverLetter, /Dear Hiring Team/);
  assert.doesNotMatch(sent, /Private Name|private@example.com|\+27820000000/);
});

test('AI narrative rejects new numerical claims not present in candidate or vacancy evidence', async () => {
  const env = {
    AI: { run: async () => ({ response: JSON.stringify({
      professionalSummary: 'Retail worker with 10 years of proven experience in customer service and stock control.',
      coverLetter: 'Dear Hiring Team, I am applying for the Retail Assistant role. I bring relevant customer service experience and would welcome an interview.'
    }) }) }
  };
  const result = await draftEmploymentNarrativeWithAI(env, {
    skills: ['Customer service'], experienceAndSkills: 'Helped customers in a small shop.'
  }, { title: 'Retail Assistant', description: 'Customer service and stock control' });
  assert.equal(result.success, false);
  assert.equal(result.status, 'AI_NARRATIVE_FAILED');
});


test('batch semantic vacancy ranking only returns supplied vacancy IDs and candidate evidence IDs', async () => {
  let sent = '';
  const env = { AI: { run: async (_model, input) => {
    sent = input.messages[1].content;
    return { response: JSON.stringify({ rankings: [
      { vacancyId: 'vacancy-transfer', factIds: ['experience.summary'], kind: 'transferable', reason: 'Customer-facing experience transfers to this role.', score: 88 },
      { vacancyId: 'invented-vacancy', factIds: ['experience.summary'], score: 100 },
      { vacancyId: 'vacancy-transfer', factIds: ['invented-evidence'], score: 99 }
    ] }) };
  } } };
  const profile = {
    fullName: 'Private Candidate', phone: '+27820000000', email: 'private@example.com',
    experienceAndSkills: 'Helped customers in a family shop and answered product questions.'
  };
  const result = await rankEmploymentVacanciesWithAI(env, profile, [
    { vacancy_id: 'vacancy-transfer', title: 'Customer Success Associate', description: 'Build customer relationships.' }
  ]);
  assert.equal(result.success, true);
  assert.equal(result.rankings.length, 1);
  assert.equal(result.rankings[0].vacancyId, 'vacancy-transfer');
  assert.equal(result.rankings[0].score, 88);
  assert.deepEqual(result.rankings[0].evidence.map(item => item.id), ['experience.summary']);
  assert.doesNotMatch(sent, /Private Candidate|private@example.com|\\+27820000000/);
});

test('batch semantic vacancy ranking falls back cleanly when Workers AI is unavailable', async () => {
  const result = await rankEmploymentVacanciesWithAI({}, { skills: ['Excel'] }, [
    { vacancy_id: 'one', title: 'Administrator' }
  ]);
  assert.equal(result.success, false);
  assert.equal(result.status, 'AI_UNAVAILABLE');
  assert.deepEqual(result.rankings, []);
});


test('all employment AI features receive the shared platform-wide plain-language rules', async () => {
  const systemPrompts = [];
  const env = { AI: { run: async (_model, input) => {
    systemPrompts.push(input.messages.find(message => message.role === 'system').content);
    if (systemPrompts.length === 1) return { response: JSON.stringify({ requirementMatches: [], transferableSkills: [], gaps: [], followUpQuestions: [] }) };
    if (systemPrompts.length === 2) return { response: JSON.stringify({ professionalSummary: 'Retail worker with customer service experience.', coverLetter: 'Dear Hiring Team, I am applying for this role.' }) };
    return { response: JSON.stringify({ rankings: [{ vacancyId: 'v1', factIds: ['skills.0'], kind: 'direct', reason: 'Excel appears in the vacancy and candidate profile.', score: 80 }] }) };
  } } };
  const profile = { skills: ['Excel'], experienceAndSkills: 'Used Excel in an office.' };
  await analyseEmploymentFitWithAI(env, profile, { title: 'Administrator', description: 'Excel skills required.' });
  await draftEmploymentNarrativeWithAI(env, profile, { title: 'Administrator', description: 'Excel skills required.' });
  await rankEmploymentVacanciesWithAI(env, profile, [{ vacancy_id: 'v1', title: 'Administrator', description: 'Excel skills required.' }]);
  assert.ok(systemPrompts.length >= 3);
  for (const prompt of systemPrompts) {
    assert.match(prompt, /mrAI speaks human, thinks deeply and works precisely/);
    assert.match(prompt, /Every message a person sees or hears must use natural, everyday language/);
    assert.match(prompt, /Never expose technical jargon/);
    assert.match(prompt, /Ask only one clear question at a time/);
    assert.match(prompt, /whole platform, every profession, service, feature and channel/);
  }
});
