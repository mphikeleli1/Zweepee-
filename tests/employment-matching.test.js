import test from 'node:test';
import assert from 'node:assert/strict';
import { EmploymentCandidateJourneyCoordinator } from '../src/core/adapters/employmentCandidateJourneyCoordinator.js';

function engineWithVacancies(vacancies) {
  const db = {
    prepare(sql) {
      assert.match(sql, /FROM employment_vacancies/);
      return {
        bind() {
          return {
            all: async () => ({ results: vacancies })
          };
        }
      };
    }
  };
  return new EmploymentCandidateJourneyCoordinator(db);
}

test('job matching recognises South African retail role synonyms in the candidate area', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'retail-1', title: 'Retail Assistant', location: 'Soweto, Gauteng', description: 'Assist customers and operate tills', posted_at: 10 },
    { vacancy_id: 'retail-2', title: 'Retail Assistant', location: 'Cape Town, Western Cape', description: 'Assist customers', posted_at: 20 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'shop assistant',
    locationAndTransport: 'Soweto, Gauteng; taxi',
    experienceAndSkills: 'Customer service and till operation'
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.vacancies.map((item) => item.vacancy_id), ['retail-1']);
  assert.ok(result.vacancies[0].matchScore > 0);
  assert.equal(result.vacancies[0].matchEvidence.rolePhrase, true);
});


test('job matching does not treat a shared province as a locality match', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'pretoria-1', title: 'Retail Assistant', location: 'Pretoria, Gauteng', description: 'Assist customers and operate tills', posted_at: 20 },
    { vacancy_id: 'soweto-1', title: 'Retail Assistant', location: 'Soweto, Gauteng', description: 'Assist customers and operate tills', posted_at: 10 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'shop assistant',
    locationAndTransport: 'Soweto, Gauteng; taxi',
    experienceAndSkills: 'Customer service and till operation'
  });
  assert.deepEqual(result.vacancies.map((item) => item.vacancy_id), ['soweto-1']);
});



test('vacancy retrieval applies the candidate locality before the global result limit', async () => {
  let query = '';
  let parameters = [];
  const db = {
    prepare(sql) {
      query = sql;
      return { bind(...values) {
        parameters = values;
        return { all: async () => ({ results: [] }) };
      }};
    }
  };
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  await engine.findMatchingVacancies({
    targetRole: 'shop assistant',
    locationAndTransport: 'Soweto, Gauteng; taxi'
  });
  assert.match(query, /lower\(location\) LIKE '%' \|\| lower\(\?\) \|\| '%'/);
  assert.equal(parameters[2], 'soweto');
  assert.equal(parameters[3], 'soweto');
});

test('job matching retains exact multi-word locality matches', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'cape-town-1', title: 'Retail Assistant', location: 'Cape Town, Western Cape', description: 'Assist customers and operate tills', posted_at: 10 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'shop assistant',
    locationAndTransport: 'Cape Town, Western Cape; bus'
  });
  assert.deepEqual(result.vacancies.map((item) => item.vacancy_id), ['cape-town-1']);
});

test('job matching does not treat a substring inside an unrelated word as a role match', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'career-1', title: 'Career Adviser', location: 'Soweto, Gauteng', description: 'Career development and coaching', posted_at: 10 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'car',
    locationAndTransport: 'Soweto, Gauteng'
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.vacancies, []);
});

test('job matching rejects vacancies outside the candidate location when no area token matches', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'driver-1', title: 'Delivery Driver', location: 'Cape Town, Western Cape', description: 'Delivery driving', posted_at: 10 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'driver',
    locationAndTransport: 'Soweto, Gauteng'
  });
  assert.deepEqual(result.vacancies, []);
});

test('professional matching considers structured skills, qualifications and project evidence', async () => {
  const engine = engineWithVacancies([
    { vacancy_id: 'ops-1', title: 'Operations Manager', location: 'Johannesburg, Gauteng', description: 'SAP ERP, procurement and logistics transformation', posted_at: 30 }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'Operations Manager',
    locationAndTransport: 'Johannesburg, Gauteng',
    skills: ['SAP ERP', 'procurement'],
    education: [{ qualification: 'BCom Supply Chain Management' }],
    projects: [{ name: 'Warehouse optimisation', description: 'Logistics transformation project' }]
  });
  assert.equal(result.vacancies.length, 1);
  assert.ok(result.vacancies[0].matchEvidence.relevantSkillTerms >= 4);
});

test('job matching excludes candidates whose declared work eligibility conflicts with explicit vacancy rules', async () => {
  const engine = engineWithVacancies([
    {
      vacancy_id: 'citizen-only-1', title: 'Operations Clerk', location: 'Soweto, Gauteng',
      description: 'Office operations', posted_at: 10,
      raw_json: JSON.stringify({ requirements: { allowedWorkEligibility: ['South African citizen', 'permanent resident'] } })
    },
    {
      vacancy_id: 'sponsorship-1', title: 'Operations Clerk', location: 'Soweto, Gauteng',
      description: 'Office operations', posted_at: 9,
      raw_json: JSON.stringify({ requirements: { allowedWorkEligibility: ['valid work permit', 'sponsorship available'] } })
    }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'Operations Clerk',
    locationAndTransport: 'Soweto, Gauteng',
    workEligibility: 'I need employer sponsorship'
  });
  assert.deepEqual(result.vacancies.map((item) => item.vacancy_id), ['sponsorship-1']);
});

test('job matching respects declared work type and work setting only when vacancy rules specify them', async () => {
  const engine = engineWithVacancies([
    {
      vacancy_id: 'onsite-1', title: 'Accounts Clerk', location: 'Johannesburg, Gauteng',
      description: 'Accounts administration', posted_at: 10,
      raw_json: JSON.stringify({ requirements: { allowedWorkTypes: ['permanent'], allowedWorkModes: ['on-site'] } })
    },
    {
      vacancy_id: 'remote-contract-1', title: 'Accounts Clerk', location: 'Johannesburg, Gauteng',
      description: 'Accounts administration', posted_at: 9,
      raw_json: JSON.stringify({ requirements: { allowedWorkTypes: ['contract'], allowedWorkModes: ['remote'] } })
    }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'Accounts Clerk',
    locationAndTransport: 'Johannesburg, Gauteng',
    workType: 'Permanent',
    workMode: 'On-site'
  });
  assert.deepEqual(result.vacancies.map((item) => item.vacancy_id), ['onsite-1']);
});

test('job matching does not invent missing candidate eligibility or credential information', async () => {
  const engine = engineWithVacancies([
    {
      vacancy_id: 'unknown-profile-1', title: 'Security Officer', location: 'Soweto, Gauteng',
      description: 'Security services', posted_at: 10,
      raw_json: JSON.stringify({ requirements: {
        allowedWorkEligibility: ['South African citizen'],
        requiredCredentials: ['PSIRA']
      } })
    }
  ]);
  const result = await engine.findMatchingVacancies({
    targetRole: 'Security Officer',
    locationAndTransport: 'Soweto, Gauteng'
  });
  assert.equal(result.vacancies.length, 1);
});


test('AI matching discovers a transferable role that deterministic title matching would miss', async () => {
  let calls = 0;
  const db = {
    prepare(sql) {
      assert.match(sql, /FROM employment_vacancies/);
      return { bind() { return { all: async () => ({ results: [
        { vacancy_id: 'transfer-1', title: 'Customer Success Associate', company_name: 'Example Co', location: 'Soweto, Gauteng', description: 'Build customer relationships and resolve customer queries.', posted_at: 20 }
      ] }) }; } };
    }
  };
  const env = { AI: { run: async (_model, input) => {
    calls++;
    const payload = JSON.parse(input.messages[1].content);
    assert.equal(payload.vacancies[0].id, 'transfer-1');
    return { response: JSON.stringify({ rankings: [
      { vacancyId: 'transfer-1', factIds: ['experience.summary'], kind: 'transferable', reason: 'Customer-facing family-shop work transfers to customer success.', score: 91 }
    ] }) };
  } } };
  const engine = new EmploymentCandidateJourneyCoordinator(db, { aiEnv: env });
  const result = await engine.findMatchingVacancies({
    targetRole: 'shop assistant',
    locationAndTransport: 'Soweto, Gauteng',
    experienceAndSkills: 'Helped customers in the family shop and answered product questions.'
  });
  assert.equal(calls, 1);
  assert.equal(result.vacancies.length, 1);
  assert.equal(result.vacancies[0].vacancy_id, 'transfer-1');
  assert.equal(result.vacancies[0].matchEvidence.type, 'transferable');
  assert.equal(result.vacancies[0].matchEvidence.evidence[0].id, 'experience.summary');
});

test('AI semantic matching cannot bypass deterministic location or explicit eligibility filters', async () => {
  let calls = 0;
  const db = {
    prepare() {
      return { bind() { return { all: async () => ({ results: [
        { vacancy_id: 'wrong-area', title: 'Customer Success Associate', location: 'Cape Town', description: 'Customer service', posted_at: 20 }
      ] }) }; } };
    }
  };
  const env = { AI: { run: async () => { calls++; return { response: JSON.stringify({ rankings: [
    { vacancyId: 'wrong-area', factIds: ['skills.0'], score: 100 }
  ] }) }; } } };
  const engine = new EmploymentCandidateJourneyCoordinator(db, { aiEnv: env });
  const result = await engine.findMatchingVacancies({
    targetRole: 'shop assistant', locationAndTransport: 'Soweto', skills: ['Customer service']
  });
  assert.equal(calls, 0);
  assert.deepEqual(result.vacancies, []);
});


test('vacancy search freshness-gates Greenhouse public boards', async () => {
  let query = '';
  const db = { prepare(sql) {
    query = sql;
    return { bind() { return { all: async () => ({ results: [] }) }; } };
  } };
  const engine = new EmploymentCandidateJourneyCoordinator(db);
  await engine.findMatchingVacancies({ targetRole: 'technician', locationAndTransport: 'Johannesburg' });
  assert.match(query, /source_name NOT LIKE 'Greenhouse public job board — %'/);
});


test('AI semantic ranking rejects a valid evidence ID unrelated to the vacancy', async () => {
  const db = {
    prepare() {
      return { bind() { return { all: async () => ({ results: [
        { vacancy_id: 'customer-success-1', title: 'Customer Success Associate', company_name: 'Example Co',
          location: 'Soweto, Gauteng', description: 'Build customer relationships and resolve customer queries.', posted_at: 20 }
      ] }) }; } };
    }
  };
  const env = { AI: { run: async () => ({ response: JSON.stringify({ rankings: [
    { vacancyId: 'customer-success-1', factIds: ['skills.0'], kind: 'transferable',
      reason: 'The candidate has relevant experience.', score: 99 }
  ] }) }) } };
  const engine = new EmploymentCandidateJourneyCoordinator(db, { aiEnv: env });
  const result = await engine.findMatchingVacancies({
    targetRole: 'shop assistant',
    locationAndTransport: 'Soweto, Gauteng',
    skills: ['Forklift operation and pallet handling']
  });
  assert.equal(result.success, true);
  assert.deepEqual(result.vacancies, []);
});
